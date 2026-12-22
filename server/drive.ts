import { google, type drive_v3 } from 'googleapis';
import { Readable } from 'stream';
import { decryptSecret, encryptSecret, getBaseAppUrl } from './security.ts';
import { type DriveAccountDoc } from './types.ts';
import { COLLECTIONS, getDb, invalidateCache } from './db.ts';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export function isGoogleOAuthConfigured(): boolean {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return Boolean(clientId && clientSecret);
}

export function getOAuthRedirectUri(): string {
  return `${getBaseAppUrl()}/auth/callback`;
}

export function createOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.');
  }
  return new google.auth.OAuth2(clientId, clientSecret, getOAuthRedirectUri());
}

export function buildDriveAuthUrl(state: string): string {
  const oauth2Client = createOAuthClient();
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent select_account',
    scope: GOOGLE_DRIVE_SCOPES,
    state,
    include_granted_scopes: true,
  });
}

export async function exchangeCodeAndFetchProfile(code: string): Promise<{
  email: string;
  displayName: string;
  refreshToken: string;
  storageUsedBytes: number;
  storageLimitBytes: number | null;
}> {
  const oauth2Client = createOAuthClient();
  const { tokens } = await oauth2Client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error(
      'Google did not return a refresh token. Please remove prior access for this app in your Google account settings and reconnect, ensuring you allow offline access.'
    );
  }
  oauth2Client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
  const userInfo = await oauth2.userinfo.get();
  const email = userInfo.data.email;
  if (!email) {
    throw new Error('Unable to read the Google account email address.');
  }
  const displayName = userInfo.data.name || email.split('@')[0];

  const drive = google.drive({ version: 'v3', auth: oauth2Client });
  const about = await drive.about.get({ fields: 'storageQuota' });
  const quota = about.data.storageQuota;
  const storageUsedBytes = Number(quota?.usage || 0);
  const storageLimitBytes = quota?.limit ? Number(quota.limit) : null;

  return {
    email: email.toLowerCase(),
    displayName,
    refreshToken: tokens.refresh_token,
    storageUsedBytes,
    storageLimitBytes,
  };
}

function getDriveClientForAccount(account: DriveAccountDoc): drive_v3.Drive {
  const oauth2Client = createOAuthClient();
  const refreshToken = decryptSecret(account.encryptedRefreshToken);
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  return google.drive({ version: 'v3', auth: oauth2Client });
}

export async function refreshAccountQuota(account: DriveAccountDoc): Promise<{
  status: 'connected' | 'disconnected';
  storageUsedBytes: number;
  storageLimitBytes: number | null;
  lastError: string | null;
}> {
  try {
    const drive = getDriveClientForAccount(account);
    const about = await drive.about.get({ fields: 'storageQuota' });
    const quota = about.data.storageQuota;
    const storageUsedBytes = Number(quota?.usage || 0);
    const storageLimitBytes = quota?.limit ? Number(quota.limit) : null;
    const now = new Date().toISOString();
    await getDb().collection(COLLECTIONS.driveAccounts).doc(account.id).set(
      {
        status: 'connected',
        lastError: null,
        storageUsedBytes,
        storageLimitBytes,
        lastCheckedAt: now,
      },
      { merge: true }
    );
    invalidateCache('driveAccounts');
    return { status: 'connected', storageUsedBytes, storageLimitBytes, lastError: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach Google Drive for this account.';
    const now = new Date().toISOString();
    await getDb().collection(COLLECTIONS.driveAccounts).doc(account.id).set(
      {
        status: 'disconnected',
        lastError: msg,
        lastCheckedAt: now,
      },
      { merge: true }
    );
    invalidateCache('driveAccounts');
    return {
      status: 'disconnected',
      storageUsedBytes: account.storageUsedBytes,
      storageLimitBytes: account.storageLimitBytes,
      lastError: msg,
    };
  }
}

export function encryptRefreshToken(token: string): string {
  return encryptSecret(token);
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function verifyFolderExists(drive: drive_v3.Drive, folderId: string | null | undefined): Promise<boolean> {
  if (!folderId) return false;
  try {
    const res = await drive.files.get({ fileId: folderId, fields: 'id, trashed, mimeType' });
    return Boolean(res.data.id && !res.data.trashed && res.data.mimeType === 'application/vnd.google-apps.folder');
  } catch {
    return false;
  }
}

async function findOrCreateFolder(drive: drive_v3.Drive, name: string, parentId?: string): Promise<string> {
  const escaped = escapeDriveQueryValue(name);
  const parentClause = parentId ? ` and '${escapeDriveQueryValue(parentId)}' in parents` : ` and 'root' in parents`;
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escaped}' and trashed = false${parentClause}`;
  const list = await drive.files.list({
    q,
    fields: 'files(id, name)',
    pageSize: 5,
    spaces: 'drive',
  });
  if (list.data.files && list.data.files.length > 0 && list.data.files[0].id) {
    return list.data.files[0].id;
  }
  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    },
    fields: 'id',
  });
  if (!created.data.id) {
    throw new Error(`Failed to create Drive folder "${name}".`);
  }
  return created.data.id;
}

