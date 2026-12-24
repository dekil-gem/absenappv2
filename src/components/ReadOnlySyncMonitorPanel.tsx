import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Lock,
  Radio,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  sanitizeSheetsLivePullIntervalSec,
  sanitizeSheetsSyncMode,
} from '../shared/rules';
import type { ClientSettings, SheetsLastPullSummary } from '../shared/types';
import { usePortal } from './PortalContext';

function formatRelativeIndo(iso: string | undefined, nowMs: number): string {
  if (!iso) return 'Belum pernah ditarik';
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

export function ReadOnlySyncMonitorPanel({
  onOpenSettings,
  surfaceClass = 'bg-white dark:bg-slate-900',
}: {
  onOpenSettings?: () => void;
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  if (!staffSettings) return null;

  const mode = sanitizeSheetsSyncMode(staffSettings.sheetsSyncMode);
  const isReadOnly = mode === 'read_only';
  const protectFormat = staffSettings.sheetsProtectFormat !== false;
  const hasWebhook = Boolean(staffSettings.appsScriptWebhookUrl?.trim());
  const livePullEnabled = Boolean(staffSettings.sheetsLivePullEnabled);
  const intervalSec = sanitizeSheetsLivePullIntervalSec(staffSettings.sheetsLivePullIntervalSec);
  const pullOk = staffSettings.sheetsLastPullOk;
  const lastPullAt = staffSettings.sheetsLastPullAt;
  const summary: SheetsLastPullSummary | null | undefined = staffSettings.sheetsLastPullSummary;
  const sheetUrl = staffSettings.sheetsSpreadsheetUrl?.trim() || '';
  const sheetIdHint = extractSheetIdHint(sheetUrl);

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

  return (
    <section
      aria-label="Monitoring Status Sinkronisasi Live Google Spreadsheet"
      className={`rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 ${surfaceClass}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
              {isReadOnly ? <Lock className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </span>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Monitoring Sinkronisasi Live Google Spreadsheet
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                isReadOnly
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              }`}
            >
              {isReadOnly ? 'Read-Only Terkunci' : 'Append-Only'}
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
            {isReadOnly
              ? 'Database luar diproteksi penuh (0 operasi tulis keluar). Aplikasi hanya mengambil data referensi secara aman tanpa mengubah isi maupun format spreadsheet.'
              : 'Mode tambah baris baru (Append-Only). Baris lama & format lembar kerja asli tetap terlindungi.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sheetUrl && (
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka Sheet
            </a>
          )}
          <button
            type="button"
            disabled={pulling}
            onClick={() => void handlePullNow()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pulling ? 'animate-spin' : ''}`} />
            {pulling ? 'Menarik Data...' : 'Tarik Live Sekarang'}
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Kelola Koneksi
            </button>
          )}
        </div>
      </div>

      {/* Live Health Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Status Koneksi</span>
            {!hasWebhook ? (
              <AlertCircle className="h-3.5 w-3.5 text-amber-500" />
            ) : pullOk === false ? (
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              !hasWebhook
                ? 'text-amber-700 dark:text-amber-400'
                : pullOk === false
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {!hasWebhook ? 'Belum Terhubung' : pullOk === false ? 'Perlu Cek URL' : 'Terhubung Aman'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
            {sheetIdHint ? `ID: ${sheetIdHint}` : hasWebhook ? 'Web App /exec aktif' : 'Atur URL di Excel & Sheets'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Sinkronisasi Live</span>
            <Radio className={`h-3.5 w-3.5 ${livePullEnabled ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}`} />
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {livePullEnabled ? `Tiap ${intervalSec} dtk` : 'Manual / Saat Boot'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Terakhir: {formatRelativeIndo(lastPullAt, nowMs)}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Integritas Sumber</span>
            <Lock className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
            {isReadOnly ? '0 Tulis Keluar' : 'Hanya Tambah Baru'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {protectFormat ? 'Format & rumus terlindungi' : 'Format kolom standar'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Referensi Terbaca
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
                Klik Tarik Live untuk membaca
              </p>
            </>
          )}
        </div>
      </div>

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
