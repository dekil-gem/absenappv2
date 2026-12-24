import {
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  HeartPulse,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Upload,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { apiFetch, readFileAsDataUrl } from '../lib/api';
import { isCustomPhotoUrl } from '../lib/photoUtils';
import { normalizePinInput } from '../shared/authCredentials';
import { formatClockTime, getTodayDateString } from '../shared/rules';
import type { AttendanceRecord, LeaveRequest, PersonType } from '../shared/types';
import { GenderAvatar } from './GenderAvatar';
import { usePortal } from './PortalContext';
import { PWAInstallButton } from './PWAInstallButton';
import { StaffPortalSwitcher } from './StaffPortalSwitcher';

const SELF_TOKEN_KEY = 'mabh_teacher_portal_self_token';

interface PortalMetaResponse {
  today: string;
  timeZoneLabel: string;
  checkInStart: string;
  checkInLate: string;
  checkOutStart?: string;
  schoolName: string;
  pinRequired: boolean;
  staffCount?: number;
}

interface PersonDetailResponse {
  person: {
    id: string;
    type: PersonType;
    code: string;
    name: string;
    gender: 'L' | 'P';
    className: string;
    subject: string;
    photoUrl: string;
    qrValue: string;
  };
  today: string;
  todayRecord: AttendanceRecord | null;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
}

interface AdminPinStatusRow {
  id: string;
  type: PersonType;
  code: string;
  name: string;
  className: string;
  subject: string;
  hasPin: boolean;
}

interface GeneratedPinRow {
  id: string;
  code: string;
  name: string;
  type: PersonType;
  className: string;
  pin: string;
}

type ActionMode = 'none' | 'Terlambat' | 'Izin' | 'Sakit';

const QUICK_REASONS: Record<Exclude<ActionMode, 'none'>, string[]> = {
  Terlambat: [
    'Hujan deras di perjalanan',
    'Kendaraan bermasalah / ban bocor',
    'Macet / ada penutupan jalan',
    'Keperluan keluarga mendadak',
  ],
  Izin: [
    'Mengurus keperluan keluarga',
    'Dinas luar / rapat Kemenag',
    'Menghadiri kegiatan resmi',
    'Ada urusan penting mendesak',
  ],
  Sakit: [
    'Demam / flu, istirahat di rumah',
    'Periksa ke dokter / klinik',
    'Kurang enak badan hari ini',
  ],
};

function statusStyle(status?: AttendanceRecord['status'] | string) {
  if (status === 'Hadir') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200';
  }
  if (status === 'Terlambat') {
    return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200';
  }
  if (status === 'Izin') {
    return 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-200';
  }
  if (status === 'Sakit') {
    return 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200';
  }
  return 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200';
}

