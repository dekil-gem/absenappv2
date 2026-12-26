import {
  CALENDAR_CATEGORY_META,
  formatEffectiveDaysSummary,
  getDayCalendarStatus,
  sanitizeCalendarEvents,
  sanitizeEffectiveDays,
} from './calendar';
import {
  computeAttendanceSummary,
  formatWibTimestamp,
  getLessonSessionShortLabel,
  getTodayDateString,
  isNonStudentUnit,
  isValidSafeHttpUrl,
  resolveDailyAttendance,
  sanitizeCardBgOpacity,
  sanitizeCardDesigns,
  sanitizeCardTheme,
  sanitizeCounselorContacts,
  sanitizeLessonSessions,
  sanitizeQrVoiceGender,
  sanitizeQrVoiceLanguage,
  sanitizeQrVoiceName,
  sanitizeQrVoicePitch,
  sanitizeTreasurerContacts,
  sanitizeUiScale,
} from './rules';
import { buildScheduleExportRows, buildSubjectSummaryRows, SCHEDULE_OVERRIDE_TYPE_LABELS } from './schedules';
import { filterEmptyHistoryTabs } from './historyMerge';
import type {
  DailyDriveArchiveEntry,
  DayOfWeek,
  LessonSessionSchedule,
  ServerSettings,
  SheetSyncCounts,
  StoreData,
} from './types';

export interface ClassRecapRow {
  Tanggal: string;
  Kelas: string;
  Wali_Kelas: string;
  WA_Wali_Kelas: string;
  Total_Siswa: number;
  Hadir: number;
  Terlambat: number;
  Pulang: number;
  Hadir_Efektif: number;
  Izin: number;
  Sakit: number;
  Izin_Sesi: number;
  Sakit_Sesi: number;
  Belum_Absen: number;
  Persentase_Hadir: string;
}

export interface FullSpreadsheetTabs {
  Ringkasan: Array<Record<string, string | number>>;
  Siswa: Array<Record<string, string | number>>;
  Guru: Array<Record<string, string | number>>;
  Tendik: Array<Record<string, string | number>>;
  Absensi: Array<Record<string, string | number>>;
  Izin_Sakit: Array<Record<string, string | number>>;
  Rekap_Kelas: ClassRecapRow[];
  Kalender: Array<Record<string, string | number>>;
  Pengguna: Array<Record<string, string | number>>;
  Log_WA: Array<Record<string, string | number>>;
  Pengaturan: Array<Record<string, string | number>>;
}

export interface FullSpreadsheetPayload {
  action: 'sync_all';
  appendOnly?: boolean;
  preserveExisting?: boolean;
  skipSettings?: boolean;
  meta: {
    foundationName: string;
    schoolName: string;
    schoolAddress: string;
    npsn: string;
    nsm: string;
    schoolEmail: string;
    academicYear: string;
    principalName: string;
    principalNip: string;
    date: string;
    syncedAt: string;
    syncedBy: string;
    reason: string;
  };
  counts: SheetSyncCounts;
  tabs: Partial<FullSpreadsheetTabs>;
}

/** Validates Google Apps Script Web App URL and returns actionable Indonesian diagnostic hint */
export function diagnoseAppsScriptUrl(rawUrl: string): { ok: boolean; error?: string; hint?: string } {
  const url = rawUrl.trim();
  if (!url) {
    return {
      ok: false,
      error: 'URL Web App Google Apps Script belum diisi.',
      hint: 'Buka Google Spreadsheet → Ekstensi → Apps Script → Deploy sebagai Aplikasi Web → salin URL berakhiran /exec.',
    };
  }
  if (!isValidSafeHttpUrl(url)) {
    return {
      ok: false,
      error: 'URL tidak valid atau mengarah ke alamat internal.',
      hint: 'Gunakan URL HTTPS publik dari Google Apps Script (contoh: https://script.google.com/macros/s/.../exec).',
    };
  }
  if (url.includes('docs.google.com/spreadsheets')) {
    return {
      ok: false,
      error: 'URL yang dimasukkan adalah tautan halaman Google Spreadsheet, bukan URL Web App Apps Script.',
      hint: 'Tempel tautan Spreadsheet tersebut di kolom "Tautan Google Spreadsheet (Opsional)", lalu gunakan URL Deploy Apps Script berakhiran /exec di kolom Webhook.',
    };
  }
  if (url.includes('script.google.com') && url.endsWith('/dev')) {
    return {
      ok: false,
      error: 'URL menggunakan versi uji (/dev), bukan deployment aktif (/exec).',
      hint: 'Pilih Deploy → Kelola deployment di Apps Script dan salin URL yang berakhiran /exec.',
    };
  }
  if (url.includes('script.google.com') && !url.includes('/exec')) {
    return {
      ok: false,
      error: 'URL Google Apps Script belum berakhiran /exec.',
      hint: 'Pastikan Anda menyalin "URL Aplikasi Web" dari jendela Deploy (berakhiran /exec).',
    };
  }
  return { ok: true };
}

export const APPS_SCRIPT_VERSION = '2026-12-25-v5';

export const APPS_SCRIPT_MANIFEST_JSON = JSON.stringify(
  {
    timeZone: 'Asia/Jakarta',
    dependencies: {},
    exceptionLogging: 'STACKDRIVER',
    runtimeVersion: 'V8',
    oauthScopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
    webapp: {
      executeAs: 'USER_DEPLOYING',
      access: 'ANYONE_ANONYMOUS',
    },
  },
  null,
  2
);

/**
 * Translates raw Google Apps Script errors (including Traditional/Simplified Chinese,
 * English, or Indonesian DriveApp / authorization errors) into clear Indonesian guidance.
 */
export function diagnoseAppsScriptError(rawError: string): {
  message: string;
  hint: string;
  code?: string;
} {
  const err = String(rawError ?? '').trim();
  const low = err.toLowerCase();

  const isDrivePermissionErr =
    low.includes('driveapp') ||
    low.includes('auth/drive') ||
    err.includes('沒有呼叫') ||
    err.includes('沒有權限') ||
    err.includes('没有权限') ||
    err.includes('必要權限') ||
    low.includes('you do not have permission to call') ||
    low.includes('authorization is required') ||
    low.includes('insufficient permissions');

  if (isDrivePermissionErr) {
    return {
      code: 'DRIVE_PERMISSION_REQUIRED',
      message: 'Izin Google Drive pada skrip Google Apps Script belum disetujui (DriveApp.createFolder).',
      hint: 'Buka Google Spreadsheet → Ekstensi → Apps Script → salin Code.gs terbaru (dan pastikan appsscript.json berisi scope https://www.googleapis.com/auth/drive) → pilih fungsi "otorisasiIzinDriveDanSheets" lalu klik Jalankan (Run) dan Izinkan akses Google Drive → Deploy → Kelola deployment → Edit → Versi baru → Deploy.',
    };
  }

  if (low.includes('token')) {
    return {
      code: 'SECRET_MISMATCH',
      message: err || 'Token rahasia Apps Script tidak cocok.',
      hint: 'Periksa kembali Token Rahasia Apps Script di aplikasi dan variabel SECRET_TOKEN di Code.gs.',
    };
  }

  if (
    low.includes('archive_daily_drive') ||
    low.includes('upsert_schedules') ||
    low.includes('pull_schedules') ||
    low.includes('unknown action')
  ) {
    return {
      code: 'LEGACY_SCRIPT',
      message: 'Versi Google Apps Script di Spreadsheet Anda masih versi lama.',
      hint: 'Salin ulang Code.gs terbaru dari tab Skrip Apps Script, lalu Deploy → Kelola deployment → Edit → Versi baru → Deploy.',
    };
  }

  return {
    message: err || 'Gagal berkomunikasi dengan Google Apps Script.',
    hint: 'Periksa izin skrip Google Spreadsheet, URL /exec, dan pastikan deployment masih aktif (akses: Siapa saja).',
  };
}

export function buildClassRecapRows(
  store: StoreData,
  date: string = getTodayDateString(),
  customSessions?: LessonSessionSchedule[]
): ClassRecapRow[] {
  const classSet = new Set<string>();
  for (const p of store.people) {
    if (p.type === 'siswa' && p.className && !isNonStudentUnit(p.className)) {
      classSet.add(p.className);
    }
  }
  const classes = Array.from(classSet).sort();

  return classes.map((cls) => {
    const students = store.people.filter((p) => p.type === 'siswa' && p.className === cls && p.active);
    const teacherName = students.find((s) => s.homeroomTeacher)?.homeroomTeacher ?? '';
    const teacherPhone = students.find((s) => s.homeroomPhone)?.homeroomPhone ?? '';
    const todayAtt = store.attendance.filter((a) => a.date === date && a.className === cls && a.personType === 'siswa');

    const byPerson = new Map<string, typeof todayAtt>();
    for (const rec of todayAtt) {
      const bucket = byPerson.get(rec.personId) ?? [];
      bucket.push(rec);
      byPerson.set(rec.personId, bucket);
    }

    let hadir = 0;
    let terlambat = 0;
    let pulang = 0;
    let izin = 0;
    let sakit = 0;
    let izinSesi = 0;
    let sakitSesi = 0;
    let belum = 0;

    for (const s of students) {
      const recs = byPerson.get(s.id) ?? [];
      const resolved = resolveDailyAttendance(recs, customSessions);
      if (!resolved) belum++;
      else if (resolved.status === 'Hadir') hadir++;
      else if (resolved.status === 'Terlambat') terlambat++;
      else if (resolved.status === 'Pulang') pulang++;
      else if (resolved.status === 'Izin') izin++;
      else if (resolved.status === 'Sakit') sakit++;
      else belum++;

      if (resolved) {
        izinSesi += resolved.partialIzinCount;
        sakitSesi += resolved.partialSakitCount;
      }
    }

    const totalPresent = hadir + terlambat + pulang;
    const pct = students.length > 0 ? Math.round((totalPresent / students.length) * 100) : 0;

    return {
      Tanggal: date,
      Kelas: cls,
      Wali_Kelas: teacherName,
      WA_Wali_Kelas: teacherPhone,
      Total_Siswa: students.length,
      Hadir: hadir,
      Terlambat: terlambat,
      Pulang: pulang,
      Hadir_Efektif: totalPresent,
      Izin: izin,
      Sakit: sakit,
      Izin_Sesi: izinSesi,
      Sakit_Sesi: sakitSesi,
      Belum_Absen: belum,
      Persentase_Hadir: `${pct}%`,
    };
  });
}

/**
 * Builds ALL non-secret application tabs identically for both Excel (.xlsx)
 * and Google Spreadsheet full sync. Strictly excludes waToken, sheetsSecret,
 * passwordHash, passwordSalt, and heavy base64 images.
 */
