import { useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  Clock,
  Filter,
  RotateCcw,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { DashboardRoleFilter, DashboardSessionFilter } from '../shared/monitoring';
import type { LessonSessionId, LessonSessionSchedule } from '../shared/types';

interface ChartFilterDialogProps {
  open: boolean;
  onClose: () => void;
  roleFilter: DashboardRoleFilter;
  onRoleChange: (role: DashboardRoleFilter) => void;
  sessionFilter: DashboardSessionFilter;
  onSessionChange: (session: DashboardSessionFilter) => void;
  classFilter: string;
  onClassChange: (className: string) => void;
  availableClasses: string[];
  lessonSessions: LessonSessionSchedule[];
  activeSessionNow: LessonSessionId;
  nowHHMM: string;
  roleCounts: { siswa: number; guru: number; tendik: number };
  trendRange: 7 | 14 | 30;
  onTrendRangeChange: (days: 7 | 14 | 30) => void;
  dateRangeMode: 'preset' | 'custom';
  onDateRangeModeChange: (mode: 'preset' | 'custom') => void;
  customStartDate: string;
  onCustomStartDateChange: (iso: string) => void;
  customEndDate: string;
  onCustomEndDateChange: (iso: string) => void;
  todayDate: string;
  effectiveSpanDays: number;
  isRangeClamped: boolean;
  periodRangeLabel: string;
  onSelectCurrentMonth: () => void;
  barLayout: 'stacked' | 'grouped';
  onBarLayoutChange: (layout: 'stacked' | 'grouped') => void;
  trendViewMode: 'total' | 'role';
  onTrendViewModeChange: (mode: 'total' | 'role') => void;
  activeFilterBadge: string;
  onResetAll: () => void;
}

export function ChartFilterDialog({
  open,
  onClose,
  roleFilter,
  onRoleChange,
  sessionFilter,
  onSessionChange,
  classFilter,
  onClassChange,
  availableClasses,
  lessonSessions,
  activeSessionNow,
  nowHHMM,
  roleCounts,
  trendRange,
  onTrendRangeChange,
  dateRangeMode,
  onDateRangeModeChange,
  customStartDate,
  onCustomStartDateChange,
  customEndDate,
  onCustomEndDateChange,
  todayDate,
  effectiveSpanDays,
  isRangeClamped,
  periodRangeLabel,
  onSelectCurrentMonth,
  barLayout,
  onBarLayoutChange,
  trendViewMode,
  onTrendViewModeChange,
  activeFilterBadge,
  onResetAll,
}: ChartFilterDialogProps) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!mounted) return null;

  const totalMembers = roleCounts.siswa + roleCounts.guru + roleCounts.tendik;
  const activeSlotObj = lessonSessions.find((s) => s.id === activeSessionNow);

  const roleOptions: Array<{
    id: DashboardRoleFilter;
    label: string;
    count: number;
    dot: string;
    desc: string;
  }> = [
    {
      id: 'all',
      label: 'Semua Peran',
      count: totalMembers,
      dot: 'bg-slate-600 dark:bg-slate-300',
      desc: 'Gabungan madrasah',
    },
    {
      id: 'siswa',
      label: 'Siswa',
      count: roleCounts.siswa,
      dot: 'bg-teal-600',
      desc: 'Seluruh rombel',
    },
    {
      id: 'guru',
      label: 'Guru',
      count: roleCounts.guru,
      dot: 'bg-blue-600',
      desc: 'Dewan pengajar',
    },
    {
      id: 'tendik',
      label: 'Tendik',
      count: roleCounts.tendik,
      dot: 'bg-amber-500',
      desc: 'TU & staf',
    },
  ];

  const hasCustomFilter =
    roleFilter !== 'all' ||
    sessionFilter !== 'all' ||
    classFilter !== 'all' ||
    dateRangeMode === 'custom';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chart-filter-dialog-title"
    >
      {/* Animated Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-slate-950/45 backdrop-blur-[2px] transition-opacity duration-200 ease-out ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      />

      {/* Animated Dialog Panel */}
      <div
        className={`relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all duration-200 ease-out dark:border-slate-700/80 dark:bg-slate-900 ${
          visible
            ? 'translate-y-0 scale-100 opacity-100'
            : 'translate-y-3 scale-95 opacity-0'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg accent-soft-bg accent-text shrink-0">
                <Filter className="h-4 w-4" />
              </span>
              <div>
                <h3
                  id="chart-filter-dialog-title"
                  className="text-sm font-bold text-slate-900 dark:text-white"
                >
                  Filter Instan Grafik &amp; Tren
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Perubahan langsung diterapkan ke grafik batang, tren, dan ekspor laporan.
                </p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog filter"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="max-h-[72vh] space-y-5 overflow-y-auto px-5 py-4">
          {/* 1. Peran */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Users className="h-3.5 w-3.5 accent-text" />
                Kelompok Peran
              </span>
              <span className="text-[11px] text-slate-400">Klik untuk filter instan</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {roleOptions.map((opt) => {
                const selected = roleFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onRoleChange(opt.id);
                      onClassChange('all');
                    }}
                    className={`group rounded-xl border p-2.5 text-left transition-all duration-150 ease-out active:scale-[0.98] ${
                      selected
                        ? 'accent-border accent-soft-bg shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-full ${opt.dot}`} />
                      <span className="font-mono text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
                        {opt.count}
                      </span>
                    </div>
                    <p
                      className={`mt-1.5 text-xs font-bold ${
                        selected ? 'accent-text' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Sesi Pelajaran */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Clock className="h-3.5 w-3.5 accent-text" />
                Sesi Pelajaran
                <span className="font-mono text-[10px] font-normal text-slate-400">
                  ({nowHHMM})
                </span>
              </span>
              {activeSlotObj && (
                <button
                  type="button"
                  onClick={() => onSessionChange(activeSlotObj.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <Sparkles className="h-3 w-3" />
                  Pilih Aktif: {activeSlotObj.shortLabel}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onSessionChange('all')}
                className={`rounded-xl border px-3 py-2 text-left transition-all duration-150 active:scale-[0.98] ${
                  sessionFilter === 'all'
                    ? 'accent-border accent-soft-bg shadow-xs'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60'
                }`}
              >
                <p
                  className={`text-xs font-bold ${
                    sessionFilter === 'all' ? 'accent-text' : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  Semua Sesi
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Gabungan harian &amp; mapel
                </p>
              </button>

              <button
                type="button"
                onClick={() => onSessionChange('harian')}
                className={`rounded-xl border px-3 py-2 text-left transition-all duration-150 active:scale-[0.98] ${
                  sessionFilter === 'harian'
                    ? 'accent-border accent-soft-bg shadow-xs'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <p
                    className={`text-xs font-bold ${
                      sessionFilter === 'harian'
                        ? 'accent-text'
                        : 'text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    Harian
                  </p>
                  {activeSessionNow === 'harian' && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Aktif
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">Absen gerbang</p>
              </button>

              {lessonSessions.map((slot) => {
                const selected = sessionFilter === slot.id;
                const isLive = activeSessionNow === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => onSessionChange(slot.id)}
                    className={`rounded-xl border px-3 py-2 text-left transition-all duration-150 active:scale-[0.98] ${
                      selected
                        ? 'accent-border accent-soft-bg shadow-xs'
                        : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p
                        className={`text-xs font-bold truncate ${
                          selected ? 'accent-text' : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {slot.shortLabel}
                      </p>
                      {isLive && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Aktif
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {slot.startTime}–{slot.endTime}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Kelas / Unit & Rentang Tanggal */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="filter-dialog-class"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Kelas / Unit ({availableClasses.length})
              </label>
              <select
                id="filter-dialog-class"
                value={classFilter}
                onChange={(e) => onClassChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">Semua Kelas / Unit</option>
                {availableClasses.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <CalendarRange className="h-3.5 w-3.5 accent-text" />
                  Rentang Tanggal Grafik
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {effectiveSpanDays} hari
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => {
                      onDateRangeModeChange('preset');
                      onTrendRangeChange(days);
                    }}
                    className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                      dateRangeMode === 'preset' && trendRange === days
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {days} Hari
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onSelectCurrentMonth}
                  className="rounded-lg py-1.5 text-[11px] font-semibold text-slate-500 transition-all duration-150 hover:bg-white/60 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-900/60 dark:hover:text-slate-200"
                >
                  Bulan Ini
                </button>
                <button
                  type="button"
                  onClick={() => onDateRangeModeChange('custom')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                    dateRangeMode === 'custom'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Khusus
                </button>
              </div>

              {/* Animated Custom Date Pickers */}
              <div
                className={`grid transition-all duration-200 ease-out ${
                  dateRangeMode === 'custom'
                    ? 'mt-2.5 grid-rows-[1fr] opacity-100'
                    : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700/80 dark:bg-slate-800/60">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="filter-dialog-start-date"
                          className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Tanggal Mulai
                        </label>
                        <input
                          id="filter-dialog-start-date"
                          type="date"
                          value={customStartDate}
                          max={todayDate}
                          onChange={(e) => {
                            onDateRangeModeChange('custom');
                            if (e.target.value) onCustomStartDateChange(e.target.value);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="filter-dialog-end-date"
                          className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Tanggal Akhir
                        </label>
                        <input
                          id="filter-dialog-end-date"
                          type="date"
                          value={customEndDate}
                          max={todayDate}
                          onChange={(e) => {
                            onDateRangeModeChange('custom');
                            if (e.target.value) onCustomEndDateChange(e.target.value);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                    <p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                      <BarChart3 className="h-3 w-3 shrink-0" />
                      {isRangeClamped
                        ? 'Rentang dibatasi maksimal 92 hari agar grafik tetap mudah dibaca.'
                        : 'Maksimal 92 hari. Urutan tanggal otomatis disesuaikan bila terbalik.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4. Mode Visualisasi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
            <div>
              <span className="mb-1.5 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Tata Letak Grafik Batang
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onBarLayoutChange('stacked')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                    barLayout === 'stacked'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Tumpuk
                </button>
                <button
                  type="button"
                  onClick={() => onBarLayoutChange('grouped')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                    barLayout === 'grouped'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Jajar
                </button>
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Mode Grafik Tren (%)
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => onTrendViewModeChange('total')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                    trendViewMode === 'total'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Total (%)
                </button>
                <button
                  type="button"
                  onClick={() => onTrendViewModeChange('role')}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                    trendViewMode === 'role'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Per Peran
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Cakupan Aktif
            </p>
            <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
              {activeFilterBadge} · {periodRangeLabel}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasCustomFilter && (
              <button
                type="button"
                onClick={onResetAll}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="accent-bg rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors"
            >
              Selesai
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
