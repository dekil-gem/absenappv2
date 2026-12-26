import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Lock,
  PlugZap,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  sanitizeSheetsLivePullIntervalSec,
  sanitizeSheetsSyncMode,
} from '../shared/rules';
import type { ClientSettings, SheetsLastPullSummary } from '../shared/types';
import { usePortal } from './PortalContext';

function formatRelativeIndo(iso: string | undefined, nowMs: number): string {
  if (!iso) return 'Belum pernah';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function extractSheetIdHint(url?: string): string {
  if (!url) return '';
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(url);
  if (!match) return '';
  const id = match[1];
  return id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id;
}

interface LivePingSnapshot {
  ok: boolean;
  checkedAt: string;
  latencyMs?: number;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  sheetNames: string[];
  scriptVersion?: string;
  latestScriptVersion?: string;
  isLegacyScript?: boolean;
  scheduleTabPresent?: boolean;
  message: string;
  hint?: string;
}

const KEY_MONITORED_TABS = [
  'Siswa',
  'Guru',
  'Tendik',
  'Absensi',
  'Jadwal_Guru',
  'Mata_Pelajaran',
  'Kontak_Layanan',
  'Pengaturan',
] as const;

export function ReadOnlySyncMonitorPanel({
  onOpenSettings,
  onOpenSchedules,
  surfaceClass = 'bg-white dark:bg-slate-900',
}: {
  onOpenSettings?: () => void;
  onOpenSchedules?: () => void;
  surfaceClass?: string;
}) {
  const {
    staffSettings,
    setStaffSettingsLocal,
    sseConnected,
    refreshBootstrap,
    toast,
  } = usePortal();

  const [pulling, setPulling] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [pullingSchedules, setPullingSchedules] = useState(false);
  const [syncingTwoWay, setSyncingTwoWay] = useState(false);
  const [autoPing, setAutoPing] = useState(false);
  const [livePing, setLivePing] = useState<LivePingSnapshot | null>(null);
  const [scheduleSyncMsg, setScheduleSyncMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const didInitialPingRef = useRef(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const webhookUrl = staffSettings?.appsScriptWebhookUrl?.trim() || '';

  const runLivePing = useCallback(
    async (silent = false) => {
      if (!webhookUrl) {
        if (!silent) {
          toast('Hubungkan URL Web App Google Apps Script di menu Excel & Sheets terlebih dahulu.', 'error');
          onOpenSettings?.();
        }
        return;
      }
      setPinging(true);
      try {
        const res = await apiFetch<{
          ok: boolean;
          latencyMs?: number;
          spreadsheetName?: string;
          spreadsheetUrl?: string;
          sheetNames?: string[];
          scriptVersion?: string;
          latestScriptVersion?: string;
          isLegacyScript?: boolean;
          scheduleTabPresent?: boolean;
          message: string;
          hint?: string;
          settings?: ClientSettings;
        }>('/api/sheets/test', {
          method: 'POST',
          body: JSON.stringify({ url: webhookUrl, saveUrl: false }),
        });
        if (res.settings) setStaffSettingsLocal(res.settings);
        setLivePing({
          ok: res.ok,
          checkedAt: new Date().toISOString(),
          latencyMs: res.latencyMs,
          spreadsheetName: res.spreadsheetName,
          spreadsheetUrl: res.spreadsheetUrl,
          sheetNames: Array.isArray(res.sheetNames) ? res.sheetNames : [],
          scriptVersion: res.scriptVersion,
          latestScriptVersion: res.latestScriptVersion,
          isLegacyScript: res.isLegacyScript,
          scheduleTabPresent: res.scheduleTabPresent,
          message: res.message,
          hint: res.hint,
        });
        if (!silent) {
          toast(res.message, res.ok ? 'success' : 'error');
        }
      } catch (err) {
        const msg = (err as Error).message || 'Gagal memeriksa koneksi Google Spreadsheet.';
        setLivePing({
          ok: false,
          checkedAt: new Date().toISOString(),
          sheetNames: [],
          message: msg,
        });
        if (!silent) toast(msg, 'error');
      } finally {
        setPinging(false);
      }
    },
    [webhookUrl, setStaffSettingsLocal, toast, onOpenSettings]
  );

  // Silent read-only ping once when Admin dashboard mounts
  useEffect(() => {
    if (!webhookUrl || didInitialPingRef.current) return;
    didInitialPingRef.current = true;
    void runLivePing(true);
  }, [webhookUrl, runLivePing]);

  // Optional periodic live connection check (every 60s)
  useEffect(() => {
    if (!autoPing || !webhookUrl) return;
    const id = window.setInterval(() => {
      void runLivePing(true);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [autoPing, webhookUrl, runLivePing]);

  if (!staffSettings) return null;

  const mode = sanitizeSheetsSyncMode(staffSettings.sheetsSyncMode);
  const isReadOnly = mode === 'read_only';
  const isTwoWay = mode === 'two_way';
  const protectFormat = staffSettings.sheetsProtectFormat !== false;
  const hasWebhook = Boolean(webhookUrl);
  const livePullEnabled = Boolean(staffSettings.sheetsLivePullEnabled);
  const intervalSec = sanitizeSheetsLivePullIntervalSec(staffSettings.sheetsLivePullIntervalSec);
  const pullOk = staffSettings.sheetsLastPullOk;
  const lastPullAt = staffSettings.sheetsLastPullAt;
  const summary: SheetsLastPullSummary | null | undefined = staffSettings.sheetsLastPullSummary;
  const sheetUrl = livePing?.spreadsheetUrl || staffSettings.sheetsSpreadsheetUrl?.trim() || '';
  const sheetIdHint = extractSheetIdHint(sheetUrl);

  const normalizedTabs = new Set((livePing?.sheetNames ?? []).map((n) => n.trim().toLowerCase()));
  const connOk = livePing ? livePing.ok : pullOk !== false && hasWebhook;

  const handlePullNow = async () => {
    if (!hasWebhook) {
      toast('Hubungkan URL Web App Google Apps Script di menu Excel & Sheets terlebih dahulu.', 'error');
      onOpenSettings?.();
      return;
    }
    setPulling(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        settings?: ClientSettings;
      }>('/api/sheets/live-pull-now', { method: 'POST' });
      if (res.settings) setStaffSettingsLocal(res.settings);
      toast(res.message, res.ok ? 'success' : 'error');
      if (res.ok) await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPulling(false);
    }
  };

  const handlePullSchedules = async () => {
    if (!hasWebhook) {
      toast('Hubungkan URL Web App Google Apps Script terlebih dahulu.', 'error');
      onOpenSettings?.();
      return;
    }
    setPullingSchedules(true);
    setScheduleSyncMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        added?: number;
        updated?: number;
      }>('/api/sheets/pull-schedules', { method: 'POST' });
      const text = res.hint ? `${res.message} ${res.hint}` : res.message;
      setScheduleSyncMsg({ ok: res.ok, text });
      toast(res.message, res.ok ? 'success' : 'error');
      if (res.ok && ((res.added ?? 0) > 0 || (res.updated ?? 0) > 0)) {
        await refreshBootstrap();
      }
    } catch (err) {
      const msg = (err as Error).message || 'Gagal menarik jadwal guru dari Spreadsheet.';
      setScheduleSyncMsg({ ok: false, text: msg });
      toast(msg, 'error');
    } finally {
      setPullingSchedules(false);
    }
  };

  const handleSyncTwoWay = async () => {
    if (!hasWebhook) {
      toast('Hubungkan URL Web App Google Apps Script terlebih dahulu.', 'error');
      onOpenSettings?.();
      return;
    }
    setSyncingTwoWay(true);
    setScheduleSyncMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        blockedWriteByReadOnly?: boolean;
        message: string;
        hint?: string;
      }>('/api/sheets/sync-two-way', { method: 'POST' });
      const text = res.hint ? `${res.message} ${res.hint}` : res.message;
      setScheduleSyncMsg({ ok: res.ok && !res.blockedWriteByReadOnly, text });
      toast(res.message, res.ok && !res.blockedWriteByReadOnly ? 'success' : 'info');
      await refreshBootstrap();
    } catch (err) {
      const msg = (err as Error).message || 'Gagal menjalankan sinkronisasi dua arah.';
      setScheduleSyncMsg({ ok: false, text: msg });
      toast(msg, 'error');
    } finally {
      setSyncingTwoWay(false);
    }
  };

  return (
    <section
      aria-label="Status Koneksi Langsung Google Spreadsheet"
      className={`rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 ${surfaceClass}`}
    >
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
              {isReadOnly ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </span>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Status Koneksi Langsung Google Spreadsheet
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                isReadOnly
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : isTwoWay
                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              }`}
            >
              {isReadOnly
                ? 'Read-Only Terkunci'
                : isTwoWay
                  ? 'Dua Arah Otomatis'
                  : 'Append-Only'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                sseConnected
                  ? 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sseConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {sseConnected ? 'Real-Time Aktif' : 'Menghubungkan…'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pantau koneksi langsung ke Google Spreadsheet untuk sinkronisasi data <strong>absensi</strong> dan <strong>jadwal guru</strong> secara real-time.
            {isReadOnly
              ? ' Mode Read-Only menjaga database luar tetap aman tanpa operasi tulis keluar.'
              : isTwoWay
                ? ' Mode Dua Arah otomatis menarik & mengirim perubahan terbaru tanpa menghapus baris lama.'
                : ' Mode Append-Only hanya menambah baris baru tanpa menimpa data lama.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasWebhook && (
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer select-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
              <input
                type="checkbox"
                checked={autoPing}
                onChange={(e) => setAutoPing(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-emerald-600"
              />
              Auto Cek (60 dtk)
            </label>
          )}
          <button
            type="button"
            disabled={pinging || !hasWebhook}
            onClick={() => void runLivePing(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200 whitespace-nowrap"
          >
            <PlugZap className={`h-3.5 w-3.5 ${pinging ? 'animate-pulse' : ''}`} />
            {pinging ? 'Mengecek...' : 'Cek Koneksi'}
          </button>
          <button
            type="button"
            disabled={pulling || !hasWebhook}
            onClick={() => void handlePullNow()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pulling ? 'animate-spin' : ''}`} />
            {pulling ? 'Menarik...' : 'Sinkron Absensi'}
          </button>
          <button
            type="button"
            disabled={pullingSchedules || !hasWebhook}
            onClick={() => void handlePullSchedules()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-200 whitespace-nowrap"
          >
            <CalendarClock className={`h-3.5 w-3.5 ${pullingSchedules ? 'animate-pulse' : ''}`} />
            {pullingSchedules ? 'Menarik...' : 'Tarik Jadwal'}
          </button>
          <button
            type="button"
            disabled={syncingTwoWay || !hasWebhook}
            onClick={() => void handleSyncTwoWay()}
            className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingTwoWay ? 'animate-spin' : ''}`} />
            {syncingTwoWay ? 'Sinkron...' : 'Sinkron 2 Arah'}
          </button>
          {sheetUrl && (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka Sheet
            </a>
          )}
        </div>
      </div>

      {/* Live Health Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Koneksi Langsung</span>
            {!hasWebhook ? (
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
            ) : !connOk ? (
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              !hasWebhook
                ? 'text-amber-700 dark:text-amber-400'
                : !connOk
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {!hasWebhook
              ? 'Belum Terhubung'
              : pinging && !livePing
                ? 'Memeriksa…'
                : !connOk
                  ? 'Perlu Cek URL'
                  : livePing
                    ? `Terhubung (${livePing.latencyMs ?? 0} ms)`
                    : 'Terhubung Aman'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
            {livePing?.spreadsheetName
              ? `${livePing.spreadsheetName} · ${livePing.sheetNames.length} tab`
              : sheetIdHint
                ? `ID: ${sheetIdHint}`
                : 'Atur URL di Excel & Sheets'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Sinkronisasi Absensi</span>
            <Radio className={`h-3.5 w-3.5 ${livePullEnabled ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}`} />
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {livePullEnabled ? `Live tiap ${intervalSec} dtk` : 'Manual / Saat Boot'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Tarik terakhir: {formatRelativeIndo(lastPullAt, nowMs)}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Referensi &amp; Absensi</span>
            <Table2 className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          {summary ? (
            <>
              <p className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {summary.siswa + summary.guru + summary.tendik} orang
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                S:{summary.siswa} · G:{summary.guru} · T:{summary.tendik} · Abs:{summary.absensi}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">—</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Klik Sinkron Absensi untuk membaca
              </p>
            </>
          )}
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Skrip &amp; Proteksi</span>
            {livePing?.isLegacyScript ? (
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              livePing?.isLegacyScript
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {livePing?.ok
              ? livePing.isLegacyScript
                ? 'Skrip Versi Lama'
                : `Versi ${livePing.scriptVersion}`
              : isReadOnly
                ? '0 Tulis Keluar'
                : 'Append-Only'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {livePing
              ? `Cek: ${formatRelativeIndo(livePing.checkedAt, nowMs)}`
              : protectFormat
                ? 'Format & rumus terlindungi'
                : 'Format kolom standar'}
          </p>
        </div>
      </div>

      {/* Live Tab Matrix for Attendance & Teacher Schedule */}
      {livePing?.ok && livePing.sheetNames.length > 0 && (
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Deteksi Tab Spreadsheet ({livePing.sheetNames.length} tab aktif)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenSchedules && (
                <button
                  type="button"
                  onClick={onOpenSchedules}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  Buka Jadwal Guru
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:underline dark:text-slate-300"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Kelola Koneksi
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {KEY_MONITORED_TABS.map((tabName) => {
              const present = normalizedTabs.has(tabName.toLowerCase());
              return (
                <span
                  key={tabName}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    present
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300'
                  }`}
                >
                  {present ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <AlertCircle className="h-3 w-3 text-amber-600" />
                  )}
                  {tabName}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Alerts & Feedback */}
      {livePing?.isLegacyScript && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              Skrip Google Apps Script masih versi lama ({livePing.scriptVersion || 'lama'}).
            </p>
            <p className="text-[11px] opacity-90">
              Untuk sinkronisasi tabel <strong>Jadwal_Guru</strong>, <strong>Mata_Pelajaran</strong>, dan izin Google Drive, perbarui Code.gs ke versi <strong>{livePing.latestScriptVersion}</strong> melalui panel panduan di menu Jadwal Guru atau Excel &amp; Sheets.
            </p>
          </div>
        </div>
      )}

      {scheduleSyncMsg && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            scheduleSyncMsg.ok
              ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/35 dark:text-emerald-200'
              : 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200'
          }`}
        >
          {scheduleSyncMsg.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          )}
          <span className="leading-snug">{scheduleSyncMsg.text}</span>
        </div>
      )}

      {staffSettings.sheetsLastPullMessage && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            pullOk === false
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/35 dark:text-emerald-200'
          }`}
        >
          {pullOk === false ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          )}
          <span className="leading-snug">{staffSettings.sheetsLastPullMessage}</span>
        </div>
      )}
    </section>
  );
}
