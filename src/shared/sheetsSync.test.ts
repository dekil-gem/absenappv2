import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createDefaultSettings } from './rules';
import {
  APPS_SCRIPT_MANIFEST_JSON,
  APPS_SCRIPT_VERSION,
  buildAppsScriptTemplateCode,
  buildClassRecapRows,
  buildDailyDriveArchivePayload,
  buildFullSpreadsheetPayload,
  buildScheduleSpreadsheetPayload,
  buildServiceContactRows,
  buildServiceContactSettingsRows,
  buildServiceContactsSpreadsheetPayload,
  countTotalSpreadsheetRows,
  diagnoseAppsScriptError,
  diagnoseAppsScriptUrl,
  mergeDriveArchiveEntries,
  parseServiceContactsFromSheetRows,
  parseSettingsFromSheetRows,
} from './sheetsSync';
import type { StoreData } from './types';

function makeSampleStore(): StoreData {
  return {
    people: [
      {
        id: 'p1',
        type: 'siswa',
        code: '0081112223',
        name: 'Aisyah Rahma',
        gender: 'P',
        className: 'X IPA 1',
        phone: '081234567890',
        parentName: 'H. Rahmat',
        homeroomTeacher: 'Ust. Cecep',
        homeroomPhone: '081395001101',
        photoUrl: '',
        qrValue: 'MABH-S-0081112223',
        active: true,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      },
      {
        id: 'p2',
        type: 'guru',
        code: '198501012010011001',
        name: 'Ust. Cecep Maulana',
        gender: 'L',
        className: 'Dewan Guru',
        phone: '081395001101',
        photoUrl: '',
        qrValue: 'MABH-G-198501012010011001',
        active: true,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      },
      {
        id: 'p3',
        type: 'tendik',
        code: 'TU-001',
        name: 'Bpk. Dedi Kurniawan',
        gender: 'L',
        className: 'Staf TU / Tendik',
        phone: '081395002200',
        photoUrl: '',
        qrValue: 'MABH-T-TU-001',
        active: true,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      },
    ],
    attendance: [
      {
        id: 'a1',
        personId: 'p1',
        personType: 'siswa',
        code: '0081112223',
        name: 'Aisyah Rahma',
        className: 'X IPA 1',
        date: '2026-12-20',
        checkInTime: '06:45:00',
        checkOutTime: '',
        status: 'Hadir',
        method: 'QR Kamera',
        sessionSlot: 'jam_1_2',
        subject: 'Matematika',
        note: '',
        recordedBy: 'Admin',
        updatedAt: '2026-12-20T06:45:00.000Z',
      },
    ],
    leaves: [],
    waLogs: [],
    users: [
      {
        id: 'u1',
        username: 'admin',
        name: 'Admin Utama',
        role: 'admin',
        assignedClass: '',
        phone: '081200000001',
        passwordHash: 'SECRET_HASH_MUST_NOT_LEAK',
        passwordSalt: 'SECRET_SALT_MUST_NOT_LEAK',
        active: true,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      },
    ],
    lastExcelSyncAt: '2026-12-20T06:45:00.000Z',
  };
}

test('diagnoseAppsScriptUrl catches empty, spreadsheet edit link, /dev link, and allows /exec', () => {
  assert.equal(diagnoseAppsScriptUrl('').ok, false);
  assert.equal(
    diagnoseAppsScriptUrl('https://docs.google.com/spreadsheets/d/abc123/edit').ok,
    false
  );
  assert.equal(
    diagnoseAppsScriptUrl('https://script.google.com/macros/s/AKfycb/dev').ok,
    false
  );
  assert.equal(
    diagnoseAppsScriptUrl('http://127.0.0.1:8080/exec').ok,
    false
  );
  assert.equal(
    diagnoseAppsScriptUrl('https://script.google.com/macros/s/AKfycb123/exec').ok,
    true
  );
});

