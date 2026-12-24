import {
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  LogOut,
  MessageCircleHeart,
  MessageSquarePlus,
  QrCode,
  Send,
  Star,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, readFileAsDataUrl } from '../lib/api';
import { isCustomPhotoUrl } from '../lib/photoUtils';
import { buildMonthlyStudentChartData } from '../shared/monitoring';
import { buildWaMeUrl, formatClockTime, formatDateTimeInTimeZone, getTodayDateString } from '../shared/rules';
import type {
  AttendanceRecord,
  FeedbackEntry,
  FinanceInquiry,
  LeaveRequest,
  LeaveType,
  SessionInfo,
} from '../shared/types';
import { GenderAvatar } from './GenderAvatar';
import { usePortal } from './PortalContext';
import { PWAInstallButton } from './PWAInstallButton';
import { QrLoginScanner } from './QrLoginScanner';

interface ParentDataResponse {
  student: {
    id: string;
    code: string;
    name: string;
    gender: 'L' | 'P';
    className: string;
    parentName: string;
    homeroomTeacher: string;
    homeroomPhone: string;
    photoUrl: string;
    qrValue: string;
  };
  todayRecord: AttendanceRecord | null;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  homeroomWaUrl: string;
  counselorName?: string;
  counselorPhone?: string;
  counselorLevel?: string;
  counselorLevelLabel?: string;
  counselorWaUrl?: string;
  counselorList?: Array<{
    level: string;
    label: string;
    name: string;
    phone: string;
    effectiveName: string;
    effectivePhone: string;
  }>;
  treasurerName?: string;
  treasurerPhone?: string;
  treasurerLevel?: string;
  treasurerLevelLabel?: string;
  treasurerNote?: string;
  treasurerWaUrl?: string;
  treasurerList?: Array<{
    level: string;
    label: string;
    name: string;
    phone: string;
    effectiveName: string;
    effectivePhone: string;
  }>;
  financeInquiries?: FinanceInquiry[];
  feedback?: FeedbackEntry[];
}

