import { addDaysIso, getDayCalendarStatus } from './calendar';
import {
  buildWaMeUrl,
  normalizePhoneWA,
  parseLessonSession,
  resolveDailyAttendance,
} from './rules';
import type {
  AcademicCalendarEvent,
  AlphaMode,
  AttendanceRecord,
  DayOfWeek,
  LessonSessionId,
  LessonSessionSchedule,
  PersonRecord,
  PersonType,
} from './types';

export type DashboardRoleFilter = 'all' | PersonType;
export type DashboardSessionFilter = 'all' | LessonSessionId;

export interface WatchlistEntry {
  personId: string;
  code: string;
  name: string;
  type: PersonType;
  className: string;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alphaRecorded: number;
  alphaProjected: number;
  alphaTotal: number;
  effectiveDaysEvaluated: number;
  rate: number;
  severity: 'tinggi' | 'sedang';
  reasons: string[];
  parentName: string;
  parentPhone: string;
  homeroomTeacher: string;
  homeroomPhone: string;
  parentWaMessage: string;
  homeroomWaMessage: string;
  parentWaMeUrl: string;
  homeroomWaMeUrl: string;
}

export interface WatchlistOptions {
  schoolName: string;
  endDate: string;
  todayDate: string;
  nowHHMM: string;
  checkOutStart: string;
  windowDays: number;
  alphaThreshold: number;
  lateThreshold: number;
  alphaMode: AlphaMode;
  effectiveDays: DayOfWeek[];
  calendarEvents: AcademicCalendarEvent[];
  lessonSessions?: LessonSessionSchedule[];
  roleFilter?: DashboardRoleFilter;
  classFilter?: string;
}

function parseHHMMToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec((hhmm ?? '').trim());
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Returns true if a given date has already crossed the Alpha closing threshold
 * according to the school's configured alphaMode.
 */
export function isDateClosedForAlpha(
  date: string,
  todayDate: string,
  nowHHMM: string,
  checkOutStart: string,
  isEffective: boolean,
  alphaMode: AlphaMode
): boolean {
  if (!isEffective) return false;
  if (alphaMode === 'manual_only') return false;
  if (date > todayDate) return false;

  if (alphaMode === 'weekly_batch') {
    // Past week dates (strictly more than 6 days before today) or past Saturday/Sunday closing
    const dayDiff = dateDistanceDays(date, todayDate);
    if (dayDiff >= 7) return true;
    const d = new Date(`${date}T12:00:00Z`);
    const todayD = new Date(`${todayDate}T12:00:00Z`);
    // Earlier ISO week (Monday-based)
    const getWeekStart = (dt: Date) => {
      const copy = new Date(dt.getTime());
      const wd = (copy.getUTCDay() + 6) % 7;
      copy.setUTCDate(copy.getUTCDate() - wd);
      return copy.toISOString().slice(0, 10);
    };
    return getWeekStart(d) < getWeekStart(todayD);
  }

  // Default: 'auto_after_checkout'
  if (date < todayDate) return true;
  return parseHHMMToMinutes(nowHHMM) >= parseHHMMToMinutes(checkOutStart || '16:45');
}

function dateDistanceDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

/**
 * Filters active people and attendance records by role and lesson session.
 */
export function filterByRoleSessionAndClass(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  roleFilter: DashboardRoleFilter,
  sessionFilter: DashboardSessionFilter,
  classFilter = 'all'
): { people: PersonRecord[]; attendance: AttendanceRecord[] } {
  const filteredPeople = people.filter((p) => {
    if (!p.active) return false;
    if (roleFilter !== 'all' && p.type !== roleFilter) return false;
    if (classFilter !== 'all' && p.className !== classFilter) return false;
    return true;
  });

  const allowedIds = new Set(filteredPeople.map((p) => p.id));
  const filteredAttendance = attendance.filter((rec) => {
    if (!allowedIds.has(rec.personId)) return false;
    if (sessionFilter !== 'all') {
      const slot = parseLessonSession(rec.sessionSlot);
      if (slot !== sessionFilter) return false;
    }
    return true;
  });

  return { people: filteredPeople, attendance: filteredAttendance };
}

