import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  Info,
  KeyRound,
  X,
} from 'lucide-react';
import { VCET_LOGO_PATH, formatDateDisplay, formatEvents, type CertificateRecord } from '../types';
import { apiRequest } from '../api';

export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export function ToastContainer({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-4 right-4 z-[90] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const icon =
          t.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
          ) : t.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-[#1E4D92] shrink-0 mt-0.5" />
          );
        const border =
          t.kind === 'success'
            ? 'border-[#15803D]/25'
            : t.kind === 'error'
              ? 'border-[#B91C1C]/25'
              : 'border-[#1E4D92]/25';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 bg-white border ${border} rounded-xl px-4 py-3 shadow-sm text-sm text-[#0F172A] animate-page-enter`}
          >
            {icon}
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[#64748B] hover:text-[#0F172A] p-0.5 -m-0.5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function BrandLogoHeader({ subtitle }: { subtitle?: string }) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <div className="flex flex-col items-center text-center mb-7">
      <div className="w-24 h-24 sm:w-28 sm:h-28 mb-4 flex items-center justify-center rounded-2xl bg-white border border-[#E2E8F0] p-2">
        {!imgFailed ? (
          <img
            src={VCET_LOGO_PATH}
            alt="Velammal College of Engineering and Technology logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="w-full h-full rounded-xl bg-[#EEF4FC] flex flex-col items-center justify-center text-[#1E4D92]">
            <span className="text-xl font-bold tracking-tight font-[var(--font-display)]">VCET</span>
          </div>
        )}
      </div>
     <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] leading-tight max-w-2xl [text-wrap:balance]">
        Velammal College of Engineering and Technology, Madurai
      </h1>
      <p className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] leading-tight">
        Computer Science Engineering (Cyber Security)
      </p>
      <p className="mt-1 text-base sm:text-lg font-medium text-[#1E4D92]">
        Student Certificate Portal
      </p>
      {subtitle && <p className="mt-1 text-sm text-[#475569]">{subtitle}</p>}
    </div>
  );
}
export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} bg-white border border-[#E2E8F0] rounded-2xl max-h-[90vh] flex flex-col overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0]">
          <h2 className="text-base sm:text-lg font-semibold text-[#0F172A] truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body
  );
}
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={busy ? () => {} : onCancel} maxWidth="max-w-md">
      <p className="text-sm text-[#475569] leading-relaxed">{message}</p>
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-4 py-2 min-h-[40px] text-sm font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-lg hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`px-4 py-2 min-h-[40px] text-sm font-medium text-white rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap ${
            destructive ? 'bg-[#B91C1C] hover:bg-[#991B1B]' : 'bg-[#1E4D92] hover:bg-[#163A70]'
          }`}
        >
          {busy ? 'Please wait...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function PdfPreviewModal({
  certificate,
  onClose,
}: {
  certificate: CertificateRecord | null;
  onClose: () => void;
}) {
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setLoadError(false);
  }, [certificate?.id]);

  if (!certificate) return null;

  const viewUrl = `/api/certificates/${encodeURIComponent(certificate.id)}/file`;
  const downloadUrl = `/api/certificates/${encodeURIComponent(certificate.id)}/file?download=1`;

  return (
    <Modal
      open={Boolean(certificate)}
      title={certificate.fileName}
      onClose={onClose}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
          <div className="text-sm text-[#475569] space-y-1">
            <div className="font-medium text-[#0F172A]">
              {certificate.studentName}
              <span className="mx-2 text-[#CBD5E1]">·</span>
              <span className="font-mono text-xs tabular-nums">{certificate.rollNo}</span>
              <span className="mx-2 text-[#CBD5E1]">·</span>
              <span>
                {certificate.department} {certificate.batch} ({certificate.section})
              </span>
            </div>
            <div className="text-xs text-[#64748B]">
              {certificate.hostCollege}
              <span className="mx-1.5">·</span>
              {formatEvents(certificate.events, certificate.otherEventText)}
              <span className="mx-1.5">·</span>
              {certificate.prizes.join(', ')}
              <span className="mx-1.5">·</span>
              {formatDateDisplay(certificate.fromDate)}
              {certificate.toDate !== certificate.fromDate ? ` to ${formatDateDisplay(certificate.toDate)}` : ''}
            </div>
          </div>
          <a
            href={downloadUrl}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-4 h-4" />
            Download PDF
          </a>
        </div>

        <div className="w-full h-[65vh] min-h-[400px] bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl overflow-hidden relative">
          {!loadError ? (
            <iframe
              key={certificate.id}
              src={viewUrl}
              title={`Preview of ${certificate.fileName}`}
              className="w-full h-full bg-white"
              onError={() => setLoadError(true)}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-6">
              <FileText className="w-10 h-10 text-[#64748B] mb-3" />
              <p className="text-sm font-medium text-[#0F172A]">Inline preview could not be rendered.</p>
              <p className="text-xs text-[#64748B] mt-1">Use the Download PDF button above to inspect the file directly.</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
  autoComplete,
  required,
}: {
  id: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  autoComplete?: string;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        className="w-full min-h-[44px] px-3.5 pr-11 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1E4D92] transition-colors"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] cursor-pointer"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

export function ChangePasswordModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onSuccess('Your password has been updated.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} title="Change Password" onClose={onClose} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-2 text-xs text-[#475569] pb-2 border-b border-[#E2E8F0]">
          <KeyRound className="w-4 h-4 text-[#1E4D92] shrink-0" />
          <span>Choose a strong password with at least 8 characters.</span>
        </div>
        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}
        <div>
          <label htmlFor="cp-current" className="block text-sm font-medium text-[#0F172A] mb-1.5">
            Current password
          </label>
          <PasswordInput
            id="cp-current"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoComplete="current-password"
            required
          />
        </div>
        <div>
          <label htmlFor="cp-new" className="block text-sm font-medium text-[#0F172A] mb-1.5">
            New password
          </label>
          <PasswordInput
            id="cp-new"
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            required
          />
        </div>
        <div>
          <label htmlFor="cp-confirm" className="block text-sm font-medium text-[#0F172A] mb-1.5">
            Confirm new password
          </label>
          <PasswordInput
            id="cp-confirm"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            required
          />
        </div>
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-[#0F172A] bg-white border border-[#E2E8F0] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Saving...' : 'Update Password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
