import type {
  AlphaMode,
  AppTimeZone,
  AttendanceRecord,
  AttendanceStatus,
  CardDesigns,
  CardLayoutVariant,
  CardRoleDesign,
  CardTheme,
  ClientSettings,
  ClientUser,
  CounselorContact,
  FeedbackCategory,
  FeedbackStatus,
  LessonSessionId,
  LessonSessionSchedule,
  PersonRecord,
  PersonType,
  PublicSettings,
  QrVoiceGender,
  QrVoiceLanguage,
  ServerSettings,
  ServerUser,
  SheetsPullScopes,
  SheetsSyncMode,
  UserRole,
} from './types';
import {
  DEFAULT_CALENDAR_EVENTS,
  DEFAULT_EFFECTIVE_DAYS,
  sanitizeCalendarEvents,
  sanitizeEffectiveDays,
} from './calendar';
import {
  sanitizePermissionOverrides,
  sanitizePermissionProfileInput,
  sanitizeRolePermissionsMatrix,
} from './permissions';
import { sanitizeHHmm, sanitizeThemeScheduleMode } from './schedules';

export const TEACHER_UNIT_NAME = 'Dewan Guru';
export const TENDIK_UNIT_NAME = 'Staf TU / Tendik';

export function createDefaultSheetsPullScopes(): SheetsPullScopes {
  return {
    siswa: true,
    guru: true,
    tendik: true,
    absensi: true,
    izinSakit: true,
    pengguna: true,
    pengaturan: true,
  };
}

export function sanitizeSheetsSyncMode(raw: unknown): SheetsSyncMode {
  if (raw === 'two_way') return 'two_way';
  if (raw === 'append_only') return 'append_only';
  return 'read_only';
}

export function sanitizeSheetsLivePullIntervalSec(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 60;
  return Math.max(15, Math.min(3600, Math.round(n)));
}

export function sanitizeSheetsPullScopes(raw: unknown, fallback?: SheetsPullScopes): SheetsPullScopes {
  const base = fallback ?? createDefaultSheetsPullScopes();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base };
  const obj = raw as Record<string, unknown>;
  const pick = (k: keyof SheetsPullScopes) => (typeof obj[k] === 'boolean' ? (obj[k] as boolean) : base[k]);
  return {
    siswa: pick('siswa'),
    guru: pick('guru'),
    tendik: pick('tendik'),
    absensi: pick('absensi'),
    izinSakit: pick('izinSakit'),
    pengguna: pick('pengguna'),
    pengaturan: pick('pengaturan'),
  };
}

export function getPersonTypeLabel(type: PersonType): string {
  if (type === 'guru') return 'Guru';
  if (type === 'tendik') return 'Staf TU / Tendik';
  return 'Siswa';
}

export function getPersonTypeShortLabel(type: PersonType): string {
  if (type === 'guru') return 'Guru';
  if (type === 'tendik') return 'Tendik';
  return 'Siswa';
}

export function getPersonCodeLabel(type: PersonType): string {
  if (type === 'guru') return 'NIP / NUPTK';
  if (type === 'tendik') return 'NIP / ID Staf';
  return 'NISN';
}

export function getDefaultClassNameForType(type: PersonType, fallbackClass = 'X IPA 1'): string {
  if (type === 'guru') return TEACHER_UNIT_NAME;
  if (type === 'tendik') return TENDIK_UNIT_NAME;
  return fallbackClass;
}

export function getQrPrefixForType(type: PersonType): string {
  if (type === 'guru') return 'G';
  if (type === 'tendik') return 'T';
  return 'S';
}

export function parsePersonType(raw: unknown): PersonType {
  const s = String(raw ?? '').trim().toLowerCase();
  if (
    s.includes('tendik') ||
    s.includes('staf') ||
    s.includes('staff') ||
    s.includes('tata usaha') ||
    s === 'tu' ||
    s.includes('tu/') ||
    s.includes('pegawai') ||
    s.includes('karyawan')
  ) {
    return 'tendik';
  }
  if (s.includes('guru') || s.includes('pendidik')) {
    return 'guru';
  }
  return 'siswa';
}

export function isNonStudentUnit(className: string): boolean {
  const c = className.trim().toLowerCase();
  return c === TEACHER_UNIT_NAME.toLowerCase() || c === TENDIK_UNIT_NAME.toLowerCase();
}

export function parseLessonSession(raw: unknown): import('./types').LessonSessionId {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'jam_1_2' || s === '1-2' || s === 'jam 1-2' || s === 'jam 1–2') return 'jam_1_2';
  if (s === 'jam_3_4' || s === '3-4' || s === 'jam 3-4' || s === 'jam 3–4') return 'jam_3_4';
  if (s === 'jam_5_6' || s === '5-6' || s === 'jam 5-6' || s === 'jam 5–6') return 'jam_5_6';
  if (s === 'jam_7_8' || s === '7-8' || s === 'jam 7-8' || s === 'jam 7–8' || s === 'lembur') return 'jam_7_8';
  return 'harian';
}

export const DEFAULT_LESSON_SESSIONS: LessonSessionSchedule[] = [
  { id: 'jam_1_2', shortLabel: 'Jam 1–2', startTime: '13:00', endTime: '14:00' },
  { id: 'jam_3_4', shortLabel: 'Jam 3–4', startTime: '14:00', endTime: '15:00' },
  { id: 'jam_5_6', shortLabel: 'Jam 5–6', startTime: '15:30', endTime: '16:45' },
  { id: 'jam_7_8', shortLabel: 'Lembur', startTime: '17:00', endTime: '12:00' },
];

export function sanitizeLessonSessions(raw: unknown): LessonSessionSchedule[] {
  const byId = new Map<Exclude<LessonSessionId, 'harian'>, LessonSessionSchedule>();
  for (const def of DEFAULT_LESSON_SESSIONS) {
    byId.set(def.id, { ...def });
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<LessonSessionSchedule>;
      const id = obj.id;
      if (id !== 'jam_1_2' && id !== 'jam_3_4' && id !== 'jam_5_6' && id !== 'jam_7_8') continue;
      const def = byId.get(id)!;
      const startTime =
        typeof obj.startTime === 'string' && timeToMinutes(obj.startTime) >= 0
          ? obj.startTime.trim().slice(0, 5)
          : def.startTime;
      const endTime =
        typeof obj.endTime === 'string' && timeToMinutes(obj.endTime) >= 0
          ? obj.endTime.trim().slice(0, 5)
          : def.endTime;
      const shortLabel =
        typeof obj.shortLabel === 'string' && obj.shortLabel.trim()
          ? obj.shortLabel.trim().slice(0, 24)
          : def.shortLabel;
      byId.set(id, { id, shortLabel, startTime, endTime });
    }
  }
  return DEFAULT_LESSON_SESSIONS.map((def) => byId.get(def.id)!);
}

export function getLessonSessionMetaList(customSessions?: LessonSessionSchedule[]): Array<{
  id: LessonSessionId;
  label: string;
  shortLabel: string;
  timeHint: string;
}> {
  const slots = sanitizeLessonSessions(customSessions);
  return [
    { id: 'harian', label: 'Harian (Masuk / Pulang)', shortLabel: 'Harian', timeHint: 'Gerbang' },
    ...slots.map((s) => ({
      id: s.id,
      label: `Jam Pelajaran ${s.shortLabel.replace(/^Jam\s+/i, '')}`,
      shortLabel: s.shortLabel,
      timeHint: `${s.startTime}–${s.endTime}`,
    })),
  ];
}

export function getLessonSessionShortLabel(
  session?: string,
  customSessions?: LessonSessionSchedule[]
): string {
  const id = parseLessonSession(session);
  if (id === 'harian') return 'Harian';
  if (customSessions) {
    const match = sanitizeLessonSessions(customSessions).find((s) => s.id === id);
    if (match) return match.shortLabel;
  }
  if (id === 'jam_1_2') return 'Jam 1–2';
  if (id === 'jam_3_4') return 'Jam 3–4';
  if (id === 'jam_5_6') return 'Jam 5–6';
  if (id === 'jam_7_8') return 'Jam 7–8';
  return 'Harian';
}

export function getLessonSessionLabel(
  session?: string,
  customSessions?: LessonSessionSchedule[]
): string {
  const id = parseLessonSession(session);
  if (id === 'harian') return 'Harian (Masuk / Pulang)';
  const meta = getLessonSessionMetaList(customSessions).find((m) => m.id === id);
  if (meta) return `${meta.label} (${meta.timeHint})`;
  if (id === 'jam_1_2') return 'Jam Pelajaran 1–2';
  if (id === 'jam_3_4') return 'Jam Pelajaran 3–4';
  if (id === 'jam_5_6') return 'Jam Pelajaran 5–6';
  if (id === 'jam_7_8') return 'Jam Pelajaran 7–8';
  return 'Harian (Masuk / Pulang)';
}

export const DEFAULT_LOGO_URL = '/assets/aistudio/images_6148a00a.png';
export const DEFAULT_HEADER_BG_URL = '/assets/aistudio/KOP_SURAT_ad60df8b.jpeg';
export const DEFAULT_CARD_BG_URL = '/assets/card_bg_madrasah.jpg';
export const DEFAULT_CARD_BG_NAVY_URL = '/assets/card_bg_navy_gold.jpg';
export const DEFAULT_CARD_BG_CLASSIC_URL = '/src/assets/images/ktp_card_background_1797788974679.jpg';
export const DEFAULT_HOME_HERO_URL = '/assets/aistudio/Foto_Halaman_Awal_9d6eaa48.webp';
export const DEFAULT_DASHBOARD_BG_URL = '/assets/aistudio/Latar_Dasbor_83e5d529.jpg';
export const DEFAULT_SIGNATURE_URL = '/assets/aistudio/TTD_Kepala_Madrasah_d96e9f38.png';
export const DEFAULT_HERO_CAMPUS_URL = '/assets/aistudio/Latar_Dasbor_83e5d529.jpg';
export const DEFAULT_AVATAR_MALE_URL = '/src/assets/images/avatar_student_male_1797788975792.jpg';
export const DEFAULT_AVATAR_FEMALE_URL = '/src/assets/images/avatar_student_female_1797788973804.jpg';

