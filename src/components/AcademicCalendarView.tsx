import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import {
  CALENDAR_CATEGORY_META,
  DAY_OF_WEEK_OPTIONS,
  DEFAULT_CALENDAR_EVENTS,
  DEFAULT_EFFECTIVE_DAYS,
  formatEffectiveDaysSummary,
  formatIndoDate,
  formatIndoMonth,
  formatOffDaysSummary,
  getDayCalendarStatus,
  getMonthCalendarMatrix,
  getMonthDateList,
  getPreferredWeekStartDay,
  sanitizeCalendarEvents,
  sanitizeEffectiveDays,
} from '../shared/calendar';
import { getTodayDateString } from '../shared/rules';
import type {
  AcademicCalendarEvent,
  CalendarEventCategory,
  ClientSettings,
  DayOfWeek,
} from '../shared/types';
import { usePortal } from './PortalContext';

function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function AcademicCalendarView() {
  const {
    staffSettings,
    publicSettings,
    attendance,
    session,
    setStaffSettingsLocal,
    toast,
  } = usePortal();
  const settings = staffSettings ?? publicSettings;
  const isAdmin = session?.role === 'admin';

  const today = getTodayDateString();
  const [yearMonth, setYearMonth] = useState(today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(today);
  const [saving, setSaving] = useState(false);

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [category, setCategory] = useState<CalendarEventCategory>('libur_madrasah');
  const [note, setNote] = useState('');

  const effectiveDays = useMemo(
    () => sanitizeEffectiveDays(settings.effectiveDays),
    [settings.effectiveDays]
  );
  const events = useMemo(
    () => sanitizeCalendarEvents(settings.calendarEvents),
    [settings.calendarEvents]
  );

  const weekStartDay = getPreferredWeekStartDay(effectiveDays);
  const orderedHeaders = useMemo(() => {
    const out: Array<{ day: DayOfWeek; label: string; shortLabel: string }> = [];
    for (let i = 0; i < 7; i++) {
      const target = ((weekStartDay + i) % 7) as DayOfWeek;
      const found = DAY_OF_WEEK_OPTIONS.find((o) => o.day === target)!;
      out.push(found);
    }
    return out;
  }, [weekStartDay]);

  const monthDates = useMemo(() => getMonthDateList(yearMonth), [yearMonth]);
  const monthMatrix = useMemo(
    () => getMonthCalendarMatrix(yearMonth, weekStartDay),
    [yearMonth, weekStartDay]
  );

  const monthStats = useMemo(() => {
    let effective = 0;
    let weeklyOff = 0;
    let holiday = 0;
    let specialAgenda = 0;
    for (const d of monthDates) {
      const st = getDayCalendarStatus(d, effectiveDays, events);
      if (st.isHoliday) holiday++;
      else if (st.isWeeklyOff) weeklyOff++;
      else effective++;
      if (st.events.some((e) => e.category === 'ujian' || e.category === 'kegiatan')) {
        specialAgenda++;
      }
    }
    return { total: monthDates.length, effective, weeklyOff, holiday, specialAgenda };
  }, [monthDates, effectiveDays, events]);

  const selectedDayStatus = useMemo(
    () => getDayCalendarStatus(selectedDate, effectiveDays, events),
    [selectedDate, effectiveDays, events]
  );

  const selectedDayAttendanceCount = useMemo(
    () => attendance.filter((a) => a.date === selectedDate).length,
    [attendance, selectedDate]
  );

  const monthEvents = useMemo(() => {
    if (monthDates.length === 0) return [];
    const first = monthDates[0];
    const last = monthDates[monthDates.length - 1];
    return events.filter((e) => e.endDate >= first && e.startDate <= last);
  }, [events, monthDates]);

  const saveCalendarPatch = async (patch: Record<string, unknown>, message: string) => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setStaffSettingsLocal(res.settings);
      toast(message, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleEffectiveDay = async (day: DayOfWeek) => {
    if (!isAdmin || saving) return;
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
    await saveCalendarPatch(
      { effectiveDays: nextDays },
      `Hari efektif diperbarui: ${formatEffectiveDaysSummary(nextDays)}`
    );
  };

  const applyPresetDays = async (days: DayOfWeek[], label: string) => {
    if (!isAdmin || saving) return;
    await saveCalendarPatch(
      { effectiveDays: days },
      `Jadwal hari masuk diterapkan: ${label}`
    );
  };

  const openAddModal = (dateStr?: string) => {
    const base = dateStr || selectedDate || today;
    setEditingId(null);
    setTitle('');
    setStartDate(base);
    setEndDate(base);
    setCategory('libur_madrasah');
    setNote('');
    setFormOpen(true);
  };

  const openEditModal = (ev: AcademicCalendarEvent) => {
    setEditingId(ev.id);
    setTitle(ev.title);
    setStartDate(ev.startDate);
    setEndDate(ev.endDate);
    setCategory(ev.category);
    setNote(ev.note ?? '');
    setFormOpen(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      toast('Judul agenda / hari libur wajib diisi.', 'error');
      return;
    }
    const safeEnd = endDate >= startDate ? endDate : startDate;
    const nextEvent: AcademicCalendarEvent = {
      id: editingId ?? `cal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      startDate,
      endDate: safeEnd,
      category,
      note: note.trim(),
    };
    const nextList = editingId
      ? events.map((ev) => (ev.id === editingId ? nextEvent : ev))
      : [...events, nextEvent];
    await saveCalendarPatch(
      { calendarEvents: nextList },
      editingId ? 'Agenda kalender berhasil diperbarui.' : 'Agenda kalender berhasil ditambahkan.'
    );
    setFormOpen(false);
    setSelectedDate(startDate);
    setYearMonth(startDate.slice(0, 7));
  };

  const handleDeleteEvent = async (ev: AcademicCalendarEvent) => {
    const nextList = events.filter((item) => item.id !== ev.id);
    await saveCalendarPatch(
      { calendarEvents: nextList },
      `"${ev.title}" dihapus dari kalender pendidikan.`
    );
  };

  const handleLoadDefaults = async () => {
    const existingIds = new Set(events.map((e) => e.id));
    const missing = DEFAULT_CALENDAR_EVENTS.filter((e) => !existingIds.has(e.id));
    if (missing.length === 0) {
      toast('Seluruh agenda preset TA 2026/2027 sudah tersedia.', 'info');
      return;
    }
    await saveCalendarPatch(
      { calendarEvents: [...events, ...missing] },
      `${missing.length} agenda preset kalender pendidikan ditambahkan.`
    );
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Kalender Pendidikan &amp; Hari Masuk Efektif
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Hari masuk aktif: <strong className="text-slate-800 dark:text-slate-200">{formatEffectiveDaysSummary(effectiveDays)}</strong> · Libur rutin: {formatOffDaysSummary(effectiveDays)}.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleLoadDefaults()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Muat Preset 2026/2027
            </button>
            <button
              type="button"
              onClick={() => openAddModal()}
              className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Tambah Libur / Agenda
            </button>
          </div>
        )}
      </div>

      {/* Effective School Days Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Pengaturan Hari Masuk Efektif Mingguan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAdmin
                ? 'Klik hari untuk mengaktifkan/meliburkan. Laporan harian, mingguan, dan bulanan otomatis menyesuaikan.'
                : 'Ditentukan oleh Admin Madrasah. Hari non-efektif otomatis ditandai Libur pada laporan.'}
            </p>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => void applyPresetDays([...DEFAULT_EFFECTIVE_DAYS], 'Sabtu – Kamis (MA Baitulhikmah)')}
                className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 whitespace-nowrap shrink-0"
              >
                Sabtu–Kamis (Jumat Libur)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void applyPresetDays([1, 2, 3, 4, 5, 6], 'Senin – Sabtu (Minggu Libur)')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap shrink-0"
              >
                Senin–Sabtu
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void applyPresetDays([1, 2, 3, 4, 5], 'Senin – Jumat')}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap shrink-0"
              >
                Senin–Jumat
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {DAY_OF_WEEK_OPTIONS.map((opt) => {
            const active = effectiveDays.includes(opt.day);
            return (
              <button
                key={opt.day}
                type="button"
                disabled={!isAdmin || saving}
                onClick={() => void toggleEffectiveDay(opt.day)}
                className={`rounded-lg border py-2 px-1 text-center transition-colors disabled:cursor-default ${
                  active
                    ? 'accent-border accent-soft-bg accent-text font-semibold'
                    : 'border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-300'
                }`}
              >
                <span className="block text-xs sm:text-sm font-bold">{opt.shortLabel}</span>
                <span className="hidden sm:block text-[10px] opacity-80">
                  {active ? 'Masuk' : 'Libur'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Monthly KPI Summary */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Hari Efektif</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {monthStats.effective}
          </p>
          <p className="text-[11px] text-slate-500">dari {monthStats.total} hari</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Libur Mingguan</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200 mt-1">
            {monthStats.weeklyOff}
          </p>
          <p className="text-[11px] text-slate-500 truncate">{formatOffDaysSummary(effectiveDays)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Libur Kalender</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">
            {monthStats.holiday}
          </p>
          <p className="text-[11px] text-slate-500">Nasional / Madrasah</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Ujian / Kegiatan</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-1">
            {monthStats.specialAgenda}
          </p>
          <p className="text-[11px] text-slate-500">Hari beragenda khusus</p>
        </div>
      </section>

      {/* Main Split: Calendar Grid + Selected Day & Agenda List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Monthly Calendar */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 accent-text shrink-0" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {formatIndoMonth(yearMonth)}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setYearMonth(today.slice(0, 7));
                  setSelectedDate(today);
                }}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Hari Ini
              </button>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Day Headers */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {orderedHeaders.map((h) => {
              const isOff = !effectiveDays.includes(h.day);
              return (
                <div
                  key={h.day}
                  className={`text-center py-1.5 rounded-md text-[11px] font-bold uppercase tracking-wide ${
                    isOff
                      ? 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/40'
                      : 'text-slate-600 bg-slate-100 dark:text-slate-300 dark:bg-slate-800'
                  }`}
                >
                  {h.shortLabel}
                </div>
              );
            })}
          </div>

          {/* Dates Matrix */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {monthMatrix.flat().map((dateStr, idx) => {
              if (!dateStr) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="h-14 sm:h-20 rounded-lg bg-slate-50/50 dark:bg-slate-950/30"
                  />
                );
              }
              const st = getDayCalendarStatus(dateStr, effectiveDays, events);
              const isToday = dateStr === today;
              const isSelected = dateStr === selectedDate;
              const dayNum = Number(dateStr.slice(8, 10));

              let cellBg = 'bg-white border-slate-200 hover:bg-slate-50 dark:bg-slate-950 dark:border-slate-800 dark:hover:bg-slate-800/60';
              if (st.isSpecialIn) {
                cellBg = CALENDAR_CATEGORY_META.masuk_khusus.cellClass;
              } else if (st.primaryEvent) {
                cellBg = CALENDAR_CATEGORY_META[st.primaryEvent.category].cellClass;
              } else if (st.isWeeklyOff) {
                cellBg = 'bg-slate-100/90 border-slate-200 text-slate-500 dark:bg-slate-800/50 dark:border-slate-700 dark:text-slate-400';
              }

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => setSelectedDate(dateStr)}
                  className={`h-14 sm:h-20 rounded-lg border p-1 sm:p-1.5 text-left flex flex-col justify-between transition-all overflow-hidden ${cellBg} ${
                    isSelected ? 'ring-2 ring-teal-600 dark:ring-teal-400' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span
                      className={`text-xs sm:text-sm font-mono font-bold leading-none ${
                        isToday
                          ? 'accent-bg rounded-full h-5 w-5 sm:h-6 sm:w-6 flex items-center justify-center text-[11px]'
                          : st.isHoliday || st.isWeeklyOff
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {dayNum}
                    </span>
                    {st.isWeeklyOff && !st.primaryEvent && (
                      <span className="hidden sm:inline text-[9px] font-semibold text-rose-600 dark:text-rose-300">
                        Libur
                      </span>
                    )}
                  </div>
                  {st.primaryEvent ? (
                    <span className="text-[9px] sm:text-[10px] font-medium leading-tight line-clamp-2 text-slate-800 dark:text-slate-200">
                      {st.primaryEvent.title}
                    </span>
                  ) : (
                    <span className="text-[9px] text-slate-400 hidden sm:inline">
                      {st.isEffective ? 'Efektif' : ''}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />
              Libur Nasional
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-orange-400" />
              Libur Madrasah
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-indigo-400" />
              Ujian / Asesmen
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
              Kegiatan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Masuk Khusus
            </span>
          </div>
        </section>

        {/* Right Panel: Selected Date + Monthly Agenda List */}
        <section className="xl:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Tanggal Dipilih
                </p>
                <h4 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatIndoDate(selectedDate)}
                </h4>
              </div>
              <span
                className={`rounded-md px-2 py-1 text-[11px] font-semibold shrink-0 ${
                  selectedDayStatus.isEffective
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {selectedDayStatus.isEffective ? 'Hari Efektif' : 'Libur'}
              </span>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">
              Status: <strong>{selectedDayStatus.statusLabel}</strong>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Catatan presensi tersimpan pada tanggal ini:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {selectedDayAttendanceCount}
              </strong>
            </p>

            {selectedDayStatus.events.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {selectedDayStatus.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold mb-1 ${
                            CALENDAR_CATEGORY_META[ev.category].badgeClass
                          }`}
                        >
                          {CALENDAR_CATEGORY_META[ev.category].label}
                        </span>
                        <p className="font-semibold text-slate-900 dark:text-white">{ev.title}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {ev.startDate === ev.endDate ? ev.startDate : `${ev.startDate} s.d. ${ev.endDate}`}
                        </p>
                        {ev.note && <p className="text-slate-500 mt-0.5">{ev.note}</p>}
                      </div>
                      {isAdmin && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditModal(ev)}
                            className="rounded px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Ubah
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus ${ev.title}`}
                            onClick={() => void handleDeleteEvent(ev)}
                            className="rounded p-1 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => openAddModal(selectedDate)}
                className="w-full rounded-lg border border-dashed border-slate-300 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                + Tambah Libur / Agenda di Tanggal Ini
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Agenda Bulan {formatIndoMonth(yearMonth)} ({monthEvents.length})
            </h4>
            {monthEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada agenda atau libur khusus pada bulan ini. Hari efektif mengikuti jadwal mingguan ({formatEffectiveDaysSummary(effectiveDays)}).
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {monthEvents.map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedDate(ev.startDate >= monthDates[0] ? ev.startDate : monthDates[0])}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{ev.title}</p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {ev.startDate === ev.endDate ? ev.startDate : `${ev.startDate} – ${ev.endDate}`}
                      </p>
                    </button>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                        CALENDAR_CATEGORY_META[ev.category].badgeClass
                      }`}
                    >
                      {CALENDAR_CATEGORY_META[ev.category].shortLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Add/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingId ? 'Ubah Agenda Kalender' : 'Tambah Libur / Agenda Pendidikan'}
              </h3>
              <button
                type="button"
                aria-label="Tutup dialog"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEvent(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Judul Agenda / Libur</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Libur Awal Ramadhan / Ujian Madrasah"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Kategori</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as CalendarEventCategory)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="libur_madrasah">Libur Madrasah / Pesantren</option>
                  <option value="libur_nasional">Libur Nasional / Cuti Bersama</option>
                  <option value="ujian">Asesmen / Ujian Madrasah (Tetap Masuk)</option>
                  <option value="kegiatan">Kegiatan Madrasah (Tetap Masuk)</option>
                  <option value="masuk_khusus">Masuk Khusus (Ganti Hari Libur)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Mulai Tanggal</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (endDate < e.target.value) setEndDate(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Sampai Tanggal</label>
                  <input
                    type="date"
                    required
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Catatan (Opsional)</label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Keterangan singkat..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="accent-bg rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Agenda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