export function buildAllSpreadsheetTabs(
  store: StoreData,
  settings: ServerSettings,
  date: string = getTodayDateString(),
  syncedAt: string = formatWibTimestamp(new Date())
): { tabs: FullSpreadsheetTabs; counts: SheetSyncCounts } {
  const summary = computeAttendanceSummary(store.people, store.attendance, date, settings.lessonSessions);
  const siswaPeople = store.people.filter((p) => p.type === 'siswa');
  const guruPeople = store.people.filter((p) => p.type === 'guru');
  const tendikPeople = store.people.filter((p) => p.type === 'tendik');

  const todayCal = getDayCalendarStatus(date, settings.effectiveDays, settings.calendarEvents);
  const Ringkasan: Array<Record<string, string | number>> = [
    {
      Tanggal_Sinkron: syncedAt,
      Tanggal_Laporan: date,
      Status_Hari_Ini: todayCal.statusLabel,
      Hari_Efektif_Mingguan: formatEffectiveDaysSummary(settings.effectiveDays),
      Yayasan: settings.foundationName,
      Sekolah: settings.schoolName,
      NPSN: settings.npsn,
      NSM: settings.nsm,
      Tahun_Ajaran: settings.academicYear,
      Total_Siswa: siswaPeople.length,
      Total_Guru: guruPeople.length,
      Total_Tendik: tendikPeople.length,
      Total_Aktif: summary.totalPeople,
      Hadir_Hari_Ini: summary.hadir,
      Terlambat_Hari_Ini: summary.terlambat,
      Pulang_Hari_Ini: summary.pulang,
      Hadir_Efektif_Hari_Ini: summary.totalPresent,
      Izin_Hari_Ini: summary.izin,
      Sakit_Hari_Ini: summary.sakit,
      Izin_Sesi_Hari_Ini: summary.izinSesi,
      Sakit_Sesi_Hari_Ini: summary.sakitSesi,
      Belum_Absen: summary.belumAbsen,
      Persentase_Hadir: `${summary.rate}%`,
      Total_Riwayat_Absensi: store.attendance.length,
      Total_Izin_Sakit: store.leaves.length,
      Izin_Menunggu: store.leaves.filter((l) => l.status === 'Menunggu').length,
      Total_Agenda_Kalender: sanitizeCalendarEvents(settings.calendarEvents).length,
      Total_Pengguna: store.users.length,
      Total_Log_WA: store.waLogs.length,
    },
  ];

  const Siswa = siswaPeople.map((p) => ({
    NISN: p.code,
    Nama: p.name,
    JK: p.gender,
    Kelas: p.className,
    No_WA: p.phone,
    Nama_Wali: p.parentName ?? '',
    Wali_Kelas: p.homeroomTeacher ?? '',
    WA_Wali_Kelas: p.homeroomPhone ?? '',
    Kode_QR: p.qrValue,
    Aktif: p.active ? 'Ya' : 'Tidak',
    Diperbarui: formatWibTimestamp(p.updatedAt),
  }));

  const Guru = guruPeople.map((p) => ({
    NIP_NUPTK: p.code,
    Nama: p.name,
    JK: p.gender,
    Unit_Kelas: p.className,
    Mapel: p.subject ?? '',
    No_WA: p.phone,
    Kode_QR: p.qrValue,
    Aktif: p.active ? 'Ya' : 'Tidak',
    Diperbarui: formatWibTimestamp(p.updatedAt),
  }));

  const Tendik = tendikPeople.map((p) => ({
    NIP_ID_Staf: p.code,
    Nama: p.name,
    JK: p.gender,
    Unit_Jabatan: p.className,
    No_WA: p.phone,
    Kode_QR: p.qrValue,
    Aktif: p.active ? 'Ya' : 'Tidak',
    Diperbarui: formatWibTimestamp(p.updatedAt),
  }));

  const Absensi = store.attendance.map((a) => ({
    ID: a.id,
    Tanggal: a.date,
    Sesi_Jam: getLessonSessionShortLabel(a.sessionSlot),
    Mapel: a.subject ?? '',
    Tipe: a.personType,
    NISN_NIP: a.code,
    Nama: a.name,
    Kelas: a.className,
    Jam_Masuk: a.checkInTime,
    Jam_Pulang: a.checkOutTime,
    Status: a.status,
    Metode: a.method,
    Catatan: a.note,
    Pencatat: a.recordedBy,
    Diperbarui: formatWibTimestamp(a.updatedAt),
  }));

  const Izin_Sakit = store.leaves.map((l) => ({
    ID: l.id,
    NISN_NIP: l.code,
    Nama: l.name,
    Kelas: l.className,
    Jenis: l.type,
    Mulai: l.startDate,
    Selesai: l.endDate,
    Alasan: l.reason,
    Status: l.status,
    Pengaju: l.submittedByName,
    Peran_Pengaju: l.submittedByRole,
    Peninjau: l.reviewedBy,
    Catatan_Tinjau: l.reviewNote,
    Dibuat: formatWibTimestamp(l.createdAt),
  }));

  const recapDateSet = new Set<string>();
  if (date) recapDateSet.add(date);
  for (const a of store.attendance) {
    if (a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date)) recapDateSet.add(a.date);
  }
  const recapDates = Array.from(recapDateSet).sort((a, b) => (a < b ? 1 : -1));
  const seenRecapKeys = new Set<string>();
  const Rekap_Kelas: ClassRecapRow[] = [];
  for (const d of recapDates) {
    for (const row of buildClassRecapRows(store, d, settings.lessonSessions)) {
      const k = `${row.Tanggal}||${row.Kelas.toLowerCase()}`;
      if (seenRecapKeys.has(k)) continue;
      seenRecapKeys.add(k);
      Rekap_Kelas.push(row);
    }
  }

  const Kalender = sanitizeCalendarEvents(settings.calendarEvents).map((ev) => ({
    ID: ev.id,
    Judul: ev.title,
    Kategori: CALENDAR_CATEGORY_META[ev.category].label,
    Tanggal_Mulai: ev.startDate,
    Tanggal_Selesai: ev.endDate,
    Status_Hari: CALENDAR_CATEGORY_META[ev.category].isHoliday
      ? 'Libur'
      : CALENDAR_CATEGORY_META[ev.category].isSpecialIn
        ? 'Masuk Khusus'
        : 'Efektif / Agenda',
    Catatan: ev.note ?? '',
  }));

  // Strictly omit passwordHash and passwordSalt
  const Pengguna = store.users.map((u) => ({
    Username: u.username,
    Nama: u.name,
    Peran: u.role,
    Mapel: u.subject ?? '',
    Kelas_Binaan: u.assignedClass,
    No_WA: u.phone,
    Aktif: u.active ? 'Ya' : 'Tidak',
    Diperbarui: formatWibTimestamp(u.updatedAt),
  }));

  const Log_WA = store.waLogs.map((w) => ({
    ID: w.id,
    Waktu: formatWibTimestamp(w.createdAt),
    Penerima: w.recipientName,
    No_WA: w.recipientPhone,
    Kategori: w.category,
    Provider: w.provider,
    Status: w.status,
    Pesan: w.message,
    Detail: w.detail,
  }));

  // Strictly omit waToken, sheetsSecret, and base64 image payloads.
  // Contains all editable school, appearance, schedule, voice & counselor preferences
  // so settings can be restored accurately from Google Spreadsheet after any restart.
  const Pengaturan: Array<Record<string, string | number>> = [
    { Kunci: 'Nama Yayasan', Nilai: settings.foundationName },
    { Kunci: 'Nama Madrasah', Nilai: settings.schoolName },
    { Kunci: 'Alamat', Nilai: settings.schoolAddress },
    { Kunci: 'NPSN', Nilai: settings.npsn },
    { Kunci: 'NSM', Nilai: settings.nsm },
    { Kunci: 'Email Madrasah', Nilai: settings.schoolEmail },
    { Kunci: 'Tahun Ajaran', Nilai: settings.academicYear },
    { Kunci: 'Kepala Madrasah', Nilai: settings.principalName },
    { Kunci: 'NIP Kepala Madrasah', Nilai: settings.principalNip },
    { Kunci: 'Nama Guru BP-BK Umum', Nilai: settings.counselorName ?? '' },
    { Kunci: 'WA Guru BP-BK Umum', Nilai: settings.counselorPhone ?? '' },
    { Kunci: 'Kontak BP-BK JSON', Nilai: JSON.stringify(sanitizeCounselorContacts(settings.counselorContacts)) },
    { Kunci: 'Nama Bendahara', Nilai: settings.treasurerName ?? '' },
    { Kunci: 'WA Bendahara', Nilai: settings.treasurerPhone ?? '' },
    { Kunci: 'Catatan Bendahara', Nilai: settings.treasurerNote ?? '' },
    { Kunci: 'Kontak Bendahara JSON', Nilai: JSON.stringify(sanitizeTreasurerContacts(settings.treasurerContacts)) },
    { Kunci: 'Jam Mulai Masuk', Nilai: `${settings.checkInStart} WIB` },
    { Kunci: 'Batas Terlambat', Nilai: `${settings.checkInLate} WIB` },
    { Kunci: 'Jam Pulang', Nilai: `${settings.checkOutStart} WIB` },
    { Kunci: 'Hari Efektif Mingguan', Nilai: formatEffectiveDaysSummary(settings.effectiveDays) },
    { Kunci: 'Hari Efektif JSON', Nilai: JSON.stringify(sanitizeEffectiveDays(settings.effectiveDays)) },
    { Kunci: 'Sesi Pelajaran JSON', Nilai: JSON.stringify(sanitizeLessonSessions(settings.lessonSessions)) },
    { Kunci: 'Mode Tema', Nilai: settings.themeMode },
    { Kunci: 'Gaya Tampilan', Nilai: settings.uiStyle ?? 'modern' },
    { Kunci: 'Skala Tampilan', Nilai: sanitizeUiScale(settings.uiScale) },
    { Kunci: 'Warna Aksen', Nilai: settings.accentColor },
    { Kunci: 'Kepadatan Tabel', Nilai: settings.tableDensity },
    { Kunci: 'Interval Sinkron Detik', Nilai: settings.syncIntervalSec },
    { Kunci: 'Kop Surat Penuh', Nilai: settings.headerUseFullImage ? 'Ya' : 'Tidak' },
    { Kunci: 'Opasitas Latar Dasbor', Nilai: settings.dashboardBgOpacity },
    { Kunci: 'Tema Kartu QR', Nilai: sanitizeCardTheme(settings.cardTheme) },
    { Kunci: 'Kepekatan Latar Kartu', Nilai: sanitizeCardBgOpacity(settings.cardBgOpacity) },
    {
      Kunci: 'Desain Kartu JSON',
      Nilai: (() => {
        const d = sanitizeCardDesigns(settings.cardDesigns);
        const stripData = (url: string) => (url.startsWith('data:') ? '' : url);
        return JSON.stringify({
          siswa: { ...d.siswa, bgUrl: stripData(d.siswa.bgUrl) },
          guru: { ...d.guru, bgUrl: stripData(d.guru.bgUrl) },
        });
      })(),
    },
    { Kunci: 'Nada Scan QR', Nilai: settings.qrSoundEnabled ? 'Ya' : 'Tidak' },
    { Kunci: 'Suara Bicara QR', Nilai: settings.qrVoiceEnabled ? 'Ya' : 'Tidak' },
    { Kunci: 'Gender Suara QR', Nilai: settings.qrVoiceGender ?? 'female' },
    { Kunci: 'Bahasa Suara QR', Nilai: settings.qrVoiceLanguage ?? 'id' },
    { Kunci: 'Nama Suara QR', Nilai: sanitizeQrVoiceName(settings.qrVoiceName) },
    { Kunci: 'Nada Suara QR', Nilai: sanitizeQrVoicePitch(settings.qrVoicePitch) },
    { Kunci: 'Kalimat QR Masuk', Nilai: settings.qrSuccessTemplate ?? '' },
    { Kunci: 'Kalimat QR Pulang', Nilai: settings.qrCheckOutTemplate ?? '' },
    { Kunci: 'Kalimat QR Duplikat', Nilai: settings.qrDuplicateTemplate ?? '' },
    { Kunci: 'Kalimat QR Gagal', Nilai: settings.qrErrorTemplate ?? '' },
    { Kunci: 'Sinkron Otomatis Sheets', Nilai: settings.sheetsAutoSync ? 'Aktif' : 'Nonaktif' },
    { Kunci: 'Provider WhatsApp', Nilai: settings.waProvider },
    { Kunci: 'WA Otomatis Scan', Nilai: settings.waAutoSendScan ? 'Ya' : 'Tidak' },
    { Kunci: 'WA Otomatis Izin', Nilai: settings.waAutoSendLeave ? 'Ya' : 'Tidak' },
    { Kunci: 'Token WA Tersimpan', Nilai: settings.waToken ? 'Ya (dirahasiakan)' : 'Belum diisi' },
    { Kunci: 'Versi Pengaturan', Nilai: settings.version },
    { Kunci: 'Terakhir Diperbarui', Nilai: formatWibTimestamp(settings.updatedAt) },
  ];

  const tabs: FullSpreadsheetTabs = {
    Ringkasan,
    Siswa,
    Guru,
    Tendik,
    Absensi,
    Izin_Sakit,
    Rekap_Kelas,
    Kalender,
    Pengguna,
    Log_WA,
    Pengaturan,
  };

  const counts: SheetSyncCounts = {
    ringkasan: Ringkasan.length,
    siswa: Siswa.length,
    guru: Guru.length,
    tendik: Tendik.length,
    absensi: Absensi.length,
    izinSakit: Izin_Sakit.length,
    rekapKelas: Rekap_Kelas.length,
    kalender: Kalender.length,
    pengguna: Pengguna.length,
    logWa: Log_WA.length,
    pengaturan: Pengaturan.length,
  };

  return { tabs, counts };
}

