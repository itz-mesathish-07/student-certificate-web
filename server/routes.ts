import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { ZipArchive } from 'archiver';
import { type Readable } from 'stream';
import { z } from 'zod';
import {
  COLLECTIONS,
  appendAuditLog,
  ensureEnvAdminIfConfigured,
  getAllCertificatesCached,
  getAllClassMappingsCached,
  getAllDriveAccountsCached,
  getAllStudentsCached,
  getAllUsersCached,
  getDb,
  getFirebaseStatus,
  getSettingsCached,
  hasAnyAdmin,
  invalidateCache,
  revokeUserSessions,
  updateSettings,
} from './db.ts';
import {
  buildDriveAuthUrl,
  checkDriveQuotaAndReady,
  deleteDriveFileRollback,
  encryptRefreshToken,
  ensureClassFolderPath,
  exchangeCodeAndFetchProfile,
  getDriveFileStream,
  getOAuthRedirectUri,
  isGoogleOAuthConfigured,
  refreshAccountQuota,
  trashDriveFile,
  uploadPdfToDrive,
} from './drive.ts';
import {
  buildCertificateBaseName,
  checkRateLimit,
  constantTimeEqualHex,
  generateSessionToken,
  getBaseAppUrl,
  getIstTimestampParts,
  hashPassword,
  hashToken,
  isValidHttpOrHttpsOriginMatch,
  isValidPdfBuffer,
  sanitizeClassKey,
  sanitizeDownloadFilename,
  sanitizeIdSegment,
  sanitizeSpreadsheetCell,
  verifyPassword,
} from './security.ts';
import {
  EVENT_OPTIONS,
  PRIZE_OPTIONS,
  type AuditChange,
  type AuditLogDoc,
  type AuthenticatedSession,
  type CertificateDoc,
  type ClassMappingDoc,
  type DriveAccountDoc,
  type FacultyUserDoc,
  type PublicDriveAccount,
  type PublicFacultyUser,
  type PublicStudent,
  type SessionDoc,
  type StudentDoc,
} from './types.ts';

const SESSION_COOKIE_NAME = 'vcet_session';
const OAUTH_NONCE_COOKIE = 'vcet_oauth_nonce';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

// Bounded global OAuth CSRF state map
interface OAuthStateEntry {
  nonceHash: string;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'faculty';
  expiresAt: number;
}
const globalForOAuth = globalThis as typeof globalThis & {
  __vcetOAuthStates?: Map<string, OAuthStateEntry>;
};
if (!globalForOAuth.__vcetOAuthStates) {
  globalForOAuth.__vcetOAuthStates = new Map<string, OAuthStateEntry>();
}
const oauthStateMap = globalForOAuth.__vcetOAuthStates;

// In-process filename collision lock map
const reservedFileNames = new Set<string>();

// Extend Express Request
declare global {
  namespace Express {
    interface Request {
      authSession?: AuthenticatedSession;
    }
  }
}

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
});

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

function setSessionCookie(res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: '/',
  });
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function formatRemainingMinutes(lockedUntilIso: string): number {
  const ms = new Date(lockedUntilIso).getTime() - Date.now();
  return Math.max(1, Math.ceil(ms / 60000));
}

function toPublicFaculty(u: FacultyUserDoc): PublicFacultyUser {
  return {
    id: u.id,
    staffId: u.staffId,
    name: u.name,
    email: u.email,
    role: u.role,
    mustChangePassword: u.mustChangePassword,
    lockedUntil: u.lockedUntil,
    createdAt: u.createdAt,
  };
}

function toPublicStudent(s: StudentDoc): PublicStudent {
  return {
    id: s.id,
    rollNo: s.rollNo,
    name: s.name,
    department: s.department,
    batch: s.batch,
    section: s.section,
    mustChangePassword: s.mustChangePassword,
    lockedUntil: s.lockedUntil,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function toPublicDriveAccount(a: DriveAccountDoc, assignedClassCount = 0): PublicDriveAccount {
  return {
    id: a.id,
    email: a.email,
    displayName: a.displayName,
    status: a.status,
    lastError: a.lastError,
    storageUsedBytes: a.storageUsedBytes,
    storageLimitBytes: a.storageLimitBytes,
    lastCheckedAt: a.lastCheckedAt,
    connectedBy: a.connectedBy,
    assignedClassCount,
  };
}

function requireFirebase(req: Request, res: Response, next: NextFunction): void {
  const status = getFirebaseStatus();
  if (!status.configured) {
    res.status(503).json({
      error: status.error || 'Firebase Cloud Firestore is not configured on the server.',
      code: 'FIREBASE_NOT_CONFIGURED',
    });
    return;
  }
  next();
}

// Enforce Origin check on state-changing cookie-authenticated requests
function csrfOriginGuard(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  const forwardedHost = req.headers['x-forwarded-host'];
  const fwdStr = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;

  // Allow same-origin requests with valid Origin header; reject mismatched Origin headers
  if (origin && !isValidHttpOrHttpsOriginMatch(origin, host, fwdStr)) {
    res.status(403).json({ error: 'Request origin is not permitted.' });
    return;
  }
  // If no Origin header on browser mutations, require explicit X-Requested-With or same-site sec-fetch
  if (!origin && req.cookies?.[SESSION_COOKIE_NAME]) {
    const xrw = req.headers['x-requested-with'];
    const secFetch = req.headers['sec-fetch-site'];
    if (xrw !== 'XMLHttpRequest' && secFetch !== 'same-origin') {
      res.status(403).json({ error: 'Missing request origin verification.' });
      return;
    }
  }
  next();
}

async function resolveSession(req: Request): Promise<AuthenticatedSession | null> {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const status = getFirebaseStatus();
  if (!status.configured) return null;

  const tokenHash = hashToken(rawToken);
  const db = getDb();
  const snap = await db.collection(COLLECTIONS.sessions).doc(tokenHash).get();
  if (!snap.exists) return null;

  const session = snap.data() as SessionDoc;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await db.collection(COLLECTIONS.sessions).doc(tokenHash).delete().catch(() => {});
    return null;
  }

  if (session.role === 'student') {
    const studentSnap = await db.collection(COLLECTIONS.students).doc(session.subjectId).get();
    if (!studentSnap.exists) return null;
    const student = studentSnap.data() as StudentDoc;
    return {
      tokenHash,
      subjectId: student.rollNo,
      role: 'student',
      name: student.name,
      mustChangePassword: student.mustChangePassword,
      department: student.department,
      batch: student.batch,
      section: student.section,
    };
  }

  const userSnap = await db.collection(COLLECTIONS.users).doc(session.subjectId).get();
  if (!userSnap.exists) return null;
  const user = userSnap.data() as FacultyUserDoc;
  return {
    tokenHash,
    subjectId: user.staffId,
    role: user.role,
    name: user.name,
    email: user.email,
    mustChangePassword: user.mustChangePassword,
  };
}

function requireAuth(allowedRoles?: Array<'admin' | 'faculty' | 'student'>, allowPendingPasswordChange = false) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await resolveSession(req);
      if (!session) {
        clearSessionCookie(res);
        res.status(401).json({ error: 'Please sign in to continue.' });
        return;
      }
      if (allowedRoles && !allowedRoles.includes(session.role)) {
        res.status(403).json({ error: 'You do not have permission to perform this action.' });
        return;
      }
      if (!allowPendingPasswordChange && session.mustChangePassword) {
        res.status(403).json({
          error: 'You must change your temporary password before continuing.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        });
        return;
      }
      req.authSession = session;
      next();
    } catch (err) {
      console.error('[Auth] Session error:', err);
      res.status(500).json({ error: 'Failed to verify session.' });
    }
  };
}

async function createSession(res: Response, subjectId: string, role: SessionDoc['role'], displayName: string): Promise<void> {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const doc: SessionDoc = {
    id: tokenHash,
    subjectId,
    role,
    displayName,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString(),
  };
  await getDb().collection(COLLECTIONS.sessions).doc(tokenHash).set(doc);
  setSessionCookie(res, rawToken);
}

// Shared validation helpers for certificate metadata
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

function validateCertificateFields(payload: {
  hostCollege: string;
  events: string[];
  otherEventText: string;
  prizes: string[];
  awardReceived: string;
  fromDate: string;
  toDate: string;
}): string | null {
  if (!payload.hostCollege || payload.hostCollege.trim().length < 2) {
    return 'Name of the College / Host attended is required.';
  }
  if (!Array.isArray(payload.events) || payload.events.length === 0) {
    return 'Select at least one event attended.';
  }
  for (const ev of payload.events) {
    if (!EVENT_OPTIONS.includes(ev as (typeof EVENT_OPTIONS)[number])) {
      return `Invalid event option: ${ev}`;
    }
  }
  if (payload.events.includes('Any Other') && payload.otherEventText.trim().length < 2) {
    return 'Please specify the event name in the "Any Other" text box.';
  }
  if (!Array.isArray(payload.prizes) || payload.prizes.length === 0) {
    return 'Select at least one prize option (or Participation Only).';
  }
  for (const pr of payload.prizes) {
    if (!PRIZE_OPTIONS.includes(pr as (typeof PRIZE_OPTIONS)[number])) {
      return `Invalid prize option: ${pr}`;
    }
  }
  if (payload.prizes.includes('Participation Only') && payload.prizes.length > 1) {
    return '"Participation Only" cannot be combined with a prize.';
  }
  const hasPrize = payload.prizes.some((prize) =>
  ['I Prize', 'II Prize', 'III Prize'].includes(prize)
);

if (hasPrize && !payload.awardReceived.trim()) {
  return 'Please enter the award amount or item received.';
}

if (payload.awardReceived.length > 200) {
  return 'Award details cannot exceed 200 characters.';
}
  if (!dateRegex.test(payload.fromDate) || !dateRegex.test(payload.toDate)) {
    return 'Please provide valid From Date and To Date values.';
  }
  const todayIst = getIstTimestampParts().yyyyMmDd;
  if (payload.fromDate > todayIst) {
    return 'From Date cannot be in the future.';
  }
  if (payload.toDate > todayIst) {
    return 'To Date cannot be in the future.';
  }
  if (payload.toDate < payload.fromDate) {
    return 'To Date cannot be earlier than From Date.';
  }
  return null;
}

