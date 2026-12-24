import type {
  AcademicCalendarEvent,
  AttendanceRecord,
  CalendarEventCategory,
  DayOfWeek,
  LeaveRequest,
  LessonSessionId,
  PersonRecord,
} from './types';
import { resolveDailyAttendance } from './rules';

/** MA BAITULHIKMAH default effective school days: Sabtu (6) s.d. Kamis (4); Jumat (5) libur mingguan */
export const DEFAULT_EFFECTIVE_DAYS: DayOfWeek[] = [6, 0, 1, 2, 3, 4];

/** Display order starting on Saturday (Sabtu → Jumat) to match madrasah week */
export const DAY_OF_WEEK_OPTIONS: Array<{
  day: DayOfWeek;
  label: string;
  shortLabel: string;
}> = [
  { day: 6, label: 'Sabtu', shortLabel: 'Sab' },
  { day: 0, label: 'Minggu', shortLabel: 'Min' },
  { day: 1, label: 'Senin', shortLabel: 'Sen' },
  { day: 2, label: 'Selasa', shortLabel: 'Sel' },
  { day: 3, label: 'Rabu', shortLabel: 'Rab' },
  { day: 4, label: 'Kamis', shortLabel: 'Kam' },
  { day: 5, label: 'Jumat', shortLabel: 'Jum' },
];

export const CALENDAR_CATEGORY_META: Record<
  CalendarEventCategory,
  { label: string; shortLabel: string; isHoliday: boolean; isSpecialIn: boolean; badgeClass: string; cellClass: string }
> = {
  libur_nasional: {
    label: 'Libur Nasional',
    shortLabel: 'Libur Nas.',
    isHoliday: true,
    isSpecialIn: false,
    badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
    cellClass: 'bg-rose-50/90 border-rose-200 dark:bg-rose-950/35 dark:border-rose-900/70',
  },
  libur_madrasah: {
    label: 'Libur Madrasah / Pesantren',
    shortLabel: 'Libur Madr.',
    isHoliday: true,
    isSpecialIn: false,
    badgeClass: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300',
    cellClass: 'bg-orange-50/90 border-orange-200 dark:bg-orange-950/35 dark:border-orange-900/70',
  },
  ujian: {
    label: 'Asesmen / Ujian Madrasah',
    shortLabel: 'Ujian',
    isHoliday: false,
    isSpecialIn: false,
    badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
    cellClass: 'bg-indigo-50/80 border-indigo-200 dark:bg-indigo-950/35 dark:border-indigo-900/70',
  },
  kegiatan: {
    label: 'Kegiatan Madrasah',
    shortLabel: 'Kegiatan',
    isHoliday: false,
    isSpecialIn: false,
    badgeClass: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
    cellClass: 'bg-sky-50/80 border-sky-200 dark:bg-sky-950/35 dark:border-sky-900/70',
  },
  masuk_khusus: {
    label: 'Masuk Khusus (Ganti Hari)',
    shortLabel: 'Masuk Khusus',
    isHoliday: false,
    isSpecialIn: true,
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    cellClass: 'bg-emerald-50/80 border-emerald-200 dark:bg-emerald-950/35 dark:border-emerald-900/70',
  },
};

