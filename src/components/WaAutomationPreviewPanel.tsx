import {
  CheckCheck,
  Copy,
  ExternalLink,
  MessageSquareText,
  Search,
  Send,
  UserCheck,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  buildWaMeUrl,
  formatClockTime,
  getLessonSessionMetaList,
  getTodayDateString,
} from '../shared/rules';
import type { LessonSessionId, TeacherScheduleEntry } from '../shared/types';
import {
  buildHomeroomDailyRecapDrafts,
  buildPrincipalDailyRecapDraft,
  buildTeacherScheduleReminderDrafts,
  tokenizeWaInline,
  type WaPreviewDraft,
} from '../shared/waTemplates';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';

type PreviewMode = 'teacher_schedule' | 'homeroom_recap' | 'principal_recap';
type PhoneFilter = 'all' | 'ready' | 'missing';

function WaBubbleText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-0.5 text-[13px] leading-relaxed text-slate-900 dark:text-slate-100 break-words">
      {lines.map((line, i) => {
        if (!line.trim()) return <div key={i} className="h-2" />;
        const tokens = tokenizeWaInline(line);
        return (
          <p key={i}>
            {tokens.map((tok, j) =>
              tok.bold ? (
                <strong key={j} className="font-semibold">
                  {tok.text}
                </strong>
              ) : tok.italic ? (
                <em key={j} className="italic text-slate-700 dark:text-slate-300">
                  {tok.text}
                </em>
              ) : (
                <span key={j}>{tok.text}</span>
              )
            )}
          </p>
        );
      })}
    </div>
  );
}