export const DEFAULT_QR_VOICE_TEMPLATES: Record<
  QrVoiceLanguage,
  { label: string; success: string; checkOut: string; duplicate: string; error: string }
> = {
  id: {
    label: 'Bahasa Indonesia',
    success: 'Terima kasih, {nama}. Presensi {status} berhasil dicatat.',
    checkOut: 'Hati-hati di jalan, {nama}. Presensi pulang berhasil dicatat.',
    duplicate: 'Maaf, {nama} sudah tercatat {status} pada sesi {sesi}.',
    error: 'Maaf, kartu QR tidak dikenali. Silakan coba lagi.',
  },
  en: {
    label: 'English',
    success: 'Thank you, {nama}. Your attendance has been recorded as {status}.',
    checkOut: 'Have a safe trip home, {nama}. Check-out recorded.',
    duplicate: 'Sorry, {nama} is already marked {status} for {sesi}.',
    error: 'Sorry, this QR card is not recognized. Please try again.',
  },
  ar: {
    label: 'العربية (Arab)',
    success: 'شُكْراً لَكَ يَا {nama}، تَمَّ تَسْجِيلُ حُضُورِكَ بِنَجَاحٍ.',
    checkOut: 'فِي أَمَانِ اللهِ يَا {nama}، تَمَّ تَسْجِيلُ الاِنْصِرَافِ بِنَجَاحٍ.',
    duplicate: 'عُذْراً، {nama} مُسَجَّلٌ بِالْفِعْلِ فِي حِصَّةِ {sesi}.',
    error: 'عُذْراً، بِطَاقَةُ الرَّمْزِ غَيْرُ مَعْرُوفَةٍ، يُرْجَى الْمُحَاوَلَةُ مَرَّةً أُخْرَى.',
  },
  su: {
    label: 'Basa Sunda',
    success: 'Hatur nuhun, {nama}. Absen {status} parantos kacatet.',
    checkOut: 'Ati-ati di jalan, {nama}. Absen mulang parantos kacatet.',
    duplicate: 'Punten, {nama} tos kacatet {status} dina sesi {sesi}.',
    error: 'Punten, kartu QR teu kapendak. Mangga cobian deui.',
  },
};

/**
 * Clean phonetic Arabic phrases used automatically when a device/browser
 * has no native Arabic (ar-*) TTS voice installed, preventing garbled audio.
 */
export const ARABIC_PHONETIC_TEMPLATES = {
  success: 'Syukran lak, ya {nama}. Tamma tasjilu hudhurika bi najah.',
  checkOut: 'Fi amanillah, ya {nama}. Tamma tasjilul inshiraf bi najah.',
  duplicate: 'Afwan, {nama} musajjalun bil fil fi hissah {sesi}.',
  error: 'Afwan, bithaqatul QR ghairu ma rufah. Yarjal muhawalah marrah ukhra.',
} as const;

/** Scopes inside the Wali Kelas portal allowing KTU & Kepala Madrasah to monitor Teachers & Staff. */
export const STAFF_SUPERVISION_SCOPES = [
  'Guru & Tendik',
  'Dewan Guru',
  'Staf TU / Tendik',
] as const;

export function isStaffSupervisionScope(assignedClass: string | undefined | null): boolean {
  const s = (assignedClass ?? '').trim();
  return s === 'Guru & Tendik' || s === 'Dewan Guru' || s === 'Staf TU / Tendik';
}

export function matchesAssignedScope(
  className: string | undefined | null,
  assignedClass: string | undefined | null,
  personType?: string
): boolean {
  const scope = (assignedClass ?? '').trim();
  if (!scope || scope === 'all') return true;
  const cls = (className ?? '').trim();
  if (scope === 'Guru & Tendik') {
    return (
      personType === 'guru' ||
      personType === 'tendik' ||
      cls === 'Dewan Guru' ||
      cls === 'Staf TU / Tendik'
    );
  }
  if (scope === 'Dewan Guru') {
    return personType === 'guru' || cls === 'Dewan Guru';
  }
  if (scope === 'Staf TU / Tendik') {
    return personType === 'tendik' || cls === 'Staf TU / Tendik';
  }
  return cls === scope;
}

export const DEFAULT_COUNSELOR_CONTACTS: CounselorContact[] = [
  { level: 'X', label: 'Tingkat X (Kelas 10)', name: 'Ajay Sanjaya, S.H.I', phone: '085251663662' },
  { level: 'XI', label: 'Tingkat XI (Kelas 11)', name: 'Muhtasid, S.Pd', phone: '085351060407' },
  { level: 'XII', label: 'Tingkat XII (Kelas 12)', name: 'Ahmad Al Hafizh, S.Pd', phone: '082217066126' },
];

export function sanitizeCounselorContacts(raw: unknown): CounselorContact[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_COUNSELOR_CONTACTS.map((c) => ({ ...c }));
  }
  const cleaned: CounselorContact[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CounselorContact>;
    const level = String(obj.level ?? '').trim().slice(0, 20);
    const label = String(obj.label ?? (level ? `Tingkat ${level}` : '')).trim().slice(0, 60);
    const name = String(obj.name ?? '').trim().slice(0, 120);
    const phone = String(obj.phone ?? '').trim().slice(0, 40);
    if (!level && !label) continue;
    cleaned.push({ level: level || label, label: label || level, name, phone });
  }
  if (cleaned.length === 0) {
    return DEFAULT_COUNSELOR_CONTACTS.map((c) => ({ ...c }));
  }
  // Ensure minimal X, XI, XII slots remain available
  for (const def of DEFAULT_COUNSELOR_CONTACTS) {
    if (!cleaned.some((c) => c.level.toUpperCase() === def.level.toUpperCase())) {
      cleaned.push({ ...def });
    }
  }
  return cleaned;
}

export function extractGradeLevel(className: string | undefined | null): string {
  const upper = (className ?? '').trim().toUpperCase();
  if (!upper) return '';
  if (/\bXII\b|\b12\b|^XII|^12/.test(upper)) return 'XII';
  if (/\bXI\b|\b11\b|^XI|^11/.test(upper)) return 'XI';
  if (/\bX\b|\b10\b|^X\s|^X$|^10/.test(upper)) return 'X';
  return '';
}

export function resolveCounselorForClass(
  className: string | undefined | null,
  settings: Pick<ServerSettings, 'counselorName' | 'counselorPhone' | 'counselorContacts'>,
  overrideLevel?: string
): { level: string; label: string; name: string; phone: string } {
  const list = sanitizeCounselorContacts(settings.counselorContacts);
  const desiredLevel = (overrideLevel ?? '').trim().toUpperCase() || extractGradeLevel(className);
  const matched = desiredLevel
    ? list.find((c) => c.level.toUpperCase() === desiredLevel)
    : undefined;
  if (matched && (matched.phone.trim() || matched.name.trim())) {
    return {
      level: matched.level,
      label: matched.label,
      name: matched.name.trim() || settings.counselorName || `Guru BP-BK ${matched.label}`,
      phone: matched.phone.trim() || settings.counselorPhone || '',
    };
  }
  return {
    level: desiredLevel || 'UMUM',
    label: matched?.label || 'Koordinator BP / BK',
    name: settings.counselorName || 'Guru BP / BK MA Baitulhikmah',
    phone: settings.counselorPhone || '',
  };
}

export const DEFAULT_TREASURER_CONTACTS: CounselorContact[] = [
  { level: 'X', label: 'Tingkat X (Kelas 10)', name: 'Mega Laelasari', phone: '082136592747' },
  { level: 'XI', label: 'Tingkat XI (Kelas 11)', name: 'Ade Rohmatul Umah', phone: '085294950012' },
  { level: 'XII', label: 'Tingkat XII (Kelas 12)', name: 'Syifa Khofifatun Nisa', phone: '085624455941' },
];

export function sanitizeTreasurerContacts(raw: unknown): CounselorContact[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_TREASURER_CONTACTS.map((c) => ({ ...c }));
  }
  const cleaned: CounselorContact[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CounselorContact>;
    const level = String(obj.level ?? '').trim().slice(0, 20);
    const label = String(obj.label ?? (level ? `Tingkat ${level}` : '')).trim().slice(0, 60);
    const name = String(obj.name ?? '').trim().slice(0, 120);
    const phone = String(obj.phone ?? '').trim().slice(0, 40);
    if (!level && !label) continue;
    cleaned.push({ level: level || label, label: label || level, name, phone });
  }
  if (cleaned.length === 0) {
    return DEFAULT_TREASURER_CONTACTS.map((c) => ({ ...c }));
  }
  for (const def of DEFAULT_TREASURER_CONTACTS) {
    if (!cleaned.some((c) => c.level.toUpperCase() === def.level.toUpperCase())) {
      cleaned.push({ ...def });
    }
  }
  return cleaned;
}

export function resolveTreasurerForClass(
  className: string | undefined | null,
  settings: Pick<ServerSettings, 'treasurerName' | 'treasurerPhone' | 'treasurerContacts'>,
  overrideLevel?: string
): { level: string; label: string; name: string; phone: string } {
  const list = sanitizeTreasurerContacts(settings.treasurerContacts);
  const desiredLevel = (overrideLevel ?? '').trim().toUpperCase() || extractGradeLevel(className);
  const matched = desiredLevel
    ? list.find((c) => c.level.toUpperCase() === desiredLevel)
    : undefined;
  if (matched && (matched.phone.trim() || matched.name.trim())) {
    return {
      level: matched.level,
      label: matched.label,
      name: matched.name.trim() || settings.treasurerName || `Bendahara ${matched.label}`,
      phone: matched.phone.trim() || settings.treasurerPhone || '',
    };
  }
  return {
    level: desiredLevel || 'UMUM',
    label: matched?.label || 'Bendahara Madrasah',
    name: (settings.treasurerName ?? '').trim() || 'Bendahara MA Baitulhikmah',
    phone: (settings.treasurerPhone ?? '').trim(),
  };
}

