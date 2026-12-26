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

export function parseDayOfWeekInput(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.round(raw);
    return n >= 0 && n <= 6 ? n : null;
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^[0-6]$/.test(s)) return Number(s);
  if (s.startsWith('ming') || s.startsWith('ahad') || s.startsWith('sun')) return 0;
  if (s.startsWith('sen') || s.startsWith('mon')) return 1;
  if (s.startsWith('sel') || s.startsWith('tue')) return 2;
  if (s.startsWith('rab') || s.startsWith('wed')) return 3;
  if (s.startsWith('kam') || s.startsWith('thu')) return 4;
  if (s.startsWith('jum') || s.startsWith('fri')) return 5;
  if (s.startsWith('sab') || s.startsWith('sat')) return 6;
  return null;
}

function normalizeScheduleHeader(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function pickScheduleField(row: Record<string, unknown>, aliases: string[]): unknown {
  const keys = Object.keys(row);
  for (const k of keys) {
    if (aliases.includes(normalizeScheduleHeader(k))) {
      const val = row[k];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return val;
      }
    }
  }
  return '';
}

function normalizeExcelTimeCell(raw: unknown, fallback: string): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw < 1) {
    const totalMins = Math.round(raw * 24 * 60) % (24 * 60);
    const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  const s = String(raw ?? '').trim().replace(/\s*wib$/i, '').replace('.', ':');
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (m) {
    const hh = String(Math.min(23, Number(m[1]))).padStart(2, '0');
    const mm = String(Math.min(59, Number(m[2]))).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  return fallback;
}

export interface ScheduleExportRow {
  ID: string;
  Nama_Guru: string;
  Hari: string;
  Jam_Mulai: string;
  Jam_Selesai: string;
  Kelas: string;
  Mapel: string;
  Sesi: string;
  Aktif: string;
}

export function buildScheduleExportRows(schedules: TeacherScheduleEntry[]): ScheduleExportRow[] {
  return schedules.map((s) => ({
    ID: s.id,
    Nama_Guru: s.teacherName,
    Hari: DAY_OF_WEEK_LABELS[s.dayOfWeek] ?? 'Senin',
    Jam_Mulai: s.startTime,
    Jam_Selesai: s.endTime,
    Kelas: s.className,
    Mapel: s.subject || '',
    Sesi: s.sessionSlot || '',
    Aktif: s.active ? 'Ya' : 'Tidak',
  }));
}

export function buildScheduleTemplateRows(sampleTeacherName = 'Nama Guru Contoh', sampleClass = 'X IPA 1'): ScheduleExportRow[] {
  return [
    {
      ID: '',
      Nama_Guru: sampleTeacherName,
      Hari: 'Senin',
      Jam_Mulai: '13:00',
      Jam_Selesai: '14:30',
      Kelas: sampleClass,
      Mapel: 'Matematika',
      Sesi: 'jam_1_2',
      Aktif: 'Ya',
    },
    {
      ID: '',
      Nama_Guru: sampleTeacherName,
      Hari: 'Rabu',
      Jam_Mulai: '14:30',
      Jam_Selesai: '16:00',
      Kelas: sampleClass,
      Mapel: 'Matematika',
      Sesi: 'jam_3_4',
      Aktif: 'Ya',
    },
  ];
}

export function parseImportedScheduleRows(
  rows: Array<Record<string, unknown>>,
  teachers: Array<{ id: string; name: string; subject?: string }>,
  users: Array<{ id: string; name: string; personId?: string }>
): { entries: TeacherScheduleEntry[]; errors: string[] } {
  const entries: TeacherScheduleEntry[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;
    const rawName = String(
      pickScheduleField(row, ['namaguru', 'guru', 'teacher', 'teachername', 'nama', 'pendidik'])
    ).trim();
    const rawClass = String(
      pickScheduleField(row, ['kelas', 'class', 'classname', 'rombel', 'unitkelas'])
    ).trim();
    const rawDay = pickScheduleField(row, ['hari', 'day', 'dayofweek']);
    const rawStart = pickScheduleField(row, ['jammulai', 'mulai', 'starttime', 'jammasuk']);
    const rawEnd = pickScheduleField(row, ['jamselesai', 'selesai', 'endtime', 'jamkeluar']);
    const rawSubject = String(
      pickScheduleField(row, ['mapel', 'matapelajaran', 'subject'])
    ).trim();
    const rawSlot = String(pickScheduleField(row, ['sesi', 'sessionslot', 'sesijam'])).trim();
    const rawActive = String(pickScheduleField(row, ['aktif', 'active', 'status'])).trim().toLowerCase();
    const rawId = String(pickScheduleField(row, ['id'])).trim();

    if (!rawName && !rawClass) continue; // skip blank row
    if (!rawName) {
      errors.push(`Baris ${rowNum}: kolom Nama_Guru kosong.`);
      continue;
    }
    if (!rawClass) {
      errors.push(`Baris ${rowNum} (${rawName}): kolom Kelas kosong.`);
      continue;
    }
    const dayOfWeek = parseDayOfWeekInput(rawDay);
    if (dayOfWeek === null) {
      errors.push(`Baris ${rowNum} (${rawName}): hari "${String(rawDay)}" tidak dikenali (gunakan Senin–Minggu atau 0–6).`);
      continue;
    }

    const startTime = normalizeExcelTimeCell(rawStart, '13:00');
    const endTime = normalizeExcelTimeCell(rawEnd, '14:30');
    const normName = rawName.toLowerCase();
    const matchedTeacher = teachers.find((t) => t.name.trim().toLowerCase() === normName);
    const matchedUser = users.find(
      (u) =>
        (matchedTeacher && u.personId === matchedTeacher.id) ||
        u.name.trim().toLowerCase() === normName
    );
    const active = rawActive === '' ? true : !['tidak', 'nonaktif', 'no', 'false', '0'].includes(rawActive);

    const entry = sanitizeTeacherScheduleEntry(
      {
        id: rawId || undefined,
        personId: matchedTeacher?.id,
        userId: matchedUser?.id,
        teacherName: matchedTeacher?.name || rawName,
        dayOfWeek,
        startTime,
        endTime,
        className: rawClass,
        subject: rawSubject || matchedTeacher?.subject || '',
        sessionSlot: rawSlot || undefined,
        active,
      },
      rawId || undefined
    );
    if (entry) entries.push(entry);
  }

  return { entries, errors };
}

export const SCHEDULE_WEEK_DAY_ORDER: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

/** Formats teaching days into a neat Indonesian summary (e.g. "Senin – Minggu (kecuali Kamis tanpa jadwal, Jumat libur)"). */
export function formatActiveDaysSummary(
  activeDays: number[],
  effectiveDays?: number[]
): string {
  const activeSet = new Set(activeDays.filter((d) => d >= 0 && d <= 6));
  if (activeSet.size === 0) return '—';
  const orderedActive = SCHEDULE_WEEK_DAY_ORDER.filter((d) => activeSet.has(d));
  const effSet =
    Array.isArray(effectiveDays) && effectiveDays.length > 0
      ? new Set(effectiveDays.filter((d) => d >= 0 && d <= 6))
      : null;

  if (effSet) {
    const offDays = SCHEDULE_WEEK_DAY_ORDER.filter((d) => !effSet.has(d) && !activeSet.has(d));
    const skippedEffDays = SCHEDULE_WEEK_DAY_ORDER.filter((d) => effSet.has(d) && !activeSet.has(d));
    // Show "Senin – Minggu (kecuali ...)" when teacher covers almost the entire effective week
    if (orderedActive.length >= 4 && skippedEffDays.length <= 2) {
      const notes: string[] = [];
      if (skippedEffDays.length > 0) {
        notes.push(`kecuali ${skippedEffDays.map((d) => DAY_OF_WEEK_LABELS[d]).join(', ')} tanpa jadwal`);
      }
      if (offDays.length > 0) {
        notes.push(`${offDays.map((d) => DAY_OF_WEEK_LABELS[d]).join(', ')} libur`);
      }
      return notes.length > 0
        ? `Senin – Minggu (${notes.join(', ')})`
        : 'Senin – Minggu';
    }
  }

  // Group contiguous runs along Senin..Minggu
  const idxOf = (d: number) => SCHEDULE_WEEK_DAY_ORDER.indexOf(d);
  const runs: number[][] = [];
  for (const d of orderedActive) {
    const last = runs[runs.length - 1];
    if (last && idxOf(d) === idxOf(last[last.length - 1]) + 1) {
      last.push(d);
    } else {
      runs.push([d]);
    }
  }
  return runs
    .map((run) => {
      if (run.length >= 3) {
        return `${DAY_OF_WEEK_LABELS[run[0]]} – ${DAY_OF_WEEK_LABELS[run[run.length - 1]]}`;
      }
      return run.map((d) => DAY_OF_WEEK_LABELS[d]).join(', ');
    })
    .join(', ');
}

function findMentionedDays(text: string): number[] {
  const low = text.toLowerCase().replace(/['’]/g, '');
  const found: number[] = [];
  const patterns: Array<[number, RegExp]> = [
    [1, /\bsen(?:in)?\b/],
    [2, /\bsel(?:asa)?\b/],
    [3, /\brab(?:u)?\b/],
    [4, /\bkam(?:is)?\b/],
    [5, /\bjum(?:at)?\b/],
    [6, /\bsab(?:tu)?\b/],
    [0, /\b(?:minggu|ahad)\b/],
  ];
  for (const [day, rx] of patterns) {
    if (rx.test(low)) found.push(day);
  }
  return found;
}

/** Parses Indonesian day expressions including ranges & exclusions ("Senin - Minggu kecuali kamis tidak ada jadwal dan jum'at libur"). */
export function parseScheduleDayExpression(
  raw: unknown,
  effectiveDays?: number[]
): number[] {
  const s = String(raw ?? '').trim();
  if (!s) {
    return Array.isArray(effectiveDays) && effectiveDays.length > 0
      ? SCHEDULE_WEEK_DAY_ORDER.filter((d) => effectiveDays.includes(d))
      : [1, 2, 3, 4, 6, 0];
  }
  const single = parseDayOfWeekInput(s);
  if (single !== null && !/[-–—,]|kecuali|dan|libur/i.test(s)) {
    return [single];
  }

  const normalized = s.toLowerCase().replace(/['’]/g, '');
  const splitExc = normalized.split(/\bkecuali\b|\btanpa\b|\bselain\b/);
  const basePart = splitExc[0] ?? '';
  const excludePart = splitExc.slice(1).join(' ');

  let baseDays: number[] = [];
  const rangeMatch = /(senin|selasa|rabu|kamis|jumat|sabtu|minggu|ahad)\s*(?:-|–|—|s\.?d\.?|sampai|hingga)\s*(senin|selasa|rabu|kamis|jumat|sabtu|minggu|ahad)/.exec(
    basePart
  );
  if (rangeMatch) {
    const startD = parseDayOfWeekInput(rangeMatch[1]);
    const endD = parseDayOfWeekInput(rangeMatch[2]);
    if (startD !== null && endD !== null) {
      const startIdx = SCHEDULE_WEEK_DAY_ORDER.indexOf(startD);
      const endIdx = SCHEDULE_WEEK_DAY_ORDER.indexOf(endD);
      if (startIdx <= endIdx) {
        baseDays = SCHEDULE_WEEK_DAY_ORDER.slice(startIdx, endIdx + 1);
      } else {
        baseDays = [
          ...SCHEDULE_WEEK_DAY_ORDER.slice(startIdx),
          ...SCHEDULE_WEEK_DAY_ORDER.slice(0, endIdx + 1),
        ];
      }
    }
  } else {
    baseDays = findMentionedDays(basePart);
  }

  if (baseDays.length === 0) {
    baseDays =
      Array.isArray(effectiveDays) && effectiveDays.length > 0
        ? SCHEDULE_WEEK_DAY_ORDER.filter((d) => effectiveDays.includes(d))
        : [1, 2, 3, 4, 6, 0];
  }

  const excluded = new Set<number>(findMentionedDays(excludePart));
  // Also exclude days explicitly marked "libur" inside basePart (e.g. "jumat libur")
  if (/libur/.test(basePart)) {
    const segs = basePart.split(/[,;]|dan/);
    for (const seg of segs) {
      if (/libur|tidak ada jadwal|off/.test(seg)) {
        for (const d of findMentionedDays(seg)) excluded.add(d);
      }
    }
  }

  const result = SCHEDULE_WEEK_DAY_ORDER.filter(
    (d) => baseDays.includes(d) && !excluded.has(d)
  );
  return result.length > 0 ? result : SCHEDULE_WEEK_DAY_ORDER.filter((d) => baseDays.includes(d));
}

export interface ScheduleFilterCriteria {
  dayOfWeek?: number | 'all';
  teacher?: string;
  subject?: string;
  className?: string;
  search?: string;
  activeOnly?: boolean;
}

export function filterTeacherSchedules(
  schedules: TeacherScheduleEntry[],
  filters: ScheduleFilterCriteria
): TeacherScheduleEntry[] {
  const teacherQ = (filters.teacher ?? '').trim().toLowerCase();
  const subjectQ = (filters.subject ?? '').trim().toLowerCase();
  const classQ = (filters.className ?? '').trim().toLowerCase();
  const searchQ = (filters.search ?? '').trim().toLowerCase();
  return schedules.filter((s) => {
    if (filters.activeOnly && !s.active) return false;
    if (filters.dayOfWeek !== undefined && filters.dayOfWeek !== 'all' && s.dayOfWeek !== filters.dayOfWeek) {
      return false;
    }
    if (teacherQ && s.teacherName.trim().toLowerCase() !== teacherQ) return false;
    if (subjectQ && (s.subject || 'Umum / Tanpa Mapel').trim().toLowerCase() !== subjectQ) {
      return false;
    }
    if (classQ && s.className.trim().toLowerCase() !== classQ) return false;
    if (searchQ) {
      const hay = `${s.teacherName} ${s.subject || ''} ${s.className} ${DAY_OF_WEEK_LABELS[s.dayOfWeek] ?? ''} ${s.startTime} ${s.endTime}`.toLowerCase();
      if (!hay.includes(searchQ)) return false;
    }
    return true;
  });
}

export interface DayScheduleGroup {
  dayOfWeek: number;
  label: string;
  isHoliday: boolean;
  entries: TeacherScheduleEntry[];
}

export function groupSchedulesByDay(
  schedules: TeacherScheduleEntry[],
  effectiveDays?: number[]
): DayScheduleGroup[] {
  const effSet =
    Array.isArray(effectiveDays) && effectiveDays.length > 0
      ? new Set(effectiveDays.filter((d) => d >= 0 && d <= 6))
      : null;

  return SCHEDULE_WEEK_DAY_ORDER.map((dayOfWeek) => {
    const entries = schedules
      .filter((s) => s.dayOfWeek === dayOfWeek)
      .sort((a, b) => {
        const t = a.startTime.localeCompare(b.startTime);
        if (t !== 0) return t;
        const c = a.className.localeCompare(b.className, 'id', { numeric: true });
        if (c !== 0) return c;
        return a.teacherName.localeCompare(b.teacherName, 'id');
      });
    return {
      dayOfWeek,
      label: DAY_OF_WEEK_LABELS[dayOfWeek] ?? String(dayOfWeek),
      isHoliday: effSet ? !effSet.has(dayOfWeek) : false,
      entries,
    };
  });
}

const SESSION_SLOT_DISPLAY_LABELS: Record<string, string> = {
  harian: 'Harian',
  jam_1_2: 'Sesi 1–2',
  jam_3_4: 'Sesi 3–4',
  jam_5_6: 'Sesi 5–6',
  jam_7_8: 'Sesi 7–8',
};

export interface DailyGroupedScheduleRow {
  key: string;
  subject: string;
  teacherName: string;
  sessionCount: number;
  timeRanges: string[];
  sessionLabels: string[];
  classes: string[];
  classesText: string;
  entries: TeacherScheduleEntry[];
}

export interface MadrasahDailyGroup extends DayScheduleGroup {
  groupedRows: DailyGroupedScheduleRow[];
  totalSessions: number;
  uniqueSubjects: number;
  uniqueTeachers: number;
  uniqueClasses: number;
}

/**
 * Groups one day's teaching sessions by Subject + Teacher so daily schedules read cleanly
 * with aggregated session times, session counts, and numerically sorted class lists.
 */
export function buildDailyGroupedScheduleRows(
  entries: TeacherScheduleEntry[]
): DailyGroupedScheduleRow[] {
  const buckets = new Map<
    string,
    {
      subject: string;
      teacherName: string;
      timeRanges: Set<string>;
      sessionLabels: Set<string>;
      classes: Set<string>;
      entries: TeacherScheduleEntry[];
    }
  >();

  for (const entry of entries) {
    const subject = (entry.subject || '').trim() || 'Umum / Tanpa Mapel';
    const teacherName = entry.teacherName.trim() || '—';
    const key = `${subject.toLowerCase()}||${teacherName.toLowerCase()}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        subject,
        teacherName,
        timeRanges: new Set(),
        sessionLabels: new Set(),
        classes: new Set(),
        entries: [],
      };
      buckets.set(key, bucket);
    }
    bucket.timeRanges.add(`${entry.startTime}–${entry.endTime}`);
    if (entry.sessionSlot) {
      bucket.sessionLabels.add(SESSION_SLOT_DISPLAY_LABELS[entry.sessionSlot] ?? entry.sessionSlot);
    }
    if (entry.className.trim()) {
      bucket.classes.add(entry.className.trim());
    }
    bucket.entries.push(entry);
  }

  return Array.from(buckets.entries())
    .map(([key, b]) => {
      const sortedEntries = [...b.entries].sort((x, y) => {
        const t = x.startTime.localeCompare(y.startTime);
        if (t !== 0) return t;
        return x.className.localeCompare(y.className, 'id', { numeric: true });
      });
      const classes = Array.from(b.classes).sort((x, y) =>
        x.localeCompare(y, 'id', { numeric: true })
      );
      const timeRanges = Array.from(b.timeRanges).sort((x, y) => x.localeCompare(y));
      return {
        key,
        subject: b.subject,
        teacherName: b.teacherName,
        sessionCount: sortedEntries.length,
        timeRanges,
        sessionLabels: Array.from(b.sessionLabels),
        classes,
        classesText: classes.join(', '),
        entries: sortedEntries,
      };
    })
    .sort((a, b) => {
      const firstTimeA = a.timeRanges[0] ?? '';
      const firstTimeB = b.timeRanges[0] ?? '';
      const t = firstTimeA.localeCompare(firstTimeB);
      if (t !== 0) return t;
      const s = a.subject.localeCompare(b.subject, 'id');
      if (s !== 0) return s;
      return a.teacherName.localeCompare(b.teacherName, 'id');
    });
}

export function buildMadrasahDailyGroups(
  schedules: TeacherScheduleEntry[],
  effectiveDays?: number[]
): MadrasahDailyGroup[] {
  return groupSchedulesByDay(schedules, effectiveDays).map((dayGroup) => {
    const groupedRows = buildDailyGroupedScheduleRows(dayGroup.entries);
    const subjects = new Set(groupedRows.map((r) => r.subject.toLowerCase()));
    const teachers = new Set(groupedRows.map((r) => r.teacherName.toLowerCase()));
    const classes = new Set(dayGroup.entries.map((e) => e.className.trim().toLowerCase()).filter(Boolean));
    return {
      ...dayGroup,
      groupedRows,
      totalSessions: dayGroup.entries.length,
      uniqueSubjects: subjects.size,
      uniqueTeachers: teachers.size,
      uniqueClasses: classes.size,
    };
  });
}

export interface SubjectSummaryRow {
  Mata_Pelajaran: string;
  Jumlah_Sesi: number;
  Guru_Pengampu: string;
  Kelas: string;
  Hari: string;
}

export function buildSubjectSummaryRows(
  schedules: TeacherScheduleEntry[],
  effectiveDays?: number[]
): SubjectSummaryRow[] {
  const bySubject = new Map<
    string,
    { label: string; count: number; teachers: Set<string>; classes: Set<string>; days: Set<number> }
  >();
  for (const s of schedules) {
    const label = (s.subject || '').trim() || 'Umum / Tanpa Mapel';
    const key = label.toLowerCase();
    let bucket = bySubject.get(key);
    if (!bucket) {
      bucket = { label, count: 0, teachers: new Set(), classes: new Set(), days: new Set() };
      bySubject.set(key, bucket);
    }
    bucket.count += 1;
    if (s.teacherName) bucket.teachers.add(s.teacherName);
    if (s.className) bucket.classes.add(s.className);
    bucket.days.add(s.dayOfWeek);
  }
  return Array.from(bySubject.values())
    .sort((a, b) => a.label.localeCompare(b.label, 'id'))
    .map((b) => {
      const orderedDays = SCHEDULE_WEEK_DAY_ORDER.filter((d) => b.days.has(d));
      const dayText =
        Array.isArray(effectiveDays) && effectiveDays.length > 0
          ? formatActiveDaysSummary(orderedDays, effectiveDays)
          : orderedDays.map((d) => DAY_OF_WEEK_LABELS[d]).join(', ');
      return {
        Mata_Pelajaran: b.label,
        Jumlah_Sesi: b.count,
        Guru_Pengampu: Array.from(b.teachers).sort((x, y) => x.localeCompare(y, 'id')).join(', '),
        Kelas: Array.from(b.classes)
          .sort((x, y) => x.localeCompare(y, 'id', { numeric: true }))
          .join(', '),
        Hari: dayText,
      };
    });
}

export function buildSubjectTemplateRows(
  sampleTeacherName = 'Akik Hasim Fajari',
  sampleSubject = 'Informatika'
): SubjectSummaryRow[] {
  return [
    {
      Mata_Pelajaran: sampleSubject,
      Jumlah_Sesi: 14,
      Guru_Pengampu: sampleTeacherName,
      Kelas:
        '11 IPA 1, 11 IPA 2, 11 IPA 3, 11 IPA 4, 11 IPA 5, 11 IPS 1, 11 IPS 2, 12 IPA 1, 12 IPA 2, 12 IPA 3, 12 IPA 4, 12 IPA 5, 12 IPS 1, 12 IPS 2',
      Hari: "Senin - Minggu kecuali kamis tidak ada jadwal dan jum'at libur",
    },
  ];
}

/** Parses uploaded Mata_Pelajaran Excel/CSV summary rows into individual TeacherScheduleEntry rows. */
export function parseImportedSubjectRows(
  rows: Array<Record<string, unknown>>,
  teachers: Array<{ id: string; name: string; subject?: string }>,
  users: Array<{ id: string; name: string; personId?: string }>,
  effectiveDays?: number[]
): { entries: TeacherScheduleEntry[]; errors: string[] } {
  const entries: TeacherScheduleEntry[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;
    const rawSubject = String(
      pickScheduleField(row, ['matapelajaran', 'mapel', 'subject'])
    ).trim();
    const rawTeacher = String(
      pickScheduleField(row, ['gurupengampu', 'namaguru', 'guru', 'teacher', 'teachername'])
    ).trim();
    const rawClasses = String(
      pickScheduleField(row, ['kelas', 'daftarkelas', 'rombel', 'classes', 'class'])
    ).trim();
    const rawDays = pickScheduleField(row, ['hari', 'jadwalhari', 'days']);
    const rawStart = pickScheduleField(row, ['jammulai', 'mulai', 'starttime']);
    const rawEnd = pickScheduleField(row, ['jamselesai', 'selesai', 'endtime']);

    if (!rawSubject && !rawTeacher && !rawClasses) continue;
    if (!rawTeacher) {
      errors.push(`Baris ${rowNum}: kolom Guru_Pengampu kosong.`);
      continue;
    }
    if (!rawClasses) {
      errors.push(`Baris ${rowNum} (${rawSubject || rawTeacher}): kolom Kelas kosong.`);
      continue;
    }

    const teacherNames = rawTeacher
      .split(/[,;\n]/)
      .map((x) => x.trim())
      .filter(Boolean);
    const primaryTeacherName = teacherNames[0] || rawTeacher;
    const normTeacher = primaryTeacherName.toLowerCase();
    const matchedTeacher = teachers.find((t) => t.name.trim().toLowerCase() === normTeacher);
    const matchedUser = users.find(
      (u) =>
        (matchedTeacher && u.personId === matchedTeacher.id) ||
        u.name.trim().toLowerCase() === normTeacher
    );

    const classList = rawClasses
      .split(/[,;\n]/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (classList.length === 0) {
      errors.push(`Baris ${rowNum}: tidak ada nama kelas valid.`);
      continue;
    }

    const activeDays = parseScheduleDayExpression(rawDays, effectiveDays);
    const startTime = normalizeExcelTimeCell(rawStart, '13:00');
    const endTime = normalizeExcelTimeCell(rawEnd, '14:30');

    // Distribute classes evenly across active teaching days (1 session per class)
    classList.forEach((cls, idx) => {
      const assignedDay = activeDays[idx % activeDays.length];
      const entry = sanitizeTeacherScheduleEntry({
        personId: matchedTeacher?.id,
        userId: matchedUser?.id,
        teacherName: matchedTeacher?.name || primaryTeacherName,
        dayOfWeek: assignedDay,
        startTime,
        endTime,
        className: cls,
        subject: rawSubject || matchedTeacher?.subject || '',
        active: true,
      });
      if (entry) entries.push(entry);
    });
  }

  return { entries, errors };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildScheduleCsvContent(schedules: TeacherScheduleEntry[]): string {
  const headers: Array<keyof ScheduleExportRow> = [
    'ID',
    'Nama_Guru',
    'Hari',
    'Jam_Mulai',
    'Jam_Selesai',
    'Kelas',
    'Mapel',
    'Sesi',
    'Aktif',
  ];
  const rows = buildScheduleExportRows(schedules);
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  // UTF-8 BOM ensures Microsoft Excel opens Indonesian characters cleanly
  return '\uFEFF' + lines.join('\r\n');
}

export function buildSubjectSummaryCsvContent(rows: SubjectSummaryRow[]): string {
  const headers: Array<keyof SubjectSummaryRow> = [
    'Mata_Pelajaran',
    'Jumlah_Sesi',
    'Guru_Pengampu',
    'Kelas',
    'Hari',
  ];
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export interface ScheduleImportConflictItem {
  kind: 'duplicate' | 'teacher_overlap' | 'class_overlap' | 'holiday';
  dayLabel: string;
  timeRange: string;
  message: string;
}

export interface ScheduleImportConflictAnalysis {
  newCount: number;
  updateCount: number;
  duplicates: ScheduleImportConflictItem[];
  teacherOverlaps: ScheduleImportConflictItem[];
  classOverlaps: ScheduleImportConflictItem[];
  holidayWarnings: ScheduleImportConflictItem[];
  totalIssues: number;
}

function schedulesTimeOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const as = hhmmToMinutes(aStart);
  const ae = hhmmToMinutes(aEnd);
  const bs = hhmmToMinutes(bStart);
  const be = hhmmToMinutes(bEnd);
  if (as < 0 || ae < 0 || bs < 0 || be < 0) return false;
  return as < be && bs < ae;
}

/**
 * Analyzes incoming schedule entries against existing schedules (and against each other)
 * to surface exact duplicates, teacher time overlaps, class time overlaps, and holiday days
 * before committing an Excel/CSV import.
 */
export function analyzeScheduleImportConflicts(
  incoming: TeacherScheduleEntry[],
  existing: TeacherScheduleEntry[],
  effectiveDays?: number[],
  mode: 'merge' | 'replace' = 'merge'
): ScheduleImportConflictAnalysis {
  const effSet =
    Array.isArray(effectiveDays) && effectiveDays.length > 0
      ? new Set(effectiveDays.filter((d) => d >= 0 && d <= 6))
      : null;

  const duplicates: ScheduleImportConflictItem[] = [];
  const teacherOverlaps: ScheduleImportConflictItem[] = [];
  const classOverlaps: ScheduleImportConflictItem[] = [];
  const holidayWarnings: ScheduleImportConflictItem[] = [];

  const pool: TeacherScheduleEntry[] = mode === 'replace' ? [] : [...existing];
  let newCount = 0;
  let updateCount = 0;

  for (const item of incoming) {
    const dayLabel = DAY_OF_WEEK_LABELS[item.dayOfWeek] ?? String(item.dayOfWeek);
    const timeRange = `${item.startTime}–${item.endTime}`;

    if (effSet && !effSet.has(item.dayOfWeek)) {
      holidayWarnings.push({
        kind: 'holiday',
        dayLabel,
        timeRange,
        message: `${item.teacherName} (${item.className}) dijadwalkan pada hari ${dayLabel} yang merupakan hari libur madrasah.`,
      });
    }

    const exactIdx = pool.findIndex(
      (cur) =>
        (item.id && cur.id === item.id) ||
        (cur.teacherName.trim().toLowerCase() === item.teacherName.trim().toLowerCase() &&
          cur.dayOfWeek === item.dayOfWeek &&
          cur.className.trim().toLowerCase() === item.className.trim().toLowerCase() &&
          cur.startTime === item.startTime)
    );

    if (exactIdx >= 0) {
      updateCount += 1;
      duplicates.push({
        kind: 'duplicate',
        dayLabel,
        timeRange,
        message: `Duplikat ${dayLabel} ${timeRange}: ${item.teacherName} — ${item.className} (${item.subject || 'Umum'}) akan diperbarui.`,
      });
      pool[exactIdx] = item;
      continue;
    }

    for (const other of pool) {
      if (other.dayOfWeek !== item.dayOfWeek) continue;
      if (!schedulesTimeOverlap(item.startTime, item.endTime, other.startTime, other.endTime)) {
        continue;
      }
      const sameTeacher =
        other.teacherName.trim().toLowerCase() === item.teacherName.trim().toLowerCase();
      const sameClass =
        other.className.trim().toLowerCase() === item.className.trim().toLowerCase();

      if (sameTeacher && !sameClass) {
        teacherOverlaps.push({
          kind: 'teacher_overlap',
          dayLabel,
          timeRange,
          message: `Bentrok guru ${item.teacherName} (${dayLabel} ${timeRange}): ${item.className} bertabrakan dengan ${other.className} (${other.startTime}–${other.endTime}).`,
        });
      } else if (sameClass && !sameTeacher) {
        classOverlaps.push({
          kind: 'class_overlap',
          dayLabel,
          timeRange,
          message: `Bentrok kelas ${item.className} (${dayLabel} ${timeRange}): ${item.teacherName} (${item.subject || 'Umum'}) bertabrakan dengan ${other.teacherName} (${other.subject || 'Umum'}).`,
        });
      }
    }

    newCount += 1;
    pool.push(item);
  }

  return {
    newCount,
    updateCount,
    duplicates,
    teacherOverlaps,
    classOverlaps,
    holidayWarnings,
    totalIssues:
      duplicates.length + teacherOverlaps.length + classOverlaps.length + holidayWarnings.length,
  };
}


