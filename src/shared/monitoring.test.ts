import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAutoAlphaCandidates,
  buildDailyShareSummaryText,
  buildMonthlyStudentChartData,
  buildMultiRoleTrendData,
  buildRoleComparisonData,
  buildSessionComparisonData,
  buildWatchlistEntries,
  detectActiveLessonSession,
  filterByRoleSessionAndClass,
  getMonthStartIso,
  isDateClosedForAlpha,
  normalizeCustomDateRange,
} from './monitoring';
import type { AttendanceRecord, PersonRecord } from './types';

function makePerson(partial: Partial<PersonRecord> & Pick<PersonRecord, 'id' | 'name'>): PersonRecord {
  return {
    type: 'siswa',
    code: partial.id,
    gender: 'L',
    className: 'X IPA 1',
    phone: '081234567890',
    parentName: 'Bpk. Wali',
    homeroomTeacher: 'Ust. Ahmad',
    homeroomPhone: '081298765432',
    photoUrl: '',
    qrValue: `QR-${partial.id}`,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function makeAtt(
  partial: Partial<AttendanceRecord> & Pick<AttendanceRecord, 'id' | 'personId' | 'date' | 'status'>
): AttendanceRecord {
  return {
    personType: 'siswa',
    code: partial.personId,
    name: partial.personId,
    className: 'X IPA 1',
    checkInTime: '13:10:00',
    checkOutTime: '',
    sessionSlot: 'harian',
    method: 'QR Kamera',
    note: '',
    recordedBy: 'Petugas',
    updatedAt: '2026-12-20T06:10:00.000Z',
    ...partial,
  };
}

test('isDateClosedForAlpha respects auto_after_checkout, manual_only, and weekly_batch', () => {
  assert.equal(isDateClosedForAlpha('2026-12-20', '2026-12-20', '16:44', '16:45', true, 'auto_after_checkout'), false);
  assert.equal(isDateClosedForAlpha('2026-12-20', '2026-12-20', '16:45', '16:45', true, 'auto_after_checkout'), true);
  assert.equal(isDateClosedForAlpha('2026-12-19', '2026-12-20', '08:00', '16:45', true, 'auto_after_checkout'), true);
  assert.equal(isDateClosedForAlpha('2026-12-19', '2026-12-20', '18:00', '16:45', false, 'auto_after_checkout'), false);
  assert.equal(isDateClosedForAlpha('2026-12-19', '2026-12-20', '18:00', '16:45', true, 'manual_only'), false);
  // Mon 2026-12-21 vs Sun 2026-12-20 (different ISO week)
  assert.equal(isDateClosedForAlpha('2026-12-20', '2026-12-21', '09:00', '16:45', true, 'weekly_batch'), true);
  // Tue 2026-12-22 vs Mon 2026-12-21 (same ISO week)
  assert.equal(isDateClosedForAlpha('2026-12-21', '2026-12-22', '09:00', '16:45', true, 'weekly_batch'), false);
});

test('filterByRoleSessionAndClass filters cleanly by role, session, and class', () => {
  const people = [
    makePerson({ id: 's1', name: 'Siswa Satu', type: 'siswa', className: 'X IPA 1' }),
    makePerson({ id: 's2', name: 'Siswa Dua', type: 'siswa', className: 'XI IPS 1' }),
    makePerson({ id: 'g1', name: 'Guru Satu', type: 'guru', className: 'Dewan Guru' }),
  ];
  const attendance = [
    makeAtt({ id: 'a1', personId: 's1', date: '2026-12-20', status: 'Hadir', sessionSlot: 'harian' }),
    makeAtt({ id: 'a2', personId: 's1', date: '2026-12-20', status: 'Hadir', sessionSlot: 'jam_1_2' }),
    makeAtt({ id: 'a3', personId: 'g1', date: '2026-12-20', status: 'Hadir', sessionSlot: 'harian', personType: 'guru' }),
  ];

  const onlyGuru = filterByRoleSessionAndClass(people, attendance, 'guru', 'all');
  assert.equal(onlyGuru.people.length, 1);
  assert.equal(onlyGuru.attendance.length, 1);

  const onlyJam12 = filterByRoleSessionAndClass(people, attendance, 'siswa', 'jam_1_2', 'X IPA 1');
  assert.equal(onlyJam12.people.length, 1);
  assert.equal(onlyJam12.attendance.length, 1);
  assert.equal(onlyJam12.attendance[0].id, 'a2');
});

test('buildAutoAlphaCandidates excludes anyone already having an attendance record on date', () => {
  const people = [
    makePerson({ id: 'p1', name: 'Alya' }),
    makePerson({ id: 'p2', name: 'Budi' }),
    makePerson({ id: 'p3', name: 'Citra', active: false }),
  ];
  const attendance = [
    makeAtt({ id: 'a1', personId: 'p1', date: '2026-12-20', status: 'Izin' }),
  ];
  const candidates = buildAutoAlphaCandidates(people, attendance, '2026-12-20');
  assert.deepEqual(candidates.map((p) => p.id), ['p2']);
});

test('buildWatchlistEntries flags projected Alpha after checkout on recorded dates and generates WA links', () => {
  const people = [
    makePerson({ id: 'p1', name: 'Ahmad', phone: '081111111111', homeroomPhone: '082222222222' }),
    makePerson({ id: 'p2', name: 'Siti', phone: '083333333333', homeroomPhone: '' }),
  ];
  // Two recorded effective days (Sat 19 & Sun 20, 2026); Siti attended both, Ahmad attended neither.
  const attendance = [
    makeAtt({ id: 'a1', personId: 'p2', date: '2026-12-19', status: 'Hadir' }),
    makeAtt({ id: 'a2', personId: 'p2', date: '2026-12-20', status: 'Terlambat' }),
  ];
  const entries = buildWatchlistEntries(people, attendance, {
    schoolName: 'MA BAITULHIKMAH',
    endDate: '2026-12-20',
    todayDate: '2026-12-20',
    nowHHMM: '17:00',
    checkOutStart: '16:45',
    windowDays: 7,
    alphaThreshold: 2,
    lateThreshold: 3,
    alphaMode: 'auto_after_checkout',
    effectiveDays: [0, 1, 2, 3, 4, 6], // Friday off
    calendarEvents: [],
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].personId, 'p1');
  assert.equal(entries[0].alphaProjected, 2);
  assert.equal(entries[0].alphaTotal, 2);
  assert.match(entries[0].parentWaMeUrl, /^https:\/\/wa\.me\/6281111111111\?text=/);
  assert.match(entries[0].homeroomWaMeUrl, /^https:\/\/wa\.me\/6282222222222\?text=/);
});

test('detectActiveLessonSession matches normal and overnight lesson ranges', () => {
  const sessions = [
    { id: 'jam_1_2' as const, label: 'Jam 1–2', shortLabel: 'Jam 1–2', startTime: '13:00', endTime: '14:00' },
    { id: 'jam_3_4' as const, label: 'Jam 3–4', shortLabel: 'Jam 3–4', startTime: '14:00', endTime: '15:00' },
    { id: 'jam_5_6' as const, label: 'Jam 5–6', shortLabel: 'Jam 5–6', startTime: '15:30', endTime: '16:45' },
    { id: 'jam_7_8' as const, label: 'Lembur', shortLabel: 'Lembur', startTime: '17:00', endTime: '12:00' },
  ];
  assert.equal(detectActiveLessonSession('13:30', sessions), 'jam_1_2');
  assert.equal(detectActiveLessonSession('15:15', sessions), 'harian');
  assert.equal(detectActiveLessonSession('16:00', sessions), 'jam_5_6');
  assert.equal(detectActiveLessonSession('22:00', sessions), 'jam_7_8');
  assert.equal(detectActiveLessonSession('07:30', sessions), 'jam_7_8');
});

test('buildDailyShareSummaryText formats clean shareable recap and absent list', () => {
  const text = buildDailyShareSummaryText({
    schoolName: 'MA BAITULHIKMAH',
    date: '2026-12-23',
    scopeLabel: 'Kelas X IPA 1',
    sessionLabel: 'Jam 1–2',
    total: 10,
    hadir: 7,
    terlambat: 1,
    izin: 1,
    sakit: 0,
    alpha: 0,
    belum: 1,
    absentNames: ['Budi'],
  });
  assert.match(text, /Tingkat Kehadiran: 80%/);
  assert.match(text, /- Budi/);
});

test('buildMonthlyStudentChartData groups daily attendance by month accurately', () => {
  const attendance = [
    makeAtt({ id: 'a1', personId: 'p1', date: '2026-11-10', status: 'Hadir' }),
    makeAtt({ id: 'a2', personId: 'p1', date: '2026-12-01', status: 'Terlambat' }),
    makeAtt({ id: 'a3', personId: 'p1', date: '2026-12-02', status: 'Izin' }),
    makeAtt({ id: 'a4', personId: 'p1', date: '2026-12-03', status: 'Alpha' }),
    makeAtt({ id: 'a5', personId: 'p1', date: '2026-12-04', status: 'Hadir', sessionSlot: 'jam_1_2' }),
    makeAtt({ id: 'a6', personId: 'p1', date: '2026-12-04', status: 'Izin', sessionSlot: 'jam_3_4' }),
  ];
  const months = buildMonthlyStudentChartData(attendance, '2026-12-23', 3);
  assert.equal(months.length, 3);
  assert.equal(months[1].monthKey, '2026-11');
  assert.equal(months[1].Hadir, 1);
  assert.equal(months[2].monthKey, '2026-12');
  assert.equal(months[2].Hadir, 1); // partial izin still counts as Hadir
  assert.equal(months[2].Terlambat, 1);
  assert.equal(months[2]['Izin/Sakit'], 1);
  assert.equal(months[2].Alpha, 1);
});

test('buildRoleComparisonData, buildSessionComparisonData, and buildMultiRoleTrendData compute accurate breakdowns', () => {
  const people = [
    makePerson({ id: 's1', name: 'Siswa 1', type: 'siswa', className: 'X IPA 1' }),
    makePerson({ id: 's2', name: 'Siswa 2', type: 'siswa', className: 'X IPA 1' }),
    makePerson({ id: 'g1', name: 'Guru 1', type: 'guru', className: 'Dewan Guru' }),
    makePerson({ id: 't1', name: 'Tendik 1', type: 'tendik', className: 'Staf TU / Tendik' }),
  ];
  const sessions = [
    { id: 'jam_1_2' as const, label: 'Jam 1–2', shortLabel: 'Jam 1–2', startTime: '13:00', endTime: '14:00' },
  ];
  const attendance = [
    makeAtt({ id: 'a1', personId: 's1', date: '2026-12-23', status: 'Hadir', sessionSlot: 'jam_1_2' }),
    makeAtt({ id: 'a2', personId: 'g1', date: '2026-12-23', status: 'Terlambat', sessionSlot: 'harian', personType: 'guru' }),
    makeAtt({ id: 'a3', personId: 't1', date: '2026-12-23', status: 'Hadir', sessionSlot: 'harian', personType: 'tendik' }),
  ];

  const roleComp = buildRoleComparisonData(people, attendance, '2026-12-23', 'all', 'all', sessions);
  assert.equal(roleComp.find((r) => r.key === 'siswa')?.Persentase, 50);
  assert.equal(roleComp.find((r) => r.key === 'guru')?.Persentase, 100);
  assert.equal(roleComp.find((r) => r.key === 'tendik')?.Persentase, 100);

  const sessionComp = buildSessionComparisonData(people, attendance, '2026-12-23', 'siswa', 'all', sessions);
  assert.equal(sessionComp.find((s) => s.key === 'jam_1_2')?.Hadir, 1);
  assert.equal(sessionComp.find((s) => s.key === 'harian')?.Belum, 2);

  const multiTrend = buildMultiRoleTrendData(people, attendance, '2026-12-23', '2026-12-23', 3, 'all', 'all', sessions);
  assert.equal(multiTrend.length, 3);
  assert.equal(multiTrend[2].Siswa, 50);
  assert.equal(multiTrend[2].Guru, 100);
  assert.equal(multiTrend[2].Tendik, 100);
});

test('getMonthStartIso, normalizeCustomDateRange, and custom trend windows behave accurately', () => {
  assert.equal(getMonthStartIso('2026-12-23'), '2026-12-01');

  // Auto-swaps reversed dates
  const swapped = normalizeCustomDateRange('2026-12-20', '2026-12-10', '2026-12-23', 92, '2026-12-23');
  assert.equal(swapped.startDate, '2026-12-10');
  assert.equal(swapped.endDate, '2026-12-20');
  assert.equal(swapped.spanDays, 11);
  assert.equal(swapped.clamped, false);

  // Clamps excessively long spans to maxSpanDays
  const clamped = normalizeCustomDateRange('2026-01-01', '2026-12-23', '2026-12-23', 92, '2026-12-23');
  assert.equal(clamped.spanDays, 92);
  assert.equal(clamped.clamped, true);
  assert.equal(clamped.endDate, '2026-12-23');

  // Custom range caps at today
  const capped = normalizeCustomDateRange('2026-12-15', '2026-12-30', '2026-12-23', 92, '2026-12-23');
  assert.equal(capped.endDate, '2026-12-23');
  assert.equal(capped.spanDays, 9);

  const people = [makePerson({ id: 's1', name: 'Siswa 1', type: 'siswa' })];
  const att = [makeAtt({ id: 'a1', personId: 's1', date: '2026-12-05', status: 'Hadir' })];
  const trend = buildMultiRoleTrendData(people, att, '2026-12-10', '2026-12-23', 7, 'all', 'all', undefined, '2026-12-05');
  assert.equal(trend.length, 6);
  assert.equal(trend[0].date, '2026-12-05');
  assert.equal(trend[0].Siswa, 100);
  assert.equal(trend[5].date, '2026-12-10');
});