function parseJsonArrayField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x).trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x).trim()).filter(Boolean);
      }
    } catch {
      return raw.split(',').map((x) => x.trim()).filter(Boolean);
    }
  }
  return [];
}

function formatEventsDisplay(events: string[], otherEventText: string): string {
  return events
    .map((e) => (e === 'Any Other' && otherEventText ? `Other: ${otherEventText}` : e))
    .join(', ');
}

interface CertFilterParams {
  search?: string;
  batch?: string;
  department?: string;
  section?: string;
  eventType?: string;
  prize?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sortDir?: string;
}

function filterAndSortCertificates(all: CertificateDoc[], params: CertFilterParams): CertificateDoc[] {
  const search = (params.search || '').trim().toLowerCase();
  const batch = (params.batch || '').trim();
  const department = (params.department || '').trim().toUpperCase();
  const section = (params.section || '').trim().toUpperCase();
  const eventType = (params.eventType || '').trim();
  const prize = (params.prize || '').trim();
  const dateFrom = (params.dateFrom || '').trim();
  const dateTo = (params.dateTo || '').trim();
  const sortBy = params.sortBy || 'uploadedAt';
  const sortDir = params.sortDir === 'desc' ? -1 : 1;

  const filtered = all.filter((cert) => {
    if (search) {
      const matchesRoll = cert.rollNo.toLowerCase().includes(search);
      const matchesName = cert.studentName.toLowerCase().includes(search);
      if (!matchesRoll && !matchesName) return false;
    }
    if (batch && cert.batch !== batch) return false;
    if (department && cert.department.toUpperCase() !== department) return false;
    if (section && cert.section.toUpperCase() !== section) return false;
    if (eventType && !cert.events.includes(eventType)) return false;
    if (prize && !cert.prizes.includes(prize)) return false;
    if (dateFrom && cert.fromDate < dateFrom) return false;
    if (dateTo && cert.toDate > dateTo) return false;
    return true;
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'rollNo':
        cmp = a.rollNo.localeCompare(b.rollNo);
        break;
      case 'name':
        cmp = a.studentName.localeCompare(b.studentName);
        break;
      case 'batch':
        cmp = a.batch.localeCompare(b.batch);
        break;
      case 'class':
        cmp = `${a.department} ${a.batch} ${a.section}`.localeCompare(`${b.department} ${b.batch} ${b.section}`);
        break;
      case 'eventType':
        cmp = formatEventsDisplay(a.events, a.otherEventText).localeCompare(
          formatEventsDisplay(b.events, b.otherEventText)
        );
        break;
      case 'prize':
        cmp = a.prizes.join(', ').localeCompare(b.prizes.join(', '));
        break;
      case 'fromDate':
        cmp = a.fromDate.localeCompare(b.fromDate);
        break;
      case 'uploadedAt':
      default:
        cmp = a.uploadedAtIso.localeCompare(b.uploadedAtIso);
        break;
    }
    if (cmp === 0) {
      cmp = a.uploadedAtIso.localeCompare(b.uploadedAtIso);
    }
    return cmp * sortDir;
  });

  return filtered;
}

function buildCertExcelRows(certs: CertificateDoc[]) {
  const baseUrl = getBaseAppUrl();
  return certs.map((cert, index) => ({
    'S.No': index + 1,
    'Upload Date': sanitizeSpreadsheetCell(cert.uploadDateIst),
    'Upload Time': sanitizeSpreadsheetCell(cert.uploadTimeIst),
    'Roll Number': sanitizeSpreadsheetCell(cert.rollNo),
    Name: sanitizeSpreadsheetCell(cert.studentName),
    Department: sanitizeSpreadsheetCell(cert.department),
    Batch: sanitizeSpreadsheetCell(cert.batch),
    Section: sanitizeSpreadsheetCell(cert.section),
    'College/Host': sanitizeSpreadsheetCell(cert.hostCollege),
    Events: sanitizeSpreadsheetCell(formatEventsDisplay(cert.events, cert.otherEventText)),
    Prizes: sanitizeSpreadsheetCell(cert.prizes.join(', ')),
    'Award Received': sanitizeSpreadsheetCell(cert.awardReceived || ''),
    'From Date': sanitizeSpreadsheetCell(cert.fromDate),
    'To Date': sanitizeSpreadsheetCell(cert.toDate),
    'File Name': sanitizeSpreadsheetCell(cert.fileName),
   'File Link': `https://drive.google.com/file/d/${encodeURIComponent(cert.driveFileId)}/view`,
  }));
}

function sanitizeHeaderValue(value: unknown): string {
  return String(value ?? '').trim();
}

function parseExcelRows(buffer: Buffer): Array<Record<string, string>> {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('The uploaded spreadsheet contains no worksheets.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return rawRows.map((row) => {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      normalized[k.trim().toLowerCase().replace(/\s+/g, ' ')] = sanitizeHeaderValue(v);
    }
    return normalized;
  });
}

function pickColumn(row: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    if (row[alias] !== undefined && row[alias] !== '') {
      return row[alias];
    }
  }
  return '';
}

interface ValidatedImportRow {
  rowNumber: number;
  rollNo: string;
  name: string;
  department: string;
  batch: string;
  section: string;
  initialPassword: string;
}

interface ImportIssueRow {
  rowNumber: number;
  rollNo: string;
  name: string;
  reason: string;
}

function validateStudentImportRows(
  rows: Array<Record<string, string>>,
  existingRollNos: Set<string>,
  validDepartments: Set<string>,
  validSections: Set<string>,
  validBatches: Set<string>
): { valid: ValidatedImportRow[]; duplicates: ImportIssueRow[]; errors: ImportIssueRow[] } {
  const valid: ValidatedImportRow[] = [];
  const duplicates: ImportIssueRow[] = [];
  const errors: ImportIssueRow[] = [];
  const seenInFile = new Set<string>();

  rows.forEach((row, index) => {
    const rowNumber = index + 2; // Excel row number (header = row 1)
    const rollNoRaw = pickColumn(row, ['roll number', 'roll no', 'rollno', 'roll_no', 'register number']);
    const name = pickColumn(row, ['name', 'student name', 'full name']);
    const departmentRaw = pickColumn(row, ['department', 'dept']);
    const batch = pickColumn(row, ['batch', 'year batch', 'academic batch']);
    const sectionRaw = pickColumn(row, ['section', 'sec']);
    const initialPassword = pickColumn(row, ['initial password', 'password', 'temp password', 'initial_password']);

    // Ignore completely blank trailing rows
    if (!rollNoRaw && !name && !departmentRaw && !batch && !sectionRaw && !initialPassword) {
      return;
    }

    const rollNo = rollNoRaw.toUpperCase().replace(/\s+/g, '');
    const department = departmentRaw.toUpperCase().trim();
    const section = sectionRaw.toUpperCase().trim();

    if (!rollNo || !/^[A-Z0-9-]{3,25}$/.test(rollNo)) {
      errors.push({ rowNumber, rollNo: rollNoRaw || '(blank)', name, reason: 'Invalid or missing Roll Number.' });
      return;
    }
    if (existingRollNos.has(rollNo)) {
      duplicates.push({ rowNumber, rollNo, name, reason: 'Roll Number already exists in the portal (skipped).' });
      return;
    }
    if (seenInFile.has(rollNo)) {
      duplicates.push({ rowNumber, rollNo, name, reason: 'Duplicate Roll Number inside this Excel file (skipped).' });
      return;
    }
    if (!name || name.length < 2) {
      errors.push({ rowNumber, rollNo, name, reason: 'Student name is required.' });
      return;
    }
    if (!department || !validDepartments.has(department)) {
      errors.push({
        rowNumber,
        rollNo,
        name,
        reason: `Department "${departmentRaw || '(blank)'}" is not in the portal department list.`,
      });
      return;
    }
    if (!batch || !validBatches.has(batch)) {
      errors.push({
        rowNumber,
        rollNo,
        name,
        reason: `Batch "${batch || '(blank)'}" is not in the portal batch list.`,
      });
      return;
    }
    if (!section || !validSections.has(section)) {
      errors.push({
        rowNumber,
        rollNo,
        name,
        reason: `Section "${sectionRaw || '(blank)'}" is not in the portal section list.`,
      });
      return;
    }
    if (!initialPassword || initialPassword.length < 6) {
      errors.push({
        rowNumber,
        rollNo,
        name,
        reason: 'Initial Password must be at least 6 characters.',
      });
      return;
    }

    seenInFile.add(rollNo);
    valid.push({ rowNumber, rollNo, name, department, batch, section, initialPassword });
  });

  return { valid, duplicates, errors };
}

