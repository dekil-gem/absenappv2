import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Palette,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiDownloadFile, apiFetch, readFileAsDataUrl } from '../lib/api';
import { getVoiceStatusInfo, listAvailableVoices, triggerQrFeedback } from '../lib/qrSound';
import {
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_EFFECTIVE_DAYS,
  formatEffectiveDaysSummary,
  sanitizeEffectiveDays,
} from '../shared/calendar';
import {
  DEFAULT_CARD_BG_URL,
  DEFAULT_COUNSELOR_CONTACTS,
  DEFAULT_DASHBOARD_BG_URL,
  DEFAULT_HEADER_BG_URL,
  DEFAULT_HOME_HERO_URL,
  DEFAULT_LESSON_SESSIONS,
  DEFAULT_LOGO_URL,
  DEFAULT_QR_VOICE_TEMPLATES,
  DEFAULT_SIGNATURE_URL,
  DEFAULT_TREASURER_CONTACTS,
  formatClockTime,
  getTimeZoneShortLabel,
  sanitizeLessonSessions,
  sanitizeUiScale,
  UI_SCALE_OPTIONS,
} from '../shared/rules';
import {
  ACCENT_PRESETS,
  UI_STYLE_PRESETS,
  type AccentColor,
  type AlphaMode,
  type ClientSettings,
  type DayOfWeek,
  type LessonSessionSchedule,
  type QrVoiceGender,
  type QrVoiceLanguage,
  type TableDensity,
  type ThemeMode,
  type ThemeScheduleMode,
  type UiStyle,
  type WaProvider,
} from '../shared/types';
import { CardDesignStudio } from './CardDesignStudio';
import { CloudSyncCard } from './CloudSyncCard';
import { ScheduledBackupPanel } from './ScheduledBackupPanel';
import { StorageHealthPanel } from './StorageHealthPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';

type SettingsTabId = 'appearance' | 'identity' | 'assets' | 'schedule' | 'sound' | 'integration';

const SETTINGS_TABS: Array<{
  id: SettingsTabId;
  label: string;
  icon: typeof Palette;
}> = [
  { id: 'appearance', label: 'Tampilan', icon: Palette },
  { id: 'identity', label: 'Identitas', icon: Building2 },
  { id: 'assets', label: 'Aset & Kartu', icon: ImageIcon },
  { id: 'schedule', label: 'Jadwal', icon: CalendarClock },
  { id: 'sound', label: 'Suara QR', icon: Volume2 },
  { id: 'integration', label: 'Integrasi', icon: PlugZap },
];

const VALID_TABS: SettingsTabId[] = [
  'appearance',
  'identity',
  'assets',
  'schedule',
  'sound',
  'integration',
];

const CARD_SURFACE =
  'rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 sm:p-6 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92';

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

