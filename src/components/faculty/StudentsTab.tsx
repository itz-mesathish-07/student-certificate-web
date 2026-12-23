import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  Pencil,
  Plus,
  Search,
  Upload,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../api';
import type {
  ImportValidationResult,
  PortalSettings,
  StudentAccount,
} from '../../types';
import { Modal, PasswordInput } from '../Ui';

export function StudentsTab({
  settings,
  onNotify,
}: {
  settings: PortalSettings | null;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [students, setStudents] = useState<StudentAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [section, setSection] = useState('');

  // Import state
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Add / Edit / Reset / Delete state
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<StudentAccount | null>(null);
  const [resetTarget, setResetTarget] = useState<StudentAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentAccount | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (department) qs.set('department', department);
      if (batch) qs.set('batch', batch);
      if (section) qs.set('section', section);

      const res = await apiRequest<{
        total: number;
        students: StudentAccount[];
      }>(`/api/students?${qs.toString()}`);

      setStudents(res.students);
      setTotal(res.total);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Unable to load students.'
      );
    } finally {
      setLoading(false);
    }
  }, [search, department, batch, section, onNotify]);

  useEffect(() => {
    const t = setTimeout(loadStudents, 150);
    return () => clearTimeout(t);
  }, [loadStudents]);

  // Delete student
  const handleDeleteStudent = async () => {
    if (!deleteTarget || deleteBusy) return;

    setDeleteBusy(true);
    setDeleteError(null);

    try {
      await apiRequest(
        `/api/students/${encodeURIComponent(deleteTarget.rollNo)}`,
        { method: 'DELETE' }
      );

      const deletedRollNo = deleteTarget.rollNo;
      setDeleteTarget(null);
      onNotify('success', `Student ${deletedRollNo} deleted successfully.`);
      await loadStudents();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete student.'
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleValidateImport = async (file: File) => {
    setImportError(null);
    setValidation(null);
    setImportFile(file);
    setImportBusy(true);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await apiRequest<ImportValidationResult>(
        '/api/students/import/validate',
        {
          method: 'POST',
          body: formData,
        }
      );

      setValidation(res);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not validate Excel file.'
      );
    } finally {
      setImportBusy(false);
    }
  };

  const handleCommitImport = async () => {
    if (!importFile) return;

    setImportBusy(true);
    setImportError(null);

    try {
      const formData = new FormData();
      formData.append('file', importFile);

      const res = await apiRequest<{
        createdCount: number;
        duplicateCount: number;
        errorCount: number;
      }>('/api/students/import/commit', {
        method: 'POST',
        body: formData,
      });

      onNotify(
        'success',
        `Created ${res.createdCount} student account(s). Skipped ${res.duplicateCount} duplicate(s) and ${res.errorCount} invalid row(s).`
      );

      setShowImport(false);
      setImportFile(null);
      setValidation(null);
      await loadStudents();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student roll number or name..."
              className="w-full min-h-[42px] pl-10 pr-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportFile(null);
                setValidation(null);
                setImportError(null);
                setShowImport(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Import Excel
            </button>

            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Student
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All departments</option>
            {(settings?.departments || []).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={batch}
            onChange={(e) => setBatch(e.target.value)}
            className="min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All batches</option>
            {(settings?.batches || []).map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <select
            value={section}
            onChange={(e) => setSection(e.target.value)}
            className="min-h-[38px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All sections</option>
            {(settings?.sections || []).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <p className="text-xs text-[#64748B] tabular-nums">
          Showing {students.length} of {total} student accounts.
        </p>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 bg-[#F1F5F9] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center">
          <p className="text-base font-semibold text-[#0F172A]">
            No student accounts yet
          </p>
          <p className="text-sm text-[#64748B] mt-1">
            Upload an Excel sheet with columns: Roll Number, Name, Department,
            Batch, Section, Initial Password.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto table-scroll">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                  <th className="py-3 pl-4 pr-3">Roll Number</th>
                  <th className="py-3 px-3">Name</th>
                  <th className="py-3 px-3">Class</th>
                  <th className="py-3 px-3">Password State</th>
                  <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {students.map((s) => (
                  <tr key={s.rollNo} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pl-4 pr-3 font-mono text-xs font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                      {s.rollNo}
                    </td>

                    <td className="py-3 px-3 text-[#0F172A] font-medium">
                      {s.name}
                    </td>

                    <td className="py-3 px-3 text-xs text-[#475569] tabular-nums whitespace-nowrap">
                      {s.department} · {s.batch} · Sec {s.section}
                    </td>

                    <td className="py-3 px-3 text-xs">
                      {s.lockedUntil && new Date(s.lockedUntil).getTime() > Date.now() ? (
                        <span className="text-[#B91C1C] font-medium">Locked</span>
                      ) : s.mustChangePassword ? (
                        <span className="text-[#B45309]">Initial / Temp password</span>
                      ) : (
                        <span className="text-[#15803D]">Set by student</span>
                      )}
                    </td>

                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(s);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:text-[#991B1B] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditing(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => setResetTarget(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E4D92] hover:bg-[#EEF4FC] rounded-lg cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset Password
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Student Account"
        onClose={() => {
          if (!deleteBusy) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl">
            <Trash2 className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#991B1B]">
                Are you sure you want to delete this student?
              </p>
              <p className="text-sm text-[#7F1D1D] mt-1">
                This action cannot be undone.
              </p>
            </div>
          </div>

          {deleteTarget && (
            <div className="p-3 border border-[#E2E8F0] rounded-lg space-y-1">
              <p className="text-sm text-[#64748B]">Student name</p>
              <p className="text-sm font-semibold text-[#0F172A]">
                {deleteTarget.name}
              </p>
              <p className="text-sm text-[#64748B] mt-2">Roll number</p>
              <p className="text-sm font-mono font-semibold text-[#0F172A]">
                {deleteTarget.rollNo}
              </p>
            </div>
          )}

          {deleteError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {deleteError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={deleteBusy}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              className="px-4 py-2 min-h-[40px] text-sm border border-[#E2E8F0] rounded-lg cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={deleteBusy}
              onClick={handleDeleteStudent}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {deleteBusy ? 'Deleting...' : 'Delete Student'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Excel Import Modal */}
      <Modal
        open={showImport}
        title="Import Student Accounts (Excel)"
        onClose={() => setShowImport(false)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#475569]">
            Required columns: <strong className="text-[#0F172A]">Roll Number,
            Name, Department, Batch, Section, Initial Password</strong>.
            Duplicate roll numbers are skipped and reported automatically.
          </p>

          <div
            onClick={() => fileRef.current?.click()}
            className="border-2 border-dashed border-[#CBD5E1] hover:border-[#1E4D92] rounded-xl p-6 text-center bg-[#F8FAFC] cursor-pointer transition-colors"
          >
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleValidateImport(f);
              }}
            />

            <Upload className="w-6 h-6 text-[#64748B] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#0F172A]">
              {importFile ? importFile.name : 'Choose Excel (.xlsx, .xls) or CSV file'}
            </p>
            <p className="text-xs text-[#64748B] mt-1">
              Rows are validated before any accounts are created.
            </p>
          </div>

          {importBusy && !validation && (
            <p className="text-sm text-[#475569] text-center">
              Validating spreadsheet rows...
            </p>
          )}

          {importError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {importError}
            </div>
          )}

          {validation && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0]">
                  <div className="text-xl font-bold text-[#15803D] tabular-nums">
                    {validation.validCount}
                  </div>
                  <div className="text-xs text-[#166534]">Ready to create</div>
                </div>

                <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A]">
                  <div className="text-xl font-bold text-[#B45309] tabular-nums">
                    {validation.duplicateCount}
                  </div>
                  <div className="text-xs text-[#92400E]">Duplicates (skipped)</div>
                </div>

                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA]">
                  <div className="text-xl font-bold text-[#B91C1C] tabular-nums">
                    {validation.errorCount}
                  </div>
                  <div className="text-xs text-[#991B1B]">Invalid rows</div>
                </div>
              </div>

              {(validation.errors.length > 0 || validation.duplicates.length > 0) && (
                <div className="max-h-52 overflow-y-auto border border-[#E2E8F0] rounded-xl divide-y divide-[#E2E8F0] text-xs">
                  {[...validation.errors, ...validation.duplicates].map((row, idx) => (
                    <div
                      key={`${row.rowNumber}-${idx}`}
                      className="px-3.5 py-2 flex items-start justify-between gap-3"
                    >
                      <div>
                        <span className="font-mono font-medium text-[#0F172A]">
                          Row {row.rowNumber} · {row.rollNo}
                        </span>
                        {row.name && (
                          <span className="text-[#475569]"> ({row.name})</span>
                        )}
                      </div>
                      <span className="text-right text-[#B91C1C]">
                        {row.reason}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 min-h-[40px] text-sm font-medium border border-[#E2E8F0] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleCommitImport}
                  disabled={importBusy || validation.validCount === 0}
                  className="px-4 py-2 min-h-[40px] text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {importBusy ? 'Creating accounts...' : `Create ${validation.validCount} Account(s)`}
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      <AddOrEditStudentModal
        open={showAdd || Boolean(editing)}
        student={editing}
        settings={settings}
        onClose={() => {
          setShowAdd(false);
          setEditing(null);
        }}
        onSaved={async (msg) => {
          setShowAdd(false);
          setEditing(null);
          onNotify('success', msg);
          await loadStudents();
        }}
      />

      <ResetPasswordModal
        open={Boolean(resetTarget)}
        title={resetTarget ? `Reset Password — ${resetTarget.rollNo}` : ''}
        description={
          resetTarget
            ? `Set a temporary password for ${resetTarget.name}. They must change it at their next login.`
            : ''
        }
        minLength={6}
        onClose={() => setResetTarget(null)}
        onSubmit={async (tempPw) => {
          if (!resetTarget) return;

          await apiRequest(
            `/api/students/${encodeURIComponent(resetTarget.rollNo)}/reset-password`,
            {
              method: 'POST',
              body: JSON.stringify({ temporaryPassword: tempPw }),
            }
          );

          setResetTarget(null);
          onNotify('success', `Temporary password set for ${resetTarget.rollNo}.`);
          await loadStudents();
        }}
      />
    </div>
  );
}

function AddOrEditStudentModal({
  open,
  student,
  settings,
  onClose,
  onSaved,
}: {
  open: boolean;
  student: StudentAccount | null;
  settings: PortalSettings | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [rollNo, setRollNo] = useState('');
  const [name, setName] = useState('');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [section, setSection] = useState('');
  const [initialPassword, setInitialPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;

    setError(null);

    if (student) {
      setRollNo(student.rollNo);
      setName(student.name);
      setDepartment(student.department);
      setBatch(student.batch);
      setSection(student.section);
      setInitialPassword('');
    } else {
      setRollNo('');
      setName('');
      setDepartment(settings?.departments[0] || '');
      setBatch(settings?.batches[0] || '');
      setSection(settings?.sections[0] || '');
      setInitialPassword('');
    }
  }, [open, student, settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);

    try {
      if (student) {
        await apiRequest(`/api/students/${encodeURIComponent(student.rollNo)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            department,
            batch,
            section,
          }),
        });

        onSaved(`Updated ${student.rollNo}.`);
      } else {
        await apiRequest('/api/students', {
          method: 'POST',
          body: JSON.stringify({
            rollNo: rollNo.trim().toUpperCase(),
            name: name.trim(),
            department,
            batch,
            section,
            initialPassword,
          }),
        });

        onSaved(`Created student account ${rollNo.trim().toUpperCase()}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save student.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={student ? `Edit Student — ${student.rollNo}` : 'Add Student Account'}
      onClose={onClose}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        {!student && (
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">
              Roll Number
            </label>
            <input
              type="text"
              value={rollNo}
              onChange={(e) => setRollNo(e.target.value.toUpperCase())}
              required
              className="w-full min-h-[42px] px-3 font-mono uppercase text-sm bg-white border border-[#CBD5E1] rounded-lg"
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">
            Student Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-xs font-medium text-[#64748B] mb-1">
              Department
            </label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full min-h-[40px] px-2 text-sm bg-white border border-[#CBD5E1] rounded-lg"
            >
              {(settings?.departments || []).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#64748B] mb-1">
              Batch
            </label>
            <select
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              className="w-full min-h-[40px] px-2 text-sm bg-white border border-[#CBD5E1] rounded-lg"
            >
              {(settings?.batches || []).map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#64748B] mb-1">
              Section
            </label>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="w-full min-h-[40px] px-2 text-sm bg-white border border-[#CBD5E1] rounded-lg"
            >
              {(settings?.sections || []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        {!student && (
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">
              Initial Password (min 6 chars)
            </label>
            <PasswordInput
              id="add-stu-pw"
              value={initialPassword}
              onChange={setInitialPassword}
              required
            />
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-sm border border-[#E2E8F0] rounded-lg cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Saving...' : student ? 'Save Changes' : 'Create Student'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ResetPasswordModal({
  open,
  title,
  description,
  minLength,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  description: string;
  minLength: number;
  onClose: () => void;
  onSubmit: (tempPassword: string) => Promise<void>;
}) {
  const [tempPassword, setTempPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setTempPassword('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (tempPassword.length < minLength) {
      setError(`Password must be at least ${minLength} characters.`);
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await onSubmit(tempPassword);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title={title} onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-[#475569]">{description}</p>

        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="reset-temp-pw"
            className="block text-sm font-medium text-[#0F172A] mb-1"
          >
            Temporary Password
          </label>
          <PasswordInput
            id="reset-temp-pw"
            value={tempPassword}
            onChange={setTempPassword}
            required
          />
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-sm border border-[#E2E8F0] rounded-lg cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Resetting...' : 'Set Temporary Password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
