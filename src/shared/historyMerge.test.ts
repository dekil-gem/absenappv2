import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deduplicateClassRecapRows,
  filterEmptyHistoryTabs,
  mergeAttendanceRecords,
  mergeLeaveRecords,
  mergePeopleRecords,
  normalizeSheetDate,
  parseAttendanceRowsFromSheet,
  parseLeaveRowsFromSheet,
  resolveScanTimestamp,
  summarizeAttendanceDates,
} from './historyMerge';
import { createDefaultSettings } from './rules';
import { buildFullSpreadsheetPayload } from './sheetsSync';
import type { AttendanceRecord, LeaveRequest, PersonRecord, StoreData } from './types';

const samplePeople: PersonRecord[] = [
  {
    id: 'p-s-1',
    type: 'siswa',
    code: '0081234567',
    name: 'Ahmad Fauzi',
    gender: 'L',
    className: 'X IPA 1',
    phone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-S-0081234567',
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

test('normalizeSheetDate handles ISO, DMY, and timestamps', () => {
  assert.equal(normalizeSheetDate('2026-12-21'), '2026-12-21');
  assert.equal(normalizeSheetDate('21/12/2026'), '2026-12-21');
  assert.equal(normalizeSheetDate('5-1-2026'), '2026-01-05');
  assert.equal(normalizeSheetDate('2026-12-21 07:10:00 WIB'), '2026-12-21');
  assert.equal(normalizeSheetDate(''), '');
});

test('mergeAttendanceRecords preserves previous days and merges newer updates non-destructively', () => {
  const existing: AttendanceRecord[] = [
    {
      id: 'att-day1',
      personId: 'p-s-1',
      personType: 'siswa',
      code: '0081234567',
      name: 'Ahmad Fauzi',
      className: 'X IPA 1',
      date: '2026-12-20',
      checkInTime: '06:55:00',
      checkOutTime: '',
      status: 'Hadir',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: 'Tepat waktu',
      recordedBy: 'Petugas A',
      updatedAt: '2026-12-20T06:55:00+07:00',
    },
  ];

  const incoming: AttendanceRecord[] = [
    {
      ...existing[0],
      checkOutTime: '14:35:00',
      status: 'Pulang',
      updatedAt: '2026-12-20T14:35:00+07:00',
    },
    {
      id: 'att-day2',
      personId: 'p-s-1',
      personType: 'siswa',
      code: '0081234567',
      name: 'Ahmad Fauzi',
      className: 'X IPA 1',
      date: '2026-12-21',
      checkInTime: '07:05:00',
      checkOutTime: '',
      status: 'Hadir',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: 'Tepat waktu',
      recordedBy: 'Petugas B',
      updatedAt: '2026-12-21T07:05:00+07:00',
    },
  ];

  const res = mergeAttendanceRecords(existing, incoming);
  assert.equal(res.added, 1);
  assert.equal(res.updated, 1);
  assert.equal(res.merged.length, 2);
  assert.equal(res.merged[0].date, '2026-12-21');
  assert.equal(res.merged[1].date, '2026-12-20');
  assert.equal(res.merged[1].status, 'Pulang');
  assert.equal(res.merged[1].checkOutTime, '14:35:00');
});

test('mergeLeaveRecords keeps all dates and lets reviewed decision win over Menunggu', () => {
  const existing: LeaveRequest[] = [
    {
      id: 'lv-1',
      personId: 'p-s-1',
      code: '0081234567',
      name: 'Ahmad Fauzi',
      className: 'X IPA 1',
      type: 'Sakit',
      startDate: '2026-12-19',
      endDate: '2026-12-19',
      reason: 'Demam',
      attachmentUrl: '',
      submittedByRole: 'orang_tua',
      submittedByName: 'Wali',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: '2026-12-19T06:00:00Z',
      updatedAt: '2026-12-19T06:00:00Z',
    },
  ];
  const incoming: LeaveRequest[] = [
    {
      ...existing[0],
      status: 'Disetujui',
      reviewedBy: 'Admin',
      updatedAt: '2026-12-19T06:10:00Z',
    },
  ];
  const res = mergeLeaveRecords(existing, incoming);
  assert.equal(res.updated, 1);
  assert.equal(res.merged[0].status, 'Disetujui');
  assert.equal(res.merged[0].reviewedBy, 'Admin');
});

test('parseAttendanceRowsFromSheet and parseLeaveRowsFromSheet restore valid records', () => {
  const att = parseAttendanceRowsFromSheet(
    [
      {
        ID: 'att-sheet-1',
        Tanggal: '2026-12-18',
        Sesi_Jam: 'Harian',
        NISN_NIP: '0081234567',
        Nama: 'Ahmad Fauzi',
        Kelas: 'X IPA 1',
        Jam_Masuk: '07:01:00',
        Status: 'Hadir',
        Metode: 'QR Kamera',
      },
    ],
    samplePeople
  );
  assert.equal(att.length, 1);
  assert.equal(att[0].personId, 'p-s-1');
  assert.equal(att[0].date, '2026-12-18');

  const leaves = parseLeaveRowsFromSheet(
    [
      {
        ID: 'lv-sheet-1',
        NISN_NIP: '0081234567',
        Nama: 'Ahmad Fauzi',
        Kelas: 'X IPA 1',
        Jenis: 'Izin',
        Mulai: '18/12/2026',
        Selesai: '19/12/2026',
        Status: 'Disetujui',
      },
    ],
    samplePeople
  );
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0].startDate, '2026-12-18');
  assert.equal(leaves[0].endDate, '2026-12-19');
});

