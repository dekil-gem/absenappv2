export type UserRole = 'admin' | 'petugas' | 'wali_kelas' | 'orang_tua';

export type StaffPermissionProfile = 'petugas_piket' | 'wali_kelas' | 'guru_mapel';
export type PermissionProfile = 'admin' | StaffPermissionProfile;

export type PermissionKey =
  | 'scanQr'
  | 'manualAttendance'
  | 'markAlpha'
  | 'reviewLeaves'
  | 'manageStudents'
  | 'bulkPhotos'
  | 'printQrCards'
  | 'exportReports'
  | 'sendWaReminders'
  | 'viewAllClasses';

export type PermissionSet = Record<PermissionKey, boolean>;
export type PermissionOverrides = Partial<Record<PermissionKey, boolean>>;
export type RolePermissionsMatrix = Record<StaffPermissionProfile, PermissionSet>;

export type AppTimeZone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';

export type FeedbackCategory =
  | 'fitur'
  | 'tampilan'
  | 'kecepatan'
  | 'kartu_qr'
  | 'suara'
  | 'laporan'
  | 'lainnya';

export type FeedbackStatus = 'Baru' | 'Ditinjau' | 'Diterapkan';

export interface FeedbackEntry {
  id: string;
  senderRole: UserRole;
  senderUserId: string;
  senderName: string;
  senderDetail: string;
  senderPhone: string;
  rating: number;
  category: FeedbackCategory;
  message: string;
  status: FeedbackStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
}

export type ChangeRequestAction = 'add' | 'update' | 'delete';

export type ChangeRequestStatus = 'Menunggu' | 'Disetujui' | 'Ditolak';

export interface PersonChangePayload {
  type?: PersonType;
  code?: string;
  name?: string;
  gender?: 'L' | 'P';
  className?: string;
  phone?: string;
  parentName?: string;
  homeroomTeacher?: string;
  homeroomPhone?: string;
  photoUrl?: string;
  signatureUrl?: string;
  subject?: string;
  active?: boolean;
}

export interface DataChangeRequest {
  id: string;
  action: ChangeRequestAction;
  targetPersonId?: string;
  targetName: string;
  targetCode: string;
  targetClass: string;
  beforeSnapshot?: Partial<PersonRecord>;
  proposedData?: PersonChangePayload;
  reason: string;
  requestedByUserId: string;
  requestedByName: string;
  requestedByRole: Exclude<UserRole, 'orang_tua'>;
  assignedClass: string;
  status: ChangeRequestStatus;
  reviewedBy: string;
  reviewNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface CounselorContact {
  level: string; // e.g. 'X', 'XI', 'XII'
  label: string; // e.g. 'Tingkat X (Kelas 10)'
  name: string;
  phone: string;
}

export type FinanceInquiryStatus = 'Baru' | 'Diproses' | 'Selesai';

export interface FinanceInquiryMessage {
  id: string;
  senderRole: 'orang_tua' | 'bendahara';
  senderName: string;
  text: string;
  createdAt: string;
}

export interface FinanceInquiry {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  className: string;
  parentName: string;
  parentPhone: string;
  topic: string;
  treasurerLevel?: string;
  treasurerLevelLabel?: string;
  treasurerName?: string;
  status: FinanceInquiryStatus;
  messages: FinanceInquiryMessage[];
  createdAt: string;
  updatedAt: string;
}

export type ThemeMode = 'light' | 'dark';

export type ThemeScheduleMode = 'manual' | 'system' | 'schedule';

export type ReportScope = 'siswa' | 'guru' | 'tendik';

export type AuditCategory =
  | 'auth'
  | 'scan'
  | 'attendance'
  | 'people'
  | 'users'
  | 'permissions'
  | 'schedule'
  | 'settings'
  | 'leaves'
  | 'sync'
  | 'system';

export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO string
  category: AuditCategory;
  action: string; // concise human label
  actorId: string;
  actorName: string;
  actorRole: string;
  targetType?: string;
  targetId?: string;
  targetName?: string;
  detail: string;
  status: 'ok' | 'warning' | 'error';
  ip?: string;
}