export function SettingsView({ initialSubTab }: { initialSubTab?: string }) {
  const {
    staffSettings,
    setStaffSettingsLocal,
    uiScale,
    setUiScale,
    toast,
    refreshBootstrap,
    manualSync,
    syncing,
  } = usePortal();

  const [activeSubTab, setActiveSubTab] = useState<SettingsTabId>(
    initialSubTab && VALID_TABS.includes(initialSubTab as SettingsTabId)
      ? (initialSubTab as SettingsTabId)
      : 'appearance'
  );

  useEffect(() => {
    if (initialSubTab && VALID_TABS.includes(initialSubTab as SettingsTabId)) {
      setActiveSubTab(initialSubTab as SettingsTabId);
    }
  }, [initialSubTab]);

  const [form, setForm] = useState<ClientSettings | null>(staffSettings);
  const [isDirty, setIsDirty] = useState(false);
  const [serverHasNewer, setServerHasNewer] = useState(false);
  const [newWaToken, setNewWaToken] = useState('');
  const [newSheetsSecret, setNewSheetsSecret] = useState('');
  const [testingSheets, setTestingSheets] = useState(false);
  const [pullingSettings, setPullingSettings] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedText, setLastSavedText] = useState('');
  const [liveClock, setLiveClock] = useState(() => formatClockTime(new Date(), staffSettings?.timeZone));
  const [confirmAction, setConfirmAction] = useState<'clear_token' | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearPhrase, setClearPhrase] = useState('');

  useEffect(() => {
    const tz = form?.timeZone ?? staffSettings?.timeZone;
    setLiveClock(formatClockTime(new Date(), tz));
    const timer = window.setInterval(() => {
      setLiveClock(formatClockTime(new Date(), tz));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [form?.timeZone, staffSettings?.timeZone]);

  useEffect(() => {
    if (!staffSettings) return;
    if (!form) {
      setForm(staffSettings);
      return;
    }
    if (!isDirty) {
      setForm(staffSettings);
      setServerHasNewer(false);
    } else if (staffSettings.version > form.version) {
      setServerHasNewer(true);
    }
  }, [staffSettings, isDirty, form]);

  if (!form) {
    return (
      <div className={CARD_SURFACE}>
        <p className="text-sm text-slate-500">Memuat pengaturan...</p>
      </div>
    );
  }

  const updateField = <K extends keyof ClientSettings>(key: K, value: ClientSettings[K]) => {
    setIsDirty(true);
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const instantSave = async (patch: Record<string, unknown>, label: string) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setStaffSettingsLocal(res.settings);
      setForm((prev) => {
        if (!prev || !isDirty) return res.settings;
        return {
          ...prev,
          themeMode: res.settings.themeMode,
          themeScheduleMode: res.settings.themeScheduleMode,
          themeDayStart: res.settings.themeDayStart,
          themeNightStart: res.settings.themeNightStart,
          uiStyle: res.settings.uiStyle,
          uiScale: res.settings.uiScale,
          accentColor: res.settings.accentColor,
          tableDensity: res.settings.tableDensity,
          headerUseFullImage: res.settings.headerUseFullImage,
          dashboardBgOpacity: res.settings.dashboardBgOpacity,
          cardTheme: res.settings.cardTheme,
          cardBgOpacity: res.settings.cardBgOpacity,
          cardDesigns: res.settings.cardDesigns,
          effectiveDays: res.settings.effectiveDays,
          timeZone: res.settings.timeZone,
          lessonSessions: res.settings.lessonSessions,
          qrSoundEnabled: res.settings.qrSoundEnabled,
          qrVoiceEnabled: res.settings.qrVoiceEnabled,
          qrVoiceGender: res.settings.qrVoiceGender,
          qrVoiceLanguage: res.settings.qrVoiceLanguage,
          qrVoiceName: res.settings.qrVoiceName,
          qrVoicePitch: res.settings.qrVoicePitch,
          assets: res.settings.assets,
          waTokenConfigured: res.settings.waTokenConfigured,
          waTokenMask: res.settings.waTokenMask,
          waAutoSendAlpha: res.settings.waAutoSendAlpha,
          alphaMode: res.settings.alphaMode,
          watchlistAlphaThreshold: res.settings.watchlistAlphaThreshold,
          watchlistLateThreshold: res.settings.watchlistLateThreshold,
          watchlistWindowDays: res.settings.watchlistWindowDays,
          version: res.settings.version,
          updatedAt: res.settings.updatedAt,
        };
      });
      const t = formatClockTime(new Date(), res.settings.timeZone);
      setLastSavedText(`Tersimpan ${t}`);
      toast(`${label} langsung tersimpan dan disinkronkan.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const persistFullForm = async () => {
    const {
      assets: _assetsIgnored,
      waTokenConfigured: _cfg,
      waTokenMask: _mask,
      sheetsSecretConfigured: _sCfg,
      sheetsLastTestAt: _tAt,
      sheetsLastTestOk: _tOk,
      sheetsLastTestMessage: _tMsg,
      sheetsLastSyncAt: _syAt,
      sheetsLastSyncOk: _syOk,
      sheetsLastSyncMessage: _syMsg,
      sheetsLastSyncCounts: _syCnt,
      ...textFields
    } = form;
    const payload: Record<string, unknown> = { ...textFields };
    if (newWaToken.trim()) payload.newWaToken = newWaToken.trim();
    if (newSheetsSecret.trim()) payload.newSheetsSecret = newSheetsSecret.trim();

    setSaving(true);
    try {
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setStaffSettingsLocal(res.settings);
      setForm(res.settings);
      setIsDirty(false);
      setServerHasNewer(false);
      setNewWaToken('');
      setNewSheetsSecret('');
      const t = formatClockTime(new Date(), res.settings.timeZone);
      setLastSavedText(`Tersimpan ${t}`);
      toast('Perubahan pengaturan berhasil disimpan & disinkronkan.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleFullSave = async (e: FormEvent) => {
    e.preventDefault();
    await persistFullForm();
  };

  const handleDiscardChanges = () => {
    if (!staffSettings) return;
    setForm(staffSettings);
    setNewWaToken('');
    setNewSheetsSecret('');
    setIsDirty(false);
    setServerHasNewer(false);
    toast('Perubahan yang belum disimpan dibatalkan.', 'info');
  };

  const handleQuickTestSheets = async () => {
    const url = form.appsScriptWebhookUrl.trim();
    if (!url) {
      toast('Isi URL Web App Google Apps Script terlebih dahulu.', 'error');
      return;
    }
    setTestingSheets(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; hint?: string; settings?: ClientSettings }>(
        '/api/sheets/test',
        {
          method: 'POST',
          body: JSON.stringify({ url, saveUrl: true }),
        }
      );
      if (res.settings) {
        setStaffSettingsLocal(res.settings);
        setForm((prev) => (prev ? { ...prev, ...res.settings! } : res.settings!));
      }
      toast(res.hint && !res.ok ? `${res.message} — ${res.hint}` : res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setTestingSheets(false);
    }
  };

  const handleAssetUpload = async (key: keyof ClientSettings['assets'], label: string, file: File) => {
    try {
      const dataUrl = await readFileAsDataUrl(file, 3 * 1024 * 1024);
      await instantSave({ assets: { ...form.assets, [key]: dataUrl } }, label);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleAssetPreset = async (key: keyof ClientSettings['assets'], label: string, presetUrl: string) => {
    await instantSave({ assets: { ...form.assets, [key]: presetUrl } }, `${label} diterapkan`);
  };

  const handleAssetRemove = async (key: keyof ClientSettings['assets'], label: string) => {
    await instantSave({ assets: { ...form.assets, [key]: '' } }, `${label} dihapus`);
  };

  const handleBackupJson = async () => {
    try {
      await apiDownloadFile('/api/settings/backup', 'cadangan_pengaturan_absensiqr.json');
      toast('Cadangan JSON diunduh (tanpa token WA demi keamanan).', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleRestoreJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      setStaffSettingsLocal(res.settings);
      setForm(res.settings);
      setIsDirty(false);
      setServerHasNewer(false);
      toast('Pengaturan dipulihkan dari JSON. Token WA server tetap aman.', 'success');
    } catch (err) {
      toast((err as Error).message || 'Berkas JSON tidak valid.', 'error');
    }
  };

  const handlePullSettingsFromSheets = async () => {
    setPullingSettings(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message?: string;
        error?: string;
        settings?: ClientSettings;
      }>('/api/sheets/pull-settings', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        toast(res.error || 'Gagal memulihkan pengaturan dari Spreadsheet.', 'error');
        return;
      }
      if (res.settings) {
        setStaffSettingsLocal(res.settings);
        setForm(res.settings);
        setIsDirty(false);
        setServerHasNewer(false);
      }
      toast(res.message || 'Pengaturan dipulihkan dari Google Spreadsheet.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPullingSettings(false);
    }
  };

  const handleConfirmedAction = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!action) return;
    try {
      if (action === 'clear_token') {
        await instantSave({ clearWaToken: true }, 'Token WhatsApp server dihapus');
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleClearAttendance = async () => {
    if (clearPhrase.trim().toUpperCase() !== 'KOSONGKAN') return;
    setClearModalOpen(false);
    setClearPhrase('');
    try {
      const res = await apiFetch<{ message: string }>('/api/reset/clear-attendance', { method: 'POST' });
      toast(res.message, 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const effectiveDays = sanitizeEffectiveDays(form.effectiveDays);

  const toggleEffectiveDay = async (day: DayOfWeek) => {
    const set = new Set(effectiveDays);
    if (set.has(day)) {
      if (set.size <= 1) {
        toast('Minimal harus ada 1 hari masuk efektif dalam seminggu.', 'error');
        return;
      }
      set.delete(day);
    } else {
      set.add(day);
    }
    const nextDays = sanitizeEffectiveDays(Array.from(set));
    await instantSave({ effectiveDays: nextDays }, `Hari efektif: ${formatEffectiveDaysSummary(nextDays)}`);
  };

  const testSound = (kind: 'success' | 'checkout' | 'info' | 'error') => {
    triggerQrFeedback(
      kind,
      {
        soundEnabled: true,
        voiceEnabled: form.qrVoiceEnabled,
        voiceGender: form.qrVoiceGender,
        voiceLanguage: form.qrVoiceLanguage,
        voiceName: form.qrVoiceName,
        voicePitch: form.qrVoicePitch,
        successTemplate: form.qrSuccessTemplate,
        checkOutTemplate: form.qrCheckOutTemplate,
        duplicateTemplate: form.qrDuplicateTemplate,
        errorTemplate: form.qrErrorTemplate,
      },
      {
        nama: 'Ahmad Fauzan',
        kelas: 'X IPA 1',
        status: kind === 'checkout' ? 'Pulang' : 'Hadir',
        sesi: 'Jam 1–2',
        jam: '07:05',
        pesan: 'Kartu QR tidak dikenali',
      },
      true
    );
  };

  const assetSlots: Array<{
    key: keyof ClientSettings['assets'];
    label: string;
    desc: string;
    presetLabel?: string;
    presetUrl?: string;
    objectFit?: 'contain' | 'cover';
  }> = [
    {
      key: 'logoUrl',
      label: 'Logo Madrasah',
      desc: 'Header, kartu QR & kop.',
      presetLabel: 'Logo Resmi',
      presetUrl: DEFAULT_LOGO_URL,
      objectFit: 'contain',
    },
    {
      key: 'headerBgUrl',
      label: 'Kop Surat A4',
      desc: 'Gambar kop laporan resmi.',
      presetLabel: 'Kop Resmi',
      presetUrl: DEFAULT_HEADER_BG_URL,
      objectFit: 'contain',
    },
    {
      key: 'homeHeroUrl',
      label: 'Foto Beranda',
      desc: 'Gambar utama halaman awal.',
      presetLabel: 'Foto Resmi',
      presetUrl: DEFAULT_HOME_HERO_URL,
      objectFit: 'contain',
    },
    {
      key: 'dashboardBgUrl',
      label: 'Latar Layar Penuh',
      desc: 'Semua portal & halaman.',
      presetLabel: 'Gedung Resmi',
      presetUrl: DEFAULT_DASHBOARD_BG_URL,
      objectFit: 'cover',
    },
    {
      key: 'cardBgUrl',
      label: 'Latar Kartu QR',
      desc: 'Depan & belakang kartu.',
      presetLabel: 'Zamrud Emas',
      presetUrl: DEFAULT_CARD_BG_URL,
      objectFit: 'cover',
    },
    {
      key: 'signatureUrl',
      label: 'TTD & Stempel',
      desc: 'Kartu QR & laporan A4.',
      presetLabel: 'TTD Resmi',
      presetUrl: DEFAULT_SIGNATURE_URL,
      objectFit: 'contain',
    },
  ];

  const counselorRows =
    form.counselorContacts && form.counselorContacts.length > 0
      ? form.counselorContacts
      : DEFAULT_COUNSELOR_CONTACTS;

  const treasurerRows =
    form.treasurerContacts && form.treasurerContacts.length > 0
      ? form.treasurerContacts
      : DEFAULT_TREASURER_CONTACTS;

  const [contactSyncBusy, setContactSyncBusy] = useState<'export' | 'push' | 'pull' | null>(null);
  const [contactSyncMsg, setContactSyncMsg] = useState<{
    ok: boolean;
    text: string;
    hint?: string;
  } | null>(null);

  const handleExportServiceContacts = async () => {
    setContactSyncBusy('export');
    try {
      await apiDownloadFile('/api/settings/service-contacts/export', 'kontak_bpbk_bendahara.xlsx');
      toast('Daftar kontak BP-BK & Bendahara berhasil diunduh ke Excel (.xlsx).', 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal mengunduh file Excel kontak.', 'error');
    } finally {
      setContactSyncBusy(null);
    }
  };

  const handlePushServiceContacts = async () => {
    setContactSyncBusy('push');
    setContactSyncMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        blockedByReadOnly?: boolean;
        message: string;
        hint?: string;
      }>('/api/sheets/push-service-contacts', { method: 'POST', body: JSON.stringify({}) });
      setContactSyncMsg({ ok: res.ok, text: res.message, hint: res.hint });
      toast(res.message, res.ok ? 'success' : res.blockedByReadOnly ? 'info' : 'error');
    } catch (err) {
      const msg = (err as Error).message || 'Gagal mengirim kontak ke Spreadsheet.';
      setContactSyncMsg({ ok: false, text: msg });
      toast(msg, 'error');
    } finally {
      setContactSyncBusy(null);
    }
  };

  const handlePullServiceContacts = async () => {
    setContactSyncBusy('pull');
    setContactSyncMsg(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        settings?: ClientSettings;
      }>('/api/sheets/pull-service-contacts', { method: 'POST' });
      setContactSyncMsg({ ok: res.ok, text: res.message, hint: res.hint });
      if (res.ok && res.settings) {
        setStaffSettingsLocal(res.settings);
        setForm(res.settings);
        setIsDirty(false);
      }
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = (err as Error).message || 'Gagal menarik kontak dari Spreadsheet.';
      setContactSyncMsg({ ok: false, text: msg });
      toast(msg, 'error');
    } finally {
      setContactSyncBusy(null);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Clean, Calm Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Pengaturan
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Tersimpan permanen di server &amp; cadangan otomatis · v<span className="font-mono">{form.version}</span>
            {lastSavedText && (
              <>
                {' · '}
                <span className="text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {lastSavedText}
                </span>
              </>
            )}
          </p>
        </div>

        {isDirty && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={handleDiscardChanges}
              className="rounded-lg border border-slate-300 bg-white/95 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistFullForm()}
              className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60 whitespace-nowrap shadow-sm"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        )}
      </div>

      {/* Neat Single-Row Settings Navigation */}
      <div
        role="tablist"
        aria-label="Kategori pengaturan"
        className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200/90 bg-white/90 p-1.5 backdrop-blur-md shadow-sm dark:border-slate-800/90 dark:bg-slate-900/90"
      >
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'accent-soft-bg accent-text font-semibold shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {serverHasNewer && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/95 backdrop-blur-sm p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>Ada pembaruan pengaturan terbaru dari perangkat lain.</span>
          </div>
          <button
            type="button"
            onClick={handleDiscardChanges}
            className="rounded-lg border border-amber-400 bg-white px-3 py-1 font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-900/50 dark:text-amber-200 shrink-0 whitespace-nowrap"
          >
            Muat Versi Server
          </button>
        </div>
      )}

      <form onSubmit={handleFullSave} className="space-y-5">
        {/* =======================================================
            TAB 1: TAMPILAN
            ======================================================= */}
        {activeSubTab === 'appearance' && (
          <section className={`${CARD_SURFACE} space-y-6`}>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Tampilan, Tema &amp; Latar Layar Penuh
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Semua pilihan di halaman ini langsung tersimpan &amp; diterapkan ke seluruh perangkat.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Mode Tema</p>
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                  {(['light', 'dark'] as ThemeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void instantSave(
                          { themeMode: mode, themeScheduleMode: 'manual' },
                          `Mode ${mode === 'dark' ? 'Gelap' : 'Terang'}`
                        )
                      }
                      className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        (form.themeScheduleMode ?? 'manual') === 'manual' && form.themeMode === mode
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {mode === 'light' ? 'Terang' : 'Gelap'}
                    </button>
                  ))}
                </div>
                <div className="pt-1 space-y-2">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Otomatisasi Tema</p>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { id: 'manual', label: 'Manual' },
                      { id: 'system', label: 'Ikuti Perangkat' },
                      { id: 'schedule', label: 'Jadwal Siang–Malam' },
                    ] as Array<{ id: ThemeScheduleMode; label: string }>).map((opt) => {
                      const active = (form.themeScheduleMode ?? 'manual') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void instantSave(
                              {
                                themeScheduleMode: opt.id,
                                themeDayStart: form.themeDayStart ?? '06:00',
                                themeNightStart: form.themeNightStart ?? '18:00',
                              },
                              `Otomatisasi tema: ${opt.label}`
                            )
                          }
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'accent-border accent-soft-bg accent-text font-semibold'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {(form.themeScheduleMode ?? 'manual') === 'schedule' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <label className="text-[11px] text-slate-600 dark:text-slate-400">
                        <span className="block mb-0.5 font-medium">Jam Terang</span>
                        <input
                          type="time"
                          value={form.themeDayStart ?? '06:00'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm((prev) => (prev ? { ...prev, themeDayStart: val } : prev));
                            void instantSave({ themeScheduleMode: 'schedule', themeDayStart: val }, `Jam tema terang ${val}`);
                          }}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </label>
                      <label className="text-[11px] text-slate-600 dark:text-slate-400">
                        <span className="block mb-0.5 font-medium">Jam Gelap</span>
                        <input
                          type="time"
                          value={form.themeNightStart ?? '18:00'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setForm((prev) => (prev ? { ...prev, themeNightStart: val } : prev));
                            void instantSave({ themeScheduleMode: 'schedule', themeNightStart: val }, `Jam tema gelap ${val}`);
                          }}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </label>
                      <p className="col-span-2 text-[10px] text-slate-500 dark:text-slate-400">
                        Mengikuti zona waktu {getTimeZoneShortLabel(form.timeZone)} ({form.timeZone}).
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Kepadatan Tabel</p>
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                  {([
                    { id: 'compact', label: 'Padat' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'comfortable', label: 'Lega' },
                  ] as Array<{ id: TableDensity; label: string }>).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      disabled={saving}
                      onClick={() => void instantSave({ tableDensity: d.id }, `Kepadatan tabel ${d.label}`)}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        form.tableDensity === d.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Warna Aksen</p>
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(ACCENT_PRESETS) as AccentColor[]).map((key) => {
                    const preset = ACCENT_PRESETS[key];
                    const active = form.accentColor === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-label={preset.label}
                        title={preset.label}
                        disabled={saving}
                        onClick={() => void instantSave({ accentColor: key }, `Aksen ${preset.label}`)}
                        className={`h-8 w-8 rounded-lg transition-transform ${
                          active ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105' : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: preset.hex }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">
                    Ukuran / Zoom Tampilan
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tidak memengaruhi ukuran cetak laporan A4 atau kartu QR.
                  </p>
                </div>
                <span className="font-mono text-xs font-bold accent-text tabular-nums">
                  {Math.round(uiScale * 100)}%
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {UI_SCALE_OPTIONS.map((scaleOpt) => {
                  const active = Math.abs(uiScale - scaleOpt) < 0.01;
                  return (
                    <button
                      key={scaleOpt}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setUiScale(scaleOpt);
                        void instantSave(
                          { uiScale: sanitizeUiScale(scaleOpt) },
                          `Skala tampilan ${Math.round(scaleOpt * 100)}%`
                        );
                      }}
                      className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold font-mono tabular-nums transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg accent-text'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                      }`}
                    >
                      {Math.round(scaleOpt * 100)}%
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 space-y-2.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">Gaya Tampilan</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {UI_STYLE_PRESETS.map((preset) => {
                  const active = (form.uiStyle ?? 'modern') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void instantSave({ uiStyle: preset.id as UiStyle }, `Gaya tampilan ${preset.label}`)
                      }
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span
                        className={`block text-xs font-bold mb-1 ${
                          active ? 'accent-text' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {preset.label}
                      </span>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {preset.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="h-16 w-28 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-950 shrink-0 relative">
                {form.assets.dashboardBgUrl ? (
                  <img
                    src={form.assets.dashboardBgUrl}
                    alt="Pratinjau latar belakang"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                    style={{ opacity: Math.max(0.08, form.dashboardBgOpacity / 100) }}
                  />
                ) : (
                  <span className="flex h-full items-center justify-center text-[10px] text-slate-400">
                    Gradasi
                  </span>
                )}
              </div>
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Kepekatan Latar Layar Penuh
                  </span>
                  <span className="font-mono font-semibold tabular-nums accent-text">
                    {form.dashboardBgOpacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={45}
                  step={2}
                  value={form.dashboardBgOpacity}
                  onChange={(e) => updateField('dashboardBgOpacity', Number(e.target.value))}
                  onMouseUp={() =>
                    void instantSave(
                      { dashboardBgOpacity: form.dashboardBgOpacity },
                      `Kepekatan latar ${form.dashboardBgOpacity}%`
                    )
                  }
                  onTouchEnd={() =>
                    void instantSave(
                      { dashboardBgOpacity: form.dashboardBgOpacity },
                      `Kepekatan latar ${form.dashboardBgOpacity}%`
                    )
                  }
                  onKeyUp={() =>
                    void instantSave(
                      { dashboardBgOpacity: form.dashboardBgOpacity },
                      `Kepekatan latar ${form.dashboardBgOpacity}%`
                    )
                  }
                  className="w-full accent-teal-700"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Berlaku seragam di Halaman Awal, Portal Admin, Guru &amp; Staf, dan Orang Tua. Ganti gambarnya di tab <strong>Aset &amp; Kartu</strong>.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* =======================================================
            TAB 2: IDENTITAS & KONTAK LAYANAN
            ======================================================= */}
        {activeSubTab === 'identity' && (
          <div className="space-y-5">
            <section className={`${CARD_SURFACE} space-y-5`}>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Identitas Yayasan &amp; Madrasah
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Digunakan pada beranda, kop laporan resmi A4, dan kartu identitas QR.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Yayasan
                  </label>
                  <input
                    value={form.foundationName}
                    onChange={(e) => updateField('foundationName', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tahun Ajaran
                  </label>
                  <input
                    value={form.academicYear}
                    onChange={(e) => updateField('academicYear', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nama Madrasah
                  </label>
                  <input
                    value={form.schoolName}
                    onChange={(e) => updateField('schoolName', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    NPSN
                  </label>
                  <input
                    value={form.npsn}
                    onChange={(e) => updateField('npsn', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    NSM
                  </label>
                  <input
                    value={form.nsm}
                    onChange={(e) => updateField('nsm', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alamat Lengkap
                  </label>
                  <input
                    value={form.schoolAddress}
                    onChange={(e) => updateField('schoolAddress', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email Resmi
                  </label>
                  <input
                    type="email"
                    value={form.schoolEmail}
                    onChange={(e) => updateField('schoolEmail', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Kepala Madrasah
                  </label>
                  <input
                    value={form.principalName}
                    onChange={(e) => updateField('principalName', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    NIP Kepala Madrasah
                  </label>
                  <input
                    value={form.principalNip}
                    onChange={(e) => updateField('principalNip', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>
            </section>

            {/* Kontak Layanan Orang Tua: BP-BK & Bendahara (clean hairline-separated lists, no nested clutter) */}
            <section className={`${CARD_SURFACE} space-y-6`}>
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Kontak Layanan Portal Orang Tua
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Otomatis dihubungkan berdasarkan tingkat kelas siswa (X, XI, dan XII). Dapat diubah langsung di sini, di file Excel (<span className="font-mono">Kontak_Layanan</span>), atau di Google Spreadsheet.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={contactSyncBusy !== null}
                    onClick={() => void handleExportServiceContacts()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {contactSyncBusy === 'export' ? 'Menyiapkan...' : 'Excel (.xlsx)'}
                  </button>
                  <button
                    type="button"
                    disabled={contactSyncBusy !== null}
                    onClick={() => void handlePullServiceContacts()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${contactSyncBusy === 'pull' ? 'animate-spin' : ''}`} />
                    {contactSyncBusy === 'pull' ? 'Menarik...' : 'Tarik dari Sheets'}
                  </button>
                  <button
                    type="button"
                    disabled={contactSyncBusy !== null}
                    onClick={() => void handlePushServiceContacts()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-200 whitespace-nowrap"
                  >
                    <Send className={`h-3.5 w-3.5 ${contactSyncBusy === 'push' ? 'animate-pulse' : ''}`} />
                    {contactSyncBusy === 'push' ? 'Mengirim...' : 'Kirim ke Sheets'}
                  </button>
                </div>
              </div>

              {contactSyncMsg && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                    contactSyncMsg.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  <p className="font-semibold">{contactSyncMsg.text}</p>
                  {contactSyncMsg.hint && (
                    <p className="text-[11px] opacity-90">{contactSyncMsg.hint}</p>
                  )}
                </div>
              )}

              {/* BP-BK */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Guru BP / BK per Tingkat
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tujuan laporan konseling dan perkembangan sikap siswa.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = counselorRows.length + 1;
                      updateField('counselorContacts', [
                        ...counselorRows,
                        { level: `BP${idx}`, label: `Tingkat / Unit ${idx}`, name: '', phone: '' },
                      ]);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-nowrap"
                  >
                    + Tambah Baris
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {counselorRows.map((entry, idx) => {
                    const isCore = ['X', 'XI', 'XII'].includes(entry.level.toUpperCase());
                    const patchEntry = (patch: Partial<typeof entry>) => {
                      updateField(
                        'counselorContacts',
                        counselorRows.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                      );
                    };
                    return (
                      <div
                        key={`${entry.level}-${idx}`}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 py-2.5 items-center"
                      >
                        <div className="sm:col-span-3">
                          <input
                            aria-label="Label tingkat BP-BK"
                            value={entry.label}
                            disabled={isCore}
                            onChange={(e) => patchEntry({ label: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold disabled:opacity-90 dark:border-slate-800 dark:bg-slate-950/60"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <input
                            aria-label="Nama guru BP-BK"
                            value={entry.name}
                            onChange={(e) => patchEntry({ name: e.target.value })}
                            placeholder={`Nama guru BP-BK ${entry.level}`}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                        <div className={isCore ? 'sm:col-span-4' : 'sm:col-span-3'}>
                          <input
                            aria-label="Nomor WA guru BP-BK"
                            value={entry.phone}
                            onChange={(e) => patchEntry({ phone: e.target.value })}
                            placeholder="0812xxxxxxxx"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                        {!isCore && (
                          <div className="sm:col-span-1 flex sm:justify-end">
                            <button
                              type="button"
                              aria-label="Hapus baris BP-BK"
                              onClick={() =>
                                updateField(
                                  'counselorContacts',
                                  counselorRows.filter((_, i) => i !== idx)
                                )
                              }
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                  <div className="sm:col-span-8">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Koordinator BP / BK (Cadangan Umum)
                    </label>
                    <input
                      value={form.counselorName ?? ''}
                      onChange={(e) => updateField('counselorName', e.target.value)}
                      placeholder="Guru BP / BK MA Baitulhikmah"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      WA Cadangan (Opsional)
                    </label>
                    <input
                      value={form.counselorPhone ?? ''}
                      onChange={(e) => updateField('counselorPhone', e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              {/* Bendahara Keuangan */}
              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Bendahara Keuangan per Tingkat
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Tujuan pertanyaan SPP, konfirmasi pembayaran, dan keringanan biaya siswa.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = treasurerRows.length + 1;
                      updateField('treasurerContacts', [
                        ...treasurerRows,
                        { level: `KEU${idx}`, label: `Unit Keuangan ${idx}`, name: '', phone: '' },
                      ]);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-nowrap"
                  >
                    + Tambah Baris
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {treasurerRows.map((entry, idx) => {
                    const isCore = ['X', 'XI', 'XII'].includes(entry.level.toUpperCase());
                    const patchEntry = (patch: Partial<typeof entry>) => {
                      updateField(
                        'treasurerContacts',
                        treasurerRows.map((item, i) => (i === idx ? { ...item, ...patch } : item))
                      );
                    };
                    return (
                      <div
                        key={`${entry.level}-${idx}`}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 py-2.5 items-center"
                      >
                        <div className="sm:col-span-3">
                          <input
                            aria-label="Label tingkat Bendahara"
                            value={entry.label}
                            disabled={isCore}
                            onChange={(e) => patchEntry({ label: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold disabled:opacity-90 dark:border-slate-800 dark:bg-slate-950/60"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <input
                            aria-label="Nama Bendahara"
                            value={entry.name}
                            onChange={(e) => patchEntry({ name: e.target.value })}
                            placeholder={`Nama bendahara ${entry.level}`}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                        <div className={isCore ? 'sm:col-span-4' : 'sm:col-span-3'}>
                          <input
                            aria-label="Nomor WA Bendahara"
                            value={entry.phone}
                            onChange={(e) => patchEntry({ phone: e.target.value })}
                            placeholder="0812xxxxxxxx"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                          />
                        </div>
                        {!isCore && (
                          <div className="sm:col-span-1 flex sm:justify-end">
                            <button
                              type="button"
                              aria-label="Hapus baris Bendahara"
                              onClick={() =>
                                updateField(
                                  'treasurerContacts',
                                  treasurerRows.filter((_, i) => i !== idx)
                                )
                              }
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Label Bendahara Umum (Cadangan)
                    </label>
                    <input
                      value={form.treasurerName ?? ''}
                      onChange={(e) => updateField('treasurerName', e.target.value)}
                      placeholder="Bendahara MA Baitulhikmah"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      WA Cadangan (Opsional)
                    </label>
                    <input
                      value={form.treasurerPhone ?? ''}
                      onChange={(e) => updateField('treasurerPhone', e.target.value)}
                      placeholder="0812xxxxxxxx"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">
                      Catatan / Jam Layanan (Opsional)
                    </label>
                    <input
                      value={form.treasurerNote ?? ''}
                      onChange={(e) => updateField('treasurerNote', e.target.value)}
                      placeholder="Contoh: Senin–Sabtu 08.00–13.00 WIB"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan Identitas & Kontak'}
                </button>
              </div>
            </section>
          </div>
        )}

        {/* =======================================================
            TAB 3: ASET & KARTU QR
            ======================================================= */}
        {activeSubTab === 'assets' && (
          <div className="space-y-5">
            <section className={`${CARD_SURFACE} space-y-4`}>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Aset Gambar &amp; Kop Surat
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    PNG, JPG, atau WEBP maks. 3 MB. Perubahan gambar langsung tersimpan otomatis.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {assetSlots.map((slot) => {
                  const url = form.assets[slot.key];
                  return (
                    <div
                      key={slot.key}
                      className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="h-20 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden flex items-center justify-center mb-1.5 p-1">
                          {url ? (
                            <img
                              src={url}
                              alt={slot.label}
                              referrerPolicy="no-referrer"
                              className={`h-full w-full ${
                                slot.objectFit === 'cover' ? 'object-cover rounded-sm' : 'object-contain'
                              }`}
                            />
                          ) : (
                            <span className="text-[11px] text-slate-400">Kosong</span>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-slate-900 dark:text-white leading-tight">
                          {slot.label}
                        </p>
                        <p className="text-[10px] text-slate-500 leading-tight mt-0.5">{slot.desc}</p>
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-1">
                          <label className="flex-1 text-center rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
                            Unggah
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) void handleAssetUpload(slot.key, slot.label, f);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {url && (
                            <button
                              type="button"
                              aria-label={`Hapus ${slot.label}`}
                              onClick={() => void handleAssetRemove(slot.key, slot.label)}
                              className="rounded border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:bg-slate-900 dark:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        {slot.presetUrl && slot.presetLabel && url !== slot.presetUrl && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleAssetPreset(slot.key, slot.label, slot.presetUrl!)}
                            className="w-full rounded bg-slate-200/70 hover:bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:text-slate-200"
                          >
                            {slot.presetLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-4">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={form.headerUseFullImage}
                    onChange={(e) =>
                      void instantSave(
                        { headerUseFullImage: e.target.checked },
                        e.target.checked ? 'Mode kop surat penuh' : 'Mode kop teks otomatis'
                      )
                    }
                  />
                  <span>
                    <strong className="block text-slate-900 dark:text-white">
                      Gunakan gambar kop surat penuh pada Laporan A4
                    </strong>
                    Jika nonaktif, laporan otomatis memakai kop teks dari data Identitas.
                  </span>
                </label>
              </div>
            </section>

            <CardDesignStudio
              form={form}
              saving={saving}
              onNotify={(msg, type) => toast(msg, type)}
              onSaveDesigns={async (nextDesigns, label) => {
                setSaving(true);
                try {
                  const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ cardDesigns: nextDesigns }),
                  });
                  setStaffSettingsLocal(res.settings);
                  setForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          cardDesigns: res.settings.cardDesigns,
                          version: res.settings.version,
                          updatedAt: res.settings.updatedAt,
                        }
                      : res.settings
                  );
                  const t = formatClockTime(new Date(), res.settings.timeZone);
                  setLastSavedText(`Tersimpan ${t}`);
                  toast(`${label} disimpan permanen & disinkronkan.`, 'success');
                } catch (err) {
                  toast((err as Error).message, 'error');
                } finally {
                  setSaving(false);
                }
              }}
            />
          </div>
        )}

        {/* =======================================================
            TAB 4: JADWAL & HARI MASUK EFEKTIF
            ======================================================= */}
        {activeSubTab === 'schedule' && (
          <section className={`${CARD_SURFACE} space-y-6`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Jadwal Presensi &amp; Hari Masuk Efektif
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Berlaku otomatis untuk pemindai QR, Kalender Pendidikan, dan seluruh laporan.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 tabular-nums">
                <Clock className="h-3.5 w-3.5 accent-text" />
                {liveClock} · {getTimeZoneShortLabel('Asia/Jakarta')}
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Hari Efektif Mingguan:{' '}
                  <span className="accent-text">{formatEffectiveDaysSummary(effectiveDays)}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void instantSave(
                        { effectiveDays: [...DEFAULT_EFFECTIVE_DAYS] },
                        'Jadwal MA Baitulhikmah (Sabtu–Kamis)'
                      )
                    }
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 whitespace-nowrap"
                  >
                    Sabtu–Kamis
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void instantSave({ effectiveDays: [1, 2, 3, 4, 5, 6] }, 'Jadwal Senin–Sabtu')
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap"
                  >
                    Senin–Sabtu
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void instantSave({ effectiveDays: [1, 2, 3, 4, 5] }, 'Jadwal Senin–Jumat')
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap"
                  >
                    Senin–Jumat
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-2">
                {DAY_OF_WEEK_OPTIONS.map((opt) => {
                  const active = effectiveDays.includes(opt.day);
                  return (
                    <button
                      key={opt.day}
                      type="button"
                      disabled={saving}
                      onClick={() => void toggleEffectiveDay(opt.day)}
                      className={`rounded-lg border py-2.5 px-1 text-center transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg accent-text font-semibold'
                          : 'border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-300'
                      }`}
                    >
                      <span className="block text-xs sm:text-sm font-bold">{opt.shortLabel}</span>
                      <span className="block text-[10px] opacity-80">{active ? 'Masuk' : 'Libur'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-slate-200/80 dark:border-slate-800 pt-5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Jam Mulai Masuk (WIB)
                </label>
                <input
                  type="time"
                  value={form.checkInStart}
                  onChange={(e) => updateField('checkInStart', e.target.value)}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Batas Terlambat (WIB)
                </label>
                <input
                  type="time"
                  value={form.checkInLate}
                  onChange={(e) => updateField('checkInLate', e.target.value)}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Jam Mulai Pulang (WIB)
                </label>
                <input
                  type="time"
                  value={form.checkOutStart}
                  onChange={(e) => updateField('checkOutStart', e.target.value)}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200/80 dark:border-slate-800 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Sesi Jam Pelajaran (Ruang Kelas)
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Digunakan oleh Petugas / Guru Mapel saat melakukan absensi per sesi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateField(
                      'lessonSessions',
                      DEFAULT_LESSON_SESSIONS.map((s) => ({ ...s }))
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset Default
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {sanitizeLessonSessions(form.lessonSessions).map((slot, idx) => {
                  const patchSlot = (partial: Partial<LessonSessionSchedule>) => {
                    const next = sanitizeLessonSessions(form.lessonSessions).map((item, i) =>
                      i === idx ? { ...item, ...partial } : item
                    );
                    updateField('lessonSessions', next);
                  };
                  return (
                    <div
                      key={slot.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          aria-label={`Label sesi ${idx + 1}`}
                          value={slot.shortLabel}
                          onChange={(e) => patchSlot({ shortLabel: e.target.value })}
                          maxLength={24}
                          className="w-32 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {slot.startTime}–{slot.endTime}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-0.5">Mulai</label>
                          <input
                            type="time"
                            aria-label={`Jam mulai ${slot.shortLabel}`}
                            value={slot.startTime}
                            onChange={(e) => patchSlot({ startTime: e.target.value })}
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-slate-500 mb-0.5">Selesai</label>
                          <input
                            type="time"
                            aria-label={`Jam selesai ${slot.shortLabel}`}
                            value={slot.endTime}
                            onChange={(e) => patchSlot({ endTime: e.target.value })}
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-200/80 dark:border-slate-800 pt-5">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Aturan Status Alpha &amp; Daftar Pantauan Otomatis
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Atur kapan peserta yang belum absen dianggap Alpha serta batas masuk daftar pantauan di dasbor admin.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {([
                  {
                    id: 'auto_after_checkout',
                    title: 'Otomatis Setelah Jam Pulang',
                    desc: 'Default. Dihitung Alpha otomatis setelah melewati jam pulang (tetap bisa diubah manual).',
                  },
                  {
                    id: 'manual_only',
                    title: 'Manual Saja',
                    desc: 'Status Alpha hanya muncul jika ditandai manual oleh petugas atau wali kelas.',
                  },
                  {
                    id: 'weekly_batch',
                    title: 'Rekap Akhir Pekan',
                    desc: 'Dibiarkan menunggu selama pekan berjalan lalu ditutup saat rekap akhir pekan.',
                  },
                ] as Array<{ id: AlphaMode; title: string; desc: string }>).map((opt) => {
                  const active = (form.alphaMode ?? 'auto_after_checkout') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateField('alphaMode', opt.id)}
                      className={`text-left rounded-lg border p-3 transition-colors ${
                        active
                          ? 'border-emerald-500 bg-emerald-50/70 dark:border-emerald-500/70 dark:bg-emerald-950/40'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">{opt.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Batas Alpha Masuk Pantauan
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={form.watchlistAlphaThreshold ?? 2}
                    onChange={(e) =>
                      updateField(
                        'watchlistAlphaThreshold',
                        Math.min(30, Math.max(1, Number(e.target.value) || 1))
                      )
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Batas Terlambat Masuk Pantauan
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={form.watchlistLateThreshold ?? 3}
                    onChange={(e) =>
                      updateField(
                        'watchlistLateThreshold',
                        Math.min(30, Math.max(1, Number(e.target.value) || 1))
                      )
                    }
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Rentang Evaluasi (Hari)
                  </label>
                  <select
                    value={form.watchlistWindowDays ?? 30}
                    onChange={(e) => updateField('watchlistWindowDays', Number(e.target.value) || 30)}
                    className={INPUT_CLASS}
                  >
                    <option value={7}>7 Hari</option>
                    <option value={14}>14 Hari</option>
                    <option value={30}>30 Hari</option>
                    <option value={60}>60 Hari</option>
                    <option value={90}>90 Hari</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={Boolean(form.waAutoSendAlpha)}
                  onChange={(e) => updateField('waAutoSendAlpha', e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">
                    Kirim Notifikasi WhatsApp Otomatis Saat Mencatat Alpha
                  </strong>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Menggunakan WA Gateway jika token aktif; jika belum aktif, aplikasi tetap menyediakan tautan wa.me siap kirim di Daftar Pantauan.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 pt-4">
              <button
                type="submit"
                disabled={saving}
                className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
              </button>
            </div>
          </section>
        )}

        {/* =======================================================
            TAB 5: SUARA QR
            ======================================================= */}
        {activeSubTab === 'sound' && (
          <section className={`${CARD_SURFACE} space-y-5`}>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Suara &amp; Ucapan Tap QR
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Atur nada bip dan kalimat ucapan otomatis saat kartu QR dipindai.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(form.qrSoundEnabled)}
                  onChange={(e) =>
                    void instantSave(
                      { qrSoundEnabled: e.target.checked },
                      e.target.checked ? 'Efek nada QR diaktifkan' : 'Efek nada QR dinonaktifkan'
                    )
                  }
                />
                <span>
                  <strong className="block text-slate-900 dark:text-white">Efek Nada (Chime / Bip)</strong>
                  Bunyi berbeda untuk masuk, pulang, duplikat, dan gagal scan.
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={Boolean(form.qrVoiceEnabled)}
                  onChange={(e) =>
                    void instantSave(
                      { qrVoiceEnabled: e.target.checked },
                      e.target.checked ? 'Suara ucapan QR diaktifkan' : 'Suara ucapan QR dinonaktifkan'
                    )
                  }
                />
                <span>
                  <strong className="block text-slate-900 dark:text-white">Suara Ucapan Otomatis</strong>
                  Membacakan nama siswa dan status sesuai bahasa pilihan.
                </span>
              </label>
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Jenis Suara</p>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'female', label: 'Suara Wanita' },
                    { id: 'male', label: 'Suara Pria' },
                  ] as Array<{ id: QrVoiceGender; label: string }>).map((g) => {
                    const active = (form.qrVoiceGender ?? 'female') === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          updateField('qrVoiceGender', g.id);
                          void instantSave({ qrVoiceGender: g.id }, g.label);
                        }}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          active
                            ? 'accent-border accent-soft-bg accent-text'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Bahasa Ucapan</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {([
                    { id: 'id', label: 'Indonesia' },
                    { id: 'en', label: 'English' },
                    { id: 'ar', label: 'Arab' },
                    { id: 'su', label: 'Sunda' },
                  ] as Array<{ id: QrVoiceLanguage; label: string }>).map((lang) => {
                    const active = (form.qrVoiceLanguage ?? 'id') === lang.id;
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => {
                          const tpl = DEFAULT_QR_VOICE_TEMPLATES[lang.id];
                          setForm((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  qrVoiceLanguage: lang.id,
                                  qrSuccessTemplate: tpl.success,
                                  qrCheckOutTemplate: tpl.checkOut,
                                  qrDuplicateTemplate: tpl.duplicate,
                                  qrErrorTemplate: tpl.error,
                                }
                              : prev
                          );
                          setIsDirty(true);
                        }}
                        className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'accent-border accent-soft-bg accent-text'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                        }`}
                      >
                        {lang.label}
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const st = getVoiceStatusInfo(
                    form.qrVoiceLanguage ?? 'id',
                    form.qrVoiceGender ?? 'female',
                    form.qrVoiceName,
                    form.qrVoicePitch
                  );
                  return (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {st.modeLabel}
                    </p>
                  );
                })()}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Suara Perangkat (Opsional)
                </label>
                <select
                  value={form.qrVoiceName ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateField('qrVoiceName', val);
                    void instantSave(
                      { qrVoiceName: val },
                      val ? `Suara dipilih: ${val}` : 'Suara kembali otomatis'
                    );
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Otomatis (Disarankan)</option>
                  {listAvailableVoices(form.qrVoiceLanguage ?? 'id').map((v) => (
                    <option key={`${v.name}-${v.lang}`} value={v.name}>
                      {v.name} ({v.lang}) —{' '}
                      {v.inferredGender === 'male' ? 'Pria' : v.inferredGender === 'female' ? 'Wanita' : 'Netral'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-800 dark:text-slate-200">
                    Nada / Berat Suara (Pitch)
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] accent-text font-semibold tabular-nums">
                      {(form.qrVoicePitch ?? 0) > 0 ? Number(form.qrVoicePitch).toFixed(2) : 'Otomatis'}
                    </span>
                    {(form.qrVoicePitch ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          updateField('qrVoicePitch', 0);
                          void instantSave({ qrVoicePitch: 0 }, 'Nada suara kembali otomatis');
                        }}
                        className="text-[11px] underline text-slate-500 hover:text-slate-800 dark:text-slate-400"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.35}
                  step={0.02}
                  value={
                    (form.qrVoicePitch ?? 0) > 0
                      ? Number(form.qrVoicePitch)
                      : form.qrVoiceGender === 'male'
                        ? 0.58
                        : 1.04
                  }
                  onChange={(e) => updateField('qrVoicePitch', Number(e.target.value))}
                  onMouseUp={() =>
                    void instantSave(
                      { qrVoicePitch: Number(form.qrVoicePitch ?? 0) },
                      `Nada suara ${Number(form.qrVoicePitch ?? 0).toFixed(2)}`
                    )
                  }
                  onTouchEnd={() =>
                    void instantSave(
                      { qrVoicePitch: Number(form.qrVoicePitch ?? 0) },
                      `Nada suara ${Number(form.qrVoicePitch ?? 0).toFixed(2)}`
                    )
                  }
                  onKeyUp={() =>
                    void instantSave(
                      { qrVoicePitch: Number(form.qrVoicePitch ?? 0) },
                      `Nada suara ${Number(form.qrVoicePitch ?? 0).toFixed(2)}`
                    )
                  }
                  className="w-full accent-teal-600"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>0.50 (Berat)</span>
                  <span>1.00 (Normal)</span>
                  <span>1.35 (Tinggi)</span>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Kalimat Ucapan
                </p>
                <p className="text-[11px] text-slate-500 font-mono">
                  {'{nama}'} · {'{kelas}'} · {'{status}'} · {'{sesi}'} · {'{jam}'} · {'{pesan}'}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(
                  [
                    { key: 'qrSuccessTemplate', label: 'Sukses Masuk', test: 'success' },
                    { key: 'qrCheckOutTemplate', label: 'Sukses Pulang', test: 'checkout' },
                    { key: 'qrDuplicateTemplate', label: 'Sudah Tercatat (Duplikat)', test: 'info' },
                    { key: 'qrErrorTemplate', label: 'Gagal / QR Tidak Dikenali', test: 'error' },
                  ] as const
                ).map((item) => (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {item.label}
                      </label>
                      <button
                        type="button"
                        onClick={() => testSound(item.test)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Play className="h-3 w-3" />
                        Tes
                      </button>
                    </div>
                    <input
                      value={form[item.key] ?? ''}
                      onChange={(e) => updateField(item.key, e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 pt-4">
              <button
                type="submit"
                disabled={saving}
                className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan Suara'}
              </button>
            </div>
          </section>
        )}

        {/* =======================================================
            TAB 6: INTEGRASI, CADANGAN & DATA
            ======================================================= */}
        {activeSubTab === 'integration' && (
          <div className="space-y-5">
            <section className={`${CARD_SURFACE} space-y-5`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Google Sheets, Sinkronisasi &amp; Gateway WhatsApp
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Token rahasia hanya tersimpan di server dan tidak pernah dikirim ke browser.
                  </p>
                </div>
                <ShieldCheck className="h-5 w-5 accent-text shrink-0" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    URL Web App Google Apps Script (<span className="font-mono">/exec</span>)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={form.appsScriptWebhookUrl}
                      onChange={(e) => updateField('appsScriptWebhookUrl', e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className={`${INPUT_CLASS} flex-1 font-mono`}
                    />
                    <button
                      type="button"
                      disabled={testingSheets}
                      onClick={() => void handleQuickTestSheets()}
                      className="rounded-lg border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {testingSheets ? 'Menguji...' : 'Tes Koneksi'}
                    </button>
                  </div>
                  {form.sheetsLastTestAt && (
                    <p
                      className={`text-[11px] mt-1 ${
                        form.sheetsLastTestOk
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {form.sheetsLastTestMessage}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tautan Google Spreadsheet (Opsional)
                  </label>
                  <input
                    type="url"
                    value={form.sheetsSpreadsheetUrl}
                    onChange={(e) => updateField('sheetsSpreadsheetUrl', e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Token Rahasia Apps Script (Opsional)
                  </label>
                  <input
                    type="password"
                    value={newSheetsSecret}
                    onChange={(e) => {
                      setNewSheetsSecret(e.target.value);
                      setIsDirty(true);
                    }}
                    placeholder={
                      form.sheetsSecretConfigured ? 'Sudah tersimpan (isi untuk ganti)' : 'Kosongkan bila tanpa token'
                    }
                    className={INPUT_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Interval Sinkron Layar (detik)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={form.syncIntervalSec}
                    onChange={(e) => updateField('syncIntervalSec', Number(e.target.value))}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.sheetsAutoSync)}
                      onChange={(e) => updateField('sheetsAutoSync', e.target.checked)}
                    />
                    <span>Sinkron otomatis ke Google Spreadsheet saat ada perubahan</span>
                  </label>
                </div>
              </div>

              <div className="border-t border-slate-200/80 dark:border-slate-800 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Provider Gateway WA
                  </label>
                  <select
                    value={form.waProvider}
                    onChange={(e) => {
                      const provider = e.target.value as WaProvider;
                      const defaultUrl =
                        provider === 'fonnte'
                          ? 'https://api.fonnte.com/send'
                          : provider === 'wablas'
                            ? 'https://solo.wablas.com/api/send-message'
                            : form.waApiUrl;
                      setIsDirty(true);
                      setForm({ ...form, waProvider: provider, waApiUrl: defaultUrl });
                    }}
                    className={INPUT_CLASS}
                  >
                    <option value="fonnte">Fonnte</option>
                    <option value="wablas">Wablas</option>
                    <option value="custom">Custom Webhook</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    URL Endpoint API WA
                  </label>
                  <input
                    type="url"
                    value={form.waApiUrl}
                    onChange={(e) => updateField('waApiUrl', e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="wa-token-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Token API Gateway WA
                    </label>
                    {form.waTokenConfigured && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction('clear_token')}
                        className="text-xs font-medium text-rose-600 hover:underline"
                      >
                        Hapus token
                      </button>
                    )}
                  </div>
                  <input
                    id="wa-token-input"
                    type="password"
                    value={newWaToken}
                    onChange={(e) => {
                      setIsDirty(true);
                      setNewWaToken(e.target.value);
                    }}
                    placeholder={form.waTokenConfigured ? `Tersimpan (${form.waTokenMask})` : 'Masukkan token baru'}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.waAutoSendScan}
                    onChange={(e) => updateField('waAutoSendScan', e.target.checked)}
                  />
                  Kirim WA otomatis saat scan QR
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.waAutoSendLeave}
                    onChange={(e) => updateField('waAutoSendLeave', e.target.checked)}
                  />
                  Kirim WA otomatis saat izin ditinjau
                </label>
              </div>

              <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 pt-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Menyimpan...' : 'Simpan Integrasi'}
                </button>
              </div>
            </section>

            <ScheduledBackupPanel />

            <StorageHealthPanel />

            <CloudSyncCard />

            <section className={`${CARD_SURFACE} space-y-4`}>
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Cadangan &amp; Pemulihan Pengaturan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Unduh atau pulihkan seluruh pengaturan kapan saja tanpa mengganggu riwayat absensi di Google Spreadsheet.
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={pullingSettings}
                  onClick={() => void handlePullSettingsFromSheets()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 disabled:opacity-60 whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {pullingSettings ? 'Memulihkan...' : 'Pulihkan dari Sheets'}
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void manualSync(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? 'Sinkron...' : 'Sinkronkan'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleBackupJson()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Cadangkan JSON
                </button>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap">
                  <Upload className="h-3.5 w-3.5" />
                  Pulihkan JSON
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleRestoreJson(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setClearPhrase('');
                    setClearModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Kosongkan Absensi Lokal
                </button>
              </div>
            </section>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={confirmAction === 'clear_token'}
        title="Hapus Token WhatsApp?"
        message="Token API gateway WhatsApp di server akan dihapus."
        confirmLabel="Ya, Hapus Token"
        danger
        onConfirm={() => void handleConfirmedAction()}
        onCancel={() => setConfirmAction(null)}
      />

      {clearModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-att-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-6 shadow-xl dark:border-rose-900 dark:bg-slate-900 space-y-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-rose-100 p-2 text-rose-700 dark:bg-rose-950 dark:text-rose-300 shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1.5">
                <h3 id="clear-att-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Kosongkan Data Absensi Lokal?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Tindakan ini hanya mengosongkan daftar absensi, izin, dan log WA aktif di aplikasi lokal (cadangan otomatis akan dibuat terlebih dahulu).{' '}
                  <strong>Riwayat di Google Spreadsheet, daftar pengguna, siswa/guru/tendik, dan seluruh pengaturan TIDAK dihapus.</strong>
                </p>
              </div>
            </div>
            <div>
              <label htmlFor="confirm-clear-phrase" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Ketik <strong className="font-mono text-rose-700 dark:text-rose-400">KOSONGKAN</strong> untuk konfirmasi:
              </label>
              <input
                id="confirm-clear-phrase"
                type="text"
                value={clearPhrase}
                onChange={(e) => setClearPhrase(e.target.value)}
                placeholder="KOSONGKAN"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setClearModalOpen(false);
                  setClearPhrase('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={clearPhrase.trim().toUpperCase() !== 'KOSONGKAN'}
                onClick={() => void handleClearAttendance()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                Ya, Kosongkan Lokal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