export async function ensureClassFolderPath(
  account: DriveAccountDoc,
  department: string,
  batch: string,
  section: string,
  cachedIds: { departmentFolderId?: string | null; batchFolderId?: string | null; sectionFolderId?: string | null }
): Promise<{
  departmentFolderId: string;
  batchFolderId: string;
  sectionFolderId: string;
}> {
  const drive = getDriveClientForAccount(account);
  let departmentFolderId = cachedIds.departmentFolderId || null;
  let batchFolderId = cachedIds.batchFolderId || null;
  let sectionFolderId = cachedIds.sectionFolderId || null;

  if (!(await verifyFolderExists(drive, departmentFolderId))) {
    departmentFolderId = await findOrCreateFolder(drive, department);
    batchFolderId = null;
    sectionFolderId = null;
  }
  if (!(await verifyFolderExists(drive, batchFolderId))) {
    batchFolderId = await findOrCreateFolder(drive, batch, departmentFolderId!);
    sectionFolderId = null;
  }
  if (!(await verifyFolderExists(drive, sectionFolderId))) {
    sectionFolderId = await findOrCreateFolder(drive, section, batchFolderId!);
  }

  return {
    departmentFolderId: departmentFolderId!,
    batchFolderId: batchFolderId!,
    sectionFolderId: sectionFolderId!,
  };
}

export async function uploadPdfToDrive(
  account: DriveAccountDoc,
  folderId: string,
  fileName: string,
  pdfBuffer: Buffer
): Promise<{ driveFileId: string }> {
  const drive = getDriveClientForAccount(account);
  const res = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: [folderId],
    },
    media: {
      mimeType: 'application/pdf',
      body: Readable.from(pdfBuffer),
    },
    fields: 'id, name, size',
  });
  if (!res.data.id) {
    throw new Error('Google Drive upload succeeded without returning a file ID.');
  }
  return { driveFileId: res.data.id };
}

export async function trashDriveFile(account: DriveAccountDoc, driveFileId: string): Promise<void> {
  const drive = getDriveClientForAccount(account);
  await drive.files.update({
    fileId: driveFileId,
    requestBody: { trashed: true },
  });
}

export async function deleteDriveFileRollback(account: DriveAccountDoc, driveFileId: string): Promise<void> {
  const drive = getDriveClientForAccount(account);
  await drive.files.delete({ fileId: driveFileId });
}

export async function getDriveFileStream(account: DriveAccountDoc, driveFileId: string): Promise<NodeJS.ReadableStream> {
  const drive = getDriveClientForAccount(account);
  const res = await drive.files.get(
    { fileId: driveFileId, alt: 'media' },
    { responseType: 'stream' }
  );
  return res.data as unknown as NodeJS.ReadableStream;
}

export async function checkDriveQuotaAndReady(account: DriveAccountDoc, requiredBytes: number): Promise<void> {
  const status = await refreshAccountQuota(account);
  if (status.status !== 'connected') {
    throw new Error(`Google Drive account (${account.email}) is disconnected or needs reconnection. No record was saved.`);
  }
  if (status.storageLimitBytes !== null) {
    const remaining = status.storageLimitBytes - status.storageUsedBytes;
    if (remaining < requiredBytes + 1024 * 1024) {
      throw new Error(
        `Google Drive account (${account.email}) does not have enough free storage space for this file. Please assign another account.`
      );
    }
  }
}