export function buildFullSpreadsheetPayload(
  store: StoreData,
  settings: ServerSettings,
  syncedBy: string,
  reason: string,
  date: string = getTodayDateString(),
  options?: { preserveEmptyHistoryTabs?: boolean; skipSettings?: boolean; appendOnly?: boolean }
): FullSpreadsheetPayload {
  const syncedAt = formatWibTimestamp(new Date());
  const { tabs, counts } = buildAllSpreadsheetTabs(store, settings, date, syncedAt);
  const preserveEmpty = options?.preserveEmptyHistoryTabs !== false;
  const safeTabs: Partial<FullSpreadsheetTabs> = preserveEmpty
    ? (filterEmptyHistoryTabs(tabs as unknown as Record<string, unknown[]>) as Partial<FullSpreadsheetTabs>)
    : { ...tabs };
  if (options?.skipSettings) {
    delete safeTabs.Pengaturan;
  }
  return {
    action: 'sync_all',
    appendOnly: options?.appendOnly !== false,
    preserveExisting: true,
    ...(options?.skipSettings ? { skipSettings: true } : {}),
    meta: {
      foundationName: settings.foundationName,
      schoolName: settings.schoolName,
      schoolAddress: settings.schoolAddress,
      npsn: settings.npsn,
      nsm: settings.nsm,
      schoolEmail: settings.schoolEmail,
      academicYear: settings.academicYear,
      principalName: settings.principalName,
      principalNip: settings.principalNip,
      date,
      syncedAt,
      syncedBy,
      reason,
    },
    counts: {
      ...counts,
      jadwalGuru: (store.teacherSchedules ?? []).length,
      acaraKhusus: (store.scheduleOverrides ?? []).length,
    },
    tabs: safeTabs,
  };
}

export interface ScheduleSpreadsheetPayload {
  action: 'upsert_schedules';
  appendOnly: boolean;
  preserveExisting: boolean;
  protectFormat: boolean;
  syncedAt: string;
  syncedBy: string;
  tabs: {
    Jadwal_Guru: Array<Record<string, string | number>>;
    Mata_Pelajaran: Array<Record<string, string | number>>;
    Acara_Khusus: Array<Record<string, string | number>>;
  };
}

export function buildScheduleSpreadsheetPayload(
  store: StoreData,
  settings: ServerSettings,
  syncedBy = 'Admin'
): ScheduleSpreadsheetPayload {
  const schedules = store.teacherSchedules ?? [];
  const overrides = store.scheduleOverrides ?? [];
  const jadwalRows = buildScheduleExportRows(schedules).map((r) => ({ ...r }));
  const mapelRows = buildSubjectSummaryRows(schedules, settings.effectiveDays).map((r) => ({ ...r }));
  const acaraRows = overrides.map((o) => ({
    ID: o.id,
    Tanggal: o.date,
    Jenis: SCHEDULE_OVERRIDE_TYPE_LABELS[o.type] ?? o.type,
    Judul: o.title,
    Mulai: o.startTime || 'Seharian',
    Selesai: o.endTime || 'Seharian',
    Kelas: o.classNames.length > 0 ? o.classNames.join(', ') : 'Semua Kelas',
    Catatan: o.note || '',
    Aktif: o.active ? 'Ya' : 'Tidak',
  }));
  return {
    action: 'upsert_schedules',
    appendOnly: true,
    preserveExisting: true,
    protectFormat: settings.sheetsProtectFormat !== false,
    syncedAt: formatWibTimestamp(new Date()),
    syncedBy,
    tabs: {
      Jadwal_Guru: jadwalRows,
      Mata_Pelajaran: mapelRows,
      Acara_Khusus: acaraRows,
    },
  };
}

export interface ServiceContactSheetRow {
  ID: string;
  Kategori: 'BP-BK' | 'Bendahara';
  Tingkat: string;
  Label: string;
  Nama: string;
  No_WA: string;
  Diperbarui: string;
}

export function buildServiceContactRows(
  settings: Pick<ServerSettings, 'counselorContacts' | 'treasurerContacts' | 'updatedAt'>
): ServiceContactSheetRow[] {
  const updatedAt = formatWibTimestamp(settings.updatedAt || new Date());
  const rows: ServiceContactSheetRow[] = [];
  for (const entry of sanitizeCounselorContacts(settings.counselorContacts)) {
    const level = entry.level.trim() || 'X';
    rows.push({
      ID: `BPBK-${level.toUpperCase()}`,
      Kategori: 'BP-BK',
      Tingkat: level,
      Label: entry.label || `BP-BK Kelas ${level}`,
      Nama: entry.name || '',
      No_WA: entry.phone || '',
      Diperbarui: updatedAt,
    });
  }
  for (const entry of sanitizeTreasurerContacts(settings.treasurerContacts)) {
    const level = entry.level.trim() || 'X';
    rows.push({
      ID: `BEND-${level.toUpperCase()}`,
      Kategori: 'Bendahara',
      Tingkat: level,
      Label: entry.label || `Bendahara Kelas ${level}`,
      Nama: entry.name || '',
      No_WA: entry.phone || '',
      Diperbarui: updatedAt,
    });
  }
  return rows;
}

function levelToKelasNumberLabel(level: string): string {
  const up = level.trim().toUpperCase();
  if (up === 'X') return 'Kelas 10';
  if (up === 'XI') return 'Kelas 11';
  if (up === 'XII') return 'Kelas 12';
  return `Tingkat ${up}`;
}

export function buildServiceContactSettingsRows(
  settings: Pick<ServerSettings, 'counselorContacts' | 'treasurerContacts'>
): Array<{ Kunci: string; Nilai: string }> {
  const rows: Array<{ Kunci: string; Nilai: string }> = [];
  const counselors = sanitizeCounselorContacts(settings.counselorContacts);
  const treasurers = sanitizeTreasurerContacts(settings.treasurerContacts);
  for (const c of counselors) {
    const lvl = levelToKelasNumberLabel(c.level);
    rows.push({ Kunci: `BP-BK ${lvl} Nama`, Nilai: c.name || '' });
    rows.push({ Kunci: `BP-BK ${lvl} WA`, Nilai: c.phone || '' });
  }
  for (const t of treasurers) {
    const lvl = levelToKelasNumberLabel(t.level);
    rows.push({ Kunci: `Bendahara ${lvl} Nama`, Nilai: t.name || '' });
    rows.push({ Kunci: `Bendahara ${lvl} WA`, Nilai: t.phone || '' });
  }
  rows.push({ Kunci: 'Kontak BP-BK JSON', Nilai: JSON.stringify(counselors) });
  rows.push({ Kunci: 'Kontak Bendahara JSON', Nilai: JSON.stringify(treasurers) });
  return rows;
}

export function buildServiceContactsSpreadsheetPayload(
  settings: ServerSettings,
  syncedBy = 'Admin'
): {
  action: 'upsert_service_contacts';
  appendOnly: true;
  preserveExisting: true;
  protectFormat: boolean;
  syncedAt: string;
  syncedBy: string;
  tabs: {
    Kontak_Layanan: Array<Record<string, string>>;
    Pengaturan: Array<Record<string, string>>;
  };
} {
  return {
    action: 'upsert_service_contacts',
    appendOnly: true,
    preserveExisting: true,
    protectFormat: settings.sheetsProtectFormat !== false,
    syncedAt: formatWibTimestamp(new Date()),
    syncedBy,
    tabs: {
      Kontak_Layanan: buildServiceContactRows(settings).map((r) => ({ ...r })),
      Pengaturan: buildServiceContactSettingsRows(settings).map((r) => ({ ...r })),
    },
  };
}

export function parseServiceContactsFromSheetRows(
  rows: Array<Record<string, unknown>>
): {
  counselorContacts?: ServerSettings['counselorContacts'];
  treasurerContacts?: ServerSettings['treasurerContacts'];
} {
  if (!Array.isArray(rows) || rows.length === 0) return {};
  const counselors: Array<{ level: string; label: string; name: string; phone: string }> = [];
  const treasurers: Array<{ level: string; label: string; name: string; phone: string }> = [];

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of Object.keys(row)) {
      const norm = k.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(norm)) {
        const val = String(row[k] ?? '').trim();
        if (val) return val;
      }
    }
    return '';
  };

  for (const row of rows) {
    const rawCat = pick(row, ['kategori', 'category', 'jenis', 'tipe']).toLowerCase();
    const rawLabel = pick(row, ['label', 'keterangan', 'unit', 'jabatan']);
    const rawLevel = pick(row, ['tingkat', 'level', 'kelas']);
    const name = pick(row, ['nama', 'namalengkap', 'name', 'petugas']);
    const phone = pick(row, ['nowa', 'wa', 'whatsapp', 'nohp', 'hp', 'telepon', 'phone']);
    if (!name && !phone) continue;

    let level = rawLevel.toUpperCase();
    if (!level) {
      const combined = `${rawLabel} ${pick(row, ['id'])}`.toUpperCase();
      if (/\bXII\b|\b12\b/.test(combined)) level = 'XII';
      else if (/\bXI\b|\b11\b/.test(combined)) level = 'XI';
      else if (/\bX\b|\b10\b/.test(combined)) level = 'X';
      else level = 'X';
    } else if (level === '10' || level.includes('10')) level = 'X';
    else if (level === '11' || level.includes('11')) level = 'XI';
    else if (level === '12' || level.includes('12')) level = 'XII';

    const label = rawLabel || `Tingkat ${level} (${levelToKelasNumberLabel(level)})`;
    if (rawCat.includes('bend') || rawLabel.toLowerCase().includes('bend')) {
      treasurers.push({ level, label, name, phone: phone.replace(/[^0-9+]/g, '') });
    } else if (rawCat.includes('bp') || rawCat.includes('bk') || rawLabel.toLowerCase().includes('bp') || rawLabel.toLowerCase().includes('bk')) {
      counselors.push({ level, label, name, phone: phone.replace(/[^0-9+]/g, '') });
    }
  }

  const out: {
    counselorContacts?: ServerSettings['counselorContacts'];
    treasurerContacts?: ServerSettings['treasurerContacts'];
  } = {};
  if (counselors.length > 0) out.counselorContacts = sanitizeCounselorContacts(counselors);
  if (treasurers.length > 0) out.treasurerContacts = sanitizeTreasurerContacts(treasurers);
  return out;
}