export const DEFAULT_TIME_ZONE: AppTimeZone = 'Asia/Jakarta';

let activeTimeZone: AppTimeZone = DEFAULT_TIME_ZONE;

export function sanitizeTimeZone(_raw?: unknown): AppTimeZone {
  return DEFAULT_TIME_ZONE;
}

export function setActiveTimeZone(_raw?: unknown): AppTimeZone {
  activeTimeZone = DEFAULT_TIME_ZONE;
  return activeTimeZone;
}

export function getActiveTimeZone(): AppTimeZone {
  return DEFAULT_TIME_ZONE;
}

export function getTimeZoneShortLabel(_raw?: unknown): 'WIB' {
  return 'WIB';
}

export function sanitizeFeedbackCategory(raw: unknown): FeedbackCategory {
  const s = String(raw ?? '').trim().toLowerCase();
  if (
    s === 'fitur' ||
    s === 'tampilan' ||
    s === 'kecepatan' ||
    s === 'kartu_qr' ||
    s === 'suara' ||
    s === 'laporan' ||
    s === 'lainnya'
  ) {
    return s;
  }
  return 'fitur';
}

export function sanitizeFeedbackStatus(raw: unknown): FeedbackStatus {
  const s = String(raw ?? '').trim();
  if (s === 'Ditinjau' || s === 'Diterapkan' || s === 'Baru') return s;
  return 'Baru';
}

export function sanitizeQrVoiceGender(raw: unknown): QrVoiceGender {
  return raw === 'male' ? 'male' : 'female';
}

export function sanitizeQrVoiceLanguage(raw: unknown): QrVoiceLanguage {
  if (raw === 'en' || raw === 'ar' || raw === 'su') return raw;
  return 'id';
}

export function sanitizeQrVoiceName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 120);
}

/** 0 means automatic pitch calibration; otherwise clamped between 0.50 and 1.40 */
export function sanitizeQrVoicePitch(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(Math.min(1.4, Math.max(0.5, num)) * 100) / 100;
}

export const UI_SCALE_OPTIONS = [0.8, 0.9, 1, 1.1, 1.2, 1.25] as const;

export function sanitizeUiScale(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 1;
  return Math.round(Math.min(1.25, Math.max(0.8, num)) * 100) / 100;
}

export function sanitizeCardTheme(raw: unknown): CardTheme {
  if (raw === 'navy_gold' || raw === 'classic_accent') return raw;
  return 'emerald_gold';
}

export function sanitizeCardBgOpacity(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 90;
  return Math.round(Math.min(100, Math.max(10, num)));
}

export function sanitizeCardLayout(raw: unknown): CardLayoutVariant {
  if (raw === 'side_by_side' || raw === 'qr_focus') return raw;
  return 'stacked_wide';
}

export const DEFAULT_SISWA_CARD_DESIGN: CardRoleDesign = {
  bgUrl: DEFAULT_CARD_BG_URL,
  theme: 'emerald_gold',
  bgOpacity: 90,
  layout: 'stacked_wide',
  portraitAlign: 'center',
  cardTitle: 'KARTU IDENTITAS SISWA',
  badgeLabel: 'SISWA',
  motto: 'Disiplin · Cerdas · Berakhlakul Karimah',
  showPhoto: true,
  showCode: true,
  showClass: true,
  showSubject: false,
  showGender: true,
  showAcademicYear: true,
  showFooter: true,
  footerText: '',
  backTitle: 'TATA TERTIB & PENGESAHAN KARTU',
  rules: [
    'Wajib dibawa setiap hari untuk scan absensi masuk dan pulang.',
    'Jaga kode QR tetap bersih, rata, dan tidak terlipat.',
    'Dilarang meminjamkan kartu kepada pihak lain.',
    'Jika menemukan kartu ini, mohon kembalikan ke kantor madrasah.',
  ],
  returnNote: 'Kartu ini adalah milik resmi madrasah untuk presensi harian.',
  showAddress: true,
  showSchedule: true,
  showHomeroom: true,
  showSignature: true,
  showPrincipalNip: false,
  signatureTitle: 'Kepala Madrasah,',
};

export const DEFAULT_GURU_CARD_DESIGN: CardRoleDesign = {
  bgUrl: DEFAULT_CARD_BG_NAVY_URL,
  theme: 'navy_gold',
  bgOpacity: 90,
  layout: 'side_by_side',
  portraitAlign: 'left',
  cardTitle: 'KARTU IDENTITAS GURU & STAF',
  badgeLabel: 'GURU',
  motto: 'Pendidik Teladan · Profesional · Amanah',
  showPhoto: true,
  showCode: true,
  showClass: true,
  showSubject: true,
  showGender: false,
  showAcademicYear: true,
  showFooter: true,
  footerText: '',
  backTitle: 'KETENTUAN & PENGESAHAN PENDIDIK',
  rules: [
    'Digunakan sebagai identitas resmi & presensi kehadiran harian.',
    'Jaga kode QR agar tetap terbaca jelas oleh pemindai.',
    'Dilarang memindahtangankan kartu kepada pihak lain.',
    'Jika ditemukan, mohon kembalikan ke kantor Tata Usaha.',
  ],
  returnNote: 'Diterbitkan resmi oleh pimpinan madrasah.',
  showAddress: true,
  showSchedule: true,
  showHomeroom: false,
  showSignature: true,
  showPrincipalNip: false,
  signatureTitle: 'Kepala Madrasah,',
};

export function createDefaultCardDesigns(): CardDesigns {
  return {
    siswa: { ...DEFAULT_SISWA_CARD_DESIGN, rules: [...DEFAULT_SISWA_CARD_DESIGN.rules] },
    guru: { ...DEFAULT_GURU_CARD_DESIGN, rules: [...DEFAULT_GURU_CARD_DESIGN.rules] },
  };
}

function sanitizeCardRoleDesign(raw: unknown, fallback: CardRoleDesign): CardRoleDesign {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const str = (key: string, maxLen: number, defVal: string, allowEmpty = false) => {
    if (typeof obj[key] !== 'string') return defVal;
    const cleaned = (obj[key] as string).trim().slice(0, maxLen);
    return allowEmpty ? cleaned : cleaned || defVal;
  };
  const bool = (key: string, defVal: boolean) =>
    typeof obj[key] === 'boolean' ? (obj[key] as boolean) : defVal;
  const bgUrl =
    typeof obj.bgUrl === 'string' && isSafeAssetSrc(obj.bgUrl) ? obj.bgUrl.trim() : fallback.bgUrl;
  const rawRules = Array.isArray(obj.rules)
    ? obj.rules
        .map((r) => String(r ?? '').trim().slice(0, 140))
        .filter((r) => r.length > 0)
        .slice(0, 6)
    : fallback.rules;

  return {
    bgUrl: bgUrl || fallback.bgUrl,
    theme: obj.theme !== undefined ? sanitizeCardTheme(obj.theme) : fallback.theme,
    bgOpacity: obj.bgOpacity !== undefined ? sanitizeCardBgOpacity(obj.bgOpacity) : fallback.bgOpacity,
    layout: obj.layout !== undefined ? sanitizeCardLayout(obj.layout) : fallback.layout,
    portraitAlign: obj.portraitAlign === 'left' ? 'left' : obj.portraitAlign === 'center' ? 'center' : fallback.portraitAlign,
    cardTitle: str('cardTitle', 60, fallback.cardTitle),
    badgeLabel: str('badgeLabel', 16, fallback.badgeLabel),
    motto: str('motto', 80, fallback.motto, true),
    showPhoto: bool('showPhoto', fallback.showPhoto),
    showCode: bool('showCode', fallback.showCode),
    showClass: bool('showClass', fallback.showClass),
    showSubject: bool('showSubject', fallback.showSubject),
    showGender: bool('showGender', fallback.showGender),
    showAcademicYear: bool('showAcademicYear', fallback.showAcademicYear),
    showFooter: bool('showFooter', fallback.showFooter),
    footerText: str('footerText', 100, fallback.footerText, true),
    backTitle: str('backTitle', 60, fallback.backTitle),
    rules: rawRules.length > 0 ? rawRules : [...fallback.rules],
    returnNote: str('returnNote', 140, fallback.returnNote, true),
    showAddress: bool('showAddress', fallback.showAddress),
    showSchedule: bool('showSchedule', fallback.showSchedule),
    showHomeroom: bool('showHomeroom', fallback.showHomeroom),
    showSignature: bool('showSignature', fallback.showSignature),
    showPrincipalNip: bool('showPrincipalNip', fallback.showPrincipalNip),
    signatureTitle: str('signatureTitle', 48, fallback.signatureTitle),
  };
}

export function sanitizeCardDesigns(raw: unknown): CardDesigns {
  const defaults = createDefaultCardDesigns();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  return {
    siswa: sanitizeCardRoleDesign(obj.siswa, defaults.siswa),
    guru: sanitizeCardRoleDesign(obj.guru, defaults.guru),
  };
}

export function resolveCardDesign(
  settings: Pick<PublicSettings, 'cardDesigns' | 'cardTheme' | 'cardBgOpacity' | 'assets'>,
  personType: PersonType
): CardRoleDesign {
  const isStaff = personType === 'guru' || personType === 'tendik';
  const designs = sanitizeCardDesigns(settings.cardDesigns);
  const chosen = isStaff ? designs.guru : designs.siswa;
  // Honor explicit custom cardBgUrl if role design bgUrl is blank
  const fallbackBg = settings.assets?.cardBgUrl || (isStaff ? DEFAULT_CARD_BG_NAVY_URL : DEFAULT_CARD_BG_URL);
  return {
    ...chosen,
    bgUrl: chosen.bgUrl || fallbackBg,
    badgeLabel: personType === 'tendik' ? 'TENDIK' : chosen.badgeLabel,
  };
}

