import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWaMeUrl,
  canAccessRoute,
  computeAttendanceSummary,
  createDefaultSettings,
  evaluateQrScan,
  extractGradeLevel,
  formatWibTimestamp,
  getCurrentTimeString,
  getLessonSessionShortLabel,
  getQrPrefixForType,
  getTimeZoneShortLabel,
  getTodayDateString,
  isSafeAssetSrc,
  isStaffSupervisionScope,
  isValidSafeHttpUrl,
  matchesAssignedScope,
  mergeRestoredSettings,
  normalizePhoneWA,
  parseLessonSession,
  parsePersonType,
  DEFAULT_TREASURER_CONTACTS,
  resolveCounselorForClass,
  resolveDailyAttendance,
  resolveTreasurerForClass,
  sanitizeBackupExport,
  sanitizeFeedbackCategory,
  sanitizeFeedbackStatus,
  sanitizePersonForClient,
  sanitizeSettingsForClient,
  sanitizeSettingsForPublic,
  sanitizeTimeZone,
  sanitizeUserForClient,
} from './rules';
import type { AttendanceRecord, PersonRecord, ServerUser } from './types';

test('sanitizeSettingsForClient and backup export never leak waToken or sheetsSecret', () => {
  const settings = createDefaultSettings();
  settings.waToken = 'SUPER_SECRET_FONNTE_TOKEN_98765';
  settings.sheetsSecret = 'SHEETS_WEBHOOK_SECRET_54321';

  const client = sanitizeSettingsForClient(settings) as unknown as Record<string, unknown>;
  assert.equal('waToken' in client, false);
  assert.equal(client.waTokenConfigured, true);
  assert.equal(typeof client.waTokenMask, 'string');
  assert.equal(String(client.waTokenMask).includes('98765'), false);
  assert.equal('sheetsSecret' in client, false);
  assert.equal(client.sheetsSecretConfigured, true);

  const pub = sanitizeSettingsForPublic(settings) as unknown as Record<string, unknown>;
  assert.equal('waToken' in pub, false);
  assert.equal('sheetsSecret' in pub, false);
  assert.equal('waApiUrl' in pub, false);
  assert.equal('appsScriptWebhookUrl' in pub, false);

  const backup = sanitizeBackupExport(settings) as unknown as Record<string, unknown>;
  assert.equal('waToken' in backup, false);
  assert.equal('sheetsSecret' in backup, false);
});

test('mergeRestoredSettings preserves server-side waToken', () => {
  const current = createDefaultSettings();
  current.waToken = 'KEEP_ME_ON_SERVER';

  const merged = mergeRestoredSettings(current, {
    schoolName: 'MA BAITULHIK SALOPA',
    waToken: 'SHOULD_BE_IGNORED',
    themeMode: 'dark',
    accentColor: 'blue',
  });

  assert.equal(merged.schoolName, 'MA BAITULHIK SALOPA');
  assert.equal(merged.themeMode, 'dark');
  assert.equal(merged.accentColor, 'blue');
  assert.equal(merged.waToken, 'KEEP_ME_ON_SERVER');
  assert.equal(merged.version, current.version + 1);
});

