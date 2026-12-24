import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPeriodRecap,
  DEFAULT_EFFECTIVE_DAYS,
  formatEffectiveDaysSummary,
  getDayCalendarStatus,
  getMonthDateList,
  getWeekDatesForAnchor,
} from './calendar';
import { formatQrVoiceMessage } from '../lib/qrSound';
import type { AcademicCalendarEvent, AttendanceRecord, PersonRecord } from './types';

test('MA Baitulhikmah default effective days are Sabtu–Kamis with Jumat off', () => {
  assert.equal(formatEffectiveDaysSummary(DEFAULT_EFFECTIVE_DAYS), 'Sabtu – Kamis (Jumat Libur)');

  // 2026-12-18 is Friday (Jumat)
  const friday = getDayCalendarStatus('2026-12-18', DEFAULT_EFFECTIVE_DAYS, []);
  assert.equal(friday.isEffective, false);
  assert.equal(friday.isWeeklyOff, true);
  assert.equal(friday.shortDay, 'Jum');

  // 2026-12-19 is Saturday (Sabtu)
  const saturday = getDayCalendarStatus('2026-12-19', DEFAULT_EFFECTIVE_DAYS, []);
  assert.equal(saturday.isEffective, true);
  assert.equal(saturday.shortDay, 'Sab');

  // 2026-12-20 is Sunday (Minggu)
  const sunday = getDayCalendarStatus('2026-12-20', DEFAULT_EFFECTIVE_DAYS, []);
  assert.equal(sunday.isEffective, true);
  assert.equal(sunday.shortDay, 'Min');
});

test('calendar holiday and masuk_khusus events override routine days accurately', () => {
  const events: AcademicCalendarEvent[] = [
    {
      id: 'h1',
      title: 'Libur Semester',
      startDate: '2026-12-21',
      endDate: '2026-12-23',
      category: 'libur_madrasah',
    },
    {
      id: 'm1',
      title: 'Peringatan Hari Santri (Masuk Khusus)',
      startDate: '2026-12-18',
      endDate: '2026-12-18',
      category: 'masuk_khusus',
    },
  ];

  const holidayDay = getDayCalendarStatus('2026-12-22', DEFAULT_EFFECTIVE_DAYS, events);
  assert.equal(holidayDay.isEffective, false);
  assert.equal(holidayDay.isHoliday, true);

  const specialFriday = getDayCalendarStatus('2026-12-18', DEFAULT_EFFECTIVE_DAYS, events);
  assert.equal(specialFriday.isEffective, true);
  assert.equal(specialFriday.isSpecialIn, true);
});

test('getWeekDatesForAnchor aligns Sabtu–Jumat for MA Baitulhikmah schedule', () => {
  // 2026-12-20 is Sunday -> week must start on Saturday 2026-12-19 and end on Friday 2026-12-25
  const week = getWeekDatesForAnchor('2026-12-20', DEFAULT_EFFECTIVE_DAYS);
  assert.equal(week.length, 7);
  assert.equal(week[0], '2026-12-19');
  assert.equal(week[6], '2026-12-25');
});

test('buildPeriodRecap skips Friday and holiday dates when counting Alpha', () => {
  const person: PersonRecord = {
    id: 'p1',
    type: 'siswa',
    code: '001',
    name: 'Aisyah',
    gender: 'P',
    className: 'X IPA 1',
    phone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-S-001',
    active: true,
    createdAt: '',
    updatedAt: '',
  };
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      personId: 'p1',
      personType: 'siswa',
      code: '001',
      name: 'Aisyah',
      className: 'X IPA 1',
      date: '2026-12-19', // Saturday
      checkInTime: '06:45:00',
      checkOutTime: '',
      status: 'Hadir',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: '',
      recordedBy: 'Admin',
      updatedAt: '',
    },
  ];
  const events: AcademicCalendarEvent[] = [
    {
      id: 'h1',
      title: 'Libur Khusus',
      startDate: '2026-12-20', // Sunday
      endDate: '2026-12-20',
      category: 'libur_madrasah',
    },
  ];

  // Range: Fri 18 (off), Sat 19 (Hadir), Sun 20 (holiday), Mon 21 (Alpha)
  const recap = buildPeriodRecap({
    people: [person],
    attendance,
    leaves: [],
    dates: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21'],
    effectiveDays: DEFAULT_EFFECTIVE_DAYS,
    events,
    todayStr: '2026-12-21',
  });

  assert.equal(recap.effectiveDates.length, 2);
  assert.equal(recap.weeklyOffDates.length, 1);
  assert.equal(recap.holidayDates.length, 1);
  assert.equal(recap.rows[0].cells['2026-12-18'], 'L');
  assert.equal(recap.rows[0].cells['2026-12-19'], 'H');
  assert.equal(recap.rows[0].cells['2026-12-20'], 'L');
  assert.equal(recap.rows[0].cells['2026-12-21'], 'A');
  assert.equal(recap.rows[0].alpha, 1);
  assert.equal(recap.rows[0].rate, 50);
  assert.equal(getMonthDateList('2026-12').length, 31);
});