export function createDefaultSettings(): ServerSettings {
  return {
    foundationName: 'Yayasan Pondok Pesantren Baitulhikmah Haurkuning',
    schoolName: 'MA BAITULHIKMAH',
    schoolAddress: 'Haurkuning RT 03 RW 01 Desa Mandalaguna Kec. Salopa Kab. Tasikmalaya 46192',
    npsn: '20276774',
    nsm: '131232060019',
    schoolEmail: 'mabaitulhikmah@gmail.com',
    academicYear: '2026/2027',
    principalName: 'H. Agung M Fahmi, S.T.MM',
    principalNip: '-',
    counselorName: 'Guru BP / BK MA Baitulhikmah',
    counselorPhone: '',
    counselorContacts: DEFAULT_COUNSELOR_CONTACTS.map((c) => ({ ...c })),
    treasurerName: 'Bendahara MA Baitulhikmah',
    treasurerPhone: '',
    treasurerNote: '',
    treasurerContacts: DEFAULT_TREASURER_CONTACTS.map((c) => ({ ...c })),
    checkInStart: '13:00',
    checkInLate: '13:30',
    checkOutStart: '16:45',
    timeZone: DEFAULT_TIME_ZONE,
    lessonSessions: DEFAULT_LESSON_SESSIONS.map((s) => ({ ...s })),
    effectiveDays: [...DEFAULT_EFFECTIVE_DAYS],
    calendarEvents: [...DEFAULT_CALENDAR_EVENTS],
    qrSoundEnabled: true,
    qrVoiceEnabled: true,
    qrVoiceGender: 'female',
    qrVoiceLanguage: 'id',
    qrVoiceName: '',
    qrVoicePitch: 0,
    qrSuccessTemplate: DEFAULT_QR_VOICE_TEMPLATES.id.success,
    qrCheckOutTemplate: DEFAULT_QR_VOICE_TEMPLATES.id.checkOut,
    qrDuplicateTemplate: DEFAULT_QR_VOICE_TEMPLATES.id.duplicate,
    qrErrorTemplate: DEFAULT_QR_VOICE_TEMPLATES.id.error,
    themeMode: 'light',
    uiStyle: 'modern',
    uiScale: 1,
    accentColor: 'emerald',
    tableDensity: 'normal',
    syncIntervalSec: 15,
    headerUseFullImage: true,
    dashboardBgOpacity: 14,
    cardTheme: 'emerald_gold',
    cardBgOpacity: 90,
    cardDesigns: createDefaultCardDesigns(),
    assets: {
      logoUrl: DEFAULT_LOGO_URL,
      cardBgUrl: DEFAULT_CARD_BG_URL,
      signatureUrl: DEFAULT_SIGNATURE_URL,
      headerBgUrl: DEFAULT_HEADER_BG_URL,
      dashboardBgUrl: DEFAULT_DASHBOARD_BG_URL,
      homeHeroUrl: DEFAULT_HOME_HERO_URL,
    },
    appsScriptWebhookUrl: '',
    sheetsSpreadsheetUrl: '',
    sheetsAutoSync: false,
    sheetsSyncMode: 'read_only',
    sheetsProtectFormat: true,
    sheetsLivePullEnabled: false,
    sheetsLivePullIntervalSec: 60,
    sheetsPullScopes: createDefaultSheetsPullScopes(),
    sheetsLastPullAt: '',
    sheetsLastPullOk: null,
    sheetsLastPullMessage: '',
    sheetsLastPullSummary: null,
    sheetsSecret: '',
    sheetsLastTestAt: '',
    sheetsLastTestOk: null,
    sheetsLastTestMessage: '',
    sheetsLastSyncAt: '',
    sheetsLastSyncOk: null,
    sheetsLastSyncMessage: '',
    sheetsLastSyncCounts: null,
    sheetsDriveAutoArchive: false,
    sheetsDriveFolderName: 'Arsip AbsensiQR MA BAITULHIKMAH',
    sheetsDriveFolderUrl: '',
    sheetsLastArchiveAt: '',
    sheetsLastArchiveUrl: '',
    sheetsDailyArchives: [],
    autoBackupEnabled: true,
    autoBackupTarget: 'local_and_drive',
    autoBackupFrequency: 'daily',
    autoBackupTime: '22:00',
    autoBackupRetentionCount: 14,
    autoBackupLastRunAt: '',
    autoBackupLastRunOk: null,
    autoBackupLastRunMessage: '',
    autoBackupNextRunAt: '',
    waProvider: 'fonnte',
    waApiUrl: 'https://api.fonnte.com/send',
    waToken: '',
    waAutoSendScan: false,
    waAutoSendLeave: false,
    waAutoSendAlpha: false,
    alphaMode: 'auto_after_checkout',
    watchlistAlphaThreshold: 2,
    watchlistLateThreshold: 3,
    watchlistWindowDays: 30,
    updatedAt: new Date().toISOString(),
    version: 1,
  };
}

export function sanitizeAlphaMode(value: unknown): AlphaMode {
  if (value === 'manual_only' || value === 'weekly_batch' || value === 'auto_after_checkout') {
    return value;
  }
  return 'auto_after_checkout';
}

export function sanitizeThreshold(value: unknown, fallback: number, min = 1, max = 30): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Strips ALL private/internal fields for unauthenticated portal & login screens */
export function sanitizeSettingsForPublic(settings: ServerSettings): PublicSettings {
  return {
    foundationName: settings.foundationName ?? 'Yayasan Pondok Pesantren Baitulhikmah Haurkuning',
    schoolName: settings.schoolName,
    schoolAddress: settings.schoolAddress,
    npsn: settings.npsn,
    nsm: settings.nsm ?? '131232060019',
    schoolEmail: settings.schoolEmail ?? 'mabaitulhikmah@gmail.com',
    academicYear: settings.academicYear,
    principalName: settings.principalName,
    principalNip: settings.principalNip,
    counselorName: settings.counselorName ?? 'Guru BP / BK MA Baitulhikmah',
    counselorPhone: settings.counselorPhone ?? '',
    counselorContacts: sanitizeCounselorContacts(settings.counselorContacts),
    treasurerName: settings.treasurerName ?? 'Bendahara MA Baitulhikmah',
    treasurerPhone: settings.treasurerPhone ?? '',
    treasurerNote: settings.treasurerNote ?? '',
    treasurerContacts: sanitizeTreasurerContacts(settings.treasurerContacts),
    checkInStart: settings.checkInStart,
    checkInLate: settings.checkInLate,
    checkOutStart: settings.checkOutStart,
    timeZone: sanitizeTimeZone(settings.timeZone),
    lessonSessions: sanitizeLessonSessions(settings.lessonSessions),
    effectiveDays: sanitizeEffectiveDays(settings.effectiveDays),
    calendarEvents: sanitizeCalendarEvents(settings.calendarEvents),
    qrSoundEnabled: typeof settings.qrSoundEnabled === 'boolean' ? settings.qrSoundEnabled : true,
    qrVoiceEnabled: typeof settings.qrVoiceEnabled === 'boolean' ? settings.qrVoiceEnabled : true,
    qrVoiceGender: sanitizeQrVoiceGender(settings.qrVoiceGender),
    qrVoiceLanguage: sanitizeQrVoiceLanguage(settings.qrVoiceLanguage),
    qrVoiceName: sanitizeQrVoiceName(settings.qrVoiceName),
    qrVoicePitch: sanitizeQrVoicePitch(settings.qrVoicePitch),
    qrSuccessTemplate:
      typeof settings.qrSuccessTemplate === 'string' && settings.qrSuccessTemplate.trim()
        ? settings.qrSuccessTemplate.trim()
        : 'Terima kasih, {nama}. Presensi {status} berhasil dicatat.',
    qrCheckOutTemplate:
      typeof settings.qrCheckOutTemplate === 'string' && settings.qrCheckOutTemplate.trim()
        ? settings.qrCheckOutTemplate.trim()
        : 'Hati-hati di jalan, {nama}. Presensi pulang berhasil dicatat.',
    qrDuplicateTemplate:
      typeof settings.qrDuplicateTemplate === 'string' && settings.qrDuplicateTemplate.trim()
        ? settings.qrDuplicateTemplate.trim()
        : 'Maaf, {nama} sudah tercatat {status} pada sesi {sesi}.',
    qrErrorTemplate:
      typeof settings.qrErrorTemplate === 'string' && settings.qrErrorTemplate.trim()
        ? settings.qrErrorTemplate.trim()
        : 'Maaf, kartu QR tidak dikenali. Silakan coba lagi.',
    themeMode: settings.themeMode,
    themeScheduleMode: sanitizeThemeScheduleMode(settings.themeScheduleMode),
    themeDayStart: sanitizeHHmm(settings.themeDayStart, '06:00'),
    themeNightStart: sanitizeHHmm(settings.themeNightStart, '18:00'),
    uiStyle:
      settings.uiStyle === 'classic' ||
      settings.uiStyle === 'modern' ||
      settings.uiStyle === 'soft' ||
      settings.uiStyle === 'ultra'
        ? settings.uiStyle
        : 'modern',
    uiScale: sanitizeUiScale(settings.uiScale),
    accentColor: settings.accentColor,
    tableDensity: settings.tableDensity,
    syncIntervalSec: settings.syncIntervalSec,
    headerUseFullImage: typeof settings.headerUseFullImage === 'boolean' ? settings.headerUseFullImage : true,
    dashboardBgOpacity:
      typeof settings.dashboardBgOpacity === 'number'
        ? Math.min(45, Math.max(0, Math.round(settings.dashboardBgOpacity)))
        : 14,
    cardTheme: sanitizeCardTheme(settings.cardTheme),
    cardBgOpacity: sanitizeCardBgOpacity(settings.cardBgOpacity),
    cardDesigns: sanitizeCardDesigns(settings.cardDesigns),
    assets: {
      logoUrl: settings.assets?.logoUrl ?? '',
      cardBgUrl: settings.assets?.cardBgUrl ?? '',
      signatureUrl: settings.assets?.signatureUrl ?? '',
      headerBgUrl: settings.assets?.headerBgUrl ?? '',
      dashboardBgUrl: settings.assets?.dashboardBgUrl ?? '',
      homeHeroUrl: settings.assets?.homeHeroUrl ?? '',
    },
    alphaMode: sanitizeAlphaMode(settings.alphaMode),
    watchlistAlphaThreshold: sanitizeThreshold(settings.watchlistAlphaThreshold, 2, 1, 30),
    watchlistLateThreshold: sanitizeThreshold(settings.watchlistLateThreshold, 3, 1, 30),
    watchlistWindowDays: sanitizeThreshold(settings.watchlistWindowDays, 30, 7, 180),
    rolePermissions: sanitizeRolePermissionsMatrix(settings.rolePermissions),
    updatedAt: settings.updatedAt,
    version: settings.version,
  };
}