export const DEFAULT_CALENDAR_EVENTS: AcademicCalendarEvent[] = [
  {
    id: 'cal-2026-08-17',
    title: 'HUT Kemerdekaan RI ke-81',
    startDate: '2026-08-17',
    endDate: '2026-08-17',
    category: 'libur_nasional',
    note: 'Upacara bendera / libur nasional',
  },
  {
    id: 'cal-2026-08-25',
    title: 'Maulid Nabi Muhammad SAW',
    startDate: '2026-08-25',
    endDate: '2026-08-25',
    category: 'libur_nasional',
    note: 'Perkiraan hari besar Islam (sesuai SKB)',
  },
  {
    id: 'cal-2026-12-07',
    title: 'Sumatif Akhir Semester (SAS) Ganjil',
    startDate: '2026-12-07',
    endDate: '2026-12-12',
    category: 'ujian',
    note: 'Pelaksanaan penilaian akhir semester ganjil',
  },
  {
    id: 'cal-2026-12-21',
    title: 'Libur Semester Ganjil',
    startDate: '2026-12-21',
    endDate: '2027-01-02',
    category: 'libur_madrasah',
    note: 'Libur akhir semester ganjil TA 2026/2027',
  },
  {
    id: 'cal-2026-12-25',
    title: 'Hari Raya Natal',
    startDate: '2026-12-25',
    endDate: '2026-12-25',
    category: 'libur_nasional',
    note: 'Libur nasional',
  },
  {
    id: 'cal-2027-01-01',
    title: 'Tahun Baru Masehi 2027',
    startDate: '2027-01-01',
    endDate: '2027-01-01',
    category: 'libur_nasional',
    note: 'Libur nasional',
  },
  {
    id: 'cal-2027-01-05',
    title: 'Isra Mi’raj Nabi Muhammad SAW',
    startDate: '2027-01-05',
    endDate: '2027-01-05',
    category: 'libur_nasional',
    note: 'Perkiraan hari besar Islam (sesuai SKB)',
  },
  {
    id: 'cal-2027-03-10',
    title: 'Libur Hari Raya Idul Fitri 1448 H',
    startDate: '2027-03-08',
    endDate: '2027-03-17',
    category: 'libur_madrasah',
    note: 'Sesuaikan dengan SKB & edaran Kemenag terbaru',
  },
  {
    id: 'cal-2027-05-01',
    title: 'Hari Buruh Internasional',
    startDate: '2027-05-01',
    endDate: '2027-05-01',
    category: 'libur_nasional',
    note: 'Libur nasional',
  },
  {
    id: 'cal-2027-05-17',
    title: 'Hari Raya Idul Adha 1448 H',
    startDate: '2027-05-17',
    endDate: '2027-05-17',
    category: 'libur_nasional',
    note: 'Perkiraan hari besar Islam (sesuai SKB)',
  },
  {
    id: 'cal-2027-06-21',
    title: 'Libur Kenaikan Kelas',
    startDate: '2027-06-21',
    endDate: '2027-07-10',
    category: 'libur_madrasah',
    note: 'Libur akhir tahun ajaran 2026/2027',
  },
];

const INDO_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const INDO_DAYS_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDO_DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function isValidIsoDate(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function getDayOfWeekFromIso(dateStr: string): DayOfWeek {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as DayOfWeek;
}

export function addDaysIso(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatIndoDate(dateStr: string, withDay = true): string {
  if (!isValidIsoDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayName = INDO_DAYS_FULL[getDayOfWeekFromIso(dateStr)];
  const base = `${d} ${INDO_MONTHS[m - 1]} ${y}`;
  return withDay ? `${dayName}, ${base}` : base;
}

export function formatIndoMonth(yearMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return yearMonth;
  const [y, m] = yearMonth.split('-').map(Number);
  if (m < 1 || m > 12) return yearMonth;
  return `${INDO_MONTHS[m - 1]} ${y}`;
}

export function getIndoDayShort(dateStr: string): string {
  if (!isValidIsoDate(dateStr)) return '';
  return INDO_DAYS_SHORT[getDayOfWeekFromIso(dateStr)];
}

export function sanitizeEffectiveDays(raw: unknown): DayOfWeek[] {
  if (!Array.isArray(raw)) return [...DEFAULT_EFFECTIVE_DAYS];
  const unique = new Set<DayOfWeek>();
  for (const item of raw) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 0 && n <= 6) {
      unique.add(n as DayOfWeek);
    }
  }
  if (unique.size === 0) return [...DEFAULT_EFFECTIVE_DAYS];
  // Sort according to Saturday-first display order
  return DAY_OF_WEEK_OPTIONS.map((o) => o.day).filter((d) => unique.has(d));
}

export function sanitizeCalendarEvents(raw: unknown): AcademicCalendarEvent[] {
  if (!Array.isArray(raw)) return [...DEFAULT_CALENDAR_EVENTS];
  const validCategories = new Set<CalendarEventCategory>([
    'libur_nasional',
    'libur_madrasah',
    'ujian',
    'kegiatan',
    'masuk_khusus',
  ]);
  const out: AcademicCalendarEvent[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<AcademicCalendarEvent>;
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '';
    const startDate = isValidIsoDate(obj.startDate) ? obj.startDate : '';
    const rawEnd = isValidIsoDate(obj.endDate) ? obj.endDate : startDate;
    if (!title || !startDate) continue;
    const endDate = rawEnd >= startDate ? rawEnd : startDate;
    const category: CalendarEventCategory =
      typeof obj.category === 'string' && validCategories.has(obj.category as CalendarEventCategory)
        ? (obj.category as CalendarEventCategory)
        : 'libur_madrasah';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `cal-${startDate}-${out.length + 1}`;
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 200) : '';
    out.push({ id, title, startDate, endDate, category, note });
    if (out.length >= 250) break;
  }
  return out.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title));
}