test('buildFullSpreadsheetPayload includes all 11 tabs and strips secrets & password hashes', () => {
  const settings = createDefaultSettings();
  settings.waToken = 'TOP_SECRET_WA_TOKEN';
  settings.sheetsSecret = 'TOP_SECRET_SHEETS_TOKEN';

  const payload = buildFullSpreadsheetPayload(
    makeSampleStore(),
    settings,
    'Admin',
    'Uji',
    '2026-12-20',
    { preserveEmptyHistoryTabs: false }
  );
  assert.equal(payload.action, 'sync_all');
  assert.deepEqual(Object.keys(payload.tabs), [
    'Ringkasan',
    'Siswa',
    'Guru',
    'Tendik',
    'Absensi',
    'Izin_Sakit',
    'Rekap_Kelas',
    'Kalender',
    'Pengguna',
    'Log_WA',
    'Pengaturan',
  ]);
  assert.equal(payload.counts.siswa, 1);
  assert.equal(payload.counts.guru, 1);
  assert.equal(payload.counts.tendik, 1);
  assert.equal(payload.counts.absensi, 1);
  assert.equal(payload.counts.rekapKelas, 1);
  assert.equal(payload.counts.kalender, settings.calendarEvents.length);
  assert.equal(payload.counts.pengguna, 1);
  assert.equal(payload.tabs.Absensi?.[0].Sesi_Jam, 'Jam 1–2');
  assert.equal(payload.tabs.Absensi?.[0].Mapel, 'Matematika');
  assert.equal(payload.counts.pengaturan, 50);
  assert.equal(
    countTotalSpreadsheetRows(payload.counts),
    1 + 1 + 1 + 1 + 1 + 0 + 1 + settings.calendarEvents.length + 1 + 0 + 50
  );

  const safePayload = buildFullSpreadsheetPayload(
    makeSampleStore(),
    settings,
    'Admin',
    'Uji Aman',
    '2026-12-20'
  );
  assert.equal(safePayload.tabs.Absensi?.length, 1);
  assert.equal(safePayload.tabs.Izin_Sakit, undefined);
  assert.equal(safePayload.tabs.Log_WA, undefined);

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('TOP_SECRET_WA_TOKEN'), false);
  assert.equal(serialized.includes('TOP_SECRET_SHEETS_TOKEN'), false);
  assert.equal(serialized.includes('SECRET_HASH_MUST_NOT_LEAK'), false);
  assert.equal(serialized.includes('SECRET_SALT_MUST_NOT_LEAK'), false);
});

test('buildAppsScriptTemplateCode is non-destructive and supports users & settings sync', () => {
  const code = buildAppsScriptTemplateCode(true);
  assert.equal(code.includes('.clearContents('), false);
  assert.equal(code.includes('.deleteRow('), false);
  assert.equal(code.includes('.deleteRows('), false);
  assert.equal(code.includes('upsertTabRows'), true);
  assert.equal(code.includes("action === 'ping'"), true);
  assert.equal(code.includes("action === 'pull_master'"), true);
  assert.equal(code.includes("action === 'pull_users'"), true);
  assert.equal(code.includes("action === 'pull_settings'"), true);
  assert.equal(code.includes("action === 'upsert_users'"), true);
  assert.equal(code.includes("action === 'upsert_settings'"), true);
  assert.equal(code.includes('Tendik'), true);
  assert.equal(code.includes('Kalender'), true);
  assert.equal(code.includes('Sesi_Jam'), true);
  assert.equal(code.includes('Izin_Sakit'), true);
  assert.equal(code.includes('Rekap_Kelas'), true);
  assert.equal(code.includes('GANTI_DENGAN_TOKEN_RAHASIA'), true);
});