/**
 * Finds active people who have zero attendance records on `date`
 * so admin/petugas can review or record explicit Alpha entries.
 */
export function buildAutoAlphaCandidates(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  date: string,
  options?: { className?: string; roleFilter?: DashboardRoleFilter; personIds?: string[] }
): PersonRecord[] {
  const coveredPersonIds = new Set<string>();
  for (const rec of attendance) {
    if (rec.date === date) coveredPersonIds.add(rec.personId);
  }
  const explicitSet =
    options?.personIds && options.personIds.length > 0 ? new Set(options.personIds) : null;

  return people
    .filter((p) => {
      if (!p.active) return false;
      if (options?.className && options.className !== 'all' && p.className !== options.className) {
        return false;
      }
      if (options?.roleFilter && options.roleFilter !== 'all' && p.type !== options.roleFilter) {
        return false;
      }
      if (explicitSet && !explicitSet.has(p.id)) return false;
      return !coveredPersonIds.has(p.id);
    })
    .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
}

export function buildFollowUpMessage(params: {
  schoolName: string;
  recipientRole: 'parent' | 'homeroom';
  person: Pick<PersonRecord, 'name' | 'code' | 'type' | 'className' | 'parentName' | 'homeroomTeacher'>;
  alphaTotal: number;
  terlambat: number;
  izin: number;
  sakit: number;
  windowDays: number;
  rate: number;
}): string {
  const { schoolName, recipientRole, person, alphaTotal, terlambat, izin, sakit, windowDays, rate } =
    params;
  const labelPeran =
    person.type === 'guru' ? 'Guru' : person.type === 'tendik' ? 'Tendik' : 'Siswa';
  const greeting =
    recipientRole === 'homeroom'
      ? `Assalamu'alaikum ${person.homeroomTeacher ? person.homeroomTeacher : `Wali Kelas ${person.className}`},`
      : person.type === 'siswa'
        ? `Assalamu'alaikum Bapak/Ibu Wali dari ${person.name},`
        : `Assalamu'alaikum ${person.name},`;

  const intro =
    recipientRole === 'homeroom'
      ? `Mohon perhatian & koordinasi terkait pantauan kehadiran ${labelPeran} binaan dalam ${windowDays} hari terakhir:`
      : person.type === 'siswa'
        ? `Kami dari ${schoolName} menyampaikan pemantauan kehadiran putra/putri Bapak/Ibu dalam ${windowDays} hari terakhir:`
        : `Kami dari ${schoolName} menyampaikan ringkasan pemantauan kehadiran dalam ${windowDays} hari terakhir:`;

  return [
    greeting,
    '',
    intro,
    `- Nama: ${person.name} (${person.className})`,
    `- Kode/NISN: ${person.code || '-'}`,
    `- Alpha / Tanpa Keterangan: ${alphaTotal} hari`,
    `- Terlambat: ${terlambat} kali`,
    `- Izin: ${izin} hari | Sakit: ${sakit} hari`,
    `- Tingkat Kehadiran: ${rate}%`,
    '',
    'Mohon konfirmasi atau pendampingan agar kehadiran ke depan semakin baik. Terima kasih.',
    `— ${schoolName}`,
  ].join('\n');
}

/**
 * Builds the automated early-warning watchlist across the evaluation window.
 */
