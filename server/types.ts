export type UserRole = 'admin' | 'faculty' | 'student';

export interface FacultyUserDoc {
  id: string; // Firestore doc ID (normalized staffId)
  staffId: string;
  name: string;
  email: string;
  role: 'admin' | 'faculty';
  passwordHash: string;
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentDoc {
  id: string; // Firestore doc ID (uppercase rollNo)
  rollNo: string;
  name: string;
  department: string;
  batch: string;
  section: string;
  passwordHash: string;
  mustChangePassword: boolean;
  failedAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDoc {
  id: string; // SHA-256 hash of raw session token
  subjectId: string;
  role: UserRole;
  displayName: string;
  expiresAt: string;
  createdAt: string;
}

export interface SettingsDoc {
  departments: string[];
  sections: string[];
  batches: string[];
  adminInitialized: boolean;
  updatedAt: string;
}

export interface DriveAccountDoc {
  id: string;
  email: string;
  displayName: string;
  encryptedRefreshToken: string;
  status: 'connected' | 'disconnected';
  lastError: string | null;
  storageUsedBytes: number;
  storageLimitBytes: number | null;
  lastCheckedAt: string;
  connectedBy: string;
  createdAt: string;
}

export interface ClassMappingDoc {
  id: string; // `${department}__${batch}__${section}` sanitized
  department: string;
  batch: string;
  section: string;
  driveAccountId: string;
  departmentFolderId: string | null;
  batchFolderId: string | null;
  sectionFolderId: string | null;
  updatedBy: string;
  updatedAt: string;
}

export const EVENT_OPTIONS = [
  'Paper Presentation',
  'Project Presentation',
  'Technical Events',
  'Non Technical Events',
  'Any Other',
] as const;

export const PRIZE_OPTIONS = [
  'I Prize',
  'II Prize',
  'III Prize',
  'Participation Only',
] as const;

export interface CertificateDoc {
  id: string;
  rollNo: string;
  studentName: string;
  department: string;
  batch: string;
  section: string;
  hostCollege: string;
  events: string[];
  otherEventText: string;
  prizes: string[];
  awardReceived: string;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  fileName: string;
  driveAccountId: string;
  driveAccountEmail: string;
  driveFileId: string;
  fileSizeBytes: number;
  uploadedAtIso: string;
  uploadDateIst: string; // DD-MM-YYYY
  uploadTimeIst: string; // HH:MM:SS
  updatedAt: string;
  updatedBy: string;
}

export interface AuditChange {
  field: string;
  before: string;
  after: string;
}

export interface AuditLogDoc {
  id: string;
  timestampIso: string;
  timestampIst: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'system';
  action: string;
  targetType: 'certificate' | 'student' | 'faculty' | 'drive' | 'class_mapping' | 'settings' | 'auth';
  targetId: string;
  summary: string;
  changes: AuditChange[];
}

export interface AuthenticatedSession {
  tokenHash: string;
  subjectId: string;
  role: UserRole;
  name: string;
  mustChangePassword: boolean;
  department?: string;
  batch?: string;
  section?: string;
  email?: string;
}

export interface PublicFacultyUser {
  id: string;
  staffId: string;
  name: string;
  email: string;
  role: 'admin' | 'faculty';
  mustChangePassword: boolean;
  lockedUntil: string | null;
  createdAt: string;
}

export interface PublicStudent {
  id: string;
  rollNo: string;
  name: string;
  department: string;
  batch: string;
  section: string;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicDriveAccount {
  id: string;
  email: string;
  displayName: string;
  status: 'connected' | 'disconnected';
  lastError: string | null;
  storageUsedBytes: number;
  storageLimitBytes: number | null;
  lastCheckedAt: string;
  connectedBy: string;
  assignedClassCount?: number;
}