test('parseSettingsFromSheetRows restores non-secret preferences accurately', () => {
  const { patch, appliedKeys } = parseSettingsFromSheetRows([
    { Kunci: 'Nama Madrasah', Nilai: 'MA BAITULHIKMAH' },
    { Kunci: 'Mode Tema', Nilai: 'dark' },
    { Kunci: 'Gaya Tampilan', Nilai: 'soft' },
    { Kunci: 'Skala Tampilan', Nilai: '1.1' },
    { Kunci: 'Nama Suara QR', Nilai: 'Microsoft Ardi Online' },
    { Kunci: 'Nada Suara QR', Nilai: '0.65' },
    { Kunci: 'Jam Mulai Masuk', Nilai: '06:45 WIB' },
    { Kunci: 'Opasitas Latar Dasbor', Nilai: '22' },
    { Kunci: 'Token WA Tersimpan', Nilai: 'Ya (dirahasiakan)' },
  ]);
  assert.equal(patch.schoolName, 'MA BAITULHIKMAH');
  assert.equal(patch.themeMode, 'dark');
  assert.equal(patch.uiStyle, 'soft');
  assert.equal(patch.uiScale, 1.1);
  assert.equal(patch.qrVoiceName, 'Microsoft Ardi Online');
  assert.equal(patch.qrVoicePitch, 0.65);
  assert.equal(patch.checkInStart, '06:45');
  assert.equal(patch.dashboardBgOpacity, 22);
  assert.equal(appliedKeys.includes('schoolName'), true);
  assert.equal('waToken' in patch, false);
});

test('buildFullSpreadsheetPayload preserves Rekap_Kelas across multiple attendance dates', () => {
  const settings = createDefaultSettings();
  const store = makeSampleStore();
  store.attendance.push({
    ...store.attendance[0],
    id: 'a0',
    date: '2026-12-19',
    status: 'Terlambat',
    updatedAt: '2026-12-19T07:20:00.000Z',
  });
  const payload = buildFullSpreadsheetPayload(store, settings, 'Admin', 'Multi-day', '2026-12-20');
  const recap = payload.tabs.Rekap_Kelas ?? [];
  assert.equal(recap.length, 2);
  assert.equal(recap[0].Tanggal, '2026-12-20');
  assert.equal(recap[0].Hadir, 1);
  assert.equal(recap[1].Tanggal, '2026-12-19');
  assert.equal(recap[1].Terlambat, 1);
});