function renderOAuthCallbackHtml(success: boolean, message: string): string {
  const safeType = success ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR';
  const safeMsg = JSON.stringify(message);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Google Drive Connection</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #F6F8FB; color: #0F172A; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
      .card { background: #fff; border: 1px solid #E2E8F0; border-radius: 12px; padding: 28px; max-width: 420px; text-align: center; }
      h1 { font-size: 18px; margin: 0 0 10px; color: ${success ? '#15803D' : '#B91C1C'}; }
      p { font-size: 14px; color: #475569; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${success ? 'Google Drive Connected' : 'Connection Failed'}</h1>
      <p id="msg"></p>
    </div>
    <script>
      var msg = ${safeMsg};
      document.getElementById('msg').textContent = msg;
      if (window.opener) {
        window.opener.postMessage({ type: '${safeType}', message: msg }, window.location.origin);
        setTimeout(function () { window.close(); }, ${success ? '900' : '2500'});
      }
    </script>
  </body>
</html>`;
}

export function registerRoutes(app: express.Express): void {
  // OAuth Callback (must be mounted on root app as BOTH /auth/callback and /auth/callback/)
  const handleOAuthCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';
    const nonceCookie = typeof req.cookies?.[OAUTH_NONCE_COOKIE] === 'string' ? req.cookies[OAUTH_NONCE_COOKIE] : '';

    res.clearCookie(OAUTH_NONCE_COOKIE, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
    });

    if (oauthErr) {
      res.status(400).send(renderOAuthCallbackHtml(false, `Google authorization was cancelled or denied (${oauthErr}).`));
      return;
    }
    if (!code || !state || !nonceCookie) {
      res.status(400).send(renderOAuthCallbackHtml(false, 'Missing OAuth verification parameters. Please try connecting again.'));
      return;
    }

    const entry = oauthStateMap.get(state);
    oauthStateMap.delete(state);
    if (!entry || entry.expiresAt <= Date.now()) {
      res.status(400).send(renderOAuthCallbackHtml(false, 'This connection request expired. Please try again.'));
      return;
    }

    const presentedNonceHash = hashToken(nonceCookie);
    if (!constantTimeEqualHex(presentedNonceHash, entry.nonceHash)) {
      res.status(403).send(renderOAuthCallbackHtml(false, 'Browser security verification failed. Please retry from the portal.'));
      return;
    }

    try {
      const profile = await exchangeCodeAndFetchProfile(code);
      const accountId = sanitizeIdSegment(profile.email.replace(/[@.]/g, '_'));
      const now = new Date().toISOString();
      const encryptedRefreshToken = encryptRefreshToken(profile.refreshToken);

      const doc: DriveAccountDoc = {
        id: accountId,
        email: profile.email,
        displayName: profile.displayName,
        encryptedRefreshToken,
        status: 'connected',
        lastError: null,
        storageUsedBytes: profile.storageUsedBytes,
        storageLimitBytes: profile.storageLimitBytes,
        lastCheckedAt: now,
        connectedBy: entry.actorId,
        createdAt: now,
      };
      await getDb().collection(COLLECTIONS.driveAccounts).doc(accountId).set(doc, { merge: true });
      invalidateCache('driveAccounts');

      await appendAuditLog({
        actorId: entry.actorId,
        actorName: entry.actorName,
        actorRole: entry.actorRole,
        action: 'DRIVE_ACCOUNT_CONNECTED',
        targetType: 'drive',
        targetId: accountId,
        summary: `Connected Google Drive account ${profile.email}.`,
        changes: [],
      });

      res.status(200).send(renderOAuthCallbackHtml(true, `${profile.email} has been connected. Closing window...`));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete Google Drive connection.';
      console.error('[OAuth] Callback error:', message);
      res.status(500).send(renderOAuthCallbackHtml(false, message));
    }
  };

  app.get('/auth/callback', handleOAuthCallback);
  app.get('/auth/callback/', handleOAuthCallback);

  // API Router
  const api = express.Router();
  api.use(csrfOriginGuard);

  // Public system readiness status (no secrets returned)
  api.get('/status', async (_req: Request, res: Response) => {
    const firebase = getFirebaseStatus();
    let adminExists = false;
    let envAdminConfigured = Boolean(
      process.env.INITIAL_ADMIN_STAFF_ID?.trim() && process.env.INITIAL_ADMIN_PASSWORD?.trim()
    );

    if (firebase.configured) {
      await ensureEnvAdminIfConfigured();
      try {
        adminExists = await hasAnyAdmin();
      } catch {
        adminExists = false;
      }
    }

    res.json({
      firebaseConfigured: firebase.configured,
      firebaseProjectId: firebase.projectId,
      firebaseDatabaseId: firebase.databaseId,
      firebaseError: firebase.error,
      googleOAuthConfigured: isGoogleOAuthConfigured(),
      oauthRedirectUri: getOAuthRedirectUri(),
      adminExists,
      canClaimInitialAdmin: firebase.configured && !adminExists && !envAdminConfigured,
      todayIst: getIstTimestampParts().yyyyMmDd,
    });
  });

  // One-time secure first-run admin claim (locks automatically once any admin exists)
  api.post('/auth/setup-admin', requireFirebase, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`setup-admin:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
      return;
    }

    const schema = z.object({
      staffId: z.string().trim().min(2).max(40),
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().or(z.literal('')).optional(),
      password: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please fill in Staff ID, full name, and a password of at least 8 characters.' });
      return;
    }

    try {
      await ensureEnvAdminIfConfigured();
      const adminExists = await hasAnyAdmin();
      if (adminExists) {
        res.status(409).json({ error: 'An administrator account already exists. Please sign in.' });
        return;
      }

      const staffId = parsed.data.staffId.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const passwordHash = await hashPassword(parsed.data.password);
      const now = new Date().toISOString();
      const doc: FacultyUserDoc = {
        id: staffId,
        staffId,
        name: parsed.data.name,
        email: parsed.data.email || '',
        role: 'admin',
        passwordHash,
        mustChangePassword: false,
        failedAttempts: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      };

      const db = getDb();
      await db.runTransaction(async (tx) => {
        const settingsRef = db.collection(COLLECTIONS.settings).doc('portal');
        const settingsSnap = await tx.get(settingsRef);
        if (settingsSnap.exists && (settingsSnap.data() as { adminInitialized?: boolean }).adminInitialized) {
          throw new Error('ADMIN_ALREADY_CLAIMED');
        }
        tx.set(db.collection(COLLECTIONS.users).doc(staffId), doc);
        tx.set(settingsRef, { adminInitialized: true, updatedAt: now }, { merge: true });
      });

      invalidateCache('users');
      invalidateCache('settings');

      await createSession(res, staffId, 'admin', doc.name);
      await appendAuditLog({
        actorId: staffId,
        actorName: doc.name,
        actorRole: 'admin',
        action: 'ADMIN_SETUP_CLAIMED',
        targetType: 'faculty',
        targetId: staffId,
        summary: `First administrator account (${staffId}) was created via initial setup.`,
        changes: [],
      });

      res.status(201).json({
        user: {
          subjectId: staffId,
          role: 'admin',
          name: doc.name,
          email: doc.email,
          mustChangePassword: false,
        },
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ADMIN_ALREADY_CLAIMED') {
        res.status(409).json({ error: 'An administrator account already exists.' });
        return;
      }
      console.error('[Setup Admin] Error:', err);
      res.status(500).json({ error: 'Failed to create initial administrator account.' });
    }
  });

  // Student Login (Roll Number + Password)
  api.post('/auth/student/login', requireFirebase, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`student-login:${ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts from this network. Please wait 15 minutes.' });
      return;
    }

    const schema = z.object({
      rollNo: z.string().trim().min(1).max(40),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter both your Roll Number and Password.' });
      return;
    }

    const rollNo = parsed.data.rollNo.toUpperCase().replace(/\s+/g, '');
    try {
      const db = getDb();
      const ref = db.collection(COLLECTIONS.students).doc(rollNo);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(401).json({ error: 'Invalid Roll Number or Password.' });
        return;
      }
      const student = snap.data() as StudentDoc;

      if (student.lockedUntil && new Date(student.lockedUntil).getTime() > Date.now()) {
        const mins = formatRemainingMinutes(student.lockedUntil);
        res.status(423).json({
          error: `Account is temporarily locked after repeated failed attempts. Try again in ${mins} minute(s) or ask faculty to reset your password.`,
        });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, student.passwordHash);
      if (!valid) {
        const attempts = (student.failedAttempts || 0) + 1;
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
          await ref.set({ failedAttempts: attempts, lockedUntil, updatedAt: new Date().toISOString() }, { merge: true });
          invalidateCache('students');
          res.status(423).json({
            error: 'Too many failed attempts. Your account is locked for 15 minutes. Contact faculty if you need a password reset.',
          });
          return;
        }
        await ref.set({ failedAttempts: attempts, updatedAt: new Date().toISOString() }, { merge: true });
        invalidateCache('students');
        res.status(401).json({
          error: `Invalid Roll Number or Password. ${MAX_FAILED_ATTEMPTS - attempts} attempt(s) remaining before temporary lock.`,
        });
        return;
      }

      await ref.set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date().toISOString() }, { merge: true });
      invalidateCache('students');
      await createSession(res, student.rollNo, 'student', student.name);

      res.json({
        user: {
          subjectId: student.rollNo,
          role: 'student',
          name: student.name,
          department: student.department,
          batch: student.batch,
          section: student.section,
          mustChangePassword: student.mustChangePassword,
        },
      });
    } catch (err) {
      console.error('[Student Login] Error:', err);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  // Faculty / Admin Login (Staff ID + Password)
  api.post('/auth/faculty/login', requireFirebase, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`faculty-login:${ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts from this network. Please wait 15 minutes.' });
      return;
    }

    const schema = z.object({
      staffId: z.string().trim().min(1).max(40),
      password: z.string().min(1).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter both your Staff ID and Password.' });
      return;
    }

    const staffId = parsed.data.staffId.toUpperCase().replace(/\s+/g, '');
    try {
      await ensureEnvAdminIfConfigured();
      const db = getDb();
      const ref = db.collection(COLLECTIONS.users).doc(staffId);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(401).json({ error: 'Invalid Staff ID or Password.' });
        return;
      }
      const user = snap.data() as FacultyUserDoc;

      if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
        const mins = formatRemainingMinutes(user.lockedUntil);
        res.status(423).json({
          error: `Account is temporarily locked after repeated failed attempts. Try again in ${mins} minute(s) or contact the portal admin.`,
        });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, user.passwordHash);
      if (!valid) {
        const attempts = (user.failedAttempts || 0) + 1;
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          const lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
          await ref.set({ failedAttempts: attempts, lockedUntil, updatedAt: new Date().toISOString() }, { merge: true });
          invalidateCache('users');
          res.status(423).json({
            error: 'Too many failed attempts. Your account is locked for 15 minutes.',
          });
          return;
        }
        await ref.set({ failedAttempts: attempts, updatedAt: new Date().toISOString() }, { merge: true });
        invalidateCache('users');
        res.status(401).json({
          error: `Invalid Staff ID or Password. ${MAX_FAILED_ATTEMPTS - attempts} attempt(s) remaining before temporary lock.`,
        });
        return;
      }

      await ref.set({ failedAttempts: 0, lockedUntil: null, updatedAt: new Date().toISOString() }, { merge: true });
      invalidateCache('users');
      await createSession(res, user.staffId, user.role, user.name);

      res.json({
        user: {
          subjectId: user.staffId,
          role: user.role,
          name: user.name,
          email: user.email,
          mustChangePassword: user.mustChangePassword,
        },
      });
    } catch (err) {
      console.error('[Faculty Login] Error:', err);
      res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
    }
  });

  api.get('/auth/me', async (req: Request, res: Response) => {
    const session = await resolveSession(req);
    if (!session) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    res.json({
      user: {
        subjectId: session.subjectId,
        role: session.role,
        name: session.name,
        email: session.email,
        department: session.department,
        batch: session.batch,
        section: session.section,
        mustChangePassword: session.mustChangePassword,
      },
    });
  });

  api.post('/auth/logout', async (req: Request, res: Response) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && getFirebaseStatus().configured) {
      await getDb().collection(COLLECTIONS.sessions).doc(hashToken(rawToken)).delete().catch(() => {});
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  api.post('/auth/change-password', requireAuth(undefined, true), async (req: Request, res: Response) => {
    const schema = z.object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    if (parsed.data.currentPassword === parsed.data.newPassword) {
      res.status(400).json({ error: 'Choose a different password from your current password.' });
      return;
    }

    const session = req.authSession!;
    const db = getDb();
    const isStudent = session.role === 'student';
    const ref = db.collection(isStudent ? COLLECTIONS.students : COLLECTIONS.users).doc(session.subjectId);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const currentHash = (snap.data() as { passwordHash: string }).passwordHash;
    const ok = await verifyPassword(parsed.data.currentPassword, currentHash);
    if (!ok) {
      res.status(401).json({ error: 'Your current password is incorrect.' });
      return;
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    await ref.set(
      {
        passwordHash: newHash,
        mustChangePassword: false,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    invalidateCache(isStudent ? 'students' : 'users');

    await revokeUserSessions(session.subjectId, session.role);
    await createSession(res, session.subjectId, session.role, session.name);

    await appendAuditLog({
      actorId: session.subjectId,
      actorName: session.name,
      actorRole: session.role,
      action: 'PASSWORD_CHANGED',
      targetType: 'auth',
      targetId: session.subjectId,
      summary: `${session.name} (${session.subjectId}) changed their password.`,
      changes: [],
    });

    res.json({ ok: true, mustChangePassword: false });
  });

  // =========================================================================
  // Settings (Departments, Sections, Batches)
  // =========================================================================
  api.get('/settings', requireAuth(['admin', 'faculty', 'student']), async (_req: Request, res: Response) => {
    const settings = await getSettingsCached();
    res.json(settings);
  });

  api.put('/settings/departments', requireAuth(['admin']), async (req: Request, res: Response) => {
    const schema = z.object({ departments: z.array(z.string().trim().min(1).max(30)).min(1).max(50) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide at least one valid department name.' });
      return;
    }
    const clean = Array.from(new Set(parsed.data.departments.map((d) => d.toUpperCase())));
    const prev = await getSettingsCached();
    const updated = await updateSettings({ departments: clean });
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'DEPARTMENTS_UPDATED',
      targetType: 'settings',
      targetId: 'departments',
      summary: 'Updated portal department list.',
      changes: [{ field: 'departments', before: prev.departments.join(', '), after: clean.join(', ') }],
    });
    res.json(updated);
  });

  api.put('/settings/sections', requireAuth(['admin']), async (req: Request, res: Response) => {
    const schema = z.object({ sections: z.array(z.string().trim().min(1).max(10)).min(1).max(20) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide at least one valid section label.' });
      return;
    }
    const clean = Array.from(new Set(parsed.data.sections.map((s) => s.toUpperCase())));
    const prev = await getSettingsCached();
    const updated = await updateSettings({ sections: clean });
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'SECTIONS_UPDATED',
      targetType: 'settings',
      targetId: 'sections',
      summary: 'Updated portal section list.',
      changes: [{ field: 'sections', before: prev.sections.join(', '), after: clean.join(', ') }],
    });
    res.json(updated);
  });

  api.post('/settings/batches', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({ batch: z.string().trim().regex(/^\d{4}-\d{4}$/, 'Use format YYYY-YYYY (e.g., 2027-2031).') });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch format.' });
      return;
    }
    const prev = await getSettingsCached();
    if (prev.batches.includes(parsed.data.batch)) {
      res.status(409).json({ error: `Batch ${parsed.data.batch} already exists.` });
      return;
    }
    const nextBatches = [...prev.batches, parsed.data.batch].sort();
    const updated = await updateSettings({ batches: nextBatches });
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: req.authSession!.role,
      action: 'BATCH_ADDED',
      targetType: 'settings',
      targetId: parsed.data.batch,
      summary: `Added academic batch ${parsed.data.batch}.`,
      changes: [],
    });
    res.status(201).json(updated);
  });