test('filterEmptyHistoryTabs and buildFullSpreadsheetPayload omit empty historical tabs', () => {
  const filtered = filterEmptyHistoryTabs({
    Siswa: [{ NISN: '1' }],
    Absensi: [],
    Izin_Sakit: [],
    Log_WA: [],
  });
  assert.ok('Siswa' in filtered);
  assert.ok(!('Absensi' in filtered));
  assert.ok(!('Izin_Sakit' in filtered));
  assert.ok(!('Log_WA' in filtered));

  const emptyStore: StoreData = {
    people: samplePeople,
    attendance: [],
    leaves: [],
    waLogs: [],
    users: [],
    lastExcelSyncAt: '',
  };
  const payload = buildFullSpreadsheetPayload(emptyStore, createDefaultSettings(), 'Test', 'Test');
  assert.ok(payload.tabs.Siswa && payload.tabs.Siswa.length === 1);
  assert.equal(payload.tabs.Absensi, undefined);
  assert.equal(payload.tabs.Izin_Sakit, undefined);
  assert.equal(payload.tabs.Log_WA, undefined);
});

test('resolveScanTimestamp preserves valid offline scan time and rejects invalid/future', () => {
  const now = new Date('2026-12-22T09:00:00+07:00');
  const yesterday = resolveScanTimestamp('2026-12-21T07:12:00+07:00', now);
  assert.equal(yesterday.toISOString(), new Date('2026-12-21T07:12:00+07:00').toISOString());

  const future = resolveScanTimestamp('2026-12-25T07:00:00+07:00', now);
  assert.equal(future.getTime(), now.getTime());

  const tooOld = resolveScanTimestamp('2025-01-01T07:00:00+07:00', now);
  assert.equal(tooOld.getTime(), now.getTime());
});

test('summarizeAttendanceDates groups and sorts descending', () => {
  const summary = summarizeAttendanceDates([
    {
      id: '1', personId: 'p1', personType: 'siswa', code: '1', name: 'A', className: 'X',
      date: '2026-12-19', checkInTime: '07:00', checkOutTime: '', status: 'Hadir',
      method: 'QR Kamera', note: '', recordedBy: 'x', updatedAt: '',
    },
    {
      id: '2', personId: 'p2', personType: 'siswa', code: '2', name: 'B', className: 'X',
      date: '2026-12-21', checkInTime: '07:20', checkOutTime: '', status: 'Terlambat',
      method: 'QR Kamera', note: '', recordedBy: 'x', updatedAt: '',
    },
  ]);
  assert.equal(summary.length, 2);
  assert.equal(summary[0].date, '2026-12-21');
  assert.equal(summary[0].terlambat, 1);
  assert.equal(summary[1].date, '2026-12-19');
  assert.equal(summary[1].hadir, 1);
});

test('mergePeopleRecords consolidates duplicates and preserves photos and newer fields', () => {
  const existing: PersonRecord[] = [
    {
      ...samplePeople[0],
      photoUrl: 'data:image/jpeg;base64,REALPHOTO',
      phone: '',
      updatedAt: '2026-12-20T08:00:00Z',
    },
    {
      ...samplePeople[0],
      id: 'p-s-dup',
      phone: '081999888777',
      parentName: 'Bpk. Fauzi',
      photoUrl: '',
      updatedAt: '2026-12-21T08:00:00Z',
    },
  ];
  const incoming: PersonRecord[] = [
    {
      ...samplePeople[0],
      id: 'p-s-sheet',
      phone: '0800000000',
      photoUrl: '',
      updatedAt: '2026-12-19T08:00:00Z',
    },
    {
      id: 'p-g-1',
      type: 'guru',
      code: '198501',
      name: 'Ust. Ahmad',
      gender: 'L',
      className: 'Dewan Guru',
      phone: '0811112222',
      photoUrl: '',
      qrValue: 'MABH-G-198501',
      active: true,
      createdAt: '2026-12-22T00:00:00Z',
      updatedAt: '2026-12-22T00:00:00Z',
    },
  ];
  const res = mergePeopleRecords(existing, incoming);
  assert.equal(res.mergedDuplicates, 1);
  assert.equal(res.added, 1);
  assert.equal(res.merged.length, 2);
  assert.equal(res.merged[0].photoUrl, 'data:image/jpeg;base64,REALPHOTO');
  assert.equal(res.merged[0].phone, '081999888777');
  assert.equal(res.merged[0].parentName, 'Bpk. Fauzi');
});

test('deduplicateClassRecapRows keeps separate dates and merges same date+class', () => {
  const rows = deduplicateClassRecapRows([
    { Tanggal: '2026-12-20', Kelas: 'X IPA 1', Wali_Kelas: '', Hadir: 0, Total_Siswa: 30 },
    { Tanggal: '2026-12-20', Kelas: 'X IPA 1', Wali_Kelas: 'Ust. Cecep', Hadir: 28, Total_Siswa: 30 },
    { Tanggal: '2026-12-21', Kelas: 'X IPA 1', Wali_Kelas: 'Ust. Cecep', Hadir: 29, Total_Siswa: 30 },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].Hadir, 28);
  assert.equal(rows[0].Wali_Kelas, 'Ust. Cecep');
  assert.equal(rows[1].Tanggal, '2026-12-21');
});