test('generated Apps Script upsertTabRows is strictly append-only and never modifies existing rows or settings', () => {
  const code = buildAppsScriptTemplateCode(false);
  assert.equal(code.includes("Rekap_Kelas: { primary: ['Tanggal', 'Kelas'] }"), true);
  assert.equal(code.includes("fallback: ['Kelas']"), false);
  assert.equal(code.includes("mode: 'append-only-preserve-sheet'"), true);
  assert.equal(code.includes('forceUpdate: true'), false);
  assert.equal(code.includes('.clearContents('), false);
  assert.equal(code.includes('.deleteRow('), false);
  assert.equal(code.includes('.deleteRows('), false);
  assert.equal(code.includes('skipSettings'), true);

  function createMockSheet(initialMatrix: string[][]) {
    let data = initialMatrix.map((r) => [...r]);
    const writeCalls: Array<{ row: number; col: number; numRows: number; numCols: number }> = [];
    return {
      getData: () => data,
      getWriteCalls: () => writeCalls,
      getLastRow: () => data.length,
      getDataRange: () => ({
        getDisplayValues: () => data.map((r) => [...r]),
      }),
      getRange: (row: number, col: number, numRows: number, numCols: number) => ({
        setNumberFormat: () => {},
        setFontWeight: () => {},
        setBackground: () => {},
        setFontColor: () => {},
        setValues: (vals: string[][]) => {
          writeCalls.push({ row, col, numRows, numCols });
          for (let r = 0; r < numRows; r++) {
            const tr = row - 1 + r;
            if (!data[tr]) data[tr] = [];
            for (let c = 0; c < numCols; c++) {
              data[tr][col - 1 + c] = vals[r][c];
            }
          }
        },
      }),
      setFrozenRows: () => {},
    };
  }

  const sheets = new Map<string, ReturnType<typeof createMockSheet>>();
  const mockSs = {
    getSheetByName: (name: string) => sheets.get(name) ?? null,
    insertSheet: (name: string) => {
      const sh = createMockSheet([]);
      sheets.set(name, sh);
      return sh;
    },
    getSheets: () => [],
    getName: () => 'Test',
    getUrl: () => 'https://example.com',
  };

  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => mockSs },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: () => ({ setMimeType: () => ({}) }) },
    Utilities: { formatDate: () => '2026-12-22 08:00:00' },
    console,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const upsertTabRows = (sandbox as unknown as {
    upsertTabRows: (
      ss: typeof mockSs,
      tabName: string,
      rows: Array<Record<string, string | number>>
    ) => { added: number; updated: number; preserved: number; skippedExisting?: number; total: number };
  }).upsertTabRows;

  // 1. Pengguna: existing row MUST NEVER be touched; only genuinely new row appended at row 3
  sheets.set(
    'Pengguna',
    createMockSheet([
      ['Username', 'Nama', 'Peran', 'Mapel', 'Kelas_Binaan', 'No_WA', 'Aktif', 'Diperbarui', 'Catatan_Manual'],
      ['cecep', 'Ust. Cecep', 'wali_kelas', 'Matematika', 'X IPA 1', '0899999999', 'Ya', '2026-12-21 09:00:00 WIB', 'Editan manual'],
    ])
  );
  const userStats = upsertTabRows(mockSs, 'Pengguna', [
    {
      Username: 'cecep',
      Nama: 'Ust. Cecep BARU',
      Peran: 'wali_kelas',
      Mapel: 'Fisika',
      Kelas_Binaan: 'X IPA 1',
      No_WA: '0800000000',
      Aktif: 'Ya',
      Diperbarui: '2026-12-25 08:00:00 WIB',
    },
    {
      Username: 'siti',
      Nama: 'Bu Siti',
      Peran: 'guru',
      Mapel: 'Biologi',
      Kelas_Binaan: '',
      No_WA: '0822222222',
      Aktif: 'Ya',
      Diperbarui: '2026-12-22 08:00:00 WIB',
    },
  ]);
  assert.equal(userStats.added, 1);
  assert.equal(userStats.updated, 0);
  assert.equal(userStats.preserved, 1);
  assert.equal(userStats.skippedExisting, 1);
  const userSheet = sheets.get('Pengguna')!;
  const userData = userSheet.getData();
  assert.equal(userData[1][1], 'Ust. Cecep'); // Untouched!
  assert.equal(userData[1][3], 'Matematika'); // Untouched!
  assert.equal(userData[1][5], '0899999999'); // Untouched!
  assert.equal(userData[1][8], 'Editan manual'); // Untouched!
  assert.equal(userData[2][0], 'siti'); // Appended strictly at row 3!
  // Confirm NO write ever touched row 1 or row 2!
  assert.equal(userSheet.getWriteCalls().every((wc) => wc.row >= 3), true);

  // 2. Pengaturan: existing setting value MUST NEVER be overwritten; only brand-new key appended
  sheets.set(
    'Pengaturan',
    createMockSheet([
      ['Kunci', 'Nilai'],
      ['Nama Madrasah', 'MA BAITULHIKMAH ASLI'],
      ['Jam Pulang', '16:45 WIB'],
    ])
  );
  const setStats = upsertTabRows(mockSs, 'Pengaturan', [
    { Kunci: 'Nama Madrasah', Nilai: 'NAMA DEFAULT BARU' },
    { Kunci: 'Jam Pulang', Nilai: '14:00 WIB' },
    { Kunci: 'Kunci Baru', Nilai: 'Nilai Baru' },
  ]);
  assert.equal(setStats.added, 1);
  assert.equal(setStats.updated, 0);
  const setSheet = sheets.get('Pengaturan')!;
  const setData = setSheet.getData();
  assert.equal(setData[1][1], 'MA BAITULHIKMAH ASLI');
  assert.equal(setData[2][1], '16:45 WIB');
  assert.equal(setData[3][0], 'Kunci Baru');
  assert.equal(setSheet.getWriteCalls().every((wc) => wc.row >= 4), true);

  // 3. Rekap_Kelas: previous day row stays untouched when new day arrives!
  sheets.set(
    'Rekap_Kelas',
    createMockSheet([
      ['Tanggal', 'Kelas', 'Wali_Kelas', 'WA_Wali_Kelas', 'Total_Siswa', 'Hadir', 'Terlambat', 'Pulang', 'Izin', 'Sakit', 'Belum_Absen', 'Persentase_Hadir'],
      ['2026-12-21', 'X IPA 1', 'Ust. Cecep', '0899999999', '30', '28', '1', '0', '1', '0', '0', '97%'],
    ])
  );
  const recapStats = upsertTabRows(mockSs, 'Rekap_Kelas', [
    {
      Tanggal: '2026-12-21',
      Kelas: 'X IPA 1',
      Total_Siswa: 30,
      Hadir: 0,
      Terlambat: 0,
      Pulang: 0,
      Izin: 0,
      Sakit: 0,
      Belum_Absen: 30,
      Persentase_Hadir: '0%',
    },
    {
      Tanggal: '2026-12-22',
      Kelas: 'X IPA 1',
      Wali_Kelas: 'Ust. Cecep',
      WA_Wali_Kelas: '0899999999',
      Total_Siswa: 30,
      Hadir: 25,
      Terlambat: 2,
      Pulang: 0,
      Izin: 1,
      Sakit: 1,
      Belum_Absen: 1,
      Persentase_Hadir: '90%',
    },
  ]);
  assert.equal(recapStats.added, 1);
  assert.equal(recapStats.updated, 0);
  const recapSheet = sheets.get('Rekap_Kelas')!;
  const recapData = recapSheet.getData();
  assert.equal(recapData[1][5], '28'); // NEVER zeroed out or modified!
  assert.equal(recapData[2][0], '2026-12-22');
  assert.equal(recapData[2][5], '25');
  assert.equal(recapSheet.getWriteCalls().every((wc) => wc.row >= 3), true);

  // 4. Absensi with NO incoming rows makes ZERO write calls!
  sheets.set(
    'Absensi',
    createMockSheet([
      ['ID', 'Tanggal', 'Sesi_Jam', 'NISN_NIP', 'Nama', 'Status'],
      ['att-1', '2026-12-23', 'Harian', '12345', 'Ahmad', 'Hadir'],
    ])
  );
  const noopStats = upsertTabRows(mockSs, 'Absensi', []);
  assert.equal(noopStats.added, 0);
  assert.equal(sheets.get('Absensi')!.getWriteCalls().length, 0);
});

