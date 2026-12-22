/**
 * Owner-Only Admin Password Reset Script
 *
 * Run directly on your trusted machine or server shell with Firebase Admin credentials configured:
 *   npx tsx scripts/reset-admin-password.ts --staff-id ADMIN01 --password "NewStrongPassword!123"
 *
 * Options:
 *   --staff-id <ID>      Admin Staff ID (required)
 *   --password <PASS>    New temporary or permanent password (min 8 chars; required)
 *   --require-change     Force password change at next login (default: true)
 *   --no-require-change  Do not force password change at next login
 */

import 'dotenv/config';
import { COLLECTIONS, appendAuditLog, getDb, revokeUserSessions } from '../server/db.ts';
import { hashPassword } from '../server/security.ts';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

async function main() {
  const staffIdRaw = getArg('--staff-id');
  const newPassword = getArg('--password');
  const noRequireChange = process.argv.includes('--no-require-change');

  if (!staffIdRaw || !newPassword) {
    console.error('Usage: npx tsx scripts/reset-admin-password.ts --staff-id <ID> --password <NewPassword>');
    process.exit(1);
  }
  if (newPassword.length < 8) {
    console.error('Error: Password must be at least 8 characters long.');
    process.exit(1);
  }

  const staffId = staffIdRaw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const db = getDb();
  const ref = db.collection(COLLECTIONS.users).doc(staffId);
  const snap = await ref.get();

  if (!snap.exists) {
    console.error(`Error: Account "${staffId}" does not exist in Firestore.`);
    process.exit(1);
  }
  const existing = snap.data() as { role?: string; name?: string };
  if (existing.role !== 'admin') {
    console.error(`Error: Account "${staffId}" is not an administrator account (role: ${existing.role}).`);
    process.exit(1);
  }

  const passwordHash = await hashPassword(newPassword);
  await ref.set(
    {
      passwordHash,
      mustChangePassword: !noRequireChange,
      failedAttempts: 0,
      lockedUntil: null,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  await revokeUserSessions(staffId, 'admin');
  await appendAuditLog({
    actorId: 'project-owner-cli',
    actorName: 'Project Owner Script',
    actorRole: 'system',
    action: 'ADMIN_PASSWORD_RESET_BY_OWNER',
    targetType: 'faculty',
    targetId: staffId,
    summary: `Admin password for ${staffId} was reset using the owner CLI script.`,
    changes: [],
  });

  console.log(`Success: Password for admin "${staffId}" (${existing.name || ''}) has been reset.`);
  console.log(
    !noRequireChange
      ? 'All existing sessions were revoked. The admin must change this password at next login.'
      : 'All existing sessions were revoked.'
  );
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