export function formatEffectiveDaysSummary(effectiveDays?: DayOfWeek[]): string {
  const days = sanitizeEffectiveDays(effectiveDays);
  if (days.length === 7) return 'Setiap Hari (Sabtu–Jumat)';
  const set = new Set(days);
  if (days.length === 6 && !set.has(5)) return 'Sabtu – Kamis (Jumat Libur)';
  if (days.length === 6 && !set.has(0)) return 'Senin – Sabtu (Minggu Libur)';
  if (days.length === 5 && !set.has(0) && !set.has(6)) return 'Senin – Jumat (Sabtu–Minggu Libur)';
  return days.map((d) => INDO_DAYS_SHORT[d]).join(', ');
}

export function formatOffDaysSummary(effectiveDays?: DayOfWeek[]): string {
  const days = new Set(sanitizeEffectiveDays(effectiveDays));
  const off = DAY_OF_WEEK_OPTIONS.filter((o) => !days.has(o.day)).map((o) => o.label);
  if (off.length === 0) return 'Tidak ada libur rutin';
  return off.join(' & ');
}

export interface DayCalendarStatus {
  date: string;
  dayOfWeek: DayOfWeek;
  dayName: string;
  shortDay: string;
  isEffective: boolean;
  isWeeklyOff: boolean;
  isHoliday: boolean;
  isSpecialIn: boolean;
  events: AcademicCalendarEvent[];
  primaryEvent: AcademicCalendarEvent | null;
  statusLabel: string;
  shortBadge: string;
}