export function ParentPortal({ onNavigate: _onNavigate }: { onNavigate: (path: string) => void }) {
  const { publicSettings, session, applySession, logout, toast, dataRevision } = usePortal();
  const [loginMode, setLoginMode] = useState<'nisn' | 'qr'>('nisn');
  const [nisn, setNisn] = useState('');
  const [qrValue, setQrValue] = useState('');
  const [phone, setPhone] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [data, setData] = useState<ParentDataResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const [leaveForm, setLeaveForm] = useState({
    type: 'Sakit' as LeaveType,
    startDate: getTodayDateString(),
    endDate: getTodayDateString(),
    reason: '',
    attachmentUrl: '',
  });
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [rightTab, setRightTab] = useState<'izin' | 'bp' | 'keuangan' | 'saran'>('izin');
  const [bpLevel, setBpLevel] = useState('');
  const [bpTopic, setBpTopic] = useState('Konseling Akademik');
  const [bpMessage, setBpMessage] = useState('');
  const [submittingBp, setSubmittingBp] = useState(false);
  const [bpLastWaUrl, setBpLastWaUrl] = useState('');

  const [finLevel, setFinLevel] = useState('');
  const [finTopic, setFinTopic] = useState('Cek Tagihan / SPP');
  const [finMessage, setFinMessage] = useState('');
  const [submittingFin, setSubmittingFin] = useState(false);
  const [finLastWaUrl, setFinLastWaUrl] = useState('');
  const [finReplyDrafts, setFinReplyDrafts] = useState<Record<string, string>>({});
  const [finReplyingId, setFinReplyingId] = useState<string | null>(null);

  const [fbRating, setFbRating] = useState(5);
  const [fbMessage, setFbMessage] = useState('');
  const [submittingFb, setSubmittingFb] = useState(false);

  const [clockText, setClockText] = useState(() => formatClockTime(new Date(), publicSettings.timeZone));
  useEffect(() => {
    setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    const timer = window.setInterval(() => {
      setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [publicSettings.timeZone]);

  const isParentAuth = session?.role === 'orang_tua';

  const loadChildData = useCallback(async () => {
    if (!isParentAuth) return;
    setLoadingData(true);
    try {
      const res = await apiFetch<ParentDataResponse>('/api/parent/me');
      setData(res);
      setBpLevel((prev) => prev || res.counselorLevel || '');
      setFinLevel((prev) => prev || res.treasurerLevel || '');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setLoadingData(false);
    }
  }, [isParentAuth, toast]);

  useEffect(() => {
    void loadChildData();
  }, [loadChildData, dataRevision]);

  const monthlyChartData = useMemo(
    () =>
      data
        ? buildMonthlyStudentChartData(
            data.attendance,
            getTodayDateString(new Date(), publicSettings.timeZone),
            6,
            publicSettings.lessonSessions
          )
        : [],
    [data, publicSettings.timeZone, publicSettings.lessonSessions]
  );

  const monthlyTotals = useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let izinSakit = 0;
    let alpha = 0;
    for (const m of monthlyChartData) {
      hadir += m.Hadir;
      terlambat += m.Terlambat;
      izinSakit += m['Izin/Sakit'];
      alpha += m.Alpha;
    }
    return { hadir, terlambat, izinSakit, alpha };
  }, [monthlyChartData]);

  const leaveStatusCounts = useMemo(() => {
    const out = { menunggu: 0, disetujui: 0, ditolak: 0 };
    if (!data) return out;
    for (const l of data.leaves) {
      if (l.status === 'Disetujui') out.disetujui++;
      else if (l.status === 'Ditolak') out.ditolak++;
      else out.menunggu++;
    }
    return out;
  }, [data]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (loginMode === 'qr' && !qrValue.trim()) {
      setLoginError('Pindai atau masukkan kode QR kartu siswa terlebih dahulu.');
      return;
    }
    setLoginBusy(true);
    try {
      const payload =
        loginMode === 'qr'
          ? { qrValue: qrValue.trim(), phone: phone.trim() }
          : { nisn: nisn.trim(), phone: phone.trim() };
      const res = await apiFetch<{ session: SessionInfo; token: string }>('/api/auth/parent-login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await applySession(res.session, res.token);
      toast(`Selamat datang, ${res.session.name}.`, 'success');
    } catch (err) {
      setLoginError((err as Error).message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLeaveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingLeave(true);
    try {
      await apiFetch('/api/parent/leaves', {
        method: 'POST',
        body: JSON.stringify(leaveForm),
      });
      toast('Pengajuan izin/sakit berhasil dikirim ke sekolah.', 'success');
      setLeaveForm({
        type: 'Sakit',
        startDate: getTodayDateString(),
        endDate: getTodayDateString(),
        reason: '',
        attachmentUrl: '',
      });
      await loadChildData();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleBpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingBp(true);
    try {
      const res = await apiFetch<{ ok: boolean; waMeUrl?: string; counselorName?: string }>(
        '/api/parent/bp-report',
        {
          method: 'POST',
          body: JSON.stringify({
            topic: bpTopic,
            message: bpMessage.trim(),
            counselorLevel: bpLevel || data?.counselorLevel || '',
          }),
        }
      );
      setBpMessage('');
      setBpLastWaUrl(res.waMeUrl ?? '');
      toast(
        res.waMeUrl
          ? 'Pesan dicatat di madrasah. Silakan klik tombol WhatsApp BP-BK untuk langsung terhubung.'
          : `Laporan/konseling berhasil dikirim ke ${res.counselorName || 'Guru BP-BK'}.`,
        'success'
      );
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmittingBp(false);
    }
  };

  const handleFinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (finMessage.trim().length < 5) {
      toast('Tuliskan pesan keuangan minimal 5 karakter.', 'error');
      return;
    }
    setSubmittingFin(true);
    try {
      const res = await apiFetch<{ ok: boolean; waMeUrl?: string; treasurerName?: string }>(
        '/api/parent/finance-inquiries',
        {
          method: 'POST',
          body: JSON.stringify({
            topic: finTopic,
            message: finMessage.trim(),
            treasurerLevel: finLevel || data?.treasurerLevel || '',
          }),
        }
      );
      setFinMessage('');
      setFinLastWaUrl(res.waMeUrl ?? '');
      toast(
        res.waMeUrl
          ? 'Pesan keuangan terkirim ke Bendahara. Anda juga bisa lanjut ke WhatsApp Bendahara.'
          : `Pesan keuangan berhasil dikirim ke ${res.treasurerName || 'Bendahara'}.`,
        'success'
      );
      await loadChildData();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmittingFin(false);
    }
  };

  const handleFinReply = async (inquiryId: string) => {
    const draft = (finReplyDrafts[inquiryId] ?? '').trim();
    if (draft.length < 2) {
      toast('Tuliskan balasan terlebih dahulu.', 'error');
      return;
    }
    setFinReplyingId(inquiryId);
    try {
      const res = await apiFetch<{ ok: boolean; waMeUrl?: string }>(
        `/api/parent/finance-inquiries/${inquiryId}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({ message: draft }),
        }
      );
      setFinReplyDrafts((prev) => ({ ...prev, [inquiryId]: '' }));
      if (res.waMeUrl) setFinLastWaUrl(res.waMeUrl);
      toast('Balasan terkirim ke Bendahara.', 'success');
      await loadChildData();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setFinReplyingId(null);
    }
  };

  const handleFeedbackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (fbMessage.trim().length < 5) {
      toast('Tuliskan saran minimal 5 karakter.', 'error');
      return;
    }
    setSubmittingFb(true);
    try {
      await apiFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          rating: fbRating,
          category: 'fitur',
          message: fbMessage.trim(),
        }),
      });
      setFbMessage('');
      setFbRating(5);
      toast('Terima kasih! Saran Anda sangat berharga bagi madrasah.', 'success');
      await loadChildData();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmittingFb(false);
    }
  };

  if (!isParentAuth) {
    return (
      <div className="min-h-screen flex flex-col justify-center items-center px-4 py-10">
        <div className="w-full max-w-md space-y-6">
          <div className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-7 shadow-lg dark:border-slate-800/90 dark:bg-slate-900/92 space-y-5">
            <div className="flex items-center gap-3">
              {publicSettings.assets.logoUrl && (
                <img
                  src={publicSettings.assets.logoUrl}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-xl object-contain p-0.5 border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                />
              )}
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{publicSettings.schoolName}</p>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">Portal Orang Tua / Wali</h1>
              </div>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Masuk dengan <strong>NISN</strong> atau <strong>Scan QR Kartu Siswa</strong> bersama <strong>Nomor WhatsApp terdaftar</strong> untuk melihat kehadiran ananda dan mengirim surat izin.
            </p>

            <div
              className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
              role="tablist"
              aria-label="Pilih cara masuk orang tua"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'nisn'}
                onClick={() => {
                  setLoginMode('nisn');
                  setLoginError('');
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-all ${
                  loginMode === 'nisn'
                    ? 'bg-white text-teal-800 shadow-sm dark:bg-slate-900 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>NISN &amp; WA</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'qr'}
                onClick={() => {
                  setLoginMode('qr');
                  setLoginError('');
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-all ${
                  loginMode === 'qr'
                    ? 'bg-white text-teal-800 shadow-sm dark:bg-slate-900 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                <QrCode className="h-3.5 w-3.5 shrink-0" />
                <span>Scan QR Kartu</span>
              </button>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              {loginMode === 'nisn' ? (
                <div>
                  <label htmlFor="parent-nisn" className="block text-xs font-medium mb-1">NISN Siswa</label>
                  <input
                    id="parent-nisn"
                    required
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="Contoh: 0084512001"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              ) : qrValue ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 flex items-center justify-between gap-2 dark:border-emerald-800 dark:bg-emerald-950/50">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-200">QR Kartu Siswa terbaca</p>
                      <p className="font-mono text-xs font-bold text-emerald-950 dark:text-emerald-100 truncate">{qrValue}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQrValue('');
                      setLoginError('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-200 shrink-0"
                  >
                    <X className="h-3 w-3" />
                    Ganti
                  </button>
                </div>
              ) : (
                <QrLoginScanner
                  busy={loginBusy}
                  onDetected={(decoded) => {
                    setQrValue(decoded.trim());
                    setLoginError('');
                    toast('QR kartu siswa berhasil terbaca. Masukkan nomor WhatsApp terdaftar.', 'success');
                  }}
                  hint="Pindai QR pada kartu pelajar ananda, atau unggah foto kartunya."
                  manualLabel="Atau ketik kode QR pada kartu siswa"
                  manualPlaceholder="Contoh: SIS-0084512001"
                  manualButtonLabel="Gunakan"
                />
              )}

              <div>
                <label htmlFor="parent-phone" className="block text-xs font-medium mb-1">Nomor WhatsApp Terdaftar</label>
                <input
                  id="parent-phone"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Contoh: 081223344501"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              {loginError && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200">
                  {loginError}
                </div>
              )}
              <button
                type="submit"
                disabled={loginBusy || (loginMode === 'qr' && !qrValue)}
                className="w-full accent-bg rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                {loginBusy ? 'Memverifikasi...' : 'Cek Kehadiran Ananda'}
              </button>
            </form>
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Akses lebih cepat dari layar HP:</span>
              <PWAInstallButton variant="outline" compactOnMobile={false} label="Instal Aplikasi" onToast={toast} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/88 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/88">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
          <span className="font-bold text-sm sm:text-base truncate">{publicSettings.schoolName} — Portal Wali</span>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
              <Clock className="h-3.5 w-3.5 accent-text shrink-0" />
              {clockText}
            </span>
            <PWAInstallButton variant="outline" onToast={toast} />
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {loadingData && !data ? (
          <p className="text-sm text-slate-500">Memuat data kehadiran anak...</p>
        ) : data ? (
          <>
            {/* Child Summary Card */}
            <section className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-6 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-center gap-4 min-w-0">
                {isCustomPhotoUrl(data.student.photoUrl) ? (
                  <img
                    src={data.student.photoUrl}
                    alt={data.student.name}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <GenderAvatar
                    gender={data.student.gender}
                    name={data.student.name}
                    seed={data.student.id}
                    className="h-16 w-16 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h1 className="text-xl font-bold truncate">{data.student.name}</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    NISN <span className="font-mono">{data.student.code}</span> · Kelas {data.student.className}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    Status hari ini:{' '}
                    <strong className={data.todayRecord ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {data.todayRecord
                        ? `${data.todayRecord.status}${data.todayRecord.checkInTime ? ` (${data.todayRecord.checkInTime})` : ''}`
                        : 'Belum tercatat'}
                    </strong>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {data.homeroomWaUrl && (
                  <a
                    href={data.homeroomWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="accent-bg inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap"
                  >
                    Wali Kelas (WA)
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                {data.counselorWaUrl ? (
                  <a
                    href={data.counselorWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 whitespace-nowrap"
                  >
                    <MessageCircleHeart className="h-3.5 w-3.5" />
                    Guru BP-BK (WA)
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRightTab('bp')}
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 whitespace-nowrap"
                  >
                    <MessageCircleHeart className="h-3.5 w-3.5" />
                    Konseling BP-BK
                  </button>
                )}
                {data.treasurerWaUrl ? (
                  <a
                    href={data.treasurerWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    {data.treasurerLevel && ['X', 'XI', 'XII'].includes(data.treasurerLevel)
                      ? `Bendahara ${data.treasurerLevel} (WA)`
                      : 'Bendahara (WA)'}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRightTab('keuangan')}
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 whitespace-nowrap"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Keuangan
                  </button>
                )}
              </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Attendance Chart + History */}
              <div className="lg:col-span-7 space-y-5">
                <section className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold">Grafik Kehadiran Bulanan</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Ringkasan 6 bulan terakhir (izin/sakit sebagian sesi tetap terhitung hadir).
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-2 text-center">
                      <p className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300">Hadir</p>
                      <p className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {monthlyTotals.hadir}
                      </p>
                    </div>
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-2.5 py-2 text-center">
                      <p className="text-[10px] font-medium text-amber-800 dark:text-amber-300">Terlambat</p>
                      <p className="font-mono text-base font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                        {monthlyTotals.terlambat}
                      </p>
                    </div>
                    <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 px-2.5 py-2 text-center">
                      <p className="text-[10px] font-medium text-blue-800 dark:text-blue-300">Izin/Sakit</p>
                      <p className="font-mono text-base font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                        {monthlyTotals.izinSakit}
                      </p>
                    </div>
                    <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 px-2.5 py-2 text-center">
                      <p className="text-[10px] font-medium text-rose-800 dark:text-rose-300">Alpha</p>
                      <p className="font-mono text-base font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                        {monthlyTotals.alpha}
                      </p>
                    </div>
                  </div>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyChartData} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip
                          cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                          contentStyle={{
                            backgroundColor: '#0f172a',
                            border: 'none',
                            borderRadius: '8px',
                            color: '#f8fafc',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="Hadir" fill="#0f766e" stackId="m" maxBarSize={32} />
                        <Bar dataKey="Terlambat" fill="#d97706" stackId="m" maxBarSize={32} />
                        <Bar dataKey="Izin/Sakit" fill="#2563eb" stackId="m" maxBarSize={32} />
                        <Bar dataKey="Alpha" fill="#e11d48" stackId="m" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                    <h2 className="text-base font-semibold">Riwayat Kehadiran</h2>
                  </div>
                  {data.attendance.length === 0 ? (
                    <p className="p-8 text-center text-sm text-slate-500">Belum ada riwayat kehadiran.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                      {data.attendance.map((a) => (
                        <div key={a.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                          <div>
                            <p className="font-mono text-xs font-semibold">{a.date}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">{a.note || a.method}</p>
                          </div>
                          <div className="text-right">
                            <p
                              className={`text-xs font-semibold ${
                                a.status === 'Hadir' || a.status === 'Pulang'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : a.status === 'Terlambat'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : a.status === 'Alpha'
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : 'text-blue-700 dark:text-blue-400'
                              }`}
                            >
                              {a.status}
                            </p>
                            <p className="font-mono text-xs text-slate-500">
                              {a.checkInTime || '—'} {a.checkOutTime ? `→ ${a.checkOutTime}` : ''}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Right Panel: Izin/Sakit OR Konseling BP-BK */}
              <section className="lg:col-span-5 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92 space-y-4">
                <div className="grid grid-cols-4 w-full p-1 rounded-lg bg-slate-100 dark:bg-slate-800 gap-1" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'izin'}
                    onClick={() => setRightTab('izin')}
                    className={`py-1.5 px-1 text-[10.5px] sm:text-xs font-semibold rounded-md transition-colors truncate ${
                      rightTab === 'izin'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Izin/Sakit
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'bp'}
                    onClick={() => setRightTab('bp')}
                    className={`py-1.5 px-1 text-[10.5px] sm:text-xs font-semibold rounded-md transition-colors truncate ${
                      rightTab === 'bp'
                        ? 'bg-white text-indigo-800 shadow-sm dark:bg-slate-900 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    BP-BK
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'keuangan'}
                    onClick={() => setRightTab('keuangan')}
                    className={`py-1.5 px-1 text-[10.5px] sm:text-xs font-semibold rounded-md transition-colors truncate ${
                      rightTab === 'keuangan'
                        ? 'bg-white text-emerald-800 shadow-sm dark:bg-slate-900 dark:text-emerald-300'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Bendahara
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={rightTab === 'saran'}
                    onClick={() => setRightTab('saran')}
                    className={`py-1.5 px-1 text-[10.5px] sm:text-xs font-semibold rounded-md transition-colors truncate ${
                      rightTab === 'saran'
                        ? 'bg-white text-amber-800 shadow-sm dark:bg-slate-900 dark:text-amber-300'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Saran
                  </button>
                </div>

                {rightTab === 'izin' ? (
                <>
                <form onSubmit={handleLeaveSubmit} className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Jenis pengajuan"
                      value={leaveForm.type}
                      onChange={(e) => setLeaveForm({ ...leaveForm, type: e.target.value as LeaveType })}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="Sakit">Sakit</option>
                      <option value="Izin">Izin</option>
                    </select>
                    <input
                      type="date"
                      aria-label="Tanggal mulai"
                      required
                      value={leaveForm.startDate}
                      onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      type="date"
                      aria-label="Tanggal selesai"
                      required
                      value={leaveForm.endDate}
                      onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={leaveForm.reason}
                    onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                    placeholder="Jelaskan kondisi sakit atau alasan izin..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                  <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:border-slate-700">
                    <Upload className="h-3.5 w-3.5" />
                    {leaveForm.attachmentUrl ? 'Lampiran Surat Siap' : 'Lampirkan Surat Dokter'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          const url = await readFileAsDataUrl(f, 3 * 1024 * 1024);
                          setLeaveForm((prev) => ({ ...prev, attachmentUrl: url }));
                        } catch (err) {
                          toast((err as Error).message, 'error');
                        }
                      }}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submittingLeave}
                    className="w-full accent-bg inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" />
                    {submittingLeave ? 'Mengirim...' : 'Kirim Pengajuan'}
                  </button>
                </form>

                {data.leaves.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Status Surat Izin / Sakit ({data.leaves.length})
                      </p>
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Menunggu {leaveStatusCounts.menunggu}
                        </span>
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Disetujui {leaveStatusCounts.disetujui}
                        </span>
                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                          Ditolak {leaveStatusCounts.ditolak}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                      {data.leaves.map((l) => {
                        const badgeClass =
                          l.status === 'Disetujui'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : l.status === 'Ditolak'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                        return (
                          <div
                            key={l.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs space-y-1 dark:border-slate-800 dark:bg-slate-950/40"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {l.type} · <span className="font-mono font-normal">{l.startDate}{l.endDate && l.endDate !== l.startDate ? ` → ${l.endDate}` : ''}</span>
                              </span>
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${badgeClass}`}>
                                {l.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                              {l.reason}
                            </p>
                            {l.reviewNote && (
                              <p className="text-[11px] text-slate-500 italic border-t border-slate-200/70 dark:border-slate-800 pt-1">
                                Catatan verifikasi: {l.reviewNote}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                </>
                ) : rightTab === 'bp' ? (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200 space-y-1">
                      <p className="font-semibold">
                        {data.counselorList?.find((c) => c.level === bpLevel)?.effectiveName ||
                          data.counselorName ||
                          'Guru BP / BK MA Baitulhikmah'}
                      </p>
                      <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                        {data.counselorList?.find((c) => c.level === bpLevel)?.label ||
                          data.counselorLevelLabel ||
                          `Sesuai kelas ${data.student.className}`}
                      </p>
                      <p className="opacity-85">
                        Ruang konsultasi, saran perkembangan ananda, atau permohonan jadwal bertemu dengan guru BP-BK secara langsung &amp; tertutup.
                      </p>
                    </div>
                    <form onSubmit={handleBpSubmit} className="space-y-3">
                      {data.counselorList && data.counselorList.length > 0 && (
                        <div>
                          <label htmlFor="bp-level" className="block text-xs font-medium mb-1">
                            Tujuan Guru BP-BK (Otomatis Sesuai Tingkat)
                          </label>
                          <select
                            id="bp-level"
                            value={bpLevel || data.counselorLevel || data.counselorList[0].level}
                            onChange={(e) => {
                              setBpLevel(e.target.value);
                              setBpLastWaUrl('');
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            {data.counselorList.map((c) => (
                              <option key={c.level} value={c.level}>
                                {c.label} — {c.effectiveName}
                                {c.effectivePhone ? ` (${c.effectivePhone})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label htmlFor="bp-topic" className="block text-xs font-medium mb-1">Topik Laporan / Konseling</label>
                        <select
                          id="bp-topic"
                          value={bpTopic}
                          onChange={(e) => setBpTopic(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="Konseling Akademik">Konseling Akademik &amp; Belajar</option>
                          <option value="Perkembangan & Sikap">Perkembangan, Sikap &amp; Disiplin</option>
                          <option value="Saran & Masukan">Saran &amp; Masukan Orang Tua</option>
                          <option value="Jadwal Bertemu BP-BK">Permohonan Jadwal Bertemu Guru BP-BK</option>
                          <option value="Lainnya (Rahasia)">Lainnya (Pribadi / Rahasia)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="bp-message" className="block text-xs font-medium mb-1">Isi Pesan / Saran</label>
                        <textarea
                          id="bp-message"
                          required
                          rows={4}
                          value={bpMessage}
                          onChange={(e) => setBpMessage(e.target.value)}
                          placeholder="Tuliskan hal yang ingin dikonsultasikan atau disampaikan kepada Guru BP-BK..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingBp}
                        className="w-full rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                      >
                        <MessageCircleHeart className="h-4 w-4" />
                        {submittingBp ? 'Mengirim...' : 'Kirim ke Guru BP-BK'}
                      </button>
                    </form>
                    {bpLastWaUrl && (
                      <a
                        href={bpLastWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                      >
                        Lanjutkan ke WhatsApp Guru BP-BK
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ) : rightTab === 'keuangan' ? (
                  (() => {
                    const selectedTreasurer = data.treasurerList?.find((t) => t.level === finLevel);
                    const activeFinName =
                      selectedTreasurer?.effectiveName || data.treasurerName || 'Bendahara MA Baitulhikmah';
                    const activeFinLabel =
                      selectedTreasurer?.label ||
                      data.treasurerLevelLabel ||
                      `Sesuai kelas ${data.student.className}`;
                    const activeFinPhone = selectedTreasurer?.effectivePhone || data.treasurerPhone || '';
                    const activeFinWaUrl = activeFinPhone
                      ? buildWaMeUrl(
                          activeFinPhone,
                          `Assalamualaikum ${activeFinName}, saya wali murid dari ${data.student.name} (NISN: ${data.student.code}, Kelas: ${data.student.className}). Saya ingin menanyakan / mengonfirmasi perihal keuangan ananda.`
                        )
                      : '';
                    return (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 space-y-1.5">
                      <p className="font-semibold flex items-center gap-1.5">
                        <Wallet className="h-3.5 w-3.5 shrink-0" />
                        {activeFinName}
                      </p>
                      <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        {activeFinLabel}
                      </p>
                      {activeFinPhone && (
                        <p className="text-[11px] font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                          WA: {activeFinPhone}
                        </p>
                      )}
                      {data.treasurerNote && (
                        <p className="text-[11px] opacity-90">{data.treasurerNote}</p>
                      )}
                      <p className="opacity-85">
                        Tanyakan tagihan, konfirmasi pembayaran, atau pengajuan keringanan biaya sekolah ananda langsung di sini atau via WhatsApp Bendahara.
                      </p>
                      {activeFinWaUrl && (
                        <a
                          href={activeFinWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                        >
                          Chat WA {activeFinName}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    <form onSubmit={handleFinSubmit} className="space-y-3">
                      {data.treasurerList && data.treasurerList.length > 0 && (
                        <div>
                          <label htmlFor="fin-level" className="block text-xs font-medium mb-1">
                            Tujuan Bendahara (Otomatis Sesuai Tingkat)
                          </label>
                          <select
                            id="fin-level"
                            value={finLevel || data.treasurerLevel || data.treasurerList[0].level}
                            onChange={(e) => {
                              setFinLevel(e.target.value);
                              setFinLastWaUrl('');
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            {data.treasurerList.map((t) => (
                              <option key={t.level} value={t.level}>
                                {t.label} — {t.effectiveName}
                                {t.effectivePhone ? ` (${t.effectivePhone})` : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label htmlFor="fin-topic" className="block text-xs font-medium mb-1">
                          Perihal Keuangan
                        </label>
                        <select
                          id="fin-topic"
                          value={finTopic}
                          onChange={(e) => setFinTopic(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="Cek Tagihan / SPP">Cek Tagihan / SPP</option>
                          <option value="Konfirmasi Pembayaran">Konfirmasi Pembayaran</option>
                          <option value="Pengajuan Keringanan / Cicilan">Pengajuan Keringanan / Cicilan</option>
                          <option value="Beasiswa / PIP / KIP">Informasi Beasiswa / PIP / KIP</option>
                          <option value="Lainnya (Keuangan)">Lainnya (Masalah Keuangan Anak)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="fin-message" className="block text-xs font-medium mb-1">
                          Pesan untuk Bendahara
                        </label>
                        <textarea
                          id="fin-message"
                          required
                          rows={3}
                          value={finMessage}
                          onChange={(e) => setFinMessage(e.target.value)}
                          placeholder="Contoh: Mohon info tagihan SPP bulan ini atas nama ananda..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingFin}
                        className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                      >
                        <Wallet className="h-4 w-4" />
                        {submittingFin ? 'Mengirim...' : 'Kirim ke Bendahara'}
                      </button>
                    </form>

                    {finLastWaUrl && (
                      <a
                        href={finLastWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                      >
                        Lanjutkan ke WhatsApp Bendahara
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}

                    {data.financeInquiries && data.financeInquiries.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 max-h-72 overflow-y-auto">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Percakapan Anda dengan Bendahara
                        </p>
                        {data.financeInquiries.map((inq) => (
                          <div
                            key={inq.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 dark:text-white block truncate">
                                  {inq.topic}
                                </span>
                                {inq.treasurerName && (
                                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block truncate">
                                    Bendahara: {inq.treasurerName}
                                    {inq.treasurerLevel ? ` (Tingkat ${inq.treasurerLevel})` : ''}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  inq.status === 'Selesai'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                                    : inq.status === 'Diproses'
                                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                                }`}
                              >
                                {inq.status}
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              {inq.messages.map((m) => {
                                const fromBendahara = m.senderRole === 'bendahara';
                                return (
                                  <div
                                    key={m.id}
                                    className={`rounded-lg px-2.5 py-1.5 ${
                                      fromBendahara
                                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-950 dark:bg-emerald-950/50 dark:border-emerald-900 dark:text-emerald-100'
                                        : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                                    }`}
                                  >
                                    <p className="text-[10px] font-semibold opacity-80 flex items-center gap-1">
                                      {fromBendahara ? (
                                        <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                                      ) : (
                                        <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                                      )}
                                      {fromBendahara ? m.senderName : 'Anda'}
                                    </p>
                                    <p className="whitespace-pre-wrap leading-snug mt-0.5">{m.text}</p>
                                    <p className="text-[9px] text-slate-400 mt-0.5 font-mono">
                                      {formatDateTimeInTimeZone(m.createdAt, publicSettings.timeZone)}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="flex gap-1.5 pt-1">
                              <input
                                type="text"
                                value={finReplyDrafts[inq.id] ?? ''}
                                onChange={(e) =>
                                  setFinReplyDrafts((prev) => ({ ...prev, [inq.id]: e.target.value }))
                                }
                                placeholder="Balas pesan..."
                                className="flex-1 min-w-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                disabled={finReplyingId === inq.id}
                                onClick={() => void handleFinReply(inq.id)}
                                className="shrink-0 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60"
                              >
                                {finReplyingId === inq.id ? '...' : 'Balas'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                    );
                  })()
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200 space-y-1">
                      <p className="font-semibold flex items-center gap-1.5">
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        Bantu Sempurnakan Aplikasi
                      </p>
                      <p className="opacity-90">
                        Beri penilaian dan tulis saran Bapak/Ibu agar aplikasi kehadiran ini semakin mudah &amp; nyaman digunakan.
                      </p>
                    </div>
                    <form onSubmit={handleFeedbackSubmit} className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium">Penilaian Aplikasi</span>
                        <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Penilaian bintang">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              aria-label={`Nilai ${star} bintang`}
                              onClick={() => setFbRating(star)}
                              className="p-0.5"
                            >
                              <Star
                                className={`h-5 w-5 ${
                                  star <= fbRating
                                    ? 'fill-amber-400 text-amber-500'
                                    : 'text-slate-300 dark:text-slate-600'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="parent-fb-message" className="block text-xs font-medium mb-1">
                          Saran Perubahan &amp; Kemajuan Aplikasi
                        </label>
                        <textarea
                          id="parent-fb-message"
                          required
                          rows={3}
                          value={fbMessage}
                          onChange={(e) => setFbMessage(e.target.value)}
                          placeholder="Tuliskan usulan perubahan atau kemajuan yang diharapkan pada aplikasi..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingFb}
                        className="w-full rounded-lg bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
                      >
                        <Send className="h-4 w-4" />
                        {submittingFb ? 'Mengirim...' : 'Kirim Saran ke Madrasah'}
                      </button>
                    </form>

                    {data.feedback && data.feedback.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 max-h-52 overflow-y-auto">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Riwayat Saran Anda
                        </p>
                        {data.feedback.map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-amber-600 font-semibold font-mono">{item.rating}/5 ★</span>
                              <span className="font-semibold text-slate-700 dark:text-slate-300">{item.status}</span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-200">{item.message}</p>
                            <p className="text-[10px] text-slate-400">
                              {formatDateTimeInTimeZone(item.createdAt, publicSettings.timeZone)}
                            </p>
                            {item.adminNote && (
                              <p className="rounded bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[11px] text-emerald-800 dark:text-emerald-200">
                                <strong>Admin:</strong> {item.adminNote}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