export function buildWatchlistEntries(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  options: WatchlistOptions
): WatchlistEntry[] {
  const windowDays = Math.max(1, Math.min(180, Math.round(options.windowDays || 30)));
  const alphaThreshold = Math.max(1, Math.round(options.alphaThreshold || 2));
  const lateThreshold = Math.max(1, Math.round(options.lateThreshold || 3));
  const roleFilter = options.roleFilter ?? 'all';
  const classFilter = options.classFilter ?? 'all';

  // Index attendance strictly for the window: personId -> date -> records[]
  const startDate = addDaysIso(options.endDate, -(windowDays - 1));
  const dateInfoList: Array<{ date: string; isEffective: boolean; closedForAlpha: boolean }> = [];
  let effectiveDaysWithRecords = new Set<string>();

  const byPersonDate = new Map<string, Map<string, AttendanceRecord[]>>();
  for (const rec of attendance) {
    if (rec.date < startDate || rec.date > options.endDate) continue;
    effectiveDaysWithRecords.add(rec.date);
    let dateMap = byPersonDate.get(rec.personId);
    if (!dateMap) {
      dateMap = new Map();
      byPersonDate.set(rec.personId, dateMap);
    }
    const list = dateMap.get(rec.date);
    if (list) list.push(rec);
    else dateMap.set(rec.date, [rec]);
  }

  for (let i = 0; i < windowDays; i++) {
    const dt = addDaysIso(startDate, i);
    const cal = getDayCalendarStatus(dt, options.effectiveDays, options.calendarEvents);
    const hasAnyAttendance = effectiveDaysWithRecords.has(dt);
    // Count projected Alpha only on dates that have started recording OR explicit today past checkout
    // so brand-new/unstarted historical days before app adoption don't produce false alarms.
    const eligibleForProjected =
      hasAnyAttendance &&
      isDateClosedForAlpha(
        dt,
        options.todayDate,
        options.nowHHMM,
        options.checkOutStart,
        cal.isEffective,
        options.alphaMode
      );
    dateInfoList.push({
      date: dt,
      isEffective: cal.isEffective,
      closedForAlpha: eligibleForProjected,
    });
  }

  const results: WatchlistEntry[] = [];

  for (const p of people) {
    if (!p.active) continue;
    if (roleFilter !== 'all' && p.type !== roleFilter) continue;
    if (classFilter !== 'all' && p.className !== classFilter) continue;

    const dateMap = byPersonDate.get(p.id);
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alphaRecorded = 0;
    let alphaProjected = 0;
    let effectiveDaysEvaluated = 0;

    for (const dInfo of dateInfoList) {
      const recs = dateMap?.get(dInfo.date);
      if (recs && recs.length > 0) {
        const resolved = resolveDailyAttendance(recs, options.lessonSessions);
        if (!resolved) continue;
        if (dInfo.isEffective) effectiveDaysEvaluated++;
        if (resolved.status === 'Hadir' || resolved.status === 'Pulang') hadir++;
        else if (resolved.status === 'Terlambat') terlambat++;
        else if (resolved.status === 'Izin') izin++;
        else if (resolved.status === 'Sakit') sakit++;
        else if (resolved.status === 'Alpha') alphaRecorded++;
      } else if (dInfo.closedForAlpha) {
        effectiveDaysEvaluated++;
        alphaProjected++;
      }
    }

    const alphaTotal = alphaRecorded + alphaProjected;
    const hitAlpha = alphaTotal >= alphaThreshold;
    const hitLate = terlambat >= lateThreshold;
    if (!hitAlpha && !hitLate) continue;

    const totalPresent = hadir + terlambat;
    const denom = Math.max(effectiveDaysEvaluated, totalPresent + izin + sakit + alphaTotal);
    const rate = denom > 0 ? Math.round((totalPresent / denom) * 100) : 0;

    const reasons: string[] = [];
    if (hitAlpha) reasons.push(`${alphaTotal} Alpha`);
    if (hitLate) reasons.push(`${terlambat} Terlambat`);

    const severity: 'tinggi' | 'sedang' =
      alphaTotal >= alphaThreshold + 2 || (hitAlpha && hitLate) || terlambat >= lateThreshold + 2
        ? 'tinggi'
        : 'sedang';

    const parentPhone = normalizePhoneWA(p.phone ?? '');
    const homeroomPhone = normalizePhoneWA(p.homeroomPhone ?? '');
    const parentWaMessage = buildFollowUpMessage({
      schoolName: options.schoolName,
      recipientRole: 'parent',
      person: p,
      alphaTotal,
      terlambat,
      izin,
      sakit,
      windowDays,
      rate,
    });
    const homeroomWaMessage = buildFollowUpMessage({
      schoolName: options.schoolName,
      recipientRole: 'homeroom',
      person: p,
      alphaTotal,
      terlambat,
      izin,
      sakit,
      windowDays,
      rate,
    });

    results.push({
      personId: p.id,
      code: p.code,
      name: p.name,
      type: p.type,
      className: p.className,
      hadir,
      terlambat,
      izin,
      sakit,
      alphaRecorded,
      alphaProjected,
      alphaTotal,
      effectiveDaysEvaluated,
      rate,
      severity,
      reasons,
      parentName: p.parentName ?? '',
      parentPhone,
      homeroomTeacher: p.homeroomTeacher ?? '',
      homeroomPhone,
      parentWaMessage,
      homeroomWaMessage,
      parentWaMeUrl: parentPhone ? buildWaMeUrl(parentPhone, parentWaMessage) : '',
      homeroomWaMeUrl: homeroomPhone ? buildWaMeUrl(homeroomPhone, homeroomWaMessage) : '',
    });
  }

  return results.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'tinggi' ? -1 : 1;
    if (b.alphaTotal !== a.alphaTotal) return b.alphaTotal - a.alphaTotal;
    if (b.terlambat !== a.terlambat) return b.terlambat - a.terlambat;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Automatically detects the currently active lesson session based on HH:mm time,
 * supporting overnight ranges such as Lembur (17:00–12:00). Falls back to 'harian'.
 */
export function detectActiveLessonSession(
  nowHHMM: string,
  lessonSessions: LessonSessionSchedule[]
): LessonSessionId {
  const nowMin = parseHHMMToMinutes(nowHHMM);
  for (const slot of lessonSessions) {
    const startMin = parseHHMMToMinutes(slot.startTime);
    const endMin = parseHHMMToMinutes(slot.endTime);
    if (startMin === endMin) continue;
    if (startMin < endMin) {
      if (nowMin >= startMin && nowMin < endMin) return slot.id;
    } else {
      // Overnight schedule (e.g., 17:00 -> 12:00)
      if (nowMin >= startMin || nowMin < endMin) return slot.id;
    }
  }
  return 'harian';
}

export function buildDailyShareSummaryText(params: {
  schoolName: string;
  date: string;
  scopeLabel: string;
  sessionLabel: string;
  total: number;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpha: number;
  belum: number;
  absentNames?: string[];
}): string {
  const {
    schoolName,
    date,
    scopeLabel,
    sessionLabel,
    total,
    hadir,
    terlambat,
    izin,
    sakit,
    alpha,
    belum,
    absentNames = [],
  } = params;
  const totalPresent = hadir + terlambat;
  const pct = total > 0 ? Math.round((totalPresent / total) * 100) : 0;
  const lines = [
    `*Laporan Kehadiran ${schoolName}*`,
    `Tanggal: ${date}`,
    `Cakupan: ${scopeLabel}`,
    `Sesi: ${sessionLabel}`,
    '',
    `Total Aktif: ${total}`,
    `- Hadir Tepat Waktu: ${hadir}`,
    `- Terlambat: ${terlambat}`,
    `- Izin: ${izin}`,
    `- Sakit: ${sakit}`,
    `- Alpha: ${alpha}`,
    `- Belum Absen: ${belum}`,
    `*Tingkat Kehadiran: ${pct}%*`,
  ];
  if (absentNames.length > 0) {
    const shown = absentNames.slice(0, 12);
    lines.push('', `Belum/Tidak Hadir (${absentNames.length}):`);
    for (const nm of shown) lines.push(`- ${nm}`);
    if (absentNames.length > shown.length) {
      lines.push(`...dan ${absentNames.length - shown.length} lainnya`);
    }
  }
  return lines.join('\n');
}

export interface StudentMonthlyDatum {
  monthKey: string;
  label: string;
  Hadir: number;
  Terlambat: number;
  'Izin/Sakit': number;
  Alpha: number;
}

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

/**
 * Aggregates a student's attendance records into monthly bars for the last N months.
 */
export function buildMonthlyStudentChartData(
  attendance: AttendanceRecord[],
  endDate: string,
  monthsBack = 6,
  lessonSessions?: LessonSessionSchedule[]
): StudentMonthlyDatum[] {
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : '2026-12-20';
  const [ey, em] = safeEnd.split('-').map(Number);
  const buckets = new Map<string, StudentMonthlyDatum>();
  const orderedKeys: string[] = [];

  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(ey, em - 1 - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    orderedKeys.push(key);
    buckets.set(key, {
      monthKey: key,
      label: `${MONTH_SHORT_ID[m - 1]} ${String(y).slice(-2)}`,
      Hadir: 0,
      Terlambat: 0,
      'Izin/Sakit': 0,
      Alpha: 0,
    });
  }

  // Group records by date so partial Izin/Sakit sessions still count properly as Hadir
  const byDate = new Map<string, AttendanceRecord[]>();
  for (const rec of attendance) {
    const key = rec.date.slice(0, 7);
    if (!buckets.has(key)) continue;
    const list = byDate.get(rec.date);
    if (list) list.push(rec);
    else byDate.set(rec.date, [rec]);
  }

  for (const [date, recs] of byDate.entries()) {
    const bucket = buckets.get(date.slice(0, 7));
    if (!bucket) continue;
    const resolved = resolveDailyAttendance(recs, lessonSessions);
    if (!resolved) continue;
    if (resolved.status === 'Hadir' || resolved.status === 'Pulang') bucket.Hadir++;
    else if (resolved.status === 'Terlambat') bucket.Terlambat++;
    else if (resolved.status === 'Izin' || resolved.status === 'Sakit') bucket['Izin/Sakit']++;
    else if (resolved.status === 'Alpha') bucket.Alpha++;
  }

  return orderedKeys.map((k) => buckets.get(k)!);
}

export interface ComparisonBarDatum {
  key: string;
  label: string;
  total: number;
  Hadir: number;
  Terlambat: number;
  'Izin/Sakit': number;
  Alpha: number;
  Belum: number;
  Persentase: number;
}

/**
 * Compares attendance breakdown across Siswa, Guru, and Tendik on a single date.
 */
export function buildRoleComparisonData(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  date: string,
  sessionFilter: DashboardSessionFilter,
  classFilter = 'all',
  lessonSessions?: LessonSessionSchedule[]
): ComparisonBarDatum[] {
  const roles: Array<{ key: PersonType; label: string }> = [
    { key: 'siswa', label: 'Siswa' },
    { key: 'guru', label: 'Guru' },
    { key: 'tendik', label: 'Tendik' },
  ];

  const byPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of attendance) {
    if (rec.date !== date) continue;
    if (sessionFilter !== 'all' && parseLessonSession(rec.sessionSlot) !== sessionFilter) continue;
    const list = byPerson.get(rec.personId);
    if (list) list.push(rec);
    else byPerson.set(rec.personId, [rec]);
  }

  return roles.map((role) => {
    const members = people.filter(
      (p) =>
        p.active &&
        p.type === role.key &&
        (classFilter === 'all' || p.className === classFilter)
    );
    let hadir = 0;
    let terlambat = 0;
    let izinSakit = 0;
    let alpha = 0;
    let belum = 0;

    for (const p of members) {
      const recs = byPerson.get(p.id);
      const resolved = recs ? resolveDailyAttendance(recs, lessonSessions) : null;
      if (!resolved) belum++;
      else if (resolved.status === 'Hadir' || resolved.status === 'Pulang') hadir++;
      else if (resolved.status === 'Terlambat') terlambat++;
      else if (resolved.status === 'Izin' || resolved.status === 'Sakit') izinSakit++;
      else if (resolved.status === 'Alpha') alpha++;
      else belum++;
    }

    const total = members.length;
    const pct = total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : 0;
    return {
      key: role.key,
      label: role.label,
      total,
      Hadir: hadir,
      Terlambat: terlambat,
      'Izin/Sakit': izinSakit,
      Alpha: alpha,
      Belum: belum,
      Persentase: pct,
    };
  });
}