/** Masks WhatsApp token & Apps Script secret so they NEVER leave the server */
export function sanitizeSettingsForClient(settings: ServerSettings): ClientSettings {
  const configured = Boolean(settings.waToken && settings.waToken.trim().length > 0);
  const mask = configured
    ? `••••••••${settings.waToken.trim().slice(-4).replace(/./g, '•')}`
    : '';
  const sheetsSecretConfigured = Boolean(settings.sheetsSecret && settings.sheetsSecret.trim().length > 0);
  return {
    ...sanitizeSettingsForPublic(settings),
    appsScriptWebhookUrl: settings.appsScriptWebhookUrl ?? '',
    sheetsSpreadsheetUrl: settings.sheetsSpreadsheetUrl ?? '',
    sheetsAutoSync: Boolean(settings.sheetsAutoSync),
    sheetsSyncMode: sanitizeSheetsSyncMode(settings.sheetsSyncMode),
    sheetsProtectFormat: settings.sheetsProtectFormat !== false,
    sheetsLivePullEnabled: Boolean(settings.sheetsLivePullEnabled),
    sheetsLivePullIntervalSec: sanitizeSheetsLivePullIntervalSec(settings.sheetsLivePullIntervalSec),
    sheetsPullScopes: sanitizeSheetsPullScopes(settings.sheetsPullScopes),
    sheetsLastPullAt: settings.sheetsLastPullAt ?? '',
    sheetsLastPullOk: typeof settings.sheetsLastPullOk === 'boolean' ? settings.sheetsLastPullOk : null,
    sheetsLastPullMessage: settings.sheetsLastPullMessage ?? '',
    sheetsLastPullSummary: settings.sheetsLastPullSummary ?? null,
    sheetsSecretConfigured,
    sheetsLastTestAt: settings.sheetsLastTestAt ?? '',
    sheetsLastTestOk: typeof settings.sheetsLastTestOk === 'boolean' ? settings.sheetsLastTestOk : null,
    sheetsLastTestMessage: settings.sheetsLastTestMessage ?? '',
    sheetsLastSyncAt: settings.sheetsLastSyncAt ?? '',
    sheetsLastSyncOk: typeof settings.sheetsLastSyncOk === 'boolean' ? settings.sheetsLastSyncOk : null,
    sheetsLastSyncMessage: settings.sheetsLastSyncMessage ?? '',
    sheetsLastSyncCounts: settings.sheetsLastSyncCounts ?? null,
    sheetsDriveAutoArchive: Boolean(settings.sheetsDriveAutoArchive),
    sheetsDriveFolderName:
      typeof settings.sheetsDriveFolderName === 'string' && settings.sheetsDriveFolderName.trim()
        ? settings.sheetsDriveFolderName.trim()
        : 'Arsip AbsensiQR MA BAITULHIKMAH',
    sheetsDriveFolderUrl: settings.sheetsDriveFolderUrl ?? '',
    sheetsLastArchiveAt: settings.sheetsLastArchiveAt ?? '',
    sheetsLastArchiveUrl: settings.sheetsLastArchiveUrl ?? '',
    sheetsDailyArchives: Array.isArray(settings.sheetsDailyArchives)
      ? settings.sheetsDailyArchives.slice(0, 120)
      : [],
    autoBackupEnabled: settings.autoBackupEnabled !== false,
    autoBackupTarget:
      settings.autoBackupTarget === 'local_and_cloud' || settings.autoBackupTarget === 'local_only'
        ? settings.autoBackupTarget
        : 'local_and_drive',
    autoBackupFrequency:
      settings.autoBackupFrequency === 'hourly' ||
      settings.autoBackupFrequency === 'every_6h' ||
      settings.autoBackupFrequency === 'weekly'
        ? settings.autoBackupFrequency
        : 'daily',
    autoBackupTime:
      typeof settings.autoBackupTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(settings.autoBackupTime.trim())
        ? settings.autoBackupTime.trim()
        : '22:00',
    autoBackupRetentionCount:
      typeof settings.autoBackupRetentionCount === 'number' && Number.isFinite(settings.autoBackupRetentionCount)
        ? Math.max(3, Math.min(60, Math.round(settings.autoBackupRetentionCount)))
        : 14,
    autoBackupLastRunAt: settings.autoBackupLastRunAt ?? '',
    autoBackupLastRunOk: typeof settings.autoBackupLastRunOk === 'boolean' ? settings.autoBackupLastRunOk : null,
    autoBackupLastRunMessage: settings.autoBackupLastRunMessage ?? '',
    autoBackupNextRunAt: settings.autoBackupNextRunAt ?? '',
    waProvider: settings.waProvider,
    waApiUrl: settings.waApiUrl,
    waTokenConfigured: configured,
    waTokenMask: mask,
    waAutoSendScan: settings.waAutoSendScan,
    waAutoSendLeave: settings.waAutoSendLeave,
    waAutoSendAlpha: Boolean(settings.waAutoSendAlpha),
  };
}

/** Strips waToken & sheetsSecret completely before exporting JSON backup file */
export function sanitizeBackupExport(
  settings: ServerSettings
): Omit<ServerSettings, 'waToken' | 'sheetsSecret'> & { exportedAt: string; note: string } {
  const { waToken: _removedToken, sheetsSecret: _removedSecret, ...rest } = settings;
  return {
    ...rest,
    assets: { ...settings.assets },
    exportedAt: new Date().toISOString(),
    note: 'Token API Gateway WhatsApp dan Token Rahasia Apps Script sengaja tidak disertakan demi keamanan server.',
  };
}

/** Strips passwordHash, passwordSalt, pinHash, pinSalt, and qrLoginTokenHash before returning user objects */
export function sanitizeUserForClient(user: ServerUser): ClientUser {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    assignedClass: user.assignedClass,
    subject: user.subject ?? '',
    personId: user.personId ?? '',
    permissionProfile: sanitizePermissionProfileInput(user.permissionProfile),
    permissionOverrides: sanitizePermissionOverrides(user.permissionOverrides),
    unrestrictedOfficer: Boolean(user.unrestrictedOfficer),
    phone: user.phone,
    hasPassword: Boolean(user.passwordHash && user.passwordSalt),
    hasPin: Boolean(user.pinHash && user.pinSalt),
    hasQrLogin: Boolean(user.qrLoginTokenHash),
    qrLoginUpdatedAt: user.qrLoginUpdatedAt ?? '',
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/** Strips private PIN hash & salt before sending person records to browser clients */
export function sanitizePersonForClient(person: PersonRecord): PersonRecord {
  const { pinHash, pinSalt, ...rest } = person;
  return {
    ...rest,
    hasPin: Boolean(pinHash && pinSalt),
  };
}

export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

function getZonedDateParts(now: Date, timeZone: AppTimeZone): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes, fallback: string) =>
    parts.find((p) => p.type === type)?.value ?? fallback;
  const rawHour = pick('hour', '00');
  return {
    year: pick('year', '1970'),
    month: pick('month', '01'),
    day: pick('day', '01'),
    hour: rawHour === '24' ? '00' : rawHour,
    minute: pick('minute', '00'),
    second: pick('second', '00'),
  };
}

export function getTodayDateString(now: Date = new Date(), timeZone?: AppTimeZone): string {
  const tz = sanitizeTimeZone(timeZone ?? activeTimeZone);
  const p = getZonedDateParts(now, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

export function getCurrentTimeString(now: Date = new Date(), timeZone?: AppTimeZone): string {
  const tz = sanitizeTimeZone(timeZone ?? activeTimeZone);
  const p = getZonedDateParts(now, tz);
  return `${p.hour}:${p.minute}:${p.second}`;
}

export function formatClockTime(now: Date = new Date(), timeZone?: AppTimeZone): string {
  const tz = sanitizeTimeZone(timeZone ?? activeTimeZone);
  return `${getCurrentTimeString(now, tz)} ${getTimeZoneShortLabel(tz)}`;
}

export function formatDateTimeInTimeZone(isoString: string, timeZone?: AppTimeZone): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  const tz = sanitizeTimeZone(timeZone ?? activeTimeZone);
  const p = getZonedDateParts(parsed, tz);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute} ${getTimeZoneShortLabel(tz)}`;
}

/** Formats any Date or ISO string strictly as "YYYY-MM-DD HH:mm:ss WIB" for storage & spreadsheet sync */
export function formatWibTimestamp(input: string | Date = new Date()): string {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} WIB$/.test(input.trim())) {
    return input.trim();
  }
  const parsed = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return typeof input === 'string' ? input : '';
  }
  const p = getZonedDateParts(parsed, DEFAULT_TIME_ZONE);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} WIB`;
}