api.delete('/settings/batches/:batch', requireAuth(['admin']), async (req: Request, res: Response) => {
  const batch = req.params.batch;

  if (!/^\d{4}-\d{4}$/.test(batch)) {
    res.status(400).json({ error: 'Invalid batch format.' });
    return;
  }

  const prev = await getSettingsCached();

  if (!prev.batches.includes(batch)) {
    res.status(404).json({ error: 'Academic batch not found.' });
    return;
  }

  const nextBatches = prev.batches.filter((item) => item !== batch);
  const updated = await updateSettings({ batches: nextBatches });

  await appendAuditLog({
    actorId: req.authSession!.subjectId,
    actorName: req.authSession!.name,
    actorRole: 'admin',
    action: 'BATCH_DELETED',
    targetType: 'settings',
    targetId: batch,
    summary: `Removed academic batch ${batch} from portal settings.`,
    changes: [],
  });

  res.json(updated);
});
  // =========================================================================
  // Faculty Management (Admin Only)
  // =========================================================================
  api.get('/faculty', requireAuth(['admin']), async (_req: Request, res: Response) => {
    const users = await getAllUsersCached();
    res.json({ faculty: users.map(toPublicFaculty) });
  });

  api.post('/faculty', requireAuth(['admin']), async (req: Request, res: Response) => {
    const schema = z.object({
      staffId: z.string().trim().min(2).max(40),
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().or(z.literal('')).optional(),
      role: z.enum(['faculty', 'admin']).default('faculty'),
      temporaryPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide Staff ID, Name, and a temporary password (at least 8 characters).' });
      return;
    }
    const staffId = parsed.data.staffId.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const db = getDb();
    const ref = db.collection(COLLECTIONS.users).doc(staffId);
    if ((await ref.get()).exists) {
      res.status(409).json({ error: `Faculty account ${staffId} already exists.` });
      return;
    }
    const now = new Date().toISOString();
    const doc: FacultyUserDoc = {
      id: staffId,
      staffId,
      name: parsed.data.name,
      email: parsed.data.email || '',
      role: parsed.data.role,
      passwordHash: await hashPassword(parsed.data.temporaryPassword),
      mustChangePassword: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    };
    await ref.set(doc);
    invalidateCache('users');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'FACULTY_CREATED',
      targetType: 'faculty',
      targetId: staffId,
      summary: `Created ${doc.role} account ${doc.name} (${staffId}).`,
      changes: [],
    });
    res.status(201).json({ faculty: toPublicFaculty(doc) });
  });

  api.post('/faculty/:staffId/reset-password', requireAuth(['admin']), async (req: Request, res: Response) => {
    const schema = z.object({ temporaryPassword: z.string().min(8).max(128) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Temporary password must be at least 8 characters.' });
      return;
    }
    const staffId = String(req.params.staffId || '').toUpperCase();
    const ref = getDb().collection(COLLECTIONS.users).doc(staffId);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Faculty account not found.' });
      return;
    }
    const target = snap.data() as FacultyUserDoc;
    await ref.set(
      {
        passwordHash: await hashPassword(parsed.data.temporaryPassword),
        mustChangePassword: true,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await revokeUserSessions(staffId, target.role);
    invalidateCache('users');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'FACULTY_PASSWORD_RESET',
      targetType: 'faculty',
      targetId: staffId,
      summary: `Reset password for faculty member ${target.name} (${staffId}).`,
      changes: [],
    });
    res.json({ ok: true });
  });

  api.delete('/faculty/:staffId', requireAuth(['admin']), async (req: Request, res: Response) => {
    const staffId = String(req.params.staffId || '').toUpperCase();
    if (staffId === req.authSession!.subjectId) {
      res.status(400).json({ error: 'You cannot remove your own signed-in admin account.' });
      return;
    }
    const users = await getAllUsersCached();
    const target = users.find((u) => u.staffId === staffId);
    if (!target) {
      res.status(404).json({ error: 'Faculty account not found.' });
      return;
    }
    if (target.role === 'admin' && users.filter((u) => u.role === 'admin').length <= 1) {
      res.status(400).json({ error: 'Cannot remove the last administrator account.' });
      return;
    }
    await getDb().collection(COLLECTIONS.users).doc(staffId).delete();
    await revokeUserSessions(staffId, target.role);
    invalidateCache('users');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'FACULTY_REMOVED',
      targetType: 'faculty',
      targetId: staffId,
      summary: `Removed ${target.role} account ${target.name} (${staffId}).`,
      changes: [],
    });
    res.json({ ok: true });
  });

  // =========================================================================
  // Students & Excel Import (Faculty & Admin)
  // =========================================================================
  api.get('/students', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const all = await getAllStudentsCached();
    const search = String(req.query.search || '').trim().toLowerCase();
    const department = String(req.query.department || '').trim().toUpperCase();
    const batch = String(req.query.batch || '').trim();
    const section = String(req.query.section || '').trim().toUpperCase();

    const filtered = all.filter((s) => {
      if (search && !s.rollNo.toLowerCase().includes(search) && !s.name.toLowerCase().includes(search)) {
        return false;
      }
      if (department && s.department.toUpperCase() !== department) return false;
      if (batch && s.batch !== batch) return false;
      if (section && s.section.toUpperCase() !== section) return false;
      return true;
    });

    res.json({
      total: all.length,
      filteredTotal: filtered.length,
      students: filtered.map(toPublicStudent),
    });
  });

  api.post('/students', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({
      rollNo: z.string().trim().min(3).max(25),
      name: z.string().trim().min(2).max(100),
      department: z.string().trim().min(1).max(30),
      batch: z.string().trim().regex(/^\d{4}-\d{4}$/),
      section: z.string().trim().min(1).max(10),
      initialPassword: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all student details (password minimum 6 characters).' });
      return;
    }
    const settings = await getSettingsCached();
    const rollNo = parsed.data.rollNo.toUpperCase().replace(/\s+/g, '');
    const department = parsed.data.department.toUpperCase();
    const section = parsed.data.section.toUpperCase();
    if (!settings.departments.includes(department)) {
      res.status(400).json({ error: `Unknown department: ${department}` });
      return;
    }
    if (!settings.batches.includes(parsed.data.batch)) {
      res.status(400).json({ error: `Unknown batch: ${parsed.data.batch}` });
      return;
    }
    if (!settings.sections.includes(section)) {
      res.status(400).json({ error: `Unknown section: ${section}` });
      return;
    }

    const ref = getDb().collection(COLLECTIONS.students).doc(rollNo);
    if ((await ref.get()).exists) {
      res.status(409).json({ error: `Student ${rollNo} already exists.` });
      return;
    }
    const now = new Date().toISOString();
    const doc: StudentDoc = {
      id: rollNo,
      rollNo,
      name: parsed.data.name,
      department,
      batch: parsed.data.batch,
      section,
      passwordHash: await hashPassword(parsed.data.initialPassword),
      mustChangePassword: true,
      failedAttempts: 0,
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    };
    await ref.set(doc);
    invalidateCache('students');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: req.authSession!.role,
      action: 'STUDENT_CREATED',
      targetType: 'student',
      targetId: rollNo,
      summary: `Created student account ${doc.name} (${rollNo}, ${department} ${doc.batch} ${section}).`,
      changes: [],
    });
    res.status(201).json({ student: toPublicStudent(doc) });
  });

  api.post('/students/import/validate', requireAuth(['admin', 'faculty']), excelUpload.single('file'), async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Upload an Excel (.xlsx / .xls) or CSV file.' });
      return;
    }
    try {
      const rows = parseExcelRows(req.file.buffer);
      const settings = await getSettingsCached();
      const existing = await getAllStudentsCached();
      const result = validateStudentImportRows(
        rows,
        new Set(existing.map((s) => s.rollNo.toUpperCase())),
        new Set(settings.departments.map((d) => d.toUpperCase())),
        new Set(settings.sections.map((s) => s.toUpperCase())),
        new Set(settings.batches)
      );
      res.json({
        totalRows: rows.length,
        validCount: result.valid.length,
        duplicateCount: result.duplicates.length,
        errorCount: result.errors.length,
        validPreview: result.valid.slice(0, 50).map(({ initialPassword: _pw, ...rest }) => rest),
        duplicates: result.duplicates,
        errors: result.errors,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to parse spreadsheet.' });
    }
  });

  api.post('/students/import/commit', requireAuth(['admin', 'faculty']), excelUpload.single('file'), async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Upload an Excel (.xlsx / .xls) or CSV file.' });
      return;
    }
    try {
      const rows = parseExcelRows(req.file.buffer);
      const settings = await getSettingsCached();
      const existing = await getAllStudentsCached();
      const result = validateStudentImportRows(
        rows,
        new Set(existing.map((s) => s.rollNo.toUpperCase())),
        new Set(settings.departments.map((d) => d.toUpperCase())),
        new Set(settings.sections.map((s) => s.toUpperCase())),
        new Set(settings.batches)
      );

      if (result.valid.length === 0) {
        res.status(400).json({
          error: 'No valid new student rows found to import.',
          duplicates: result.duplicates,
          errors: result.errors,
        });
        return;
      }

      const db = getDb();
      const now = new Date().toISOString();
      const docs: StudentDoc[] = [];
      for (const r of result.valid) {
        docs.push({
          id: r.rollNo,
          rollNo: r.rollNo,
          name: r.name,
          department: r.department,
          batch: r.batch,
          section: r.section,
          passwordHash: await hashPassword(r.initialPassword),
          mustChangePassword: true,
          failedAttempts: 0,
          lockedUntil: null,
          createdAt: now,
          updatedAt: now,
        });
      }

      // Commit in Firestore batches of 400
      for (let i = 0; i < docs.length; i += 400) {
        const batch = db.batch();
        const chunk = docs.slice(i, i + 400);
        for (const doc of chunk) {
          batch.set(db.collection(COLLECTIONS.students).doc(doc.rollNo), doc);
        }
        await batch.commit();
      }
      invalidateCache('students');

      await appendAuditLog({
        actorId: req.authSession!.subjectId,
        actorName: req.authSession!.name,
        actorRole: req.authSession!.role,
        action: 'STUDENTS_BULK_IMPORTED',
        targetType: 'student',
        targetId: req.file.originalname || 'excel-import',
        summary: `Imported ${docs.length} new student accounts (skipped ${result.duplicates.length} duplicates, ${result.errors.length} invalid rows).`,
        changes: [],
      });

      res.status(201).json({
        createdCount: docs.length,
        duplicateCount: result.duplicates.length,
        errorCount: result.errors.length,
        duplicates: result.duplicates,
        errors: result.errors,
      });
    } catch (err) {
      console.error('[Student Import] Commit error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Student import failed.' });
    }
  });

  api.patch('/students/:rollNo', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      department: z.string().trim().min(1).max(30).optional(),
      batch: z.string().trim().regex(/^\d{4}-\d{4}$/).optional(),
      section: z.string().trim().min(1).max(10).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid student update details.' });
      return;
    }

    const rollNo = String(req.params.rollNo || '').toUpperCase();
    const ref = getDb().collection(COLLECTIONS.students).doc(rollNo);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    const current = snap.data() as StudentDoc;
    const settings = await getSettingsCached();
    const updates: Partial<StudentDoc> = { updatedAt: new Date().toISOString() };
    const changes: AuditChange[] = [];

    if (parsed.data.name && parsed.data.name !== current.name) {
      updates.name = parsed.data.name;
      changes.push({ field: 'name', before: current.name, after: parsed.data.name });
    }
    if (parsed.data.department) {
      const dept = parsed.data.department.toUpperCase();
      if (!settings.departments.includes(dept)) {
        res.status(400).json({ error: `Unknown department: ${dept}` });
        return;
      }
      if (dept !== current.department) {
        updates.department = dept;
        changes.push({ field: 'department', before: current.department, after: dept });
      }
    }
    if (parsed.data.batch && parsed.data.batch !== current.batch) {
      if (!settings.batches.includes(parsed.data.batch)) {
        res.status(400).json({ error: `Unknown batch: ${parsed.data.batch}` });
        return;
      }
      updates.batch = parsed.data.batch;
      changes.push({ field: 'batch', before: current.batch, after: parsed.data.batch });
    }
    if (parsed.data.section) {
      const sec = parsed.data.section.toUpperCase();
      if (!settings.sections.includes(sec)) {
        res.status(400).json({ error: `Unknown section: ${sec}` });
        return;
      }
      if (sec !== current.section) {
        updates.section = sec;
        changes.push({ field: 'section', before: current.section, after: sec });
      }
    }

    await ref.set(updates, { merge: true });
    invalidateCache('students');

    if (changes.length > 0) {
      await appendAuditLog({
        actorId: req.authSession!.subjectId,
        actorName: req.authSession!.name,
        actorRole: req.authSession!.role,
        action: 'STUDENT_UPDATED',
        targetType: 'student',
        targetId: rollNo,
        summary: `Updated details for student ${rollNo}.`,
        changes,
      });
    }

    const updatedSnap = await ref.get();
    res.json({ student: toPublicStudent({ ...(updatedSnap.data() as StudentDoc), id: rollNo }) });
  });

  // Delete a student account (preserve certificate records)
  api.delete('/students/:rollNo', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const rollNo = String(req.params.rollNo || '').toUpperCase().replace(/\s+/g, '');

    if (!/^[A-Z0-9-]{3,25}$/.test(rollNo)) {
      res.status(400).json({ error: 'Invalid student roll number.' });
      return;
    }

    try {
      const db = getDb();
      const ref = db.collection(COLLECTIONS.students).doc(rollNo);
      const snap = await ref.get();

      if (!snap.exists) {
        res.status(404).json({ error: 'Student account not found.' });
        return;
      }

      const student = snap.data() as StudentDoc;

      // Delete only the student account. Certificate records and Drive files remain untouched.
      await ref.delete();

      // Revoke any existing sessions so the deleted student cannot continue using the portal.
      await revokeUserSessions(rollNo, 'student');

      invalidateCache('students');

      await appendAuditLog({
        actorId: req.authSession!.subjectId,
        actorName: req.authSession!.name,
        actorRole: req.authSession!.role,
        action: 'STUDENT_REMOVED',
        targetType: 'student',
        targetId: rollNo,
        summary: `Removed student account ${student.name} (${rollNo}). Existing certificate records were preserved.`,
        changes: [],
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('[Student Delete] Error:', err);
      res.status(500).json({ error: 'Failed to delete student account.' });
    }
  });

  api.post('/students/:rollNo/reset-password', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({ temporaryPassword: z.string().min(6).max(128) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Temporary password must be at least 6 characters.' });
      return;
    }
    const rollNo = String(req.params.rollNo || '').toUpperCase();
    const ref = getDb().collection(COLLECTIONS.students).doc(rollNo);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    const student = snap.data() as StudentDoc;
    await ref.set(
      {
        passwordHash: await hashPassword(parsed.data.temporaryPassword),
        mustChangePassword: true,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await revokeUserSessions(rollNo, 'student');
    invalidateCache('students');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: req.authSession!.role,
      action: 'STUDENT_PASSWORD_RESET',
      targetType: 'student',
      targetId: rollNo,
      summary: `Reset password for student ${student.name} (${rollNo}).`,
      changes: [],
    });
    res.json({ ok: true });
  });

  // =========================================================================
  // Google Drive Accounts & Class Mappings
  // =========================================================================
  api.get('/drive/accounts', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
  const [allAccounts, mappings] = await Promise.all([
    getAllDriveAccountsCached(),
    getAllClassMappingsCached(),
  ]);

  const visibleAccounts = req.authSession!.role === 'admin'
    ? allAccounts
    : allAccounts.filter((account) => account.connectedBy === req.authSession!.subjectId);

  const countMap = new Map<string, number>();

  for (const mapping of mappings) {
    countMap.set(
      mapping.driveAccountId,
      (countMap.get(mapping.driveAccountId) || 0) + 1
    );
  }

  res.json({
    googleOAuthConfigured: isGoogleOAuthConfigured(),
    oauthRedirectUri: getOAuthRedirectUri(),
    accounts: visibleAccounts.map((account) =>
      toPublicDriveAccount(account, countMap.get(account.id) || 0)
    ),
  });
});