test('sanitizeUserForClient removes passwordHash and passwordSalt', () => {
  const user: ServerUser = {
    id: 'u1',
    username: 'admin',
    name: 'Admin Utama',
    role: 'admin',
    assignedClass: '',
    phone: '081234567890',
    passwordHash: 'deadbeef',
    passwordSalt: 'cafebabe',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  const safe = sanitizeUserForClient(user) as unknown as Record<string, unknown>;
  assert.equal('passwordHash' in safe, false);
  assert.equal('passwordSalt' in safe, false);
  assert.equal(safe.hasPassword, true);
});

test('evaluateQrScan determines Hadir, Terlambat, Pulang, and duplicate correctly', () => {
  const cfg = { checkInLate: '07:15', checkOutStart: '14:30' };
  assert.deepEqual(evaluateQrScan(undefined, '06:55', cfg), { action: 'check_in', status: 'Hadir' });
  assert.deepEqual(evaluateQrScan(undefined, '07:35', cfg), { action: 'check_in', status: 'Terlambat' });

  const checkedIn: AttendanceRecord = {
    id: 'a1',
    personId: 'p1',
    personType: 'siswa',
    code: '001',
    name: 'Ahmad',
    className: 'X IPA 1',
    date: '2026-12-20',
    checkInTime: '06:50:00',
    checkOutTime: '',
    status: 'Hadir',
    method: 'QR Kamera',
    note: '',
    recordedBy: 'Admin',
    updatedAt: '',
  };
  assert.deepEqual(evaluateQrScan(checkedIn, '09:00', cfg), { action: 'already_done', status: 'Hadir' });
  assert.deepEqual(evaluateQrScan(checkedIn, '15:00', cfg), { action: 'check_out', status: 'Pulang' });

  // Guru & Staf TU (tendik) only require a single daily arrival attendance
  const guruCheckedIn: AttendanceRecord = { ...checkedIn, personType: 'guru' };
  const tendikCheckedIn: AttendanceRecord = { ...checkedIn, personType: 'tendik' };
  assert.deepEqual(evaluateQrScan(guruCheckedIn, '15:00', cfg, 'guru'), { action: 'already_done', status: 'Hadir' });
  assert.deepEqual(evaluateQrScan(tendikCheckedIn, '15:00', cfg, 'tendik'), { action: 'already_done', status: 'Hadir' });
  assert.deepEqual(evaluateQrScan(undefined, '07:05', cfg, 'guru'), { action: 'check_in', status: 'Hadir' });
});

test('normalizePhoneWA and buildWaMeUrl format Indonesian numbers', () => {
  assert.equal(normalizePhoneWA('0812-3456-7890'), '6281234567890');
  assert.equal(normalizePhoneWA('+62 857 1111 2222'), '6285711112222');
  assert.equal(buildWaMeUrl('081234567890', 'Assalamualaikum'), 'https://wa.me/6281234567890?text=Assalamualaikum');
});

test('isValidSafeHttpUrl blocks loopback, private IPs, and non-HTTP schemes', () => {
  assert.equal(isValidSafeHttpUrl('https://api.fonnte.com/send'), true);
  assert.equal(isValidSafeHttpUrl('https://docs.google.com/spreadsheets/d/abc/export?format=csv'), true);
  assert.equal(isValidSafeHttpUrl('http://127.0.0.1:8080/secret'), false);
  assert.equal(isValidSafeHttpUrl('http://localhost:3000/api/settings'), false);
  assert.equal(isValidSafeHttpUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isValidSafeHttpUrl('http://192.168.1.5/admin'), false);
  assert.equal(isValidSafeHttpUrl('javascript:alert(1)'), false);
});

test('isSafeAssetSrc permits relative paths, image data URIs, and HTTP(S) only', () => {
  assert.equal(isSafeAssetSrc('/src/assets/images/logo.jpg'), true);
  assert.equal(isSafeAssetSrc('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeAssetSrc('javascript:alert(1)'), false);
  assert.equal(isSafeAssetSrc('data:text/html,<script>alert(1)</script>'), false);
});

test('canAccessRoute enforces role boundaries', () => {
  assert.equal(canAccessRoute('admin', '/admin'), true);
  assert.equal(canAccessRoute('petugas', '/admin'), false);
  assert.equal(canAccessRoute('petugas', '/petugas'), true);
  assert.equal(canAccessRoute('wali_kelas', '/petugas'), false);
  assert.equal(canAccessRoute('wali_kelas', '/wali-kelas'), true);
  assert.equal(canAccessRoute('orang_tua', '/wali-kelas'), false);
  assert.equal(canAccessRoute('orang_tua', '/orang-tua'), true);
  assert.equal(canAccessRoute('orang_tua', '/guru'), true);
  assert.equal(canAccessRoute('petugas', '/guru'), true);
  assert.equal(canAccessRoute('orang_tua', '/portal-guru'), true);
  assert.equal(canAccessRoute('petugas', '/portal-guru'), true);
});


test('computeAttendanceSummary computes accurate counts and percentage', () => {
  const people: PersonRecord[] = [
    { id: '1', type: 'siswa', code: '1', name: 'A', gender: 'L', className: 'X', phone: '081', photoUrl: '', qrValue: 'Q1', active: true, createdAt: '', updatedAt: '' },
    { id: '2', type: 'siswa', code: '2', name: 'B', gender: 'P', className: 'X', phone: '082', photoUrl: '', qrValue: 'Q2', active: true, createdAt: '', updatedAt: '' },
    { id: '3', type: 'siswa', code: '3', name: 'C', gender: 'L', className: 'X', phone: '083', photoUrl: '', qrValue: 'Q3', active: true, createdAt: '', updatedAt: '' },
    { id: '4', type: 'siswa', code: '4', name: 'D', gender: 'P', className: 'X', phone: '084', photoUrl: '', qrValue: 'Q4', active: true, createdAt: '', updatedAt: '' },
  ];
  const attendance: AttendanceRecord[] = [
    { id: 'a1', personId: '1', personType: 'siswa', code: '1', name: 'A', className: 'X', date: '2026-12-20', checkInTime: '06:40:00', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: '', recordedBy: 'Admin', updatedAt: '' },
    { id: 'a2', personId: '2', personType: 'siswa', code: '2', name: 'B', className: 'X', date: '2026-12-20', checkInTime: '07:25:00', checkOutTime: '', status: 'Terlambat', method: 'QR Kamera', note: '', recordedBy: 'Admin', updatedAt: '' },
    { id: 'a3', personId: '3', personType: 'siswa', code: '3', name: 'C', className: 'X', date: '2026-12-20', checkInTime: '', checkOutTime: '', status: 'Izin', method: 'Izin/Sakit', note: '', recordedBy: 'Admin', updatedAt: '' },
  ];
  const s = computeAttendanceSummary(people, attendance, '2026-12-20');
  assert.equal(s.totalPeople, 4);
  assert.equal(s.hadir, 1);
  assert.equal(s.terlambat, 1);
  assert.equal(s.izin, 1);
  assert.equal(s.belumAbsen, 1);
  assert.equal(s.rate, 50);
});

test('parsePersonType and getQrPrefixForType separate siswa, guru, and tendik', () => {
  assert.equal(parsePersonType('siswa'), 'siswa');
  assert.equal(parsePersonType('Dewan Guru'), 'guru');
  assert.equal(parsePersonType('Staf TU / Tendik'), 'tendik');
  assert.equal(parsePersonType('Tata Usaha'), 'tendik');
  assert.equal(getQrPrefixForType('siswa'), 'S');
  assert.equal(getQrPrefixForType('guru'), 'G');
  assert.equal(getQrPrefixForType('tendik'), 'T');
});

test('parseLessonSession and getLessonSessionShortLabel support jam 1-2 through 7-8', () => {
  assert.equal(parseLessonSession(''), 'harian');
  assert.equal(parseLessonSession('jam_1_2'), 'jam_1_2');
  assert.equal(parseLessonSession('Jam 3-4'), 'jam_3_4');
  assert.equal(parseLessonSession('5-6'), 'jam_5_6');
  assert.equal(parseLessonSession('Jam 7–8'), 'jam_7_8');
  assert.equal(getLessonSessionShortLabel('jam_1_2'), 'Jam 1–2');
  assert.equal(getLessonSessionShortLabel('jam_3_4'), 'Jam 3–4');
  assert.equal(getLessonSessionShortLabel('jam_5_6'), 'Jam 5–6');
  assert.equal(getLessonSessionShortLabel('jam_7_8'), 'Jam 7–8');
});

test('extractGradeLevel and resolveCounselorForClass route X, XI, XII accurately', () => {
  assert.equal(extractGradeLevel('X IPA 1'), 'X');
  assert.equal(extractGradeLevel('XI IPS 2'), 'XI');
  assert.equal(extractGradeLevel('XII Agama'), 'XII');
  assert.equal(extractGradeLevel('12 TKJ'), 'XII');
  assert.equal(extractGradeLevel('Dewan Guru'), '');

  const settings = {
    counselorName: 'Koordinator Umum',
    counselorPhone: '081200000000',
    counselorContacts: [
      { level: 'X', label: 'Tingkat X', name: 'BP Kelas X', phone: '081211111111' },
      { level: 'XI', label: 'Tingkat XI', name: 'BP Kelas XI', phone: '081222222222' },
      { level: 'XII', label: 'Tingkat XII', name: 'BP Kelas XII', phone: '081233333333' },
    ],
  };

  assert.equal(resolveCounselorForClass('X IPA 1', settings).phone, '081211111111');
  assert.equal(resolveCounselorForClass('XI IPS 1', settings).name, 'BP Kelas XI');
  assert.equal(resolveCounselorForClass('XII IPA 2', settings).phone, '081233333333');
  assert.equal(resolveCounselorForClass('XII IPA 2', settings, 'X').name, 'BP Kelas X');
  assert.equal(resolveCounselorForClass('Dewan Guru', settings).name, 'Koordinator Umum');
});

test('resolveTreasurerForClass routes Kelas X, XI, and XII to configured Bendahara contacts', () => {
  const settings = {
    treasurerName: 'Bendahara Umum',
    treasurerPhone: '',
    treasurerContacts: DEFAULT_TREASURER_CONTACTS,
  };
  assert.equal(resolveTreasurerForClass('10 IPA 1', settings).name, 'Ade Rohmatul Umah');
  assert.equal(resolveTreasurerForClass('X IPS 1', settings).phone, '085294950012');
  assert.equal(resolveTreasurerForClass('11 IPA 2', settings).name, 'Mega Laelasari');
  assert.equal(resolveTreasurerForClass('XI Agama', settings).phone, '082136592747');
  assert.equal(resolveTreasurerForClass('12 IPS 1', settings).name, 'Syifa Khofifatun Nisa');
  assert.equal(resolveTreasurerForClass('XII IPA 1', settings).phone, '085624455941');
  assert.equal(resolveTreasurerForClass('XII IPA 1', settings, 'X').name, 'Ade Rohmatul Umah');
});

test('matchesAssignedScope supports Wali Kelas and KTU/Kepala Madrasah scopes', () => {
  assert.equal(isStaffSupervisionScope('Guru & Tendik'), true);
  assert.equal(isStaffSupervisionScope('Dewan Guru'), true);
  assert.equal(isStaffSupervisionScope('Staf TU / Tendik'), true);
  assert.equal(isStaffSupervisionScope('X IPA 1'), false);

  assert.equal(matchesAssignedScope('Dewan Guru', 'Guru & Tendik', 'guru'), true);
  assert.equal(matchesAssignedScope('Staf TU / Tendik', 'Guru & Tendik', 'tendik'), true);
  assert.equal(matchesAssignedScope('X IPA 1', 'Guru & Tendik', 'siswa'), false);
  assert.equal(matchesAssignedScope('Dewan Guru', 'Dewan Guru', 'guru'), true);
  assert.equal(matchesAssignedScope('Staf TU / Tendik', 'Dewan Guru', 'tendik'), false);
  assert.equal(matchesAssignedScope('X IPA 1', 'X IPA 1', 'siswa'), true);
  assert.equal(matchesAssignedScope('X IPA 2', 'X IPA 1', 'siswa'), false);
});

test('getTodayDateString, getCurrentTimeString, and formatWibTimestamp stay locked to WIB', () => {
  // 2026-12-20T23:30:00Z = 2026-12-21 06:30:00 WIB (+7)
  const utcNight = new Date('2026-12-20T23:30:00.000Z');
  assert.equal(getTodayDateString(utcNight, 'Asia/Jakarta'), '2026-12-21');
  assert.equal(getCurrentTimeString(utcNight, 'Asia/Jakarta'), '06:30:00');
  assert.equal(formatWibTimestamp(utcNight), '2026-12-21 06:30:00 WIB');

  // Midnight hour must format as 00, never 24
  const wibMidnight = new Date('2026-12-20T17:05:09.000Z');
  assert.equal(getTodayDateString(wibMidnight, 'Asia/Jakarta'), '2026-12-21');
  assert.equal(getCurrentTimeString(wibMidnight, 'Asia/Jakarta'), '00:05:09');
  assert.equal(formatWibTimestamp(wibMidnight), '2026-12-21 00:05:09 WIB');

  // All timezone inputs normalize strictly to WIB (Asia/Jakarta)
  assert.equal(sanitizeTimeZone('invalid'), 'Asia/Jakarta');
  assert.equal(sanitizeTimeZone('Asia/Makassar'), 'Asia/Jakarta');
  assert.equal(sanitizeTimeZone('Asia/Jayapura'), 'Asia/Jakarta');
  assert.equal(getTimeZoneShortLabel('Asia/Jakarta'), 'WIB');
  assert.equal(getTimeZoneShortLabel('Asia/Makassar'), 'WIB');
  assert.equal(getTimeZoneShortLabel('Asia/Jayapura'), 'WIB');
  assert.equal(sanitizeFeedbackCategory('kartu_qr'), 'kartu_qr');
  assert.equal(sanitizeFeedbackCategory('unknown'), 'fitur');
  assert.equal(sanitizeFeedbackStatus('Diterapkan'), 'Diterapkan');
  assert.equal(sanitizeFeedbackStatus('invalid'), 'Baru');
});

test('resolveDailyAttendance counts Hadir/Terlambat as present even with partial Izin/Sakit at Awal, Tengah, or Akhir', () => {
  const base = {
    personId: 'p1',
    personType: 'siswa' as const,
    code: '001',
    name: 'Aisyah',
    className: 'X IPA 1',
    date: '2026-12-23',
    checkOutTime: '',
    method: 'QR Kamera' as const,
    note: '',
    recordedBy: 'Admin',
    updatedAt: '',
  };

  // Izin di Awal + Hadir di Jam 3-4 -> HADIR (+I)
  const earlyIzin = resolveDailyAttendance([
    { ...base, id: '1', sessionSlot: 'jam_1_2', status: 'Izin', checkInTime: '' },
    { ...base, id: '2', sessionSlot: 'jam_3_4', status: 'Hadir', checkInTime: '14:05:00' },
  ]);
  assert.equal(earlyIzin?.isPresent, true);
  assert.equal(earlyIzin?.status, 'Hadir');
  assert.equal(earlyIzin?.partialBadge, '+I');
  assert.equal(earlyIzin?.partialAbsences[0].phase, 'Awal');

  // Terlambat di Gerbang + Sakit di Tengah + Hadir di Jam 5-6 -> TERLAMBAT (+S)
  const midSakit = resolveDailyAttendance([
    { ...base, id: '3', sessionSlot: 'harian', status: 'Terlambat', checkInTime: '13:42:00' },
    { ...base, id: '4', sessionSlot: 'jam_3_4', status: 'Sakit', checkInTime: '' },
    { ...base, id: '5', sessionSlot: 'jam_5_6', status: 'Hadir', checkInTime: '15:35:00' },
  ]);
  assert.equal(midSakit?.isPresent, true);
  assert.equal(midSakit?.status, 'Terlambat');
  assert.equal(midSakit?.partialBadge, '+S');
  assert.equal(midSakit?.partialAbsences[0].phase, 'Tengah');

  // Hadir + Izin di Akhir (Lembur / Jam 7-8) -> HADIR (+I)
  const lateIzin = resolveDailyAttendance([
    { ...base, id: '6', sessionSlot: 'harian', status: 'Hadir', checkInTime: '13:02:00' },
    { ...base, id: '7', sessionSlot: 'jam_7_8', status: 'Izin', checkInTime: '' },
  ]);
  assert.equal(lateIzin?.isPresent, true);
  assert.equal(lateIzin?.status, 'Hadir');
  assert.equal(lateIzin?.partialBadge, '+I');
  assert.equal(lateIzin?.partialAbsences[0].phase, 'Akhir');

  // Sakit penuh saja -> TIDAK hadir
  const fullSakit = resolveDailyAttendance([
    { ...base, id: '8', sessionSlot: 'harian', status: 'Sakit', checkInTime: '' },
  ]);
  assert.equal(fullSakit?.isPresent, false);
  assert.equal(fullSakit?.status, 'Sakit');
  assert.equal(fullSakit?.partialBadge, '');

  // Summary counts partial izin/sakit separately without deducting present count
  const people: PersonRecord[] = [
    { id: 'p1', type: 'siswa', code: '1', name: 'A', gender: 'P', className: 'X', phone: '081', photoUrl: '', qrValue: 'Q1', active: true, createdAt: '', updatedAt: '' },
    { id: 'p2', type: 'siswa', code: '2', name: 'B', gender: 'L', className: 'X', phone: '082', photoUrl: '', qrValue: 'Q2', active: true, createdAt: '', updatedAt: '' },
  ];
  const summary = computeAttendanceSummary(
    people,
    [
      { ...base, id: 's1', personId: 'p1', sessionSlot: 'jam_1_2', status: 'Hadir', checkInTime: '13:05:00' },
      { ...base, id: 's2', personId: 'p1', sessionSlot: 'jam_7_8', status: 'Izin', checkInTime: '' },
      { ...base, id: 's3', personId: 'p2', sessionSlot: 'harian', status: 'Sakit', checkInTime: '' },
    ],
    '2026-12-23'
  );
  assert.equal(summary.hadir, 1);
  assert.equal(summary.totalPresent, 1);
  assert.equal(summary.izin, 0);
  assert.equal(summary.izinSesi, 1);
  assert.equal(summary.sakit, 1);
  assert.equal(summary.rate, 50);
});

test('sanitizePersonForClient strips PIN hashes and default schedule matches afternoon & Lembur hours', () => {
  const person: PersonRecord = {
    id: 'g1',
    type: 'guru',
    code: '198501',
    name: 'Ust. Budi',
    gender: 'L',
    className: 'Dewan Guru',
    phone: '0812',
    photoUrl: '',
    qrValue: 'G1',
    pinHash: 'SECRET_PIN_HASH',
    pinSalt: 'SECRET_PIN_SALT',
    active: true,
    createdAt: '',
    updatedAt: '',
  };
  const safe = sanitizePersonForClient(person) as unknown as Record<string, unknown>;
  assert.equal('pinHash' in safe, false);
  assert.equal('pinSalt' in safe, false);
  assert.equal(safe.hasPin, true);

  const def = createDefaultSettings();
  assert.equal(def.checkInStart, '13:00');
  assert.equal(def.checkInLate, '13:30');
  assert.equal(def.checkOutStart, '16:45');
  assert.equal(def.lessonSessions[3].shortLabel, 'Lembur');
  assert.equal(def.lessonSessions[3].startTime, '17:00');
  assert.equal(def.lessonSessions[3].endTime, '12:00');
  assert.equal(parseLessonSession('Lembur'), 'jam_7_8');
});

test('Read-Only Sheet Sync sanitizers default safely and force sheetsAutoSync off in read_only mode', async () => {
  const {
    createDefaultSheetsPullScopes,
    sanitizeSheetsLivePullIntervalSec,
    sanitizeSheetsPullScopes,
    sanitizeSheetsSyncMode,
  } = await import('./rules');

  assert.equal(sanitizeSheetsSyncMode(undefined), 'read_only');
  assert.equal(sanitizeSheetsSyncMode('invalid'), 'read_only');
  assert.equal(sanitizeSheetsSyncMode('append_only'), 'append_only');

  assert.equal(sanitizeSheetsLivePullIntervalSec(undefined), 60);
  assert.equal(sanitizeSheetsLivePullIntervalSec(5), 15);
  assert.equal(sanitizeSheetsLivePullIntervalSec(99999), 3600);
  assert.equal(sanitizeSheetsLivePullIntervalSec(120), 120);

  const defScopes = createDefaultSheetsPullScopes();
  assert.equal(defScopes.siswa, true);
  assert.equal(defScopes.guru, true);
  assert.equal(defScopes.tendik, true);
  assert.deepEqual(sanitizeSheetsPullScopes({ siswa: true, guru: false, absensi: false }), {
    siswa: true,
    guru: false,
    tendik: true,
    absensi: false,
    izinSakit: true,
    pengguna: true,
    pengaturan: true,
  });

  const cur = createDefaultSettings();
  cur.sheetsSyncMode = 'append_only';
  cur.sheetsAutoSync = true;
  const restoredReadOnly = mergeRestoredSettings(cur, {
    sheetsSyncMode: 'read_only',
    sheetsAutoSync: true,
    sheetsLivePullEnabled: true,
    sheetsLivePullIntervalSec: 30,
  });
  assert.equal(restoredReadOnly.sheetsSyncMode, 'read_only');
  assert.equal(restoredReadOnly.sheetsAutoSync, false);
  assert.equal(restoredReadOnly.sheetsLivePullEnabled, true);
  assert.equal(restoredReadOnly.sheetsLivePullIntervalSec, 30);
});