/** Guru & Staf TU (tendik) only require a single daily arrival attendance (no check-out scan). */
export function isSingleArrivalPersonType(personType?: PersonType | string | null): boolean {
  return personType === 'guru' || personType === 'tendik';
}

/** Calculates whether a scan should record check-in (Hadir/Terlambat) or check-out (Pulang) */
export function evaluateQrScan(
  existingToday: AttendanceRecord | undefined,
  currentHHmm: string,
  settings: Pick<ServerSettings, 'checkInLate' | 'checkOutStart'>,
  personType?: PersonType
): { action: 'check_in' | 'check_out' | 'already_done'; status: AttendanceStatus } {
  const nowMin = timeToMinutes(currentHHmm);
  const lateMin = timeToMinutes(settings.checkInLate);
  const outMin = timeToMinutes(settings.checkOutStart);

  if (!existingToday) {
    const isLate = nowMin >= 0 && lateMin >= 0 && nowMin > lateMin;
    return {
      action: 'check_in',
      status: isLate ? 'Terlambat' : 'Hadir',
    };
  }

  if (existingToday.status === 'Izin' || existingToday.status === 'Sakit') {
    return { action: 'already_done', status: existingToday.status };
  }

  // Guru & Staf TU/Tendik only record one arrival per day (no check-out scan required)
  if (isSingleArrivalPersonType(personType ?? existingToday.personType)) {
    return { action: 'already_done', status: existingToday.status };
  }

  if (!existingToday.checkOutTime) {
    if (nowMin >= 0 && outMin >= 0 && nowMin >= outMin) {
      return { action: 'check_out', status: 'Pulang' };
    }
    return { action: 'already_done', status: existingToday.status };
  }

  return { action: 'already_done', status: 'Pulang' };
}

