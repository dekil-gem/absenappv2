import { useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Clock,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  exportDashboardChartsExcel,
  exportDashboardChartsPdf,
} from '../lib/dashboardChartExport';
import { exportOfficialDailySummaryPdf } from '../lib/dailyPdfExport';
import type { ChartReportExportPayload } from '../shared/chartExport';
import { addDaysIso, formatEffectiveDaysSummary, getDayCalendarStatus } from '../shared/calendar';
import { summarizeAttendanceDates } from '../shared/historyMerge';
import {
  buildAutoAlphaCandidates,
  buildMultiRoleTrendData,
  buildRoleComparisonData,
  buildSessionComparisonData,
  buildWatchlistEntries,
  detectActiveLessonSession,
  filterByRoleSessionAndClass,
  getMonthStartIso,
  isDateClosedForAlpha,
  normalizeCustomDateRange,
  type ComparisonBarDatum,
  type DashboardRoleFilter,
  type DashboardSessionFilter,
  type MultiRoleTrendDatum,
  type WatchlistEntry,
} from '../shared/monitoring';
import {
  computeAttendanceSummary,
  formatWibTimestamp,
  getCurrentTimeString,
  getLessonSessionShortLabel,
  getTimeZoneShortLabel,
  getTodayDateString,
  parseLessonSession,
  resolveDailyAttendance,
  sanitizeLessonSessions,
} from '../shared/rules';
import { ChartFilterDialog } from './ChartFilterDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ReadOnlySyncMonitorPanel } from './ReadOnlySyncMonitorPanel';
import { usePortal } from './PortalContext';

