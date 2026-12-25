import type {
  AppTimeZone,
  ScheduleOverrideEvent,
  ScheduleOverrideType,
  TeacherScheduleEntry,
  ThemeMode,
  ThemeScheduleMode,
} from './types';

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  0: 'Minggu',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
};

export const SCHEDULE_OVERRIDE_TYPE_LABELS: Record<ScheduleOverrideType, string> = {
  acara_khusus: 'Acara Khusus Sekolah',
  wajib_hadir_semua: 'Wajib Hadir Semua Guru',
  libur_guru: 'Libur / Bebas Tugas Guru',
  tukar_jadwal: 'Perubahan / Tukar Jadwal',
  sesi_tambahan: 'Sesi / Kelas Tambahan',
};

export function sanitizeThemeScheduleMode(raw: unknown): ThemeScheduleMode {
  if (raw === 'system' || raw === 'schedule' || raw === 'manual') return raw;
  return 'manual';
}

export function sanitizeHHmm(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : fallback;
}

function hhmmToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getLocalMinutesInTimeZone(now: Date, timeZone: AppTimeZone): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return h * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

/**
 * Resolves effective light/dark mode according to manual setting, OS preference,
 * or scheduled daytime/nighttime window in the school's configured timezone.
 */
export function resolveEffectiveThemeMode(opts: {
  themeMode: ThemeMode;
  themeScheduleMode?: ThemeScheduleMode;
  themeDayStart?: string;
  themeNightStart?: string;
  timeZone?: AppTimeZone;
  now?: Date;
  systemPrefersDark?: boolean;
}): ThemeMode {
  const mode = sanitizeThemeScheduleMode(opts.themeScheduleMode);
  if (mode === 'manual') {
    return opts.themeMode === 'dark' ? 'dark' : 'light';
  }
  if (mode === 'system') {
    return opts.systemPrefersDark ? 'dark' : 'light';
  }
  const dayStart = hhmmToMinutes(sanitizeHHmm(opts.themeDayStart, '06:00'));
  const nightStart = hhmmToMinutes(sanitizeHHmm(opts.themeNightStart, '18:00'));
  const current = getLocalMinutesInTimeZone(opts.now ?? new Date(), opts.timeZone ?? 'Asia/Jakarta');
  if (dayStart < nightStart) {
    return current >= dayStart && current < nightStart ? 'light' : 'dark';
  }
  // Overnight daytime edge case
  return current >= nightStart && current < dayStart ? 'dark' : 'light';
}

export function getDayOfWeekFromIsoDate(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return new Date().getDay();
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return d.getUTCDay();
}

