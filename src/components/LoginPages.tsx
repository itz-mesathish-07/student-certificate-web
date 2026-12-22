import React, { useState } from 'react';
import { AlertCircle, ArrowRight, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api';
import type { SessionUser, SystemStatus } from '../types';
import { BrandLogoHeader, PasswordInput } from './Ui';

function FirebaseNotice({ status }: { status: SystemStatus | null }) {
  if (!status || status.firebaseConfigured) return null;
  return (
    <div className="mb-5 p-4 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-sm text-[#9A3412]">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#D9601A]" />
        <div>
          <p className="font-semibold text-[#7C2D12]">Cloud Firestore setup needed</p>
          <p className="mt-1 text-xs leading-relaxed text-[#9A3412]">
            Set <code className="font-mono bg-white/70 px-1 py-0.5 rounded">FIREBASE_PROJECT_ID</code> (and{' '}
            <code className="font-mono bg-white/70 px-1 py-0.5 rounded">FIREBASE_SERVICE_ACCOUNT_JSON</code> on Render)
            in your server environment variables to connect your Firebase project.
          </p>
        </div>
      </div>
    </div>
  );
}

export function StudentLoginPage({
  status,
  onSignedIn,
  onSwitchToFaculty,
}: {
  status: SystemStatus | null;
  onSignedIn: (user: SessionUser) => void;
  onSwitchToFaculty: () => void;
}) {
  const [rollNo, setRollNo] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/student/login', {
        method: 'POST',
        body: JSON.stringify({ rollNo: rollNo.trim().toUpperCase(), password }),
      });
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col justify-center px-4 py-10 animate-page-enter">
      <div className="w-full max-w-3xl mx-auto">
        <BrandLogoHeader subtitle="Student Sign In" />

        <div className="w-full max-w-md mx-auto bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8">
          <FirebaseNotice status={status} />

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="student-roll" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                Roll Number
              </label>
              <input
                id="student-roll"
                type="text"
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value.toUpperCase())}
                placeholder="e.g. 24CS045"
                autoComplete="username"
                required
                className="w-full min-h-[44px] px-3.5 text-sm font-mono uppercase bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] placeholder:normal-case placeholder:font-sans focus:border-[#1E4D92] transition-colors"
              />
            </div>

            <div>
              <label htmlFor="student-password" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                Password
              </label>
              <PasswordInput
                id="student-password"
                value={password}
                onChange={setPassword}
                placeholder="Enter your password"
                autoComplete="current-password"
                required
              />
              <p className="mt-1.5 text-xs text-[#64748B]">
                First-time users sign in with the initial password given by your department.
              </p>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer transition-colors"
            >
              {busy ? 'Signing in...' : 'Sign In as Student'}
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] text-center">
            <button
              type="button"
              onClick={onSwitchToFaculty}
              className="text-sm font-medium text-[#1E4D92] hover:text-[#163A70] hover:underline cursor-pointer"
            >
              Faculty or Admin? Go to Faculty Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FacultyLoginPage({
  status,
  onSignedIn,
  onSwitchToStudent,
  onStatusChanged,
}: {
  status: SystemStatus | null;
  onSignedIn: (user: SessionUser) => void;
  onSwitchToStudent: () => void;
  onStatusChanged: () => void;
}) {
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // First-run admin setup form state (only shown when status.canClaimInitialAdmin is true)
  const [showSetup, setShowSetup] = useState(false);
  const [setupStaffId, setSetupStaffId] = useState('ADMIN01');
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/faculty/login', {
        method: 'POST',
        body: JSON.stringify({ staffId: staffId.trim().toUpperCase(), password }),
      });
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 8) {
      setError('Administrator password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ user: SessionUser }>('/api/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify({
          staffId: setupStaffId.trim().toUpperCase(),
          name: setupName.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
        }),
      });
      onStatusChanged();
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete initial setup.');
    } finally {
      setBusy(false);
    }
  };

  const shouldShowSetup = Boolean(status?.canClaimInitialAdmin && showSetup);

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col justify-center px-4 py-10 animate-page-enter">
      <div className="w-full max-w-3xl mx-auto">
        <BrandLogoHeader subtitle={shouldShowSetup ? 'Initial Administrator Setup' : 'Faculty & Admin Sign In'} />

        <div className="w-full max-w-md mx-auto bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8">
          <FirebaseNotice status={status} />

          {status?.canClaimInitialAdmin && !showSetup && (
            <div className="mb-5 p-4 rounded-xl bg-[#EEF4FC] border border-[#BFDBFE] text-sm">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#1E4D92] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#0F172A]">First-time portal setup</p>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    No administrator account exists yet. Create the first admin account once to lock this setup permanently.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setShowSetup(true);
                    }}
                    className="mt-2.5 text-xs font-semibold text-[#1E4D92] hover:underline cursor-pointer"
                  >
                    Create First Admin Account →
                  </button>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {error}
            </div>
          )}

          {shouldShowSetup ? (
            <form onSubmit={handleSetupAdmin} className="space-y-4">
              <div>
                <label htmlFor="setup-staff" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Admin Staff ID
                </label>
                <input
                  id="setup-staff"
                  type="text"
                  value={setupStaffId}
                  onChange={(e) => setSetupStaffId(e.target.value.toUpperCase())}
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono uppercase bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
                />
              </div>
              <div>
                <label htmlFor="setup-name" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Full Name
                </label>
                <input
                  id="setup-name"
                  type="text"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="e.g. Dr. K. Suresh"
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
                />
              </div>
              <div>
                <label htmlFor="setup-email" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Email (optional)
                </label>
                <input
                  id="setup-email"
                  type="email"
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="faculty@vcet.ac.in"
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
                />
              </div>
              <div>
                <label htmlFor="setup-pw" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Admin Password (min 8 characters)
                </label>
                <PasswordInput id="setup-pw" value={setupPassword} onChange={setSetupPassword} required />
              </div>
              <div>
                <label htmlFor="setup-confirm" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Confirm Password
                </label>
                <PasswordInput id="setup-confirm" value={setupConfirm} onChange={setSetupConfirm} required />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer transition-colors"
              >
                {busy ? 'Creating admin...' : 'Complete Admin Setup'}
              </button>
              <button
                type="button"
                onClick={() => setShowSetup(false)}
                className="w-full text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                Back to Faculty Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="faculty-staff" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Staff ID
                </label>
                <input
                  id="faculty-staff"
                  type="text"
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value.toUpperCase())}
                  placeholder="e.g. CSE012"
                  autoComplete="username"
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono uppercase bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] placeholder:normal-case placeholder:font-sans focus:border-[#1E4D92] transition-colors"
                />
              </div>

              <div>
                <label htmlFor="faculty-password" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  Password
                </label>
                <PasswordInput
                  id="faculty-password"
                  value={password}
                  onChange={setPassword}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer transition-colors"
              >
                {busy ? 'Signing in...' : 'Sign In as Faculty'}
                {!busy && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] text-center">
            <button
              type="button"
              onClick={onSwitchToStudent}
              className="text-sm font-medium text-[#1E4D92] hover:text-[#163A70] hover:underline cursor-pointer"
            >
              Student? Go to Student Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForcedPasswordChangePage({
  user,
  onChanged,
  onLogout,
}: {
  user: SessionUser;
  onChanged: () => void;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Your new password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Please choose a different password from your temporary password.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col justify-center px-4 py-10 animate-page-enter">
      <div className="w-full max-w-md mx-auto bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#EEF4FC] flex items-center justify-center text-[#1E4D92] shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0F172A]">Change Your Password</h1>
            <p className="text-xs text-[#475569]">
              {user.name} · <span className="font-mono">{user.subjectId}</span>
            </p>
          </div>
        </div>
        <p className="text-sm text-[#475569] leading-relaxed mb-5">
          Because you signed in with an initial or temporary password, please set a personal password before using the portal.
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="fpc-current" className="block text-sm font-medium text-[#0F172A] mb-1.5">
              Current / Temporary Password
            </label>
            <PasswordInput id="fpc-current" value={currentPassword} onChange={setCurrentPassword} required />
          </div>
          <div>
            <label htmlFor="fpc-new" className="block text-sm font-medium text-[#0F172A] mb-1.5">
              New Password (min 8 characters)
            </label>
            <PasswordInput id="fpc-new" value={newPassword} onChange={setNewPassword} required />
          </div>
          <div>
            <label htmlFor="fpc-confirm" className="block text-sm font-medium text-[#0F172A] mb-1.5">
              Confirm New Password
            </label>
            <PasswordInput id="fpc-confirm" value={confirmPassword} onChange={setConfirmPassword} required />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Updating...' : 'Save New Password & Continue'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex justify-center">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