/** Normalizes Indonesian WhatsApp numbers into digits starting with 62 */
export function normalizePhoneWA(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return digits;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildWaMeUrl(phone: string, message: string): string {
  const normalized = normalizePhoneWA(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function isValidSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeAssetSrc(rawUrl: string): boolean {
  if (!rawUrl) return true;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/')) return true;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function canAccessRoute(role: UserRole, path: string): boolean {
  if (path === '/' || path === '/orang-tua' || path === '/guru' || path === '/portal-guru') return true;
  if (path === '/admin') return role === 'admin';
  if (path === '/petugas') return role === 'admin' || role === 'petugas';
  if (path === '/wali-kelas') return role === 'admin' || role === 'wali_kelas';
  return false;
}


export type SessionPhase = 'Awal' | 'Tengah' | 'Akhir';

export interface PartialSessionAbsence {
  type: 'Izin' | 'Sakit';
  phase: SessionPhase;
  sessionSlot: LessonSessionId;
  sessionLabel: string;
  note: string;
}

export interface ResolvedDailyAttendance {
  status: AttendanceStatus;
  isPresent: boolean;
  hasCheckIn: boolean;
  checkInTime: string;
  checkOutTime: string;
  primaryRecord: AttendanceRecord;
  records: AttendanceRecord[];
  partialAbsences: PartialSessionAbsence[];
  partialIzinCount: number;
  partialSakitCount: number;
  partialBadge: string; // '', '+I', '+S', '+I/S'
  partialDetail: string; // Human-readable summary e.g. 'Izin di Awal (Jam 1–2)'
}

export function classifySessionPhase(
  sessionSlot?: LessonSessionId | string,
  checkInTime?: string
): SessionPhase {
  const slot = parseLessonSession(sessionSlot);
  if (slot === 'jam_1_2') return 'Awal';
  if (slot === 'jam_3_4' || slot === 'jam_5_6') return 'Tengah';
  if (slot === 'jam_7_8') return 'Akhir';
  const mins = checkInTime ? timeToMinutes(checkInTime) : -1;
  if (mins >= 0) {
    if (mins < 9 * 60) return 'Awal';
    if (mins < 12 * 60) return 'Tengah';
    return 'Akhir';
  }
  return 'Awal';
}

const SESSION_ORDER: Record<LessonSessionId, number> = {
  harian: 0,
  jam_1_2: 1,
  jam_3_4: 2,
  jam_5_6: 3,
  jam_7_8: 4,
};

/**
 * Deterministic single-day resolver across multiple sessions for one person.
 * Rule:
 * - Dianggap HADIR (`isPresent = true`) jika terdapat absen Hadir, Pulang, atau Terlambat
 *   pada hari tersebut — MESKIPUN ada Izin atau Sakit di awal, tengah, atau akhir sesi.
 * - Jika ada Terlambat di absen gerbang (`harian`), status utama tetap Terlambat (tetap Hadir)
 *   agar keterlambatan tidak tertutup oleh sesi pelajaran berikutnya.
 * - Semua sesi Izin / Sakit yang terjadi di hari yang sama saat status utama Hadir/Pulang/Terlambat
 *   dicatat secara transparan di `partialAbsences` lengkap dengan posisi `Awal` / `Tengah` / `Akhir`.
 * - Hanya bila TIDAK ada satupun catatan Hadir/Pulang/Terlambat maka status menjadi Izin/Sakit penuh.
 */
export function resolveDailyAttendance(
  records: AttendanceRecord[],
  customSessions?: LessonSessionSchedule[]
): ResolvedDailyAttendance | null {
  if (!records || records.length === 0) return null;

  const sorted = [...records].sort((a, b) => {
    const oa = SESSION_ORDER[parseLessonSession(a.sessionSlot)] ?? 9;
    const ob = SESSION_ORDER[parseLessonSession(b.sessionSlot)] ?? 9;
    if (oa !== ob) return oa - ob;
    return String(a.checkInTime || '').localeCompare(String(b.checkInTime || ''));
  });

  const gateLate = sorted.find(
    (r) => parseLessonSession(r.sessionSlot) === 'harian' && r.status === 'Terlambat'
  );
  const anyPulang = sorted.find((r) => r.status === 'Pulang');
  const anyHadir = sorted.find((r) => r.status === 'Hadir');
  const anyLate = sorted.find((r) => r.status === 'Terlambat');
  const anySakit = sorted.find((r) => r.status === 'Sakit');
  const anyIzin = sorted.find((r) => r.status === 'Izin');

  let status: AttendanceStatus = 'Alpha';
  let primaryRecord: AttendanceRecord = sorted[0];

  if (gateLate) {
    status = 'Terlambat';
    primaryRecord = gateLate;
  } else if (anyPulang) {
    status = 'Pulang';
    primaryRecord = anyPulang;
  } else if (anyHadir) {
    status = 'Hadir';
    primaryRecord = anyHadir;
  } else if (anyLate) {
    status = 'Terlambat';
    primaryRecord = anyLate;
  } else if (anySakit) {
    status = 'Sakit';
    primaryRecord = anySakit;
  } else if (anyIzin) {
    status = 'Izin';
    primaryRecord = anyIzin;
  }

  const isPresent = status === 'Hadir' || status === 'Pulang' || status === 'Terlambat';

  let checkInTime = '';
  let checkOutTime = '';
  for (const r of sorted) {
    if (r.checkInTime && (!checkInTime || r.checkInTime < checkInTime)) {
      checkInTime = r.checkInTime;
    }
    if (r.checkOutTime && (!checkOutTime || r.checkOutTime > checkOutTime)) {
      checkOutTime = r.checkOutTime;
    }
  }

  const partialAbsences: PartialSessionAbsence[] = [];
  if (isPresent) {
    for (const r of sorted) {
      if (r.status === 'Izin' || r.status === 'Sakit') {
        const slot = parseLessonSession(r.sessionSlot);
        const phase = classifySessionPhase(slot, r.checkInTime);
        partialAbsences.push({
          type: r.status,
          phase,
          sessionSlot: slot,
          sessionLabel: getLessonSessionShortLabel(slot, customSessions),
          note: r.note || '',
        });
      }
    }
  }

  const partialIzinCount = partialAbsences.filter((p) => p.type === 'Izin').length;
  const partialSakitCount = partialAbsences.filter((p) => p.type === 'Sakit').length;
  const partialBadge =
    partialIzinCount > 0 && partialSakitCount > 0
      ? '+I/S'
      : partialIzinCount > 0
        ? '+I'
        : partialSakitCount > 0
          ? '+S'
          : '';
  const partialDetail = partialAbsences
    .map((p) => `${p.type} di ${p.phase} (${p.sessionLabel}${p.note ? `: ${p.note}` : ''})`)
    .join('; ');

  return {
    status,
    isPresent,
    hasCheckIn: Boolean(checkInTime),
    checkInTime: checkInTime || primaryRecord.checkInTime || '',
    checkOutTime: checkOutTime || primaryRecord.checkOutTime || '',
    primaryRecord,
    records: sorted,
    partialAbsences,
    partialIzinCount,
    partialSakitCount,
    partialBadge,
    partialDetail,
  };
}

export function computeAttendanceSummary(
  people: PersonRecord[],
  attendance: AttendanceRecord[],
  date: string,
  customSessions?: LessonSessionSchedule[]
) {
  const activePeople = people.filter((p) => p.active);
  const todayRecords = attendance.filter((a) => a.date === date);
  const groupedByPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of todayRecords) {
    const list = groupedByPerson.get(rec.personId);
    if (list) list.push(rec);
    else groupedByPerson.set(rec.personId, [rec]);
  }

  let hadir = 0;
  let terlambat = 0;
  let pulang = 0;
  let izin = 0;
  let sakit = 0;
  let izinSesi = 0;
  let sakitSesi = 0;
  let alpha = 0;
  let belumAbsen = 0;

  for (const p of activePeople) {
    const list = groupedByPerson.get(p.id);
    const resolved = list ? resolveDailyAttendance(list, customSessions) : null;
    if (!resolved) {
      belumAbsen++;
    } else if (resolved.status === 'Hadir') {
      hadir++;
    } else if (resolved.status === 'Terlambat') {
      terlambat++;
    } else if (resolved.status === 'Pulang') {
      pulang++;
    } else if (resolved.status === 'Izin') {
      izin++;
    } else if (resolved.status === 'Sakit') {
      sakit++;
    } else if (resolved.status === 'Alpha') {
      alpha++;
    } else {
      belumAbsen++;
    }
    if (resolved) {
      if (resolved.partialIzinCount > 0) izinSesi++;
      if (resolved.partialSakitCount > 0) sakitSesi++;
    }
  }

  const totalPresent = hadir + terlambat + pulang;
  const rate = activePeople.length > 0 ? Math.round((totalPresent / activePeople.length) * 100) : 0;

  return {
    totalPeople: activePeople.length,
    hadir,
    terlambat,
    pulang,
    izin,
    sakit,
    izinSesi,
    sakitSesi,
    alpha,
    belumAbsen,
    totalPresent,
    rate,
  };
}

export function mergeRestoredSettings(
  current: ServerSettings,
  incoming: Record<string, unknown>
): ServerSettings {
  const assets = (incoming.assets ?? {}) as Partial<ServerSettings['assets']>;
  const safeTheme = incoming.themeMode === 'dark' ? 'dark' : incoming.themeMode === 'light' ? 'light' : current.themeMode;
  const validUiStyles = ['classic', 'modern', 'soft', 'ultra'];
  const safeUiStyle =
    typeof incoming.uiStyle === 'string' && validUiStyles.includes(incoming.uiStyle)
      ? (incoming.uiStyle as ServerSettings['uiStyle'])
      : (current.uiStyle ?? 'modern');
  const validAccents = ['emerald', 'blue', 'indigo', 'amber', 'rose', 'slate'];
  const safeAccent =
    typeof incoming.accentColor === 'string' && validAccents.includes(incoming.accentColor)
      ? (incoming.accentColor as ServerSettings['accentColor'])
      : current.accentColor;
  const validDensity = ['compact', 'normal', 'comfortable'];
  const safeDensity =
    typeof incoming.tableDensity === 'string' && validDensity.includes(incoming.tableDensity)
      ? (incoming.tableDensity as ServerSettings['tableDensity'])
      : current.tableDensity;
  const validProviders = ['fonnte', 'wablas', 'custom'];
  const safeProvider =
    typeof incoming.waProvider === 'string' && validProviders.includes(incoming.waProvider)
      ? (incoming.waProvider as ServerSettings['waProvider'])
      : current.waProvider;

  return {
    ...current,
    foundationName: typeof incoming.foundationName === 'string' ? incoming.foundationName.trim() : current.foundationName,
    schoolName: typeof incoming.schoolName === 'string' && incoming.schoolName.trim() ? incoming.schoolName.trim() : current.schoolName,
    schoolAddress: typeof incoming.schoolAddress === 'string' ? incoming.schoolAddress.trim() : current.schoolAddress,
    npsn: typeof incoming.npsn === 'string' ? incoming.npsn.trim() : current.npsn,
    nsm: typeof incoming.nsm === 'string' ? incoming.nsm.trim() : current.nsm,
    schoolEmail: typeof incoming.schoolEmail === 'string' ? incoming.schoolEmail.trim() : current.schoolEmail,
    academicYear: typeof incoming.academicYear === 'string' ? incoming.academicYear.trim() : current.academicYear,
    principalName: typeof incoming.principalName === 'string' ? incoming.principalName.trim() : current.principalName,
    principalNip: typeof incoming.principalNip === 'string' ? incoming.principalNip.trim() : current.principalNip,
    counselorName: typeof incoming.counselorName === 'string' ? incoming.counselorName.trim().slice(0, 120) : (current.counselorName ?? 'Guru BP / BK MA Baitulhikmah'),
    counselorPhone: typeof incoming.counselorPhone === 'string' ? incoming.counselorPhone.trim().slice(0, 40) : (current.counselorPhone ?? ''),
    counselorContacts: Array.isArray(incoming.counselorContacts)
      ? sanitizeCounselorContacts(incoming.counselorContacts)
      : sanitizeCounselorContacts(current.counselorContacts),
    treasurerName: typeof incoming.treasurerName === 'string' ? incoming.treasurerName.trim().slice(0, 120) : (current.treasurerName ?? 'Bendahara MA Baitulhikmah'),
    treasurerPhone: typeof incoming.treasurerPhone === 'string' ? incoming.treasurerPhone.trim().slice(0, 40) : (current.treasurerPhone ?? ''),
    treasurerNote: typeof incoming.treasurerNote === 'string' ? incoming.treasurerNote.trim().slice(0, 300) : (current.treasurerNote ?? ''),
    treasurerContacts: Array.isArray(incoming.treasurerContacts)
      ? sanitizeTreasurerContacts(incoming.treasurerContacts)
      : sanitizeTreasurerContacts(current.treasurerContacts),
    checkInStart: typeof incoming.checkInStart === 'string' && timeToMinutes(incoming.checkInStart) >= 0 ? incoming.checkInStart.trim() : current.checkInStart,
    checkInLate: typeof incoming.checkInLate === 'string' && timeToMinutes(incoming.checkInLate) >= 0 ? incoming.checkInLate.trim() : current.checkInLate,
    checkOutStart: typeof incoming.checkOutStart === 'string' && timeToMinutes(incoming.checkOutStart) >= 0 ? incoming.checkOutStart.trim() : current.checkOutStart,
    timeZone:
      incoming.timeZone !== undefined
        ? sanitizeTimeZone(incoming.timeZone)
        : sanitizeTimeZone(current.timeZone),
    lessonSessions: Array.isArray(incoming.lessonSessions)
      ? sanitizeLessonSessions(incoming.lessonSessions)
      : sanitizeLessonSessions(current.lessonSessions),
    effectiveDays: Array.isArray(incoming.effectiveDays)
      ? sanitizeEffectiveDays(incoming.effectiveDays)
      : sanitizeEffectiveDays(current.effectiveDays),
    calendarEvents: Array.isArray(incoming.calendarEvents)
      ? sanitizeCalendarEvents(incoming.calendarEvents)
      : sanitizeCalendarEvents(current.calendarEvents),
    qrSoundEnabled:
      typeof incoming.qrSoundEnabled === 'boolean' ? incoming.qrSoundEnabled : (current.qrSoundEnabled ?? true),
    qrVoiceEnabled:
      typeof incoming.qrVoiceEnabled === 'boolean' ? incoming.qrVoiceEnabled : (current.qrVoiceEnabled ?? true),
    qrVoiceGender:
      incoming.qrVoiceGender !== undefined
        ? sanitizeQrVoiceGender(incoming.qrVoiceGender)
        : sanitizeQrVoiceGender(current.qrVoiceGender),
    qrVoiceLanguage:
      incoming.qrVoiceLanguage !== undefined
        ? sanitizeQrVoiceLanguage(incoming.qrVoiceLanguage)
        : sanitizeQrVoiceLanguage(current.qrVoiceLanguage),
    qrVoiceName:
      incoming.qrVoiceName !== undefined
        ? sanitizeQrVoiceName(incoming.qrVoiceName)
        : sanitizeQrVoiceName(current.qrVoiceName),
    qrVoicePitch:
      incoming.qrVoicePitch !== undefined
        ? sanitizeQrVoicePitch(incoming.qrVoicePitch)
        : sanitizeQrVoicePitch(current.qrVoicePitch),
    qrSuccessTemplate:
      typeof incoming.qrSuccessTemplate === 'string'
        ? incoming.qrSuccessTemplate.trim().slice(0, 220)
        : (current.qrSuccessTemplate ?? 'Terima kasih, {nama}. Presensi {status} berhasil dicatat.'),
    qrCheckOutTemplate:
      typeof incoming.qrCheckOutTemplate === 'string'
        ? incoming.qrCheckOutTemplate.trim().slice(0, 220)
        : (current.qrCheckOutTemplate ?? 'Hati-hati di jalan, {nama}. Presensi pulang berhasil dicatat.'),
    qrDuplicateTemplate:
      typeof incoming.qrDuplicateTemplate === 'string'
        ? incoming.qrDuplicateTemplate.trim().slice(0, 220)
        : (current.qrDuplicateTemplate ?? 'Maaf, {nama} sudah tercatat {status} pada sesi {sesi}.'),
    qrErrorTemplate:
      typeof incoming.qrErrorTemplate === 'string'
        ? incoming.qrErrorTemplate.trim().slice(0, 220)
        : (current.qrErrorTemplate ?? 'Maaf, kartu QR tidak dikenali. Silakan coba lagi.'),
    themeMode: safeTheme,
    themeScheduleMode:
      incoming.themeScheduleMode !== undefined
        ? sanitizeThemeScheduleMode(incoming.themeScheduleMode)
        : sanitizeThemeScheduleMode(current.themeScheduleMode),
    themeDayStart:
      incoming.themeDayStart !== undefined
        ? sanitizeHHmm(incoming.themeDayStart, '06:00')
        : sanitizeHHmm(current.themeDayStart, '06:00'),
    themeNightStart:
      incoming.themeNightStart !== undefined
        ? sanitizeHHmm(incoming.themeNightStart, '18:00')
        : sanitizeHHmm(current.themeNightStart, '18:00'),
    uiStyle: safeUiStyle,
    uiScale:
      incoming.uiScale !== undefined
        ? sanitizeUiScale(incoming.uiScale)
        : sanitizeUiScale(current.uiScale),
    accentColor: safeAccent,
    tableDensity: safeDensity,
    syncIntervalSec:
      typeof incoming.syncIntervalSec === 'number' && incoming.syncIntervalSec >= 5 && incoming.syncIntervalSec <= 300
        ? Math.round(incoming.syncIntervalSec)
        : current.syncIntervalSec,
    headerUseFullImage:
      typeof incoming.headerUseFullImage === 'boolean'
        ? incoming.headerUseFullImage
        : current.headerUseFullImage,
    dashboardBgOpacity:
      typeof incoming.dashboardBgOpacity === 'number' && Number.isFinite(incoming.dashboardBgOpacity)
        ? Math.min(45, Math.max(0, Math.round(incoming.dashboardBgOpacity)))
        : current.dashboardBgOpacity,
    cardTheme:
      incoming.cardTheme !== undefined
        ? sanitizeCardTheme(incoming.cardTheme)
        : sanitizeCardTheme(current.cardTheme),
    cardBgOpacity:
      incoming.cardBgOpacity !== undefined
        ? sanitizeCardBgOpacity(incoming.cardBgOpacity)
        : sanitizeCardBgOpacity(current.cardBgOpacity),
    cardDesigns:
      incoming.cardDesigns !== undefined
        ? sanitizeCardDesigns(incoming.cardDesigns)
        : sanitizeCardDesigns(current.cardDesigns),
    assets: {
      logoUrl: typeof assets.logoUrl === 'string' && isSafeAssetSrc(assets.logoUrl) ? assets.logoUrl : current.assets.logoUrl,
      cardBgUrl: typeof assets.cardBgUrl === 'string' && isSafeAssetSrc(assets.cardBgUrl) ? assets.cardBgUrl : current.assets.cardBgUrl,
      signatureUrl: typeof assets.signatureUrl === 'string' && isSafeAssetSrc(assets.signatureUrl) ? assets.signatureUrl : current.assets.signatureUrl,
      headerBgUrl: typeof assets.headerBgUrl === 'string' && isSafeAssetSrc(assets.headerBgUrl) ? assets.headerBgUrl : current.assets.headerBgUrl,
      dashboardBgUrl:
        typeof assets.dashboardBgUrl === 'string' && isSafeAssetSrc(assets.dashboardBgUrl)
          ? assets.dashboardBgUrl
          : current.assets.dashboardBgUrl ?? '',
      homeHeroUrl:
        typeof assets.homeHeroUrl === 'string' && isSafeAssetSrc(assets.homeHeroUrl)
          ? assets.homeHeroUrl
          : current.assets.homeHeroUrl ?? '',
    },
    appsScriptWebhookUrl:
      typeof incoming.appsScriptWebhookUrl === 'string'
        ? incoming.appsScriptWebhookUrl.trim()
        : current.appsScriptWebhookUrl,
    sheetsSpreadsheetUrl:
      typeof incoming.sheetsSpreadsheetUrl === 'string'
        ? incoming.sheetsSpreadsheetUrl.trim()
        : current.sheetsSpreadsheetUrl ?? '',
    sheetsAutoSync:
      incoming.sheetsSyncMode === 'read_only'
        ? false
        : typeof incoming.sheetsAutoSync === 'boolean'
          ? incoming.sheetsAutoSync
          : Boolean(current.sheetsAutoSync),
    sheetsSyncMode:
      incoming.sheetsSyncMode !== undefined
        ? sanitizeSheetsSyncMode(incoming.sheetsSyncMode)
        : sanitizeSheetsSyncMode(current.sheetsSyncMode),
    sheetsProtectFormat:
      typeof incoming.sheetsProtectFormat === 'boolean'
        ? incoming.sheetsProtectFormat
        : current.sheetsProtectFormat !== false,
    sheetsLivePullEnabled:
      typeof incoming.sheetsLivePullEnabled === 'boolean'
        ? incoming.sheetsLivePullEnabled
        : Boolean(current.sheetsLivePullEnabled),
    sheetsLivePullIntervalSec:
      incoming.sheetsLivePullIntervalSec !== undefined
        ? sanitizeSheetsLivePullIntervalSec(incoming.sheetsLivePullIntervalSec)
        : sanitizeSheetsLivePullIntervalSec(current.sheetsLivePullIntervalSec),
    sheetsPullScopes:
      incoming.sheetsPullScopes !== undefined
        ? sanitizeSheetsPullScopes(incoming.sheetsPullScopes, current.sheetsPullScopes)
        : sanitizeSheetsPullScopes(current.sheetsPullScopes),
    sheetsLastPullAt: current.sheetsLastPullAt ?? '',
    sheetsLastPullOk: typeof current.sheetsLastPullOk === 'boolean' ? current.sheetsLastPullOk : null,
    sheetsLastPullMessage: current.sheetsLastPullMessage ?? '',
    sheetsLastPullSummary: current.sheetsLastPullSummary ?? null,
    // Always preserve server-side sheetsSecret unless explicitly updated via admin endpoint
    sheetsSecret: current.sheetsSecret ?? '',
    sheetsLastTestAt: current.sheetsLastTestAt ?? '',
    sheetsLastTestOk: typeof current.sheetsLastTestOk === 'boolean' ? current.sheetsLastTestOk : null,
    sheetsLastTestMessage: current.sheetsLastTestMessage ?? '',
    sheetsLastSyncAt: current.sheetsLastSyncAt ?? '',
    sheetsLastSyncOk: typeof current.sheetsLastSyncOk === 'boolean' ? current.sheetsLastSyncOk : null,
    sheetsLastSyncMessage: current.sheetsLastSyncMessage ?? '',
    sheetsLastSyncCounts: current.sheetsLastSyncCounts ?? null,
    sheetsDriveAutoArchive:
      typeof incoming.sheetsDriveAutoArchive === 'boolean'
        ? incoming.sheetsDriveAutoArchive
        : Boolean(current.sheetsDriveAutoArchive),
    sheetsDriveFolderName:
      typeof incoming.sheetsDriveFolderName === 'string' && incoming.sheetsDriveFolderName.trim()
        ? incoming.sheetsDriveFolderName.trim().slice(0, 120)
        : (current.sheetsDriveFolderName ?? 'Arsip AbsensiQR MA BAITULHIKMAH'),
    sheetsDriveFolderUrl: current.sheetsDriveFolderUrl ?? '',
    sheetsLastArchiveAt: current.sheetsLastArchiveAt ?? '',
    sheetsLastArchiveUrl: current.sheetsLastArchiveUrl ?? '',
    sheetsDailyArchives: current.sheetsDailyArchives ?? [],
    autoBackupEnabled:
      typeof incoming.autoBackupEnabled === 'boolean'
        ? incoming.autoBackupEnabled
        : current.autoBackupEnabled !== false,
    autoBackupTarget:
      incoming.autoBackupTarget === 'local_and_drive' ||
      incoming.autoBackupTarget === 'local_and_cloud' ||
      incoming.autoBackupTarget === 'local_only'
        ? incoming.autoBackupTarget
        : (current.autoBackupTarget ?? 'local_and_drive'),
    autoBackupFrequency:
      incoming.autoBackupFrequency === 'hourly' ||
      incoming.autoBackupFrequency === 'every_6h' ||
      incoming.autoBackupFrequency === 'daily' ||
      incoming.autoBackupFrequency === 'weekly'
        ? incoming.autoBackupFrequency
        : (current.autoBackupFrequency ?? 'daily'),
    autoBackupTime:
      typeof incoming.autoBackupTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(incoming.autoBackupTime.trim())
        ? incoming.autoBackupTime.trim()
        : (current.autoBackupTime ?? '22:00'),
    autoBackupRetentionCount:
      incoming.autoBackupRetentionCount !== undefined && Number.isFinite(Number(incoming.autoBackupRetentionCount))
        ? Math.max(3, Math.min(60, Math.round(Number(incoming.autoBackupRetentionCount))))
        : (current.autoBackupRetentionCount ?? 14),
    autoBackupLastRunAt: current.autoBackupLastRunAt ?? '',
    autoBackupLastRunOk: typeof current.autoBackupLastRunOk === 'boolean' ? current.autoBackupLastRunOk : null,
    autoBackupLastRunMessage: current.autoBackupLastRunMessage ?? '',
    autoBackupNextRunAt: current.autoBackupNextRunAt ?? '',
    waProvider: safeProvider,
    waApiUrl: typeof incoming.waApiUrl === 'string' ? incoming.waApiUrl.trim() : current.waApiUrl,
    // Always preserve server-side waToken unless explicitly updated via admin endpoint
    waToken: current.waToken,
    waAutoSendScan: typeof incoming.waAutoSendScan === 'boolean' ? incoming.waAutoSendScan : current.waAutoSendScan,
    waAutoSendLeave: typeof incoming.waAutoSendLeave === 'boolean' ? incoming.waAutoSendLeave : current.waAutoSendLeave,
    waAutoSendAlpha:
      typeof incoming.waAutoSendAlpha === 'boolean' ? incoming.waAutoSendAlpha : Boolean(current.waAutoSendAlpha),
    alphaMode:
      incoming.alphaMode !== undefined
        ? sanitizeAlphaMode(incoming.alphaMode)
        : sanitizeAlphaMode(current.alphaMode),
    watchlistAlphaThreshold:
      incoming.watchlistAlphaThreshold !== undefined
        ? sanitizeThreshold(incoming.watchlistAlphaThreshold, 2, 1, 30)
        : sanitizeThreshold(current.watchlistAlphaThreshold, 2, 1, 30),
    watchlistLateThreshold:
      incoming.watchlistLateThreshold !== undefined
        ? sanitizeThreshold(incoming.watchlistLateThreshold, 3, 1, 30)
        : sanitizeThreshold(current.watchlistLateThreshold, 3, 1, 30),
    watchlistWindowDays:
      incoming.watchlistWindowDays !== undefined
        ? sanitizeThreshold(incoming.watchlistWindowDays, 30, 7, 180)
        : sanitizeThreshold(current.watchlistWindowDays, 30, 7, 180),
    rolePermissions:
      incoming.rolePermissions !== undefined
        ? sanitizeRolePermissionsMatrix(incoming.rolePermissions)
        : sanitizeRolePermissionsMatrix(current.rolePermissions),
    updatedAt: new Date().toISOString(),
    version: current.version + 1,
  };
}
