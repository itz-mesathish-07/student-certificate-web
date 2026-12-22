import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { apiRequest } from '../../api';
import type { AuditLogEntry } from '../../types';

export function AuditLogTab({
  onNotify,
}: {
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ logs: AuditLogEntry[] }>('/api/audit-logs?limit=200');
      setLogs(res.logs);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load change log.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filtered = logs.filter((entry) => {
    if (!query.trim()) return true;
    const q = query.trim().toLowerCase();
    return (
      entry.summary.toLowerCase().includes(q) ||
      entry.actorName.toLowerCase().includes(q) ||
      entry.actorId.toLowerCase().includes(q) ||
      entry.action.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter activity by person, action, or certificate..."
            className="w-full min-h-[42px] pl-10 pr-3.5 text-sm bg-white border border-[#CBD5E1] rounded-lg focus:border-[#1E4D92]"
          />
        </div>
        <button
          type="button"
          onClick={loadLogs}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[42px] text-sm font-medium border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] rounded-lg cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 bg-[#F1F5F9] rounded-lg animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center">
          <p className="text-sm font-medium text-[#0F172A]">No change log entries found</p>
          <p className="text-xs text-[#64748B] mt-1">Edits, deletions, password resets, imports, and Drive changes are logged here.</p>
        </div>
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-2xl divide-y divide-[#E2E8F0]">
          {filtered.map((entry) => (
            <div key={entry.id} className="p-4 space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
                <p className="text-sm font-medium text-[#0F172A]">{entry.summary}</p>
                <span className="font-mono text-[11px] text-[#64748B] shrink-0 tabular-nums">
                  {entry.timestampIst}
                </span>
              </div>
              <p className="text-xs text-[#475569]">
                By <span className="font-medium text-[#0F172A]">{entry.actorName}</span>{' '}
                <span className="font-mono text-[#64748B]">({entry.actorId})</span>
                <span className="mx-1.5 text-[#CBD5E1]">·</span>
                <span className="capitalize">{entry.actorRole}</span>
              </p>
              {entry.changes && entry.changes.length > 0 && (
                <div className="mt-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-2.5 space-y-1 text-xs">
                  {entry.changes.map((c, idx) => (
                    <div key={`${entry.id}-${idx}`} className="flex flex-wrap gap-1.5 text-[#475569]">
                      <span className="font-mono font-medium text-[#0F172A]">{c.field}:</span>
                      <span className="line-through text-[#B91C1C]">{c.before || '(empty)'}</span>
                      <span>→</span>
                      <span className="text-[#15803D]">{c.after || '(empty)'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
