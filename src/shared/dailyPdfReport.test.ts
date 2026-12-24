import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDailyPdfFilename,
  buildDailyPdfReportModel,
  extractCityFromAddress,
} from './dailyPdfReport';
import type { AttendanceRecord, PersonRecord } from './types';

const now = '2026-12-24T08:00:00.000Z';

const people: PersonRecord[] = [
  {
    id: 's1',
    type: 'siswa',
    code: '001',
    name: 'Ahmad',
    gender: 'L',
    className: 'X IPA 1',
    phone: '081234567890',
    homeroomTeacher: 'Ust. Cecep',
    photoUrl: '',
    qrValue: 'MABH-S-001',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 's2',
    type: 'siswa',
    code: '002',
    name: 'Budi',
    gender: 'L',
    className: 'X IPA 1',
    phone: '081234567891',
    homeroomTeacher: 'Ust. Cecep',
    photoUrl: '',
    qrValue: 'MABH-S-002',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 'g1',
    type: 'guru',
    code: '1985',
    name: 'Ust. Cecep',
    gender: 'L',
    className: 'Dewan Guru',
    phone: '081395001101',
    photoUrl: '',
    qrValue: 'MABH-G-1985',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
];

const attendance: AttendanceRecord[] = [
  {
    id: 'a1',
    personId: 's1',
    personType: 'siswa',
    code: '001',
    name: 'Ahmad',
    className: 'X IPA 1',
    date: '2026-12-24',
    checkInTime: '06:50:00',
    checkOutTime: '',
    status: 'Hadir',
    method: 'QR Kamera',
    sessionSlot: 'harian',
    note: '',
    recordedBy: 'admin',
    updatedAt: now,
  },
  {
    id: 'a2',
    personId: 's2',
    personType: 'siswa',
    code: '002',
    name: 'Budi',
    className: 'X IPA 1',
    date: '2026-12-24',
    checkInTime: '07:25:00',
    checkOutTime: '',
    status: 'Terlambat',
    method: 'QR Kamera',
    sessionSlot: 'harian',
    note: 'Hujan',
    recordedBy: 'admin',
    updatedAt: now,
  },
  {
    id: 'a3',
    personId: 'g1',
    personType: 'guru',
    code: '1985',
    name: 'Ust. Cecep',
    className: 'Dewan Guru',
    date: '2026-12-24',
    checkInTime: '',
    checkOutTime: '',
    status: 'Izin',
    method: 'Izin/Sakit',
    sessionSlot: 'harian',
    note: 'Dinas luar',
    recordedBy: 'admin',
    updatedAt: now,
  },
];

test('buildDailyPdfReportModel computes accurate KPIs, role/class breakdowns, and doc id', () => {
  const model = buildDailyPdfReportModel({
    schoolName: 'MA BAITULHIKMAH',
    schoolAddress: 'Jl. Raya Salopa, Kec. Salopa, Kab. Tasikmalaya',
    date: '2026-12-24',
    people,
    attendance,
  });

  assert.equal(model.cityName, 'Salopa');
  assert.equal(model.overall.totalActive, 3);
  assert.equal(model.overall.hadir, 1);
  assert.equal(model.overall.terlambat, 1);
  assert.equal(model.overall.izin, 1);
  assert.equal(model.overall.effectivePresent, 2);
  assert.equal(model.overall.attendanceRate, 66.7);
  assert.equal(model.byRole.find((r) => r.type === 'siswa')?.totalActive, 2);
  assert.equal(model.byClass.length, 2);
  assert.equal(model.attentionTotalCount, 2);
  assert.match(model.documentId, /^ABQR-20261224-[0-9A-F]{8}$/);
});

test('extractCityFromAddress and buildDailyPdfFilename normalize strings cleanly', () => {
  assert.equal(extractCityFromAddress('Jl. Haurkuning, Kec. Salopa, Kab. Tasikmalaya'), 'Salopa');
  assert.equal(extractCityFromAddress('Jl. Ahmad Yani, Kota Bandung'), 'Bandung');
  assert.equal(extractCityFromAddress(''), 'Salopa');
  assert.equal(
    buildDailyPdfFilename('MA BAITULHIKMAH', '2026-12-24', 'X IPA 1'),
    'ringkasan_harian_ma_baitulhikmah_2026-12-24_x_ipa_1.pdf'
  );
});