export function sanitizeTeacherScheduleEntry(
  raw: Record<string, unknown>,
  existingId?: string
): TeacherScheduleEntry | null {
  const teacherName = String(raw.teacherName ?? '').trim().slice(0, 120);
  const className = String(raw.className ?? '').trim().slice(0, 80);
  if (!teacherName || !className) return null;
  const dayNum = Number(raw.dayOfWeek);
  const dayOfWeek = Number.isFinite(dayNum) ? Math.max(0, Math.min(6, Math.round(dayNum))) : 1;
  const now = new Date().toISOString();
  return {
    id: existingId || String(raw.id ?? `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    userId: raw.userId ? String(raw.userId).trim().slice(0, 80) : undefined,
    personId: raw.personId ? String(raw.personId).trim().slice(0, 80) : undefined,
    teacherName,
    dayOfWeek,
    startTime: sanitizeHHmm(raw.startTime, '07:00'),
    endTime: sanitizeHHmm(raw.endTime, '09:00'),
    className,
    subject: String(raw.subject ?? '').trim().slice(0, 80),
    sessionSlot:
      raw.sessionSlot === 'harian' ||
      raw.sessionSlot === 'jam_1_2' ||
      raw.sessionSlot === 'jam_3_4' ||
      raw.sessionSlot === 'jam_5_6' ||
      raw.sessionSlot === 'jam_7_8'
        ? raw.sessionSlot
        : undefined,
    active: raw.active !== false,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    updatedAt: now,
  };
}

export function sanitizeScheduleOverrideEvent(
  raw: Record<string, unknown>,
  createdBy = 'Admin',
  existingId?: string
): ScheduleOverrideEvent | null {
  const date = String(raw.date ?? '').trim();
  const title = String(raw.title ?? '').trim().slice(0, 140);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) return null;
  const validTypes: ScheduleOverrideType[] = [
    'acara_khusus',
    'wajib_hadir_semua',
    'libur_guru',
    'tukar_jadwal',
    'sesi_tambahan',
  ];
  const type: ScheduleOverrideType = validTypes.includes(raw.type as ScheduleOverrideType)
    ? (raw.type as ScheduleOverrideType)
    : 'acara_khusus';
  const teacherIds = Array.isArray(raw.teacherIds)
    ? raw.teacherIds.map((v) => String(v).trim()).filter(Boolean).slice(0, 200)
    : [];
  const classNames = Array.isArray(raw.classNames)
    ? raw.classNames.map((v) => String(v).trim()).filter(Boolean).slice(0, 100)
    : [];
  const now = new Date().toISOString();
  return {
    id: existingId || String(raw.id ?? `ovr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    date,
    type,
    title,
    teacherIds,
    classNames,
    startTime: raw.startTime ? sanitizeHHmm(raw.startTime, '') : '',
    endTime: raw.endTime ? sanitizeHHmm(raw.endTime, '') : '',
    note: String(raw.note ?? '').trim().slice(0, 300),
    active: raw.active !== false,
    createdBy: String(raw.createdBy ?? createdBy).slice(0, 100),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    updatedAt: now,
  };
}

function matchesTeacherIdentity(
  entry: { userId?: string; personId?: string; teacherName?: string },
  teacher: { userId?: string; personId?: string; name?: string }
): boolean {
  if (teacher.userId && entry.userId && teacher.userId === entry.userId) return true;
  if (teacher.personId && entry.personId && teacher.personId === entry.personId) return true;
  if (teacher.name && entry.teacherName) {
    return teacher.name.trim().toLowerCase() === entry.teacherName.trim().toLowerCase();
  }
  return false;
}

function overrideMatchesTeacher(
  ov: ScheduleOverrideEvent,
  teacher: { userId?: string; personId?: string; name?: string }
): boolean {
  if (!ov.teacherIds || ov.teacherIds.length === 0) return true; // applies to all teachers
  return ov.teacherIds.some(
    (id) =>
      id === teacher.userId ||
      id === teacher.personId ||
      (teacher.name && id.toLowerCase() === teacher.name.trim().toLowerCase())
  );
}

function timeWithinRange(timeHHmm: string, startHHmm: string, endHHmm: string): boolean {
  if (!startHHmm || !endHHmm) return true; // whole day
  const cur = hhmmToMinutes(timeHHmm);
  const start = hhmmToMinutes(startHHmm);
  const end = hhmmToMinutes(endHHmm);
  if (cur < 0 || start < 0 || end < 0) return true;
  // Allow 15-minute grace buffer before start and after end
  return cur >= start - 15 && cur <= end + 15;
}

export interface TeacherRequirementResult {
  required: boolean;
  hasScheduleConfig: boolean;
  reason: string;
  activeSchedules: TeacherScheduleEntry[];
  activeOverrides: ScheduleOverrideEvent[];
}

export function isTeacherRequiredOnDate(opts: {
  teacher: { userId?: string; personId?: string; name?: string };
  dateStr: string;
  schedules: TeacherScheduleEntry[];
  overrides: ScheduleOverrideEvent[];
}): TeacherRequirementResult {
  const dow = getDayOfWeekFromIsoDate(opts.dateStr);
  const teacherSchedules = opts.schedules.filter(
    (s) => s.active && matchesTeacherIdentity(s, opts.teacher)
  );
  const todaySchedules = teacherSchedules.filter((s) => s.dayOfWeek === dow);
  const todayOverrides = opts.overrides.filter(
    (ov) => ov.active && ov.date === opts.dateStr && overrideMatchesTeacher(ov, opts.teacher)
  );

  const holidayOverride = todayOverrides.find((ov) => ov.type === 'libur_guru');
  if (holidayOverride) {
    return {
      required: false,
      hasScheduleConfig: teacherSchedules.length > 0,
      reason: `Bebas tugas / libur khusus: ${holidayOverride.title}`,
      activeSchedules: [],
      activeOverrides: todayOverrides,
    };
  }

  const mandatoryOverride = todayOverrides.find(
    (ov) => ov.type === 'wajib_hadir_semua' || ov.type === 'acara_khusus' || ov.type === 'sesi_tambahan' || ov.type === 'tukar_jadwal'
  );
  if (mandatoryOverride) {
    return {
      required: true,
      hasScheduleConfig: teacherSchedules.length > 0,
      reason: `${SCHEDULE_OVERRIDE_TYPE_LABELS[mandatoryOverride.type]}: ${mandatoryOverride.title}`,
      activeSchedules: todaySchedules,
      activeOverrides: todayOverrides,
    };
  }

  if (todaySchedules.length > 0) {
    return {
      required: true,
      hasScheduleConfig: true,
      reason: `Terjadwal ${todaySchedules.length} sesi (${DAY_OF_WEEK_LABELS[dow]})`,
      activeSchedules: todaySchedules,
      activeOverrides: todayOverrides,
    };
  }

  if (teacherSchedules.length > 0) {
    return {
      required: false,
      hasScheduleConfig: true,
      reason: `Tidak ada jadwal mengajar pada hari ${DAY_OF_WEEK_LABELS[dow]}`,
      activeSchedules: [],
      activeOverrides: todayOverrides,
    };
  }

  // Fallback when no schedule has been entered yet: follow standard school rule
  return {
    required: true,
    hasScheduleConfig: false,
    reason: 'Belum ada jadwal khusus guru (mengikuti hari efektif madrasah)',
    activeSchedules: [],
    activeOverrides: todayOverrides,
  };
}

export interface ClassScanPermissionResult {
  allowed: boolean;
  bypassedBy: 'admin' | 'unrestricted_officer' | 'override' | 'schedule' | 'no_schedule_config' | null;
  reason: string;
}

/**
 * Enforces rule: regular staff/teachers may ONLY record student attendance for classes
 * inside their active teaching schedule or an active Admin special event override.
 * Admin and designated "Petugas Khusus" (unrestrictedOfficer) can scan all classes anytime.
 */
export function canStaffScanClassNow(opts: {
  role: string;
  unrestrictedOfficer?: boolean;
  teacher: { userId?: string; personId?: string; name?: string };
  targetClassName: string;
  targetPersonType: 'siswa' | 'guru' | 'tendik';
  dateStr: string;
  timeHHmm: string;
  schedules: TeacherScheduleEntry[];
  overrides: ScheduleOverrideEvent[];
}): ClassScanPermissionResult {
  if (opts.role === 'admin') {
    return { allowed: true, bypassedBy: 'admin', reason: 'Admin memiliki akses penuh semua kelas.' };
  }
  if (opts.unrestrictedOfficer) {
    return {
      allowed: true,
      bypassedBy: 'unrestricted_officer',
      reason: 'Petugas khusus dapat mengabsen seluruh kelas kapan saja.',
    };
  }

  const allActiveForTeacher = opts.schedules.filter(
    (s) => s.active && matchesTeacherIdentity(s, opts.teacher)
  );
  const dow = getDayOfWeekFromIsoDate(opts.dateStr);
  const normTargetClass = opts.targetClassName.trim().toLowerCase();

  // Check Admin date override events first
  const matchingOverride = opts.overrides.find((ov) => {
    if (!ov.active || ov.date !== opts.dateStr) return false;
    if (ov.type === 'libur_guru') return false;
    if (!overrideMatchesTeacher(ov, opts.teacher)) return false;
    if (ov.classNames.length > 0 && !ov.classNames.some((c) => c.trim().toLowerCase() === normTargetClass)) {
      return false;
    }
    return timeWithinRange(opts.timeHHmm, ov.startTime, ov.endTime);
  });

  if (matchingOverride) {
    return {
      allowed: true,
      bypassedBy: 'override',
      reason: `Diizinkan oleh jadwal khusus: ${matchingOverride.title}`,
    };
  }

  // If no weekly teaching schedule is configured for this teacher yet, preserve backward compatibility
  // ONLY if the teacher has ZERO schedules at all — once Admin assigns a schedule, strict enforcement activates!
  if (allActiveForTeacher.length === 0) {
    return {
      allowed: true,
      bypassedBy: 'no_schedule_config',
      reason: 'Belum ada jadwal mengajar khusus yang ditetapkan Admin untuk akun ini.',
    };
  }

  const todayMatchingClass = allActiveForTeacher.find(
    (s) =>
      s.dayOfWeek === dow &&
      s.className.trim().toLowerCase() === normTargetClass &&
      timeWithinRange(opts.timeHHmm, s.startTime, s.endTime)
  );

  if (todayMatchingClass) {
    return {
      allowed: true,
      bypassedBy: 'schedule',
      reason: `Sesuai jadwal ${todayMatchingClass.className} (${todayMatchingClass.startTime}–${todayMatchingClass.endTime})`,
    };
  }

  const todayList = allActiveForTeacher
    .filter((s) => s.dayOfWeek === dow)
    .map((s) => `${s.className} (${s.startTime}–${s.endTime})`);

  return {
    allowed: false,
    bypassedBy: null,
    reason:
      todayList.length > 0
        ? `Di luar jadwal mengajar! Kelas ${opts.targetClassName} tidak termasuk jadwal Anda pukul ${opts.timeHHmm} WIB. Jadwal hari ini: ${todayList.join(', ')}.`
        : `Anda tidak memiliki jadwal mengajar pada hari ${DAY_OF_WEEK_LABELS[dow]} untuk kelas ${opts.targetClassName}. Hubungi Admin jika ada acara khusus / tugas tambahan.`,
  };
}