/**
 * Compares attendance breakdown across Harian and each configured lesson session on a single date.
 */
export function buildSessionComparisonData(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  date: string,
  roleFilter: DashboardRoleFilter,
  classFilter = 'all',
  lessonSessions: LessonSessionSchedule[] = []
): ComparisonBarDatum[] {
  const members = people.filter(
    (p) =>
      p.active &&
      (roleFilter === 'all' || p.type === roleFilter) &&
      (classFilter === 'all' || p.className === classFilter)
  );
  const memberIds = new Set(members.map((p) => p.id));

  const slots: Array<{ key: LessonSessionId; label: string }> = [
    { key: 'harian', label: 'Harian' },
    ...lessonSessions.map((s) => ({ key: s.id as LessonSessionId, label: s.shortLabel })),
  ];

  const bySlotPerson = new Map<LessonSessionId, Map<string, AttendanceRecord[]>>();
  for (const rec of attendance) {
    if (rec.date !== date || !memberIds.has(rec.personId)) continue;
    const slot = parseLessonSession(rec.sessionSlot);
    let slotMap = bySlotPerson.get(slot);
    if (!slotMap) {
      slotMap = new Map();
      bySlotPerson.set(slot, slotMap);
    }
    const list = slotMap.get(rec.personId);
    if (list) list.push(rec);
    else slotMap.set(rec.personId, [rec]);
  }

  return slots.map((slot) => {
    const slotMap = bySlotPerson.get(slot.key);
    let hadir = 0;
    let terlambat = 0;
    let izinSakit = 0;
    let alpha = 0;
    let belum = 0;

    for (const p of members) {
      const recs = slotMap?.get(p.id);
      const resolved = recs ? resolveDailyAttendance(recs, lessonSessions) : null;
      if (!resolved) belum++;
      else if (resolved.status === 'Hadir' || resolved.status === 'Pulang') hadir++;
      else if (resolved.status === 'Terlambat') terlambat++;
      else if (resolved.status === 'Izin' || resolved.status === 'Sakit') izinSakit++;
      else if (resolved.status === 'Alpha') alpha++;
      else belum++;
    }

    const total = members.length;
    const pct = total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : 0;
    return {
      key: slot.key,
      label: slot.label,
      total,
      Hadir: hadir,
      Terlambat: terlambat,
      'Izin/Sakit': izinSakit,
      Alpha: alpha,
      Belum: belum,
      Persentase: pct,
    };
  });
}

