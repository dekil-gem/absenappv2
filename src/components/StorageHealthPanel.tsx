import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiDownloadFile, apiFetch } from '../lib/api';
import {
  getBrowserStorageInfo,
  requestPersistentBrowserStorage,
  type BrowserStorageInfo,
} from '../lib/offlineCache';
import { getTodayDateString } from '../shared/rules';
import { usePortal } from './PortalContext';

interface StorageFileHealth {
  name: string;
  exists: boolean;
  sizeBytes: number;
  updatedAt: string;
  sha256Short: string;
}

interface StorageHealthReport {
  status: 'sehat' | 'pulih' | 'perhatian';
  statusLabel: string;
  checkedAt: string;
  recoverySource: string;
  settingsRecoverySource: string;
  orphanedTempRemoved: number;
  dailyArchiveCount: number;
  dailyArchiveRange: { earliest: string; latest: string } | null;
  safetySnapshotCount: number;
  totalDataBytes: number;
  counts: {
    people: number;
    siswa: number;
    guru: number;
    tendik: number;
    attendance: number;
    leaves: number;
    users: number;
    waLogs: number;
  };
  files: StorageFileHealth[];
  manifestUpdatedAt: string;
  manifestMatch: boolean;
  notes: string[];
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StorageHealthPanel() {
  const { toast, refreshBootstrap } = usePortal();
  const [health, setHealth] = useState<StorageHealthReport | null>(null);
  const [browserInfo, setBrowserInfo] = useState<BrowserStorageInfo | null>(null);
  const [busy, setBusy] = useState<'' | 'load' | 'verify' | 'backup' | 'restore' | 'persist'>('');

  const loadHealth = useCallback(async () => {
    setBusy('load');
    try {
      const [serverRes, bInfo] = await Promise.all([
        apiFetch<{ health: StorageHealthReport }>('/api/storage/health'),
        getBrowserStorageInfo(),
      ]);
      setHealth(serverRes.health);
      setBrowserInfo(bInfo);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }, [toast]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const handleVerifyAndRepair = async () => {
    setBusy('verify');
    try {
      const res = await apiFetch<{ ok: boolean; health: StorageHealthReport; message: string }>(
        '/api/storage/verify',
        { method: 'POST' }
      );
      setHealth(res.health);
      toast(res.message, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleDownloadFullBackup = async () => {
    setBusy('backup');
    try {
      const filename = `cadangan_penuh_absensiqr_${getTodayDateString()}.json`;
      await apiDownloadFile('/api/storage/backup-full', filename);
      toast(`Cadangan penuh berhasil diunduh (${filename}, tanpa token/kata sandi).`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleRestoreFullBackup = async (file: File) => {
    setBusy('restore');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = await apiFetch<{
        ok: boolean;
        health: StorageHealthReport;
        message: string;
      }>('/api/storage/restore-full', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setHealth(res.health);
      toast(res.message, 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message || 'Berkas cadangan penuh tidak valid.', 'error');
    } finally {
      setBusy('');
    }
  };

  const handleRequestPersist = async () => {
    setBusy('persist');
    try {
      const granted = await requestPersistentBrowserStorage();
      const bInfo = await getBrowserStorageInfo();
      setBrowserInfo(bInfo);
      toast(
        granted
          ? 'Penyimpanan lokal browser diaktifkan sebagai permanen.'
          : 'Browser belum memberikan izin penyimpanan permanen otomatis (cache offline tetap aktif).',
        granted ? 'success' : 'info'
      );
    } finally {
      setBusy('');
    }
  };

  const statusStyle =
    health?.status === 'sehat'
      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
      : health?.status === 'pulih'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300';

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <HardDrive className="h-5 w-5 accent-text shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Kesehatan Penyimpanan &amp; Cadangan Penuh
              </h3>
              {health && (
                <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusStyle}`}>
                  {health.status === 'sehat' ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertCircle className="h-3 w-3" />
                  )}
                  {health.statusLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Setiap penulisan memakai mekanisme atomik <code>fsync</code> + cadangan berlapis (<code>latest</code> &amp; <code>prev</code>) + verifikasi checksum SHA-256 + pengaman anti-kosong agar data siswa, guru, dan absensi tidak mudah reset.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void loadHealth()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 shrink-0 self-start"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy === 'load' ? 'animate-spin' : ''}`} />
          Segarkan
        </button>
      </div>

      {health ? (
        <>
          {/* Summary Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Data Permanen</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {health.counts.people} anggota
              </p>
              <p className="text-[11px] text-slate-500 font-mono">
                S:{health.counts.siswa} · G:{health.counts.guru} · T:{health.counts.tendik}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Arsip Harian Otomatis</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {health.dailyArchiveCount} hari
              </p>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                {health.dailyArchiveRange
                  ? `${health.dailyArchiveRange.earliest} s.d. ${health.dailyArchiveRange.latest}`
                  : `${health.counts.attendance} absensi aktif`}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Integritas Checksum</p>
              <p className={`text-sm font-bold ${health.manifestMatch ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {health.manifestMatch ? 'SHA-256 Cocok' : 'Perlu Sinkron'}
              </p>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                {formatBytes(health.totalDataBytes)} · {health.safetySnapshotCount} snapshot
              </p>
            </div>
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Cache Offline Browser</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {browserInfo?.persisted === true
                  ? 'Permanen'
                  : browserInfo?.supported
                    ? 'Aktif (Standar)'
                    : 'Tidak Tersedia'}
              </p>
              <p className="text-[11px] text-slate-500 font-mono truncate">
                {browserInfo
                  ? `${formatBytes(browserInfo.usageBytes)} · Antre: ${browserInfo.queueCount}`
                  : '—'}
              </p>
            </div>
          </div>

          {/* Diagnostic notes */}
          <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/60 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200 space-y-1">
            {health.notes.map((note, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <span>{note}</span>
              </div>
            ))}
          </div>

          {/* File table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Berkas Penyimpanan</th>
                  <th className="px-3 py-2 text-right font-semibold">Ukuran</th>
                  <th className="px-3 py-2 text-left font-semibold">Checksum</th>
                  <th className="px-3 py-2 text-center font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {health.files.map((f) => (
                  <tr key={f.name}>
                    <td className="px-3 py-1.5 text-slate-800 dark:text-slate-200">{f.name}</td>
                    <td className="px-3 py-1.5 text-right text-slate-600 dark:text-slate-400 tabular-nums">
                      {f.exists ? formatBytes(f.sizeBytes) : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">
                      {f.sha256Short || '—'}
                    </td>
                    <td className="px-3 py-1.5 text-center font-sans">
                      {f.exists ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Ada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          Hilang
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="text-xs text-slate-500">Memeriksa integritas berkas penyimpanan...</p>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-2.5 pt-1">
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void handleVerifyAndRepair()}
          className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
        >
          <ShieldCheck className={`h-3.5 w-3.5 ${busy === 'verify' ? 'animate-pulse' : ''}`} />
          {busy === 'verify' ? 'Memverifikasi...' : 'Periksa & Perkuat Cadangan'}
        </button>
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void handleDownloadFullBackup()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" />
          {busy === 'backup' ? 'Menyiapkan...' : 'Unduh Cadangan Penuh (.json)'}
        </button>
        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap">
          <Upload className="h-3.5 w-3.5" />
          {busy === 'restore' ? 'Menggabungkan...' : 'Pulihkan Penuh (Gabung Aman)'}
          <input
            type="file"
            accept="application/json,.json"
            disabled={busy !== ''}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleRestoreFullBackup(f);
              e.target.value = '';
            }}
          />
        </label>
        {browserInfo?.supported && browserInfo.persisted !== true && (
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void handleRequestPersist()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
          >
            <Database className="h-3.5 w-3.5" />
            Kunci Cache Browser
          </button>
        )}
      </div>
    </section>
  );
}