export function countTotalSpreadsheetRows(counts: SheetSyncCounts | null | undefined): number {
  if (!counts) return 0;
  return (
    counts.ringkasan +
    counts.siswa +
    counts.guru +
    (counts.tendik ?? 0) +
    counts.absensi +
    counts.izinSakit +
    counts.rekapKelas +
    (counts.kalender ?? 0) +
    counts.pengguna +
    counts.logWa +
    counts.pengaturan
  );
}

export interface DailyDriveArchivePayload {
  action: 'archive_daily_drive';
  date: string;
  folderName: string;
  fileName: string;
  jsonFileName: string;
  meta: {
    foundationName: string;
    schoolName: string;
    academicYear: string;
    date: string;
    dayStatus: string;
    syncedAt: string;
    syncedBy: string;
  };
  summary: {
    totalAktif: number;
    hadir: number;
    terlambat: number;
    pulang: number;
    hadirEfektif: number;
    izin: number;
    sakit: number;
    izinSesi: number;
    sakitSesi: number;
    belumAbsen: number;
    persentaseHadir: string;
    totalPengaturan: number;
  };
  counts: SheetSyncCounts;
  tabs: FullSpreadsheetTabs;
}

/**
 * Builds a complete, standalone daily recap payload for Google Drive archiving.
 * Contains ALL non-secret tabs scoped cleanly for the given date (with full
 * master directory, users, calendar & settings so any daily file can restore the app).
 */
export function buildDailyDriveArchivePayload(
  store: StoreData,
  settings: ServerSettings,
  date: string = getTodayDateString(),
  syncedBy: string = 'Admin',
  customFolderName?: string
): DailyDriveArchivePayload {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getTodayDateString();
  const syncedAt = formatWibTimestamp(new Date());
  const folderName =
    (customFolderName ?? settings.sheetsDriveFolderName ?? '').trim() ||
    'Arsip AbsensiQR MA BAITULHIKMAH';
  const fileName = `Rekap AbsensiQR ${safeDate} — ${settings.schoolName}`;
  const jsonFileName = `backup_absensiqr_${safeDate}.json`;

  const dayCal = getDayCalendarStatus(safeDate, settings.effectiveDays, settings.calendarEvents);
  const summary = computeAttendanceSummary(store.people, store.attendance, safeDate, settings.lessonSessions);
  const { tabs: fullTabs } = buildAllSpreadsheetTabs(store, settings, safeDate, syncedAt);

  const dayAttendance = fullTabs.Absensi.filter((r) => String(r.Tanggal ?? '') === safeDate);
  const dayLeaves = fullTabs.Izin_Sakit.filter((r) => {
    const start = String(r.Mulai ?? '');
    const end = String(r.Selesai ?? start);
    return start && safeDate >= start && safeDate <= (end || start);
  });
  const dayRecapKelas = buildClassRecapRows(store, safeDate, settings.lessonSessions);
  const dayWaLogs = fullTabs.Log_WA.filter((w) => String(w.Waktu ?? '').startsWith(safeDate));

  const tabs: FullSpreadsheetTabs = {
    Ringkasan: fullTabs.Ringkasan,
    Rekap_Kelas: dayRecapKelas,
    Absensi: dayAttendance,
    Izin_Sakit: dayLeaves,
    Siswa: fullTabs.Siswa,
    Guru: fullTabs.Guru,
    Tendik: fullTabs.Tendik,
    Pengguna: fullTabs.Pengguna,
    Kalender: fullTabs.Kalender,
    Log_WA: dayWaLogs,
    Pengaturan: fullTabs.Pengaturan,
  };

  const counts: SheetSyncCounts = {
    ringkasan: tabs.Ringkasan.length,
    siswa: tabs.Siswa.length,
    guru: tabs.Guru.length,
    tendik: tabs.Tendik.length,
    absensi: tabs.Absensi.length,
    izinSakit: tabs.Izin_Sakit.length,
    rekapKelas: tabs.Rekap_Kelas.length,
    kalender: tabs.Kalender.length,
    pengguna: tabs.Pengguna.length,
    logWa: tabs.Log_WA.length,
    pengaturan: tabs.Pengaturan.length,
  };

  return {
    action: 'archive_daily_drive',
    date: safeDate,
    folderName,
    fileName,
    jsonFileName,
    meta: {
      foundationName: settings.foundationName,
      schoolName: settings.schoolName,
      academicYear: settings.academicYear,
      date: safeDate,
      dayStatus: dayCal.statusLabel,
      syncedAt,
      syncedBy,
    },
    summary: {
      totalAktif: summary.totalPeople,
      hadir: summary.hadir,
      terlambat: summary.terlambat,
      pulang: summary.pulang,
      hadirEfektif: summary.totalPresent,
      izin: summary.izin,
      sakit: summary.sakit,
      izinSesi: summary.izinSesi,
      sakitSesi: summary.sakitSesi,
      belumAbsen: summary.belumAbsen,
      persentaseHadir: `${summary.rate}%`,
      totalPengaturan: tabs.Pengaturan.length,
    },
    counts,
    tabs,
  };
}

export function mergeDriveArchiveEntries(
  existing: DailyDriveArchiveEntry[] | undefined,
  incoming: DailyDriveArchiveEntry[]
): DailyDriveArchiveEntry[] {
  const byDate = new Map<string, DailyDriveArchiveEntry>();
  for (const item of existing ?? []) {
    if (item && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      byDate.set(item.date, item);
    }
  }
  for (const item of incoming) {
    if (!item || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    const prev = byDate.get(item.date);
    byDate.set(item.date, {
      ...(prev ?? {}),
      ...item,
      spreadsheetUrl: item.spreadsheetUrl || prev?.spreadsheetUrl || '',
      folderUrl: item.folderUrl || prev?.folderUrl || '',
      jsonBackupUrl: item.jsonBackupUrl || prev?.jsonBackupUrl || '',
      fileName: item.fileName || prev?.fileName || `Rekap AbsensiQR ${item.date}`,
    });
  }
  return Array.from(byDate.values())
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 180);
}

