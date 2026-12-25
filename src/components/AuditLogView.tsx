import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiDownloadFile, apiFetch } from '../lib/api';
import {
  ALL_AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABELS,
  AUDIT_STATUS_LABELS,
} from '../shared/audit';
import { formatDateTimeInTimeZone } from '../shared/rules';
import type { AuditCategory, AuditLogEntry } from '../shared/types';
import { usePortal } from './PortalContext';

interface AuditStats {
  total: number;
  ok: number;
  warning: number;
  error: number;
  byCategory: Record<AuditCategory, number>;
}

export function AuditLogView() {
  const { publicSettings, toast } = usePortal();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [category, setCategory] = useState<'all' | AuditCategory>('all');
  const [status, setStatus] = useState<'all' | AuditLogEntry['status']>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== 'all') qs.set('category', category);
      if (status !== 'all') qs.set('status', status);
      if (search.trim()) qs.set('search', search.trim());
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      const res = await apiFetch<{ logs: AuditLogEntry[]; stats: AuditStats }>(
        `/api/audit-logs?${qs.toString()}`
      );
      setLogs(res.logs ?? []);
      setStats(res.stats ?? null);
    } catch (err) {
      toast((err as Error).message || 'Gagal memuat log audit sistem.', 'error');
    } finally {
      setLoading(false);
    }
  }, [category, status, search, dateFrom, dateTo, toast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await apiDownloadFile('/api/audit-logs/export', 'log_audit_absensiqr.xlsx');
      toast('Log audit berhasil diunduh ke Excel.', 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor log audit.', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ScrollText className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Log Audit Sistem Terpusat
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Rekam jejak transparan seluruh aktivitas login, pemindaian QR, absensi manual, perubahan jadwal, dan pengelolaan data admin.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Menyiapkan...' : 'Ekspor Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Rekaman</p>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
            {stats?.total ?? logs.length}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" /> Berhasil
          </p>
          <p className="text-2xl font-bold font-mono text-emerald-800 dark:text-emerald-300 mt-1">
            {stats?.ok ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" /> Peringatan
          </p>
          <p className="text-2xl font-bold font-mono text-amber-800 dark:text-amber-300 mt-1">
            {stats?.warning ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900/60 dark:bg-rose-950/30">
          <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400 flex items-center gap-1">
            <ShieldAlert className="h-3.5 w-3.5" /> Ditolak / Gagal
          </p>
          <p className="text-2xl font-bold font-mono text-rose-800 dark:text-rose-300 mt-1">
            {stats?.error ?? 0}
          </p>
        </div>
      </div>

      {/* Filters */}
      <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pelaku, aktivitas, siswa/guru, atau detail..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <select
          aria-label="Filter kategori audit"
          value={category}
          onChange={(e) => setCategory(e.target.value as 'all' | AuditCategory)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="all">Semua Kategori</option>
          {ALL_AUDIT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {AUDIT_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status audit"
          value={status}
          onChange={(e) => setStatus(e.target.value as 'all' | AuditLogEntry['status'])}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="all">Semua Status</option>
          <option value="ok">Berhasil</option>
          <option value="warning">Peringatan</option>
          <option value="error">Ditolak / Gagal</option>
        </select>
        <input
          type="date"
          aria-label="Dari tanggal"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
        />
        <input
          type="date"
          aria-label="Sampai tanggal"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
        />
        {(category !== 'all' || status !== 'all' || search || dateFrom || dateTo) && (
          <button
            type="button"
            onClick={() => {
              setCategory('all');
              setStatus('all');
              setSearch('');
              setDateFrom('');
              setDateTo('');
            }}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 underline"
          >
            Reset
          </button>
        )}
      </section>

      {/* Audit Log Table */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5 whitespace-nowrap">Waktu</th>
                <th className="px-4 py-2.5">Kategori</th>
                <th className="px-4 py-2.5">Aktivitas</th>
                <th className="px-4 py-2.5">Pelaku</th>
                <th className="px-4 py-2.5">Sasaran</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Memuat rekaman log audit...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada rekaman log audit yang cocok dengan filter ini.
                  </td>
                </tr>
              ) : (
                logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTimeInTimeZone(entry.timestamp, publicSettings.timeZone)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-flex rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        {AUDIT_CATEGORY_LABELS[entry.category] ?? entry.category}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {entry.action}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="font-medium text-slate-800 dark:text-slate-200">{entry.actorName}</span>
                      <span className="block text-[10px] text-slate-400">{entry.actorRole}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                      {entry.targetName || '—'}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          entry.status === 'error'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                            : entry.status === 'warning'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                        }`}
                      >
                        {entry.status === 'error' ? (
                          <XCircle className="h-3 w-3" />
                        ) : entry.status === 'warning' ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {AUDIT_STATUS_LABELS[entry.status]}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 max-w-xs">
                      {entry.detail}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