export function getDayCalendarStatus(
  dateStr: string,
  effectiveDays?: DayOfWeek[],
  events?: AcademicCalendarEvent[]
): DayCalendarStatus {
  const effDays = sanitizeEffectiveDays(effectiveDays);
  const allEvents = Array.isArray(events) ? events : DEFAULT_CALENDAR_EVENTS;
  const dayOfWeek = isValidIsoDate(dateStr) ? getDayOfWeekFromIso(dateStr) : 6;
  const matching = allEvents.filter((e) => e.startDate <= dateStr && dateStr <= e.endDate);

  const specialIn = matching.find((e) => e.category === 'masuk_khusus') ?? null;
  const holidayEvent =
    matching.find((e) => e.category === 'libur_nasional' || e.category === 'libur_madrasah') ?? null;
  const otherEvent =
    matching.find((e) => e.category === 'ujian' || e.category === 'kegiatan') ?? null;

  const isRoutineOff = !effDays.includes(dayOfWeek);

  if (specialIn) {
    return {
      date: dateStr,
      dayOfWeek,
      dayName: INDO_DAYS_FULL[dayOfWeek],
      shortDay: INDO_DAYS_SHORT[dayOfWeek],
      isEffective: true,
      isWeeklyOff: false,
      isHoliday: false,
      isSpecialIn: true,
      events: matching,
      primaryEvent: specialIn,
      statusLabel: `Masuk Khusus — ${specialIn.title}`,
      shortBadge: 'Masuk Khusus',
    };
  }

  if (holidayEvent) {
    return {
      date: dateStr,
      dayOfWeek,
      dayName: INDO_DAYS_FULL[dayOfWeek],
      shortDay: INDO_DAYS_SHORT[dayOfWeek],
      isEffective: false,
      isWeeklyOff: false,
      isHoliday: true,
      isSpecialIn: false,
      events: matching,
      primaryEvent: holidayEvent,
      statusLabel: `${CALENDAR_CATEGORY_META[holidayEvent.category].label} — ${holidayEvent.title}`,
      shortBadge: 'Libur',
    };
  }

  if (isRoutineOff) {
    return {
      date: dateStr,
      dayOfWeek,
      dayName: INDO_DAYS_FULL[dayOfWeek],
      shortDay: INDO_DAYS_SHORT[dayOfWeek],
      isEffective: false,
      isWeeklyOff: true,
      isHoliday: false,
      isSpecialIn: false,
      events: matching,
      primaryEvent: otherEvent,
      statusLabel: `Libur Mingguan (${INDO_DAYS_FULL[dayOfWeek]})`,
      shortBadge: 'Libur',
    };
  }

  return {
    date: dateStr,
    dayOfWeek,
    dayName: INDO_DAYS_FULL[dayOfWeek],
    shortDay: INDO_DAYS_SHORT[dayOfWeek],
    isEffective: true,
    isWeeklyOff: false,
    isHoliday: false,
    isSpecialIn: false,
    events: matching,
    primaryEvent: otherEvent,
    statusLabel: otherEvent ? `Hari Efektif — ${otherEvent.title}` : 'Hari Efektif',
    shortBadge: otherEvent ? CALENDAR_CATEGORY_META[otherEvent.category].shortLabel : 'Efektif',
  };
}

/** Picks week start day matching the madrasah schedule (Sabtu=6 if Saturday is effective & Friday off, else Monday=1) */
export function getPreferredWeekStartDay(effectiveDays?: DayOfWeek[]): DayOfWeek {
  const days = sanitizeEffectiveDays(effectiveDays);
  const set = new Set(days);
  if (set.has(6) && !set.has(5)) return 6; // MA Baitulhikmah: Sabtu – Kamis (Jumat libur)
  if (set.has(6) && set.has(0) && !set.has(5)) return 6;
  return 1; // Senin-based fallback
}

export function getWeekDatesForAnchor(anchorDate: string, effectiveDays?: DayOfWeek[]): string[] {
  const startDay = getPreferredWeekStartDay(effectiveDays);
  const curDay = getDayOfWeekFromIso(anchorDate);
  const delta = (curDay - startDay + 7) % 7;
  const weekStart = addDaysIso(anchorDate, -delta);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));
}

export function getMonthDateList(yearMonth: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return [];
  const [y, m] = yearMonth.split('-').map(Number);
  if (m < 1 || m > 12) return [];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, i) => {
    const dd = String(i + 1).padStart(2, '0');
    return `${y}-${String(m).padStart(2, '0')}-${dd}`;
  });
}

export function getMonthCalendarMatrix(
  yearMonth: string,
  weekStartDay: DayOfWeek = 6
): Array<Array<string | null>> {
  const dates = getMonthDateList(yearMonth);
  if (dates.length === 0) return [];
  const firstDow = getDayOfWeekFromIso(dates[0]);
  const leadEmpty = (firstDow - weekStartDay + 7) % 7;
  const flat: Array<string | null> = [
    ...Array.from({ length: leadEmpty }, () => null),
    ...dates,
  ];
  while (flat.length % 7 !== 0) {
    flat.push(null);
  }
  const rows: Array<Array<string | null>> = [];
  for (let i = 0; i < flat.length; i += 7) {
    rows.push(flat.slice(i, i + 7));
  }
  return rows;
}