/** Parses non-secret Pengaturan tab rows from Google Spreadsheet back into a partial settings object */
export function parseSettingsFromSheetRows(
  rows: Array<Record<string, unknown>>
): { patch: Record<string, unknown>; appliedKeys: string[] } {
  const map = new Map<string, string>();
  for (const r of rows) {
    const key = String(r.Kunci ?? r.key ?? '').trim();
    const val = String(r.Nilai ?? r.value ?? '').trim();
    if (key) map.set(key.toLowerCase(), val);
  }

  const patch: Record<string, unknown> = {};
  const appliedKeys: string[] = [];
  const get = (k: string) => map.get(k.toLowerCase());
  const parseBool = (v: string | undefined): boolean | undefined => {
    if (v === undefined || v === '') return undefined;
    const low = v.toLowerCase();
    if (low === 'ya' || low === 'aktif' || low === 'true' || low === '1') return true;
    if (low === 'tidak' || low === 'nonaktif' || low === 'false' || low === '0') return false;
    return undefined;
  };
  const parseTime = (v: string | undefined): string | undefined => {
    if (!v) return undefined;
    const m = /^(\d{1,2}:\d{2})/.exec(v.trim());
    return m ? m[1] : undefined;
  };
  const setStr = (sheetKey: string, field: string, allowEmpty = false) => {
    const val = get(sheetKey);
    if (val !== undefined && (allowEmpty || val.length > 0)) {
      patch[field] = val;
      appliedKeys.push(field);
    }
  };

  setStr('Nama Yayasan', 'foundationName');
  setStr('Nama Madrasah', 'schoolName');
  setStr('Alamat', 'schoolAddress');
  setStr('NPSN', 'npsn');
  setStr('NSM', 'nsm');
  setStr('Email Madrasah', 'schoolEmail');
  setStr('Tahun Ajaran', 'academicYear');
  setStr('Kepala Madrasah', 'principalName');
  setStr('NIP Kepala Madrasah', 'principalNip');
  setStr('Nama Guru BP-BK Umum', 'counselorName');
  setStr('WA Guru BP-BK Umum', 'counselorPhone', true);
  setStr('Nama Bendahara', 'treasurerName');
  setStr('WA Bendahara', 'treasurerPhone', true);
  setStr('Catatan Bendahara', 'treasurerNote');
  setStr('Kalimat QR Masuk', 'qrSuccessTemplate');
  setStr('Kalimat QR Pulang', 'qrCheckOutTemplate');
  setStr('Kalimat QR Duplikat', 'qrDuplicateTemplate');
  setStr('Kalimat QR Gagal', 'qrErrorTemplate');

  const checkInStart = parseTime(get('Jam Mulai Masuk'));
  if (checkInStart) {
    patch.checkInStart = checkInStart;
    appliedKeys.push('checkInStart');
  }
  const checkInLate = parseTime(get('Batas Terlambat'));
  if (checkInLate) {
    patch.checkInLate = checkInLate;
    appliedKeys.push('checkInLate');
  }
  const checkOutStart = parseTime(get('Jam Pulang'));
  if (checkOutStart) {
    patch.checkOutStart = checkOutStart;
    appliedKeys.push('checkOutStart');
  }

  const theme = get('Mode Tema')?.toLowerCase();
  if (theme === 'light' || theme === 'dark') {
    patch.themeMode = theme;
    appliedKeys.push('themeMode');
  }
  const uiStyle = get('Gaya Tampilan')?.toLowerCase();
  if (uiStyle === 'classic' || uiStyle === 'modern' || uiStyle === 'soft' || uiStyle === 'ultra') {
    patch.uiStyle = uiStyle;
    appliedKeys.push('uiStyle');
  }
  const accent = get('Warna Aksen')?.toLowerCase();
  if (accent && ['emerald', 'blue', 'indigo', 'amber', 'rose', 'slate'].includes(accent)) {
    patch.accentColor = accent;
    appliedKeys.push('accentColor');
  }
  const density = get('Kepadatan Tabel')?.toLowerCase();
  if (density === 'compact' || density === 'normal' || density === 'comfortable') {
    patch.tableDensity = density;
    appliedKeys.push('tableDensity');
  }
  const provider = get('Provider WhatsApp')?.toLowerCase();
  if (provider === 'fonnte' || provider === 'wablas' || provider === 'custom') {
    patch.waProvider = provider;
    appliedKeys.push('waProvider');
  }

  const syncSec = Number(get('Interval Sinkron Detik'));
  if (Number.isFinite(syncSec) && syncSec >= 5 && syncSec <= 300) {
    patch.syncIntervalSec = Math.round(syncSec);
    appliedKeys.push('syncIntervalSec');
  }
  const opacity = Number(get('Opasitas Latar Dasbor'));
  if (Number.isFinite(opacity) && opacity >= 0 && opacity <= 45) {
    patch.dashboardBgOpacity = Math.round(opacity);
    appliedKeys.push('dashboardBgOpacity');
  }

  const boolPairs: Array<[string, string]> = [
    ['Kop Surat Penuh', 'headerUseFullImage'],
    ['Nada Scan QR', 'qrSoundEnabled'],
    ['Suara Bicara QR', 'qrVoiceEnabled'],
    ['Sinkron Otomatis Sheets', 'sheetsAutoSync'],
    ['WA Otomatis Scan', 'waAutoSendScan'],
    ['WA Otomatis Izin', 'waAutoSendLeave'],
  ];
  for (const [k, f] of boolPairs) {
    const b = parseBool(get(k));
    if (b !== undefined) {
      patch[f] = b;
      appliedKeys.push(f);
    }
  }

  const voiceGender = get('Gender Suara QR');
  if (voiceGender === 'male' || voiceGender === 'female') {
    patch.qrVoiceGender = sanitizeQrVoiceGender(voiceGender);
    appliedKeys.push('qrVoiceGender');
  }
  const voiceLang = get('Bahasa Suara QR');
  if (voiceLang && ['id', 'en', 'ar', 'su'].includes(voiceLang)) {
    patch.qrVoiceLanguage = sanitizeQrVoiceLanguage(voiceLang);
    appliedKeys.push('qrVoiceLanguage');
  }
  const voiceName = get('Nama Suara QR');
  if (voiceName !== undefined) {
    patch.qrVoiceName = sanitizeQrVoiceName(voiceName);
    appliedKeys.push('qrVoiceName');
  }
  const voicePitchRaw = get('Nada Suara QR');
  if (voicePitchRaw !== undefined && voicePitchRaw !== '') {
    patch.qrVoicePitch = sanitizeQrVoicePitch(voicePitchRaw);
    appliedKeys.push('qrVoicePitch');
  }
  const uiScaleRaw = get('Skala Tampilan');
  if (uiScaleRaw !== undefined && uiScaleRaw !== '') {
    patch.uiScale = sanitizeUiScale(uiScaleRaw);
    appliedKeys.push('uiScale');
  }
  const cardThemeRaw = get('Tema Kartu QR');
  if (cardThemeRaw && ['emerald_gold', 'navy_gold', 'classic_accent'].includes(cardThemeRaw)) {
    patch.cardTheme = sanitizeCardTheme(cardThemeRaw);
    appliedKeys.push('cardTheme');
  }
  const cardBgOpacityRaw = Number(get('Kepekatan Latar Kartu'));
  if (Number.isFinite(cardBgOpacityRaw) && cardBgOpacityRaw >= 10 && cardBgOpacityRaw <= 100) {
    patch.cardBgOpacity = sanitizeCardBgOpacity(cardBgOpacityRaw);
    appliedKeys.push('cardBgOpacity');
  }
  const cardDesignsJson = get('Desain Kartu JSON');
  if (cardDesignsJson) {
    try {
      const parsed = JSON.parse(cardDesignsJson);
      patch.cardDesigns = sanitizeCardDesigns(parsed);
      appliedKeys.push('cardDesigns');
    } catch {
      // ignore invalid json cell
    }
  }

  const effJson = get('Hari Efektif JSON');
  if (effJson) {
    try {
      const parsed = JSON.parse(effJson) as DayOfWeek[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        patch.effectiveDays = sanitizeEffectiveDays(parsed);
        appliedKeys.push('effectiveDays');
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const lessonJson = get('Sesi Pelajaran JSON');
  if (lessonJson) {
    try {
      const parsed = JSON.parse(lessonJson);
      if (Array.isArray(parsed)) {
        patch.lessonSessions = sanitizeLessonSessions(parsed);
        appliedKeys.push('lessonSessions');
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const counselorJson = get('Kontak BP-BK JSON');
  if (counselorJson) {
    try {
      const parsed = JSON.parse(counselorJson);
      if (Array.isArray(parsed)) {
        patch.counselorContacts = sanitizeCounselorContacts(parsed);
        appliedKeys.push('counselorContacts');
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const treasurerJson = get('Kontak Bendahara JSON');
  if (treasurerJson) {
    try {
      const parsed = JSON.parse(treasurerJson);
      if (Array.isArray(parsed)) {
        patch.treasurerContacts = sanitizeTreasurerContacts(parsed);
        appliedKeys.push('treasurerContacts');
      }
    } catch {
      // ignore malformed JSON
    }
  }

  // Human-readable BP-BK & Bendahara overrides (so editing individual rows in Google Sheets Pengaturan works!)
  const levelDefs = [
    { level: 'X', kelas: 'Kelas 10', label: 'Tingkat X (Kelas 10)' },
    { level: 'XI', kelas: 'Kelas 11', label: 'Tingkat XI (Kelas 11)' },
    { level: 'XII', kelas: 'Kelas 12', label: 'Tingkat XII (Kelas 12)' },
  ];
  const existingCounselors = Array.isArray(patch.counselorContacts)
    ? (patch.counselorContacts as Array<{ level: string; label: string; name: string; phone: string }>)
    : [];
  const readableCounselors = levelDefs.map((d) => {
    const base = existingCounselors.find((c) => c.level === d.level);
    const rawName = get(`BP-BK ${d.kelas} Nama`);
    const rawWa = get(`BP-BK ${d.kelas} WA`);
    const name = rawName ?? base?.name ?? '';
    const phone = (rawWa ?? base?.phone ?? '').replace(/[^0-9+]/g, '');
    return {
      hasOverride: Boolean(rawName || rawWa),
      entry: { level: d.level, label: d.label, name, phone },
    };
  });
  if (readableCounselors.some((x) => x.hasOverride)) {
    patch.counselorContacts = sanitizeCounselorContacts(readableCounselors.map((x) => x.entry));
    if (!appliedKeys.includes('counselorContacts')) appliedKeys.push('counselorContacts');
  }

  const existingTreasurers = Array.isArray(patch.treasurerContacts)
    ? (patch.treasurerContacts as Array<{ level: string; label: string; name: string; phone: string }>)
    : [];
  const readableTreasurers = levelDefs.map((d) => {
    const base = existingTreasurers.find((c) => c.level === d.level);
    const rawName = get(`Bendahara ${d.kelas} Nama`);
    const rawWa = get(`Bendahara ${d.kelas} WA`);
    const name = rawName ?? base?.name ?? '';
    const phone = (rawWa ?? base?.phone ?? '').replace(/[^0-9+]/g, '');
    return {
      hasOverride: Boolean(rawName || rawWa),
      entry: { level: d.level, label: d.label, name, phone },
    };
  });
  if (readableTreasurers.some((x) => x.hasOverride)) {
    patch.treasurerContacts = sanitizeTreasurerContacts(readableTreasurers.map((x) => x.entry));
    if (!appliedKeys.includes('treasurerContacts')) appliedKeys.push('treasurerContacts');
  }

  return { patch, appliedKeys };
}

/**
 * Generates ready-to-paste Google Apps Script (`Code.gs`) supporting:
 * - STRICT APPEND-ONLY & READ-ONLY FOR EXISTING CELLS (NEVER clears, deletes, overwrites, or blanks rows!)
 * - ping (connection test)
 * - sync_all (appends ONLY new rows across tabs, preserving every existing cell/formula/setting in Spreadsheet)
 * - pull_master (returns Siswa, Guru, Tendik, Pengguna, Pengaturan, Absensi, Izin_Sakit, Kalender & Log_WA)
 * - pull_history (returns Absensi, Izin_Sakit, Kalender & Log_WA)
 * - pull_users (returns Pengguna rows)
 * - pull_settings (returns Pengaturan rows)
 * - upsert_users (appends ONLY new Pengguna rows without altering existing rows)
 * - upsert_settings (appends ONLY new Pengaturan keys without altering existing values)
 */
export function buildAppsScriptTemplateCode(
  withSecretPlaceholder: boolean,
  options?: { readOnly?: boolean; protectFormat?: boolean }
): string {
  const isReadOnly = options?.readOnly === true;
  const isProtectFormat = options?.protectFormat !== false;
  const secretLine = withSecretPlaceholder
    ? "var SECRET_TOKEN = 'GANTI_DENGAN_TOKEN_RAHASIA_SAMA_DENGAN_APLIKASI';"
    : "var SECRET_TOKEN = ''; // Opsional: isi token sama persis dengan di aplikasi untuk keamanan tambahan";
  const modeHeader = isReadOnly
    ? '// Google Apps Script — MODE READ-ONLY (HANYA BACA & PROTEKSI PENUH)'
    : '// Google Apps Script — MODE BACA & TAMBAH BARIS BARU (APPEND-ONLY)';

  return `// ============================================================
${modeHeader}
// AbsensiQR MA BAITULHIKMAH
// ============================================================
// KEAMANAN DATA PERMANEN:
// - Skrip ini TIDAK PERNAH memanggil clearContents(), deleteRow(), atau menimpa baris lama!
// - Seluruh isi, rumus, format, editan manual, dan tab Pengaturan di Spreadsheet
//   tetap UTUH dan TIDAK PERNAH diubah oleh aplikasi.
// - Saat READ_ONLY_MODE = true, semua permintaan tulis/ubah/arsip DITOLAK otomatis.
// - Saat PROTECT_FORMAT = true, format sel, warna, lebar kolom, dan header asli TIDAK disentuh.
//
// Cara pasang / perbarui:
// 1. Buka Google Spreadsheet -> Ekstensi -> Apps Script
// 2. Ganti seluruh kode lama dengan kode ini, lalu Simpan (Ctrl+S)
// 3. Klik Deploy -> Kelola deployment -> Edit (ikon pensil) -> Versi baru -> Deploy
//    (atau Deployment baru -> Aplikasi web | Jalankan sebagai: Saya | Akses: Siapa saja)
// 4. Pastikan URL Web App berakhiran /exec terpasang di menu Excel & Sheets aplikasi.

${secretLine}
var READ_ONLY_MODE = ${isReadOnly ? 'true' : 'false'}; // true = hanya baca (menolak semua penulisan ke Spreadsheet)
var PROTECT_FORMAT = ${isProtectFormat ? 'true' : 'false'}; // true = jangan pernah mengubah format/warna/rumus lembar kerja asli

var DEFAULT_HEADERS = {
  Ringkasan: ['Tanggal_Sinkron','Tanggal_Laporan','Status_Hari_Ini','Hari_Efektif_Mingguan','Yayasan','Sekolah','NPSN','NSM','Tahun_Ajaran','Total_Siswa','Total_Guru','Total_Tendik','Total_Aktif','Hadir_Hari_Ini','Terlambat_Hari_Ini','Pulang_Hari_Ini','Hadir_Efektif_Hari_Ini','Izin_Hari_Ini','Sakit_Hari_Ini','Izin_Sesi_Hari_Ini','Sakit_Sesi_Hari_Ini','Belum_Absen','Persentase_Hadir','Total_Riwayat_Absensi','Total_Izin_Sakit','Izin_Menunggu','Total_Agenda_Kalender','Total_Pengguna','Total_Log_WA'],
  Siswa: ['NISN','Nama','JK','Kelas','No_WA','Nama_Wali','Wali_Kelas','WA_Wali_Kelas','Kode_QR','Aktif','Diperbarui'],
  Guru: ['NIP_NUPTK','Nama','JK','Unit_Kelas','Mapel','No_WA','Kode_QR','Aktif','Diperbarui'],
  Tendik: ['NIP_ID_Staf','Nama','JK','Unit_Jabatan','No_WA','Kode_QR','Aktif','Diperbarui'],
  Absensi: ['ID','Tanggal','Sesi_Jam','Mapel','Tipe','NISN_NIP','Nama','Kelas','Jam_Masuk','Jam_Pulang','Status','Metode','Catatan','Pencatat','Diperbarui'],
  Izin_Sakit: ['ID','NISN_NIP','Nama','Kelas','Jenis','Mulai','Selesai','Alasan','Status','Pengaju','Peran_Pengaju','Peninjau','Catatan_Tinjau','Dibuat'],
  Rekap_Kelas: ['Tanggal','Kelas','Wali_Kelas','WA_Wali_Kelas','Total_Siswa','Hadir','Terlambat','Pulang','Hadir_Efektif','Izin','Sakit','Izin_Sesi','Sakit_Sesi','Belum_Absen','Persentase_Hadir'],
  Kalender: ['ID','Judul','Kategori','Tanggal_Mulai','Tanggal_Selesai','Status_Hari','Catatan'],
  Pengguna: ['Username','Nama','Peran','Mapel','Kelas_Binaan','No_WA','Aktif','Diperbarui','Kata_Sandi','PIN'],
  Log_WA: ['ID','Waktu','Penerima','No_WA','Kategori','Provider','Status','Pesan','Detail'],
  Pengaturan: ['Kunci','Nilai'],
  Kontak_Layanan: ['ID','Kategori','Tingkat','Label','Nama','No_WA','Diperbarui'],
  Jadwal_Guru: ['ID','Nama_Guru','Hari','Jam_Mulai','Jam_Selesai','Kelas','Mapel','Sesi','Aktif'],
  Mata_Pelajaran: ['Mata_Pelajaran','Jumlah_Sesi','Guru_Pengampu','Kelas','Hari'],
  Acara_Khusus: ['ID','Tanggal','Jenis','Judul','Mulai','Selesai','Kelas','Catatan','Aktif'],
  Arsip_Harian: ['Tanggal','Nama_File','Tautan_Spreadsheet','Tautan_Folder_Drive','Tautan_JSON','Status_Hari','Hadir','Terlambat','Pulang','Hadir_Efektif','Izin_Penuh','Sakit_Penuh','Izin_Sesi','Sakit_Sesi','Belum_Absen','Persentase_Hadir','Total_Pengaturan','Diperbarui']
};

// Kunci unik per tab agar hanya menambah / menyatukan duplikat tanpa menghapus baris lama
var TAB_KEY_CONFIG = {
  Ringkasan: { primary: ['Tanggal_Laporan'] },
  Siswa: { primary: ['NISN'], fallback: ['Nama', 'Kelas'] },
  Guru: { primary: ['NIP_NUPTK'], fallback: ['Nama'] },
  Tendik: { primary: ['NIP_ID_Staf'], fallback: ['Nama'] },
  Absensi: { primary: ['ID'], fallback: ['Tanggal', 'Sesi_Jam', 'NISN_NIP'] },
  Izin_Sakit: { primary: ['ID'], fallback: ['NISN_NIP', 'Mulai', 'Jenis'] },
  // Rekap_Kelas WAJIB dikunci per (Tanggal + Kelas) agar rekap hari sebelumnya tidak tertimpa
  Rekap_Kelas: { primary: ['Tanggal', 'Kelas'] },
  Kalender: { primary: ['ID'], fallback: ['Judul', 'Tanggal_Mulai'] },
  Pengguna: { primary: ['Username'], fallback: ['Nama', 'Peran'] },
  Log_WA: { primary: ['ID'], fallback: ['Waktu', 'No_WA', 'Kategori'] },
  Pengaturan: { primary: ['Kunci'] },
  Kontak_Layanan: { primary: ['ID'], fallback: ['Kategori', 'Tingkat'] },
  Jadwal_Guru: { primary: ['ID'], fallback: ['Nama_Guru', 'Hari', 'Kelas', 'Jam_Mulai'] },
  Mata_Pelajaran: { primary: ['Mata_Pelajaran'] },
  Acara_Khusus: { primary: ['ID'], fallback: ['Tanggal', 'Judul'] },
  Arsip_Harian: { primary: ['Tanggal'] }
};

var HEADER_ALIASES = {
  NISN: ['nisn', 'nis', 'noinduk', 'nisnnip', 'kode', 'id'],
  NIP_NUPTK: ['nipnuptk', 'nip', 'nuptk', 'nisnnip', 'kode', 'id'],
  NIP_ID_Staf: ['nipidstaf', 'nip', 'idstaf', 'nisnnip', 'kode', 'id'],
  NISN_NIP: ['nisnnip', 'nisn', 'nip', 'nuptk', 'kode'],
  Nama: ['nama', 'namalengkap', 'fullname', 'name'],
  Kelas: ['kelas', 'rombel', 'class', 'classname'],
  Unit_Kelas: ['unitkelas', 'unit', 'kelas', 'jabatan'],
  Unit_Jabatan: ['unitjabatan', 'unit', 'jabatan', 'divisi'],
  No_WA: ['nowa', 'wa', 'whatsapp', 'nomorwa', 'nohp', 'hp', 'telepon', 'phone'],
  Username: ['username', 'namapengguna', 'akun', 'user', 'login'],
  Peran: ['peran', 'role', 'hakakses', 'level'],
  Kelas_Binaan: ['kelasbinaan', 'kelas', 'assignedclass'],
  Tanggal: ['tanggal', 'tgl', 'date'],
  Tanggal_Laporan: ['tanggallaporan', 'tanggal', 'tgl'],
  Sesi_Jam: ['sesijam', 'sesi', 'jamke'],
  Mulai: ['mulai', 'tanggalmulai', 'startdate'],
  Jenis: ['jenis', 'tipe', 'type'],
  Judul: ['judul', 'namaagenda', 'title'],
  Tanggal_Mulai: ['tanggalmulai', 'mulai', 'startdate'],
  Waktu: ['waktu', 'createdat', 'timestamp'],
  Kategori: ['kategori', 'category'],
  Kunci: ['kunci', 'key', 'pengaturan'],
  Nilai: ['nilai', 'value'],
  Diperbarui: ['diperbarui', 'updatedat', 'lastupdated', 'tanggalsinkron'],
  Kata_Sandi: ['katasandi', 'password', 'sandi'],
  PIN: ['pin', 'pinabsen', 'pinlogin', 'pinmandiri']
};

function normalizeHeaderToken(raw) {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function getRecordField(obj, fieldName) {
  if (!obj) return '';
  if (obj[fieldName] !== undefined && obj[fieldName] !== null && String(obj[fieldName]).trim() !== '') {
    return String(obj[fieldName]).trim();
  }
  var wanted = HEADER_ALIASES[fieldName] || [normalizeHeaderToken(fieldName)];
  var keys = Object.keys(obj);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var norm = normalizeHeaderToken(k);
    if (wanted.indexOf(norm) >= 0) {
      var val = obj[k];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

function parseSheetTimestamp(raw) {
  var s = String(raw || '').trim();
  if (!s) return 0;
  var cleaned = s.replace(/\\s*WIB$/i, '').replace(' ', 'T');
  var iso = cleaned;
  if (/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}/.test(cleaned) && !/(Z|[+-]\\d{2}:\\d{2})$/i.test(cleaned)) {
    iso = cleaned + '+07:00';
  } else {
    var dmy = /^(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](\\d{4})(?:[T\\s]+(\\d{1,2}:\\d{2}(?::\\d{2})?))?$/.exec(cleaned);
    if (dmy) {
      var dd = dmy[1].length === 1 ? '0' + dmy[1] : dmy[1];
      var mm = dmy[2].length === 1 ? '0' + dmy[2] : dmy[2];
      iso = dmy[3] + '-' + mm + '-' + dd + (dmy[4] ? 'T' + dmy[4] + '+07:00' : 'T00:00:00+07:00');
    }
  }
  var ms = Date.parse(iso);
  return isNaN(ms) ? 0 : ms;
}

function getRowTimestamp(obj) {
  return parseSheetTimestamp(
    getRecordField(obj, 'Diperbarui') ||
    getRecordField(obj, 'Dibuat') ||
    getRecordField(obj, 'Tanggal_Sinkron') ||
    getRecordField(obj, 'Waktu')
  );
}

function sumRecapActivity(obj) {
  var fields = ['Hadir', 'Terlambat', 'Pulang', 'Izin', 'Sakit'];
  var total = 0;
  for (var i = 0; i < fields.length; i++) {
    var n = Number(getRecordField(obj, fields[i]) || 0);
    if (!isNaN(n) && n > 0) total += n;
  }
  return total;
}

function findMatchingHeaderName(target, canonicalField) {
  if (target[canonicalField] !== undefined) return canonicalField;
  var aliases = HEADER_ALIASES[canonicalField];
  if (aliases) {
    var keys = Object.keys(target);
    for (var i = 0; i < keys.length; i++) {
      if (aliases.indexOf(normalizeHeaderToken(keys[i])) >= 0) return keys[i];
    }
  }
  return canonicalField;
}

/**
 * Menggabungkan satu baris ke baris tujuan tanpa pernah menghapus isi yang sudah ada.
 * Jika data duplikat ditemukan, semua kolom terisi disatukan menjadi satu baris utuh.
 * Editan manual di Spreadsheet dipertahankan bila data masuk tidak lebih baru.
 */
function mergeRowIntoTarget(target, inc, opts) {
  var options = opts || {};
  var tabName = options.tabName || '';
  var forceUpdate = Boolean(options.forceUpdate);
  var preferIncoming = Boolean(options.preferIncoming);
  var changed = false;

  if (tabName === 'Rekap_Kelas') {
    var curActivity = sumRecapActivity(target);
    var incActivity = sumRecapActivity(inc);
    var numericFields = ['Total_Siswa', 'Hadir', 'Terlambat', 'Pulang', 'Hadir_Efektif', 'Izin', 'Sakit', 'Izin_Sesi', 'Sakit_Sesi', 'Belum_Absen', 'Persentase_Hadir'];
    var incKeysRecap = Object.keys(inc);
    for (var rk = 0; rk < incKeysRecap.length; rk++) {
      var rf = incKeysRecap[rk];
      var rVal = inc[rf] === undefined || inc[rf] === null ? '' : String(inc[rf]).trim();
      if (rVal === '') continue;
      var destR = findMatchingHeaderName(target, rf);
      var curR = target[destR] === undefined || target[destR] === null ? '' : String(target[destR]).trim();
      if (curR === '') {
        target[destR] = rVal;
        changed = true;
      } else if (numericFields.indexOf(rf) >= 0) {
        if ((incActivity > 0 || curActivity === 0) && curR !== rVal) {
          target[destR] = rVal;
          changed = true;
        }
      } else if (preferIncoming && curR !== rVal) {
        target[destR] = rVal;
        changed = true;
      }
    }
    return changed;
  }

  var incKeys = Object.keys(inc);
  for (var j = 0; j < incKeys.length; j++) {
    var field = incKeys[j];
    var nextVal = inc[field];
    var nextStr = nextVal === undefined || nextVal === null ? '' : String(nextVal);
    var nextTrim = nextStr.trim();
    if (nextTrim === '') continue;
    var destField = findMatchingHeaderName(target, field);
    var curVal = target[destField];
    var curStr = curVal === undefined || curVal === null ? '' : String(curVal).trim();

    if (curStr === '') {
      target[destField] = nextStr;
      changed = true;
    } else if (curStr !== nextTrim) {
      var allowOverwrite = forceUpdate || preferIncoming;
      if (tabName === 'Ringkasan' && field !== 'Tanggal_Laporan') {
        allowOverwrite = true;
      }
      if (allowOverwrite) {
        target[destField] = nextStr;
        changed = true;
      }
    }
  }
  return changed;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

var SCRIPT_VERSION = '${APPS_SCRIPT_VERSION}';

function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return jsonResponse({
    ok: true,
    scriptVersion: SCRIPT_VERSION,
    mode: READ_ONLY_MODE ? 'read-only-protected' : 'append-only-preserve-sheet',
    readOnly: READ_ONLY_MODE,
    protectFormat: PROTECT_FORMAT,
    app: 'AbsensiQR MA BAITULHIKMAH',
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    sheetNames: ss.getSheets().map(function(s) { return s.getName(); }),
    scheduleTabPresent: Boolean(ss.getSheetByName('Jadwal_Guru')),
    serverTime: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
  });
}

/**
 * JALANKAN FUNGSI INI SEKALI DI EDITOR APPS SCRIPT UNTUK MEMBERI IZIN GOOGLE DRIVE & SHEETS:
 * 1. Pilih "otorisasiIzinDriveDanSheets" pada dropdown fungsi di atas editor.
 * 2. Klik "Jalankan" (Run) -> Tinjau Izin -> Pilih akun Google Anda -> Lanjutan -> Buka -> Izinkan.
 * 3. Setelah muncul "Otorisasi berhasil" di Log Eksekusi, lakukan:
 *    Deploy -> Kelola deployment -> Edit (pensil) -> Versi: Versi baru -> Deploy.
 */
function otorisasiIzinDriveDanSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var root = DriveApp.getRootFolder();
  var info = 'Otorisasi berhasil! Spreadsheet: ' + ss.getName() + ' | Drive Root: ' + root.getName();
  Logger.log(info);
  return info;
}

function buildCompositeKey(obj, fields) {
  if (!fields || fields.length === 0) return '';
  var parts = [];
  for (var i = 0; i < fields.length; i++) {
    var v = getRecordField(obj, fields[i]).toLowerCase().replace(/\\s+/g, ' ');
    if (!v) return '';
    parts.push(v);
  }
  return parts.join('||');
}

function styleHeaderRow(sheet, colCount) {
  var headerRange = sheet.getRange(1, 1, 1, colCount);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#0f766e');
  headerRange.setFontColor('#ffffff');
  sheet.setFrozenRows(1);
}

/**
 * APPEND-ONLY PERMANEN (TIDAK PERNAH MENGUBAH ISI SPREADSHEET):
 * - Baris yang sudah ada di Spreadsheet (1..lastRow) TIDAK PERNAH ditimpa, diubah,
 *   digabung ulang, dikosongkan, atau dihapus (rumus, format & editan manual 100% aman).
 * - Header yang sudah ada tetap di kolom aslinya; bila ada kolom baru yang benar-benar
 *   belum ada, hanya ditambahkan di sisi paling kanan baris 1.
 * - Hanya baris BARU (yang kunci utamanya/cadangannya belum ada di sheet) yang
 *   DITAMBAHKAN tepat di bawah baris terakhir.
 */
function upsertTabRows(ss, tabName, rows, protectFormatFlag) {
  var skipFormat = PROTECT_FORMAT || Boolean(protectFormatFlag);
  var sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  var defaultHeaders = DEFAULT_HEADERS[tabName] || [];
  var incomingRows = rows || [];
  var existingValues = sheet.getDataRange().getDisplayValues();
  var hasExistingData = existingValues.length > 0 && existingValues[0].some(function(c) { return String(c).trim() !== ''; });

  var headers = [];
  var headerSet = {};
  function addHeader(h) {
    var clean = String(h || '').trim();
    if (!clean || headerSet[clean]) return;
    headerSet[clean] = true;
    headers.push(clean);
  }

  var oldHeaders = [];
  if (hasExistingData) {
    oldHeaders = existingValues[0].map(function(h) { return String(h || '').trim(); });
    for (var ec = 0; ec < oldHeaders.length; ec++) {
      if (oldHeaders[ec]) addHeader(oldHeaders[ec]);
    }
  }
  var existingHeaderCount = hasExistingData ? existingValues[0].length : 0;

  var headerNormSet = {};
  for (var hn = 0; hn < headers.length; hn++) {
    headerNormSet[normalizeHeaderToken(headers[hn])] = true;
  }
  function hasHeaderMatch(candidate) {
    var clean = String(candidate || '').trim();
    if (!clean || headerSet[clean]) return true;
    var norm = normalizeHeaderToken(clean);
    if (headerNormSet[norm]) return true;
    var aliases = HEADER_ALIASES[clean];
    if (aliases) {
      for (var ai = 0; ai < aliases.length; ai++) {
        if (headerNormSet[aliases[ai]]) return true;
      }
    }
    return false;
  }

  var extraHeaders = [];
  function registerMissingHeader(h) {
    var clean = String(h || '').trim();
    if (!clean || hasHeaderMatch(clean)) return;
    headerSet[clean] = true;
    headerNormSet[normalizeHeaderToken(clean)] = true;
    headers.push(clean);
    extraHeaders.push(clean);
  }

  if (!hasExistingData) {
    for (var dc = 0; dc < defaultHeaders.length; dc++) addHeader(defaultHeaders[dc]);
    for (var ir = 0; ir < incomingRows.length; ir++) {
      var keys = Object.keys(incomingRows[ir] || {});
      for (var kc = 0; kc < keys.length; kc++) addHeader(keys[kc]);
    }
  } else {
    for (var ir2 = 0; ir2 < incomingRows.length; ir2++) {
      var keys2 = Object.keys(incomingRows[ir2] || {});
      for (var kc2 = 0; kc2 < keys2.length; kc2++) registerMissingHeader(keys2[kc2]);
    }
  }

  if (headers.length === 0) return { added: 0, updated: 0, preserved: 0, mergedDuplicates: 0, total: 0 };

  var keyCfg = TAB_KEY_CONFIG[tabName] || { primary: [headers[0]] };
  var primaryIndex = {};
  var fallbackIndex = {};
  var existingDataRowCount = 0;

  function indexKeys(recObj) {
    var pk = buildCompositeKey(recObj, keyCfg.primary);
    if (pk) primaryIndex[pk] = true;
    if (keyCfg.fallback) {
      var fk = buildCompositeKey(recObj, keyCfg.fallback);
      if (fk) fallbackIndex[fk] = true;
    }
  }

  if (hasExistingData && existingValues.length > 1) {
    for (var r = 1; r < existingValues.length; r++) {
      var rawRow = existingValues[r];
      if (rawRow.every(function(cell) { return String(cell).trim() === ''; })) continue;
      existingDataRowCount++;
      var rec = {};
      for (var c = 0; c < oldHeaders.length; c++) {
        var hName = oldHeaders[c];
        if (hName) rec[hName] = rawRow[c];
      }
      indexKeys(rec);
    }
  }

  var newRows = [];
  var skippedExisting = 0;
  for (var i = 0; i < incomingRows.length; i++) {
    var inc = incomingRows[i] || {};
    var pKey = buildCompositeKey(inc, keyCfg.primary);
    var fKey = keyCfg.fallback ? buildCompositeKey(inc, keyCfg.fallback) : '';
    var alreadyExists =
      (pKey && primaryIndex[pKey] === true) ||
      (fKey && fallbackIndex[fKey] === true);
    if (alreadyExists) {
      skippedExisting++;
      continue;
    }
    var line = [];
    for (var cc = 0; cc < headers.length; cc++) {
      var colName = headers[cc];
      var matchKey = findMatchingHeaderName(inc, colName);
      var cellVal = inc[colName] !== undefined ? inc[colName] : inc[matchKey];
      line.push(cellVal === undefined || cellVal === null ? '' : String(cellVal));
    }
    newRows.push(line);
    indexKeys(inc);
  }

  if (!hasExistingData) {
    var matrix = [headers].concat(newRows);
    var freshRange = sheet.getRange(1, 1, matrix.length, headers.length);
    if (!skipFormat) freshRange.setNumberFormat('@');
    freshRange.setValues(matrix);
    if (!skipFormat) styleHeaderRow(sheet, headers.length);
  } else {
    // Jangan pernah menyentuh baris atau kolom lama!
    // Tambahkan header baru hanya di sisi kanan baris 1 bila memang ada kolom baru.
    if (extraHeaders.length > 0 && newRows.length > 0) {
      var extraRange = sheet.getRange(1, existingHeaderCount + 1, 1, extraHeaders.length);
      if (!skipFormat) {
        extraRange.setFontWeight('bold');
        extraRange.setBackground('#0f766e');
        extraRange.setFontColor('#ffffff');
      }
      extraRange.setValues([extraHeaders]);
    }
    if (newRows.length > 0) {
      var startRow = Math.max(2, sheet.getLastRow() + 1);
      var appendRange = sheet.getRange(startRow, 1, newRows.length, headers.length);
      if (!skipFormat) appendRange.setNumberFormat('@');
      appendRange.setValues(newRows);
    }
  }

  return {
    added: newRows.length,
    updated: 0,
    preserved: existingDataRowCount,
    skippedExisting: skippedExisting,
    mergedDuplicates: 0,
    total: existingDataRowCount + newRows.length
  };
}

function findSheetFlexible(ss, tabName) {
  var exact = ss.getSheetByName(tabName);
  if (exact) return exact;
  var aliases = {
    Pengguna: ['pengguna', 'users', 'user', 'akun', 'daftar pengguna'],
    Pengaturan: ['pengaturan', 'settings', 'setting', 'konfigurasi'],
    Siswa: ['siswa', 'murid', 'peserta didik'],
    Guru: ['guru', 'pendidik'],
    Tendik: ['tendik', 'staf', 'staff', 'karyawan']
  };
  var targets = aliases[tabName] || [String(tabName || '').trim().toLowerCase()];
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var nameNorm = String(sheets[i].getName() || '').trim().toLowerCase();
    if (targets.indexOf(nameNorm) >= 0) return sheets[i];
  }
  return null;
}

function readTabObjects(ss, tabName) {
  var sheet = findSheetFlexible(ss, tabName);
  if (!sheet) return [];
  var values = sheet.getDataRange().getDisplayValues();
  if (values.length < 2) return [];
  var headerRowIdx = -1;
  for (var h = 0; h < Math.min(values.length, 5); h++) {
    if (values[h].some(function(cell) { return String(cell).trim() !== ''; })) {
      headerRowIdx = h;
      break;
    }
  }
  if (headerRowIdx < 0) return [];
  var headers = values[headerRowIdx];
  var out = [];
  for (var i = headerRowIdx + 1; i < values.length; i++) {
    var row = values[i];
    if (row.every(function(cell) { return String(cell).trim() === ''; })) continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var key = String(headers[c] || '').trim();
      if (key) obj[key] = row[c];
    }
    out.push(obj);
  }
  return out;
}

function getOrCreateDriveFolder(folderName) {
  var safeName = String(folderName || 'Arsip AbsensiQR MA BAITULHIKMAH').trim();
  var iter = DriveApp.getFoldersByName(safeName);
  if (iter.hasNext()) return iter.next();
  return DriveApp.createFolder(safeName);
}

function getOrCreateDailyArchiveSpreadsheet(folder, fileName) {
  var files = folder.getFilesByName(fileName);
  while (files.hasNext()) {
    var f = files.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS) {
      return SpreadsheetApp.openById(f.getId());
    }
  }
  var created = SpreadsheetApp.create(fileName);
  var createdFile = DriveApp.getFileById(created.getId());
  createdFile.moveTo(folder);
  return created;
}

function saveOrUpdateJsonInFolder(folder, fileName, jsonContent) {
  var files = folder.getFilesByName(fileName);
  if (files.hasNext()) {
    var existing = files.next();
    existing.setContent(jsonContent);
    return existing;
  }
  return folder.createFile(fileName, jsonContent, MimeType.PLAIN_TEXT);
}

function isDriveAuthError(err) {
  var msg = String(err && err.message ? err.message : err);
  var low = msg.toLowerCase();
  return (
    low.indexOf('driveapp') >= 0 ||
    low.indexOf('auth/drive') >= 0 ||
    low.indexOf('permission') >= 0 ||
    low.indexOf('authorization') >= 0 ||
    msg.indexOf('沒有呼叫') >= 0 ||
    msg.indexOf('沒有權限') >= 0 ||
    msg.indexOf('必要權限') >= 0
  );
}

function archiveDailyToDrive(mainSs, payload) {
  var date = String(payload.date || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd'));
  var folderName = String(payload.folderName || 'Arsip AbsensiQR MA BAITULHIKMAH').trim();
  var fileName = String(payload.fileName || ('Rekap AbsensiQR ' + date + ' — MA BAITULHIKMAH')).trim();
  var jsonFileName = String(payload.jsonFileName || ('backup_absensiqr_' + date + '.json')).trim();
  var nowWib = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB';

  var folder;
  var dailySs;
  try {
    folder = getOrCreateDriveFolder(folderName);
    dailySs = getOrCreateDailyArchiveSpreadsheet(folder, fileName);
  } catch (driveErr) {
    if (isDriveAuthError(driveErr)) {
      return {
        ok: false,
        errorCode: 'DRIVE_PERMISSION_REQUIRED',
        error: 'Izin Google Drive belum disetujui untuk DriveApp.createFolder (scope: https://www.googleapis.com/auth/drive). Jalankan fungsi otorisasiIzinDriveDanSheets() sekali di editor Apps Script lalu Deploy Versi baru.'
      };
    }
    throw driveErr;
  }

  var tabs = payload.tabs || {};
  var order = ['Ringkasan', 'Rekap_Kelas', 'Absensi', 'Izin_Sakit', 'Siswa', 'Guru', 'Tendik', 'Pengguna', 'Kalender', 'Log_WA', 'Pengaturan'];
  var written = {};
  for (var i = 0; i < order.length; i++) {
    var name = order[i];
    if (tabs[name] !== undefined) {
      written[name] = upsertTabRows(dailySs, name, tabs[name]);
    }
  }

  var jsonPayload = JSON.stringify({
    date: date,
    meta: payload.meta || {},
    summary: payload.summary || {},
    counts: payload.counts || {},
    tabs: tabs
  }, null, 2);
  var jsonFile = saveOrUpdateJsonInFolder(folder, jsonFileName, jsonPayload);

  var sm = payload.summary || {};
  var meta = payload.meta || {};
  var entryRow = {
    Tanggal: date,
    Nama_File: fileName,
    Tautan_Spreadsheet: dailySs.getUrl(),
    Tautan_Folder_Drive: folder.getUrl(),
    Tautan_JSON: jsonFile.getUrl(),
    Status_Hari: String(meta.dayStatus || 'Hari Efektif'),
    Hadir: String(sm.hadir || 0),
    Terlambat: String(sm.terlambat || 0),
    Pulang: String(sm.pulang || 0),
    Hadir_Efektif: String(sm.hadirEfektif || 0),
    Izin_Penuh: String(sm.izin || 0),
    Sakit_Penuh: String(sm.sakit || 0),
    Izin_Sesi: String(sm.izinSesi || 0),
    Sakit_Sesi: String(sm.sakitSesi || 0),
    Belum_Absen: String(sm.belumAbsen || 0),
    Persentase_Hadir: String(sm.persentaseHadir || '0%'),
    Total_Pengaturan: String(sm.totalPengaturan || (tabs.Pengaturan ? tabs.Pengaturan.length : 0)),
    Diperbarui: nowWib
  };

  upsertTabRows(mainSs, 'Arsip_Harian', [entryRow]);

  return {
    ok: true,
    mode: 'drive-daily-archive',
    date: date,
    folderName: folder.getName(),
    folderUrl: folder.getUrl(),
    fileName: fileName,
    spreadsheetUrl: dailySs.getUrl(),
    jsonBackupUrl: jsonFile.getUrl(),
    mainSpreadsheetUrl: mainSs.getUrl(),
    written: written,
    entry: entryRow,
    archivedAt: nowWib
  };
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (SECRET_TOKEN && String(payload.secret || '') !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Token rahasia tidak cocok.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = String(payload.action || 'sync_all');

    // 1. TES KONEKSI
    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        scriptVersion: SCRIPT_VERSION,
        mode: READ_ONLY_MODE ? 'read-only-protected' : 'append-only-preserve-sheet',
        readOnly: READ_ONLY_MODE,
        protectFormat: PROTECT_FORMAT,
        app: 'AbsensiQR MA BAITULHIKMAH',
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        sheetNames: ss.getSheets().map(function(s) { return s.getName(); }),
        scheduleTabPresent: Boolean(ss.getSheetByName('Jadwal_Guru')),
        serverTime: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 2. TARIK DATA MASTER + RIWAYAT (SISWA, GURU, TENDIK, PENGGUNA, PENGATURAN, ABSENSI & IZIN)
    if (action === 'pull_master') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        siswa: readTabObjects(ss, 'Siswa'),
        guru: readTabObjects(ss, 'Guru'),
        tendik: readTabObjects(ss, 'Tendik'),
        pengguna: readTabObjects(ss, 'Pengguna'),
        pengaturan: readTabObjects(ss, 'Pengaturan'),
        absensi: readTabObjects(ss, 'Absensi'),
        izinSakit: readTabObjects(ss, 'Izin_Sakit'),
        kalender: readTabObjects(ss, 'Kalender'),
        logWa: readTabObjects(ss, 'Log_WA'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 2b. TARIK RIWAYAT ABSENSI & IZIN SAJA
    if (action === 'pull_history') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        absensi: readTabObjects(ss, 'Absensi'),
        izinSakit: readTabObjects(ss, 'Izin_Sakit'),
        kalender: readTabObjects(ss, 'Kalender'),
        logWa: readTabObjects(ss, 'Log_WA'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 3. TARIK PENGGUNA SAJA
    if (action === 'pull_users') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        pengguna: readTabObjects(ss, 'Pengguna'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 4. TARIK PENGATURAN & KONTAK LAYANAN SAJA
    if (action === 'pull_settings') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        pengaturan: readTabObjects(ss, 'Pengaturan'),
        kontakLayanan: readTabObjects(ss, 'Kontak_Layanan'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    var blockWrites = READ_ONLY_MODE || Boolean(payload.readOnly);
    var protectFormatFlag = PROTECT_FORMAT || Boolean(payload.protectFormat);
    function rejectReadOnly() {
      return jsonResponse({
        ok: false,
        blockedByReadOnly: true,
        mode: 'read-only-protected',
        readOnly: true,
        protectFormat: protectFormatFlag,
        error: 'Mode Read-Only aktif: skrip ini hanya membaca data dan menolak perubahan pada Spreadsheet.'
      });
    }

    // 5. TAMBAH PENGGUNA BARU (STRICT APPEND-ONLY — DITOLAK JIKA READ-ONLY)
    if (action === 'upsert_users') {
      if (blockWrites) return rejectReadOnly();
      var userStats = upsertTabRows(ss, 'Pengguna', payload.rows || [], protectFormatFlag);
      return jsonResponse({
        ok: true,
        mode: 'append-only-preserve-sheet',
        protectFormat: protectFormatFlag,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        stats: userStats,
        syncedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 6. TAMBAH KUNCI PENGATURAN BARU (STRICT APPEND-ONLY — DITOLAK JIKA READ-ONLY)
    if (action === 'upsert_settings') {
      if (blockWrites) return rejectReadOnly();
      var settingStats = upsertTabRows(ss, 'Pengaturan', payload.rows || [], protectFormatFlag);
      return jsonResponse({
        ok: true,
        mode: 'append-only-preserve-sheet',
        protectFormat: protectFormatFlag,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        stats: settingStats,
        syncedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 6b. ARSIP HARIAN OTOMATIS KE GOOGLE DRIVE + TAUTAN MASUK KE TAB Arsip_Harian
    if (action === 'archive_daily_drive') {
      if (blockWrites) return rejectReadOnly();
      var archived = archiveDailyToDrive(ss, payload);
      return jsonResponse(archived);
    }

    // 6c. TARIK JADWAL GURU, MATA PELAJARAN & ACARA KHUSUS
    if (action === 'pull_schedules') {
      return jsonResponse({
        ok: true,
        scriptVersion: SCRIPT_VERSION,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        jadwalGuru: readTabObjects(ss, 'Jadwal_Guru'),
        mataPelajaran: readTabObjects(ss, 'Mata_Pelajaran'),
        acaraKhusus: readTabObjects(ss, 'Acara_Khusus'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 6d. TAMBAH TAB / BARIS JADWAL GURU, MATA PELAJARAN & ACARA KHUSUS (STRICT APPEND-ONLY)
    if (action === 'upsert_schedules') {
      if (blockWrites) return rejectReadOnly();
      var schTabs = payload.tabs || {};
      var schWritten = {};
      var schOrder = ['Jadwal_Guru', 'Mata_Pelajaran', 'Acara_Khusus'];
      for (var si = 0; si < schOrder.length; si++) {
        var sTab = schOrder[si];
        if (schTabs[sTab] !== undefined) {
          schWritten[sTab] = upsertTabRows(ss, sTab, schTabs[sTab], protectFormatFlag);
        }
      }
      return jsonResponse({
        ok: true,
        mode: 'append-only-preserve-sheet',
        scriptVersion: SCRIPT_VERSION,
        protectFormat: protectFormatFlag,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        scheduleTabPresent: Boolean(ss.getSheetByName('Jadwal_Guru')),
        written: schWritten,
        syncedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 6d-2. TAMBAH TAB / BARIS KONTAK BP-BK & BENDAHARA (STRICT APPEND-ONLY)
    if (action === 'upsert_service_contacts') {
      if (blockWrites) return rejectReadOnly();
      var scTabs = payload.tabs || {};
      var scWritten = {};
      if (scTabs.Kontak_Layanan !== undefined) {
        scWritten.Kontak_Layanan = upsertTabRows(ss, 'Kontak_Layanan', scTabs.Kontak_Layanan, protectFormatFlag);
      }
      if (scTabs.Pengaturan !== undefined) {
        scWritten.Pengaturan = upsertTabRows(ss, 'Pengaturan', scTabs.Pengaturan, protectFormatFlag);
      }
      return jsonResponse({
        ok: true,
        mode: 'append-only-preserve-sheet',
        scriptVersion: SCRIPT_VERSION,
        protectFormat: protectFormatFlag,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        written: scWritten,
        syncedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 6e. TARIK DAFTAR ARSIP HARIAN (DARI TAB Arsip_Harian)
    if (action === 'pull_daily_archives') {
      return jsonResponse({
        ok: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        archives: readTabObjects(ss, 'Arsip_Harian'),
        fetchedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
      });
    }

    // 7. SINKRON SEMUA DATA — MODE APPEND-ONLY (DITOLAK JIKA READ-ONLY)
    if (blockWrites) return rejectReadOnly();
    var tabs = payload.tabs || {};
    var skipSettings = Boolean(payload.skipSettings);
    var order = ['Ringkasan', 'Siswa', 'Guru', 'Tendik', 'Absensi', 'Izin_Sakit', 'Rekap_Kelas', 'Kalender', 'Pengguna', 'Log_WA', 'Pengaturan', 'Kontak_Layanan', 'Jadwal_Guru', 'Mata_Pelajaran', 'Acara_Khusus'];
    var written = {};
    for (var i = 0; i < order.length; i++) {
      var name = order[i];
      if (skipSettings && name === 'Pengaturan') continue;
      if (tabs[name] !== undefined) {
        written[name] = upsertTabRows(ss, name, tabs[name], protectFormatFlag);
      }
    }

    return jsonResponse({
      ok: true,
      mode: 'append-only-preserve-sheet',
      protectFormat: protectFormatFlag,
      spreadsheetName: ss.getName(),
      spreadsheetUrl: ss.getUrl(),
      written: written,
      syncedAt: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB'
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}
`;
}