function getStoredSelfToken(): string {
  try {
    return window.sessionStorage.getItem(SELF_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredSelfToken(token: string) {
  try {
    if (token) window.sessionStorage.setItem(SELF_TOKEN_KEY, token);
    else window.sessionStorage.removeItem(SELF_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function TeacherPortal({
  onNavigate,
  embedded = false,
}: {
  onNavigate: (path: string) => void;
  embedded?: boolean;
}) {
  const { publicSettings, session, toast, dataRevision } = usePortal();
  const isAdmin = session?.role === 'admin';

  const [meta, setMeta] = useState<PortalMetaResponse | null>(null);
  const [selfToken, setSelfToken] = useState<string>(() => getStoredSelfToken());
  const [detail, setDetail] = useState<PersonDetailResponse | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  // PIN login form
  const [codeInput, setCodeInput] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('kode') || params.get('code') || '').trim();
    } catch {
      return '';
    }
  });
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [needsCodeHint, setNeedsCodeHint] = useState(false);
  const [verifyingPin, setVerifyingPin] = useState(false);

  // Attendance actions
  const [mode, setMode] = useState<ActionMode>('none');
  const [reason, setReason] = useState('');
  const [startDate, setStartDate] = useState(() => getTodayDateString());
  const [endDate, setEndDate] = useState(() => getTodayDateString());
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Admin PIN management panel
  const [showAdminPins, setShowAdminPins] = useState(false);
  const [pinRows, setPinRows] = useState<AdminPinStatusRow[]>([]);
  const [pinSearch, setPinSearch] = useState('');
  const [loadingPins, setLoadingPins] = useState(false);
  const [busyPinId, setBusyPinId] = useState<string | null>(null);
  const [customPinDraft, setCustomPinDraft] = useState<Record<string, string>>({});
  const [generatedPins, setGeneratedPins] = useState<GeneratedPinRow[]>([]);
  const [singlePinResult, setSinglePinResult] = useState<{ name: string; code: string; pin: string } | null>(null);

  const [clockText, setClockText] = useState(() => formatClockTime(new Date(), publicSettings.timeZone));
  useEffect(() => {
    setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    const t = window.setInterval(() => {
      setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    }, 1000);
    return () => window.clearInterval(t);
  }, [publicSettings.timeZone]);

  const selfHeaders = useCallback(
    (overrideToken?: string): Record<string, string> => {
      const tok = overrideToken ?? selfToken;
      return tok ? { 'X-Self-Token': tok } : {};
    },
    [selfToken]
  );

  const loadMeta = useCallback(async () => {
    try {
      const res = await apiFetch<PortalMetaResponse>('/api/teacher-portal/directory');
      setMeta(res);
      setStartDate((prev) => prev || res.today);
      setEndDate((prev) => prev || res.today);
    } catch {
      // silent fallback to publicSettings
    }
  }, []);

  const loadCurrentPerson = useCallback(
    async (overrideToken?: string) => {
      setCheckingSession(true);
      try {
        const res = await apiFetch<PersonDetailResponse & { ok: boolean }>('/api/teacher-portal/me', {
          headers: selfHeaders(overrideToken),
        });
        setDetail(res);
      } catch {
        setDetail(null);
      } finally {
        setCheckingSession(false);
      }
    },
    [selfHeaders]
  );

  useEffect(() => {
    void loadMeta();
  }, [loadMeta, dataRevision]);

  useEffect(() => {
    if (selfToken) {
      void loadCurrentPerson(selfToken);
    } else {
      // Try cookie-based session silently (works on same-origin standalone browser)
      void loadCurrentPerson('');
    }
  }, [loadCurrentPerson, selfToken, dataRevision]);

  const loadAdminPins = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingPins(true);
    try {
      const res = await apiFetch<{ ok: boolean; staff: AdminPinStatusRow[] }>(
        '/api/teacher-portal/admin/pin-status'
      );
      setPinRows(res.staff);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoadingPins(false);
    }
  }, [isAdmin, toast]);

  useEffect(() => {
    if (isAdmin && showAdminPins) {
      void loadAdminPins();
    }
  }, [isAdmin, showAdminPins, loadAdminPins]);

  const handleVerifyPin = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedPin = normalizePinInput(pinInput);
    if (cleanedPin.length < 4) {
      toast('Masukkan PIN pribadi 4–8 digit angka.', 'error');
      return;
    }
    setVerifyingPin(true);
    setNeedsCodeHint(false);
    try {
      const res = await apiFetch<PersonDetailResponse & { ok: boolean; token?: string }>(
        '/api/teacher-portal/verify-pin',
        {
          method: 'POST',
          body: JSON.stringify({
            code: codeInput.trim(),
            pin: cleanedPin,
          }),
        }
      );
      if (res.token) {
        setSelfToken(res.token);
        setStoredSelfToken(res.token);
      }
      setDetail(res);
      setPinInput('');
      setStartDate(res.today);
      setEndDate(res.today);
      toast(`Selamat datang, ${res.person.name}.`, 'success');
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.toLowerCase().includes('lebih dari satu')) {
        setNeedsCodeHint(true);
      }
      toast(msg, 'error');
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleLogoutSelf = async () => {
    try {
      await apiFetch('/api/teacher-portal/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setSelfToken('');
    setStoredSelfToken('');
    setDetail(null);
    setMode('none');
    setReason('');
    setAttachmentUrl('');
    setPinInput('');
    toast('Sesi Absen Mandiri dikunci kembali.', 'info');
  };

  const handleCopyGlobalLink = async () => {
    const url = `${window.location.origin}/petugas`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast('Tautan Portal Petugas & Absen Mandiri disalin.', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      toast(`Salin manual: ${url}`, 'info');
    }
  };

  const handleQuickPresent = async () => {
    if (!detail) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        action: string;
        autoLate?: boolean;
        message: string;
      }>('/api/teacher-portal/submit', {
        method: 'POST',
        headers: selfHeaders(),
        body: JSON.stringify({ personId: detail.person.id, choice: 'Hadir' }),
      });
      toast(res.message, res.autoLate ? 'info' : 'success');
      if (res.autoLate) {
        setMode('Terlambat');
        setReason('');
      } else {
        setMode('none');
      }
      await loadCurrentPerson();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || mode === 'none') return;
    if (reason.trim().length < 3) {
      toast(`Tuliskan alasan ${mode.toLowerCase()} minimal 3 karakter.`, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/teacher-portal/submit', {
        method: 'POST',
        headers: selfHeaders(),
        body: JSON.stringify({
          personId: detail.person.id,
          choice: mode,
          reason: reason.trim(),
          startDate: mode === 'Izin' || mode === 'Sakit' ? startDate : undefined,
          endDate: mode === 'Izin' || mode === 'Sakit' ? endDate : undefined,
          attachmentUrl: mode === 'Izin' || mode === 'Sakit' ? attachmentUrl : '',
        }),
      });
      toast(res.message, 'success');
      setMode('none');
      setReason('');
      setAttachmentUrl('');
      await loadCurrentPerson();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPersonPin = async (person: AdminPinStatusRow, generateRandom: boolean) => {
    const draft = normalizePinInput(customPinDraft[person.id] ?? '');
    if (!generateRandom && draft.length < 4) {
      toast('Isi PIN 4–8 digit angka terlebih dahulu atau klik "Acak PIN".', 'error');
      return;
    }
    setBusyPinId(person.id);
    try {
      const res = await apiFetch<{ ok: boolean; name: string; code: string; pin: string; message: string }>(
        '/api/teacher-portal/admin/set-pin',
        {
          method: 'POST',
          body: JSON.stringify({
            personId: person.id,
            pin: generateRandom ? undefined : draft,
            generateRandom,
          }),
        }
      );
      setSinglePinResult({ name: res.name, code: res.code, pin: res.pin });
      setCustomPinDraft((prev) => ({ ...prev, [person.id]: '' }));
      toast(res.message, 'success');
      await loadAdminPins();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyPinId(null);
    }
  };

  const handleGenerateAllMissingPins = async () => {
    setBusyPinId('ALL');
    try {
      const res = await apiFetch<{
        ok: boolean;
        count: number;
        generated: GeneratedPinRow[];
        message: string;
      }>('/api/teacher-portal/admin/generate-missing-pins', { method: 'POST' });
      setGeneratedPins(res.generated);
      toast(res.message, res.count > 0 ? 'success' : 'info');
      await loadAdminPins();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyPinId(null);
    }
  };

  const handleDownloadPinsExcel = (rows: GeneratedPinRow[]) => {
    const data = rows.map((r) => ({
      NIP_ID: r.code,
      Nama: r.name,
      Tipe: r.type,
      Unit_Jabatan: r.className,
      PIN_Absen_Mandiri: r.pin,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 20 }, { wch: 28 }, { wch: 12 }, { wch: 22 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PIN_Absen_Mandiri');
    XLSX.writeFile(wb, `pin_absen_mandiri_guru_staf_${getTodayDateString()}.xlsx`);
  };

  const handleDownloadPinsCsv = (rows: GeneratedPinRow[]) => {
    const header = 'NIP_ID,Nama,Tipe,Unit_Jabatan,PIN_Absen_Mandiri';
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const body = rows.map((r) => [esc(r.code), esc(r.name), esc(r.type), esc(r.className), esc(r.pin)].join(','));
    const blob = new Blob([`${header}\n${body.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pin_absen_mandiri_guru_staf_${getTodayDateString()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredPinRows = useMemo(() => {
    const q = pinSearch.trim().toLowerCase();
    if (!q) return pinRows;
    return pinRows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.code.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q)
    );
  }, [pinRows, pinSearch]);

  const missingPinCount = useMemo(() => pinRows.filter((r) => !r.hasPin).length, [pinRows]);

  const todayRec = detail?.todayRecord ?? null;
  const alreadyPresent = todayRec?.status === 'Hadir' || todayRec?.status === 'Terlambat';
  const alreadyExcused = todayRec?.status === 'Izin' || todayRec?.status === 'Sakit';

  const content = (
    <div className={embedded ? 'max-w-3xl mx-auto space-y-5' : 'space-y-5'}>
      {!embedded && (
        <StaffPortalSwitcher currentPath="/guru" onNavigate={onNavigate} variant="bar" />
      )}

      {/* Rule Notice */}
      <section className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 dark:border-emerald-900/70 dark:bg-emerald-950/40">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <p className="text-xs text-emerald-900 dark:text-emerald-100 leading-relaxed">
            <strong>Absensi Mandiri Guru &amp; Staf (Dilindungi PIN)</strong> — cukup <strong>1× kedatangan per hari</strong>.
            Batas tepat waktu: <strong className="font-mono">{meta?.checkInLate ?? publicSettings.checkInLate} WIB</strong>.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums shrink-0">
          <Clock className="h-3 w-3" />
          {clockText}
        </span>
      </section>

      {/* PIN LOGIN SCREEN (NO public directory names shown!) */}
      {!detail ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 sm:p-7 dark:border-slate-800/90 dark:bg-slate-900/92 shadow-sm max-w-md mx-auto w-full space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto h-12 w-12 rounded-2xl accent-soft-bg accent-text flex items-center justify-center">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Masuk Absen Mandiri (PIN / ID)
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Daftar nama guru &amp; staf disembunyikan demi privasi agar orang lain tidak dapat mengabsenkan Anda.
            </p>
          </div>

          {checkingSession ? (
            <p className="py-6 text-center text-xs text-slate-500">Memeriksa sesi...</p>
          ) : (
            <form onSubmit={handleVerifyPin} className="space-y-4">
              <div>
                <label htmlFor="self-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  NIP / ID Staf / Username {needsCodeHint ? <span className="text-rose-600">(Wajib)</span> : <span className="text-slate-400">(Opsional bila PIN unik)</span>}
                </label>
                <input
                  id="self-code"
                  type="text"
                  autoComplete="username"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Contoh: 19850101... atau ID staf"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </div>

              <div>
                <label htmlFor="self-pin" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  PIN Pribadi (4–8 digit angka)
                </label>
                <div className="relative">
                  <input
                    id="self-pin"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={8}
                    value={pinInput}
                    onChange={(e) => setPinInput(normalizePinInput(e.target.value))}
                    placeholder="••••••"
                    className="w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 py-2.5 text-base font-mono tracking-[0.25em] dark:border-slate-700 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={verifyingPin}
                className="w-full accent-bg inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {verifyingPin ? 'Memverifikasi...' : 'Buka Absen Mandiri'}
              </button>

              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                Belum punya PIN? Hubungi Admin Madrasah untuk mendapatkan PIN pribadi Anda.
              </p>
            </form>
          )}
        </section>
      ) : (
        <>
          {/* VERIFIED TEACHER/STAFF PROFILE & TODAY STATUS */}
          <section className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/92 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {isCustomPhotoUrl(detail.person.photoUrl) ? (
                  <img
                    src={detail.person.photoUrl}
                    alt={detail.person.name}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <GenderAvatar
                    gender={detail.person.gender}
                    name={detail.person.name}
                    seed={detail.person.id}
                    className="h-14 w-14 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                    {detail.person.name}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {detail.person.type === 'tendik' ? 'Staf TU / Tendik' : 'Dewan Guru'}
                    {detail.person.subject ? ` · ${detail.person.subject}` : ''}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400 truncate">
                    {detail.person.code}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleLogoutSelf()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar / Kunci
              </button>
            </div>

            {/* Today's Status Banner */}
            <div className={`rounded-xl border p-4 ${statusStyle(todayRec?.status)}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                    Status Hari Ini · {detail.today}
                  </p>
                  <p className="text-base font-bold mt-0.5">
                    {todayRec
                      ? `${todayRec.status}${todayRec.checkInTime ? ` — pukul ${todayRec.checkInTime} WIB` : ''}`
                      : 'Belum Ada Catatan Kehadiran'}
                  </p>
                  <p className="text-xs opacity-90 mt-1">
                    {todayRec
                      ? todayRec.note || 'Presensi kedatangan sudah selesai (cukup 1× per hari).'
                      : 'Silakan tekan salah satu pilihan kehadiran di bawah ini.'}
                  </p>
                </div>
                {todayRec && <CheckCircle2 className="h-6 w-6 shrink-0 opacity-85" />}
              </div>
            </div>

            {/* 4 Quick Attendance Choice Cards */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={submitting || alreadyPresent || alreadyExcused}
                onClick={() => void handleQuickPresent()}
                className={`rounded-xl border p-4 text-left transition-all flex flex-col gap-1.5 ${
                  alreadyPresent
                    ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 opacity-80 cursor-default dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : alreadyExcused
                      ? 'border-slate-200 bg-slate-50 text-slate-400 opacity-60 cursor-not-allowed dark:border-slate-800 dark:bg-slate-900'
                      : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm active:scale-[0.99]'
                }`}
              >
                <UserCheck className="h-5 w-5" />
                <span className="text-sm font-bold leading-tight">
                  {alreadyPresent ? 'Sudah Hadir' : 'Hadir'}
                </span>
                <span className={`text-[11px] leading-snug ${alreadyPresent || alreadyExcused ? 'opacity-80' : 'text-emerald-50'}`}>
                  {alreadyPresent ? '1× kedatangan selesai' : 'Catat kedatangan sekarang'}
                </span>
              </button>

              <button
                type="button"
                disabled={submitting || alreadyExcused}
                onClick={() => {
                  setMode('Terlambat');
                  setReason(todayRec?.status === 'Terlambat' ? todayRec.note : '');
                }}
                className={`rounded-xl border p-4 text-left transition-all flex flex-col gap-1.5 ${
                  mode === 'Terlambat'
                    ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-400/40 text-amber-900 dark:bg-amber-950/50 dark:text-amber-100'
                    : alreadyExcused
                      ? 'border-slate-200 bg-slate-50 text-slate-400 opacity-60 cursor-not-allowed dark:border-slate-800 dark:bg-slate-900'
                      : 'border-amber-300 bg-amber-50/70 text-amber-900 hover:bg-amber-100/80 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
                }`}
              >
                <Clock className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <span className="text-sm font-bold leading-tight">
                  {alreadyPresent ? 'Alasan Telat' : 'Telat Datang'}
                </span>
                <span className="text-[11px] opacity-80 leading-snug">
                  {alreadyPresent ? 'Isi / ubah keterangan' : 'Hadir terlambat + alasan'}
                </span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setMode('Izin');
                  setReason('');
                  setStartDate(detail.today);
                  setEndDate(detail.today);
                  setAttachmentUrl('');
                }}
                className={`rounded-xl border p-4 text-left transition-all flex flex-col gap-1.5 ${
                  mode === 'Izin'
                    ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-400/40 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100'
                    : 'border-blue-200 bg-blue-50/60 text-blue-900 hover:bg-blue-100/80 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200'
                }`}
              >
                <FileText className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <span className="text-sm font-bold leading-tight">Izin</span>
                <span className="text-[11px] opacity-80 leading-snug">
                  Ajukan izin + tulis alasan
                </span>
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setMode('Sakit');
                  setReason('');
                  setStartDate(detail.today);
                  setEndDate(detail.today);
                  setAttachmentUrl('');
                }}
                className={`rounded-xl border p-4 text-left transition-all flex flex-col gap-1.5 ${
                  mode === 'Sakit'
                    ? 'border-sky-500 bg-sky-50 ring-2 ring-sky-400/40 text-sky-900 dark:bg-sky-950/50 dark:text-sky-100'
                    : 'border-sky-200 bg-sky-50/60 text-sky-900 hover:bg-sky-100/80 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200'
                }`}
              >
                <HeartPulse className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                <span className="text-sm font-bold leading-tight">Sakit</span>
                <span className="text-[11px] opacity-80 leading-snug">
                  Lapor sakit + lampiran opsional
                </span>
              </button>
            </div>

            {mode !== 'none' && (
              <form
                onSubmit={handleSubmitForm}
                className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    {mode === 'Terlambat'
                      ? 'Alasan Terlambat Datang'
                      : mode === 'Izin'
                        ? 'Pengajuan Izin Tidak Hadir'
                        : 'Pengajuan Keterangan Sakit'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setMode('none')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Batal
                  </button>
                </div>

                {(mode === 'Izin' || mode === 'Sakit') && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="tp-start" className="block text-[11px] font-medium mb-1">
                        Mulai Tanggal
                      </label>
                      <input
                        id="tp-start"
                        type="date"
                        required
                        value={startDate}
                        onChange={(e) => {
                          setStartDate(e.target.value);
                          if (endDate < e.target.value) setEndDate(e.target.value);
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="tp-end" className="block text-[11px] font-medium mb-1">
                        Sampai Tanggal
                      </label>
                      <input
                        id="tp-end"
                        type="date"
                        required
                        min={startDate}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_REASONS[mode].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReason(preset)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        reason === preset
                          ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div>
                  <label htmlFor="tp-reason" className="block text-[11px] font-medium mb-1">
                    Alasan / Keterangan {mode}
                  </label>
                  <textarea
                    id="tp-reason"
                    required
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Tuliskan alasan Anda..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                {(mode === 'Izin' || mode === 'Sakit') && (
                  <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900">
                    <Upload className="h-3.5 w-3.5" />
                    {attachmentUrl ? 'Foto Surat Siap Dikirim' : 'Lampirkan Foto Surat (Opsional)'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          const url = await readFileAsDataUrl(f, 3 * 1024 * 1024);
                          setAttachmentUrl(url);
                        } catch (err) {
                          toast((err as Error).message, 'error');
                        }
                      }}
                    />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full accent-bg inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {submitting
                    ? 'Menyimpan...'
                    : mode === 'Terlambat'
                      ? alreadyPresent
                        ? 'Simpan Alasan Terlambat'
                        : 'Catat Hadir (Terlambat)'
                      : `Kirim Pengajuan ${mode}`}
                </button>
              </form>
            )}
          </section>

          {/* Personal History */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <section className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm dark:border-slate-800/90 dark:bg-slate-900/92 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <CalendarDays className="h-4 w-4 accent-text" />
                <h2 className="text-sm font-semibold">Riwayat Kehadiran Saya</h2>
              </div>
              {detail.attendance.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">Belum ada riwayat kehadiran.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {detail.attendance.map((a) => (
                    <div key={a.id} className="px-4 py-2.5 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-slate-800 dark:text-slate-100">{a.date}</p>
                        <p className="text-slate-500 dark:text-slate-400 truncate">{a.note || a.method}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-semibold">{a.status}</span>
                        {a.checkInTime && (
                          <p className="font-mono text-[11px] text-slate-500">{a.checkInTime.slice(0, 5)} WIB</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm dark:border-slate-800/90 dark:bg-slate-900/92 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <FileText className="h-4 w-4 accent-text" />
                <h2 className="text-sm font-semibold">Pengajuan Izin / Sakit Saya</h2>
              </div>
              {detail.leaves.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">Belum ada pengajuan izin atau sakit.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {detail.leaves.map((l) => (
                    <div key={l.id} className="px-4 py-2.5 space-y-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {l.type} · <span className="font-mono font-normal">{l.startDate}</span>
                        </span>
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {l.status}
                        </span>
                      </div>
                      <p className="text-slate-500 dark:text-slate-400 line-clamp-2">{l.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* ADMIN-ONLY PIN MANAGEMENT */}
      {isAdmin && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden shadow-sm">
          <button
            type="button"
            onClick={() => setShowAdminPins((v) => !v)}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <KeyRound className="h-4 w-4 accent-text shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  Kelola PIN Absensi Mandiri Guru &amp; Staf (Khusus Admin)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Atur atau buat PIN pribadi 6-digit agar setiap guru &amp; staf hanya bisa mengabsen akunnya sendiri.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold accent-text whitespace-nowrap shrink-0">
              {showAdminPins ? 'Tutup' : 'Buka Panel'}
            </span>
          </button>

          {showAdminPins && (
            <div className="border-t border-slate-200 dark:border-slate-800 p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={pinSearch}
                    onChange={(e) => setPinSearch(e.target.value)}
                    placeholder="Cari nama guru / staf / NIP..."
                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={loadingPins}
                    onClick={() => void loadAdminPins()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingPins ? 'animate-spin' : ''}`} />
                    Muat Ulang
                  </button>
                  <button
                    type="button"
                    disabled={busyPinId !== null || missingPinCount === 0}
                    onClick={() => void handleGenerateAllMissingPins()}
                    className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {busyPinId === 'ALL' ? 'Membuat...' : `Buat PIN Otomatis (${missingPinCount})`}
                  </button>
                </div>
              </div>

              {singlePinResult && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    PIN baru <strong>{singlePinResult.name}</strong> ({singlePinResult.code}):{' '}
                    <span className="font-mono text-sm font-bold tracking-widest">{singlePinResult.pin}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `PIN Absen Mandiri ${singlePinResult.name} (ID: ${singlePinResult.code}): ${singlePinResult.pin}`
                      );
                      toast('PIN disalin ke papan klip.', 'success');
                    }}
                    className="rounded-md border border-emerald-400 px-2 py-1 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                  >
                    Salin
                  </button>
                </div>
              )}

              {generatedPins.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">
                      {generatedPins.length} PIN baru dibuat — simpan sekarang (ditampilkan 1× saja!)
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDownloadPinsExcel(generatedPins)}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                      >
                        <Download className="h-3 w-3" />
                        Unduh Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadPinsCsv(generatedPins)}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950"
                      >
                        <Download className="h-3 w-3" />
                        Unduh CSV
                      </button>
                    </div>
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded border border-amber-200 bg-white dark:border-amber-900 dark:bg-slate-950 divide-y divide-amber-100 dark:divide-slate-800">
                    {generatedPins.map((g) => (
                      <div key={g.id} className="px-2.5 py-1 flex items-center justify-between gap-2">
                        <span className="truncate">{g.name} <span className="text-[10px] text-slate-500">({g.code})</span></span>
                        <span className="font-mono font-bold tracking-wider">{g.pin}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {loadingPins ? (
                  <p className="p-4 text-center text-xs text-slate-500">Memuat daftar status PIN...</p>
                ) : filteredPinRows.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-500">Tidak ada data guru/staf.</p>
                ) : (
                  filteredPinRows.map((row) => (
                    <div key={row.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{row.name}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono">{row.code}</span> · {row.type === 'tendik' ? 'Staf TU' : 'Guru'} ·{' '}
                          <span className={row.hasPin ? 'text-emerald-600 font-semibold' : 'text-amber-600 font-medium'}>
                            {row.hasPin ? 'PIN Aktif' : 'Belum Ada PIN'}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={8}
                          value={customPinDraft[row.id] ?? ''}
                          onChange={(e) =>
                            setCustomPinDraft((prev) => ({
                              ...prev,
                              [row.id]: normalizePinInput(e.target.value),
                            }))
                          }
                          placeholder="4–8 digit"
                          className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          disabled={busyPinId !== null}
                          onClick={() => void handleSetPersonPin(row, false)}
                          className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          disabled={busyPinId !== null}
                          onClick={() => void handleSetPersonPin(row, true)}
                          className="rounded-md bg-teal-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                        >
                          Acak
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/88 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/88">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {publicSettings.assets.logoUrl ? (
              <img
                src={publicSettings.assets.logoUrl}
                alt={`Logo ${publicSettings.schoolName}`}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0"
              />
            ) : null}
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight truncate">Absensi Mandiri Guru &amp; Staf</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {publicSettings.schoolName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="outline" onToast={toast} />
            <button
              type="button"
              onClick={() => void handleCopyGlobalLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copiedLink ? 'Tersalin' : 'Salin Link'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-3xl w-full px-4 sm:px-6 py-5 sm:py-7">
        {content}
      </main>
    </div>
  );
}
