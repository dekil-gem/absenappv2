import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  Filter,
  GitCommitHorizontal,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  Table2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiDownloadFile, apiFetch } from '../lib/api';
import {
  ALL_AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABELS,
  AUDIT_STATUS_LABELS,
  getAuditDateRangePreset,
} from '../shared/audit';
import { formatDateTimeInTimeZone, getTimeZoneShortLabel } from '../shared/rules';
import type { AuditCategory, AuditLogEntry } from '../shared/types';
import { usePortal } from './PortalContext';

interface AuditStats {
  total: number;
  ok: number;
  warning: number;
  error: number;
  byCategory: Record<AuditCategory, number>;
}

const ROLE_FILTER_LABELS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Semua Peran' },
  { value: 'admin', label: 'Admin' },
  { value: 'petugas', label: 'Petugas / Guru' },
  { value: 'wali_kelas', label: 'Wali Kelas' },
  { value: 'system', label: 'Sistem' },
];

export function AuditLogView() {
  const { publicSettings, toast } = usePortal();
  const tzLabel = getTimeZoneShortLabel(publicSettings.timeZone);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [filteredStats, setFilteredStats] = useState<AuditStats | null>(null);
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [category, setCategory] = useState<'all' | AuditCategory>('all');
  const [activityType, setActivityType] = useState<string>('all');
  const [actorRole, setActorRole] = useState<string>('all');
  const [status, setStatus] = useState<'all' | AuditLogEntry['status']>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');
  const [activePreset, setActivePreset] = useState<'all' | 'today' | '7d' | '30d' | 'custom'>('all');
  const [viewMode, setViewMode] = useState<'table' | 'timeline'>('table');

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    if (category !== 'all') qs.set('category', category);
    if (activityType !== 'all') qs.set('activityType', activityType);
    if (actorRole !== 'all') qs.set('actorRole', actorRole);
    if (status !== 'all') qs.set('status', status);
    if (search.trim()) qs.set('search', search.trim());
    if (dateFrom) qs.set('dateFrom', dateFrom);
    if (dateTo) qs.set('dateTo', dateTo);
    if (timeFrom) qs.set('timeFrom', timeFrom);
    if (timeTo) qs.set('timeTo', timeTo);
    return qs.toString();
  }, [category, activityType, actorRole, status, search, dateFrom, dateTo, timeFrom, timeTo]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (category !== 'all') count++;
    if (activityType !== 'all') count++;
    if (actorRole !== 'all') count++;
    if (status !== 'all') count++;
    if (search.trim()) count++;
    if (dateFrom) count++;
    if (dateTo) count++;
    if (timeFrom) count++;
    if (timeTo) count++;
    return count;
  }, [category, activityType, actorRole, status, search, dateFrom, dateTo, timeFrom, timeTo]);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString();
      const res = await apiFetch<{
        logs: AuditLogEntry[];
        stats: AuditStats;
        filteredStats?: AuditStats;
        availableActions?: string[];
      }>(`/api/audit-logs${qs ? `?${qs}` : ''}`);
      setLogs(res.logs ?? []);
      setStats(res.stats ?? null);
      setFilteredStats(res.filteredStats ?? null);
      if (Array.isArray(res.availableActions)) {
        setAvailableActions(res.availableActions);
      }
    } catch (err) {
      toast((err as Error).message || 'Gagal memuat log audit sistem.', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString, toast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const applyPreset = (preset: 'all' | 'today' | '7d' | '30d') => {
    setActivePreset(preset);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
      setTimeFrom('');
      setTimeTo('');
      return;
    }
    const range = getAuditDateRangePreset(preset, publicSettings.timeZone);
    setDateFrom(range.dateFrom);
    setDateTo(range.dateTo);
  };

  const resetFilters = () => {
    setCategory('all');
    setActivityType('all');
    setActorRole('all');
    setStatus('all');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setTimeFrom('');
    setTimeTo('');
    setActivePreset('all');
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const qs = buildQueryString();
      const filename = activeFilterCount > 0 ? 'log_audit_terfilter.xlsx' : 'log_audit_absensiqr.xlsx';
      await apiDownloadFile(`/api/audit-logs/export${qs ? `?${qs}` : ''}`, filename);
      toast(
        activeFilterCount > 0
          ? `Log audit terfilter (${logs.length} baris) berhasil diunduh ke Excel.`
          : 'Seluruh log audit berhasil diunduh ke Excel.',
        'success'
      );
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor log audit.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const displayStats = activeFilterCount > 0 ? (filteredStats ?? stats) : stats;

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
          <div
            className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
            role="group"
            aria-label="Mode tampilan log audit"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Tabel Log
            </button>
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'timeline'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              Linimasa Terpadu
            </button>
          </div>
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
            {exporting
              ? 'Menyiapkan...'
              : activeFilterCount > 0
                ? `Ekspor Terfilter (${logs.length})`
                : 'Ekspor Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {activeFilterCount > 0 ? 'Cocok / Total Rekaman' : 'Total Rekaman'}
          </p>
          <p className="text-2xl font-bold font-mono text-slate-900 dark:text-white mt-1">
            {activeFilterCount > 0 ? `${logs.length}/${stats?.total ?? logs.length}` : (stats?.total ?? logs.length)}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" /> Berhasil
          </p>
          <p className="text-2xl font-bold font-mono text-emerald-800 dark:text-emerald-300 mt-1">
            {displayStats?.ok ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" /> Peringatan
          </p>
          <p className="text-2xl font-bold font-mono text-amber-800 dark:text-amber-300 mt-1">
            {displayStats?.warning ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900/60 dark:bg-rose-950/30">
          <p className="text-[11px] font-medium text-rose-700 dark:text-rose-400 flex items-center gap-1">
            <ShieldAlert className="h-3.5 w-3.5" /> Ditolak / Gagal
          </p>
          <p className="text-2xl font-bold font-mono text-rose-800 dark:text-rose-300 mt-1">
            {displayStats?.error ?? 0}
          </p>
        </div>
      </div>

      {/* Advanced Filter & Search Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Filter className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Filter &amp; Pencarian Lanjutan
            {activeFilterCount > 0 && (
              <span className="inline-flex items-center rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                {activeFilterCount} filter aktif
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 mr-1">
              <CalendarRange className="h-3.5 w-3.5" />
              Rentang cepat:
            </span>
            {([
              { id: 'all', label: 'Semua' },
              { id: 'today', label: 'Hari Ini' },
              { id: '7d', label: '7 Hari' },
              { id: '30d', label: '30 Hari' },
            ] as const).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  activePreset === p.id
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={resetFilters}
                className="ml-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 dark:text-rose-400 underline"
              >
                Reset Semua
              </button>
            )}
          </div>
        </div>

        {/* Row 1: Search + Category + Specific Activity + Role + Status */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-2.5">
          <div className="relative xl:col-span-4">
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
            className="xl:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">Semua Kategori</option>
            {ALL_AUDIT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {AUDIT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter jenis aktivitas"
            value={activityType}
            onChange={(e) => setActivityType(e.target.value)}
            className="xl:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">Semua Jenis Aktivitas</option>
            {availableActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter peran pelaku"
            value={actorRole}
            onChange={(e) => setActorRole(e.target.value)}
            className="xl:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            {ROLE_FILTER_LABELS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter status audit"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'all' | AuditLogEntry['status'])}
            className="xl:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">Semua Status</option>
            <option value="ok">Berhasil</option>
            <option value="warning">Peringatan</option>
            <option value="error">Ditolak / Gagal</option>
          </select>
        </div>

        {/* Row 2: Explicit Date & Time Range (school timezone) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
              Dari Tanggal
            </label>
            <input
              type="date"
              aria-label="Dari tanggal"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setActivePreset('custom');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
              Sampai Tanggal
            </label>
            <input
              type="date"
              aria-label="Sampai tanggal"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setActivePreset('custom');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Dari Jam ({tzLabel})
            </label>
            <input
              type="time"
              aria-label="Dari jam"
              value={timeFrom}
              onChange={(e) => setTimeFrom(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1 inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> Sampai Jam ({tzLabel})
            </label>
            <input
              type="time"
              aria-label="Sampai jam"
              value={timeTo}
              onChange={(e) => setTimeTo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>
      </section>

      {/* Quick Timeline Focus Pills */}
      {viewMode === 'timeline' && (
        <div className="flex flex-wrap items-center gap-2">
          {([
            { id: 'all', label: 'Semua Aktivitas', dot: 'bg-slate-400' },
            { id: 'schedule', label: 'Jadwal & Acara', dot: 'bg-sky-500' },
            { id: 'scan', label: 'Scan QR', dot: 'bg-emerald-500' },
            { id: 'attendance', label: 'Absensi Manual', dot: 'bg-teal-500' },
            { id: 'sync', label: 'Sinkronisasi', dot: 'bg-violet-500' },
          ] as const).map((pill) => {
            const active = category === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCategory(pill.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${pill.dot}`} />
                {pill.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Audit Log Table or Unified Timeline */}
      {viewMode === 'table' ? (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 whitespace-nowrap">Waktu ({tzLabel})</th>
                  <th className="px-4 py-2.5">Kategori</th>
                  <th className="px-4 py-2.5">Jenis Aktivitas</th>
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
      ) : (
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          {loading ? (
            <p className="py-8 text-center text-xs text-slate-500">Memuat linimasa terpadu...</p>
          ) : logs.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              Belum ada aktivitas pada rentang waktu dan kategori yang dipilih.
            </p>
          ) : (
            <ol className="relative border-l border-slate-200 dark:border-slate-700 ml-3 space-y-4">
              {logs.map((entry) => {
                const dotColor =
                  entry.status === 'error'
                    ? 'bg-rose-500 ring-rose-100 dark:ring-rose-950'
                    : entry.status === 'warning'
                      ? 'bg-amber-500 ring-amber-100 dark:ring-amber-950'
                      : entry.category === 'schedule'
                        ? 'bg-sky-500 ring-sky-100 dark:ring-sky-950'
                        : entry.category === 'scan' || entry.category === 'attendance'
                          ? 'bg-emerald-500 ring-emerald-100 dark:ring-emerald-950'
                          : entry.category === 'sync'
                            ? 'bg-violet-500 ring-violet-100 dark:ring-violet-950'
                            : 'bg-slate-400 ring-slate-100 dark:ring-slate-800';
                return (
                  <li key={entry.id} className="ml-5">
                    <span
                      className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ${dotColor}`}
                    />
                    <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {entry.action}
                          </span>
                          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                            {AUDIT_CATEGORY_LABELS[entry.category] ?? entry.category}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              entry.status === 'error'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                                : entry.status === 'warning'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                            }`}
                          >
                            {AUDIT_STATUS_LABELS[entry.status]}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDateTimeInTimeZone(entry.timestamp, publicSettings.timeZone)} {tzLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {entry.detail}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                        <span>
                          Pelaku: <strong className="text-slate-700 dark:text-slate-200">{entry.actorName}</strong> ({entry.actorRole})
                        </span>
                        {entry.targetName && (
                          <span>
                            Sasaran: <strong className="text-slate-700 dark:text-slate-200">{entry.targetName}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
