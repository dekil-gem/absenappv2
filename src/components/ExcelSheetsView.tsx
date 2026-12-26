import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Lock,
  PlugZap,
  Radio,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiDownloadFile, apiFetch, readFileAsDataUrl } from '../lib/api';
import {
  createDefaultSheetsPullScopes,
  getTodayDateString,
  sanitizeSheetsLivePullIntervalSec,
  sanitizeSheetsPullScopes,
  sanitizeSheetsSyncMode,
} from '../shared/rules';
import { countTotalSpreadsheetRows } from '../shared/sheetsSync';
import type {
  ClientSettings,
  DailyDriveArchiveEntry,
  SheetSyncCounts,
  SheetsLastPullSummary,
  SheetsPullScopes,
  SheetsSyncMode,
} from '../shared/types';
import { usePortal } from './PortalContext';

interface TestResult {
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
}

interface PullPreview {
  spreadsheetName: string;
  siswaCount: number;
  guruCount: number;
  tendikCount: number;
  penggunaCount?: number;
  pengaturanCount?: number;
  absensiCount?: number;
  izinSakitCount?: number;
  previewSiswa: Array<Record<string, unknown>>;
  previewGuru: Array<Record<string, unknown>>;
  previewTendik: Array<Record<string, unknown>>;
  previewPengguna?: Array<Record<string, unknown>>;
  previewPengaturan?: Array<Record<string, unknown>>;
  added: number;
  updated: number;
  usersAdded?: number;
  usersUpdated?: number;
  attendanceAdded?: number;
  attendanceUpdated?: number;
  leavesAdded?: number;
  leavesUpdated?: number;
  settingsAppliedKeys?: string[];
}