function formatShortDateId(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

interface TrendDatum {
  date: string;
  label: string;
  shortLabel: string;
  Hadir: number;
  Terlambat: number;
  Izin: number;
  Sakit: number;
  Alpha: number;
  Belum: number;
  totalPresent: number;
  totalPeople: number;
  Persentase: number;
  isEffective: boolean;
  statusLabel: string;
  hasRecords: boolean;
}

interface ClassChartDatum {
  className: string;
  shortName: string;
  total: number;
  Hadir: number;
  Terlambat: number;
  'Izin/Sakit': number;
  Belum: number;
  Persentase: number;
}

interface TooltipPayloadItem<T> {
  name?: string;
  value?: number;
  color?: string;
  payload?: T;
}

function DailyBarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<TrendDatum>[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-100 shadow-lg border border-slate-700/80 min-w-[180px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5 mb-1.5">
        <span className="font-semibold font-mono">{row.date}</span>
        <span
          className={`text-[10px] font-semibold ${
            row.isEffective ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          {row.isEffective ? 'Efektif' : row.statusLabel}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-teal-600" />
            Hadir Tepat Waktu
          </span>
          <span className="font-mono font-semibold tabular-nums">{row.Hadir}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Terlambat
          </span>
          <span className="font-mono font-semibold tabular-nums">{row.Terlambat}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-blue-600" />
            Izin Penuh
          </span>
          <span className="font-mono font-semibold tabular-nums">{row.Izin}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            Sakit Penuh
          </span>
          <span className="font-mono font-semibold tabular-nums">{row.Sakit}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Alpha
          </span>
          <span className="font-mono font-semibold tabular-nums text-rose-300">{row.Alpha}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-700/80 text-slate-300">
          <span>Belum Absen</span>
          <span className="font-mono tabular-nums">{row.Belum}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-0.5 text-emerald-300 font-semibold">
          <span>Tingkat Hadir</span>
          <span className="font-mono tabular-nums">
            {row.Persentase}% ({row.totalPresent}/{row.totalPeople})
          </span>
        </div>
      </div>
    </div>
  );
}

function RateTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<TrendDatum>[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-100 shadow-lg border border-slate-700/80 min-w-[175px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5 mb-1.5">
        <span className="font-semibold font-mono">{row.date}</span>
        <span className="font-mono font-bold text-emerald-300">{row.Persentase}%</span>
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Status Hari</span>
          <span className={row.isEffective ? 'text-emerald-300 font-medium' : 'text-rose-300 font-medium'}>
            {row.isEffective ? 'Hari Efektif' : row.statusLabel}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Total Hadir</span>
          <span className="font-mono tabular-nums">
            {row.totalPresent} / {row.totalPeople}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Terlambat</span>
          <span className="font-mono tabular-nums text-amber-300">{row.Terlambat}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Izin / Sakit</span>
          <span className="font-mono tabular-nums text-sky-300">{row.Izin + row.Sakit}</span>
        </div>
      </div>
    </div>
  );
}

function ClassBarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<ClassChartDatum>[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-100 shadow-lg border border-slate-700/80 min-w-[175px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5 mb-1.5">
        <span className="font-semibold truncate max-w-[140px]">{row.className}</span>
        <span className="font-mono font-bold text-emerald-300">{row.Persentase}%</span>
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Hadir Tepat Waktu</span>
          <span className="font-mono tabular-nums text-emerald-300">{row.Hadir}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Terlambat</span>
          <span className="font-mono tabular-nums text-amber-300">{row.Terlambat}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Izin / Sakit</span>
          <span className="font-mono tabular-nums text-sky-300">{row['Izin/Sakit']}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-700/80">
          <span className="text-slate-300">Belum Absen</span>
          <span className="font-mono tabular-nums">{row.Belum} / {row.total}</span>
        </div>
      </div>
    </div>
  );
}

function MultiRoleTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<MultiRoleTrendDatum>[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-100 shadow-lg border border-slate-700/80 min-w-[180px]">
      <div className="border-b border-slate-700 pb-1.5 mb-1.5 font-semibold font-mono">
        {row.date}
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-teal-600" />
            Siswa ({row.siswaTotal})
          </span>
          <span className="font-mono font-semibold tabular-nums text-teal-300">{row.Siswa}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-blue-600" />
            Guru ({row.guruTotal})
          </span>
          <span className="font-mono font-semibold tabular-nums text-blue-300">{row.Guru}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Tendik ({row.tendikTotal})
          </span>
          <span className="font-mono font-semibold tabular-nums text-amber-300">{row.Tendik}%</span>
        </div>
      </div>
    </div>
  );
}

function ComparisonTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem<ComparisonBarDatum>[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2.5 text-xs text-slate-100 shadow-lg border border-slate-700/80 min-w-[185px]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-700 pb-1.5 mb-1.5">
        <span className="font-semibold truncate max-w-[140px]">{row.label}</span>
        <span className="font-mono font-bold text-emerald-300">{row.Persentase}%</span>
      </div>
      <div className="space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Hadir Tepat Waktu</span>
          <span className="font-mono tabular-nums text-emerald-300">{row.Hadir}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Terlambat</span>
          <span className="font-mono tabular-nums text-amber-300">{row.Terlambat}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Izin / Sakit</span>
          <span className="font-mono tabular-nums text-sky-300">{row['Izin/Sakit']}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300">Alpha</span>
          <span className="font-mono tabular-nums text-rose-300">{row.Alpha}</span>
        </div>
        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-700/80">
          <span className="text-slate-300">Belum / Total</span>
          <span className="font-mono tabular-nums">
            {row.Belum} / {row.total}
          </span>
        </div>
      </div>
    </div>
  );
}

function getInitials(name: string): string {
  const parts = name
    .replace(/^(Ust\.|Usth\.|Drs\.|H\.|Hj\.)\s*/i, '')
    .trim()
    .split(/\s+/);
  if (parts.length === 0) return 'MB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function DashboardView({
  onJumpTab,
}: {
  onJumpTab: (tab: string) => void;
}) {
  const {
    people,
    attendance,
    leaves,
    session,
    staffSettings,
    publicSettings,
    sseConnected,
    syncing,
    lastSyncedAt,
    manualSync,
    toast,
  } = usePortal();

  const settings = staffSettings ?? publicSettings;
  const alphaMode = settings.alphaMode ?? 'auto_after_checkout';
  const alphaThreshold = settings.watchlistAlphaThreshold ?? 2;
  const lateThreshold = settings.watchlistLateThreshold ?? 3;
  const windowDays = settings.watchlistWindowDays ?? 30;
  const lessonSessions = useMemo(
    () => sanitizeLessonSessions(settings.lessonSessions),
    [settings.lessonSessions]
  );

  const [dashTab, setDashTab] = useState<'overview' | 'watchlist' | 'classes' | 'activity'>('overview');
  const [roleFilter, setRoleFilter] = useState<DashboardRoleFilter>('all');
  const [sessionFilter, setSessionFilter] = useState<DashboardSessionFilter>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [trendRange, setTrendRange] = useState<7 | 14 | 30>(7);
  const [trendViewMode, setTrendViewMode] = useState<'total' | 'role'>('total');
  const [barLayout, setBarLayout] = useState<'stacked' | 'grouped'>('stacked');
  const [compareMode, setCompareMode] = useState<'class' | 'role' | 'session'>('class');
  const [classChartMode, setClassChartMode] = useState<'count' | 'rate'>('rate');
  const [watchSearch, setWatchSearch] = useState('');
  const [watchSeverity, setWatchSeverity] = useState<'all' | 'tinggi' | 'sedang'>('all');
  const [waSendingKey, setWaSendingKey] = useState<string>('');
  const [waFallbackLinks, setWaFallbackLinks] = useState<Record<string, string>>({});
  const [alphaConfirmOpen, setAlphaConfirmOpen] = useState(false);
  const [alphaMarking, setAlphaMarking] = useState(false);
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'' | 'pdf' | 'xlsx' | 'daily_pdf'>('');

  const barChartWrapRef = useRef<HTMLDivElement | null>(null);
  const trendChartWrapRef = useRef<HTMLDivElement | null>(null);
  const compareChartWrapRef = useRef<HTMLDivElement | null>(null);

  const today = getTodayDateString(new Date(), settings.timeZone);
  const nowHHMM = getCurrentTimeString(new Date(), settings.timeZone).slice(0, 5);
  const activeSessionNow = useMemo(
    () => detectActiveLessonSession(nowHHMM, lessonSessions),
    [nowHHMM, lessonSessions]
  );
  const activeSessionObj = useMemo(
    () => lessonSessions.find((s) => s.id === activeSessionNow) ?? null,
    [lessonSessions, activeSessionNow]
  );
  const yesterday = addDaysIso(today, -1);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [dateRangeMode, setDateRangeMode] = useState<'preset' | 'custom'>('preset');
  const [customStartDate, setCustomStartDate] = useState<string>(() => addDaysIso(today, -6));
  const [customEndDate, setCustomEndDate] = useState<string>(() => today);
  const activeDate = selectedDate || today;
  const isViewingToday = activeDate === today;

  const effectiveDateWindow = useMemo(() => {
    if (dateRangeMode === 'custom') {
      return normalizeCustomDateRange(customStartDate, customEndDate, today, 92, today);
    }
    return {
      startDate: addDaysIso(activeDate, -(trendRange - 1)),
      endDate: activeDate,
      spanDays: trendRange,
      clamped: false,
    };
  }, [dateRangeMode, customStartDate, customEndDate, today, activeDate, trendRange]);

  const periodRangeLabel = useMemo(() => {
    if (dateRangeMode === 'custom') {
      return `${formatShortDateId(effectiveDateWindow.startDate)}–${formatShortDateId(effectiveDateWindow.endDate)} (${effectiveDateWindow.spanDays} hari)`;
    }
    return `${trendRange} hari terakhir`;
  }, [dateRangeMode, effectiveDateWindow, trendRange]);

  const xAxisInterval =
    effectiveDateWindow.spanDays > 45
      ? 6
      : effectiveDateWindow.spanDays >= 28
        ? 3
        : effectiveDateWindow.spanDays >= 12
          ? 1
          : 0;

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    for (const p of people) {
      if (!p.active) continue;
      if (roleFilter !== 'all' && p.type !== roleFilter) continue;
      if (p.className) set.add(p.className);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [people, roleFilter]);

  const effectiveClassFilter =
    classFilter !== 'all' && availableClasses.includes(classFilter) ? classFilter : 'all';

  const barChartAnimKey = `${dateRangeMode}:${effectiveDateWindow.startDate}:${effectiveDateWindow.endDate}:${roleFilter}:${sessionFilter}:${effectiveClassFilter}:${barLayout}`;
  const trendChartAnimKey = `${dateRangeMode}:${effectiveDateWindow.startDate}:${effectiveDateWindow.endDate}:${roleFilter}:${sessionFilter}:${effectiveClassFilter}:${trendViewMode}`;
  const compareChartAnimKey = `${dateRangeMode}:${effectiveDateWindow.startDate}:${effectiveDateWindow.endDate}:${roleFilter}:${sessionFilter}:${effectiveClassFilter}:${compareMode}`;

  const filteredData = useMemo(
    () =>
      filterByRoleSessionAndClass(
        people,
        attendance,
        roleFilter,
        sessionFilter,
        effectiveClassFilter
      ),
    [people, attendance, roleFilter, sessionFilter, effectiveClassFilter]
  );

  const scopedPeople = filteredData.people;
  const scopedAttendance = filteredData.attendance;
  const savedDates = useMemo(() => summarizeAttendanceDates(scopedAttendance), [scopedAttendance]);

  const attendanceByDate = useMemo(() => {
    const map = new Map<string, typeof scopedAttendance>();
    for (const rec of scopedAttendance) {
      const list = map.get(rec.date);
      if (list) list.push(rec);
      else map.set(rec.date, [rec]);
    }
    return map;
  }, [scopedAttendance]);

  const activeDateRecords = useMemo(
    () => attendanceByDate.get(activeDate) ?? [],
    [attendanceByDate, activeDate]
  );

  const density = settings.tableDensity ?? 'normal';
  const rowPad =
    density === 'compact'
      ? 'py-2 px-3'
      : density === 'comfortable'
        ? 'py-3.5 px-4'
        : 'py-2.5 px-3.5';

  const summary = useMemo(
    () => computeAttendanceSummary(scopedPeople, activeDateRecords, activeDate, lessonSessions),
    [scopedPeople, activeDateRecords, activeDate, lessonSessions]
  );

  const todayCal = useMemo(
    () => getDayCalendarStatus(activeDate, settings.effectiveDays, settings.calendarEvents),
    [activeDate, settings.effectiveDays, settings.calendarEvents]
  );

  const isActiveDateClosedForAlpha = useMemo(
    () =>
      isDateClosedForAlpha(
        activeDate,
        today,
        nowHHMM,
        settings.checkOutStart,
        todayCal.isEffective,
        alphaMode
      ),
    [activeDate, today, nowHHMM, settings.checkOutStart, todayCal.isEffective, alphaMode]
  );

  const alphaCandidates = useMemo(
    () =>
      buildAutoAlphaCandidates(scopedPeople, activeDateRecords, activeDate, {
        className: effectiveClassFilter,
        roleFilter,
      }),
    [scopedPeople, activeDateRecords, activeDate, effectiveClassFilter, roleFilter]
  );

  const isDailySessionScope = sessionFilter === 'all' || sessionFilter === 'harian';

  const projectedAlphaToday =
    isDailySessionScope && isActiveDateClosedForAlpha && activeDateRecords.length > 0
      ? alphaCandidates.length
      : 0;

  const roleCounts = useMemo(() => {
    let siswa = 0;
    let guru = 0;
    let tendik = 0;
    for (const p of people) {
      if (!p.active) continue;
      if (p.type === 'guru') guru++;
      else if (p.type === 'tendik') tendik++;
      else siswa++;
    }
    return { siswa, guru, tendik };
  }, [people]);

  const pendingLeaves = useMemo(
    () => leaves.filter((l) => l.status === 'Menunggu').length,
    [leaves]
  );

  const trendData = useMemo<TrendDatum[]>(() => {
    const out: TrendDatum[] = [];
    for (let i = effectiveDateWindow.spanDays - 1; i >= 0; i--) {
      const dt = addDaysIso(effectiveDateWindow.endDate, -i);
      const dayRecords = attendanceByDate.get(dt) ?? [];
      const s = computeAttendanceSummary(scopedPeople, dayRecords, dt, lessonSessions);
      const cal = getDayCalendarStatus(dt, settings.effectiveDays, settings.calendarEvents);
      const closedForAlpha =
        isDailySessionScope &&
        dayRecords.length > 0 &&
        isDateClosedForAlpha(dt, today, nowHHMM, settings.checkOutStart, cal.isEffective, alphaMode);
      const projectedAlpha = closedForAlpha ? s.belumAbsen : 0;
      out.push({
        date: dt,
        label: dt === today ? 'Hari ini' : formatShortDateId(dt),
        shortLabel: dt === today ? 'Hari ini' : formatShortDateId(dt),
        Hadir: s.hadir + s.pulang,
        Terlambat: s.terlambat,
        Izin: s.izin,
        Sakit: s.sakit,
        Alpha: s.alpha + projectedAlpha,
        Belum: closedForAlpha ? 0 : s.belumAbsen,
        totalPresent: s.totalPresent,
        totalPeople: s.totalPeople,
        Persentase: s.rate,
        isEffective: cal.isEffective,
        statusLabel: cal.statusLabel,
        hasRecords: dayRecords.length > 0,
      });
    }
    return out;
  }, [
    scopedPeople,
    attendanceByDate,
    effectiveDateWindow,
    today,
    nowHHMM,
    isDailySessionScope,
    lessonSessions,
    settings.effectiveDays,
    settings.calendarEvents,
    settings.checkOutStart,
    alphaMode,
  ]);

  const activeFilterBadge = useMemo(() => {
    const roleLabel =
      roleFilter === 'all'
        ? 'Semua Peran'
        : roleFilter === 'siswa'
          ? 'Siswa'
          : roleFilter === 'guru'
            ? 'Guru'
            : 'Tendik';
    const sessionLabel =
      sessionFilter === 'all'
        ? 'Semua Sesi'
        : sessionFilter === 'harian'
          ? 'Harian'
          : getLessonSessionShortLabel(sessionFilter, lessonSessions);
    const parts = [roleLabel, sessionLabel];
    if (effectiveClassFilter !== 'all') parts.push(effectiveClassFilter);
    if (dateRangeMode === 'custom') {
      parts.push(`${formatShortDateId(effectiveDateWindow.startDate)}–${formatShortDateId(effectiveDateWindow.endDate)}`);
    }
    return parts.join(' · ');
  }, [roleFilter, sessionFilter, effectiveClassFilter, lessonSessions, dateRangeMode, effectiveDateWindow]);

  const multiRoleTrendData = useMemo(
    () =>
      buildMultiRoleTrendData(
        people,
        attendance,
        effectiveDateWindow.endDate,
        today,
        effectiveDateWindow.spanDays,
        sessionFilter,
        effectiveClassFilter,
        lessonSessions,
        dateRangeMode === 'custom' ? effectiveDateWindow.startDate : undefined
      ),
    [
      people,
      attendance,
      effectiveDateWindow,
      today,
      sessionFilter,
      effectiveClassFilter,
      lessonSessions,
      dateRangeMode,
    ]
  );

  const multiRoleAverages = useMemo(() => {
    const activeDates = new Set<string>();
    for (const rec of attendance) {
      if (sessionFilter !== 'all' && parseLessonSession(rec.sessionSlot) !== sessionFilter) continue;
      activeDates.add(rec.date);
    }
    const base = multiRoleTrendData.filter((d) => activeDates.has(d.date));
    if (base.length === 0) return { siswa: 0, guru: 0, tendik: 0 };
    return {
      siswa: Math.round(base.reduce((acc, d) => acc + d.Siswa, 0) / base.length),
      guru: Math.round(base.reduce((acc, d) => acc + d.Guru, 0) / base.length),
      tendik: Math.round(base.reduce((acc, d) => acc + d.Tendik, 0) / base.length),
    };
  }, [attendance, sessionFilter, multiRoleTrendData]);

  const roleComparisonData = useMemo(
    () =>
      buildRoleComparisonData(
        people,
        attendance,
        activeDate,
        sessionFilter,
        effectiveClassFilter,
        lessonSessions
      ),
    [people, attendance, activeDate, sessionFilter, effectiveClassFilter, lessonSessions]
  );

  const sessionComparisonData = useMemo(
    () =>
      buildSessionComparisonData(
        people,
        attendance,
        activeDate,
        roleFilter,
        effectiveClassFilter,
        lessonSessions
      ),
    [people, attendance, activeDate, roleFilter, effectiveClassFilter, lessonSessions]
  );

  const trendStats = useMemo(() => {
    const recorded = trendData.filter((d) => d.hasRecords);
    const effectiveRecorded = recorded.filter((d) => d.isEffective);
    const base = effectiveRecorded.length > 0 ? effectiveRecorded : recorded;
    const avgRate =
      base.length > 0
        ? Math.round(base.reduce((acc, d) => acc + d.Persentase, 0) / base.length)
        : 0;
    let peak: TrendDatum | null = null;
    for (const d of base) {
      if (!peak || d.Persentase > peak.Persentase) peak = d;
    }
    return {
      recordedCount: recorded.length,
      avgRate,
      peak,
    };
  }, [trendData]);

  const watchlistEntries = useMemo(
    () =>
      buildWatchlistEntries(scopedPeople, scopedAttendance, {
        schoolName: settings.schoolName,
        endDate: activeDate,
        todayDate: today,
        nowHHMM,
        checkOutStart: settings.checkOutStart,
        windowDays,
        alphaThreshold,
        lateThreshold,
        alphaMode,
        effectiveDays: settings.effectiveDays,
        calendarEvents: settings.calendarEvents,
        lessonSessions,
        roleFilter,
        classFilter: effectiveClassFilter,
      }),
    [
      scopedPeople,
      scopedAttendance,
      settings.schoolName,
      settings.checkOutStart,
      settings.effectiveDays,
      settings.calendarEvents,
      activeDate,
      today,
      nowHHMM,
      windowDays,
      alphaThreshold,
      lateThreshold,
      alphaMode,
      lessonSessions,
      roleFilter,
      effectiveClassFilter,
    ]
  );

  const filteredWatchlist = useMemo(() => {
    const q = watchSearch.trim().toLowerCase();
    return watchlistEntries.filter((entry) => {
      if (watchSeverity !== 'all' && entry.severity !== watchSeverity) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.code.toLowerCase().includes(q) ||
        entry.className.toLowerCase().includes(q)
      );
    });
  }, [watchlistEntries, watchSearch, watchSeverity]);

  const classRows = useMemo(() => {
    const byPerson = new Map<string, typeof activeDateRecords>();
    for (const rec of activeDateRecords) {
      const list = byPerson.get(rec.personId);
      if (list) list.push(rec);
      else byPerson.set(rec.personId, [rec]);
    }
    const map = new Map<
      string,
      { className: string; total: number; hadir: number; telat: number; izinSakit: number; belum: number }
    >();
    for (const p of scopedPeople) {
      if (!p.active) continue;
      if (!map.has(p.className)) {
        map.set(p.className, {
          className: p.className,
          total: 0,
          hadir: 0,
          telat: 0,
          izinSakit: 0,
          belum: 0,
        });
      }
      const bucket = map.get(p.className)!;
      bucket.total++;
      const recs = byPerson.get(p.id);
      const resolved = recs ? resolveDailyAttendance(recs, lessonSessions) : null;
      if (!resolved) bucket.belum++;
      else if (resolved.status === 'Hadir' || resolved.status === 'Pulang') bucket.hadir++;
      else if (resolved.status === 'Terlambat') bucket.telat++;
      else if (resolved.status === 'Izin' || resolved.status === 'Sakit') bucket.izinSakit++;
      else bucket.belum++;
    }
    return Array.from(map.values()).sort((a, b) => a.className.localeCompare(b.className));
  }, [scopedPeople, activeDateRecords, lessonSessions]);

  const classChartData = useMemo<ClassChartDatum[]>(
    () =>
      classRows.map((r) => ({
        className: r.className,
        shortName: r.className.length > 14 ? `${r.className.slice(0, 12)}…` : r.className,
        total: r.total,
        Hadir: r.hadir,
        Terlambat: r.telat,
        'Izin/Sakit': r.izinSakit,
        Belum: r.belum,
        Persentase: r.total > 0 ? Math.round(((r.hadir + r.telat) / r.total) * 100) : 0,
      })),
    [classRows]
  );

  const overviewClassChartData = useMemo(
    () =>
      [...classChartData]
        .sort((a, b) => b.Persentase - a.Persentase || b.total - a.total)
        .slice(0, 8),
    [classChartData]
  );

  const recentToday = useMemo(
    () =>
      [...activeDateRecords]
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
        .slice(0, 12),
    [activeDateRecords]
  );

  const handleSendFollowUp = async (
    entry: WatchlistEntry,
    recipientRole: 'parent' | 'homeroom'
  ) => {
    const key = `${entry.personId}:${recipientRole}`;
    setWaSendingKey(key);
    try {
      const res = await apiFetch<{ entry: { status: string; detail: string }; waMeUrl: string }>(
        '/api/wa/send-followup',
        {
          method: 'POST',
          body: JSON.stringify({
            personId: entry.personId,
            recipientRole,
            alphaTotal: entry.alphaTotal,
            terlambat: entry.terlambat,
            izin: entry.izin,
            sakit: entry.sakit,
            windowDays,
            rate: entry.rate,
          }),
        }
      );
      if (res.entry.status === 'Terkirim') {
        toast(`Pesan WhatsApp terkirim ke ${recipientRole === 'homeroom' ? 'Wali Kelas' : 'Ortu/Peserta'} (${entry.name}).`, 'success');
      } else {
        if (res.waMeUrl) {
          setWaFallbackLinks((prev) => ({ ...prev, [key]: res.waMeUrl }));
        }
        toast(
          'Gateway WA belum aktif / gagal — gunakan tombol "Buka wa.me" yang muncul di baris.',
          'info'
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal mengirim tindak lanjut WhatsApp.', 'error');
    } finally {
      setWaSendingKey('');
    }
  };

  const handleMarkAlphaConfirm = async () => {
    setAlphaConfirmOpen(false);
    setAlphaMarking(true);
    try {
      const res = await apiFetch<{ createdCount: number; waSentCount?: number }>(
        '/api/attendance/mark-alpha',
        {
          method: 'POST',
          body: JSON.stringify({
            date: activeDate,
            className: effectiveClassFilter,
            roleFilter,
            sendWa: Boolean(staffSettings?.waAutoSendAlpha),
          }),
        }
      );
      toast(
        `${res.createdCount} data ditandai Alpha untuk ${activeDate}${res.waSentCount ? ` (${res.waSentCount} WA terkirim)` : ''}.`,
        'success'
      );
      await manualSync(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Gagal menandai Alpha.', 'error');
    } finally {
      setAlphaMarking(false);
    }
  };

  const canScan = session?.role === 'admin' || session?.role === 'petugas';
  const hasCustomBg = Boolean(settings.assets.dashboardBgUrl);
  const surfaceClass = hasCustomBg
    ? 'bg-white/92 dark:bg-slate-900/92 backdrop-blur-[2px]'
    : 'bg-white dark:bg-slate-900';

  const alphaDisplayCount = summary.alpha + projectedAlphaToday;
  const alphaSubText =
    projectedAlphaToday > 0
      ? `${summary.alpha} tercatat · +${projectedAlphaToday} otomatis`
      : alphaMode === 'manual_only'
        ? 'Mode manual'
        : alphaMode === 'weekly_batch'
          ? 'Rekap akhir pekan'
          : `Otomatis > ${settings.checkOutStart}`;

  const kpis = [
    {
      label: 'Total Aktif',
      value: summary.totalPeople,
      sub:
        roleFilter === 'all'
          ? `${roleCounts.siswa} siswa · ${roleCounts.guru} guru · ${roleCounts.tendik} tendik`
          : `Filter: ${roleFilter}`,
      accent: 'text-slate-900 dark:text-white',
      bar: 'bg-slate-400',
      icon: Users,
    },
    {
      label: 'Hadir Tepat Waktu',
      value: summary.hadir + summary.pulang,
      sub: `${summary.rate}% total hadir`,
      accent: 'text-emerald-700 dark:text-emerald-400',
      bar: 'bg-emerald-600',
      icon: UserCheck,
    },
    {
      label: 'Terlambat',
      value: summary.terlambat,
      sub: `Lewat ${settings.checkInLate} ${getTimeZoneShortLabel(settings.timeZone)}`,
      accent: 'text-amber-700 dark:text-amber-400',
      bar: 'bg-amber-500',
      icon: Clock,
    },
    {
      label: 'Izin Resmi',
      value: summary.izin,
      sub: summary.izinSesi > 0 ? `Penuh · +${summary.izinSesi} sesi (tetap Hadir)` : 'Izin penuh hari ini',
      accent: 'text-blue-700 dark:text-blue-400',
      bar: 'bg-blue-600',
      icon: FileCheck2,
    },
    {
      label: 'Sakit',
      value: summary.sakit,
      sub: summary.sakitSesi > 0 ? `Penuh · +${summary.sakitSesi} sesi (tetap Hadir)` : 'Sakit penuh hari ini',
      accent: 'text-sky-700 dark:text-sky-400',
      bar: 'bg-sky-500',
      icon: HeartPulse,
    },
    {
      label: alphaDisplayCount > 0 ? 'Alpha / Tanpa Ket.' : 'Belum Absen',
      value: alphaDisplayCount > 0 ? alphaDisplayCount : summary.belumAbsen,
      sub: alphaDisplayCount > 0 ? alphaSubText : 'Menunggu scan QR',
      accent:
        alphaDisplayCount > 0
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-slate-600 dark:text-slate-300',
      bar: alphaDisplayCount > 0 ? 'bg-rose-500' : 'bg-slate-300 dark:bg-slate-600',
      icon: UserMinus,
    },
  ];

  const totalPct = summary.totalPeople > 0 ? summary.rate : 0;
  const onTimePct =
    summary.totalPeople > 0
      ? Math.round(((summary.hadir + summary.pulang) / summary.totalPeople) * 100)
      : 0;
  const latePct =
    summary.totalPeople > 0 ? Math.round((summary.terlambat / summary.totalPeople) * 100) : 0;
  const excusePct =
    summary.totalPeople > 0
      ? Math.round(((summary.izin + summary.sakit) / summary.totalPeople) * 100)
      : 0;

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Clean Header Card */}
      <section
        className={`rounded-xl border border-slate-200 dark:border-slate-800 p-5 ${surfaceClass} flex flex-col lg:flex-row lg:items-center justify-between gap-4`}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          {settings.assets.logoUrl ? (
            <img
              src={settings.assets.logoUrl}
              alt={`Logo ${settings.schoolName}`}
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-xl object-contain p-0.5 border border-slate-200 dark:border-slate-700 bg-white shrink-0"
            />
          ) : null}
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide accent-text truncate">
              {settings.foundationName}
            </p>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white leading-tight truncate">
              {session?.role === 'wali_kelas'
                ? session.assignedClass === 'Guru & Tendik' ||
                  session.assignedClass === 'Dewan Guru' ||
                  session.assignedClass === 'Staf TU / Tendik'
                  ? `Kontrol Kehadiran ${session.assignedClass} (KTU / Kepsek)`
                  : `Dasbor Kelas ${session.assignedClass}`
                : `Dasbor Kehadiran — ${settings.schoolName}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>
                Tanggal <span className="font-mono font-medium">{activeDate}</span>
                {!isViewingToday ? ' (Arsip Harian)' : ''}
              </span>
              <span>·</span>
              <button
                type="button"
                onClick={() => onJumpTab('calendar')}
                className={`inline-flex items-center gap-1 font-semibold hover:underline ${
                  todayCal.isEffective ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                <CalendarDays className="h-3 w-3" />
                {todayCal.isEffective ? 'Hari Efektif' : todayCal.statusLabel}
              </button>
              <span>· Masuk: {formatEffectiveDaysSummary(settings.effectiveDays)}</span>
              {savedDates.length > 0 && (
                <>
                  <span>·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    {savedDates.length} hari tersimpan ({attendance.length} catatan)
                  </span>
                </>
              )}
              {sseConnected ? <span>· Sinkron aktif</span> : null}
              {lastSyncedAt ? <span>({lastSyncedAt})</span> : null}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedDate(yesterday)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  activeDate === yesterday
                    ? 'accent-bg border-transparent'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                Kemarin
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(today)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  isViewingToday
                    ? 'accent-bg border-transparent'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                Hari Ini
              </button>
              <input
                type="date"
                aria-label="Pilih tanggal riwayat absensi"
                value={activeDate}
                max={today}
                onChange={(e) => setSelectedDate(e.target.value || today)}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void manualSync(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan'}
          </button>
          <button
            type="button"
            onClick={() => onJumpTab('leaves')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Izin Menunggu ({pendingLeaves})
          </button>
          {canScan && (
            <button
              type="button"
              onClick={() => onJumpTab('scan')}
              className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <QrCode className="h-3.5 w-3.5" />
              Mulai Scan QR
            </button>
          )}
        </div>
      </section>

      {/* KPI Strip — Balanced, crisp, zero clutter */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className={`rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden ${surfaceClass}`}
            >
              <div className={`h-0.5 w-full ${kpi.bar}`} aria-hidden="true" />
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                    {kpi.label}
                  </p>
                  <Icon className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                </div>
                <p className={`mt-2 text-2xl font-bold font-mono tabular-nums ${kpi.accent}`}>
                  {kpi.value}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {kpi.sub}
                </p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Attendance Progress Summary Bar */}
      <section className={`rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-4 ${surfaceClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
          <div className="flex items-baseline gap-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {isViewingToday ? 'Capaian Kehadiran Hari Ini' : `Capaian Kehadiran Tanggal ${activeDate}`}
            </h3>
            <span className="font-mono text-lg font-bold tabular-nums accent-text">
              {totalPct}%
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              Tepat waktu <strong className="font-mono tabular-nums">{onTimePct}%</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              Terlambat <strong className="font-mono tabular-nums">{latePct}%</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-blue-500" />
              Izin/Sakit <strong className="font-mono tabular-nums">{excusePct}%</strong>
            </span>
          </div>
        </div>
        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
          <div
            className="h-full bg-emerald-600 transition-all duration-300"
            style={{ width: `${onTimePct}%` }}
          />
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{ width: `${latePct}%` }}
          />
          <div
            className="h-full bg-blue-500 transition-all duration-300"
            style={{ width: `${excusePct}%` }}
          />
        </div>
      </section>

      {/* Role, Lesson Session & Class Filter Bar */}
      <section
        className={`rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3 ${surfaceClass} flex flex-col xl:flex-row xl:items-center justify-between gap-3`}
        aria-label="Filter dasbor kehadiran"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterDialogOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
              roleFilter !== 'all' || sessionFilter !== 'all' || effectiveClassFilter !== 'all'
                ? 'accent-border accent-soft-bg accent-text'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filter Grafik
            {(() => {
              const count =
                (roleFilter !== 'all' ? 1 : 0) +
                (sessionFilter !== 'all' ? 1 : 0) +
                (effectiveClassFilter !== 'all' ? 1 : 0);
              return count > 0 ? (
                <span className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full accent-bg px-1 text-[10px] font-bold">
                  {count}
                </span>
              ) : null;
            })()}
          </button>

          <div
            className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800"
            role="group"
            aria-label="Filter peran"
          >
            {([
              { id: 'all', label: 'Semua' },
              { id: 'siswa', label: 'Siswa' },
              { id: 'guru', label: 'Guru' },
              { id: 'tendik', label: 'Tendik' },
            ] as Array<{ id: DashboardRoleFilter; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRoleFilter(opt.id);
                  setClassFilter('all');
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all duration-150 ${
                  roleFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter sesi pelajaran"
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value as DashboardSessionFilter)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">Semua Sesi</option>
            <option value="harian">
              Harian (Gerbang){activeSessionNow === 'harian' ? ' · Aktif' : ''}
            </option>
            {lessonSessions.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {slot.shortLabel} ({slot.startTime}–{slot.endTime})
                {activeSessionNow === slot.id ? ' · Aktif' : ''}
              </option>
            ))}
          </select>

          {activeSessionObj && sessionFilter !== activeSessionObj.id && (
            <button
              type="button"
              onClick={() => setSessionFilter(activeSessionObj.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300 whitespace-nowrap"
            >
              <Sparkles className="h-3 w-3" />
              Sesi Aktif: {activeSessionObj.shortLabel}
            </button>
          )}

          <select
            aria-label="Filter kelas atau unit"
            value={effectiveClassFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 max-w-[190px]"
          >
            <option value="all">Semua Kelas / Unit ({availableClasses.length})</option>
            {availableClasses.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={() => {
              const payload: ChartReportExportPayload = {
                schoolName: settings.schoolName,
                foundationName: settings.foundationName,
                academicYear: settings.academicYear,
                activeDate,
                printedAtLabel: formatWibTimestamp(new Date()),
                trendRange: effectiveDateWindow.spanDays,
                roleFilter,
                sessionFilter,
                sessionLabel:
                  sessionFilter === 'all'
                    ? 'Semua Sesi'
                    : sessionFilter === 'harian'
                      ? 'Harian (Gerbang)'
                      : getLessonSessionShortLabel(sessionFilter, lessonSessions),
                classFilter: effectiveClassFilter,
                isDailySessionScope,
                trendRows: trendData,
                multiRoleRows: multiRoleTrendData,
                roleComparison: roleComparisonData,
                sessionComparison: sessionComparisonData,
                classComparison: classChartData,
              };
              setExportingFormat('pdf');
              void exportDashboardChartsPdf(payload, {
                barChartEl: barChartWrapRef.current,
                trendChartEl: trendChartWrapRef.current,
                compareChartEl: compareChartWrapRef.current,
              })
                .then((file) => toast(`Laporan PDF berhasil diunduh: ${file}`, 'success'))
                .catch((err: unknown) =>
                  toast(err instanceof Error ? err.message : 'Gagal mengekspor PDF.', 'error')
                )
                .finally(() => setExportingFormat(''));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50 disabled:opacity-60 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingFormat === 'pdf' ? 'Menyiapkan PDF...' : 'Ekspor PDF'}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={() => {
              setExportingFormat('daily_pdf');
              void exportOfficialDailySummaryPdf({
                settings,
                date: activeDate,
                sessionFilter,
                classFilter: effectiveClassFilter,
                people,
                attendance,
              })
                .then(({ filename, documentId }) =>
                  toast(`PDF Harian Resmi diunduh: ${filename} (ID: ${documentId})`, 'success')
                )
                .catch((err: unknown) =>
                  toast(err instanceof Error ? err.message : 'Gagal membuat PDF harian resmi.', 'error')
                )
                .finally(() => setExportingFormat(''));
            }}
            title="Unduh ringkasan harian otomatis PDF dengan kop resmi madrasah, rekap peran/kelas, dan tanda tangan digital Kepala Madrasah"
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 disabled:opacity-60 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingFormat === 'daily_pdf' ? 'Menyusun PDF Resmi...' : 'PDF Harian Resmi'}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== ''}
            onClick={() => {
              const payload: ChartReportExportPayload = {
                schoolName: settings.schoolName,
                foundationName: settings.foundationName,
                academicYear: settings.academicYear,
                activeDate,
                printedAtLabel: formatWibTimestamp(new Date()),
                trendRange: effectiveDateWindow.spanDays,
                roleFilter,
                sessionFilter,
                sessionLabel:
                  sessionFilter === 'all'
                    ? 'Semua Sesi'
                    : sessionFilter === 'harian'
                      ? 'Harian (Gerbang)'
                      : getLessonSessionShortLabel(sessionFilter, lessonSessions),
                classFilter: effectiveClassFilter,
                isDailySessionScope,
                trendRows: trendData,
                multiRoleRows: multiRoleTrendData,
                roleComparison: roleComparisonData,
                sessionComparison: sessionComparisonData,
                classComparison: classChartData,
              };
              setExportingFormat('xlsx');
              void exportDashboardChartsExcel(payload)
                .then((file) => toast(`Laporan Excel berhasil diunduh: ${file}`, 'success'))
                .catch((err: unknown) =>
                  toast(err instanceof Error ? err.message : 'Gagal mengekspor Excel.', 'error')
                )
                .finally(() => setExportingFormat(''));
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50 disabled:opacity-60 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {exportingFormat === 'xlsx' ? 'Menyiapkan Excel...' : 'Ekspor Excel'}
          </button>
          {canScan &&
            isDailySessionScope &&
            todayCal.isEffective &&
            alphaCandidates.length > 0 &&
            isActiveDateClosedForAlpha && (
            <button
              type="button"
              disabled={alphaMarking}
              onClick={() => setAlphaConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50 disabled:opacity-60 whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {alphaMarking ? 'Mencatat...' : `Catat Alpha (${alphaCandidates.length})`}
            </button>
          )}
          {(roleFilter !== 'all' || sessionFilter !== 'all' || effectiveClassFilter !== 'all' || dateRangeMode === 'custom') && (
            <button
              type="button"
              onClick={() => {
                setRoleFilter('all');
                setSessionFilter('all');
                setClassFilter('all');
                setDateRangeMode('preset');
              }}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white underline whitespace-nowrap"
            >
              Reset Filter
            </button>
          )}
        </div>
      </section>

      {/* Horizontal Section Tabs (reduces vertical scroll) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full" role="tablist" aria-label="Tampilan dasbor">
          {([
            { id: 'overview', label: 'Grafik & Aktivitas' },
            { id: 'watchlist', label: `Daftar Pantauan (${watchlistEntries.length})` },
            { id: 'classes', label: `Rekap Per Kelas (${classRows.length})` },
            { id: 'activity', label: `Riwayat ${isViewingToday ? 'Hari Ini' : activeDate.slice(5)} (${recentToday.length})` },
          ] as Array<{ id: 'overview' | 'watchlist' | 'classes' | 'activity'; label: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={dashTab === tab.id}
              onClick={() => setDashTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dashTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white font-semibold'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onJumpTab('calendar')}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
          >
            Kalender Pendidikan
          </button>
          <button
            type="button"
            onClick={() => onJumpTab('cards')}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap"
          >
            Laporan &amp; Excel
          </button>
        </div>
      </div>

      {/* Analytics Row: Bar Chart + Live Activity */}
      {(dashTab === 'overview' || dashTab === 'activity') && (
      <div className="space-y-5">
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {dashTab === 'overview' && (
          <div className={`xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 p-5 ${surfaceClass}`}>
            <div className="mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <BarChart3 className="h-4 w-4 accent-text shrink-0" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Grafik Batang Rekapitulasi Harian
                  </h3>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {activeFilterBadge}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Rincian hadir tepat waktu, terlambat, izin, dan sakit ({periodRangeLabel}).
                  <span className="ml-1.5 font-mono text-[11px]">
                    Jam {settings.checkInStart}–{settings.checkOutStart}
                  </span>
                  {!isDailySessionScope && (
                    <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-medium">
                      · Mode sesi pelajaran (tanpa proyeksi Alpha harian)
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <div
                  className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800"
                  role="group"
                  aria-label="Rentang hari grafik"
                >
                  {([7, 14, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        setDateRangeMode('preset');
                        setTrendRange(days);
                      }}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold chart-chip-transition ${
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
                    onClick={() => {
                      setDateRangeMode('custom');
                      setFilterDialogOpen(true);
                    }}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold chart-chip-transition ${
                      dateRangeMode === 'custom'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    Khusus
                  </button>
                </div>
                <div
                  className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800"
                  role="group"
                  aria-label="Mode tampilan batang"
                >
                  <button
                    type="button"
                    onClick={() => setBarLayout('stacked')}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold chart-chip-transition ${
                      barLayout === 'stacked'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    Tumpuk
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarLayout('grouped')}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold chart-chip-transition ${
                      barLayout === 'grouped'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    Jajar
                  </button>
                </div>
              </div>
            </div>
            <div ref={barChartWrapRef} className="h-64 w-full">
              <div key={barChartAnimKey} className="h-full w-full chart-filter-animate">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={trendData}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  barCategoryGap={effectiveDateWindow.spanDays >= 28 ? '18%' : '26%'}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    interval={xAxisInterval}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                    content={<DailyBarTooltip />}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Bar
                    dataKey="Hadir"
                    name="Hadir Tepat Waktu"
                    fill="#0f766e"
                    stackId={barLayout === 'stacked' ? 'daily' : undefined}
                    radius={barLayout === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive
                    animationBegin={0}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Terlambat"
                    name="Terlambat"
                    fill="#d97706"
                    stackId={barLayout === 'stacked' ? 'daily' : undefined}
                    radius={barLayout === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive
                    animationBegin={45}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Izin"
                    name="Izin"
                    fill="#2563eb"
                    stackId={barLayout === 'stacked' ? 'daily' : undefined}
                    radius={barLayout === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive
                    animationBegin={90}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Sakit"
                    name="Sakit"
                    fill="#0ea5e9"
                    stackId={barLayout === 'stacked' ? 'daily' : undefined}
                    radius={barLayout === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive
                    animationBegin={135}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="Alpha"
                    name="Alpha"
                    fill="#e11d48"
                    stackId={barLayout === 'stacked' ? 'daily' : undefined}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive
                    animationBegin={180}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
              </div>
            </div>
            {trendStats.recordedCount <= 1 && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Saat ini baru {trendStats.recordedCount} hari memiliki data absensi pada rentang {effectiveDateWindow.spanDays} hari. Grafik otomatis bertambah setiap hari aktif.
              </p>
            )}
          </div>
          )}

          <div
            className={`${dashTab === 'activity' ? 'xl:col-span-12' : 'xl:col-span-5'} rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden ${surfaceClass}`}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Aktivitas Terbaru {isViewingToday ? 'Hari Ini' : formatShortDateId(activeDate)}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pembaruan otomatis tanpa muat ulang halaman.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onJumpTab('directory')}
                className="text-xs font-semibold accent-text inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:underline"
              >
                Direktori <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {recentToday.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <p>
                  {isViewingToday
                    ? 'Belum ada catatan kehadiran hari ini.'
                    : `Belum ada catatan kehadiran tersimpan pada ${activeDate}.`}
                </p>
                {isViewingToday && canScan && (
                  <button
                    type="button"
                    onClick={() => onJumpTab('scan')}
                    className="mt-3 text-xs font-semibold accent-text underline"
                  >
                    Lakukan scan QR pertama
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-72">
                {recentToday.map((item) => {
                  const statusColor =
                    item.status === 'Hadir' || item.status === 'Pulang'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : item.status === 'Terlambat'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-blue-700 dark:text-blue-400';
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-8 w-8 rounded-full accent-soft-bg accent-text flex items-center justify-center text-[11px] font-bold shrink-0">
                          {getInitials(item.name)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.className}
                            {parseLessonSession(item.sessionSlot) !== 'harian'
                              ? ` · ${getLessonSessionShortLabel(item.sessionSlot, settings.lessonSessions)}`
                              : ''}
                            {' · '}
                            {item.method}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-xs font-semibold ${statusColor}`}>{item.status}</p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.checkOutTime || item.checkInTime || '—'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Second Analytics Row: % Trend (Total / Per Peran) + Comparison (Kelas / Peran / Sesi) */}
        {dashTab === 'overview' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className={`xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 p-5 ${surfaceClass}`}>
              <div className="mb-4 flex flex-col gap-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <TrendingUp className="h-4 w-4 accent-text shrink-0" />
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        Tren Persentase Kehadiran Harian (%)
                      </h3>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {trendViewMode === 'role'
                          ? sessionFilter === 'all'
                            ? 'Semua Sesi'
                            : sessionFilter === 'harian'
                              ? 'Harian'
                              : getLessonSessionShortLabel(sessionFilter, lessonSessions)
                          : activeFilterBadge}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {trendViewMode === 'role'
                        ? 'Perbandingan laju kehadiran harian Siswa, Guru, dan Tendik terhadap target 90%.'
                        : 'Garis putus-putus menandai target kehadiran madrasah 90%.'}
                    </p>
                  </div>
                  <div
                    className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 shrink-0 self-start"
                    role="group"
                    aria-label="Mode tren kehadiran"
                  >
                    <button
                      type="button"
                      onClick={() => setTrendViewMode('total')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold chart-chip-transition whitespace-nowrap ${
                        trendViewMode === 'total'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Total (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendViewMode('role')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold chart-chip-transition whitespace-nowrap ${
                        trendViewMode === 'role'
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Per Peran
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-5 text-left">
                  {trendViewMode === 'total' ? (
                    <>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          Rata-rata
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {trendStats.avgRate}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          Tertinggi
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {trendStats.peak ? `${trendStats.peak.Persentase}%` : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          Tercatat
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-700 dark:text-slate-300">
                          {trendStats.recordedCount}/{effectiveDateWindow.spanDays}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-teal-600 dark:text-teal-400">
                          Rata-rata Siswa
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {multiRoleAverages.siswa}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-blue-600 dark:text-blue-400">
                          Rata-rata Guru
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {multiRoleAverages.guru}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">
                          Rata-rata Tendik
                        </p>
                        <p className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {multiRoleAverages.tendik}%
                        </p>
                      </div>
                    </>
                  )}
                </div>
              </div>
              <div ref={trendChartWrapRef} className="h-64 w-full">
                <div key={trendChartAnimKey} className="h-full w-full chart-filter-animate">
                <ResponsiveContainer width="100%" height="100%">
                  {trendViewMode === 'total' ? (
                    <AreaChart data={trendData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="attendanceRateFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0f766e" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#0f766e" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        interval={xAxisInterval}
                      />
                      <YAxis
                        domain={[0, 100]}
                        ticks={[0, 25, 50, 75, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine
                        y={90}
                        stroke="#059669"
                        strokeDasharray="4 4"
                        strokeOpacity={0.75}
                        label={{
                          value: 'Target 90%',
                          position: 'insideTopRight',
                          fill: '#059669',
                          fontSize: 10,
                        }}
                      />
                      <Tooltip content={<RateTrendTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="Persentase"
                        name="Kehadiran (%)"
                        stroke="#0f766e"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#attendanceRateFill)"
                        dot={{ r: effectiveDateWindow.spanDays >= 28 ? 2 : 3.5, fill: '#0f766e', strokeWidth: 0 }}
                        activeDot={{ r: 5, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 2 }}
                        isAnimationActive
                        animationDuration={540}
                        animationEasing="ease-out"
                      />
                    </AreaChart>
                  ) : (
                    <LineChart data={multiRoleTrendData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        interval={xAxisInterval}
                      />
                      <YAxis
                        domain={[0, 100]}
                        ticks={[0, 25, 50, 75, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine
                        y={90}
                        stroke="#059669"
                        strokeDasharray="4 4"
                        strokeOpacity={0.7}
                        label={{
                          value: 'Target 90%',
                          position: 'insideTopRight',
                          fill: '#059669',
                          fontSize: 10,
                        }}
                      />
                      <Tooltip content={<MultiRoleTrendTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                      <Line
                        type="monotone"
                        dataKey="Siswa"
                        name="Siswa (%)"
                        stroke="#0f766e"
                        strokeWidth={2.5}
                        dot={{ r: effectiveDateWindow.spanDays >= 28 ? 2 : 3, fill: '#0f766e', strokeWidth: 0 }}
                        activeDot={{ r: 5, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 2 }}
                        isAnimationActive
                        animationBegin={0}
                        animationDuration={540}
                        animationEasing="ease-out"
                      />
                      <Line
                        type="monotone"
                        dataKey="Guru"
                        name="Guru (%)"
                        stroke="#2563eb"
                        strokeWidth={2.5}
                        dot={{ r: effectiveDateWindow.spanDays >= 28 ? 2 : 3, fill: '#2563eb', strokeWidth: 0 }}
                        activeDot={{ r: 5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                        isAnimationActive
                        animationBegin={70}
                        animationDuration={540}
                        animationEasing="ease-out"
                      />
                      <Line
                        type="monotone"
                        dataKey="Tendik"
                        name="Tendik (%)"
                        stroke="#d97706"
                        strokeWidth={2.5}
                        dot={{ r: effectiveDateWindow.spanDays >= 28 ? 2 : 3, fill: '#d97706', strokeWidth: 0 }}
                        activeDot={{ r: 5, fill: '#d97706', stroke: '#ffffff', strokeWidth: 2 }}
                        isAnimationActive
                        animationBegin={140}
                        animationDuration={540}
                        animationEasing="ease-out"
                      />
                    </LineChart>
                  )}
                </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className={`xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col ${surfaceClass}`}>
              <div className="mb-3 flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {compareMode === 'class'
                        ? 'Perbandingan Kelas / Unit'
                        : compareMode === 'role'
                          ? 'Perbandingan Per Peran'
                          : 'Perbandingan Sesi Pelajaran'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {compareMode === 'class'
                        ? `Top ${overviewClassChartData.length} dari ${classRows.length} kelas aktif (${isViewingToday ? 'hari ini' : formatShortDateId(activeDate)}).`
                        : compareMode === 'role'
                          ? `Persentase kehadiran Siswa, Guru, & Tendik (${isViewingToday ? 'hari ini' : formatShortDateId(activeDate)}).`
                          : `Persentase kehadiran Harian & tiap jam pelajaran (${isViewingToday ? 'hari ini' : formatShortDateId(activeDate)}).`}
                    </p>
                  </div>
                  {compareMode === 'class' && (
                    <button
                      type="button"
                      onClick={() => setDashTab('classes')}
                      className="text-xs font-semibold accent-text inline-flex items-center gap-1 whitespace-nowrap shrink-0 hover:underline"
                    >
                      Semua <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div
                  className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 self-start"
                  role="group"
                  aria-label="Mode perbandingan grafik"
                >
                  {([
                    { id: 'class', label: 'Kelas' },
                    { id: 'role', label: 'Peran' },
                    { id: 'session', label: 'Sesi' },
                  ] as const).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setCompareMode(mode.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold chart-chip-transition whitespace-nowrap ${
                        compareMode === mode.id
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
              {compareMode === 'class' ? (
                overviewClassChartData.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 py-10">
                    Belum ada data kelas terdaftar.
                  </div>
                ) : (
                  <div ref={compareChartWrapRef} className="h-64 w-full">
                    <div key={compareChartAnimKey} className="h-full w-full chart-filter-animate">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={overviewClassChartData}
                        layout="vertical"
                        margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.24)" horizontal={false} />
                        <XAxis
                          type="number"
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="shortName"
                          width={92}
                          tick={{ fontSize: 11, fill: '#475569' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                          content={<ClassBarTooltip />}
                        />
                        <Bar
                          dataKey="Persentase"
                          name="% Kehadiran"
                          fill="#0f766e"
                          radius={[0, 4, 4, 0]}
                          maxBarSize={18}
                          isAnimationActive
                          animationDuration={500}
                          animationEasing="ease-out"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                    </div>
                  </div>
                )
              ) : (
                <div ref={compareChartWrapRef} className="h-64 w-full">
                  <div key={compareChartAnimKey} className="h-full w-full chart-filter-animate">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={compareMode === 'role' ? roleComparisonData : sessionComparisonData}
                      layout="vertical"
                      margin={{ top: 4, right: 20, left: 4, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.24)" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={84}
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(148,163,184,0.12)' }}
                        content={<ComparisonTooltip />}
                      />
                      <Bar
                        dataKey="Persentase"
                        name="% Kehadiran"
                        radius={[0, 4, 4, 0]}
                        maxBarSize={24}
                        isAnimationActive
                        animationDuration={500}
                        animationEasing="ease-out"
                      >
                        {(compareMode === 'role' ? roleComparisonData : sessionComparisonData).map(
                          (entry, idx) => {
                            const color =
                              compareMode === 'role'
                                ? entry.key === 'guru'
                                  ? '#2563eb'
                                  : entry.key === 'tendik'
                                    ? '#d97706'
                                    : '#0f766e'
                                : idx === 0
                                  ? '#0f766e'
                                  : ['#2563eb', '#0284c7', '#7c3aed', '#d97706'][
                                      (idx - 1) % 4
                                    ];
                            return <Cell key={entry.key} fill={color} />;
                          }
                        )}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {dashTab === 'overview' && session?.role === 'admin' && (
          <ReadOnlySyncMonitorPanel
            onOpenSettings={() => onJumpTab('excel')}
            onOpenSchedules={() => onJumpTab('schedules')}
            surfaceClass={surfaceClass}
          />
        )}
      </div>
      )}

      {/* Rekap per Kelas / Unit with Recharts Bar Chart + Visual Completion Bars */}
      {dashTab === 'classes' && (
      <div className="space-y-5">
        {classChartData.length > 0 && (
          <div className={`rounded-xl border border-slate-200 dark:border-slate-800 p-5 ${surfaceClass}`}>
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Grafik Kehadiran per Kelas / Unit
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Visualisasi seluruh kelas aktif pada tanggal {activeDate}.
                </p>
              </div>
              <div
                className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800 shrink-0 self-start sm:self-auto"
                role="group"
                aria-label="Mode grafik kelas"
              >
                <button
                  type="button"
                  onClick={() => setClassChartMode('rate')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    classChartMode === 'rate'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Persentase (%)
                </button>
                <button
                  type="button"
                  onClick={() => setClassChartMode('count')}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    classChartMode === 'count'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Jumlah Orang
                </button>
              </div>
            </div>
            <div className="w-full overflow-x-auto">
              <div className="h-72 min-w-[560px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {classChartMode === 'rate' ? (
                    <BarChart data={classChartData} margin={{ top: 8, right: 12, left: -12, bottom: 28 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                      <XAxis
                        dataKey="shortName"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        angle={-25}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine y={90} stroke="#059669" strokeDasharray="4 4" strokeOpacity={0.7} />
                      <Tooltip cursor={{ fill: 'rgba(148,163,184,0.12)' }} content={<ClassBarTooltip />} />
                      <Bar dataKey="Persentase" name="Kehadiran (%)" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  ) : (
                    <BarChart data={classChartData} margin={{ top: 8, right: 12, left: -12, bottom: 28 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" vertical={false} />
                      <XAxis
                        dataKey="shortName"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        angle={-25}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip cursor={{ fill: 'rgba(148,163,184,0.12)' }} content={<ClassBarTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="Hadir" name="Hadir" fill="#0f766e" stackId="cls" maxBarSize={32} />
                      <Bar dataKey="Terlambat" name="Terlambat" fill="#d97706" stackId="cls" maxBarSize={32} />
                      <Bar dataKey="Izin/Sakit" name="Izin/Sakit" fill="#2563eb" stackId="cls" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

      <div className={`rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden ${surfaceClass}`}>
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Rekap Kehadiran per Kelas / Unit
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {settings.schoolName} · Tahun Ajaran {settings.academicYear}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpTab('cards')}
            className="text-xs font-semibold accent-text hover:underline whitespace-nowrap shrink-0"
          >
            Cetak Laporan A4
          </button>
        </div>
        <div className="max-h-[55vh] overflow-auto">
          <table className="w-full text-sm text-left">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className={rowPad}>Kelas / Unit</th>
                <th className={`${rowPad} text-right`}>Total</th>
                <th className={`${rowPad} text-right`}>Hadir</th>
                <th className={`${rowPad} text-right`}>Terlambat</th>
                <th className={`${rowPad} text-right`}>Izin / Sakit</th>
                <th className={`${rowPad} text-right`}>Belum Absen</th>
                <th className={`${rowPad} text-right w-44`}>Capaian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {classRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                    Belum ada data kelas terdaftar.
                  </td>
                </tr>
              ) : (
                classRows.map((row) => {
                  const pct =
                    row.total > 0 ? Math.round(((row.hadir + row.telat) / row.total) * 100) : 0;
                  return (
                    <tr
                      key={row.className}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className={`${rowPad} font-medium text-slate-900 dark:text-slate-100`}>
                        {row.className}
                      </td>
                      <td className={`${rowPad} text-right font-mono tabular-nums`}>{row.total}</td>
                      <td className={`${rowPad} text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400`}>
                        {row.hadir}
                      </td>
                      <td className={`${rowPad} text-right font-mono tabular-nums text-amber-700 dark:text-amber-400`}>
                        {row.telat}
                      </td>
                      <td className={`${rowPad} text-right font-mono tabular-nums text-blue-700 dark:text-blue-400`}>
                        {row.izinSakit}
                      </td>
                      <td className={`${rowPad} text-right font-mono tabular-nums text-slate-500 dark:text-slate-400`}>
                        {row.belum}
                      </td>
                      <td className={rowPad}>
                        <div className="flex items-center justify-end gap-2.5">
                          <div className="hidden sm:block h-1.5 w-20 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums font-semibold w-9 text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </div>
      )}

      {/* Early-Warning Watchlist Tab */}
      {dashTab === 'watchlist' && (
        <div className={`rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden ${surfaceClass}`}>
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Daftar Pantauan Otomatis &amp; Tindak Lanjut WhatsApp
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Menampilkan peserta dengan minimal <strong>{alphaThreshold} Alpha</strong> atau{' '}
                <strong>{lateThreshold} Terlambat</strong> dalam <strong>{windowDays} hari</strong> terakhir.
                {staffSettings?.waTokenConfigured
                  ? ' Gateway WA aktif (cadangan tautan wa.me otomatis tersedia).'
                  : ' Gateway WA belum aktif — tombol otomatis menyediakan tautan wa.me siap kirim.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={watchSearch}
                  onChange={(e) => setWatchSearch(e.target.value)}
                  placeholder="Cari nama / kode / kelas..."
                  className="rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 w-48"
                />
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800" role="group" aria-label="Filter tingkat risiko">
                {([
                  { id: 'all', label: 'Semua' },
                  { id: 'tinggi', label: 'Tinggi' },
                  { id: 'sedang', label: 'Sedang' },
                ] as const).map((sev) => (
                  <button
                    key={sev.id}
                    type="button"
                    onClick={() => setWatchSeverity(sev.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      watchSeverity === sev.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {sev.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className={rowPad}>Peserta</th>
                  <th className={rowPad}>Kelas / Peran</th>
                  <th className={`${rowPad} text-right`}>Alpha</th>
                  <th className={`${rowPad} text-right`}>Terlambat</th>
                  <th className={`${rowPad} text-right`}>Izin/Sakit</th>
                  <th className={`${rowPad} text-right`}>Hadir %</th>
                  <th className={rowPad}>Tindak Lanjut WA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredWatchlist.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-slate-500 dark:text-slate-400">
                      {watchlistEntries.length === 0
                        ? `Tidak ada peserta yang mencapai batas pantauan (≥${alphaThreshold} Alpha atau ≥${lateThreshold} Terlambat) pada ${windowDays} hari terakhir.`
                        : 'Tidak ada data yang cocok dengan pencarian atau filter risiko.'}
                    </td>
                  </tr>
                ) : (
                  filteredWatchlist.map((entry) => {
                    const parentKey = `${entry.personId}:parent`;
                    const homeroomKey = `${entry.personId}:homeroom`;
                    const parentFallback = waFallbackLinks[parentKey];
                    const homeroomFallback = waFallbackLinks[homeroomKey];
                    return (
                      <tr
                        key={entry.personId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className={rowPad}>
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                entry.severity === 'tinggi' ? 'bg-rose-500' : 'bg-amber-500'
                              }`}
                              title={entry.severity === 'tinggi' ? 'Risiko Tinggi' : 'Risiko Sedang'}
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {entry.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {entry.code || '—'} · {entry.reasons.join(' · ')}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className={rowPad}>
                          <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                            {entry.className}
                          </p>
                          <p className="text-[11px] text-slate-500 capitalize">{entry.type}</p>
                        </td>
                        <td className={`${rowPad} text-right font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400`}>
                          {entry.alphaTotal}
                          {entry.alphaProjected > 0 && (
                            <span className="block text-[10px] font-normal text-slate-400">
                              ({entry.alphaRecorded}+{entry.alphaProjected} ot.)
                            </span>
                          )}
                        </td>
                        <td className={`${rowPad} text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400`}>
                          {entry.terlambat}
                        </td>
                        <td className={`${rowPad} text-right font-mono tabular-nums text-blue-700 dark:text-blue-400`}>
                          {entry.izin + entry.sakit}
                        </td>
                        <td className={`${rowPad} text-right font-mono tabular-nums font-semibold`}>
                          {entry.rate}%
                        </td>
                        <td className={rowPad}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {entry.parentPhone ? (
                              <>
                                <button
                                  type="button"
                                  disabled={waSendingKey === parentKey}
                                  onClick={() => void handleSendFollowUp(entry, 'parent')}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 disabled:opacity-60 whitespace-nowrap"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  {waSendingKey === parentKey
                                    ? 'Mengirim...'
                                    : entry.type === 'siswa'
                                      ? 'WA Ortu'
                                      : 'WA Ybs'}
                                </button>
                                {parentFallback && (
                                  <a
                                    href={parentFallback}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
                                  >
                                    Buka wa.me <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">No WA kosong</span>
                            )}
                            {entry.type === 'siswa' && entry.homeroomPhone && (
                              <>
                                <button
                                  type="button"
                                  disabled={waSendingKey === homeroomKey}
                                  onClick={() => void handleSendFollowUp(entry, 'homeroom')}
                                  className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 disabled:opacity-60 whitespace-nowrap"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  {waSendingKey === homeroomKey ? 'Mengirim...' : 'WA Wali'}
                                </button>
                                {homeroomFallback && (
                                  <a
                                    href={homeroomFallback}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap"
                                  >
                                    Buka wa.me <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ChartFilterDialog
        open={filterDialogOpen}
        onClose={() => setFilterDialogOpen(false)}
        roleFilter={roleFilter}
        onRoleChange={setRoleFilter}
        sessionFilter={sessionFilter}
        onSessionChange={setSessionFilter}
        classFilter={effectiveClassFilter}
        onClassChange={setClassFilter}
        availableClasses={availableClasses}
        lessonSessions={lessonSessions}
        activeSessionNow={activeSessionNow}
        nowHHMM={nowHHMM}
        roleCounts={roleCounts}
        trendRange={trendRange}
        onTrendRangeChange={setTrendRange}
        dateRangeMode={dateRangeMode}
        onDateRangeModeChange={setDateRangeMode}
        customStartDate={customStartDate}
        onCustomStartDateChange={setCustomStartDate}
        customEndDate={customEndDate}
        onCustomEndDateChange={setCustomEndDate}
        todayDate={today}
        effectiveSpanDays={effectiveDateWindow.spanDays}
        isRangeClamped={effectiveDateWindow.clamped}
        periodRangeLabel={periodRangeLabel}
        onSelectCurrentMonth={() => {
          setDateRangeMode('custom');
          setCustomStartDate(getMonthStartIso(today));
          setCustomEndDate(today);
        }}
        barLayout={barLayout}
        onBarLayoutChange={setBarLayout}
        trendViewMode={trendViewMode}
        onTrendViewModeChange={setTrendViewMode}
        activeFilterBadge={activeFilterBadge}
        onResetAll={() => {
          setRoleFilter('all');
          setSessionFilter('all');
          setClassFilter('all');
          setDateRangeMode('preset');
          setTrendRange(7);
          setCustomStartDate(addDaysIso(today, -6));
          setCustomEndDate(today);
        }}
      />

      <ConfirmDialog
        open={alphaConfirmOpen}
        title={`Catat ${alphaCandidates.length} Status Alpha Otomatis?`}
        message={`Sebanyak ${alphaCandidates.length} peserta aktif belum memiliki catatan kehadiran pada tanggal ${activeDate} (melewati jam pulang ${settings.checkOutStart}). Data ini akan disimpan sebagai status Alpha dan tersinkron ke laporan/spreadsheet.${staffSettings?.waAutoSendAlpha ? ' Notifikasi WhatsApp otomatis juga akan dijalankan sesuai pengaturan.' : ''}`}
        confirmLabel="Ya, Catat Alpha"
        cancelLabel="Batal"
        danger
        onConfirm={() => void handleMarkAlphaConfirm()}
        onCancel={() => setAlphaConfirmOpen(false)}
      />
    </div>
  );
}
