import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api';
import type { FacultyMember, PortalSettings, SessionUser } from '../../types';
import { ConfirmDialog, Modal, PasswordInput } from '../Ui';
import { ResetPasswordModal } from './StudentsTab';

export function AdminSettingsTab({
  currentUser,
  settings,
  onSettingsChanged,
  onNotify,
}: {
  currentUser: SessionUser;
  settings: PortalSettings | null;
  onSettingsChanged: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [faculty, setFaculty] = useState<FacultyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [resetTarget, setResetTarget] = useState<FacultyMember | null>(null);
  const [removeTarget, setRemoveTarget] = useState<FacultyMember | null>(null);

  const [deptText, setDeptText] = useState('');
  const [secText, setSecText] = useState('');
  const [savingLists, setSavingLists] = useState(false);

  const loadFaculty = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ faculty: FacultyMember[] }>('/api/faculty');
      setFaculty(res.faculty);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load faculty accounts.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadFaculty();
  }, [loadFaculty]);

  useEffect(() => {
    if (!settings) return;
    setDeptText(settings.departments.join(', '));
    setSecText(settings.sections.join(', '));
  }, [settings]);

  const handleSaveDepartments = async () => {
    const list = deptText
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean);
    if (list.length === 0) {
      onNotify('error', 'Enter at least one department.');
      return;
    }
    setSavingLists(true);
    try {
      await apiRequest('/api/settings/departments', {
        method: 'PUT',
        body: JSON.stringify({ departments: list }),
      });
      onNotify('success', 'Department list updated.');
      onSettingsChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update departments.');
    } finally {
      setSavingLists(false);
    }
  };

  const handleSaveSections = async () => {
    const list = secText
      .split(',')
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean);
    if (list.length === 0) {
      onNotify('error', 'Enter at least one section.');
      return;
    }
    setSavingLists(true);
    try {
      await apiRequest('/api/settings/sections', {
        method: 'PUT',
        body: JSON.stringify({ sections: list }),
      });
      onNotify('success', 'Section list updated.');
      onSettingsChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not update sections.');
    } finally {
      setSavingLists(false);
    }
  };

  const handleRemoveFaculty = async () => {
    if (!removeTarget) return;
    try {
      await apiRequest(`/api/faculty/${encodeURIComponent(removeTarget.staffId)}`, {
        method: 'DELETE',
      });
      onNotify('success', `Removed ${removeTarget.name} (${removeTarget.staffId}).`);
      setRemoveTarget(null);
      await loadFaculty();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to remove faculty member.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Faculty Accounts */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Faculty & Admin Accounts</h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Faculty sign in with their Staff ID and must change temporary passwords at next login.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[42px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Faculty
          </button>
        </div>

        {loading ? (
          <div className="h-24 bg-[#F1F5F9] rounded-xl animate-pulse" />
        ) : (
          <div className="overflow-x-auto table-scroll border border-[#E2E8F0] rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                  <th className="py-3 pl-4 pr-3">Staff ID</th>
                  <th className="py-3 px-3">Name</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {faculty.map((f) => {
                  const isSelf = f.staffId === currentUser.subjectId;
                  return (
                    <tr key={f.staffId} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 pl-4 pr-3 font-mono text-xs font-medium text-[#0F172A] whitespace-nowrap">
                        {f.staffId}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[#0F172A]">{f.name}</div>
                        {f.email && <div className="text-xs text-[#64748B]">{f.email}</div>}
                      </td>
                      <td className="py-3 px-3 text-xs capitalize text-[#475569]">{f.role}</td>
                      <td className="py-3 px-3 text-xs">
                        {f.mustChangePassword ? (
                          <span className="text-[#B45309]">Temp password</span>
                        ) : (
                          <span className="text-[#15803D]">Active</span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setResetTarget(f)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E4D92] hover:bg-[#EEF4FC] rounded-lg cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" /> Reset Password
                          </button>
                          {!isSelf && (
                            <button
                              type="button"
                              onClick={() => setRemoveTarget(f)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Master Departments & Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-[#0F172A]">Departments</h3>
          <p className="text-xs text-[#475569]">Comma-separated department codes used in Excel imports and filters.</p>
          <textarea
            rows={3}
            value={deptText}
            onChange={(e) => setDeptText(e.target.value)}
            className="w-full p-3 text-sm font-mono bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
          />
          <button
            type="button"
            onClick={handleSaveDepartments}
            disabled={savingLists}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer"
          >
            Save Departments
          </button>
        </section>

        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-semibold text-[#0F172A]">Sections</h3>
          <p className="text-xs text-[#475569]">Comma-separated section labels (for example: A, B, C, D).</p>
          <textarea
            rows={3}
            value={secText}
            onChange={(e) => setSecText(e.target.value)}
            className="w-full p-3 text-sm font-mono bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
          />
          <button
            type="button"
            onClick={handleSaveSections}
            disabled={savingLists}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer"
          >
            Save Sections
          </button>
        </section>
      </div>

      <AddFacultyModal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onCreated={async (msg) => {
          setShowAdd(false);
          onNotify('success', msg);
          await loadFaculty();
        }}
      />

      <ResetPasswordModal
        open={Boolean(resetTarget)}
        title={resetTarget ? `Reset Password — ${resetTarget.staffId}` : ''}
        description={
          resetTarget
            ? `Set a temporary password for ${resetTarget.name}. They will be asked to change it on next login.`
            : ''
        }
        minLength={8}
        onClose={() => setResetTarget(null)}
        onSubmit={async (tempPw) => {
          if (!resetTarget) return;
          await apiRequest(`/api/faculty/${encodeURIComponent(resetTarget.staffId)}/reset-password`, {
            method: 'POST',
            body: JSON.stringify({ temporaryPassword: tempPw }),
          });
          setResetTarget(null);
          onNotify('success', `Temporary password set for ${resetTarget.staffId}.`);
          await loadFaculty();
        }}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove Faculty Account?"
        message={
          removeTarget
            ? `Remove ${removeTarget.name} (${removeTarget.staffId})? Their active session will end immediately. Past change log entries remain intact.`
            : ''
        }
        confirmLabel="Remove Account"
        destructive
        onConfirm={handleRemoveFaculty}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}

function AddFacultyModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (msg: string) => void;
}) {
  const [staffId, setStaffId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'faculty' | 'admin'>('faculty');
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setStaffId('');
      setName('');
      setEmail('');
      setRole('faculty');
      setTemporaryPassword('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiRequest('/api/faculty', {
        method: 'POST',
        body: JSON.stringify({
          staffId: staffId.trim().toUpperCase(),
          name: name.trim(),
          email: email.trim(),
          role,
          temporaryPassword,
        }),
      });
      onCreated(`Added ${role} account ${staffId.trim().toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add faculty member.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="Add Faculty Account" onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">Staff ID</label>
          <input
            type="text"
            value={staffId}
            onChange={(e) => setStaffId(e.target.value.toUpperCase())}
            placeholder="e.g. CSE015"
            required
            className="w-full min-h-[42px] px-3 font-mono uppercase text-sm bg-white border border-[#CBD5E1] rounded-lg"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">Full Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">Email (optional)</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">Role</label>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as 'faculty' | 'admin')}
            className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          >
            <option value="faculty">Faculty</option>
            <option value="admin">Administrator</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">Temporary Password (min 8 chars)</label>
          <PasswordInput id="add-fac-pw" value={temporaryPassword} onChange={setTemporaryPassword} required />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 min-h-[40px] text-sm border border-[#E2E8F0] rounded-lg cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer">
            {busy ? 'Creating...' : 'Create Account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