test('formatQrVoiceMessage replaces placeholders cleanly', () => {
  const msg = formatQrVoiceMessage(
    'Selamat datang {nama}, kelas {kelas}, status {status} sesi {sesi}.',
    { nama: 'Zaki', kelas: 'XI IPS 1', status: 'Hadir', sesi: 'Jam 1–2' }
  );
  assert.equal(msg, 'Selamat datang Zaki, kelas XI IPS 1, status Hadir sesi Jam 1–2.');
});

test('buildPeriodRecap counts partial Izin/Sakit sessions separately while keeping person present', () => {
  const person: PersonRecord = {
    id: 'p1',
    type: 'siswa',
    code: '001',
    name: 'Aisyah',
    gender: 'P',
    className: 'X IPA 1',
    phone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-S-001',
    active: true,
    createdAt: '',
    updatedAt: '',
  };
  const attendance: AttendanceRecord[] = [
    {
      id: 'a1',
      personId: 'p1',
      personType: 'siswa',
      code: '001',
      name: 'Aisyah',
      className: 'X IPA 1',
      date: '2026-12-19',
      checkInTime: '13:35:00',
      checkOutTime: '',
      status: 'Terlambat',
      method: 'QR Kamera',
      sessionSlot: 'harian',
      note: '',
      recordedBy: 'Admin',
      updatedAt: '',
    },
    {
      id: 'a2',
      personId: 'p1',
      personType: 'siswa',
      code: '001',
      name: 'Aisyah',
      className: 'X IPA 1',
      date: '2026-12-19',
      checkInTime: '',
      checkOutTime: '',
      status: 'Izin',
      method: 'Izin/Sakit',
      sessionSlot: 'jam_3_4',
      note: 'Keperluan OSIS',
      recordedBy: 'Admin',
      updatedAt: '',
    },
    {
      id: 'a3',
      personId: 'p1',
      personType: 'siswa',
      code: '001',
      name: 'Aisyah',
      className: 'X IPA 1',
      date: '2026-12-19',
      checkInTime: '',
      checkOutTime: '',
      status: 'Sakit',
      method: 'Izin/Sakit',
      sessionSlot: 'jam_7_8',
      note: 'Pusing',
      recordedBy: 'Admin',
      updatedAt: '',
    },
  ];
  const recap = buildPeriodRecap({
    people: [person],
    attendance,
    leaves: [],
    dates: ['2026-12-19'],
    effectiveDays: DEFAULT_EFFECTIVE_DAYS,
    events: [],
    todayStr: '2026-12-19',
  });
  const row = recap.rows[0];
  assert.equal(row.cells['2026-12-19'], 'T');
  assert.equal(row.totalPresent, 1);
  assert.equal(row.terlambat, 1);
  assert.equal(row.izin, 0);
  assert.equal(row.sakit, 0);
  assert.equal(row.izinSesi, 1);
  assert.equal(row.sakitSesi, 1);
  assert.equal(row.partialBadges['2026-12-19'], '+I/S');
  assert.equal(row.partialNotes['2026-12-19'].includes('Tengah'), true);
  assert.equal(row.partialNotes['2026-12-19'].includes('Akhir'), true);
});

