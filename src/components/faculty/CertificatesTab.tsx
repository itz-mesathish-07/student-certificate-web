import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { apiRequest, downloadBlobFromPost } from '../../api';
import {
  EVENT_OPTIONS,
  PRIZE_OPTIONS,
  formatBytes,
  formatDateDisplay,
  formatEvents,
  type CertificateFilters,
  type CertificateRecord,
  type PortalSettings,
} from '../../types';
import { ConfirmDialog, Modal, PdfPreviewModal } from '../Ui';

const DEFAULT_FILTERS: CertificateFilters = {
  search: '',
  batch: '',
  department: '',
  section: '',
  eventType: '',
  prize: '',
  dateFrom: '',
  dateTo: '',
  sortBy: 'uploadedAt',
  sortDir: 'asc', // Default: upload time, oldest first
};

export function CertificatesTab({
  settings,
  todayIst,
  initialViewCertId,
  onClearInitialViewCert,
  onNotify,
}: {
  settings: PortalSettings | null;
  todayIst: string;
  initialViewCertId: string | null;
  onClearInitialViewCert: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [filters, setFilters] = useState<CertificateFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [editingCert, setEditingCert] = useState<CertificateRecord | null>(null);
  const [deletingCert, setDeletingCert] = useState<CertificateRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState<'zip' | 'excel' | null>(null);

  const loadCertificates = useCallback(async (currentFilters: CertificateFilters) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      Object.entries(currentFilters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const res = await apiRequest<{ total: number; filteredTotal: number; certificates: CertificateRecord[] }>(
        `/api/certificates?${qs.toString()}`
      );
      setCertificates(res.certificates);
      setTotal(res.total);
      setSelectedIds((prev) => {
        const present = new Set(res.certificates.map((c) => c.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (present.has(id)) next.add(id);
        });
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load certificates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadCertificates(filters);
    }, 150);
    return () => clearTimeout(timer);
  }, [filters, loadCertificates]);

  // Support deep link from exported Excel File Link: /faculty/certificates/:id/view
  useEffect(() => {
    if (!initialViewCertId) return;
    apiRequest<{ certificate: CertificateRecord }>(`/api/certificates/${encodeURIComponent(initialViewCertId)}`)
      .then((res) => {
        setPreviewCert(res.certificate);
        onClearInitialViewCert();
      })
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'Could not open the linked certificate.');
        onClearInitialViewCert();
      });
  }, [initialViewCertId, onClearInitialViewCert, onNotify]);

  const toggleSort = (field: string) => {
    setFilters((prev) => {
      if (prev.sortBy === field) {
        return { ...prev, sortDir: prev.sortDir === 'asc' ? 'desc' : 'asc' };
      }
      return { ...prev, sortBy: field, sortDir: 'asc' };
    });
  };

  const renderSortIcon = (field: string) => {
    if (filters.sortBy !== field) return null;
    return filters.sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 inline ml-1 text-[#1E4D92]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 inline ml-1 text-[#1E4D92]" />
    );
  };

  const allSelected = certificates.length > 0 && selectedIds.size === certificates.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(certificates.map((c) => c.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDeleteConfirm = async () => {
    if (!deletingCert) return;
    setDeleteBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; warning?: string | null }>(
        `/api/certificates/${encodeURIComponent(deletingCert.id)}`,
        { method: 'DELETE' }
      );
      if (res.warning) {
        onNotify('info', res.warning);
      } else {
        onNotify('success', `Deleted ${deletingCert.fileName}. File moved to Google Drive trash.`);
      }
      setDeletingCert(null);
      await loadCertificates(filters);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleExportExcel = async () => {
    setExportBusy('excel');
    try {
      await downloadBlobFromPost(
        '/api/certificates/export/excel',
        { filters, ids: selectedIds.size > 0 ? Array.from(selectedIds) : [] },
        'VCET_Certificates.xlsx'
      );
      onNotify('success', 'Excel report downloaded.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Excel export failed.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportZip = async () => {
    setExportBusy('zip');
    try {
      await downloadBlobFromPost(
        '/api/certificates/export/zip',
        { filters, ids: selectedIds.size > 0 ? Array.from(selectedIds) : [] },
        'VCET_Certificates.zip'
      );
      onNotify('success', 'ZIP archive with index sheet downloaded.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'ZIP download failed.');
    } finally {
      setExportBusy(null);
    }
  };

  const activeFilterCount = [
    filters.batch,
    filters.department,
    filters.section,
    filters.eventType,
    filters.prize,
    filters.dateFrom,
    filters.dateTo,
  ].filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Search by roll number or student name..."
              className="w-full min-h-[42px] pl-10 pr-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] text-sm font-medium border rounded-lg cursor-pointer whitespace-nowrap transition-colors ${
                showFilters || activeFilterCount > 0
                  ? 'border-[#1E4D92] bg-[#EEF4FC] text-[#1E4D92]'
                  : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>

            <button
              type="button"
              onClick={handleExportZip}
              disabled={exportBusy !== null || certificates.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] text-sm font-medium border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC] rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FolderArchive className="w-4 h-4" />
              {exportBusy === 'zip'
                ? 'Preparing...'
                : selectedIds.size > 0
                  ? `ZIP (${selectedIds.size})`
                  : 'Download ZIP'}
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exportBusy !== null || certificates.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[42px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {exportBusy === 'excel' ? 'Exporting...' : 'Export Excel'}
            </button>
          </div>
        </div>

        {/* Sort selector for mobile + quick access */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#475569]">
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            <span>
              Showing <strong className="text-[#0F172A]">{certificates.length}</strong> of{' '}
              <strong className="text-[#0F172A]">{total}</strong> submissions
            </span>
            {selectedIds.size > 0 && (
              <>
                <span className="text-[#CBD5E1]">·</span>
                <span className="text-[#1E4D92] font-medium">{selectedIds.size} selected</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-[#64748B] hover:text-[#0F172A] underline cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="text-[#64748B]">Sort:</label>
            <select
              id="sort-select"
              value={filters.sortBy}
              onChange={(e) => setFilters((p) => ({ ...p, sortBy: e.target.value }))}
              className="min-h-[34px] px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-md text-[#0F172A]"
            >
              <option value="uploadedAt">Upload Time</option>
              <option value="rollNo">Roll Number</option>
              <option value="name">Name</option>
              <option value="batch">Batch</option>
              <option value="class">Class</option>
              <option value="eventType">Event Type</option>
              <option value="prize">Prize</option>
              <option value="fromDate">From Date</option>
            </select>
            <button
              type="button"
              onClick={() => setFilters((p) => ({ ...p, sortDir: p.sortDir === 'asc' ? 'desc' : 'asc' }))}
              className="min-h-[34px] px-2.5 text-xs border border-[#CBD5E1] rounded-md bg-white text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
            >
              {filters.sortDir === 'asc' ? 'Asc ↑' : 'Desc ↓'}
            </button>
          </div>
        </div>

        {/* Expanded Filters Grid */}
        {showFilters && (
          <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Batch</label>
              <select
                value={filters.batch}
                onChange={(e) => setFilters((p) => ({ ...p, batch: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">All batches</option>
                {(settings?.batches || []).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Department</label>
              <select
                value={filters.department}
                onChange={(e) => setFilters((p) => ({ ...p, department: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">All departments</option>
                {(settings?.departments || []).map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Section</label>
              <select
                value={filters.section}
                onChange={(e) => setFilters((p) => ({ ...p, section: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">All sections</option>
                {(settings?.sections || []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Event Type</label>
              <select
                value={filters.eventType}
                onChange={(e) => setFilters((p) => ({ ...p, eventType: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">All events</option>
                {EVENT_OPTIONS.map((ev) => (
                  <option key={ev} value={ev}>{ev}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Prize</label>
              <select
                value={filters.prize}
                onChange={(e) => setFilters((p) => ({ ...p, prize: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                <option value="">All prizes</option>
                {PRIZE_OPTIONS.map((pr) => (
                  <option key={pr} value={pr}>{pr}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Event From Date</label>
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => setFilters((p) => ({ ...p, dateFrom: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Event To Date</label>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilters((p) => ({ ...p, dateTo: e.target.value }))}
                className="w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
              />
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_FILTERS)}
                className="inline-flex items-center justify-center gap-1.5 w-full min-h-[40px] px-3 text-sm font-medium text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filters
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Desktop Data Table + Mobile Card List */}
      {loading ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-10 bg-[#F1F5F9] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : certificates.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-12 text-center">
          <p className="text-base font-semibold text-[#0F172A]">No certificate submissions found</p>
          <p className="text-sm text-[#64748B] mt-1">
            {total === 0
              ? 'Submitted student certificates will appear here in upload order (oldest first).'
              : 'Try clearing some filters or adjusting your search query.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden lg:block bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible certificates"
                        className="w-4 h-4 accent-[#1E4D92] cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('uploadedAt')} className="cursor-pointer hover:text-[#0F172A]">
                        Uploaded{renderSortIcon('uploadedAt')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('rollNo')} className="cursor-pointer hover:text-[#0F172A]">
                        Roll No{renderSortIcon('rollNo')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('name')} className="cursor-pointer hover:text-[#0F172A]">
                        Student{renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('class')} className="cursor-pointer hover:text-[#0F172A]">
                        Class{renderSortIcon('class')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">College / Host</th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('eventType')} className="cursor-pointer hover:text-[#0F172A]">
                        Event(s){renderSortIcon('eventType')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('prize')} className="cursor-pointer hover:text-[#0F172A]">
                        Prize{renderSortIcon('prize')}
                      </button>
                    </th>
                    <th className="py-3 px-2.5 whitespace-nowrap">
                      <button type="button" onClick={() => toggleSort('fromDate')} className="cursor-pointer hover:text-[#0F172A]">
                        Event Date{renderSortIcon('fromDate')}
                      </button>
                    </th>
                    <th className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-sm">
                  {certificates.map((cert) => {
                    const checked = selectedIds.has(cert.id);
                    return (
                      <tr key={cert.id} className={`hover:bg-[#F8FAFC] transition-colors ${checked ? 'bg-[#EEF4FC]/40' : ''}`}>
                        <td className="py-3 pl-4 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(cert.id)}
                            aria-label={`Select ${cert.fileName}`}
                            className="w-4 h-4 accent-[#1E4D92] cursor-pointer mt-0.5"
                          />
                        </td>
                        <td className="py-3 px-2.5 align-top whitespace-nowrap font-mono text-xs text-[#475569] tabular-nums">
                          <div>{cert.uploadDateIst}</div>
                          <div className="text-[#64748B]">{cert.uploadTimeIst}</div>
                        </td>
                        <td className="py-3 px-2.5 align-top whitespace-nowrap font-mono text-xs font-medium text-[#0F172A] tabular-nums">
                          {cert.rollNo}
                        </td>
                        <td className="py-3 px-2.5 align-top max-w-[160px]">
                          <div className="font-medium text-[#0F172A] truncate">{cert.studentName}</div>
                          <div className="text-[11px] font-mono text-[#64748B] truncate" title={cert.fileName}>
                            {formatBytes(cert.fileSizeBytes)}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 align-top whitespace-nowrap text-xs text-[#475569] tabular-nums">
                          <div>{cert.department} · {cert.section}</div>
                          <div className="text-[#64748B]">{cert.batch}</div>
                        </td>
                        <td className="py-3 px-2.5 align-top max-w-[200px] text-xs text-[#0F172A]">
                          <div className="line-clamp-2">{cert.hostCollege}</div>
                        </td>
                        <td className="py-3 px-2.5 align-top max-w-[180px] text-xs text-[#475569]">
                          <div className="line-clamp-2">{formatEvents(cert.events, cert.otherEventText)}</div>
                        </td>
                        <td className="py-3 px-2.5 align-top whitespace-nowrap text-xs font-medium text-[#0F172A]">
                          {cert.prizes.join(', ')}
                        </td>
                        <td className="py-3 px-2.5 align-top whitespace-nowrap text-xs font-mono text-[#475569] tabular-nums">
                          <div>{formatDateDisplay(cert.fromDate)}</div>
                          {cert.toDate !== cert.fromDate && (
                            <div className="text-[#64748B]">to {formatDateDisplay(cert.toDate)}</div>
                          )}
                        </td>
                        <td className="py-3 pl-2.5 pr-4 align-top whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewCert(cert)}
                              className="p-2 rounded-lg text-[#1E4D92] hover:bg-[#EEF4FC] cursor-pointer"
                              title="View PDF"
                              aria-label={`View ${cert.fileName}`}
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <a
                              href={`/api/certificates/${encodeURIComponent(cert.id)}/file?download=1`}
                              className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
                              title="Download PDF"
                              aria-label={`Download ${cert.fileName}`}
                            >
                              <Download className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => setEditingCert(cert)}
                              className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                              title="Edit details"
                              aria-label={`Edit ${cert.fileName}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingCert(cert)}
                              className="p-2 rounded-lg text-[#64748B] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                              title="Delete certificate"
                              aria-label={`Delete ${cert.fileName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile / Tablet Stacked Cards */}
          <div className="lg:hidden bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0]">
            {certificates.map((cert) => {
              const checked = selectedIds.has(cert.id);
              return (
                <article key={cert.id} className="p-4 space-y-2.5">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelectOne(cert.id)}
                      className="w-5 h-5 mt-0.5 accent-[#1E4D92] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#0F172A] truncate">{cert.studentName}</h3>
                        <span className="font-mono text-xs text-[#475569] shrink-0 tabular-nums">{cert.rollNo}</span>
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                        {cert.department} · {cert.batch} · Sec {cert.section}
                      </p>
                      <p className="text-sm text-[#0F172A] mt-1.5">{cert.hostCollege}</p>
                      <p className="text-xs text-[#475569] mt-0.5">
                        {formatEvents(cert.events, cert.otherEventText)}
                        <span className="mx-1.5 text-[#CBD5E1]">·</span>
                        <span className="font-medium text-[#0F172A]">{cert.prizes.join(', ')}</span>
                      </p>
                      <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                        Event: {formatDateDisplay(cert.fromDate)}
                        {cert.toDate !== cert.fromDate ? ` – ${formatDateDisplay(cert.toDate)}` : ''} · Uploaded{' '}
                        {cert.uploadDateIst} {cert.uploadTimeIst}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-8">
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium text-[#1E4D92] bg-[#EEF4FC] rounded-lg cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                    <a
                      href={`/api/certificates/${encodeURIComponent(cert.id)}/file?download=1`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium text-[#0F172A] bg-[#F1F5F9] rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" /> PDF
                    </a>
                    <button
                      type="button"
                      onClick={() => setEditingCert(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium text-[#0F172A] bg-[#F1F5F9] rounded-lg cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCert(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <PdfPreviewModal certificate={previewCert} onClose={() => setPreviewCert(null)} />

      <EditCertificateModal
        certificate={editingCert}
        todayIst={todayIst}
        onClose={() => setEditingCert(null)}
        onSaved={async () => {
          setEditingCert(null);
          onNotify('success', 'Certificate details updated and logged.');
          await loadCertificates(filters);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingCert)}
        title="Delete Certificate?"
        message={
          deletingCert
            ? `Are you sure you want to delete "${deletingCert.fileName}" for ${deletingCert.studentName} (${deletingCert.rollNo})? The PDF will be moved to Google Drive's trash (recoverable for a limited time) and this action will be recorded in the change log.`
            : ''
        }
        confirmLabel="Move to Trash & Delete"
        destructive
        busy={deleteBusy}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeletingCert(null)}
      />
    </div>
  );
}

function EditCertificateModal({
  certificate,
  todayIst,
  onClose,
  onSaved,
}: {
  certificate: CertificateRecord | null;
  todayIst: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [hostCollege, setHostCollege] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [otherEventText, setOtherEventText] = useState('');
  const [prizes, setPrizes] = useState<string[]>([]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!certificate) return;
    setHostCollege(certificate.hostCollege);
    setEvents(certificate.events);
    setOtherEventText(certificate.otherEventText || '');
    setPrizes(certificate.prizes);
    setFromDate(certificate.fromDate);
    setToDate(certificate.toDate);
    setError(null);
  }, [certificate]);

  if (!certificate) return null;

  const toggleEvent = (opt: string) => {
    setEvents((prev) => (prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt]));
  };

  const togglePrize = (opt: string) => {
    setPrizes((prev) => {
      if (opt === 'Participation Only') return prev.includes(opt) ? [] : [opt];
      const next = prev.filter((x) => x !== 'Participation Only');
      return next.includes(opt) ? next.filter((x) => x !== opt) : [...next, opt];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiRequest(`/api/certificates/${encodeURIComponent(certificate.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          hostCollege: hostCollege.trim(),
          events,
          otherEventText: events.includes('Any Other') ? otherEventText.trim() : '',
          prizes,
          fromDate,
          toDate,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(certificate)} title={`Edit ${certificate.fileName}`} onClose={onClose} maxWidth="max-w-xl">
      <form onSubmit={handleSave} className="space-y-4">
        <p className="text-xs text-[#475569]">
          {certificate.studentName} · <span className="font-mono">{certificate.rollNo}</span> · {certificate.department}{' '}
          {certificate.batch} ({certificate.section})
        </p>
        {error && (
          <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
            {error}
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-[#0F172A] mb-1">College / Host Attended</label>
          <input
            type="text"
            value={hostCollege}
            onChange={(e) => setHostCollege(e.target.value)}
            required
            className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
          />
        </div>
        <div>
          <span className="block text-sm font-medium text-[#0F172A] mb-1.5">Event(s)</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {EVENT_OPTIONS.map((opt) => (
              <label key={opt} className="flex items-center gap-2 text-sm text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={events.includes(opt)}
                  onChange={() => toggleEvent(opt)}
                  className="w-4 h-4 accent-[#1E4D92]"
                />
                {opt}
              </label>
            ))}
          </div>
          {events.includes('Any Other') && (
            <input
              type="text"
              value={otherEventText}
              onChange={(e) => setOtherEventText(e.target.value)}
              placeholder="Specify other event"
              className="mt-2 w-full min-h-[40px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              required
            />
          )}
        </div>
        <div>
          <span className="block text-sm font-medium text-[#0F172A] mb-1.5">Prizes</span>
          <div className="grid grid-cols-2 gap-2">
            {PRIZE_OPTIONS.map((opt) => (
              <label key={opt} className="flex items-center gap-2 text-sm text-[#0F172A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={prizes.includes(opt)}
                  onChange={() => togglePrize(opt)}
                  className="w-4 h-4 accent-[#1E4D92]"
                />
                {opt}
              </label>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">From Date</label>
            <input
              type="date"
              value={fromDate}
              max={todayIst}
              onChange={(e) => setFromDate(e.target.value)}
              required
              className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#0F172A] mb-1">To Date</label>
            <input
              type="date"
              value={toDate}
              min={fromDate || undefined}
              max={todayIst}
              onChange={(e) => setToDate(e.target.value)}
              required
              className="w-full min-h-[42px] px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
            />
          </div>
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-sm font-medium border border-[#E2E8F0] rounded-lg bg-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