api.get('/drive/oauth/url', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    if (!isGoogleOAuthConfigured()) {
      res.status(503).json({
        error: 'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured on the server yet.',
      });
      return;
    }

    // Prune expired states
    const now = Date.now();
    for (const [key, value] of oauthStateMap) {
      if (value.expiresAt <= now) oauthStateMap.delete(key);
    }
    if (oauthStateMap.size > 200) {
      const firstKey = oauthStateMap.keys().next().value;
      if (firstKey) oauthStateMap.delete(firstKey);
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    oauthStateMap.set(state, {
  nonceHash: hashToken(nonce),
  actorId: req.authSession!.subjectId,
  actorName: req.authSession!.name,
  actorRole: req.authSession!.role as 'admin' | 'faculty',
  expiresAt: now + 10 * 60 * 1000,
});

    res.cookie(OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
      maxAge: 10 * 60 * 1000,
    });

    res.json({ url: buildDriveAuthUrl(state) });
  });

  api.post('/drive/accounts/:id/refresh', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const accounts = await getAllDriveAccountsCached();
    const account = accounts.find((a) => a.id === req.params.id);
   if (!account) {
  res.status(404).json({ error: 'Drive account not found.' });
  return;
}

if (
  req.authSession!.role === 'faculty' &&
  account.connectedBy !== req.authSession!.subjectId
) {
  res.status(403).json({
    error: 'You can only refresh your own Google Drive account.',
  });
  return;
}

const status = await refreshAccountQuota(account);
    res.json({ account: { ...toPublicDriveAccount(account), ...status } });
  });

  api.delete('/drive/accounts/:id', requireAuth(['admin']), async (req: Request, res: Response) => {
    const accounts = await getAllDriveAccountsCached();
    const account = accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Drive account not found.' });
      return;
    }
    await getDb().collection(COLLECTIONS.driveAccounts).doc(account.id).set(
      {
        status: 'disconnected',
        encryptedRefreshToken: '',
        lastError: 'Disconnected by administrator.',
        lastCheckedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    invalidateCache('driveAccounts');
    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: 'admin',
      action: 'DRIVE_ACCOUNT_DISCONNECTED',
      targetType: 'drive',
      targetId: account.id,
      summary: `Disconnected Google Drive account ${account.email}.`,
      changes: [],
    });
    res.json({ ok: true });
  });

  api.get('/class-mappings', requireAuth(['admin', 'faculty']), async (_req: Request, res: Response) => {
    const mappings = await getAllClassMappingsCached();
    res.json({ mappings });
  });

  api.put('/class-mappings', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({
      department: z.string().trim().min(1).max(30),
      batch: z.string().trim().regex(/^\d{4}-\d{4}$/),
      section: z.string().trim().min(1).max(10),
      driveAccountId: z.string().trim().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select Department, Batch, Section, and a connected Drive account.' });
      return;
    }
    const department = parsed.data.department.toUpperCase();
    const section = parsed.data.section.toUpperCase();
    const { batch, driveAccountId } = parsed.data;

    const accounts = await getAllDriveAccountsCached();
    const account = accounts.find((a) => a.id === driveAccountId);
    if (!account || account.status !== 'connected') {
      res.status(400).json({ error: 'Selected Google Drive account is not connected.' });
      return;
    }

   const id = sanitizeClassKey(department, batch, section);
const ref = getDb().collection(COLLECTIONS.classMappings).doc(id);
const existingSnap = await ref.get();
const existing = existingSnap.exists
  ? (existingSnap.data() as ClassMappingDoc)
  : null;

if (existing && existing.driveAccountId !== driveAccountId) {
  const previousAccount = accounts.find(
    (a) => a.id === existing.driveAccountId
  );

  if (previousAccount && previousAccount.status === 'connected') {
    res.status(409).json({
      error: 'This class is already assigned to another connected Google Drive account. Disconnect the existing account before assigning a new one.',
    });
    return;
  }
}

const sameAccount = existing && existing.driveAccountId === driveAccountId;

    const doc: ClassMappingDoc = {
      id,
      department,
      batch,
      section,
      driveAccountId,
      departmentFolderId: sameAccount ? existing.departmentFolderId : null,
      batchFolderId: sameAccount ? existing.batchFolderId : null,
      sectionFolderId: sameAccount ? existing.sectionFolderId : null,
      updatedBy: req.authSession!.subjectId,
      updatedAt: new Date().toISOString(),
    };
    await ref.set(doc);
    invalidateCache('classMappings');

    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: req.authSession!.role,
      action: 'CLASS_DRIVE_ASSIGNED',
      targetType: 'class_mapping',
      targetId: id,
      summary: `Assigned ${department} / ${batch} / ${section} to ${account.email}.`,
      changes: existing && existing.driveAccountId !== driveAccountId
        ? [{ field: 'driveAccountId', before: existing.driveAccountId, after: driveAccountId }]
        : [],
    });

    res.json({ mapping: doc });
  });

  // =========================================================================
  // Certificates (Upload, List, View/Download, Edit, Delete, ZIP, Excel)
  // =========================================================================
  api.post('/certificates', requireAuth(['student']), (req: Request, res: Response) => {
    pdfUpload.single('certificate')(req, res, async (uploadErr) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'Certificate PDF exceeds the 10 MB maximum size.' });
          return;
        }
        res.status(400).json({ error: uploadErr.message || 'File upload failed.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please attach your certificate PDF file.' });
        return;
      }
      if (!file.originalname.toLowerCase().endsWith('.pdf') || file.mimetype !== 'application/pdf') {
        res.status(400).json({ error: 'Only PDF files are accepted.' });
        return;
      }
      if (!isValidPdfBuffer(file.buffer)) {
        res.status(400).json({ error: 'The uploaded file is not a valid PDF document.' });
        return;
      }
      if (file.size > MAX_PDF_BYTES) {
        res.status(400).json({ error: 'Certificate PDF exceeds the 10 MB maximum size.' });
        return;
      }

      const session = req.authSession!;
      const hostCollege = String(req.body.hostCollege || '').trim();
      const events = parseJsonArrayField(req.body.events);
      const otherEventText = String(req.body.otherEventText || '').trim();
      const prizes = parseJsonArrayField(req.body.prizes);
      const awardReceived = String(req.body.awardReceived || '').trim();
      const fromDate = String(req.body.fromDate || '').trim();
      const toDate = String(req.body.toDate || '').trim();

      const validationError = validateCertificateFields({
        hostCollege,
        events,
        otherEventText,
        prizes,
        awardReceived,
        fromDate,
        toDate,
      });
      if (validationError) {
        res.status(400).json({ error: validationError });
        return;
      }

      const department = session.department || '';
      const batch = session.batch || '';
      const section = session.section || '';
      const classKey = sanitizeClassKey(department, batch, section);

      let uploadedDriveFileId: string | null = null;
      let chosenFileName = '';
      let driveAccount: DriveAccountDoc | undefined;

      try {
        const [mappings, accounts, existingCerts] = await Promise.all([
          getAllClassMappingsCached(),
          getAllDriveAccountsCached(),
          getAllCertificatesCached(),
        ]);

        const mapping = mappings.find((m) => m.id === classKey);
        if (!mapping) {
          res.status(400).json({
            error: `No Google Drive storage account has been assigned to your class (${department} · ${batch} · Section ${section}) yet. Please contact your faculty.`,
          });
          return;
        }

        driveAccount = accounts.find((a) => a.id === mapping.driveAccountId);
        if (!driveAccount || driveAccount.status !== 'connected' || !driveAccount.encryptedRefreshToken) {
          res.status(503).json({
            error: `The Google Drive storage account for ${department} · ${batch} · Section ${section} is currently disconnected. Please ask faculty to reconnect it.`,
          });
          return;
        }

        // Verify live connectivity and storage space before uploading
        await checkDriveQuotaAndReady(driveAccount, file.size);

        // Ensure Department/Batch/Section folder path inside that Drive account
        const folderIds = await ensureClassFolderPath(driveAccount, department, batch, section, {
          departmentFolderId: mapping.departmentFolderId,
          batchFolderId: mapping.batchFolderId,
          sectionFolderId: mapping.sectionFolderId,
        });

        if (
          folderIds.departmentFolderId !== mapping.departmentFolderId ||
          folderIds.batchFolderId !== mapping.batchFolderId ||
          folderIds.sectionFolderId !== mapping.sectionFolderId
        ) {
          await getDb().collection(COLLECTIONS.classMappings).doc(mapping.id).set(folderIds, { merge: true });
          invalidateCache('classMappings');
        }

       // Build certificate filename YYYYMMDD_ROLLNO_HH-MM-SS.pdf using participation date
        const ist = getIstTimestampParts();

        const [participationYear, participationMonth, participationDay] =
          fromDate.split('-');

        const participationDatePrefix =
          `${participationYear}${participationMonth}${participationDay}`;

        const { base, ext } = buildCertificateBaseName(session.subjectId, {
          ...ist,
          datePrefix: participationDatePrefix,
        });
        const existingNames = new Set(existingCerts.map((c) => c.fileName));
        let candidate = `${base}${ext}`;
        let suffix = 2;
        while (existingNames.has(candidate) || reservedFileNames.has(candidate)) {
          candidate = `${base}_${suffix}${ext}`;
          suffix += 1;
        }
        chosenFileName = candidate;
        reservedFileNames.add(chosenFileName);

        // Upload privately to Google Drive
        const uploadResult = await uploadPdfToDrive(
          driveAccount,
          folderIds.sectionFolderId,
          chosenFileName,
          file.buffer
        );
        uploadedDriveFileId = uploadResult.driveFileId;

        // Save metadata in Firestore (roll back Drive file if this fails!)
        const ref = getDb().collection(COLLECTIONS.certificates).doc();
        const certDoc: CertificateDoc = {
          id: ref.id,
          rollNo: session.subjectId,
          studentName: session.name,
          department,
          batch,
          section,
          hostCollege,
          events,
          otherEventText: events.includes('Any Other') ? otherEventText : '',
          prizes,
          awardReceived,
          fromDate,
          toDate,
          fileName: chosenFileName,
          driveAccountId: driveAccount.id,
          driveAccountEmail: driveAccount.email,
          driveFileId: uploadedDriveFileId,
          fileSizeBytes: file.size,
          uploadedAtIso: ist.iso,
          uploadDateIst: ist.dateDisplay,
          uploadTimeIst: ist.timeDisplay,
          updatedAt: ist.iso,
          updatedBy: session.subjectId,
        };
        await ref.set(certDoc);
        invalidateCache('certificates');

        await appendAuditLog({
          actorId: session.subjectId,
          actorName: session.name,
          actorRole: 'student',
          action: 'CERTIFICATE_UPLOADED',
          targetType: 'certificate',
          targetId: ref.id,
          summary: `Uploaded certificate ${chosenFileName} for ${hostCollege}.`,
          changes: [],
        });

        res.status(201).json({ certificate: certDoc });
      } catch (err) {
        // Atomic rollback: remove Drive file if Firestore write failed
        if (uploadedDriveFileId && driveAccount) {
          await deleteDriveFileRollback(driveAccount, uploadedDriveFileId).catch((rbErr) => {
            console.error('[Rollback] Failed to delete orphaned Drive file:', rbErr);
          });
        }
        console.error('[Certificate Upload] Error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Certificate upload failed. No partial record was saved.',
        });
      } finally {
        if (chosenFileName) {
          reservedFileNames.delete(chosenFileName);
        }
      }
    });
  });

  api.get('/certificates/mine', requireAuth(['student']), async (req: Request, res: Response) => {
    const all = await getAllCertificatesCached();
    const mine = all
      .filter((c) => c.rollNo === req.authSession!.subjectId)
      .sort((a, b) => b.uploadedAtIso.localeCompare(a.uploadedAtIso));
    res.json({ certificates: mine });
  });

  api.get('/certificates', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const all = await getAllCertificatesCached();
    const filtered = filterAndSortCertificates(all, {
      search: String(req.query.search || ''),
      batch: String(req.query.batch || ''),
      department: String(req.query.department || ''),
      section: String(req.query.section || ''),
      eventType: String(req.query.eventType || ''),
      prize: String(req.query.prize || ''),
      dateFrom: String(req.query.dateFrom || ''),
      dateTo: String(req.query.dateTo || ''),
      sortBy: String(req.query.sortBy || 'uploadedAt'),
      sortDir: String(req.query.sortDir || 'asc'),
    });
    res.json({
      total: all.length,
      filteredTotal: filtered.length,
      certificates: filtered,
    });
  });

  api.get('/certificates/:id', requireAuth(['admin', 'faculty', 'student']), async (req: Request, res: Response) => {
    const all = await getAllCertificatesCached();
    const cert = all.find((c) => c.id === req.params.id);
    if (!cert) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    if (req.authSession!.role === 'student' && cert.rollNo !== req.authSession!.subjectId) {
      res.status(403).json({ error: 'You can only view your own certificates.' });
      return;
    }
    res.json({ certificate: cert });
  });

  // Private PDF stream proxy (requires login; Drive file stays private forever)
  api.get('/certificates/:id/file', requireAuth(['admin', 'faculty', 'student']), async (req: Request, res: Response) => {
    const all = await getAllCertificatesCached();
    const cert = all.find((c) => c.id === req.params.id);
    if (!cert) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    if (req.authSession!.role === 'student' && cert.rollNo !== req.authSession!.subjectId) {
      res.status(403).json({ error: 'You can only view your own certificates.' });
      return;
    }
    const accounts = await getAllDriveAccountsCached();
    const account = accounts.find((a) => a.id === cert.driveAccountId);
    if (!account || !account.encryptedRefreshToken) {
      res.status(503).json({
        error: `The Google Drive account (${cert.driveAccountEmail}) storing this file is disconnected.`,
      });
      return;
    }

    try {
      const stream = await getDriveFileStream(account, cert.driveFileId);
      const safeName = sanitizeDownloadFilename(cert.fileName);
      const isDownload = req.query.download === '1';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="${safeName}"`);
      stream.on('error', (streamErr) => {
        console.error('[PDF Stream] Error:', streamErr);
        if (!res.headersSent) {
          res.status(502).json({ error: 'Failed to stream PDF from Google Drive.' });
        }
      });
      stream.pipe(res);
    } catch (err) {
      console.error('[PDF Stream] Drive fetch error:', err);
      res.status(502).json({
        error: 'Unable to retrieve this PDF from Google Drive. Please check that the assigned Gmail account is still connected.',
      });
    }
  });

  // Edit certificate metadata (Faculty & Admin only)
  api.patch('/certificates/:id', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const schema = z.object({
      hostCollege: z.string().trim().min(2).max(200),
      events: z.array(z.string().trim()).min(1),
      otherEventText: z.string().trim().max(200).optional().default(''),
      prizes: z.array(z.string().trim()).min(1),
      awardReceived: z.string().trim().max(200).optional().default(''),
      fromDate: z.string().trim(),
      toDate: z.string().trim(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required certificate fields.' });
      return;
    }
    const validationError = validateCertificateFields(parsed.data);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const ref = getDb().collection(COLLECTIONS.certificates).doc(String(req.params.id));
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    const current = snap.data() as CertificateDoc;
    const otherClean = parsed.data.events.includes('Any Other') ? parsed.data.otherEventText : '';

    const changes: AuditChange[] = [];
    if (current.hostCollege !== parsed.data.hostCollege) {
      changes.push({ field: 'hostCollege', before: current.hostCollege, after: parsed.data.hostCollege });
    }
    const oldEvents = formatEventsDisplay(current.events, current.otherEventText);
    const newEvents = formatEventsDisplay(parsed.data.events, otherClean);
    if (oldEvents !== newEvents) {
      changes.push({ field: 'events', before: oldEvents, after: newEvents });
    }
    if (current.prizes.join(', ') !== parsed.data.prizes.join(', ')) {
      changes.push({ field: 'prizes', before: current.prizes.join(', '), after: parsed.data.prizes.join(', ') });
    }
    if ((current.awardReceived || '') !== parsed.data.awardReceived) {
  changes.push({
    field: 'awardReceived',
    before: current.awardReceived || '',
    after: parsed.data.awardReceived,
  });
}
    if (current.fromDate !== parsed.data.fromDate) {
      changes.push({ field: 'fromDate', before: current.fromDate, after: parsed.data.fromDate });
    }
    if (current.toDate !== parsed.data.toDate) {
      changes.push({ field: 'toDate', before: current.toDate, after: parsed.data.toDate });
    }

    const updatedAt = new Date().toISOString();
    await ref.set(
      {
        hostCollege: parsed.data.hostCollege,
        events: parsed.data.events,
        otherEventText: otherClean,
        prizes: parsed.data.prizes,
        awardReceived: parsed.data.awardReceived,
        fromDate: parsed.data.fromDate,
        toDate: parsed.data.toDate,
        updatedAt,
        updatedBy: req.authSession!.subjectId,
      },
      { merge: true }
    );
    invalidateCache('certificates');

    if (changes.length > 0) {
      await appendAuditLog({
        actorId: req.authSession!.subjectId,
        actorName: req.authSession!.name,
        actorRole: req.authSession!.role,
        action: 'CERTIFICATE_UPDATED',
        targetType: 'certificate',
        targetId: current.id,
        summary: `Updated certificate ${current.fileName} (${current.rollNo}).`,
        changes,
      });
    }

    const updatedSnap = await ref.get();
    res.json({ certificate: { ...(updatedSnap.data() as CertificateDoc), id: current.id } });
  });

  // Delete certificate (moves Drive file to trash, deletes record, logs change)
  api.delete('/certificates/:id', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const certId = String(req.params.id);
    const ref = getDb().collection(COLLECTIONS.certificates).doc(certId);
    const snap = await ref.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'Certificate not found.' });
      return;
    }
    const cert = snap.data() as CertificateDoc;
    const accounts = await getAllDriveAccountsCached();
    const account = accounts.find((a) => a.id === cert.driveAccountId);

    let driveWarning: string | null = null;
    if (account && account.encryptedRefreshToken) {
      try {
        await trashDriveFile(account, cert.driveFileId);
      } catch (err) {
        driveWarning =
          err instanceof Error
            ? `Record removed, but Drive file could not be moved to trash automatically: ${err.message}`
            : 'Record removed, but Drive file could not be trashed automatically.';
      }
    } else {
      driveWarning = `Record removed, though Drive account (${cert.driveAccountEmail}) is currently disconnected so the file stays in Drive until removed manually.`;
    }

    await ref.delete();
    invalidateCache('certificates');

    await appendAuditLog({
      actorId: req.authSession!.subjectId,
      actorName: req.authSession!.name,
      actorRole: req.authSession!.role,
      action: 'CERTIFICATE_DELETED',
      targetType: 'certificate',
      targetId: certId,
      summary: `Deleted certificate ${cert.fileName} (${cert.rollNo} · ${cert.hostCollege}). File moved to Drive trash.`,
      changes: [],
    });

    res.json({ ok: true, warning: driveWarning });
  });

  // Export Excel report with current filters & sort
  api.post('/certificates/export/excel', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const all = await getAllCertificatesCached();
    const ids: string[] | null = Array.isArray(req.body?.ids) && req.body.ids.length > 0 ? req.body.ids.map(String) : null;
    let certs = filterAndSortCertificates(all, req.body?.filters || {});
    if (ids) {
      const idSet = new Set(ids);
      certs = certs.filter((c) => idSet.has(c.id));
    }
    const rows = buildCertExcelRows(certs);
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Certificates');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const ist = getIstTimestampParts();
    const fileName = `VCET_Certificates_${ist.datePrefix}_${ist.timeFile}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  });

  // Export selected or filtered PDFs as a ZIP archive with ordered INDEX.xlsx
  api.post('/certificates/export/zip', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const [all, accounts] = await Promise.all([getAllCertificatesCached(), getAllDriveAccountsCached()]);
    const ids: string[] | null = Array.isArray(req.body?.ids) && req.body.ids.length > 0 ? req.body.ids.map(String) : null;
    let certs = filterAndSortCertificates(all, req.body?.filters || {});
    if (ids) {
      const idSet = new Set(ids);
      certs = certs.filter((c) => idSet.has(c.id));
    }
    if (certs.length === 0) {
      res.status(400).json({ error: 'No certificates match the current selection or filter.' });
      return;
    }

    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const ist = getIstTimestampParts();
    const zipName = `VCET_Certificates_${ist.datePrefix}_${ist.timeFile}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.on('error', (err: Error) => {
      console.error('[ZIP Export] Archive error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'ZIP export failed.' });
      }
    });
    archive.pipe(res);

    // Add ordered index sheet matching the chosen sort order
    const indexRows = buildCertExcelRows(certs);
    const worksheet = XLSX.utils.json_to_sheet(indexRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Index');
    const indexBuffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    archive.append(indexBuffer, { name: 'INDEX.xlsx' });

    const missingFiles: string[] = [];
    for (let i = 0; i < certs.length; i++) {
      const cert = certs[i];
      const account = accountMap.get(cert.driveAccountId);
      const orderPrefix = String(i + 1).padStart(3, '0');
      const entryName = `${orderPrefix}_${sanitizeDownloadFilename(cert.fileName)}`;
      if (!account || !account.encryptedRefreshToken) {
        missingFiles.push(`${cert.fileName} (Drive account ${cert.driveAccountEmail} is disconnected)`);
        continue;
      }
      try {
        const stream = await getDriveFileStream(account, cert.driveFileId);
        archive.append(stream as unknown as Readable, { name: entryName });
      } catch {
        missingFiles.push(`${cert.fileName} (Unable to fetch from Drive)`);
      }
    }

    if (missingFiles.length > 0) {
      archive.append(
        `The following files could not be included:\n\n${missingFiles.join('\n')}\n`,
        { name: 'MISSING_FILES.txt' }
      );
    }

    await archive.finalize();
  });

  // Audit Change Logs (Faculty & Admin)
  api.get('/audit-logs', requireAuth(['admin', 'faculty']), async (req: Request, res: Response) => {
    const limitNum = Math.min(300, Math.max(20, Number(req.query.limit) || 150));
    const snap = await getDb()
      .collection(COLLECTIONS.auditLogs)
      .orderBy('timestampIso', 'desc')
      .limit(limitNum)
      .get();
    const logs: AuditLogDoc[] = snap.docs.map((d) => ({ ...(d.data() as AuditLogDoc), id: d.id }));
    res.json({ logs });
  });

  app.use('/api', api);
}