export interface MultiRoleTrendDatum {
  date: string;
  label: string;
  Siswa: number;
  Guru: number;
  Tendik: number;
  siswaTotal: number;
  guruTotal: number;
  tendikTotal: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns the first day of the month (YYYY-MM-01) for a valid ISO date string.
 */
export function getMonthStartIso(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  return `${isoDate.slice(0, 7)}-01`;
}

/**
 * Normalizes a custom start/end ISO date range: validates format, auto-swaps if reversed,
 * caps end date at maxDate (when provided), and clamps maximum inclusive span to maxSpanDays.
 */
export function normalizeCustomDateRange(
  rawStart: string,
  rawEnd: string,
  fallbackEndDate: string,
  maxSpanDays = 92,
  maxDate?: string
): { startDate: string; endDate: string; spanDays: number; clamped: boolean } {
  const safeMax = maxDate && ISO_DATE_RE.test(maxDate) ? maxDate : '';
  let end = ISO_DATE_RE.test(rawEnd) ? rawEnd : fallbackEndDate;
  if (safeMax && end > safeMax) end = safeMax;

  let start = ISO_DATE_RE.test(rawStart) ? rawStart : addDaysIso(end, -6);
  if (safeMax && start > safeMax) start = safeMax;

  if (start > end) {
    const tmp = start;
    start = end;
    end = tmp;
  }

  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  const rawSpan = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  if (rawSpan > maxSpanDays) {
    return {
      startDate: addDaysIso(end, -(maxSpanDays - 1)),
      endDate: end,
      spanDays: maxSpanDays,
      clamped: true,
    };
  }
  return {
    startDate: start,
    endDate: end,
    spanDays: rawSpan,
    clamped: false,
  };
}

/**
 * Computes daily attendance percentage separately for Siswa, Guru, and Tendik
 * across the requested date window (or explicit custom startDate..endDate) and session filter.
 */
export function buildMultiRoleTrendData(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  endDate: string,
  todayDate: string,
  rangeDays: number,
  sessionFilter: DashboardSessionFilter,
  classFilter = 'all',
  lessonSessions?: LessonSessionSchedule[],
  customStartDate?: string
): MultiRoleTrendDatum[] {
  const byRole: Record<PersonType, PersonRecord[]> = {
    siswa: [],
    guru: [],
    tendik: [],
  };
  for (const p of people) {
    if (!p.active) continue;
    if (classFilter !== 'all' && p.className !== classFilter) continue;
    byRole[p.type].push(p);
  }

  const safeWindow =
    customStartDate && ISO_DATE_RE.test(customStartDate)
      ? normalizeCustomDateRange(customStartDate, endDate, endDate, 92)
      : {
          startDate: addDaysIso(endDate, -(Math.max(1, rangeDays) - 1)),
          endDate,
          spanDays: Math.max(1, rangeDays),
          clamped: false,
        };
  const { startDate, endDate: resolvedEnd, spanDays } = safeWindow;

  const byDatePerson = new Map<string, Map<string, AttendanceRecord[]>>();
  for (const rec of attendance) {
    if (rec.date < startDate || rec.date > resolvedEnd) continue;
    if (sessionFilter !== 'all' && parseLessonSession(rec.sessionSlot) !== sessionFilter) continue;
    let personMap = byDatePerson.get(rec.date);
    if (!personMap) {
      personMap = new Map();
      byDatePerson.set(rec.date, personMap);
    }
    const list = personMap.get(rec.personId);
    if (list) list.push(rec);
    else personMap.set(rec.personId, [rec]);
  }

  const calcRate = (members: PersonRecord[], personMap?: Map<string, AttendanceRecord[]>): number => {
    if (members.length === 0 || !personMap) return 0;
    let present = 0;
    for (const p of members) {
      const recs = personMap.get(p.id);
      if (!recs) continue;
      const resolved = resolveDailyAttendance(recs, lessonSessions);
      if (
        resolved &&
        (resolved.status === 'Hadir' ||
          resolved.status === 'Pulang' ||
          resolved.status === 'Terlambat')
      ) {
        present++;
      }
    }
    return Math.round((present / members.length) * 100);
  };

  const out: MultiRoleTrendDatum[] = [];
  for (let i = spanDays - 1; i >= 0; i--) {
    const dt = addDaysIso(resolvedEnd, -i);
    const personMap = byDatePerson.get(dt);
    const parts = dt.split('-');
    out.push({
      date: dt,
      label: dt === todayDate ? 'Hari ini' : `${parts[2]}/${parts[1]}`,
      Siswa: calcRate(byRole.siswa, personMap),
      Guru: calcRate(byRole.guru, personMap),
      Tendik: calcRate(byRole.tendik, personMap),
      siswaTotal: byRole.siswa.length,
      guruTotal: byRole.guru.length,
      tendikTotal: byRole.tendik.length,
    });
  }
  return out;
}