export function ExcelSheetsView() {
  const {
    staffSettings,
    setStaffSettingsLocal,
    people,
    attendance,
    leaves,
    users,
    waLogs,
    lastExcelSyncAt,
    session,
    toast,
    refreshBootstrap,
  } = usePortal();

  const isAdmin = session?.role === 'admin';
  const canConfigure = session?.role === 'admin' || session?.role === 'petugas';

  const [webhookUrl, setWebhookUrl] = useState(staffSettings?.appsScriptWebhookUrl ?? '');
  const [spreadsheetUrl, setSpreadsheetUrl] = useState(staffSettings?.sheetsSpreadsheetUrl ?? '');
  const [autoSync, setAutoSync] = useState(Boolean(staffSettings?.sheetsAutoSync));
  const [syncMode, setSyncMode] = useState<SheetsSyncMode>(() => sanitizeSheetsSyncMode(staffSettings?.sheetsSyncMode));
  const [protectFormat, setProtectFormat] = useState<boolean>(staffSettings?.sheetsProtectFormat !== false);
  const [livePullEnabled, setLivePullEnabled] = useState<boolean>(Boolean(staffSettings?.sheetsLivePullEnabled));
  const [livePullIntervalSec, setLivePullIntervalSec] = useState<number>(() =>
    sanitizeSheetsLivePullIntervalSec(staffSettings?.sheetsLivePullIntervalSec)
  );
  const [pullScopes, setPullScopes] = useState<SheetsPullScopes>(() =>
    sanitizeSheetsPullScopes(staffSettings?.sheetsPullScopes ?? createDefaultSheetsPullScopes())
  );
  const [scriptModePreview, setScriptModePreview] = useState<SheetsSyncMode>(() =>
    sanitizeSheetsSyncMode(staffSettings?.sheetsSyncMode)
  );
  const [newSecret, setNewSecret] = useState('');
  const [includeHistoryOnImport, setIncludeHistoryOnImport] = useState(false);
  const [recapMonth, setRecapMonth] = useState(() => getTodayDateString().slice(0, 7));
  const [recapSession, setRecapSession] = useState<'all' | 'harian' | 'jam_1_2' | 'jam_3_4' | 'jam_5_6' | 'jam_7_8'>('all');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [livePullResult, setLivePullResult] = useState<{
    ok: boolean;
    message: string;
    hint?: string;
    summary?: SheetsLastPullSummary;
  } | null>(null);
  const [syncResult, setSyncResult] = useState<{
    ok: boolean;
    message: string;
    hint?: string;
    counts?: SheetSyncCounts;
    totalRows?: number;
  } | null>(null);
  const [importSummary, setImportSummary] = useState<{
    added: number;
    updated: number;
    usersAdded?: number;
    usersUpdated?: number;
    attendanceAdded: number;
    leavesAdded: number;
    totalRows: number;
    sheetsRead: string[];
  } | null>(null);
  const [pullPreview, setPullPreview] = useState<PullPreview | null>(null);

  const [showScript, setShowScript] = useState(true);
  const [subTab, setSubTab] = useState<'sync' | 'tabs' | 'pull' | 'drive' | 'script'>('sync');
  const [scriptCode, setScriptCode] = useState('');
  const [manifestJson, setManifestJson] = useState('');
  const [scriptVersion, setScriptVersion] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedManifest, setCopiedManifest] = useState(false);
  const [dirtyConfig, setDirtyConfig] = useState(false);

  const [driveAutoArchive, setDriveAutoArchive] = useState(Boolean(staffSettings?.sheetsDriveAutoArchive));
  const [driveFolderName, setDriveFolderName] = useState(
    staffSettings?.sheetsDriveFolderName ?? 'Arsip AbsensiQR MA BAITULHIKMAH'
  );
  const [archiveDate, setArchiveDate] = useState(() => getTodayDateString());
  const [driveResult, setDriveResult] = useState<{
    ok: boolean;
    message: string;
    hint?: string;
    spreadsheetUrl?: string;
    folderUrl?: string;
    jsonBackupUrl?: string;
  } | null>(null);
  const [dirtyDrive, setDirtyDrive] = useState(false);

  const fetchScriptTemplate = useCallback(async (mode: SheetsSyncMode, pf: boolean) => {
    try {
      const res = await apiFetch<{
        code: string;
        manifestJson?: string;
        scriptVersion?: string;
      }>(
        `/api/sheets/apps-script-code?mode=${encodeURIComponent(mode)}&protectFormat=${pf ? 'true' : 'false'}`
      );
      setScriptCode(res.code);
      if (res.manifestJson) setManifestJson(res.manifestJson);
      if (res.scriptVersion) setScriptVersion(res.scriptVersion);
    } catch {
      // silent fallback
    }
  }, []);

  // Sync local inputs when server settings change externally (unless user is actively editing)
  useEffect(() => {
    if (!staffSettings || dirtyConfig) return;
    setWebhookUrl(staffSettings.appsScriptWebhookUrl ?? '');
    setSpreadsheetUrl(staffSettings.sheetsSpreadsheetUrl ?? '');
    setAutoSync(Boolean(staffSettings.sheetsAutoSync));
    const nextMode = sanitizeSheetsSyncMode(staffSettings.sheetsSyncMode);
    setSyncMode(nextMode);
    setScriptModePreview(nextMode);
    setProtectFormat(staffSettings.sheetsProtectFormat !== false);
    setLivePullEnabled(Boolean(staffSettings.sheetsLivePullEnabled));
    setLivePullIntervalSec(sanitizeSheetsLivePullIntervalSec(staffSettings.sheetsLivePullIntervalSec));
    setPullScopes(sanitizeSheetsPullScopes(staffSettings.sheetsPullScopes ?? createDefaultSheetsPullScopes()));
  }, [staffSettings, dirtyConfig]);

  useEffect(() => {
    if (!staffSettings || dirtyDrive) return;
    setDriveAutoArchive(Boolean(staffSettings.sheetsDriveAutoArchive));
    setDriveFolderName(staffSettings.sheetsDriveFolderName ?? 'Arsip AbsensiQR MA BAITULHIKMAH');
  }, [staffSettings, dirtyDrive]);

  useEffect(() => {
    if (!showScript) return;
    void fetchScriptTemplate(scriptModePreview, protectFormat);
  }, [showScript, scriptModePreview, protectFormat, fetchScriptTemplate]);

  const liveCounts = useMemo(() => {
    const siswa = people.filter((p) => p.type === 'siswa').length;
    const guru = people.filter((p) => p.type === 'guru').length;
    const tendik = people.filter((p) => p.type === 'tendik').length;
    const classes = new Set(
      people
        .filter((p) => p.type === 'siswa' && p.className && p.className !== 'Dewan Guru' && p.className !== 'Staf TU / Tendik')
        .map((p) => p.className)
    ).size;
    return [
      { tab: 'Ringkasan', count: 1, desc: 'KPI & info madrasah hari ini' },
      { tab: 'Siswa', count: siswa, desc: 'NISN, kelas, wali, No. WA, QR' },
      { tab: 'Guru', count: guru, desc: 'NIP/NUPTK, unit, No. WA, QR' },
      { tab: 'Tendik', count: tendik, desc: 'NIP/ID Staf TU & Tendik, QR' },
      { tab: 'Absensi', count: attendance.length, desc: 'Riwayat harian & sesi jam 1–8' },
      { tab: 'Izin_Sakit', count: leaves.length, desc: 'Semua pengajuan & status tinjauan' },
      { tab: 'Rekap_Kelas', count: classes, desc: 'Rekap kehadiran per kelas hari ini' },
      { tab: 'Kalender', count: (staffSettings?.calendarEvents ?? []).length, desc: 'Libur nasional, madrasah & agenda' },
      { tab: 'Pengguna', count: users.length, desc: 'Daftar akun staf (tanpa sandi)' },
      { tab: 'Log_WA', count: waLogs.length, desc: 'Riwayat notifikasi WhatsApp' },
      { tab: 'Pengaturan', count: 40, desc: 'Identitas, tampilan, suara, BP-BK & jadwal' },
    ];
  }, [people, attendance.length, leaves.length, users.length, waLogs.length, staffSettings?.calendarEvents]);

  const totalLiveRows = useMemo(
    () => liveCounts.reduce((sum, item) => sum + item.count, 0),
    [liveCounts]
  );

  const handleDownloadWorkbook = async () => {
    try {
      await apiDownloadFile('/api/excel/download', 'absensi_terpusat.xlsx');
      toast('Buku kerja lengkap absensi_terpusat.xlsx (11 sheet) berhasil diunduh.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await apiDownloadFile('/api/excel/template', 'template_absensiqr_mabaitulhikmah.xlsx');
      toast('Template Excel multi-sheet (Siswa, Guru, Tendik, Petunjuk) berhasil diunduh.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleDownloadMonthlyRecap = async () => {
    if (!/^\d{4}-\d{2}$/.test(recapMonth)) {
      toast('Pilih bulan laporan terlebih dahulu.', 'error');
      return;
    }
    setBusyAction('monthly-recap');
    try {
      const sessionSlug = recapSession !== 'all' ? `_${recapSession}` : '';
      const filename = `rekap_bulanan_lengkap_${recapMonth}${sessionSlug}.xlsx`;
      await apiDownloadFile(
        `/api/excel/monthly-recap?month=${encodeURIComponent(recapMonth)}&session=${encodeURIComponent(recapSession)}`,
        filename
      );
      toast(`Rekapitulasi bulanan bertab (${filename}) berhasil diunduh.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportExcel = async (file: File) => {
    setBusyAction('import');
    setImportSummary(null);
    try {
      const base64 = await readFileAsDataUrl(file, 10 * 1024 * 1024);
      const res = await apiFetch<{
        added: number;
        updated: number;
        usersAdded?: number;
        usersUpdated?: number;
        attendanceAdded: number;
        leavesAdded: number;
        totalRows: number;
        sheetsRead: string[];
      }>('/api/excel/import', {
        method: 'POST',
        body: JSON.stringify({ base64, includeHistory: includeHistoryOnImport }),
      });
      setImportSummary(res);
      const userNote =
        (res.usersAdded ?? 0) + (res.usersUpdated ?? 0) > 0
          ? `, ${res.usersAdded ?? 0} pengguna baru, ${res.usersUpdated ?? 0} diperbarui`
          : '';
      toast(
        `Impor Excel selesai: ${res.added} baru, ${res.updated} diperbarui${userNote}${
          includeHistoryOnImport ? `, ${res.attendanceAdded} absensi, ${res.leavesAdded} izin` : ''
        }.`,
        'success'
      );
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveConfig = async (clearSecret = false) => {
    if (!isAdmin) return;
    setBusyAction('save');
    try {
      const payload: Record<string, unknown> = {
        appsScriptWebhookUrl: webhookUrl.trim(),
        sheetsSpreadsheetUrl: spreadsheetUrl.trim(),
        sheetsAutoSync: syncMode === 'read_only' ? false : autoSync,
        sheetsSyncMode: syncMode,
        sheetsProtectFormat: protectFormat,
        sheetsLivePullEnabled: livePullEnabled,
        sheetsLivePullIntervalSec: livePullIntervalSec,
        sheetsPullScopes: pullScopes,
      };
      if (clearSecret) {
        payload.clearSheetsSecret = true;
      } else if (newSecret.trim()) {
        payload.newSheetsSecret = newSecret.trim();
      }
      const res = await apiFetch<{ ok: boolean; message?: string; settings: ClientSettings }>('/api/sheets/live-config', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStaffSettingsLocal(res.settings);
      setDirtyConfig(false);
      setNewSecret('');
      setScriptModePreview(syncMode);
      toast(res.message || 'Konfigurasi proteksi & koneksi Live Sync berhasil disimpan.', 'success');
      if (showScript) {
        await fetchScriptTemplate(syncMode, protectFormat);
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLivePullNow = async () => {
    if (!webhookUrl.trim()) {
      setLivePullResult({
        ok: false,
        message: 'URL Web App Google Apps Script belum diisi.',
        hint: 'Tempel URL berakhiran /exec dari Google Apps Script terlebih dahulu.',
      });
      toast('Masukkan URL Web App Apps Script terlebih dahulu.', 'error');
      return;
    }
    setBusyAction('live-pull');
    setLivePullResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        summary?: SheetsLastPullSummary;
        settings?: ClientSettings;
      }>('/api/sheets/live-pull-now', { method: 'POST' });
      setLivePullResult({
        ok: res.ok,
        message: res.message,
        hint: res.hint,
        summary: res.summary,
      });
      if (res.settings) setStaffSettingsLocal(res.settings);
      toast(res.message, res.ok ? 'success' : 'error');
      if (res.ok) await refreshBootstrap();
    } catch (err) {
      const msg = (err as Error).message;
      setLivePullResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestConnection = async () => {
    if (!webhookUrl.trim()) {
      setTestResult({
        ok: false,
        message: 'URL Web App Google Apps Script belum diisi.',
        hint: 'Tempel URL berakhiran /exec dari Google Apps Script → Deploy → Aplikasi web.',
      });
      toast('Masukkan URL Web App Apps Script terlebih dahulu.', 'error');
      return;
    }
    setBusyAction('test');
    setTestResult(null);
    try {
      const res = await apiFetch<TestResult & { settings?: ClientSettings }>('/api/sheets/test', {
        method: 'POST',
        body: JSON.stringify({ url: webhookUrl.trim(), saveUrl: isAdmin }),
      });
      setTestResult(res);
      if (res.settings) {
        setStaffSettingsLocal(res.settings);
        if (res.spreadsheetUrl && !spreadsheetUrl.trim()) {
          setSpreadsheetUrl(res.spreadsheetUrl);
        }
        if (isAdmin && res.ok) setDirtyConfig(false);
      }
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = (err as Error).message;
      setTestResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAll = async () => {
    if (!webhookUrl.trim()) {
      toast('Isi dan uji URL Web App Google Apps Script terlebih dahulu.', 'error');
      return;
    }
    setBusyAction('sync');
    setSyncResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        spreadsheetUrl?: string;
        counts?: SheetSyncCounts;
        totalRows?: number;
        settings?: ClientSettings;
      }>('/api/sheets/sync-all', {
        method: 'POST',
        body: JSON.stringify({ url: webhookUrl.trim(), saveUrl: isAdmin }),
      });
      setSyncResult({
        ok: res.ok,
        message: res.message,
        hint: res.hint,
        counts: res.counts,
        totalRows: res.totalRows,
      });
      if (res.settings) {
        setStaffSettingsLocal(res.settings);
        if (res.spreadsheetUrl) setSpreadsheetUrl(res.spreadsheetUrl);
      }
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = (err as Error).message;
      setSyncResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullMaster = async (
    importToDirectory: boolean,
    opts?: { importUsers?: boolean; importSettings?: boolean; importHistory?: boolean; actionKey?: string }
  ) => {
    if (!webhookUrl.trim()) {
      toast('Isi URL Web App Google Apps Script terlebih dahulu.', 'error');
      return;
    }
    const actionKey = opts?.actionKey ?? (importToDirectory ? 'pull-import' : 'pull-preview');
    setBusyAction(actionKey);
    try {
      const res = await apiFetch<
        PullPreview & { ok: boolean; error?: string; hint?: string; settings?: ClientSettings }
      >('/api/sheets/pull-master', {
        method: 'POST',
        body: JSON.stringify({
          url: webhookUrl.trim(),
          importToDirectory,
          importUsers: Boolean(opts?.importUsers),
          importSettings: Boolean(opts?.importSettings),
          importHistory: Boolean(opts?.importHistory),
        }),
      });
      if (!res.ok) {
        toast(res.error || 'Gagal menarik data dari Google Spreadsheet.', 'error');
        if (res.hint) {
          setTestResult({ ok: false, message: res.error || 'Gagal terhubung.', hint: res.hint });
        }
        return;
      }
      setPullPreview(res);
      if (res.settings) {
        setStaffSettingsLocal(res.settings);
      }
      if (importToDirectory || opts?.importUsers || opts?.importSettings || opts?.importHistory) {
        const parts: string[] = [];
        if (importToDirectory) parts.push(`direktori +${res.added}/${res.updated} ubah`);
        if (opts?.importUsers) parts.push(`pengguna +${res.usersAdded ?? 0}/${res.usersUpdated ?? 0} ubah`);
        if (opts?.importHistory) {
          parts.push(`absensi +${res.attendanceAdded ?? 0}/${res.attendanceUpdated ?? 0} ubah`);
          parts.push(`izin +${res.leavesAdded ?? 0}/${res.leavesUpdated ?? 0} ubah`);
        }
        if (opts?.importSettings) parts.push(`${(res.settingsAppliedKeys ?? []).length} pengaturan dipulihkan`);
        toast(`Sinkron masuk selesai: ${parts.join(', ')}.`, 'success');
        await refreshBootstrap();
      } else {
        toast(
          `Pratinjau dimuat: ${res.siswaCount} siswa, ${res.guruCount} guru, ${res.tendikCount} tendik, ${res.absensiCount ?? 0} absensi, ${res.izinSakitCount ?? 0} izin, ${res.penggunaCount ?? 0} pengguna, ${res.pengaturanCount ?? 0} pengaturan.`,
          'success'
        );
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(scriptCode);
      setCopiedCode(true);
      toast('Kode Google Apps Script disalin ke papan klip.', 'success');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      toast('Gagal menyalin otomatis. Blok kode lalu tekan Ctrl+C.', 'error');
    }
  };

  const handleCopyManifest = async () => {
    try {
      await navigator.clipboard.writeText(manifestJson);
      setCopiedManifest(true);
      toast('Manifest appsscript.json (izin Drive & Sheets) disalin.', 'success');
      window.setTimeout(() => setCopiedManifest(false), 1800);
    } catch {
      toast('Gagal menyalin otomatis. Blok teks JSON lalu tekan Ctrl+C.', 'error');
    }
  };

  const handleSaveDriveConfig = async () => {
    if (!isAdmin) return;
    setBusyAction('drive-save');
    try {
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          sheetsDriveAutoArchive: driveAutoArchive,
          sheetsDriveFolderName: driveFolderName.trim() || 'Arsip AbsensiQR MA BAITULHIKMAH',
        }),
      });
      setStaffSettingsLocal(res.settings);
      setDirtyDrive(false);
      toast('Pengaturan arsip harian Google Drive disimpan.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleArchiveDailyDrive = async () => {
    if (!isAdmin) return;
    if (!webhookUrl.trim()) {
      toast('Isi dan uji URL Web App Google Apps Script terlebih dahulu.', 'error');
      return;
    }
    setBusyAction('drive-archive');
    setDriveResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        folderUrl?: string;
        spreadsheetUrl?: string;
        jsonBackupUrl?: string;
        settings?: ClientSettings;
      }>('/api/sheets/archive-drive', {
        method: 'POST',
        body: JSON.stringify({
          date: archiveDate,
          folderName: driveFolderName.trim() || 'Arsip AbsensiQR MA BAITULHIKMAH',
        }),
      });
      setDriveResult({
        ok: res.ok,
        message: res.message,
        hint: res.hint,
        folderUrl: res.folderUrl,
        spreadsheetUrl: res.spreadsheetUrl,
        jsonBackupUrl: res.jsonBackupUrl,
      });
      if (res.settings) setStaffSettingsLocal(res.settings);
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = (err as Error).message;
      setDriveResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullArchives = async () => {
    if (!isAdmin) return;
    setBusyAction('drive-pull');
    try {
      const res = await apiFetch<{
        ok: boolean;
        message?: string;
        hint?: string;
        archives?: DailyDriveArchiveEntry[];
        settings?: ClientSettings;
      }>('/api/sheets/pull-archives', { method: 'POST' });
      if (!res.ok) {
        toast(res.message || 'Gagal memuat daftar arsip harian.', 'error');
        return;
      }
      if (res.settings) setStaffSettingsLocal(res.settings);
      toast(`Daftar arsip diperbarui (${(res.archives ?? []).length} tanggal tercatat).`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const dailyArchives = staffSettings?.sheetsDailyArchives ?? [];
  const driveFolderUrl = staffSettings?.sheetsDriveFolderUrl ?? '';
  const savedTestOk = staffSettings?.sheetsLastTestOk;
  const savedSyncOk = staffSettings?.sheetsLastSyncOk;
  const savedSyncRows = countTotalSpreadsheetRows(staffSettings?.sheetsLastSyncCounts);
  const savedMode = sanitizeSheetsSyncMode(staffSettings?.sheetsSyncMode);
  const isReadOnlySaved = savedMode === 'read_only';
  const isReadOnlyDraft = syncMode === 'read_only';
  const savedPullOk = staffSettings?.sheetsLastPullOk;
  const savedPullSummary = staffSettings?.sheetsLastPullSummary;
  const savedPullTotal = savedPullSummary
    ? savedPullSummary.siswa +
      savedPullSummary.guru +
      savedPullSummary.tendik +
      savedPullSummary.absensi +
      savedPullSummary.izinSakit
    : 0;
  const effectiveSheetLink = spreadsheetUrl.trim() || staffSettings?.sheetsSpreadsheetUrl || '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Excel (.xlsx) &amp; Read-Only Live Sync Google Sheets
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isReadOnlySaved
              ? 'Mode Read-Only aktif: aplikasi hanya membaca data referensi tanpa pernah menulis, menimpa, atau mengubah format lembar kerja asli.'
              : 'Mode Append-Only aktif: aplikasi membaca data referensi & hanya menambah baris baru tanpa menimpa baris lama maupun format asli.'}
          </p>
        </div>
        {effectiveSheetLink && (
          <a
            href={effectiveSheetLink}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Buka Google Spreadsheet
          </a>
        )}
      </div>

      {/* Live 3-Card Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Mode Proteksi Spreadsheet
            </span>
            {isReadOnlySaved ? (
              <Lock className="h-4 w-4 text-emerald-600" />
            ) : (
              <ShieldCheck className="h-4 w-4 accent-text" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              isReadOnlySaved ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {isReadOnlySaved ? 'Read-Only (Hanya Baca)' : 'Append-Only (Tambah Baru)'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {staffSettings?.sheetsProtectFormat !== false
              ? 'Format & rumus asli dikunci aman'
              : 'Format standar kolom baru aktif'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Tes Koneksi Spreadsheet
            </span>
            {savedTestOk === true ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : savedTestOk === false ? (
              <AlertCircle className="h-4 w-4 text-rose-600" />
            ) : (
              <PlugZap className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              savedTestOk === true
                ? 'text-emerald-700 dark:text-emerald-400'
                : savedTestOk === false
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {savedTestOk === true
              ? 'Terhubung'
              : savedTestOk === false
                ? 'Gagal Terhubung'
                : 'Belum Diuji'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {staffSettings?.sheetsLastTestAt
              ? `${new Date(staffSettings.sheetsLastTestAt).toLocaleString('id-ID')}`
              : 'Klik "Tes Koneksi" sebelum sinkron'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {isReadOnlySaved ? 'Live Sync Real-Time' : 'Sinkron Data Terakhir'}
            </span>
            {isReadOnlySaved ? (
              <Radio
                className={`h-4 w-4 ${
                  staffSettings?.sheetsLivePullEnabled ? 'text-emerald-600 animate-pulse' : 'text-slate-400'
                }`}
              />
            ) : savedSyncOk === true ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : savedSyncOk === false ? (
              <AlertCircle className="h-4 w-4 text-rose-600" />
            ) : (
              <Send className="h-4 w-4 text-slate-400" />
            )}
          </div>
          <p
            className={`text-sm font-bold ${
              isReadOnlySaved
                ? savedPullOk === false
                  ? 'text-rose-700 dark:text-rose-400'
                  : staffSettings?.sheetsLivePullEnabled || savedPullOk === true
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-slate-300'
                : savedSyncOk === true
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : savedSyncOk === false
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {isReadOnlySaved
              ? staffSettings?.sheetsLivePullEnabled
                ? `Aktif · tiap ${sanitizeSheetsLivePullIntervalSec(staffSettings.sheetsLivePullIntervalSec)} dtk`
                : savedPullOk === true
                  ? `Tarik OK (${savedPullTotal} baris)`
                  : savedPullOk === false
                    ? 'Tarik Gagal'
                    : 'Manual (Read-Only)'
              : savedSyncOk === true
                ? `Tersinkron (${savedSyncRows} baris)`
                : savedSyncOk === false
                  ? 'Sinkron Gagal'
                  : 'Belum Pernah Dikirim'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {isReadOnlySaved
              ? staffSettings?.sheetsLastPullAt
                ? `${new Date(staffSettings.sheetsLastPullAt).toLocaleString('id-ID')}`
                : 'Klik "Tarik Live Sekarang" untuk uji baca'
              : staffSettings?.sheetsLastSyncAt
                ? `${new Date(staffSettings.sheetsLastSyncAt).toLocaleString('id-ID')}`
                : staffSettings?.sheetsAutoSync
                  ? 'Sinkron otomatis aktif'
                  : 'Mode manual'}
          </p>
        </div>
      </div>

      {/* Horizontal Sub-Navigation Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full" role="tablist" aria-label="Menu Excel dan Google Sheets">
        {([
          { id: 'sync', label: 'Read-Only Sheet Sync & Excel' },
          { id: 'tabs', label: `Cakupan 11 Tab (${totalLiveRows})` },
          { id: 'pull', label: 'Tarik Data dari Sheets' },
          { id: 'drive', label: `Arsip Drive (${dailyArchives.length})` },
          { id: 'script', label: 'Skrip Apps Script' },
        ] as Array<{ id: 'sync' | 'tabs' | 'pull' | 'drive' | 'script'; label: string }>).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === t.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white font-semibold'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main 2-Column Workspace */}
      {subTab === 'sync' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Local Excel Workbook */}
        <section className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 accent-text shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Buku Kerja Excel Terpusat (.xlsx)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Isi workbook lokal identik dengan Google Spreadsheet (11 sheet lengkap).
                {lastExcelSyncAt ? ` · Diperbarui ${new Date(lastExcelSyncAt).toLocaleString('id-ID')}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleDownloadWorkbook()}
              className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              Unduh absensi_terpusat.xlsx
            </button>
            {canConfigure && (
              <button
                type="button"
                onClick={() => void handleDownloadTemplate()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                Unduh Template (.xlsx)
              </button>
            )}
          </div>

          {/* Monthly Multi-Tab Recap Excel Export */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Ekspor Rekapitulasi Kehadiran Bulanan Lengkap (.xlsx Bertab)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
                Menghasilkan 8 tab rapi: <span className="font-mono">Ringkasan_Bulanan</span>, <span className="font-mono">Rekap_Per_Kelas</span>, <span className="font-mono">Rekap_Siswa</span>, <span className="font-mono">Matriks_Siswa</span>, <span className="font-mono">Rekap_Guru</span>, <span className="font-mono">Matriks_Guru</span>, <span className="font-mono">Rekap_Tendik</span>, dan <span className="font-mono">Hari_Kalender</span>.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="recap-month-input" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Bulan Rekap
                </label>
                <input
                  id="recap-month-input"
                  type="month"
                  value={recapMonth}
                  onChange={(e) => setRecapMonth(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="recap-session-select" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Filter Sesi
                </label>
                <select
                  id="recap-session-select"
                  value={recapSession}
                  onChange={(e) => setRecapSession(e.target.value as typeof recapSession)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all">Semua Sesi</option>
                  <option value="harian">Harian (Gerbang)</option>
                  <option value="jam_1_2">Jam 1–2</option>
                  <option value="jam_3_4">Jam 3–4</option>
                  <option value="jam_5_6">Jam 5–6</option>
                  <option value="jam_7_8">Lembur / Jam 7–8</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDownloadMonthlyRecap()}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-600 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              {busyAction === 'monthly-recap' ? 'Menyusun 8 Tab Excel...' : 'Unduh Rekap Bulanan Bertab (.xlsx)'}
            </button>
          </div>

          {canConfigure && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Impor dari Berkas Excel (.xlsx / .xls) atau CSV (.csv)
              </p>
              <label className="inline-flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer leading-snug">
                <input
                  type="checkbox"
                  checked={includeHistoryOnImport}
                  onChange={(e) => setIncludeHistoryOnImport(e.target.checked)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  Impor juga sheet <strong>Absensi</strong> &amp; <strong>Izin_Sakit</strong> (pemulihan dari cadangan Excel / CSV)
                </span>
              </label>
              <div>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 cursor-pointer hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0">
                  <Upload className="h-4 w-4" />
                  {busyAction === 'import' ? 'Memproses Berkas...' : 'Pilih & Impor File .xlsx / .csv'}
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    disabled={busyAction !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportExcel(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {importSummary && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 space-y-0.5">
                  <p className="font-semibold">Impor Excel Berhasil</p>
                  <p>
                    Sheet dibaca: <span className="font-mono">{importSummary.sheetsRead.join(', ')}</span>
                  </p>
                  <p>
                    Siswa/Guru: +{importSummary.added} baru, {importSummary.updated} diperbarui
                    {(importSummary.usersAdded ?? 0) + (importSummary.usersUpdated ?? 0) > 0
                      ? ` · Pengguna: +${importSummary.usersAdded ?? 0} baru, ${importSummary.usersUpdated ?? 0} diperbarui`
                      : ''}
                    {includeHistoryOnImport
                      ? ` · Absensi: +${importSummary.attendanceAdded} · Izin/Sakit: +${importSummary.leavesAdded}`
                      : ''}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right: Read-Only Protection & Live Sync Configuration Panel */}
        <section className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Proteksi Read-Only &amp; Koneksi Live Sync (Google Sheets)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hubungkan lembar kerja referensi madrasah secara real-time tanpa mengubah, menimpa, atau mereset format aslinya.
              </p>
            </div>
            {isReadOnlyDraft ? (
              <Lock className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : (
              <ShieldCheck className="h-5 w-5 accent-text shrink-0" />
            )}
          </div>

          {/* Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => {
                setSyncMode('read_only');
                setAutoSync(false);
                setDirtyConfig(true);
              }}
              className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-70 ${
                syncMode === 'read_only'
                  ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/40'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <Lock className={`h-3.5 w-3.5 ${syncMode === 'read_only' ? 'text-emerald-600' : 'text-slate-400'}`} />
                Read-Only
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                Hanya membaca referensi. Penulisan &amp; timpa ke Spreadsheet diblokir total.
              </p>
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => {
                setSyncMode('append_only');
                setDirtyConfig(true);
              }}
              className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-70 ${
                syncMode === 'append_only'
                  ? 'border-teal-500 bg-teal-50/70 dark:border-teal-700 dark:bg-teal-950/40'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <ShieldCheck className={`h-3.5 w-3.5 ${syncMode === 'append_only' ? 'text-teal-600' : 'text-slate-400'}`} />
                Append-Only
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                Membaca referensi &amp; menambah baris baru tanpa menimpa baris lama.
              </p>
            </button>
            <button
              type="button"
              disabled={!isAdmin}
              onClick={() => {
                setSyncMode('two_way');
                setDirtyConfig(true);
              }}
              className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-70 ${
                syncMode === 'two_way'
                  ? 'border-sky-500 bg-sky-50/70 dark:border-sky-700 dark:bg-sky-950/40'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <ShieldCheck className={`h-3.5 w-3.5 ${syncMode === 'two_way' ? 'text-sky-600' : 'text-slate-400'}`} />
                Dua Arah (Two-Way)
              </div>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                Tarik terbaru &amp; kirim semua tab data secara otomatis (perlu Code.gs terbaru).
              </p>
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="webhook-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                URL Web App Google Apps Script (berakhiran <span className="font-mono">/exec</span>)
              </label>
              <input
                id="webhook-url"
                type="url"
                value={webhookUrl}
                onChange={(e) => {
                  setWebhookUrl(e.target.value);
                  setDirtyConfig(true);
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="spreadsheet-url"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Tautan Google Spreadsheet (Opsional)
                </label>
                <input
                  id="spreadsheet-url"
                  type="url"
                  value={spreadsheetUrl}
                  onChange={(e) => {
                    setSpreadsheetUrl(e.target.value);
                    setDirtyConfig(true);
                  }}
                  placeholder="Otomatis terisi setelah Tes berhasil"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              {isAdmin && (
                <div>
                  <label
                    htmlFor="sheets-secret-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Token Rahasia Apps Script (Opsional, di server)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="sheets-secret-input"
                      type="password"
                      value={newSecret}
                      onChange={(e) => setNewSecret(e.target.value)}
                      placeholder={
                        staffSettings?.sheetsSecretConfigured
                          ? 'Sudah tersimpan (isi untuk ganti)'
                          : 'Kosongkan bila tanpa token'
                      }
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    {staffSettings?.sheetsSecretConfigured && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void handleSaveConfig(true)}
                        className="rounded-lg border border-rose-200 px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40 shrink-0"
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Live Sync Real-Time & Scope Controls */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={livePullEnabled}
                    onChange={(e) => {
                      setLivePullEnabled(e.target.checked);
                      setDirtyConfig(true);
                    }}
                  />
                  <Radio className={`h-3.5 w-3.5 ${livePullEnabled ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <span>Aktifkan Live Sync Otomatis Real-Time (Hanya Baca)</span>
                </label>

                <div className="flex items-center gap-2">
                  <label htmlFor="live-pull-interval" className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Interval:
                  </label>
                  <select
                    id="live-pull-interval"
                    disabled={!isAdmin}
                    value={livePullIntervalSec}
                    onChange={(e) => {
                      setLivePullIntervalSec(sanitizeSheetsLivePullIntervalSec(Number(e.target.value)));
                      setDirtyConfig(true);
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value={30}>30 detik</option>
                    <option value={60}>60 detik</option>
                    <option value={120}>2 menit</option>
                    <option value={300}>5 menit</option>
                    <option value={900}>15 menit</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Cakupan Data Referensi yang Diambil:
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setPullScopes({
                          siswa: true,
                          guru: true,
                          tendik: true,
                          absensi: false,
                          izinSakit: false,
                          pengguna: false,
                          pengaturan: false,
                        });
                        setDirtyConfig(true);
                      }}
                      className="text-[11px] font-semibold accent-text hover:underline"
                    >
                      Hanya Referensi Siswa / Guru / Tendik
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {(
                    [
                      { key: 'siswa', label: 'Siswa' },
                      { key: 'guru', label: 'Guru' },
                      { key: 'tendik', label: 'Tendik' },
                      { key: 'absensi', label: 'Absensi' },
                      { key: 'izinSakit', label: 'Izin/Sakit' },
                      { key: 'pengguna', label: 'Pengguna' },
                      { key: 'pengaturan', label: 'Pengaturan' },
                    ] as Array<{ key: keyof SheetsPullScopes; label: string }>
                  ).map((item) => (
                    <label key={item.key} className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={pullScopes[item.key]}
                        onChange={(e) => {
                          setPullScopes((prev) => ({ ...prev, [item.key]: e.target.checked }));
                          setDirtyConfig(true);
                        }}
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="inline-flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer pt-1 border-t border-slate-200 dark:border-slate-800 w-full">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={protectFormat}
                  onChange={(e) => {
                    setProtectFormat(e.target.checked);
                    setDirtyConfig(true);
                  }}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  <strong>Proteksi Format &amp; Rumus Lembar Kerja Asli</strong> — jangan ubah warna header, lebar kolom, format angka, atau rumus di file eksternal.
                </span>
              </label>

              {isAdmin && !isReadOnlyDraft && (
                <label className="inline-flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => {
                      setAutoSync(e.target.checked);
                      setDirtyConfig(true);
                    }}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    <strong>Tambah baris baru otomatis (Append-Only)</strong> saat ada scan QR atau izin baru.
                  </span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              {isAdmin && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveConfig(false)}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Save className="h-3.5 w-3.5" />
                  {busyAction === 'save' ? 'Menyimpan...' : 'Simpan Konfigurasi'}
                </button>
              )}

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <PlugZap className={`h-3.5 w-3.5 ${busyAction === 'test' ? 'animate-pulse' : ''}`} />
                {busyAction === 'test' ? 'Menguji Koneksi...' : 'Tes Koneksi'}
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleLivePullNow()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'live-pull' ? 'animate-spin' : ''}`} />
                {busyAction === 'live-pull' ? 'Menarik Data...' : 'Tarik Live Sekarang'}
              </button>

              <button
                type="button"
                disabled={busyAction !== null || isReadOnlySaved}
                onClick={() => void handleSyncAll()}
                title={isReadOnlySaved ? 'Nonaktifkan Mode Read-Only & simpan konfigurasi untuk menambah baris baru.' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  isReadOnlySaved
                    ? 'border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500 cursor-not-allowed'
                    : 'border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-300 disabled:opacity-50'
                }`}
              >
                {isReadOnlySaved ? <Lock className="h-3.5 w-3.5" /> : <Send className={`h-3.5 w-3.5 ${busyAction === 'sync' ? 'animate-pulse' : ''}`} />}
                {isReadOnlySaved
                  ? 'Terkunci (Mode Read-Only)'
                  : busyAction === 'sync'
                    ? 'Mengirim Baris Baru...'
                    : `Kirim Baris Baru (${totalLiveRows})`}
              </button>
            </div>
          </div>

          {/* Live Read-Only Pull Feedback */}
          {livePullResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                livePullResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {livePullResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{livePullResult.ok ? 'Tarik Data Read-Only Berhasil' : 'Tarik Data Gagal'}</span>
              </div>
              <p>{livePullResult.message}</p>
              {livePullResult.hint && (
                <p className="text-[11px] pt-1 border-t border-current/15">
                  <strong>Saran perbaikan:</strong> {livePullResult.hint}
                </p>
              )}
            </div>
          )}

          {/* Live Test Diagnostic Box */}
          {testResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {testResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{testResult.ok ? 'Tes Koneksi Berhasil — Siap Sinkron!' : 'Tes Koneksi Gagal'}</span>
              </div>
              <p>{testResult.message}</p>
              {testResult.sheetNames && testResult.sheetNames.length > 0 && (
                <p className="text-[11px] opacity-90">
                  Tab terdeteksi: <span className="font-mono">{testResult.sheetNames.join(', ')}</span>
                </p>
              )}
              {testResult.ok && (
                <p className="text-[11px] opacity-90">
                  Status tabel <span className="font-mono font-semibold">Jadwal_Guru</span>:{' '}
                  <strong>
                    {testResult.scheduleTabPresent
                      ? 'Sudah tersedia di Google Spreadsheet'
                      : 'Belum dibuat (ubah ke mode Append-Only lalu klik "Kirim Tabel Jadwal ke Spreadsheet" di menu Jadwal Guru)'}
                  </strong>
                </p>
              )}
              {testResult.hint && (
                <div className="text-[11px] pt-1.5 border-t border-current/15 space-y-1.5">
                  <p>
                    <strong>Saran perbaikan:</strong> {testResult.hint}
                  </p>
                  {testResult.isLegacyScript && (
                    <button
                      type="button"
                      onClick={() => setSubTab('script')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-200 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      Buka Panduan Izin Drive &amp; Code.gs Terbaru
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Full Sync Result Box */}
          {syncResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                syncResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {syncResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{syncResult.ok ? 'Baris Baru Tersinkron' : 'Pengiriman Diblokir / Gagal'}</span>
              </div>
              <p>{syncResult.message}</p>
              {syncResult.hint && (
                <p className="text-[11px] pt-1 border-t border-current/15">
                  <strong>Saran perbaikan:</strong> {syncResult.hint}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
      )}

      {/* Data Coverage Breakdown (11 Identical Tabs) */}
      {subTab === 'tabs' && (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Cakupan Semua Data (11 Tab Identik di Excel &amp; Google Spreadsheet)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Token WhatsApp, Token Rahasia Apps Script, dan hash kata sandi tidak pernah disertakan.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
            Total {totalLiveRows} baris
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {liveCounts.map((item) => (
            <div
              key={item.tab}
              className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-mono text-xs font-bold text-slate-900 dark:text-white truncate">
                  {item.tab}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{item.desc}</p>
              </div>
              <span className="font-mono text-sm font-bold accent-text tabular-nums shrink-0">
                {item.count}
              </span>
            </div>
          ))}
        </div>
      </section>
      )}

      {/* Pull Master Data FROM Google Spreadsheet via Apps Script (NO CSV) */}
      {subTab === 'pull' && (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Tarik Data, Riwayat Absensi, Pengguna &amp; Pengaturan dari Google Spreadsheet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mengambil tab <span className="font-mono">Siswa</span>, <span className="font-mono">Guru</span>, <span className="font-mono">Tendik</span>, <span className="font-mono">Absensi</span>, <span className="font-mono">Izin_Sakit</span>, <span className="font-mono">Pengguna</span>, dan <span className="font-mono">Pengaturan</span> tanpa menghapus data lama.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePullMaster(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'pull-preview' ? 'animate-spin' : ''}`} />
              Pratinjau dari Sheets
            </button>
            {canConfigure && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handlePullMaster(true)}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {busyAction === 'pull-import' ? 'Mengimpor...' : 'Tarik Direktori'}
              </button>
            )}
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePullMaster(false, { importHistory: true, actionKey: 'pull-history' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busyAction === 'pull-history' ? 'Memulihkan...' : 'Tarik Riwayat Absensi'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePullMaster(false, { importUsers: true, actionKey: 'pull-users' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busyAction === 'pull-users' ? 'Menarik...' : 'Tarik Pengguna'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePullMaster(false, { importSettings: true, actionKey: 'pull-settings' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  {busyAction === 'pull-settings' ? 'Memulihkan...' : 'Pulihkan Pengaturan'}
                </button>
              </>
            )}
          </div>
        </div>

        {pullPreview && (
          <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-3">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Sumber: <strong>{pullPreview.spreadsheetName}</strong> · Terbaca{' '}
              <strong>{pullPreview.siswaCount}</strong> siswa, <strong>{pullPreview.guruCount}</strong> guru,{' '}
              <strong>{pullPreview.tendikCount}</strong> tendik, <strong>{pullPreview.absensiCount ?? 0}</strong> absensi,{' '}
              <strong>{pullPreview.izinSakitCount ?? 0}</strong> izin/sakit, <strong>{pullPreview.penggunaCount ?? 0}</strong> pengguna &amp;{' '}
              <strong>{pullPreview.pengaturanCount ?? 0}</strong> pengaturan
              {pullPreview.added > 0 || pullPreview.updated > 0
                ? ` · (Direktori +${pullPreview.added}/${pullPreview.updated})`
                : ''}
              {(pullPreview.attendanceAdded ?? 0) > 0 || (pullPreview.attendanceUpdated ?? 0) > 0
                ? ` · (Absensi +${pullPreview.attendanceAdded ?? 0}/${pullPreview.attendanceUpdated ?? 0})`
                : ''}
              {(pullPreview.usersAdded ?? 0) > 0 || (pullPreview.usersUpdated ?? 0) > 0
                ? ` · (Pengguna +${pullPreview.usersAdded ?? 0}/${pullPreview.usersUpdated ?? 0})`
                : ''}
            </p>
            {pullPreview.previewSiswa.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-3 py-2 font-semibold">NISN</th>
                      <th className="px-3 py-2 font-semibold">Nama</th>
                      <th className="px-3 py-2 font-semibold">JK</th>
                      <th className="px-3 py-2 font-semibold">Kelas</th>
                      <th className="px-3 py-2 font-semibold">No. WA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pullPreview.previewSiswa.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-mono">{String(row.NISN ?? '')}</td>
                        <td className="px-3 py-1.5">{String(row.Nama ?? '')}</td>
                        <td className="px-3 py-1.5">{String(row.JK ?? '')}</td>
                        <td className="px-3 py-1.5">{String(row.Kelas ?? '')}</td>
                        <td className="px-3 py-1.5 font-mono">{String(row.No_WA ?? '')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pullPreview.previewPengguna && pullPreview.previewPengguna.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Pratinjau Tab Pengguna
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Username</th>
                        <th className="px-3 py-2 font-semibold">Nama</th>
                        <th className="px-3 py-2 font-semibold">Peran</th>
                        <th className="px-3 py-2 font-semibold">Kelas Binaan</th>
                        <th className="px-3 py-2 font-semibold">Aktif</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {pullPreview.previewPengguna.map((row, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-1.5 font-mono">{String(row.Username ?? '')}</td>
                          <td className="px-3 py-1.5">{String(row.Nama ?? '')}</td>
                          <td className="px-3 py-1.5">{String(row.Peran ?? '')}</td>
                          <td className="px-3 py-1.5">{String(row.Kelas_Binaan ?? '—')}</td>
                          <td className="px-3 py-1.5">{String(row.Aktif ?? 'Ya')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      )}

      {/* Google Drive Daily Archive Sub-Tab */}
      {subTab === 'drive' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderOpen className="h-5 w-5 accent-text shrink-0" />
                Arsip Rekap Harian Google Drive &amp; Tautan Otomatis
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-2xl">
                Membuat 1 file Google Spreadsheet rekap lengkap per tanggal (11 tab termasuk <strong>Pengaturan</strong> &amp; data master) ditambah cadangan <span className="font-mono">.json</span> di folder Google Drive Anda. Tautan file otomatis tercatat di tab <span className="font-mono">Arsip_Harian</span> pada Spreadsheet utama.
              </p>
            </div>
            {driveFolderUrl && (
              <a
                href={driveFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Buka Folder Google Drive
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="md:col-span-5">
              <label htmlFor="drive-folder-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nama Folder Arsip di Google Drive
              </label>
              <input
                id="drive-folder-name"
                type="text"
                value={driveFolderName}
                onChange={(e) => {
                  setDriveFolderName(e.target.value);
                  setDirtyDrive(true);
                }}
                placeholder="Arsip AbsensiQR MA BAITULHIKMAH"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="drive-archive-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Rekap
              </label>
              <input
                id="drive-archive-date"
                type="date"
                value={archiveDate}
                onChange={(e) => setArchiveDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div className="md:col-span-4 flex flex-wrap gap-2">
              {isAdmin && (
                <>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSaveDriveConfig()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {busyAction === 'drive-save' ? 'Menyimpan...' : 'Simpan Folder'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || isReadOnlySaved}
                    onClick={() => void handleArchiveDailyDrive()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
                      isReadOnlySaved
                        ? 'border border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 cursor-not-allowed'
                        : 'accent-bg disabled:opacity-50'
                    }`}
                  >
                    {isReadOnlySaved ? <Lock className="h-3.5 w-3.5" /> : <Send className={`h-3.5 w-3.5 ${busyAction === 'drive-archive' ? 'animate-pulse' : ''}`} />}
                    {isReadOnlySaved
                      ? 'Terkunci (Read-Only)'
                      : busyAction === 'drive-archive'
                        ? 'Mengarsipkan...'
                        : 'Buat / Perbarui Rekap Drive'}
                  </button>
                </>
              )}
            </div>
            {isReadOnlySaved && (
              <div className="md:col-span-12 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                <strong>Proteksi Read-Only aktif:</strong> penulisan tab <span className="font-mono">Arsip_Harian</span> dan pembuatan file Drive otomatis dikunci agar spreadsheet eksternal Anda tidak berubah.
              </div>
            )}
            {isAdmin && (
              <div className="md:col-span-12 pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={driveAutoArchive}
                    onChange={(e) => {
                      setDriveAutoArchive(e.target.checked);
                      setDirtyDrive(true);
                    }}
                  />
                  <span>
                    <strong>Arsip otomatis setiap pergantian hari (tengah malam WIB)</strong> — menyimpan rekap hari sebelumnya ke Google Drive &amp; menambahkan tautannya ke tab <span className="font-mono">Arsip_Harian</span>.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePullArchives()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap self-start sm:self-auto"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'drive-pull' ? 'animate-spin' : ''}`} />
                  Muat Daftar Arsip
                </button>
              </div>
            )}
          </div>

          {driveResult && (
            <div
              className={`rounded-lg border p-3.5 text-xs space-y-1.5 ${
                driveResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              <p className="font-semibold">{driveResult.message}</p>
              {driveResult.hint && (
                <div className="space-y-1.5">
                  <p className="text-[11px] opacity-90">{driveResult.hint}</p>
                  {!driveResult.ok && (
                    <button
                      type="button"
                      onClick={() => setSubTab('script')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      Salin Code.gs &amp; appsscript.json (Izin Drive)
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-3 pt-1">
                {driveResult.spreadsheetUrl && (
                  <a href={driveResult.spreadsheetUrl} target="_blank" rel="noopener noreferrer" className="underline font-semibold inline-flex items-center gap-1">
                    <ExternalLink className="h-3 w-3" /> Buka Spreadsheet Rekap
                  </a>
                )}
                {driveResult.jsonBackupUrl && (
                  <a href={driveResult.jsonBackupUrl} target="_blank" rel="noopener noreferrer" className="underline font-semibold inline-flex items-center gap-1">
                    <ExternalLink className="h-3 w-3" /> Buka Cadangan JSON
                  </a>
                )}
              </div>
            </div>
          )}

          {dailyArchives.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada arsip harian Google Drive yang tercatat. Pastikan <strong>Code.gs</strong> terbaru sudah di-deploy (dan izin Google Drive disetujui sekali), lalu klik <strong>Buat / Perbarui Rekap Drive</strong>.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70">
                  <tr>
                    <th className="px-3 py-2 font-semibold whitespace-nowrap">Tanggal</th>
                    <th className="px-3 py-2 font-semibold">Nama File Rekap</th>
                    <th className="px-3 py-2 font-semibold whitespace-nowrap">Status Hari</th>
                    <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">Hadir Efektif</th>
                    <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">I/S Penuh</th>
                    <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">I/S Sesi</th>
                    <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">%</th>
                    <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">Tautan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dailyArchives.map((item) => (
                    <tr key={item.date} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">{item.date}</td>
                      <td className="px-3 py-2 truncate max-w-[240px]" title={item.fileName}>{item.fileName}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{item.statusLabel || 'Hari Efektif'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{item.effectivePresent}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{item.izin}/{item.sakit}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{item.izinSesi}/{item.sakitSesi}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{item.rate}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {item.spreadsheetUrl ? (
                          <a
                            href={item.spreadsheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold accent-text hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Buka
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Ready-to-copy Google Apps Script Guide */}
      {subTab === 'script' && (
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowScript((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <Code2 className="h-5 w-5 accent-text shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Kode Google Apps Script (Code.gs) &amp; Panduan Pemasangan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Salin sekali ke Google Spreadsheet Anda agar Tes Koneksi, Kirim 11 Tab, Tarik Data, dan Arsip Drive Harian berjalan mulus.
              </p>
            </div>
          </div>
          {showScript ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
        </button>

        {showScript && (
          <div className="border-t border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200 space-y-1.5">
              <p className="font-bold">
                Perbaikan Error Izin <span className="font-mono">DriveApp.createFolder</span> (Scope Google Drive)
              </p>
              <p>
                Jika muncul pesan error <em>"tidak punya izin memanggil DriveApp.createFolder"</em> (atau pesan izin serupa dalam bahasa Inggris/Mandarin), deployment Anda <strong>aktif</strong> tetapi Google belum memberi izin <strong>Google Drive</strong> pada skrip tersebut:
              </p>
              <ol className="list-decimal list-inside space-y-1 pt-0.5 leading-relaxed">
                <li>Buka Google Spreadsheet → <strong>Ekstensi → Apps Script</strong>.</li>
                <li>Ganti seluruh isi <strong>Code.gs</strong> dengan kode terbaru di bawah ({scriptVersion ? `versi ${scriptVersion}` : 'versi terbaru'}), lalu tekan <strong>Simpan</strong>.</li>
                <li>Buka <strong>Setelan Proyek (ikon roda gigi)</strong> → centang <strong>Tampilkan file manifes "appsscript.json" di editor</strong> → buka <strong>appsscript.json</strong> dan pastikan berisi <span className="font-mono">oauthScopes</span> di bawah (termasuk <span className="font-mono">https://www.googleapis.com/auth/drive</span>).</li>
                <li>Kembali ke <strong>Code.gs</strong>, pilih fungsi <strong>otorisasiIzinDriveDanSheets</strong> pada dropdown di bilah atas editor, klik <strong>Jalankan (Run)</strong> → <strong>Tinjau Izin</strong> → pilih akun Google → <strong>Lanjutan → Buka → Izinkan</strong>.</li>
                <li>Klik <strong>Deploy → Kelola deployment → Edit (ikon pensil) → Versi: Versi baru → Deploy</strong>. Pastikan <strong>Jalankan sebagai: Saya</strong> dan <strong>Akses: Siapa saja</strong>.</li>
              </ol>
            </div>

            {manifestJson && (
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-100">
                      appsscript.json (Manifest Izin Google Drive &amp; Sheets)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Menjamin Google Apps Script selalu meminta scope <span className="font-mono">spreadsheets</span> &amp; <span className="font-mono">drive</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyManifest()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    {copiedManifest ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedManifest ? 'Manifest Tersalin' : 'Salin appsscript.json'}
                  </button>
                </div>
                <pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 text-emerald-200 p-3 text-[11px] leading-relaxed font-mono">
                  {manifestJson}
                </pre>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300">
                    Code.gs
                  </span>
                  <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setScriptModePreview('read_only')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                        scriptModePreview === 'read_only'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Mode Read-Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setScriptModePreview('append_only')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                        scriptModePreview === 'append_only'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Mode Append-Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setScriptModePreview('two_way')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded transition-colors ${
                        scriptModePreview === 'two_way'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Mode Two-Way
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCode ? 'Kode Tersalin' : 'Salin Kode'}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto rounded-lg bg-slate-950 text-slate-100 p-4 text-[11px] leading-relaxed font-mono">
                {scriptCode || '// Memuat kode Google Apps Script...'}
              </pre>
            </div>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
