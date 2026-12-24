import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyMultiTabWorkbookData } from './monthlyExcel';
import type { AttendanceRecord, PersonRecord } from './types';

function makePerson(overrides: Partial<PersonRecord> & Pick<PersonRecord, 'id' | 'type' | 'code' | 'name' | 'className'>): PersonRecord {
  return {
    gender: 'L',
    phone: '08123456789',
    photoUrl: '',
    qrValue: `QR-${overrides.code}`,
    active: true,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

test('buildMonthlyMultiTabWorkbookData creates complete tabs for Siswa, Guru, Tendik, Rekap Per Kelas, and calendar', () => {
  const people: PersonRecord[] = [
    makePerson({ id: 's1', type: 'siswa', code: '001', name: 'Aisyah', gender: 'P', className: 'X IPA 1', homeroomTeacher: 'Ust. Cecep', homeroomPhone: '081300001' }),
    makePerson({ id: 's2', type: 'siswa', code: '002', name: 'Budi', gender: 'L', className: 'XI IPS 1', homeroomTeacher: 'Bu Siti', homeroomPhone: '081300002' }),
    makePerson({ id: 'g1', type: 'guru', code: '198501', name: 'Ust. Cecep', gender: 'L', className: 'Dewan Guru', subject: 'Matematika' }),
    makePerson({ id: 't1', type: 'tendik', code: 'TU-01', name: 'Bpk. Dedi', gender: 'L', className: 'Staf TU / Tendik' }),
  ];
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      personId: 's1',
      personType: 'siswa',
      code: '001',
      name: 'Aisyah',
      className: 'X IPA 1',
      date: '2026-12-23',
      checkInTime: '13:02:00',
      checkOutTime: '',
      status: 'Hadir',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: '',
      recordedBy: 'Admin',
      updatedAt: '2026-12-23T06:02:00.000Z',
    },
    {
      id: 'a2',
      personId: 'g1',
      personType: 'guru',
      code: '198501',
      name: 'Ust. Cecep',
      className: 'Dewan Guru',
      date: '2026-12-23',
      checkInTime: '13:15:00',
      checkOutTime: '',
      status: 'Terlambat',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: '',
      recordedBy: 'Admin',
      updatedAt: '2026-12-23T06:15:00.000Z',
    },
  ];

  const out = buildMonthlyMultiTabWorkbookData({
    people,
    attendance,
    yearMonth: '2026-12',
    schoolName: 'MA BAITULHIKMAH',
    academicYear: '2026/2027',
    todayStr: '2026-12-24',
    sourceLabel: 'Read-Only Sheet Sync (db_absenqr)',
  });

  assert.equal(out.filename, 'rekap_bulanan_lengkap_2026-12.xlsx');
  assert.equal(out.counts.siswa, 2);
  assert.equal(out.counts.guru, 1);
  assert.equal(out.counts.tendik, 1);
  assert.equal(out.counts.classes, 2);
  assert.deepEqual(
    out.sheets.map((s) => s.name),
    [
      'Ringkasan_Bulanan',
      'Rekap_Per_Kelas',
      'Rekap_Siswa',
      'Matriks_Siswa',
      'Rekap_Guru',
      'Matriks_Guru',
      'Rekap_Tendik',
      'Hari_Kalender',
    ]
  );

  // Verify Excel sheet names stay <= 31 chars
  assert.equal(out.sheets.every((s) => s.name.length <= 31), true);

  // Verify Rekap_Per_Kelas includes both classes, subtotal siswa, Dewan Guru, Tendik, and total
  const classTab = out.sheets.find((s) => s.name === 'Rekap_Per_Kelas')!;
  const classLabels = classTab.rows.map((r) => String(r[1] ?? ''));
  assert.equal(classLabels.includes('X IPA 1'), true);
  assert.equal(classLabels.includes('XI IPS 1'), true);
  assert.equal(classLabels.includes('SUBTOTAL SISWA'), true);
  assert.equal(classLabels.includes('Dewan Guru'), true);
  assert.equal(classLabels.includes('Staf TU / Tendik'), true);
  assert.equal(classLabels.includes('TOTAL KESELURUHAN MADRASAH'), true);

  // Verify Aisyah row shows 1 Hadir/Pulang in Rekap_Siswa
  const siswaTab = out.sheets.find((s) => s.name === 'Rekap_Siswa')!;
  const aisyahRow = siswaTab.rows.find((r) => r[2] === 'Aisyah')!;
  assert.equal(aisyahRow[6], 1); // Hadir/Pulang
  assert.equal(aisyahRow[8], 1); // Hadir Efektif

  // Verify Ust. Cecep row shows 1 Terlambat in Rekap_Guru
  const guruTab = out.sheets.find((s) => s.name === 'Rekap_Guru')!;
  const cecepRow = guruTab.rows.find((r) => r[2] === 'Ust. Cecep')!;
  assert.equal(cecepRow[7], 1); // Terlambat
  assert.equal(cecepRow[8], 1); // Hadir Efektif
});

test('buildMonthlyMultiTabWorkbookData scopes properly when restrictedClass is provided for Wali Kelas', () => {
  const people: PersonRecord[] = [
    makePerson({ id: 's1', type: 'siswa', code: '001', name: 'Aisyah', className: 'X IPA 1' }),
    makePerson({ id: 's2', type: 'siswa', code: '002', name: 'Budi', className: 'XI IPS 1' }),
    makePerson({ id: 'g1', type: 'guru', code: '198501', name: 'Ust. Cecep', className: 'Dewan Guru' }),
  ];

  const out = buildMonthlyMultiTabWorkbookData({
    people,
    attendance: [],
    yearMonth: '2026-12',
    schoolName: 'MA BAITULHIKMAH',
    academicYear: '2026/2027',
    todayStr: '2026-12-24',
    restrictedClass: 'X IPA 1',
  });

  assert.equal(out.counts.siswa, 1);
  assert.equal(out.counts.guru, 0);
  assert.equal(out.counts.tendik, 0);
  assert.equal(out.counts.classes, 1);
  assert.equal(out.sheets.some((s) => s.name === 'Rekap_Guru'), false);
  assert.equal(out.sheets.some((s) => s.name === 'Rekap_Siswa'), true);
  assert.equal(out.filename, 'rekap_bulanan_lengkap_2026-12_x_ipa_1.xlsx');
});