test('buildDailyDriveArchivePayload includes all 11 tabs, strips secrets, and supports Arsip_Harian in Apps Script', () => {
  const settings = createDefaultSettings();
  settings.waToken = 'SECRET_WA';
  settings.sheetsSecret = 'SECRET_SHEETS';
  const store = makeSampleStore();
  store.attendance.push({
    ...store.attendance[0],
    id: 'a2',
    sessionSlot: 'jam_7_8',
    status: 'Izin',
    checkInTime: '',
    updatedAt: '2026-12-20T17:05:00.000Z',
  });

  const recap = buildClassRecapRows(store, '2026-12-20');
  assert.equal(recap[0].Hadir, 1);
  assert.equal(recap[0].Hadir_Efektif, 1);
  assert.equal(recap[0].Izin, 0);
  assert.equal(recap[0].Izin_Sesi, 1);
  assert.equal(recap[0].Persentase_Hadir, '100%');

  const payload = buildDailyDriveArchivePayload(store, settings, '2026-12-20', 'Admin');
  assert.equal(payload.action, 'archive_daily_drive');
  assert.equal(payload.date, '2026-12-20');
  assert.equal(payload.jsonFileName, 'backup_absensiqr_2026-12-20.json');
  assert.equal(Object.keys(payload.tabs).length, 11);
  assert.equal(payload.summary.hadirEfektif, 1);
  assert.equal(payload.summary.izinSesi, 1);

  const raw = JSON.stringify(payload);
  assert.equal(raw.includes('SECRET_WA'), false);
  assert.equal(raw.includes('SECRET_SHEETS'), false);
  assert.equal(raw.includes('SECRET_HASH_MUST_NOT_LEAK'), false);

  const merged = mergeDriveArchiveEntries(
    [{ date: '2026-12-19', fileName: 'A', spreadsheetUrl: 'https://docs.google.com/a', folderUrl: 'https://drive.google.com/f', statusLabel: 'Efektif', effectivePresent: 10, hadir: 10, terlambat: 0, pulang: 0, izin: 0, sakit: 0, izinSesi: 0, sakitSesi: 0, alphaBelum: 0, rate: '100%', settingsCount: 50, updatedAt: '' }],
    [{ date: '2026-12-20', fileName: 'B', spreadsheetUrl: 'https://docs.google.com/b', folderUrl: 'https://drive.google.com/f', statusLabel: 'Efektif', effectivePresent: 12, hadir: 11, terlambat: 1, pulang: 0, izin: 0, sakit: 0, izinSesi: 1, sakitSesi: 0, alphaBelum: 0, rate: '100%', settingsCount: 50, updatedAt: '' }]
  );
  assert.equal(merged[0].date, '2026-12-20');
  assert.equal(merged[1].date, '2026-12-19');

  const code = buildAppsScriptTemplateCode(false);
  assert.equal(code.includes('Arsip_Harian'), true);
  assert.equal(code.includes('DriveApp.getFoldersByName'), true);
  assert.equal(code.includes("action === 'archive_daily_drive'"), true);
  assert.equal(code.includes("action === 'pull_daily_archives'"), true);
  assert.equal(code.includes('.clearContents('), false);
  assert.equal(code.includes('.deleteRow('), false);
  assert.equal(code.includes('.deleteRows('), false);
  assert.equal(code.includes("'Kata_Sandi','PIN'"), true);
  assert.equal(code.includes("PIN: ['pin', 'pinabsen', 'pinlogin', 'pinmandiri']"), true);
});

