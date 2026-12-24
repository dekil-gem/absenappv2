import { getDayCalendarStatus, sanitizeCalendarEvents, sanitizeEffectiveDays } from './calendar';
import {
  getLessonSessionLabel,
  parseLessonSession,
  resolveDailyAttendance,
} from './rules';
import type {
  AcademicCalendarEvent,
  AttendanceRecord,
  DayOfWeek,
  LessonSessionId,
  LessonSessionSchedule,
  PersonRecord,
  PersonType,
} from './types';

export interface DailyPdfKpiSummary {
  totalActive: number;
  hadir: number;
  terlambat: number;
  pulang: number;
  izin: number;
  sakit: number;
  alpha: number;
  belumAbsen: number;
  effectivePresent: number;
  attendanceRate: number;
}

export interface DailyPdfRoleRow extends DailyPdfKpiSummary {
  type: PersonType;
  label: string;
}

export interface DailyPdfClassRow extends DailyPdfKpiSummary {
  className: string;
  homeroomTeacher: string;
}

export interface DailyPdfAttentionRow {
  code: string;
  name: string;
  className: string;
  typeLabel: string;
  status: string;
  time: string;
  note: string;
}

export interface DailyPdfReportModel {
  date: string;
  dayStatusLabel: string;
  isEffectiveDay: boolean;
  sessionFilter: 'all' | LessonSessionId;
  sessionLabel: string;
  classFilter: string;
  scopeLabel: string;
  cityName: string;
  documentId: string;
  verificationText: string;
  overall: DailyPdfKpiSummary;
  byRole: DailyPdfRoleRow[];
  byClass: DailyPdfClassRow[];
  attentionRows: DailyPdfAttentionRow[];
  attentionTotalCount: number;
}

function makeEmptyKpi(): DailyPdfKpiSummary {
  return {
    totalActive: 0,
    hadir: 0,
    terlambat: 0,
    pulang: 0,
    izin: 0,
    sakit: 0,
    alpha: 0,
    belumAbsen: 0,
    effectivePresent: 0,
    attendanceRate: 0,
  };
}

function finalizeKpi(kpi: DailyPdfKpiSummary): DailyPdfKpiSummary {
  const effectivePresent = kpi.hadir + kpi.terlambat + kpi.pulang;
  const attendanceRate =
    kpi.totalActive > 0 ? Math.round((effectivePresent / kpi.totalActive) * 1000) / 10 : 0;
  return { ...kpi, effectivePresent, attendanceRate };
}

function applyStatus(kpi: DailyPdfKpiSummary, status: string, isEffectiveDay: boolean): void {
  kpi.totalActive += 1;
  if (status === 'Hadir') kpi.hadir += 1;
  else if (status === 'Terlambat') kpi.terlambat += 1;
  else if (status === 'Pulang') kpi.pulang += 1;
  else if (status === 'Izin') kpi.izin += 1;
  else if (status === 'Sakit') kpi.sakit += 1;
  else if (status === 'Alpha') kpi.alpha += 1;
  else if (isEffectiveDay) kpi.belumAbsen += 1;
}

function shortHash8(input: string): string {
  // Deterministic lightweight FNV-1a hex hash (safe on browser & Node)
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function extractCityFromAddress(address: string | undefined, fallback = 'Salopa'): string {
  if (!address) return fallback;
  const clean = address.trim();
  const kecMatch = /Kec\.\s*([A-Za-z\s]+?)(?:,|\.|\s+Kab|\s+Kota|$)/i.exec(clean);
  if (kecMatch?.[1]?.trim()) return kecMatch[1].trim();
  const kotaMatch = /(?:Kota|Kab\.?|Kabupaten)\s+([A-Za-z\s]+?)(?:,|\.|\d|$)/i.exec(clean);
  if (kotaMatch?.[1]?.trim()) return kotaMatch[1].trim();
  return fallback;
}

export function buildDailyPdfFilename(schoolName: string, date: string, scope = 'semua'): string {
  const cleanSchool = (schoolName || 'madrasah')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  const cleanScope = (scope || 'semua')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24);
  return `ringkasan_harian_${cleanSchool || 'madrasah'}_${date}_${cleanScope || 'semua'}.pdf`;
}

