import { initializeApp, getApps, getApp, cert, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  type AuditLogDoc,
  type CertificateDoc,
  type ClassMappingDoc,
  type DriveAccountDoc,
  type FacultyUserDoc,
  type SessionDoc,
  type SettingsDoc,
  type StudentDoc,
} from './types.ts';
import { getIstTimestampParts, hashPassword } from './security.ts';

let firebaseApp: App | null = null;
let firestoreDb: Firestore | null = null;
let initError: string | null = null;

export const DEFAULT_SETTINGS: SettingsDoc = {
  departments: ['CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL', 'AI&DS', 'CSBS'],
  sections: ['A', 'B', 'C', 'D'],
  batches: ['2024-2028', '2025-2029', '2026-2030'],
  adminInitialized: false,
  updatedAt: new Date().toISOString(),
};

export const COLLECTIONS = {
  users: 'users',
  students: 'students',
  sessions: 'sessions',
  settings: 'settings',
  driveAccounts: 'driveAccounts',
  classMappings: 'classMappings',
  certificates: 'certificates',
  auditLogs: 'auditLogs',
} as const;

export function getFirebaseStatus(): { configured: boolean; projectId: string | null; databaseId: string; error: string | null } {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || null;
  const databaseId = process.env.FIREBASE_DATABASE_ID?.trim() || '(default)';
  if (!projectId) {
    return {
      configured: false,
      projectId: null,
      databaseId,
      error: 'FIREBASE_PROJECT_ID is not configured on the server yet.',
    };
  }
  try {
    getDb();
    return { configured: true, projectId, databaseId, error: null };
  } catch (err) {
    return {
      configured: false,
      projectId,
      databaseId,
      error: err instanceof Error ? err.message : 'Unable to initialize Firebase Admin SDK.',
    };
  }
}

export function getDb(): Firestore {
  if (firestoreDb) return firestoreDb;
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw new Error('Firebase is not configured. Set FIREBASE_PROJECT_ID in server environment variables.');
  }
  try {
    if (getApps().length > 0) {
      firebaseApp = getApp();
    } else {
      const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
      if (saJson) {
        const parsed = JSON.parse(saJson);
        firebaseApp = initializeApp({
          credential: cert(parsed),
          projectId,
        });
      } else {
        firebaseApp = initializeApp({ projectId });
      }
    }
    const dbId = process.env.FIREBASE_DATABASE_ID?.trim();
    firestoreDb = dbId && dbId !== '(default)' ? getFirestore(firebaseApp, dbId) : getFirestore(firebaseApp);
    initError = null;
    return firestoreDb;
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize Firestore Admin SDK.';
    throw new Error(initError);
  }
}

// ============================================================================
// Server-Side In-Memory Cache (protects Firestore 50,000 daily free read limit)
// ============================================================================

interface CacheEntry<T> {
  data: T;
  loadedAt: number;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes; always invalidated immediately on writes

const cache: {
  settings: CacheEntry<SettingsDoc> | null;
  certificates: CacheEntry<CertificateDoc[]> | null;
  driveAccounts: CacheEntry<DriveAccountDoc[]> | null;
  classMappings: CacheEntry<ClassMappingDoc[]> | null;
  users: CacheEntry<FacultyUserDoc[]> | null;
  students: CacheEntry<StudentDoc[]> | null;
  adminCountChecked: boolean;
} = {
  settings: null,
  certificates: null,
  driveAccounts: null,
  classMappings: null,
  users: null,
  students: null,
  adminCountChecked: false,
};

function isFresh<T>(entry: CacheEntry<T> | null): entry is CacheEntry<T> {
  return Boolean(entry && Date.now() - entry.loadedAt < CACHE_TTL_MS);
}

export function invalidateCache(key: keyof typeof cache): void {
  if (key === 'adminCountChecked') {
    cache.adminCountChecked = false;
  } else {
    cache[key] = null;
  }
}

export function invalidateAllCaches(): void {
  cache.settings = null;
  cache.certificates = null;
  cache.driveAccounts = null;
  cache.classMappings = null;
  cache.users = null;
  cache.students = null;
}

export async function getSettingsCached(): Promise<SettingsDoc> {
  if (isFresh(cache.settings)) return cache.settings.data;
  const db = getDb();
  const ref = db.collection(COLLECTIONS.settings).doc('portal');
  const snap = await ref.get();
  if (!snap.exists) {
    const initial: SettingsDoc = { ...DEFAULT_SETTINGS, updatedAt: new Date().toISOString() };
    await ref.set(initial);
    cache.settings = { data: initial, loadedAt: Date.now() };
    return initial;
  }
  const data = snap.data() as SettingsDoc;
  const merged: SettingsDoc = {
    departments: Array.isArray(data.departments) && data.departments.length > 0 ? data.departments : DEFAULT_SETTINGS.departments,
    sections: Array.isArray(data.sections) && data.sections.length > 0 ? data.sections : DEFAULT_SETTINGS.sections,
    batches: Array.isArray(data.batches) && data.batches.length > 0 ? data.batches : DEFAULT_SETTINGS.batches,
    adminInitialized: Boolean(data.adminInitialized),
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
  cache.settings = { data: merged, loadedAt: Date.now() };
  return merged;
}

export async function updateSettings(partial: Partial<SettingsDoc>): Promise<SettingsDoc> {
  const current = await getSettingsCached();
  const next: SettingsDoc = {
    ...current,
    ...partial,
    updatedAt: new Date().toISOString(),
  };
  await getDb().collection(COLLECTIONS.settings).doc('portal').set(next, { merge: true });
  cache.settings = { data: next, loadedAt: Date.now() };
  return next;
}

export async function getAllUsersCached(): Promise<FacultyUserDoc[]> {
  if (isFresh(cache.users)) return cache.users.data;
  const snap = await getDb().collection(COLLECTIONS.users).get();
  const rows: FacultyUserDoc[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<FacultyUserDoc, 'id'>),
    id: doc.id,
  }));
  rows.sort((a, b) => a.staffId.localeCompare(b.staffId));
  cache.users = { data: rows, loadedAt: Date.now() };
  return rows;
}

