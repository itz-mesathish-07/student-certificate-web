import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  HardDrive,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../api';
import {
  formatBytes,
  type ClassMapping,
  type DriveAccount,
  type PortalSettings,
} from '../../types';
import { ConfirmDialog } from '../Ui';

export function DriveStorageTab({
  isAdmin,
  settings,
  onSettingsChanged,
  onNotify,
}: {
  isAdmin: boolean;
  settings: PortalSettings | null;
  onSettingsChanged: () => void;
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [accounts, setAccounts] = useState<DriveAccount[]>([]);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [redirectUri, setRedirectUri] = useState('');
  const [mappings, setMappings] = useState<ClassMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<DriveAccount | null>(null);

  // Add Batch state
  const [newBatch, setNewBatch] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  const [deleteBatchTarget, setDeleteBatchTarget] = useState<string | null>(null);

  // Class assignment form state
  const [assignDept, setAssignDept] = useState('');
  const [assignBatch, setAssignBatch] = useState('');
  const [assignSec, setAssignSec] = useState('');
  const [assignAccountId, setAssignAccountId] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);

  const popupRef = useRef<Window | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, mapRes] = await Promise.all([
        apiRequest<{
          googleOAuthConfigured: boolean;
          oauthRedirectUri: string;
          accounts: DriveAccount[];
        }>('/api/drive/accounts'),
        apiRequest<{ mappings: ClassMapping[] }>('/api/class-mappings'),
      ]);
      setAccounts(accRes.accounts);
      setOauthConfigured(accRes.googleOAuthConfigured);
      setRedirectUri(accRes.oauthRedirectUri);
      setMappings(mapRes.mappings);

      const firstConnected = accRes.accounts.find((a) => a.status === 'connected');
      setAssignAccountId((prev) => prev || firstConnected?.id || '');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load Drive storage details.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!settings) return;
    setAssignDept((p) => p || settings.departments[0] || '');
    setAssignBatch((p) => p || settings.batches[0] || '');
    setAssignSec((p) => p || settings.sections[0] || '');
  }, [settings]);

  // Listen strictly to same-origin OAuth popup messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setConnecting(false);
        onNotify('success', event.data.message || 'Google Drive account connected.');
        loadData();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        setConnecting(false);
        onNotify('error', event.data.message || 'Google Drive connection failed.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadData, onNotify]);

  const handleConnectGoogleAccount = async () => {
    setConnecting(true);
    try {
      const res = await apiRequest<{ url: string }>('/api/drive/oauth/url');
      const popup = window.open(res.url, 'vcet_google_drive_oauth', 'width=560,height=680');
      if (!popup) {
        setConnecting(false);
        onNotify('error', 'Pop-up was blocked by your browser. Please allow pop-ups and try again.');
        return;
      }
      popupRef.current = popup;
      const poll = setInterval(() => {
        if (popup.closed) {
          clearInterval(poll);
          setConnecting(false);
          loadData();
        }
      }, 600);
    } catch (err) {
      setConnecting(false);
      onNotify('error', err instanceof Error ? err.message : 'Unable to start Google sign-in.');
    }
  };

  const handleRefreshQuota = async (accountId: string) => {
    setRefreshingId(accountId);
    try {
      await apiRequest(`/api/drive/accounts/${encodeURIComponent(accountId)}/refresh`, {
        method: 'POST',
      });
      await loadData();
      onNotify('success', 'Storage usage and connection status refreshed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Refresh failed.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget) return;
    try {
      await apiRequest(`/api/drive/accounts/${encodeURIComponent(disconnectTarget.id)}`, {
        method: 'DELETE',
      });
      onNotify('success', `Disconnected ${disconnectTarget.email}.`);
      setDisconnectTarget(null);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to disconnect account.');
    }
  };

  const handleAddBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setBatchBusy(true);
    try {
      await apiRequest('/api/settings/batches', {
        method: 'POST',
        body: JSON.stringify({ batch: newBatch.trim() }),
      });
      onNotify('success', `Added batch ${newBatch.trim()}.`);
      setNewBatch('');
      onSettingsChanged();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add batch.');
    } finally {
      setBatchBusy(false);
    }
  };
  const handleDeleteBatch = async () => {
  if (!deleteBatchTarget) return;

  const batch = deleteBatchTarget;

  try {
    await apiRequest(`/api/settings/batches/${encodeURIComponent(batch)}`, {
      method: 'DELETE',
    });

    onNotify('success', `Removed batch ${batch} from portal settings.`);
    setDeleteBatchTarget(null);
    onSettingsChanged();
  } catch (err) {
    onNotify(
      'error',
      err instanceof Error ? err.message : 'Could not delete batch.',
    );
  }
};

  const handleAssignClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignBusy(true);
    try {
      await apiRequest('/api/class-mappings', {
        method: 'PUT',
        body: JSON.stringify({
          department: assignDept,
          batch: assignBatch,
          section: assignSec,
          driveAccountId: assignAccountId,
        }),
      });
      onNotify('success', `Assigned ${assignDept} / ${assignBatch} / ${assignSec}.`);
      await loadData();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setAssignBusy(false);
    }
  };

  const connectedAccounts = accounts.filter((a) => a.status === 'connected');
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  return (
    <div className="space-y-6">
      {/* Connected Google Drive Accounts */}
      <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Connected Google Drive Accounts</h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Files remain private inside each Gmail account under <span className="font-mono">Department/Batch/Section</span> folders.
            </p>
          </div>
          { 
            <button
              type="button"
              onClick={handleConnectGoogleAccount}
              disabled={connecting || !oauthConfigured}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[42px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-4 h-4" />
              {connecting ? 'Connecting...' : 'Connect Gmail Drive'}
            </button>
          }
        </div>

        {!oauthConfigured && (
          <div className="p-4 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-xs text-[#9A3412] flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#D9601A] mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-[#7C2D12]">Google OAuth credentials are not configured yet</p>
              <p>
                Set <code className="font-mono bg-white/70 px-1 rounded">GOOGLE_CLIENT_ID</code> and{' '}
                <code className="font-mono bg-white/70 px-1 rounded">GOOGLE_CLIENT_SECRET</code> on the server, and add this redirect URI in Google Cloud Console:
              </p>
              <p className="font-mono bg-white/80 px-2 py-1 rounded break-all select-all text-[#0F172A]">
                {redirectUri || `${window.location.origin}/auth/callback`}
              </p>
            </div>
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <div className="h-16 bg-[#F1F5F9] rounded-xl animate-pulse" />
          </div>
        ) : connectedAccounts.length === 0 ? (
          <div className="py-8 text-center border border-dashed border-[#CBD5E1] rounded-xl">
            <HardDrive className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#0F172A]">No Google accounts connected yet</p>
            <p className="text-xs text-[#64748B] mt-1">
             Connect your personal Gmail account using the Google OAuth button above.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl">
           {connectedAccounts.map((acc) => {
              const pct =
                acc.storageLimitBytes && acc.storageLimitBytes > 0
                  ? Math.min(100, Math.round((acc.storageUsedBytes / acc.storageLimitBytes) * 100))
                  : 0;
              return (
                <div key={acc.id} className="p-4 flex flex-col md:flex-row md:items-center gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-[#0F172A] break-all">{acc.email}</span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span
                        className={`text-xs font-medium ${
                          acc.status === 'connected' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {acc.status === 'connected' ? 'Connected' : 'Disconnected'}
                      </span>
                      <span className="text-[#CBD5E1]">·</span>
                      <span className="text-xs text-[#64748B] tabular-nums">
                        {acc.assignedClassCount || 0} class(es) assigned
                      </span>
                    </div>
                    {acc.storageLimitBytes ? (
                      <div className="max-w-sm space-y-1">
                        <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                          <div
                            className={`h-full ${pct >= 90 ? 'bg-[#B91C1C]' : pct >= 75 ? 'bg-[#D97706]' : 'bg-[#1E4D92]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="text-xs text-[#64748B] tabular-nums">
                          {formatBytes(acc.storageUsedBytes)} used of {formatBytes(acc.storageLimitBytes)} ({pct}%)
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {formatBytes(acc.storageUsedBytes)} used
                      </p>
                    )}
                    {acc.lastError && <p className="text-xs text-[#B91C1C]">{acc.lastError}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRefreshQuota(acc.id)}
                      disabled={refreshingId === acc.id}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium border border-[#CBD5E1] rounded-lg hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingId === acc.id ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                    {isAdmin && acc.status === 'connected' && (
                      <button
                        type="button"
                        onClick={() => setDisconnectTarget(acc)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Assign Drive Accounts to Classes + Add Batch */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Class Storage Assignments</h2>
            <p className="text-xs text-[#475569] mt-0.5">
              Choose which connected Gmail account stores certificates for each Department + Batch + Section.
            </p>
          </div>

          <form onSubmit={handleAssignClass} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end pb-4 border-b border-[#E2E8F0]">
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Department</label>
              <select
                value={assignDept}
                onChange={(e) => setAssignDept(e.target.value)}
                required
                className="w-full min-h-[40px] px-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                {(settings?.departments || []).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Batch</label>
              <select
                value={assignBatch}
                onChange={(e) => setAssignBatch(e.target.value)}
                required
                className="w-full min-h-[40px] px-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                {(settings?.batches || []).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Section</label>
              <select
                value={assignSec}
                onChange={(e) => setAssignSec(e.target.value)}
                required
                className="w-full min-h-[40px] px-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                {(settings?.sections || []).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">Drive Account</label>
              <select
                value={assignAccountId}
                onChange={(e) => setAssignAccountId(e.target.value)}
                required
                className="w-full min-h-[40px] px-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg"
              >
                {connectedAccounts.length === 0 ? (
                  <option value="">No connected account</option>
                ) : (
                  connectedAccounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)
                )}
              </select>
            </div>
            <button
              type="submit"
              disabled={assignBusy || connectedAccounts.length === 0}
              className="min-h-[40px] px-4 text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {assignBusy ? 'Saving...' : 'Assign'}
            </button>
          </form>

          {mappings.length === 0 ? (
            <p className="text-sm text-[#64748B] py-4 text-center">No classes have been assigned a Drive account yet.</p>
          ) : (
            <div className="overflow-x-auto table-scroll">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-xs font-semibold text-[#475569]">
                    <th className="py-2.5 pr-3">Class Folder Path</th>
                    <th className="py-2.5 px-3">Assigned Gmail Drive</th>
                    <th className="py-2.5 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {mappings.map((m) => {
                    const acc = accountById.get(m.driveAccountId);
                    return (
                      <tr key={m.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                          {m.department}/{m.batch}/{m.section}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#475569] break-all">
                          {acc?.email || m.driveAccountId}
                        </td>
                        <td className="py-2.5 pl-3 text-xs font-medium whitespace-nowrap">
                          {acc?.status === 'connected' ? (
                            <span className="text-[#15803D]">Ready</span>
                          ) : (
                            <span className="text-[#B91C1C]">Disconnected</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-4 h-fit">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Academic Batches</h2>
            <p className="text-xs text-[#475569] mt-0.5">Add new batches for student uploads and imports.</p>
          </div>
         <div className="flex flex-wrap gap-2 pb-3 border-b border-[#E2E8F0]">
  {(settings?.batches || []).map((b) => (
    <div
      key={b}
      className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5"
    >
      <span className="text-sm font-mono text-[#0F172A]">{b}</span>

      {isAdmin && (
        <button
          type="button"
          onClick={() => setDeleteBatchTarget(b)}
          aria-label={`Delete batch ${b}`}
          className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-700"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </button>
      )}
    </div>
  ))}
</div>
          <form onSubmit={handleAddBatch} className="space-y-2.5">
            <label htmlFor="new-batch" className="block text-xs font-medium text-[#64748B]">
              New Batch (YYYY-YYYY)
            </label>
            <div className="flex gap-2">
              <input
                id="new-batch"
                type="text"
                value={newBatch}
                onChange={(e) => setNewBatch(e.target.value)}
                placeholder="2027-2031"
                pattern="\d{4}-\d{4}"
                required
                className="flex-1 min-w-0 min-h-[40px] px-3 font-mono text-sm bg-white border border-[#CBD5E1] rounded-lg"
              />
              <button
                type="submit"
                disabled={batchBusy}
                className="inline-flex items-center gap-1 px-3.5 min-h-[40px] text-sm font-medium text-white bg-[#1E4D92] hover:bg-[#163A70] rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            </div>
          </form>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(disconnectTarget)}
        title="Disconnect Google Drive Account?"
        message={
          disconnectTarget
            ? `Disconnect ${disconnectTarget.email}? Students whose classes point to this account will not be able to upload until reassigned or reconnected. Existing files remain safely in Drive.`
            : ''
        }
        confirmLabel="Disconnect"
        destructive
        onConfirm={handleDisconnect}
        onCancel={() => setDisconnectTarget(null)}
      />
      <ConfirmDialog
  open={Boolean(deleteBatchTarget)}
  title="Remove Academic Batch?"
  message={
    deleteBatchTarget
      ? `Remove ${deleteBatchTarget} from the portal's academic batch list? Google Drive files, certificate records, and class assignments will not be deleted.`
      : ''
  }
  confirmLabel="Delete Batch"
  destructive
  onConfirm={handleDeleteBatch}
  onCancel={() => setDeleteBatchTarget(null)}
/>
    </div>
  );
}