export function buildDailyPdfReportModel(params: {
  schoolName: string;
  schoolAddress?: string;
  date: string;
  sessionFilter?: 'all' | LessonSessionId;
  classFilter?: string;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  lessonSessions?: LessonSessionSchedule[];
  effectiveDays?: DayOfWeek[];
  calendarEvents?: AcademicCalendarEvent[];
  maxAttentionRows?: number;
}): DailyPdfReportModel {
  const sessionFilter = params.sessionFilter ?? 'all';
  const classFilter = params.classFilter?.trim() || 'all';
  const maxAttention = Math.max(10, Math.min(200, params.maxAttentionRows ?? 60));

  const effDays = sanitizeEffectiveDays(params.effectiveDays);
  const calEvents = sanitizeCalendarEvents(params.calendarEvents);
  const dayStatus = getDayCalendarStatus(params.date, effDays, calEvents);

  const activePeople = params.people.filter(
    (p) => p.active && (classFilter === 'all' ? true : p.className === classFilter)
  );

  const dayRecords = params.attendance.filter(
    (rec) =>
      rec.date === params.date &&
      (sessionFilter === 'all' ? true : parseLessonSession(rec.sessionSlot) === sessionFilter)
  );

  const byPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of dayRecords) {
    const list = byPerson.get(rec.personId);
    if (list) list.push(rec);
    else byPerson.set(rec.personId, [rec]);
  }

  const overall = makeEmptyKpi();
  const roleBuckets: Record<PersonType, DailyPdfKpiSummary> = {
    siswa: makeEmptyKpi(),
    guru: makeEmptyKpi(),
    tendik: makeEmptyKpi(),
  };
  const classBuckets = new Map<string, { kpi: DailyPdfKpiSummary; homeroom: string }>();
  const attentionAll: DailyPdfAttentionRow[] = [];

  for (const person of activePeople) {
    const recs = byPerson.get(person.id);
    const resolved = recs ? resolveDailyAttendance(recs, params.lessonSessions) : null;
    const status = resolved?.status ?? '';
    const primary = resolved?.primaryRecord;

    applyStatus(overall, status, dayStatus.isEffective);
    applyStatus(roleBuckets[person.type], status, dayStatus.isEffective);

    const clsName = person.className || (person.type === 'guru' ? 'Dewan Guru' : person.type === 'tendik' ? 'Staf TU / Tendik' : 'Umum');
    let clsEntry = classBuckets.get(clsName);
    if (!clsEntry) {
      clsEntry = { kpi: makeEmptyKpi(), homeroom: '' };
      classBuckets.set(clsName, clsEntry);
    }
    if (!clsEntry.homeroom && person.homeroomTeacher) {
      clsEntry.homeroom = person.homeroomTeacher;
    }
    applyStatus(clsEntry.kpi, status, dayStatus.isEffective);

    if (
      status === 'Terlambat' ||
      status === 'Izin' ||
      status === 'Sakit' ||
      status === 'Alpha'
    ) {
      attentionAll.push({
        code: person.code || '-',
        name: person.name,
        className: clsName,
        typeLabel: person.type === 'siswa' ? 'Siswa' : person.type === 'guru' ? 'Guru' : 'Tendik',
        status: resolved?.partialBadge ? `${status} (${resolved.partialBadge})` : status,
        time: primary?.checkInTime ? primary.checkInTime.slice(0, 5) : '—',
        note: primary?.note || '—',
      });
    }
  }

  const finalOverall = finalizeKpi(overall);
  const byRole: DailyPdfRoleRow[] = (
    [
      ['siswa', 'Siswa'],
      ['guru', 'Guru / Pendidik'],
      ['tendik', 'Staf TU / Tendik'],
    ] as const
  ).map(([type, label]) => ({
    type,
    label,
    ...finalizeKpi(roleBuckets[type]),
  }));

  const byClass: DailyPdfClassRow[] = Array.from(classBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'id'))
    .map(([className, entry]) => ({
      className,
      homeroomTeacher: entry.homeroom || '—',
      ...finalizeKpi(entry.kpi),
    }));

  const priority: Record<string, number> = { Alpha: 0, Sakit: 1, Izin: 2, Terlambat: 3 };
  attentionAll.sort((a, b) => {
    const pa = priority[a.status.split(' ')[0]] ?? 9;
    const pb = priority[b.status.split(' ')[0]] ?? 9;
    if (pa !== pb) return pa - pb;
    return a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id');
  });

  const sessionLabel =
    sessionFilter === 'all'
      ? 'Semua Sesi'
      : getLessonSessionLabel(sessionFilter, params.lessonSessions);
  const scopeLabel = classFilter === 'all' ? 'Semua Kelas, Guru & Tendik' : classFilter;
  const hash = shortHash8(
    `${params.schoolName}|${params.date}|${sessionFilter}|${classFilter}|${finalOverall.totalActive}|${finalOverall.effectivePresent}|${finalOverall.izin}|${finalOverall.sakit}|${finalOverall.alpha}`
  );
  const documentId = `ABQR-${params.date.replace(/-/g, '')}-${hash}`;

  return {
    date: params.date,
    dayStatusLabel: dayStatus.statusLabel,
    isEffectiveDay: dayStatus.isEffective,
    sessionFilter,
    sessionLabel,
    classFilter,
    scopeLabel,
    cityName: extractCityFromAddress(params.schoolAddress),
    documentId,
    verificationText: `${params.schoolName} | ${params.date} | ${documentId} | Hadir ${finalOverall.effectivePresent}/${finalOverall.totalActive} (${finalOverall.attendanceRate}%)`,
    overall: finalOverall,
    byRole,
    byClass,
    attentionRows: attentionAll.slice(0, maxAttention),
    attentionTotalCount: attentionAll.length,
  };
}
