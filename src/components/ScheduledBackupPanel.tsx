import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FolderArchive,
  Lock,
  Play,
  RefreshCw,
  Save,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiDownloadFile, apiFetch } from '../lib/api';
import {
  AUTO_BACKUP_FREQUENCY_LABELS,
  AUTO_BACKUP_TARGET_LABELS,
  sanitizeAutoBackupFrequency,
  sanitizeAutoBackupRetentionCount,
  sanitizeAutoBackupTarget,
  sanitizeAutoBackupTime,
} from '../shared/backupSchedule';
import { sanitizeSheetsSyncMode } from '../shared/rules';
import type {
  AutoBackupFrequency,
  AutoBackupTarget,
  ClientSettings,
} from '../shared/types';
import { usePortal } from './PortalContext';

interface ScheduledSnapshotSummary {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  sha256Short: string;
  peopleCount: number;
  attendanceCount: number;
  leavesCount: number;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatWibDateTime(iso: string | undefined): string {
  if (!iso) return 'Belum dijadwalkan';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return `${new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })} WIB`;
}

export function ScheduledBackupPanel() {
  const { staffSettings, setStaffSettingsLocal, toast } = usePortal();

  const [enabled, setEnabled] = useState(staffSettings?.autoBackupEnabled !== false);
  const [target, setTarget] = useState<AutoBackupTarget>(
    sanitizeAutoBackupTarget(staffSettings?.autoBackupTarget)
  );
  const [frequency, setFrequency] = useState<AutoBackupFrequency>(
    sanitizeAutoBackupFrequency(staffSettings?.autoBackupFrequency)
  );
  const [backupTime, setBackupTime] = useState(
    sanitizeAutoBackupTime(staffSettings?.autoBackupTime)
  );
  const [retentionCount, setRetentionCount] = useState(
    sanitizeAutoBackupRetentionCount(staffSettings?.autoBackupRetentionCount)
  );
  const [folderName, setFolderName] = useState(
    staffSettings?.sheetsDriveFolderName ?? 'Arsip AbsensiQR MA BAITULHIKMAH'
  );
  const [snapshots, setSnapshots] = useState<ScheduledSnapshotSummary[]>([]);
  const [busy, setBusy] = useState<'' | 'load' | 'save' | 'run' | 'dl'>('');

  useEffect(() => {
    if (!staffSettings) return;
    setEnabled(staffSettings.autoBackupEnabled !== false);
    setTarget(sanitizeAutoBackupTarget(staffSettings.autoBackupTarget));
    setFrequency(sanitizeAutoBackupFrequency(staffSettings.autoBackupFrequency));
    setBackupTime(sanitizeAutoBackupTime(staffSettings.autoBackupTime));
    setRetentionCount(sanitizeAutoBackupRetentionCount(staffSettings.autoBackupRetentionCount));
    setFolderName(staffSettings.sheetsDriveFolderName ?? 'Arsip AbsensiQR MA BAITULHIKMAH');
  }, [staffSettings]);

  const loadSnapshots = useCallback(async () => {
    setBusy('load');
    try {
      const res = await apiFetch<{
        snapshots: ScheduledSnapshotSummary[];
        settings?: ClientSettings;
      }>('/api/storage/scheduled-snapshots');
      setSnapshots(res.snapshots ?? []);
      if (res.settings) setStaffSettingsLocal(res.settings);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }, [setStaffSettingsLocal, toast]);

  useEffect(() => {
    void loadSnapshots();
  }, [loadSnapshots]);

  const handleSaveSchedule = async () => {
    setBusy('save');
    try {
      const res = await apiFetch<{
        ok: boolean;
        settings: ClientSettings;
        message: string;
      }>('/api/storage/schedule-config', {
        method: 'POST',
        body: JSON.stringify({
          autoBackupEnabled: enabled,
          autoBackupTarget: target,
          autoBackupFrequency: frequency,
          autoBackupTime: backupTime,
          autoBackupRetentionCount: retentionCount,
          sheetsDriveFolderName: folderName.trim() || 'Arsip AbsensiQR MA BAITULHIKMAH',
        }),
      });
      setStaffSettingsLocal(res.settings);
      toast(res.message, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleRunNow = async () => {
    setBusy('run');
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        settings: ClientSettings;
        snapshots: ScheduledSnapshotSummary[];
      }>('/api/storage/run-scheduled-backup', { method: 'POST' });
      setStaffSettingsLocal(res.settings);
      setSnapshots(res.snapshots ?? []);
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const handleDownloadSnapshot = async (fileName: string) => {
    setBusy('dl');
    try {
      await apiDownloadFile(`/api/storage/scheduled-snapshots/${fileName}`, fileName);
      toast(`Snapshot ${fileName} berhasil diunduh.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const isReadOnly = sanitizeSheetsSyncMode(staffSettings?.sheetsSyncMode) === 'read_only';
  const lastOk = staffSettings?.autoBackupLastRunOk;
  const folderUrl = staffSettings?.sheetsDriveFolderUrl?.trim() || '';

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <CloudUpload className="h-5 w-5 accent-text shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Pencadangan Otomatis Terjadwal (Google Drive / Cloud Storage)
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  enabled
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <span className="relative inline-flex h-1.5 w-1.5">
                  {enabled && (
                    <span className="cloud-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                      enabled ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </span>
                {enabled ? 'Terjadwal Aktif' : 'Dijeda'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Buat snapshot permanen anti-reset secara berkala (berchecksum SHA-256, tanpa token/kata sandi) dan koordinasikan arsip terpisah ke Google Drive atau Cloud Firestore.
            </p>
          </div>
        </div>
        {folderUrl && (
          <a
            href={folderUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-nowrap shrink-0 self-start"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Buka Folder Drive
          </a>
        )}
      </div>

      {/* Live Schedule Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Jadwal Berikutnya</span>
            <CalendarClock className="h-3.5 w-3.5 accent-text" />
          </div>
          <p className="text-xs font-bold text-slate-900 dark:text-white font-mono">
            {enabled ? formatWibDateTime(staffSettings?.autoBackupNextRunAt) : 'Nonaktif'}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {AUTO_BACKUP_FREQUENCY_LABELS[frequency]}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Eksekusi Terakhir</span>
            {lastOk === false ? (
              <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            )}
          </div>
          <p className="text-xs font-bold text-slate-900 dark:text-white font-mono">
            {staffSettings?.autoBackupLastRunAt
              ? formatWibDateTime(staffSettings.autoBackupLastRunAt)
              : 'Belum pernah berjalan'}
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            {lastOk === false ? 'Perlu pemeriksaan' : lastOk === true ? 'Sukses terverifikasi' : 'Siap dijalankan'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-0.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Snapshot Tersimpan</span>
            <FolderArchive className="h-3.5 w-3.5 accent-text" />
          </div>
          <p className="text-xs font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {snapshots.length} / {retentionCount} berkas
          </p>
          <p className="text-[11px] text-slate-500 truncate">
            Rotasi otomatis anti-penuh
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/40 space-y-3.5">
        <label className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 accent-teal-600"
          />
          Aktifkan pencadangan otomatis terjadwal anti-reset
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Tujuan Pencadangan
            </label>
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as AutoBackupTarget)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {(Object.keys(AUTO_BACKUP_TARGET_LABELS) as AutoBackupTarget[]).map((k) => (
                <option key={k} value={k}>
                  {AUTO_BACKUP_TARGET_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Frekuensi Jadwal
            </label>
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as AutoBackupFrequency)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              {(Object.keys(AUTO_BACKUP_FREQUENCY_LABELS) as AutoBackupFrequency[]).map((k) => (
                <option key={k} value={k}>
                  {AUTO_BACKUP_FREQUENCY_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Jam Eksekusi (WIB)
            </label>
            <input
              type="time"
              disabled={frequency === 'hourly' || frequency === 'every_6h'}
              value={backupTime}
              onChange={(e) => setBackupTime(e.target.value || '22:00')}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Batas Retensi Snapshot
            </label>
            <input
              type="number"
              min={3}
              max={60}
              value={retentionCount}
              onChange={(e) => setRetentionCount(sanitizeAutoBackupRetentionCount(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        {target === 'local_and_drive' && (
          <div className="space-y-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Nama Folder Arsip Google Drive (Salinan Terpisah)
              </label>
              <input
                type="text"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="Arsip AbsensiQR MA BAITULHIKMAH"
                className="w-full sm:max-w-md rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            {isReadOnly && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50/75 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600" />
                <span>
                  Mode <strong>Read-Only Sheet Sync</strong> aktif: snapshot lokal anti-reset tetap dibuat otomatis sesuai jadwal, sedangkan penulisan ke Google Drive/Spreadsheet dilewati otomatis agar data sumber asli Anda tidak pernah berubah.
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {staffSettings?.autoBackupLastRunMessage && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            lastOk === false
              ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-emerald-200/80 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
          }`}
        >
          {lastOk === false ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          )}
          <span className="leading-snug">{staffSettings.autoBackupLastRunMessage}</span>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void handleSaveSchedule()}
          className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" />
          {busy === 'save' ? 'Menyimpan...' : 'Simpan Jadwal Otomatis'}
        </button>
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void handleRunNow()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 whitespace-nowrap"
        >
          <Play className={`h-3.5 w-3.5 ${busy === 'run' ? 'animate-pulse' : ''}`} />
          {busy === 'run' ? 'Mencadangkan...' : 'Jalankan Cadangan Sekarang'}
        </button>
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => void loadSnapshots()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy === 'load' ? 'animate-spin' : ''}`} />
          Segarkan Daftar
        </button>
      </div>

      {/* Snapshot list */}
      {snapshots.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/70 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Berkas Snapshot Otomatis</th>
                <th className="px-3 py-2 text-left font-semibold">Waktu (WIB)</th>
                <th className="px-3 py-2 text-right font-semibold">Data</th>
                <th className="px-3 py-2 text-right font-semibold">Ukuran</th>
                <th className="px-3 py-2 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {snapshots.map((snap) => (
                <tr key={snap.fileName}>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                    {snap.fileName}
                    {snap.sha256Short && (
                      <span className="ml-2 text-slate-400">#{snap.sha256Short}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatWibDateTime(snap.createdAt)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {snap.peopleCount} org · {snap.attendanceCount} abs
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {formatBytes(snap.sizeBytes)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busy === 'dl'}
                      onClick={() => void handleDownloadSnapshot(snap.fileName)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Download className="h-3 w-3" />
                      Unduh
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
