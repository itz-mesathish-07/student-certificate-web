export type UserRole = 'admin' | 'faculty' | 'student';

export const VCET_LOGO_PATH = '/assets/aistudio/WhatsApp_Image_2026-12-22_at_2.59.30_PM_751d37c3.jpeg';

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

export interface SystemStatus {
  firebaseConfigured: boolean;
  firebaseProjectId: string | null;
  firebaseDatabaseId: string;
  firebaseError: string | null;
  googleOAuthConfigured: boolean;
  oauthRedirectUri: string;
  adminExists: boolean;
  canClaimInitialAdmin: boolean;
  todayIst: string;
}

export interface SessionUser {
  subjectId: string;
  role: UserRole;
  name: string;
  email?: string;
  department?: string;
  batch?: string;
  section?: string;
  mustChangePassword: boolean;
}

export interface PortalSettings {
  departments: string[];
  sections: string[];
  batches: string[];
  adminInitialized: boolean;
  updatedAt: string;
}

export interface FacultyMember {
  id: string;
  staffId: string;
  name: string;
  email: string;
  role: 'admin' | 'faculty';
  mustChangePassword: boolean;
  lockedUntil: string | null;
  createdAt: string;
}

export interface StudentAccount {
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

export interface DriveAccount {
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

export interface ClassMapping {
  id: string;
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

export interface CertificateRecord {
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
  fromDate: string;
  toDate: string;
  fileName: string;
  driveAccountId: string;
  driveAccountEmail: string;
  driveFileId: string;
  fileSizeBytes: number;
  uploadedAtIso: string;
  uploadDateIst: string;
  uploadTimeIst: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AuditChange {
  field: string;
  before: string;
  after: string;
}

export interface AuditLogEntry {
  id: string;
  timestampIso: string;
  timestampIst: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'system';
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  changes: AuditChange[];
}

export interface CertificateFilters {
  search: string;
  batch: string;
  department: string;
  section: string;
  eventType: string;
  prize: string;
  dateFrom: string;
  dateTo: string;
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

export interface ImportValidationResult {
  totalRows: number;
  validCount: number;
  duplicateCount: number;
  errorCount: number;
  validPreview: Array<{
    rowNumber: number;
    rollNo: string;
    name: string;
    department: string;
    batch: string;
    section: string;
  }>;
  duplicates: Array<{ rowNumber: number; rollNo: string; name: string; reason: string }>;
  errors: Array<{ rowNumber: number; rollNo: string; name: string; reason: string }>;
}

export function formatEvents(events: string[], otherEventText: string): string {
  return events
    .map((ev) => (ev === 'Any Other' && otherEventText ? `Other: ${otherEventText}` : ev))
    .join(', ');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, exp);
  return `${val.toFixed(exp === 0 ? 0 : 1)} ${units[exp]}`;
}

export function formatDateDisplay(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}