export type RecapCellCode = 'H' | 'T' | 'P' | 'I' | 'S' | 'A' | 'L' | '·';

export interface PeriodRecapRow {
  no: number;
  person: PersonRecord;
  cells: Record<string, RecapCellCode>;
  partialBadges: Record<string, string>;
  partialNotes: Record<string, string>;
  hadir: number;
  terlambat: number;
  pulang: number;
  izin: number;
  sakit: number;
  izinSesi: number;
  sakitSesi: number;
  alpha: number;
  belum: number;
  totalPresent: number;
  effectiveTotal: number;
  rate: number;
}

export interface PeriodRecapResult {
  dates: string[];
  dayStatuses: DayCalendarStatus[];
  effectiveDates: string[];
  elapsedEffectiveDates: string[];
  holidayDates: string[];
  weeklyOffDates: string[];
  rows: PeriodRecapRow[];
  totals: {
    hadir: number;
    terlambat: number;
    pulang: number;
    izin: number;
    sakit: number;
    izinSesi: number;
    sakitSesi: number;
    alpha: number;
    totalEffectiveSlots: number;
    avgRate: number;
  };
}

export function buildPeriodRecap(params: {
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  leaves?: LeaveRequest[];
  dates: string[];
  effectiveDays?: DayOfWeek[];
  events?: AcademicCalendarEvent[];
  sessionFilter?: 'all' | LessonSessionId;
  todayStr: string;
}): PeriodRecapResult {
  const {
    people,
    attendance,
    leaves = [],
    dates,
    effectiveDays,
    events,
    sessionFilter = 'all',
    todayStr,
  } = params;

  const dayStatuses = dates.map((d) => getDayCalendarStatus(d, effectiveDays, events));
  const statusMap = new Map(dayStatuses.map((s) => [s.date, s]));
  const effectiveDates = dayStatuses.filter((s) => s.isEffective).map((s) => s.date);
  const elapsedEffectiveDates = effectiveDates.filter((d) => d <= todayStr);
  const holidayDates = dayStatuses.filter((s) => s.isHoliday).map((s) => s.date);
  const weeklyOffDates = dayStatuses.filter((s) => s.isWeeklyOff).map((s) => s.date);

  const dateSet = new Set(dates);
  const normalizeSlot = (raw?: string): LessonSessionId => {
    const s = String(raw ?? '').trim().toLowerCase();
    if (s === 'jam_1_2' || s === '1-2' || s === 'jam 1-2' || s === 'jam 1–2') return 'jam_1_2';
    if (s === 'jam_3_4' || s === '3-4' || s === 'jam 3-4' || s === 'jam 3–4') return 'jam_3_4';
    if (s === 'jam_5_6' || s === '5-6' || s === 'jam 5-6' || s === 'jam 5–6') return 'jam_5_6';
    if (s === 'jam_7_8' || s === '7-8' || s === 'jam 7-8' || s === 'jam 7–8') return 'jam_7_8';
    return 'harian';
  };
  const attGroups = new Map<string, AttendanceRecord[]>();
  for (const rec of attendance) {
    if (!dateSet.has(rec.date)) continue;
    if (sessionFilter !== 'all' && normalizeSlot(rec.sessionSlot) !== sessionFilter) continue;
    const key = `${rec.personId}::${rec.date}`;
    const list = attGroups.get(key);
    if (list) list.push(rec);
    else attGroups.set(key, [rec]);
  }

  // Approved leaves fallback
  const approvedLeaves = leaves.filter((l) => l.status === 'Disetujui');

  let sumHadir = 0;
  let sumTerlambat = 0;
  let sumPulang = 0;
  let sumIzin = 0;
  let sumSakit = 0;
  let sumIzinSesi = 0;
  let sumSakitSesi = 0;
  let sumAlpha = 0;
  let sumEffectiveSlots = 0;
  let sumPresent = 0;

  const rows: PeriodRecapRow[] = people.map((person, idx) => {
    const cells: Record<string, RecapCellCode> = {};
    const partialBadges: Record<string, string> = {};
    const partialNotes: Record<string, string> = {};
    let hadir = 0;
    let terlambat = 0;
    let pulang = 0;
    let izin = 0;
    let sakit = 0;
    let izinSesi = 0;
    let sakitSesi = 0;
    let alpha = 0;
    let belum = 0;

    for (const d of dates) {
      const ds = statusMap.get(d)!;
      const dayRecords = attGroups.get(`${person.id}::${d}`);
      const resolved = dayRecords ? resolveDailyAttendance(dayRecords) : null;

      if (resolved) {
        if (resolved.partialBadge) {
          partialBadges[d] = resolved.partialBadge;
          partialNotes[d] = resolved.partialDetail;
        }
        if (resolved.partialIzinCount > 0) izinSesi += resolved.partialIzinCount;
        if (resolved.partialSakitCount > 0) sakitSesi += resolved.partialSakitCount;

        if (resolved.status === 'Hadir') {
          cells[d] = 'H';
          hadir++;
        } else if (resolved.status === 'Pulang') {
          cells[d] = 'P';
          pulang++;
        } else if (resolved.status === 'Terlambat') {
          cells[d] = 'T';
          terlambat++;
        } else if (resolved.status === 'Izin') {
          cells[d] = 'I';
          izin++;
        } else if (resolved.status === 'Sakit') {
          cells[d] = 'S';
          sakit++;
        } else if (!ds.isEffective) {
          cells[d] = 'L';
        } else if (d <= todayStr) {
          cells[d] = 'A';
          alpha++;
        } else {
          cells[d] = '·';
          belum++;
        }
        continue;
      }

      if (!ds.isEffective) {
        cells[d] = 'L';
        continue;
      }

      const leave = approvedLeaves.find(
        (l) => l.personId === person.id && l.startDate <= d && d <= l.endDate
      );
      if (leave) {
        if (leave.type === 'Sakit') {
          cells[d] = 'S';
          sakit++;
        } else {
          cells[d] = 'I';
          izin++;
        }
        continue;
      }

      if (d <= todayStr) {
        cells[d] = 'A';
        alpha++;
      } else {
        cells[d] = '·';
        belum++;
      }
    }

    const totalPresent = hadir + terlambat + pulang;
    const effectiveTotal = elapsedEffectiveDates.length;
    const denom = Math.max(effectiveTotal, totalPresent + izin + sakit + alpha);
    const rate = denom > 0 ? Math.min(100, Math.round((totalPresent / denom) * 100)) : 0;

    sumHadir += hadir;
    sumTerlambat += terlambat;
    sumPulang += pulang;
    sumIzin += izin;
    sumSakit += sakit;
    sumIzinSesi += izinSesi;
    sumSakitSesi += sakitSesi;
    sumAlpha += alpha;
    sumEffectiveSlots += denom;
    sumPresent += totalPresent;

    return {
      no: idx + 1,
      person,
      cells,
      partialBadges,
      partialNotes,
      hadir,
      terlambat,
      pulang,
      izin,
      sakit,
      izinSesi,
      sakitSesi,
      alpha,
      belum,
      totalPresent,
      effectiveTotal: denom,
      rate,
    };
  });

  const avgRate = sumEffectiveSlots > 0 ? Math.min(100, Math.round((sumPresent / sumEffectiveSlots) * 100)) : 0;

  return {
    dates,
    dayStatuses,
    effectiveDates,
    elapsedEffectiveDates,
    holidayDates,
    weeklyOffDates,
    rows,
    totals: {
      hadir: sumHadir,
      terlambat: sumTerlambat,
      pulang: sumPulang,
      izin: sumIzin,
      sakit: sumSakit,
      izinSesi: sumIzinSesi,
      sakitSesi: sumSakitSesi,
      alpha: sumAlpha,
      totalEffectiveSlots: sumEffectiveSlots,
      avgRate,
    },
  };
}