export interface TeacherScheduleEntry {
  id: string;
  userId?: string;
  personId?: string;
  teacherName: string;
  dayOfWeek: number; // 0=Minggu, 1=Senin, ... 6=Sabtu
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  className: string; // e.g., 'X IPA 1' or 'Dewan Guru'
  subject: string;
  sessionSlot?: LessonSessionId;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleOverrideType =
  | 'acara_khusus'
  | 'wajib_hadir_semua'
  | 'libur_guru'
  | 'tukar_jadwal'
  | 'sesi_tambahan';

export interface ScheduleOverrideEvent {
  id: string;
  date: string; // YYYY-MM-DD
  type: ScheduleOverrideType;
  title: string;
  teacherIds: string[]; // empty = applies to ALL teachers
  classNames: string[]; // empty = applies to ALL classes
  startTime: string; // HH:mm (optional, '' = full day)
  endTime: string; // HH:mm
  note: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type UiStyle = 'classic' | 'modern' | 'soft' | 'ultra';

export type AccentColor = 'emerald' | 'blue' | 'indigo' | 'amber' | 'rose' | 'slate';

export type TableDensity = 'compact' | 'normal' | 'comfortable';

export type CardTheme = 'emerald_gold' | 'navy_gold' | 'classic_accent';

export type CardLayoutVariant = 'stacked_wide' | 'side_by_side' | 'qr_focus';

export interface CardRoleDesign {
  bgUrl: string;
  theme: CardTheme;
  bgOpacity: number;
  layout: CardLayoutVariant;
  portraitAlign: 'center' | 'left';
  cardTitle: string;
  badgeLabel: string;
  motto: string;
  showPhoto: boolean;
  showCode: boolean;
  showClass: boolean;
  showSubject: boolean;
  showGender: boolean;
  showAcademicYear: boolean;
  showFooter: boolean;
  footerText: string;
  backTitle: string;
  rules: string[];
  returnNote: string;
  showAddress: boolean;
  showSchedule: boolean;
  showHomeroom: boolean;
  showSignature: boolean;
  showPrincipalNip: boolean;
  signatureTitle: string;
}

export interface CardDesigns {
  siswa: CardRoleDesign;
  guru: CardRoleDesign;
}

export type AttendanceStatus = 'Hadir' | 'Terlambat' | 'Pulang' | 'Izin' | 'Sakit' | 'Alpha';

export type AlphaMode = 'auto_after_checkout' | 'manual_only' | 'weekly_batch';

export type PersonType = 'siswa' | 'guru' | 'tendik';

export type LessonSessionId = 'harian' | 'jam_1_2' | 'jam_3_4' | 'jam_5_6' | 'jam_7_8';

export interface LessonSessionSchedule {
  id: Exclude<LessonSessionId, 'harian'>;
  shortLabel: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
}

export type LeaveStatus = 'Menunggu' | 'Disetujui' | 'Ditolak';

export type LeaveType = 'Izin' | 'Sakit';

export type WaProvider = 'fonnte' | 'wablas' | 'custom';

export type QrVoiceGender = 'female' | 'male';

export type QrVoiceLanguage = 'id' | 'en' | 'ar' | 'su';

export interface SchoolAssets {
  logoUrl: string;
  cardBgUrl: string;
  signatureUrl: string;
  headerBgUrl: string;
  dashboardBgUrl: string;
  homeHeroUrl: string;
}

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=Minggu .. 5=Jumat, 6=Sabtu

export type CalendarEventCategory =
  | 'libur_nasional'
  | 'libur_madrasah'
  | 'ujian'
  | 'kegiatan'
  | 'masuk_khusus';

export interface AcademicCalendarEvent {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  category: CalendarEventCategory;
  note?: string;
}

export interface SheetSyncCounts {
  ringkasan: number;
  siswa: number;
  guru: number;
  tendik: number;
  absensi: number;
  izinSakit: number;
  rekapKelas: number;
  kalender: number;
  pengguna: number;
  logWa: number;
  pengaturan: number;
  jadwalGuru?: number;
  acaraKhusus?: number;
}

export interface DailyDriveArchiveEntry {
  date: string;
  fileName: string;
  spreadsheetUrl: string;
  folderUrl: string;
  jsonBackupUrl?: string;
  statusLabel: string;
  effectivePresent: number;
  hadir: number;
  terlambat: number;
  pulang: number;
  izin: number;
  sakit: number;
  izinSesi: number;
  sakitSesi: number;
  alphaBelum: number;
  rate: string;
  settingsCount: number;
  updatedAt: string;
}

export type SheetsSyncMode = 'read_only' | 'append_only' | 'two_way';

export type AutoBackupFrequency = 'hourly' | 'every_6h' | 'daily' | 'weekly';

export type AutoBackupTarget = 'local_and_drive' | 'local_and_cloud' | 'local_only';

export interface SheetsPullScopes {
  siswa: boolean;
  guru: boolean;
  tendik: boolean;
  absensi: boolean;
  izinSakit: boolean;
  pengguna: boolean;
  pengaturan: boolean;
}

export interface SheetsLastPullSummary {
  siswa: number;
  guru: number;
  tendik: number;
  absensi: number;
  izinSakit: number;
  pengguna: number;
  pengaturan: number;
}

export interface ServerSettings {
  foundationName: string;
  schoolName: string;
  schoolAddress: string;
  npsn: string;
  nsm: string;
  schoolEmail: string;
  academicYear: string;
  principalName: string;
  principalNip: string;
  counselorName: string;
  counselorPhone: string;
  counselorContacts: CounselorContact[];
  treasurerName?: string;
  treasurerPhone?: string;
  treasurerNote?: string;
  treasurerContacts?: CounselorContact[];
  checkInStart: string;
  checkInLate: string;
  checkOutStart: string;
  timeZone: AppTimeZone;
  lessonSessions: LessonSessionSchedule[];
  effectiveDays: DayOfWeek[];
  calendarEvents: AcademicCalendarEvent[];
  qrSoundEnabled: boolean;
  qrVoiceEnabled: boolean;
  qrVoiceGender: QrVoiceGender;
  qrVoiceLanguage: QrVoiceLanguage;
  qrVoiceName?: string;
  qrVoicePitch?: number;
  qrSuccessTemplate: string;
  qrCheckOutTemplate: string;
  qrDuplicateTemplate: string;
  qrErrorTemplate: string;
  themeMode: ThemeMode;
  themeScheduleMode?: ThemeScheduleMode;
  themeDayStart?: string; // HH:mm
  themeNightStart?: string; // HH:mm
  uiStyle: UiStyle;
  uiScale?: number;
  accentColor: AccentColor;
  tableDensity: TableDensity;
  syncIntervalSec: number;
  headerUseFullImage: boolean;
  dashboardBgOpacity: number;
  cardTheme?: CardTheme;
  cardBgOpacity?: number;
  cardDesigns?: CardDesigns;
  assets: SchoolAssets;
  appsScriptWebhookUrl: string;
  sheetsSpreadsheetUrl: string;
  sheetsAutoSync: boolean;
  sheetsSyncMode?: SheetsSyncMode;
  sheetsProtectFormat?: boolean;
  sheetsLivePullEnabled?: boolean;
  sheetsLivePullIntervalSec?: number;
  sheetsPullScopes?: SheetsPullScopes;
  sheetsLastPullAt?: string;
  sheetsLastPullOk?: boolean | null;
  sheetsLastPullMessage?: string;
  sheetsLastPullSummary?: SheetsLastPullSummary | null;
  sheetsSecret: string; // STRICTLY SERVER-ONLY
  sheetsLastTestAt: string;
  sheetsLastTestOk: boolean | null;
  sheetsLastTestMessage: string;
  sheetsLastSyncAt: string;
  sheetsLastSyncOk: boolean | null;
  sheetsLastSyncMessage: string;
  sheetsLastSyncCounts: SheetSyncCounts | null;
  sheetsDriveAutoArchive?: boolean;
  sheetsDriveFolderName?: string;
  sheetsDriveFolderUrl?: string;
  sheetsLastArchiveAt?: string;
  sheetsLastArchiveUrl?: string;
  sheetsDailyArchives?: DailyDriveArchiveEntry[];
  autoBackupEnabled?: boolean;
  autoBackupTarget?: AutoBackupTarget;
  autoBackupFrequency?: AutoBackupFrequency;
  autoBackupTime?: string;
  autoBackupRetentionCount?: number;
  autoBackupLastRunAt?: string;
  autoBackupLastRunOk?: boolean | null;
  autoBackupLastRunMessage?: string;
  autoBackupNextRunAt?: string;
  waProvider: WaProvider;
  waApiUrl: string;
  waToken: string; // STRICTLY SERVER-ONLY
  waAutoSendScan: boolean;
  waAutoSendLeave: boolean;
  waAutoSendAlpha?: boolean;
  alphaMode?: AlphaMode;
  watchlistAlphaThreshold?: number;
  watchlistLateThreshold?: number;
  watchlistWindowDays?: number;
  rolePermissions?: RolePermissionsMatrix;
  updatedAt: string;
  version: number;
}

/** Public settings safe for unauthenticated portal selector & login pages */
export interface PublicSettings {
  foundationName: string;
  schoolName: string;
  schoolAddress: string;
  npsn: string;
  nsm: string;
  schoolEmail: string;
  academicYear: string;
  principalName: string;
  principalNip: string;
  counselorName: string;
  counselorPhone: string;
  counselorContacts: CounselorContact[];
  treasurerName?: string;
  treasurerPhone?: string;
  treasurerNote?: string;
  treasurerContacts?: CounselorContact[];
  checkInStart: string;
  checkInLate: string;
  checkOutStart: string;
  timeZone: AppTimeZone;
  lessonSessions: LessonSessionSchedule[];
  effectiveDays: DayOfWeek[];
  calendarEvents: AcademicCalendarEvent[];
  qrSoundEnabled: boolean;
  qrVoiceEnabled: boolean;
  qrVoiceGender: QrVoiceGender;
  qrVoiceLanguage: QrVoiceLanguage;
  qrVoiceName?: string;
  qrVoicePitch?: number;
  qrSuccessTemplate: string;
  qrCheckOutTemplate: string;
  qrDuplicateTemplate: string;
  qrErrorTemplate: string;
  themeMode: ThemeMode;
  themeScheduleMode?: ThemeScheduleMode;
  themeDayStart?: string; // HH:mm
  themeNightStart?: string; // HH:mm
  uiStyle: UiStyle;
  uiScale?: number;
  accentColor: AccentColor;
  tableDensity: TableDensity;
  syncIntervalSec: number;
  headerUseFullImage: boolean;
  dashboardBgOpacity: number;
  cardTheme?: CardTheme;
  cardBgOpacity?: number;
  cardDesigns?: CardDesigns;
  assets: SchoolAssets;
  alphaMode?: AlphaMode;
  watchlistAlphaThreshold?: number;
  watchlistLateThreshold?: number;
  watchlistWindowDays?: number;
  rolePermissions?: RolePermissionsMatrix;
  updatedAt: string;
  version: number;
}

/** Sanitized settings safe for authenticated admin/petugas/wali_kelas clients */
export interface ClientSettings extends PublicSettings {
  appsScriptWebhookUrl: string;
  sheetsSpreadsheetUrl: string;
  sheetsAutoSync: boolean;
  sheetsSyncMode?: SheetsSyncMode;
  sheetsProtectFormat?: boolean;
  sheetsLivePullEnabled?: boolean;
  sheetsLivePullIntervalSec?: number;
  sheetsPullScopes?: SheetsPullScopes;
  sheetsLastPullAt?: string;
  sheetsLastPullOk?: boolean | null;
  sheetsLastPullMessage?: string;
  sheetsLastPullSummary?: SheetsLastPullSummary | null;
  sheetsSecretConfigured: boolean;
  sheetsLastTestAt: string;
  sheetsLastTestOk: boolean | null;
  sheetsLastTestMessage: string;
  sheetsLastSyncAt: string;
  sheetsLastSyncOk: boolean | null;
  sheetsLastSyncMessage: string;
  sheetsLastSyncCounts: SheetSyncCounts | null;
  sheetsDriveAutoArchive?: boolean;
  sheetsDriveFolderName?: string;
  sheetsDriveFolderUrl?: string;
  sheetsLastArchiveAt?: string;
  sheetsLastArchiveUrl?: string;
  sheetsDailyArchives?: DailyDriveArchiveEntry[];
  autoBackupEnabled?: boolean;
  autoBackupTarget?: AutoBackupTarget;
  autoBackupFrequency?: AutoBackupFrequency;
  autoBackupTime?: string;
  autoBackupRetentionCount?: number;
  autoBackupLastRunAt?: string;
  autoBackupLastRunOk?: boolean | null;
  autoBackupLastRunMessage?: string;
  autoBackupNextRunAt?: string;
  waProvider: WaProvider;
  waApiUrl: string;
  waTokenConfigured: boolean;
  waTokenMask: string;
  waAutoSendScan: boolean;
  waAutoSendLeave: boolean;
  waAutoSendAlpha?: boolean;
}

export interface PersonRecord {
  id: string;
  type: PersonType;
  code: string; // NISN for siswa, NIP/NUPTK for guru
  name: string;
  gender: 'L' | 'P';
  className: string; // e.g., 'X IPA 1', 'Dewan Guru', or 'Staf TU / Tendik'
  phone: string; // Parent/Guardian WA for siswa, own WA for guru
  parentName?: string;
  homeroomTeacher?: string;
  homeroomPhone?: string;
  subject?: string; // Mata pelajaran untuk guru
  photoUrl: string;
  signatureUrl?: string;
  qrValue: string;
  pinHash?: string;
  pinSalt?: string;
  hasPin?: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  personId: string;
  personType: PersonType;
  code: string;
  name: string;
  className: string;
  date: string; // YYYY-MM-DD
  checkInTime: string; // HH:mm:ss
  checkOutTime: string; // HH:mm:ss or ''
  status: AttendanceStatus;
  method: 'QR Kamera' | 'Input Manual' | 'Simulasi' | 'Izin/Sakit' | 'Portal Guru';
  sessionSlot?: LessonSessionId;
  subject?: string;
  note: string;
  recordedBy: string;
  updatedAt: string;
}

export interface LeaveRequest {
  id: string;
  personId: string;
  code: string;
  name: string;
  className: string;
  type: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason: string;
  attachmentUrl: string;
  submittedByRole: UserRole;
  submittedByName: string;
  status: LeaveStatus;
  reviewedBy: string;
  reviewNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaLogEntry {
  id: string;
  recipientName: string;
  recipientPhone: string;
  category: 'scan' | 'izin' | 'rekap' | 'uji';
  provider: WaProvider | 'wa.me';
  message: string;
  status: 'Terkirim' | 'Tautan Manual' | 'Gagal';
  detail: string;
  createdAt: string;
}

export interface ServerUser {
  id: string;
  username: string;
  name: string;
  role: Exclude<UserRole, 'orang_tua'>;
  assignedClass: string; // used for wali_kelas
  subject?: string; // mapel untuk guru
  personId?: string; // tautan ke PersonRecord guru/tendik
  permissionProfile?: StaffPermissionProfile;
  permissionOverrides?: PermissionOverrides;
  /** Petugas khusus yang boleh scan/absen seluruh siswa & kelas kapan saja di luar jadwal */
  unrestrictedOfficer?: boolean;
  phone: string;
  passwordHash: string; // scrypt hex
  passwordSalt: string; // hex salt
  pinHash?: string; // scrypt hex for 4-8 digit numeric PIN
  pinSalt?: string; // hex salt
  qrLoginTokenHash?: string; // SHA-256 hex of random QR login token
  qrLoginUpdatedAt?: string;
  /** AES-256-GCM encrypted snapshot of { password, pin, qrPayload } strictly for Admin viewing/sync */
  credentialVaultEnc?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClientUser {
  id: string;
  username: string;
  name: string;
  role: Exclude<UserRole, 'orang_tua'>;
  assignedClass: string;
  subject?: string;
  personId?: string;
  permissionProfile?: StaffPermissionProfile;
  permissionOverrides?: PermissionOverrides;
  unrestrictedOfficer?: boolean;
  phone: string;
  hasPassword: boolean;
  hasPin: boolean;
  hasQrLogin: boolean;
  qrLoginUpdatedAt?: string;
  /** Returned ONLY to authenticated Admin from encrypted server vault */
  plainPasswordPreview?: string;
  plainPinPreview?: string;
  qrLoginPayloadPreview?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SessionInfo {
  role: UserRole;
  userId: string;
  username: string;
  name: string;
  assignedClass: string;
  subject?: string;
  personId?: string;
  permissionProfile?: PermissionProfile;
  permissionOverrides?: PermissionOverrides;
  effectivePermissions?: PermissionSet;
  unrestrictedOfficer?: boolean;
  studentId?: string;
  studentCode?: string;
  studentName?: string;
  expiresAt: string;
}

export interface StoreData {
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  waLogs: WaLogEntry[];
  users: ServerUser[];
  auditLogs?: AuditLogEntry[];
  teacherSchedules?: TeacherScheduleEntry[];
  scheduleOverrides?: ScheduleOverrideEvent[];
  feedback?: FeedbackEntry[];
  financeInquiries?: FinanceInquiry[];
  changeRequests?: DataChangeRequest[];
  lastExcelSyncAt: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  session: SessionInfo | null;
  needsAdminSetup: boolean;
  hasEnvAdminPasscode: boolean;
  publicSettings: PublicSettings;
}

export interface SseEventMessage {
  type:
    | 'connected'
    | 'public_settings_updated'
    | 'settings_updated'
    | 'attendance_updated'
    | 'people_updated'
    | 'leaves_updated'
    | 'wa_logged'
    | 'users_updated'
    | 'feedback_updated'
    | 'finance_updated'
    | 'change_requests_updated'
    | 'sync_heartbeat'
    | 'data_reset';
  version: number;
  timestamp: string;
  payload?: unknown;
}

export const ACCENT_PRESETS: Record<
  AccentColor,
  { label: string; hex: string; hover: string; soft: string; softDark: string }
> = {
  emerald: {
    label: 'Zamrud Madrasah',
    hex: '#0f766e',
    hover: '#0d9488',
    soft: '#f0fdfa',
    softDark: 'rgba(15, 118, 110, 0.2)',
  },
  blue: {
    label: 'Biru Samudra',
    hex: '#1d4ed8',
    hover: '#2563eb',
    soft: '#eff6ff',
    softDark: 'rgba(29, 78, 216, 0.2)',
  },
  indigo: {
    label: 'Nila Akademik',
    hex: '#4338ca',
    hover: '#4f46e5',
    soft: '#eef2ff',
    softDark: 'rgba(67, 56, 202, 0.2)',
  },
  amber: {
    label: 'Emas Hangat',
    hex: '#b45309',
    hover: '#d97706',
    soft: '#fffbeb',
    softDark: 'rgba(180, 83, 9, 0.2)',
  },
  rose: {
    label: 'Merah Marun',
    hex: '#be123c',
    hover: '#e11d48',
    soft: '#fff1f2',
    softDark: 'rgba(190, 18, 60, 0.2)',
  },
  slate: {
    label: 'Abu Grafit',
    hex: '#334155',
    hover: '#475569',
    soft: '#f1f5f9',
    softDark: 'rgba(51, 65, 85, 0.35)',
  },
};

export const UI_STYLE_PRESETS: Array<{
  id: UiStyle;
  label: string;
  desc: string;
}> = [
  { id: 'classic', label: 'Klasik', desc: 'Tegas, formal, sudut rapi & kontras tinggi untuk PC kantor' },
  { id: 'modern', label: 'Modern', desc: 'Seimbang, bersih, dan nyaman dipakai di semua layar' },
  { id: 'soft', label: 'Elegan', desc: 'Sudut membulat lembut dengan bayangan halus dan lega' },
  { id: 'ultra', label: 'Ultra Modern', desc: 'Lapisan kaca halus (glass), kilau latar lembut & futuristik' },
];

export const LESSON_SESSION_OPTIONS: Array<{
  id: LessonSessionId;
  label: string;
  shortLabel: string;
  timeHint: string;
}> = [
  { id: 'harian', label: 'Harian (Masuk / Pulang)', shortLabel: 'Harian', timeHint: 'Gerbang' },
  { id: 'jam_1_2', label: 'Jam Pelajaran 1–2', shortLabel: 'Jam 1–2', timeHint: '07:00–08:30' },
  { id: 'jam_3_4', label: 'Jam Pelajaran 3–4', shortLabel: 'Jam 3–4', timeHint: '08:30–10:00' },
  { id: 'jam_5_6', label: 'Jam Pelajaran 5–6', shortLabel: 'Jam 5–6', timeHint: '10:15–11:45' },
  { id: 'jam_7_8', label: 'Jam Pelajaran 7–8', shortLabel: 'Jam 7–8', timeHint: '12:30–14:00' },
];

export const TIME_ZONE_PRESETS: Array<{
  id: AppTimeZone;
  shortLabel: string;
  label: string;
  regionHint: string;
  offset: string;
}> = [
  {
    id: 'Asia/Jakarta',
    shortLabel: 'WIB',
    label: 'WIB — Waktu Indonesia Barat',
    regionHint: 'Jawa Barat (Tasikmalaya), Jakarta, Sumatra, Kalbar, Kalteng',
    offset: 'UTC+7',
  },
  {
    id: 'Asia/Makassar',
    shortLabel: 'WITA',
    label: 'WITA — Waktu Indonesia Tengah',
    regionHint: 'Bali, NTB, NTT, Sulawesi, Kalsel, Kaltim, Kaltara',
    offset: 'UTC+8',
  },
  {
    id: 'Asia/Jayapura',
    shortLabel: 'WIT',
    label: 'WIT — Waktu Indonesia Timur',
    regionHint: 'Maluku, Maluku Utara, Papua',
    offset: 'UTC+9',
  },
];

export const FEEDBACK_CATEGORY_OPTIONS: Array<{
  id: FeedbackCategory;
  label: string;
}> = [
  { id: 'fitur', label: 'Fitur & Alur Kerja' },
  { id: 'tampilan', label: 'Tampilan & Kenyamanan' },
  { id: 'kecepatan', label: 'Kecepatan & Kestabilan' },
  { id: 'kartu_qr', label: 'Kartu QR & Foto' },
  { id: 'suara', label: 'Suara & Bahasa' },
  { id: 'laporan', label: 'Laporan & Excel' },
  { id: 'lainnya', label: 'Lainnya' },
];

