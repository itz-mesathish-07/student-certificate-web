import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  KeyRound,
  LogOut,
  Upload,
} from 'lucide-react';
import { apiRequest, uploadWithProgress } from '../api';
import {
  EVENT_OPTIONS,
  PRIZE_OPTIONS,
  VCET_LOGO_PATH,
  formatBytes,
  formatDateDisplay,
  formatEvents,
  type CertificateRecord,
  type SessionUser,
} from '../types';
import { ChangePasswordModal, PdfPreviewModal } from './Ui';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function StudentPortal({
  user,
  todayIst,
  onLogout,
  onNotify,
}: {
  user: SessionUser;
  todayIst: string;
  onLogout: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [tab, setTab] = useState<'upload' | 'mine'>('upload');
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [showChangePw, setShowChangePw] = useState(false);

  // Upload form state
  const [hostCollege, setHostCollege] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [otherEventText, setOtherEventText] = useState('');
 const [prizes, setPrizes] = useState<string[]>([]);
const [awardReceived, setAwardReceived] = useState('');
const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [lastUploaded, setLastUploaded] = useState<CertificateRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMine = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await apiRequest<{ certificates: CertificateRecord[] }>('/api/certificates/mine');
      setCertificates(res.certificates);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load your certificates.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  const toggleEvent = (option: string) => {
    setEvents((prev) => (prev.includes(option) ? prev.filter((x) => x !== option) : [...prev, option]));
  };

 const togglePrize = (option: string) => {
  setPrizes((prev) => (prev[0] === option ? [] : [option]));
  setAwardReceived('');
};

  const handleFromDateChange = (val: string) => {
    setFromDate(val);
    // Default To Date to From Date for convenient one-day events
    if (!toDate || toDate < val) {
      setToDate(val);
    }
  };

  const acceptFile = (candidate: File | null) => {
    setFormError(null);
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith('.pdf') || (candidate.type && candidate.type !== 'application/pdf')) {
      setFormError('Only PDF files (.pdf) are accepted.');
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      setFormError(`File size is ${formatBytes(candidate.size)}. Maximum allowed size is 10 MB.`);
      return;
    }
    setFile(candidate);
  };

  const resetForm = () => {
    setHostCollege('');
    setEvents([]);
    setOtherEventText('');
    setPrizes([]);
setAwardReceived('');
setFromDate('');
    setToDate('');
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLastUploaded(null);

    if (hostCollege.trim().length < 2) {
      setFormError('Enter the name of the College / Host attended.');
      return;
    }
    if (events.length === 0) {
      setFormError('Select at least one event attended.');
      return;
    }
    if (events.includes('Any Other') && otherEventText.trim().length < 2) {
      setFormError('Specify the event name in the "Any Other" box.');
      return;
    }
    if (prizes.length === 0) {
      setFormError('Select at least one prize option (or Participation Only).');
      return;
    }
    if (
  prizes[0] !== 'Participation Only' &&
  !awardReceived.trim()
) {
  setFormError('Please enter the award amount or item received.');
  return;
}

if (awardReceived.trim().length > 200) {
  setFormError('Award details cannot exceed 200 characters.');
  return;
}
    if (!fromDate || !toDate) {
      setFormError('Select both From Date and To Date.');
      return;
    }
    if (fromDate > todayIst || toDate > todayIst) {
      setFormError('Future dates are not allowed.');
      return;
    }
    if (toDate < fromDate) {
      setFormError('To Date cannot be earlier than From Date.');
      return;
    }
    if (!file) {
      setFormError('Please attach your certificate PDF file.');
      return;
    }

    const formData = new FormData();
    formData.append('hostCollege', hostCollege.trim());
    formData.append('events', JSON.stringify(events));
    formData.append('otherEventText', events.includes('Any Other') ? otherEventText.trim() : '');
    formData.append('prizes', JSON.stringify(prizes));
    formData.append(
  'awardReceived',
  prizes[0] === 'Participation Only' ? '' : awardReceived.trim()
);
    formData.append('fromDate', fromDate);
    formData.append('toDate', toDate);
    formData.append('certificate', file);

    setUploading(true);
    setProgress(5);
    try {
      const res = await uploadWithProgress<{ certificate: CertificateRecord }>(
        '/api/certificates',
        formData,
        (pct) => setProgress(Math.max(5, Math.min(96, pct)))
      );
      setProgress(100);
      setLastUploaded(res.certificate);
      onNotify('success', `Certificate uploaded as ${res.certificate.fileName}.`);
      resetForm();
      await loadMine();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Upload failed. No record was saved.');
      onNotify('error', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      setTimeout(() => setProgress(0), 600);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] pb-20 md:pb-12">
      {/* Compact Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={VCET_LOGO_PATH}
              alt="VCET"
              referrerPolicy="no-referrer"
              className="w-8 h-8 object-contain shrink-0"
            />
            <span className="font-semibold text-sm sm:text-base text-[#0F172A] whitespace-nowrap truncate">
              Student Certificate Portal
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'upload'
                  ? 'border-[#1E4D92] text-[#1E4D92]'
                  : 'border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Upload Certificate
            </button>
            <button
              type="button"
              onClick={() => setTab('mine')}
              className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === 'mine'
                  ? 'border-[#1E4D92] text-[#1E4D92]'
                  : 'border-transparent text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              My Certificates ({certificates.length})
            </button>
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowChangePw(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg cursor-pointer whitespace-nowrap"
              title="Change password"
            >
              <KeyRound className="w-4 h-4" />
              <span className="hidden sm:inline">Password</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] text-xs font-medium text-[#475569] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer whitespace-nowrap"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 animate-page-enter">
        {/* Identity Summary Strip */}
        <section className="mb-6 pb-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">{user.name}</h1>
            <p className="text-sm text-[#475569] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono text-[#0F172A] font-medium tabular-nums">{user.subjectId}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span>{user.department}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span>Batch {user.batch}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span>Section {user.section}</span>
            </p>
          </div>
          <p className="text-xs text-[#64748B]">
            Submissions are final after upload. Contact faculty for any corrections.
          </p>
        </section>

        {tab === 'upload' ? (
          <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 sm:p-8 max-w-3xl">
            <h2 className="text-lg font-semibold text-[#0F172A]">Submit Event Certificate</h2>
            <p className="text-sm text-[#475569] mt-1">
              All fields are required. Upload one PDF per submission (maximum 10 MB).
            </p>

            {lastUploaded && (
              <div className="mt-5 p-4 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-sm text-[#166534] flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Certificate submitted successfully</p>
                  <p className="text-xs mt-1 text-[#15803D]">
                    Saved as <span className="font-mono">{lastUploaded.fileName}</span> on {lastUploaded.uploadDateIst} at{' '}
                    {lastUploaded.uploadTimeIst} IST.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setPreviewCert(lastUploaded)}
                      className="text-xs font-semibold text-[#1E4D92] hover:underline cursor-pointer"
                    >
                      View Uploaded PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('mine')}
                      className="text-xs font-semibold text-[#166534] hover:underline cursor-pointer"
                    >
                      Go to My Certificates →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {formError && (
              <div className="mt-5 p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-6">
              {/* Auto-filled read-only fields */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-[#E2E8F0]">
                <div>
                  <label className="block text-xs font-medium text-[#64748B] mb-1">1. Name of the Student</label>
                  <input
                    type="text"
                    readOnly
                    value={user.name}
                    className="w-full min-h-[42px] px-3 text-sm bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#64748B] mb-1">2. Roll Number</label>
                  <input
                    type="text"
                    readOnly
                    value={user.subjectId}
                    className="w-full min-h-[42px] px-3 text-sm font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] cursor-not-allowed tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#64748B] mb-1">3. Batch</label>
                  <input
                    type="text"
                    readOnly
                    value={user.batch || ''}
                    className="w-full min-h-[42px] px-3 text-sm font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] cursor-not-allowed tabular-nums"
                  />
                </div>
              </div>

              {/* Host College */}
              <div>
                <label htmlFor="host-college" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  4. Name of the College / Host Attended <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  id="host-college"
                  type="text"
                  value={hostCollege}
                  onChange={(e) => setHostCollege(e.target.value)}
                  placeholder="e.g. Thiagarajar College of Engineering, Madurai"
                  required
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1E4D92]"
                />
              </div>

              {/* Event Checkboxes */}
              <fieldset>
                <legend className="block text-sm font-medium text-[#0F172A] mb-2.5">
                  5. Name of the Event(s) Attended <span className="text-[#B91C1C]">*</span>
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EVENT_OPTIONS.map((option) => {
                    const checked = events.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex items-center gap-3 min-h-[44px] px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#1E4D92] bg-[#EEF4FC] text-[#0F172A] font-medium'
                            : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEvent(option)}
                          className="w-4 h-4 accent-[#1E4D92] shrink-0"
                        />
                        <span>{option}</span>
                      </label>
                    );
                  })}
                </div>
                {events.includes('Any Other') && (
                  <div className="mt-3">
                    <label htmlFor="other-event" className="sr-only">
                      Specify other event
                    </label>
                    <input
                      id="other-event"
                      type="text"
                      value={otherEventText}
                      onChange={(e) => setOtherEventText(e.target.value)}
                      placeholder="Specify the other event name"
                      required
                      className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
                    />
                  </div>
                )}
              </fieldset>

              {/* Prize Checkboxes */}
              <fieldset>
                <legend className="block text-sm font-medium text-[#0F172A] mb-1">
                  6. Prizes <span className="text-[#B91C1C]">*</span>
                </legend>
                <p className="text-xs text-[#64748B] mb-2.5">
                 Select only one prize or Participation Only.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PRIZE_OPTIONS.map((option) => {
                    const checked = prizes.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex items-center gap-3 min-h-[44px] px-3.5 py-2.5 rounded-lg border text-sm cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#1E4D92] bg-[#EEF4FC] text-[#0F172A] font-medium'
                            : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                        }`}
                      >
                       <input
  type="radio"
  name="prize"
  checked={checked}
  onChange={() => togglePrize(option)}
  className="w-4 h-4 accent-[#1E4D92] shrink-0"
/>
                        <span>{option}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
{prizes[0] && prizes[0] !== 'Participation Only' && (
                <div>
                  <label
                    htmlFor="award-received"
                    className="block text-sm font-medium text-[#0F172A] mb-1.5"
                  >
                    Award Amount / Item Received{' '}
                    <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="award-received"
                    type="text"
                    value={awardReceived}
                    onChange={(e) => setAwardReceived(e.target.value)}
                    maxLength={200}
                    placeholder="e.g. ₹1,000, Trophy, or Shield"
                    required
                    className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
                  />
                </div>
              )}
              {/* Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="from-date" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                    7. From Date <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="from-date"
                    type="date"
                    value={fromDate}
                    max={todayIst}
                    onChange={(e) => handleFromDateChange(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums focus:border-[#1E4D92]"
                  />
                </div>
                <div>
                  <label htmlFor="to-date" className="block text-sm font-medium text-[#0F172A] mb-1.5">
                    8. To Date <span className="text-[#B91C1C]">*</span>
                  </label>
                  <input
                    id="to-date"
                    type="date"
                    value={toDate}
                    min={fromDate || undefined}
                    max={todayIst}
                    onChange={(e) => setToDate(e.target.value)}
                    required
                    className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums focus:border-[#1E4D92]"
                  />
                  <p className="text-xs text-[#64748B] mt-1">Same as From Date for one-day events.</p>
                </div>
              </div>

              {/* PDF Picker */}
              <div>
                <label className="block text-sm font-medium text-[#0F172A] mb-1.5">
                  9. Certificate PDF <span className="text-[#B91C1C]">*</span>
                </label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    acceptFile(e.dataTransfer.files?.[0] || null);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                    dragActive
                      ? 'border-[#1E4D92] bg-[#EEF4FC]'
                      : file
                        ? 'border-[#15803D]/50 bg-[#F0FDF4]'
                        : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => acceptFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  {file ? (
                    <div className="flex flex-col items-center gap-1.5">
                      <FileText className="w-7 h-7 text-[#15803D]" />
                      <p className="text-sm font-medium text-[#0F172A] break-all">{file.name}</p>
                      <p className="text-xs text-[#475569] tabular-nums">{formatBytes(file.size)} · Click to choose another PDF</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5">
                      <Upload className="w-7 h-7 text-[#64748B]" />
                      <p className="text-sm font-medium text-[#0F172A]">Tap to select or drop your certificate PDF</p>
                      <p className="text-xs text-[#64748B]">PDF only · Maximum 10 MB</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Upload Progress Bar */}
              {uploading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
                    <span>
                      {progress < 96 ? 'Uploading PDF to server...' : 'Saving securely to Google Drive...'}
                    </span>
                    <span className="font-mono tabular-nums">{progress}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#1E4D92] transition-[width] duration-200"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={uploading}
                  className="w-full sm:w-auto min-w-[200px] min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  {uploading ? 'Submitting...' : 'Submit Certificate'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">My Submitted Certificates</h2>
                <p className="text-sm text-[#475569]">
                  Read-only history of your uploaded certificates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('upload')}
                className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Upload New
              </button>
            </div>

            {listError && (
              <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
                {listError}
              </div>
            )}

            {loadingList ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0]">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-5 animate-pulse flex justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="h-4 w-1/3 bg-[#E2E8F0] rounded" />
                      <div className="h-3 w-2/3 bg-[#F1F5F9] rounded" />
                    </div>
                    <div className="h-9 w-24 bg-[#F1F5F9] rounded-lg" />
                  </div>
                ))}
              </div>
            ) : certificates.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center">
                <FileText className="w-10 h-10 text-[#94A3B8] mx-auto mb-3" />
                <p className="text-base font-medium text-[#0F172A]">No certificates uploaded yet</p>
                <p className="text-sm text-[#64748B] mt-1">
                  Submit your first event certificate PDF to see it listed here.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('upload')}
                  className="mt-4 px-5 py-2.5 min-h-[42px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg cursor-pointer"
                >
                  Upload First Certificate
                </button>
              </div>
            ) : (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0]">
                {certificates.map((cert) => (
                  <article
                    key={cert.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm sm:text-base font-semibold text-[#0F172A] truncate">
                        {cert.hostCollege}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#475569]">
                        {formatEvents(cert.events, cert.otherEventText)}
                        <span className="mx-1.5 text-[#CBD5E1]">·</span>
                        <span className="font-medium text-[#0F172A]">{cert.prizes.join(', ')}</span>
                      </p>
                      <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                        <span>
                          Event: {formatDateDisplay(cert.fromDate)}
                          {cert.toDate !== cert.fromDate ? ` to ${formatDateDisplay(cert.toDate)}` : ''}
                        </span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span>
                          Uploaded {cert.uploadDateIst} {cert.uploadTimeIst} IST
                        </span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span className="font-mono">{cert.fileName}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[40px] text-sm font-medium text-[#1E4D92] bg-[#EEF4FC] hover:bg-[#DCE9F9] rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      <Eye className="w-4 h-4" />
                      View PDF
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E2E8F0] grid grid-cols-2 h-14">
        <button
          type="button"
          onClick={() => setTab('upload')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            tab === 'upload' ? 'text-[#1E4D92]' : 'text-[#64748B]'
          }`}
        >
          <Upload className="w-4 h-4" />
          Upload
        </button>
        <button
          type="button"
          onClick={() => setTab('mine')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            tab === 'mine' ? 'text-[#1E4D92]' : 'text-[#64748B]'
          }`}
        >
          <FileText className="w-4 h-4" />
          My Certificates ({certificates.length})
        </button>
      </nav>

      <PdfPreviewModal certificate={previewCert} onClose={() => setPreviewCert(null)} />
      <ChangePasswordModal
        open={showChangePw}
        onClose={() => setShowChangePw(false)}
        onSuccess={(msg) => onNotify('success', msg)}
      />
    </div>
  );
}