export function WaAutomationPreviewPanel() {
  const { people, attendance, staffSettings, publicSettings, toast, refreshBootstrap } = usePortal();
  const settings = staffSettings ?? publicSettings;

  const [mode, setMode] = useState<PreviewMode>('teacher_schedule');
  const [date, setDate] = useState(() => getTodayDateString());
  const [teacherSession, setTeacherSession] = useState<'all' | Exclude<LessonSessionId, 'harian'>>('all');
  const [recapSession, setRecapSession] = useState<'all' | LessonSessionId>('all');
  const [phoneFilter, setPhoneFilter] = useState<PhoneFilter>('all');
  const [search, setSearch] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [editedMessageMap, setEditedMessageMap] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [confirmBatchOpen, setConfirmBatchOpen] = useState(false);
  const [teacherSchedules, setTeacherSchedules] = useState<TeacherScheduleEntry[]>([]);

  useEffect(() => {
    let active = true;
    apiFetch<{ schedules?: TeacherScheduleEntry[] }>('/api/schedules')
      .then((res) => {
        if (active && Array.isArray(res.schedules)) setTeacherSchedules(res.schedules);
      })
      .catch(() => {
        /* ignore if unavailable */
      });
    return () => {
      active = false;
    };
  }, []);

  const sessionMeta = useMemo(
    () => getLessonSessionMetaList(settings.lessonSessions),
    [settings.lessonSessions]
  );

  const rawDrafts: WaPreviewDraft[] = useMemo(() => {
    if (mode === 'principal_recap') {
      return [
        buildPrincipalDailyRecapDraft({
          schoolName: settings.schoolName,
          principalName: settings.principalName,
          principalPhone: (settings as { principalPhone?: string }).principalPhone || '',
          date,
          people,
          attendance,
          lessonSessions: settings.lessonSessions,
          customNote,
        }),
      ];
    }
    if (mode === 'teacher_schedule') {
      return buildTeacherScheduleReminderDrafts({
        schoolName: settings.schoolName,
        date,
        sessionSlot: teacherSession,
        people,
        attendance,
        lessonSessions: settings.lessonSessions,
        teacherSchedules,
        customNote,
      });
    }
    return buildHomeroomDailyRecapDrafts({
      schoolName: settings.schoolName,
      date,
      sessionFilter: recapSession,
      people,
      attendance,
      lessonSessions: settings.lessonSessions,
      customNote,
    });
  }, [
    mode,
    settings,
    date,
    teacherSession,
    recapSession,
    people,
    attendance,
    teacherSchedules,
    customNote,
  ]);

  const filteredDrafts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawDrafts.filter((d) => {
      if (phoneFilter === 'ready' && !d.hasPhone) return false;
      if (phoneFilter === 'missing' && d.hasPhone) return false;
      if (!q) return true;
      return (
        d.recipientName.toLowerCase().includes(q) ||
        d.subtitle.toLowerCase().includes(q) ||
        d.recipientPhone.toLowerCase().includes(q)
      );
    });
  }, [rawDrafts, phoneFilter, search]);

  const readyCount = useMemo(() => filteredDrafts.filter((d) => d.hasPhone).length, [filteredDrafts]);
  const missingCount = useMemo(() => filteredDrafts.filter((d) => !d.hasPhone).length, [filteredDrafts]);

  const activeDraft = useMemo(() => {
    const match = filteredDrafts.find((d) => d.id === selectedId);
    return match ?? filteredDrafts[0] ?? null;
  }, [filteredDrafts, selectedId]);

  const activeMessage = activeDraft ? (editedMessageMap[activeDraft.id] ?? activeDraft.message) : '';
  const activeWaUrl =
    activeDraft && activeDraft.normalizedPhone
      ? buildWaMeUrl(activeDraft.normalizedPhone, activeMessage)
      : '';

  const handleCopy = async () => {
    if (!activeMessage) return;
    try {
      await navigator.clipboard.writeText(activeMessage);
      toast('Teks pesan WhatsApp disalin ke clipboard.', 'success');
    } catch {
      toast('Gagal menyalin otomatis. Pilih teks pada kotak edit lalu salin manual.', 'error');
    }
  };

  const handleSendOne = async () => {
    if (!activeDraft || !activeDraft.hasPhone) {
      toast('Nomor WhatsApp penerima belum tersedia.', 'error');
      return;
    }
    setSending(true);
    try {
      const res = await apiFetch<{ entry: { status: string; detail: string } }>('/api/wa/send', {
        method: 'POST',
        body: JSON.stringify({
          recipientName: activeDraft.recipientName,
          recipientPhone: activeDraft.recipientPhone,
          category: 'rekap',
          message: activeMessage,
        }),
      });
      toast(`Status: ${res.entry.status} — ${res.entry.detail}`, res.entry.status === 'Gagal' ? 'error' : 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleBatchSend = async () => {
    setConfirmBatchOpen(false);
    const targets = filteredDrafts.filter((d) => d.hasPhone);
    if (targets.length === 0) return;
    setSending(true);
    let sentOk = 0;
    let manualFallback = 0;
    let failed = 0;
    try {
      for (const item of targets) {
        const msg = editedMessageMap[item.id] ?? item.message;
        try {
          const res = await apiFetch<{ entry: { status: string } }>('/api/wa/send', {
            method: 'POST',
            body: JSON.stringify({
              recipientName: item.recipientName,
              recipientPhone: item.recipientPhone,
              category: 'rekap',
              message: msg,
            }),
          });
          if (res.entry.status === 'Terkirim') sentOk += 1;
          else if (res.entry.status === 'Gagal') failed += 1;
          else manualFallback += 1;
        } catch {
          failed += 1;
        }
      }
      toast(
        `Selesai: ${sentOk} terkirim gateway, ${manualFallback} siap tautan manual, ${failed} gagal.`,
        failed > 0 && sentOk === 0 ? 'error' : 'success'
      );
      await refreshBootstrap();
    } finally {
      setSending(false);
    }
  };

  const previewTime = formatClockTime(new Date()).slice(0, 5);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquareText className="h-4 w-4 accent-text shrink-0" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Pratinjau Pesan Otomatis WhatsApp
            </h3>
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              {readyCount} Siap WA · {missingCount} Tanpa Nomor
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tinjau, ubah, salin, atau kirim pengingat jadwal mengajar guru serta rekap kehadiran harian wali kelas sebelum dikirim.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 self-start">
          <button
            type="button"
            onClick={() => {
              setMode('teacher_schedule');
              setSelectedId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold chart-chip-transition whitespace-nowrap ${
              mode === 'teacher_schedule'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Pengingat Guru
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('homeroom_recap');
              setSelectedId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold chart-chip-transition whitespace-nowrap ${
              mode === 'homeroom_recap'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Rekap Wali Kelas
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('principal_recap');
              setSelectedId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold chart-chip-transition whitespace-nowrap ${
              mode === 'principal_recap'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Rekap Kepsek
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Tanggal</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value || getTodayDateString())}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
            {mode === 'teacher_schedule' ? 'Sesi Mengajar' : 'Filter Sesi'}
          </label>
          {mode === 'teacher_schedule' ? (
            <select
              value={teacherSession}
              onChange={(e) =>
                setTeacherSession(e.target.value as 'all' | Exclude<LessonSessionId, 'harian'>)
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Sesi Hari Ini</option>
              {sessionMeta
                .filter((s) => s.id !== 'harian')
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortLabel} ({s.timeHint})
                  </option>
                ))}
            </select>
          ) : (
            <select
              value={recapSession}
              onChange={(e) => setRecapSession(e.target.value as 'all' | LessonSessionId)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Sesi</option>
              {sessionMeta.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortLabel} ({s.timeHint})
                </option>
              ))}
            </select>
          )}
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Status Nomor WA</label>
          <select
            value={phoneFilter}
            onChange={(e) => setPhoneFilter(e.target.value as PhoneFilter)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="all">Semua ({rawDrafts.length})</option>
            <option value="ready">WA Siap ({rawDrafts.filter((d) => d.hasPhone).length})</option>
            <option value="missing">Belum Ada WA ({rawDrafts.filter((d) => !d.hasPhone).length})</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">Cari Penerima</label>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nama / mapel / kelas..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
          Catatan Tambahan Opsional (otomatis disisipkan ke semua pratinjau)
        </label>
        <input
          type="text"
          value={customNote}
          onChange={(e) => setCustomNote(e.target.value)}
          placeholder={
            mode === 'teacher_schedule'
              ? 'Contoh: Harap mendampingi doa pagi & mengisi jurnal kelas.'
              : 'Contoh: Mohon konfirmasi siswa yang belum absen sebelum pukul 09.00.'
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
        />
      </div>

      {/* Main Preview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Recipient List */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[460px]">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 rounded-t-xl">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Daftar Penerima ({filteredDrafts.length})
            </span>
            <button
              type="button"
              disabled={sending || readyCount === 0}
              onClick={() => setConfirmBatchOpen(true)}
              className="accent-bg inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
            >
              <Send className="h-3 w-3" />
              Kirim Massal ({readyCount})
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto flex-1">
            {filteredDrafts.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Tidak ada penerima yang cocok dengan filter.
              </p>
            ) : (
              filteredDrafts.map((item) => {
                const isActive = activeDraft?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {item.recipientName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          item.hasPhone
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                        }`}
                      >
                        {item.hasPhone ? 'WA Siap' : 'Kosong'}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">{item.badgeText}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* WhatsApp Chat Bubble Preview */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {activeDraft ? (
            <>
              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 overflow-hidden bg-[#efeae2] dark:bg-slate-950">
                <div className="bg-emerald-700 dark:bg-emerald-900 text-white px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{activeDraft.recipientName}</p>
                    <p className="text-[10px] text-emerald-100 font-mono truncate">
                      {activeDraft.hasPhone ? activeDraft.recipientPhone : 'Nomor WhatsApp belum diisi'}
                    </p>
                  </div>
                  <span className="text-[10px] bg-white/15 px-2 py-0.5 rounded font-medium shrink-0">
                    Pratinjau
                  </span>
                </div>
                <div className="p-4 max-h-[260px] overflow-y-auto">
                  <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-xs bg-[#d9fdd3] dark:bg-emerald-950 px-3.5 py-2.5 shadow-xs border border-emerald-200/70 dark:border-emerald-800/70">
                    <WaBubbleText text={activeMessage} />
                    <div className="mt-1.5 flex items-center justify-end gap-1 text-[10px] text-slate-500 dark:text-emerald-300/70 font-mono">
                      <span>{previewTime}</span>
                      <CheckCheck className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Ubah Isi Pesan Khusus untuk {activeDraft.recipientName} (opsional)
                  </label>
                  {editedMessageMap[activeDraft.id] !== undefined && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditedMessageMap((prev) => {
                          const next = { ...prev };
                          delete next[activeDraft.id];
                          return next;
                        })
                      }
                      className="text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      Kembalikan Templat
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={activeMessage}
                  onChange={(e) =>
                    setEditedMessageMap((prev) => ({
                      ...prev,
                      [activeDraft.id]: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono leading-relaxed dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Teks
                </button>
                {activeWaUrl && (
                  <a
                    href={activeWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Buka wa.me
                  </a>
                )}
                <button
                  type="button"
                  disabled={sending || !activeDraft.hasPhone}
                  onClick={() => void handleSendOne()}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? 'Mengirim...' : 'Kirim via Gateway'}
                </button>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500 dark:border-slate-700">
              Pilih penerima di daftar sebelah kiri untuk melihat pratinjau pesan WhatsApp.
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmBatchOpen}
        title={`Kirim ${readyCount} Pesan WhatsApp?`}
        message={`Sistem akan mengirim ${readyCount} pesan ${
          mode === 'teacher_schedule' ? 'pengingat jadwal mengajar guru' : 'rekap kehadiran harian wali kelas'
        } sesuai pratinjau aktif melalui gateway server (atau mencatat tautan manual wa.me jika token gateway belum diatur).`}
        confirmLabel="Ya, Kirim Sekarang"
        danger={false}
        onConfirm={() => void handleBatchSend()}
        onCancel={() => setConfirmBatchOpen(false)}
      />
    </section>
  );
}
