import { Html5Qrcode } from 'html5-qrcode';
import {
  CalendarDays,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Keyboard,
  Maximize2,
  MessageSquare,
  Minimize2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { isNetworkOrServerUnavailable } from '../lib/offlineCache';
import { triggerQrFeedback } from '../lib/qrSound';
import {
  formatEffectiveDaysSummary,
  getDayCalendarStatus,
} from '../shared/calendar';
import {
  buildDailyShareSummaryText,
  detectActiveLessonSession,
} from '../shared/monitoring';
import {
  buildWaMeUrl,
  DEFAULT_QR_VOICE_TEMPLATES,
  formatClockTime,
  getCurrentTimeString,
  getLessonSessionLabel,
  getLessonSessionMetaList,
  getLessonSessionShortLabel,
  getTimeZoneShortLabel,
  getTodayDateString,
  normalizePhoneWA,
  parseLessonSession,
  resolveDailyAttendance,
  sanitizeLessonSessions,
} from '../shared/rules';
import type {
  AttendanceRecord,
  LessonSessionId,
  PersonRecord,
  QrVoiceGender,
  QrVoiceLanguage,
} from '../shared/types';
import { usePortal } from './PortalContext';

interface ScanResponse {
  action: 'check_in' | 'check_out' | 'already_done';
  message: string;
  record: AttendanceRecord;
  person: PersonRecord;
  wa?: { waMeUrl?: string; status?: string } | null;
}

export function ScanView() {
  const {
    people,
    attendance,
    classes,
    session,
    staffSettings,
    publicSettings,
    toast,
    refreshBootstrap,
    queueOfflineScan,
    pendingQueueCount,
    flushOfflineQueue,
  } = usePortal();
  const settings = staffSettings ?? publicSettings;
  const lessonSessions = useMemo(
    () => sanitizeLessonSessions(settings.lessonSessions),
    [settings.lessonSessions]
  );
  const [manualCode, setManualCode] = useState('');
  const [autoSession, setAutoSession] = useState(true);
  const [sessionSlot, setSessionSlot] = useState<LessonSessionId>(() =>
    detectActiveLessonSession(
      getCurrentTimeString(new Date(), settings.timeZone).slice(0, 5),
      sanitizeLessonSessions(settings.lessonSessions)
    )
  );
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [subject, setSubject] = useState(() => session?.subject ?? '');
  const [localMuted, setLocalMuted] = useState(false);
  const [voiceLangOverride, setVoiceLangOverride] = useState<QrVoiceLanguage | ''>('');
  const [voiceGenderOverride, setVoiceGenderOverride] = useState<QrVoiceGender | ''>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<ScanResponse | null>(null);
  const [kioskMode, setKioskMode] = useState(false);
  const [clockText, setClockText] = useState(() =>
    formatClockTime(new Date(), settings.timeZone)
  );

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastCodeTimeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const sessionSlotRef = useRef<LessonSessionId>(sessionSlot);
  const subjectRef = useRef<string>(subject);
  const localMutedRef = useRef<boolean>(localMuted);
  const voiceLangRef = useRef<QrVoiceLanguage | ''>(voiceLangOverride);
  const voiceGenderRef = useRef<QrVoiceGender | ''>(voiceGenderOverride);
  const settingsRef = useRef(settings);
  sessionSlotRef.current = sessionSlot;
  subjectRef.current = subject;
  localMutedRef.current = localMuted;
  voiceLangRef.current = voiceLangOverride;
  voiceGenderRef.current = voiceGenderOverride;
  settingsRef.current = settings;

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(formatClockTime(now, settings.timeZone));
      if (autoSession) {
        const hhmm = getCurrentTimeString(now, settings.timeZone).slice(0, 5);
        setSessionSlot(detectActiveLessonSession(hhmm, lessonSessions));
      }
    };
    updateClock();
    const timer = window.setInterval(updateClock, kioskMode ? 1000 : 15000);
    return () => window.clearInterval(timer);
  }, [settings.timeZone, autoSession, lessonSessions, kioskMode]);

  useEffect(() => {
    if (!kioskMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setKioskMode(false);
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [kioskMode]);

  const toggleKioskMode = () => {
    setKioskMode((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return next;
    });
  };

  const today = getTodayDateString(new Date(), settings.timeZone);
  const todayCal = useMemo(
    () => getDayCalendarStatus(today, settings.effectiveDays, settings.calendarEvents),
    [today, settings.effectiveDays, settings.calendarEvents]
  );

  const submitScan = useCallback(
    async (code: string, method: 'QR Kamera' | 'Input Manual' | 'Simulasi') => {
      const cleaned = code.trim();
      if (!cleaned) return;
      const now = Date.now();
      if (
        method === 'QR Kamera' &&
        lastCodeTimeRef.current.code === cleaned &&
        now - lastCodeTimeRef.current.at < 3500
      ) {
        return;
      }
      lastCodeTimeRef.current = { code: cleaned, at: now };

      setBusy(true);
      try {
        const res = await apiFetch<ScanResponse>('/api/attendance/scan', {
          method: 'POST',
          body: JSON.stringify({
            code: cleaned,
            method,
            sessionSlot: sessionSlotRef.current,
            subject: sessionSlotRef.current === 'harian' ? '' : subjectRef.current.trim(),
          }),
        });
        setLastResult(res);
        setManualCode('');
        toast(res.message, res.action === 'already_done' ? 'info' : 'success');

        const s = settingsRef.current;
        if (!localMutedRef.current) {
          const kind =
            res.action === 'check_out'
              ? 'checkout'
              : res.action === 'already_done'
                ? 'info'
                : 'success';
          const activeLang = voiceLangRef.current || s.qrVoiceLanguage || 'id';
          const activeGender = voiceGenderRef.current || s.qrVoiceGender || 'female';
          const useLangDefaults = Boolean(voiceLangRef.current && voiceLangRef.current !== s.qrVoiceLanguage);
          const langTpl = DEFAULT_QR_VOICE_TEMPLATES[activeLang];
          triggerQrFeedback(
            kind,
            {
              soundEnabled: s.qrSoundEnabled,
              voiceEnabled: s.qrVoiceEnabled,
              voiceGender: activeGender,
              voiceLanguage: activeLang,
              voiceName: s.qrVoiceName,
              voicePitch: s.qrVoicePitch,
              successTemplate: useLangDefaults ? langTpl.success : s.qrSuccessTemplate,
              checkOutTemplate: useLangDefaults ? langTpl.checkOut : s.qrCheckOutTemplate,
              duplicateTemplate: useLangDefaults ? langTpl.duplicate : s.qrDuplicateTemplate,
              errorTemplate: useLangDefaults ? langTpl.error : s.qrErrorTemplate,
            },
            {
              nama: res.person.name,
              kelas: res.person.className,
              status: res.record.status,
              sesi: getLessonSessionShortLabel(res.record.sessionSlot, s.lessonSessions),
              jam: res.record.checkOutTime || res.record.checkInTime || '',
              pesan: res.message,
            }
          );
        }
        await refreshBootstrap();
      } catch (err) {
        if (isNetworkOrServerUnavailable(err)) {
          const matchedPerson = people.find(
            (p) =>
              p.qrValue.toLowerCase() === cleaned.toLowerCase() ||
              p.code.toLowerCase() === cleaned.toLowerCase()
          );
          const count = await queueOfflineScan({
            code: cleaned,
            method,
            sessionSlot: sessionSlotRef.current,
            subject: sessionSlotRef.current === 'harian' ? '' : subjectRef.current.trim(),
            label: matchedPerson ? `${matchedPerson.name} (${matchedPerson.className})` : cleaned,
          });
          setManualCode('');
          toast(
            `Server sementara tidak aktif — scan ${matchedPerson?.name || cleaned} disimpan ke antrian offline (#${count}) dan akan terkirim otomatis.`,
            'info'
          );
          const s = settingsRef.current;
          if (!localMutedRef.current) {
            triggerQrFeedback(
              'info',
              {
                soundEnabled: s.qrSoundEnabled,
                voiceEnabled: s.qrVoiceEnabled,
                voiceGender: voiceGenderRef.current || s.qrVoiceGender || 'female',
                voiceLanguage: voiceLangRef.current || s.qrVoiceLanguage || 'id',
                voiceName: s.qrVoiceName,
                voicePitch: s.qrVoicePitch,
                successTemplate: s.qrSuccessTemplate,
                checkOutTemplate: s.qrCheckOutTemplate,
                duplicateTemplate: 'Presensi {nama} disimpan sementara di antrian perangkat.',
                errorTemplate: s.qrErrorTemplate,
              },
              { nama: matchedPerson?.name || cleaned }
            );
          }
          return;
        }
        const msg = (err as Error).message;
        toast(msg, 'error');
        const s = settingsRef.current;
        if (!localMutedRef.current) {
          const activeLang = voiceLangRef.current || s.qrVoiceLanguage || 'id';
          const activeGender = voiceGenderRef.current || s.qrVoiceGender || 'female';
          const useLangDefaults = Boolean(voiceLangRef.current && voiceLangRef.current !== s.qrVoiceLanguage);
          triggerQrFeedback(
            'error',
            {
              soundEnabled: s.qrSoundEnabled,
              voiceEnabled: s.qrVoiceEnabled,
              voiceGender: activeGender,
              voiceLanguage: activeLang,
              voiceName: s.qrVoiceName,
              voicePitch: s.qrVoicePitch,
              successTemplate: s.qrSuccessTemplate,
              checkOutTemplate: s.qrCheckOutTemplate,
              duplicateTemplate: s.qrDuplicateTemplate,
              errorTemplate: useLangDefaults ? DEFAULT_QR_VOICE_TEMPLATES[activeLang].error : s.qrErrorTemplate,
            },
            { pesan: msg }
          );
        }
      } finally {
        setBusy(false);
      }
    },
    [people, queueOfflineScan, toast, refreshBootstrap]
  );

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // ignore stop errors
      }
    }
    setCameraActive(false);
  }, []);

  const startCamera = async () => {
    setCameraError('');
    try {
      await stopCamera();
      const inst = new Html5Qrcode('qr-reader-region');
      scannerRef.current = inst;
      await inst.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decodedText) => {
          void submitScan(decodedText, 'QR Kamera');
        },
        () => {
          // frame decode miss — ignore
        }
      );
      setCameraActive(true);
    } catch {
      setCameraError(
        'Kamera perangkat tidak dapat diakses atau izin kamera ditolak. Gunakan Input Manual atau Simulasi Tap QR di sebelah kanan.'
      );
      setCameraActive(false);
    }
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitScan(manualCode, 'Input Manual');
  };

  const sessionRecordedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const a of attendance) {
      if (a.date === today && parseLessonSession(a.sessionSlot) === sessionSlot) {
        ids.add(a.personId);
      }
    }
    return ids;
  }, [attendance, today, sessionSlot]);

  const activePool = useMemo(
    () =>
      people.filter(
        (p) =>
          p.active &&
          (selectedClass === 'all' ? true : p.className === selectedClass)
      ),
    [people, selectedClass]
  );

  const recordedInPoolCount = useMemo(
    () => activePool.filter((p) => sessionRecordedIds.has(p.id)).length,
    [activePool, sessionRecordedIds]
  );

  const simSamples = activePool.slice(0, 8);
  const sessionOptions = useMemo(
    () => getLessonSessionMetaList(settings.lessonSessions),
    [settings.lessonSessions]
  );
  const activeSessionMeta =
    sessionOptions.find((s) => s.id === sessionSlot) ?? sessionOptions[0];

  const recentScans = useMemo(
    () =>
      attendance
        .filter(
          (a) =>
            a.date === today &&
            parseLessonSession(a.sessionSlot) === sessionSlot &&
            (selectedClass === 'all' ? true : a.className === selectedClass)
        )
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .slice(0, 6),
    [attendance, today, sessionSlot, selectedClass]
  );

  const shareStats = useMemo(() => {
    const byPerson = new Map<string, AttendanceRecord[]>();
    for (const a of attendance) {
      if (a.date !== today) continue;
      if (sessionSlot !== 'all' as string && parseLessonSession(a.sessionSlot) !== sessionSlot) {
        continue;
      }
      const list = byPerson.get(a.personId);
      if (list) list.push(a);
      else byPerson.set(a.personId, [a]);
    }
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alpha = 0;
    let belum = 0;
    const absentNames: string[] = [];

    for (const p of activePool) {
      const recs = byPerson.get(p.id);
      const resolved = recs ? resolveDailyAttendance(recs, lessonSessions) : null;
      if (!resolved) {
        belum++;
        absentNames.push(p.name);
      } else if (resolved.status === 'Hadir' || resolved.status === 'Pulang') {
        hadir++;
      } else if (resolved.status === 'Terlambat') {
        terlambat++;
      } else if (resolved.status === 'Izin') {
        izin++;
      } else if (resolved.status === 'Sakit') {
        sakit++;
      } else if (resolved.status === 'Alpha') {
        alpha++;
        absentNames.push(`${p.name} (Alpha)`);
      } else {
        belum++;
        absentNames.push(p.name);
      }
    }

    const homeroomTeacher =
      selectedClass !== 'all'
        ? activePool.find((p) => p.homeroomTeacher)?.homeroomTeacher || `Wali Kelas ${selectedClass}`
        : '';
    const homeroomPhone =
      selectedClass !== 'all'
        ? normalizePhoneWA(activePool.find((p) => p.homeroomPhone)?.homeroomPhone || '')
        : '';

    const text = buildDailyShareSummaryText({
      schoolName: settings.schoolName,
      date: today,
      scopeLabel: selectedClass === 'all' ? 'Semua Kelas & Unit' : selectedClass,
      sessionLabel: activeSessionMeta.shortLabel,
      total: activePool.length,
      hadir,
      terlambat,
      izin,
      sakit,
      alpha,
      belum,
      absentNames: selectedClass === 'all' ? [] : absentNames,
    });

    const waUrl = homeroomPhone
      ? buildWaMeUrl(homeroomPhone, text)
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    return { text, waUrl, homeroomTeacher, homeroomPhone, hadir, terlambat, izin, sakit, alpha, belum };
  }, [attendance, today, sessionSlot, activePool, lessonSessions, selectedClass, settings.schoolName, activeSessionMeta.shortLabel]);

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(shareStats.text);
      toast('Ringkasan kehadiran berhasil disalin.', 'success');
    } catch {
      toast('Gagal menyalin otomatis. Silakan blok teks ringkasan lalu salin manual.', 'error');
    }
  };

  return (
    <div
      className={
        kioskMode
          ? 'fixed inset-0 z-50 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 space-y-4'
          : 'space-y-5'
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {kioskMode ? 'Mode Layar Penuh — Scan QR Cepat' : 'Pemindai QR Kehadiran & Sesi Kelas'}
            </h2>
            <span className="rounded-md bg-slate-200/80 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-slate-800 dark:bg-slate-800 dark:text-slate-100">
              {clockText} {getTimeZoneShortLabel(settings.timeZone)}
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Jam masuk: <span className="font-mono">{staffSettings?.checkInStart ?? '06:00'}–{staffSettings?.checkInLate ?? '07:15'}</span> · Batas pulang: <span className="font-mono">{staffSettings?.checkOutStart ?? '14:30'}</span> {getTimeZoneShortLabel(staffSettings?.timeZone)} · Sesi otomatis mengikuti jam aktif (bisa diubah manual).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleKioskMode}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              kioskMode
                ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800 dark:border-white dark:bg-white dark:text-slate-900'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            {kioskMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            {kioskMode ? 'Keluar Layar Penuh' : 'Layar Penuh'}
          </button>
          <select
            aria-label="Bahasa suara QR"
            value={voiceLangOverride || settings.qrVoiceLanguage || 'id'}
            onChange={(e) => setVoiceLangOverride(e.target.value as QrVoiceLanguage)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="id">Suara: Indonesia</option>
            <option value="en">Suara: English</option>
            <option value="ar">Suara: العربية</option>
            <option value="su">Suara: Sunda</option>
          </select>
          <select
            aria-label="Jenis suara pria atau wanita"
            value={voiceGenderOverride || settings.qrVoiceGender || 'female'}
            onChange={(e) => setVoiceGenderOverride(e.target.value as QrVoiceGender)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="female">Wanita</option>
            <option value="male">Pria</option>
          </select>
          <button
            type="button"
            onClick={() => setLocalMuted((m) => !m)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              localMuted
                ? 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                : 'accent-border accent-soft-bg accent-text'
            }`}
          >
            {localMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {localMuted ? 'Senyap' : 'Suara Aktif'}
          </button>
        </div>
      </div>

      {pendingQueueCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
          <span>
            Ada <strong>{pendingQueueCount}</strong> data scan tersimpan aman di antrian perangkat (menunggu server aktif).
          </span>
          <button
            type="button"
            onClick={() => void flushOfflineQueue(true)}
            className="rounded-lg bg-sky-700 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-800"
          >
            Kirim Sekarang
          </button>
        </div>
      )}

      {!todayCal.isEffective && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <CalendarDays className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Catatan Kalender Pendidikan:</strong> Hari ini berstatus <strong>{todayCal.statusLabel}</strong>. Hari masuk efektif madrasah: <strong>{formatEffectiveDaysSummary(settings.effectiveDays)}</strong>. Presensi tetap dapat dicatat bila ada kegiatan khusus.
          </div>
        </div>
      )}

      {/* Classroom Session Selector */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="h-4 w-4 accent-text shrink-0" />
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Pilih Sesi Jam Absensi
            </p>
            <button
              type="button"
              onClick={() => {
                setAutoSession((prev) => {
                  const next = !prev;
                  if (next) {
                    const hhmm = getCurrentTimeString(new Date(), settings.timeZone).slice(0, 5);
                    setSessionSlot(detectActiveLessonSession(hhmm, lessonSessions));
                  }
                  return next;
                });
              }}
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                autoSession
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {autoSession ? 'Auto Jam Aktif: ON' : 'Auto Jam Aktif: OFF'}
            </button>
          </div>
          <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Tercatat ({activeSessionMeta.shortLabel}):{' '}
            <strong className="accent-text">{recordedInPoolCount}</strong> / {activePool.length}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {sessionOptions.map((opt) => {
            const active = sessionSlot === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setAutoSession(false);
                  setSessionSlot(opt.id);
                }}
                className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                  active
                    ? 'accent-border accent-soft-bg'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800'
                }`}
              >
                <p
                  className={`text-xs font-semibold leading-tight ${
                    active ? 'accent-text' : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {opt.shortLabel}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {opt.timeHint}
                </p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label htmlFor="scan-class-filter" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Fokus Ruang Kelas / Unit (Opsional)
            </label>
            <select
              id="scan-class-filter"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Kelas, Guru &amp; Tendik</option>
              {classes.map((c) => (
                <option key={c} value={c}>Kelas {c}</option>
              ))}
              <option value="Dewan Guru">Dewan Guru</option>
              <option value="Staf TU / Tendik">Staf TU / Tendik</option>
            </select>
          </div>
          <div>
            <label htmlFor="scan-subject" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Mata Pelajaran (Opsional — untuk sesi jam pelajaran)
            </label>
            <input
              id="scan-subject"
              type="text"
              disabled={sessionSlot === 'harian'}
              value={sessionSlot === 'harian' ? '' : subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={
                sessionSlot === 'harian'
                  ? 'Pilih Jam 1–2 / 3–4 / 5–6 / 7–8 untuk isi mapel'
                  : 'Contoh: Matematika, Fiqih, Bahasa Arab...'
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Camera Scanner Panel */}
        <section className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Kamera Perangkat
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mode aktif: <strong>{getLessonSessionLabel(sessionSlot, settings.lessonSessions)}</strong>
                {sessionSlot !== 'harian' && subject.trim() ? ` · ${subject.trim()}` : ''}
              </p>
            </div>
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => void startCamera()}
                className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="h-4 w-4" />
                Aktifkan Kamera
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 transition-colors whitespace-nowrap shrink-0"
              >
                <CameraOff className="h-4 w-4" />
                Matikan Kamera
              </button>
            )}
          </div>

          <div className="relative rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 overflow-hidden min-h-[260px] sm:min-h-[280px] flex items-center justify-center">
            <div id="qr-reader-region" className="w-full" />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                <Camera className="h-10 w-10 mb-2 text-slate-400" />
                <p>Kamera belum aktif. Tekan &ldquo;Aktifkan Kamera&rdquo; untuk memulai pemindaian.</p>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              {cameraError}
            </div>
          )}
        </section>

        {/* Manual & Simulation Panel */}
        <section className="lg:col-span-6 space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 accent-text" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Input Manual Kode QR / NISN / NIP
              </h3>
            </div>
            <form onSubmit={handleManualSubmit} className="flex gap-2">
              <label htmlFor="manual-qr-code" className="sr-only">
                Kode QR atau NISN
              </label>
              <input
                id="manual-qr-code"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Contoh: MABH-S-0084512001 atau 0084512001"
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={busy || !manualCode.trim()}
                className="accent-bg rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Catat
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 accent-text" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Simulasi Tap QR ({activeSessionMeta.shortLabel})
                </h3>
              </div>
              {selectedClass !== 'all' && (
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {selectedClass}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {simSamples.map((p) => {
                const done = sessionRecordedIds.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void submitScan(p.qrValue, 'Simulasi')}
                    className={`text-left rounded-lg border px-3 py-2.5 transition-colors disabled:opacity-50 ${
                      done
                        ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                        : 'border-slate-200 bg-slate-50 hover:border-teal-600 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:hover:border-teal-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </p>
                      {done && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {p.className} · {p.code}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {lastResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:p-5 dark:border-emerald-800 dark:bg-emerald-950/60 space-y-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                    {lastResult.message}
                  </p>
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-1">
                    {lastResult.person.className} · {getLessonSessionShortLabel(lastResult.record.sessionSlot)}
                    {lastResult.record.subject ? ` (${lastResult.record.subject})` : ''} · Status: {lastResult.record.status}
                  </p>
                </div>
              </div>
              {lastResult.wa?.waMeUrl && (
                <a
                  href={lastResult.wa.waMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
                >
                  Kirim Notifikasi WA ke Wali ({lastResult.wa.status})
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Quick Share Summary + Recent Scans Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Ringkasan Siap Bagikan ({selectedClass === 'all' ? 'Semua Kelas' : selectedClass})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Salin teks rapi atau kirim langsung ke WhatsApp {shareStats.homeroomTeacher ? shareStats.homeroomTeacher : 'wali kelas / grup guru'}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin Teks
              </button>
              <a
                href={shareStats.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                {shareStats.homeroomPhone ? 'Kirim ke WA Wali' : 'Bagikan via WA'}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            {shareStats.text}
          </pre>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Scan Terakhir ({activeSessionMeta.shortLabel})
            </h3>
            <span className="text-xs font-mono text-slate-500">{recentScans.length} catatan</span>
          </div>
          {recentScans.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada hasil scan pada sesi ini hari ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {recentScans.map((rec) => (
                <div key={rec.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">{rec.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{rec.className} · {rec.method}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-semibold ${
                        rec.status === 'Hadir' || rec.status === 'Pulang'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : rec.status === 'Terlambat'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      {rec.status}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {rec.checkOutTime || rec.checkInTime || '—'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