test('buildAppsScriptTemplateCode with readOnly and protectFormat rejects all writes and preserves formatting', () => {
  const code = buildAppsScriptTemplateCode(false, { readOnly: true, protectFormat: true });
  assert.equal(code.includes('var READ_ONLY_MODE = true;'), true);
  assert.equal(code.includes('var PROTECT_FORMAT = true;'), true);

  let writeCalls = 0;
  let formatCalls = 0;
  const mockSheet = {
    getName: () => 'Siswa',
    getLastRow: () => 2,
    getDataRange: () => ({
      getDisplayValues: () => [
        ['NISN', 'Nama', 'JK', 'Kelas'],
        ['001', 'Aisyah', 'P', 'X IPA 1'],
      ],
    }),
    getRange: () => ({
      setNumberFormat: () => { formatCalls++; },
      setFontWeight: () => { formatCalls++; },
      setBackground: () => { formatCalls++; },
      setFontColor: () => { formatCalls++; },
      setValues: () => { writeCalls++; },
    }),
    setFrozenRows: () => { formatCalls++; },
  };
  const mockSs = {
    getSheetByName: () => mockSheet,
    insertSheet: () => mockSheet,
    getSheets: () => [mockSheet],
    getName: () => 'DB Referensi',
    getUrl: () => 'https://docs.google.com/spreadsheets/d/test',
  };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => mockSs },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (txt: string) => ({ setMimeType: () => JSON.parse(txt) }),
    },
    Utilities: { formatDate: () => '2026-12-24 09:00:00' },
    console,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);

  const api = sandbox as unknown as {
    doGet: () => Record<string, unknown>;
    doPost: (e: { postData: { contents: string } }) => Record<string, unknown>;
    upsertTabRows: (ss: typeof mockSs, tabName: string, rows: Array<Record<string, string>>) => Record<string, unknown>;
  };

  // doGet reports read-only-protected
  const getRes = api.doGet();
  assert.equal(getRes.ok, true);
  assert.equal(getRes.mode, 'read-only-protected');
  assert.equal(getRes.readOnly, true);
  assert.equal(getRes.protectFormat, true);

  // ping & pull_master stay allowed
  const pingRes = api.doPost({ postData: { contents: JSON.stringify({ action: 'ping' }) } });
  assert.equal(pingRes.ok, true);
  assert.equal(pingRes.readOnly, true);
  const pullRes = api.doPost({ postData: { contents: JSON.stringify({ action: 'pull_master' }) } });
  assert.equal(pullRes.ok, true);
  assert.equal(Array.isArray(pullRes.siswa), true);

  // All write actions MUST be blocked with blockedByReadOnly: true
  for (const action of ['sync_all', 'upsert_users', 'upsert_settings', 'archive_daily_drive']) {
    const res = api.doPost({
      postData: { contents: JSON.stringify({ action, rows: [{ Kunci: 'A', Nilai: 'B' }], tabs: { Siswa: [{ NISN: '999', Nama: 'Baru' }] } }) },
    });
    assert.equal(res.ok, false, `Expected ${action} to be rejected in read-only mode`);
    assert.equal(res.blockedByReadOnly, true, `Expected blockedByReadOnly for ${action}`);
  }
  assert.equal(writeCalls, 0);
  assert.equal(formatCalls, 0);

  // Even direct upsertTabRows with protectFormat skips all formatting calls
  api.upsertTabRows(mockSs, 'Siswa', [{ NISN: '002', Nama: 'Budi', JK: 'L', Kelas: 'X IPA 2' }]);
  assert.equal(formatCalls, 0);
  assert.equal(writeCalls, 1);
});