export async function getAllStudentsCached(): Promise<StudentDoc[]> {
  if (isFresh(cache.students)) return cache.students.data;
  const snap = await getDb().collection(COLLECTIONS.students).get();
  const rows: StudentDoc[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<StudentDoc, 'id'>),
    id: doc.id,
  }));
  rows.sort((a, b) => a.rollNo.localeCompare(b.rollNo));
  cache.students = { data: rows, loadedAt: Date.now() };
  return rows;
}

export async function getAllDriveAccountsCached(): Promise<DriveAccountDoc[]> {
  if (isFresh(cache.driveAccounts)) return cache.driveAccounts.data;
  const snap = await getDb().collection(COLLECTIONS.driveAccounts).get();
  const rows: DriveAccountDoc[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<DriveAccountDoc, 'id'>),
    id: doc.id,
  }));
  rows.sort((a, b) => a.email.localeCompare(b.email));
  cache.driveAccounts = { data: rows, loadedAt: Date.now() };
  return rows;
}

export async function getAllClassMappingsCached(): Promise<ClassMappingDoc[]> {
  if (isFresh(cache.classMappings)) return cache.classMappings.data;
  const snap = await getDb().collection(COLLECTIONS.classMappings).get();
  const rows: ClassMappingDoc[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<ClassMappingDoc, 'id'>),
    id: doc.id,
  }));
  rows.sort((a, b) => `${a.department} ${a.batch} ${a.section}`.localeCompare(`${b.department} ${b.batch} ${b.section}`));
  cache.classMappings = { data: rows, loadedAt: Date.now() };
  return rows;
}

export async function getAllCertificatesCached(): Promise<CertificateDoc[]> {
  if (isFresh(cache.certificates)) return cache.certificates.data;
  const snap = await getDb().collection(COLLECTIONS.certificates).get();
  const rows: CertificateDoc[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<CertificateDoc, 'id'>),
    id: doc.id,
  }));
  // Default order: upload time, oldest first
  rows.sort((a, b) => a.uploadedAtIso.localeCompare(b.uploadedAtIso));
  cache.certificates = { data: rows, loadedAt: Date.now() };
  return rows;
}

export async function appendAuditLog(entry: Omit<AuditLogDoc, 'id' | 'timestampIso' | 'timestampIst'>): Promise<void> {
  const ist = getIstTimestampParts();
  const ref = getDb().collection(COLLECTIONS.auditLogs).doc();
  const doc: AuditLogDoc = {
    ...entry,
    id: ref.id,
    timestampIso: ist.iso,
    timestampIst: ist.fullDisplay,
  };
  await ref.set(doc);
}

export async function revokeUserSessions(subjectId: string, role?: SessionDoc['role']): Promise<void> {
  const db = getDb();
  let query = db.collection(COLLECTIONS.sessions).where('subjectId', '==', subjectId);
  if (role) {
    query = query.where('role', '==', role);
  }
  const snap = await query.get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
}

export async function hasAnyAdmin(): Promise<boolean> {
  const users = await getAllUsersCached();
  return users.some((u) => u.role === 'admin');
}

// Optional env-driven admin bootstrap (runs once safely if env credentials are provided and no admin exists)
export async function ensureEnvAdminIfConfigured(): Promise<void> {
  if (cache.adminCountChecked) return;
  const staffIdRaw = process.env.INITIAL_ADMIN_STAFF_ID?.trim();
  const password = process.env.INITIAL_ADMIN_PASSWORD?.trim();
  if (!staffIdRaw || !password) {
    cache.adminCountChecked = true;
    return;
  }
  const status = getFirebaseStatus();
  if (!status.configured) return;

  try {
    const adminExists = await hasAnyAdmin();
    if (!adminExists) {
      const staffId = staffIdRaw.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const passwordHash = await hashPassword(password);
      const now = new Date().toISOString();
      const doc: FacultyUserDoc = {
        id: staffId,
        staffId,
        name: process.env.INITIAL_ADMIN_NAME?.trim() || 'Portal Administrator',
        email: process.env.INITIAL_ADMIN_EMAIL?.trim() || '',
        role: 'admin',
        passwordHash,
        mustChangePassword: false,
        failedAttempts: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      };
      await getDb().collection(COLLECTIONS.users).doc(staffId).set(doc);
      await updateSettings({ adminInitialized: true });
      invalidateCache('users');
      await appendAuditLog({
        actorId: 'system',
        actorName: 'System Bootstrap',
        actorRole: 'system',
        action: 'ADMIN_INITIALIZED',
        targetType: 'faculty',
        targetId: staffId,
        summary: `Initial admin account ${staffId} created from server environment variables.`,
        changes: [],
      });
    }
    cache.adminCountChecked = true;
  } catch (err) {
    console.warn('[Bootstrap] Skipping env admin initialization:', err instanceof Error ? err.message : err);
  }
}