test('diagnoseAppsScriptError detects DriveApp permission errors and manifest declares Drive scope', () => {
  const zhDiag = diagnoseAppsScriptError(
    '你沒有呼叫「DriveApp.createFolder」的權限。必要權限：https://www.googleapis.com/auth/drive。'
  );
  assert.equal(zhDiag.code, 'DRIVE_PERMISSION_REQUIRED');
  assert.equal(zhDiag.hint.includes('otorisasiIzinDriveDanSheets'), true);

  const enDiag = diagnoseAppsScriptError('You do not have permission to call DriveApp.createFolder');
  assert.equal(enDiag.code, 'DRIVE_PERMISSION_REQUIRED');

  const manifest = JSON.parse(APPS_SCRIPT_MANIFEST_JSON) as { oauthScopes: string[] };
  assert.equal(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'), true);
  assert.equal(manifest.oauthScopes.includes('https://www.googleapis.com/auth/spreadsheets'), true);

  const code = buildAppsScriptTemplateCode(false);
  assert.equal(code.includes(APPS_SCRIPT_VERSION), true);
  assert.equal(code.includes('function otorisasiIzinDriveDanSheets()'), true);
  assert.equal(code.includes('DRIVE_PERMISSION_REQUIRED'), true);
});

test('buildScheduleSpreadsheetPayload includes Jadwal_Guru, Mata_Pelajaran, Acara_Khusus and read-only blocks upsert_schedules', () => {
  const settings = createDefaultSettings();
  const store = makeSampleStore();
  store.teacherSchedules = [
    {
      id: 'sch-1',
      teacherName: 'Ust. Cecep Maulana',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: 'X IPA 1',
      subject: 'Matematika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  store.scheduleOverrides = [
    {
      id: 'ov-1',
      date: '2026-12-28',
      type: 'acara_khusus',
      title: 'Rapat Guru',
      teacherIds: [],
      classNames: [],
      startTime: '08:00',
      endTime: '11:00',
      note: '',
      active: true,
      createdBy: 'Admin',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const payload = buildScheduleSpreadsheetPayload(store, settings, 'Admin');
  assert.equal(payload.action, 'upsert_schedules');
  assert.equal(payload.appendOnly, true);
  assert.equal(payload.preserveExisting, true);
  assert.deepEqual(Object.keys(payload.tabs), ['Jadwal_Guru', 'Mata_Pelajaran', 'Acara_Khusus']);
  assert.equal(payload.tabs.Jadwal_Guru.length, 1);
  assert.equal(payload.tabs.Mata_Pelajaran.length, 1);
  assert.equal(payload.tabs.Acara_Khusus.length, 1);

  const code = buildAppsScriptTemplateCode(false, { readOnly: true, protectFormat: true });
  assert.equal(code.includes("action === 'pull_schedules'"), true);
  assert.equal(code.includes("action === 'upsert_schedules'"), true);
  assert.equal(code.includes('scheduleTabPresent'), true);

  let writeCalls = 0;
  const mockSheet = {
    getName: () => 'Siswa',
    getLastRow: () => 1,
    getDataRange: () => ({ getDisplayValues: () => [['NISN', 'Nama']] }),
    getRange: () => ({
      setNumberFormat: () => {},
      setFontWeight: () => {},
      setBackground: () => {},
      setFontColor: () => {},
      setValues: () => { writeCalls++; },
    }),
    setFrozenRows: () => {},
  };
  const mockSs = {
    getSheetByName: (name: string) => (name === 'Siswa' ? mockSheet : null),
    insertSheet: () => mockSheet,
    getSheets: () => [mockSheet],
    getName: () => 'DB Referensi',
    getUrl: () => 'https://docs.google.com/spreadsheets/d/test',
  };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => mockSs },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (txt: string) => ({ setMimeType: () => JSON.parse(txt) }),
    },
    Utilities: { formatDate: () => '2026-12-25 09:00:00' },
    console,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Math,
    JSON,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  const api = sandbox as unknown as {
    doPost: (e: { postData: { contents: string } }) => Record<string, unknown>;
  };

  const ping = api.doPost({ postData: { contents: JSON.stringify({ action: 'ping' }) } });
  assert.equal(ping.ok, true);
  assert.equal(ping.scheduleTabPresent, false);

  const blocked = api.doPost({
    postData: { contents: JSON.stringify({ action: 'upsert_schedules', tabs: payload.tabs }) },
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blockedByReadOnly, true);
  assert.equal(writeCalls, 0);
});

test('service contacts export and parse cleanly for both Kontak_Layanan and human-readable Pengaturan rows', () => {
  const settings = createDefaultSettings();
  const rows = buildServiceContactRows(settings);
  assert.equal(rows.length, 6);
  assert.equal(rows.find((r) => r.ID === 'BPBK-X')?.Nama, 'Ajay Sanjaya, S.H.I');
  assert.equal(rows.find((r) => r.ID === 'BPBK-X')?.No_WA, '085251663662');
  assert.equal(rows.find((r) => r.ID === 'BEND-XI')?.Nama, 'Ade Rohmatul Umah');
  assert.equal(rows.find((r) => r.ID === 'BEND-XI')?.No_WA, '085294950012');

  const editedRows = rows.map((r) =>
    r.ID === 'BPBK-X' ? { ...r, No_WA: '085200000001' } : r
  );
  const parsedFromTab = parseServiceContactsFromSheetRows(editedRows as unknown as Array<Record<string, unknown>>);
  assert.equal(parsedFromTab.counselorContacts?.find((c) => c.level === 'X')?.phone, '085200000001');
  assert.equal(parsedFromTab.treasurerContacts?.find((t) => t.level === 'XII')?.phone, '085624455941');

  const settingRows = buildServiceContactSettingsRows(settings);
  const updatedSettingRows = settingRows.map((r) =>
    r.Kunci === 'Bendahara Kelas 10 WA' ? { ...r, Nilai: '082199998888' } : r
  );
  const parsedFromSettings = parseSettingsFromSheetRows(updatedSettingRows);
  const parsedTreasurers = parsedFromSettings.patch.treasurerContacts as Array<{ level: string; phone: string }>;
  assert.equal(parsedTreasurers.find((t) => t.level === 'X')?.phone, '082199998888');

  const payload = buildServiceContactsSpreadsheetPayload(settings, 'Admin');
  assert.equal(payload.action, 'upsert_service_contacts');
  assert.equal(payload.tabs.Kontak_Layanan.length, 6);
  assert.equal(payload.tabs.Pengaturan.length, 14);
});



