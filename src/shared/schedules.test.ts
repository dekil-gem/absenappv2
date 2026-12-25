import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canStaffScanClassNow,
  isTeacherRequiredOnDate,
  resolveEffectiveThemeMode,
} from './schedules.ts';
import type { ScheduleOverrideEvent, TeacherScheduleEntry } from './types';

test('resolveEffectiveThemeMode handles manual, system, and scheduled day/night windows in WIB', () => {
  assert.equal(
    resolveEffectiveThemeMode({ themeMode: 'dark', themeScheduleMode: 'manual', systemPrefersDark: false }),
    'dark'
  );
  assert.equal(
    resolveEffectiveThemeMode({ themeMode: 'light', themeScheduleMode: 'system', systemPrefersDark: true }),
    'dark'
  );
  // 2026-12-25T02:00:00Z = 09:00 WIB -> daytime light
  assert.equal(
    resolveEffectiveThemeMode({
      themeMode: 'dark',
      themeScheduleMode: 'schedule',
      themeDayStart: '06:00',
      themeNightStart: '18:00',
      timeZone: 'Asia/Jakarta',
      now: new Date('2026-12-25T02:00:00.000Z'),
    }),
    'light'
  );
  // 2026-12-25T13:00:00Z = 20:00 WIB -> nighttime dark
  assert.equal(
    resolveEffectiveThemeMode({
      themeMode: 'light',
      themeScheduleMode: 'schedule',
      themeDayStart: '06:00',
      themeNightStart: '18:00',
      timeZone: 'Asia/Jakarta',
      now: new Date('2026-12-25T13:00:00.000Z'),
    }),
    'dark'
  );
});

const SAMPLE_SCHEDULES: TeacherScheduleEntry[] = [
  {
    id: 'sch-1',
    userId: 'u-guru1',
    teacherName: 'Budi Santoso',
    dayOfWeek: 5, // Friday (2026-12-25 is Friday!)
    startTime: '07:00',
    endTime: '09:00',
    className: 'X IPA 1',
    subject: 'Matematika',
    active: true,
    createdAt: '',
    updatedAt: '',
  },
];

test('isTeacherRequiredOnDate respects teacher weekly days and admin special overrides', () => {
  const fridayCheck = isTeacherRequiredOnDate({
    teacher: { userId: 'u-guru1', name: 'Budi Santoso' },
    dateStr: '2026-12-25',
    schedules: SAMPLE_SCHEDULES,
    overrides: [],
  });
  assert.equal(fridayCheck.required, true);

  const saturdayCheck = isTeacherRequiredOnDate({
    teacher: { userId: 'u-guru1', name: 'Budi Santoso' },
    dateStr: '2026-12-26',
    schedules: SAMPLE_SCHEDULES,
    overrides: [],
  });
  assert.equal(saturdayCheck.required, false);

  const mandatoryOverride: ScheduleOverrideEvent[] = [
    {
      id: 'ov-1',
      date: '2026-12-26',
      type: 'wajib_hadir_semua',
      title: 'Rapat Kerja Madrasah',
      teacherIds: [],
      classNames: [],
      startTime: '08:00',
      endTime: '12:00',
      note: '',
      active: true,
      createdBy: 'Admin',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const withOverride = isTeacherRequiredOnDate({
    teacher: { userId: 'u-guru1', name: 'Budi Santoso' },
    dateStr: '2026-12-26',
    schedules: SAMPLE_SCHEDULES,
    overrides: mandatoryOverride,
  });
  assert.equal(withOverride.required, true);
});

test('canStaffScanClassNow restricts teachers to scheduled class/time unless unrestrictedOfficer or Admin or override', () => {
  const teacher = { userId: 'u-guru1', name: 'Budi Santoso' };

  // Inside schedule
  assert.equal(
    canStaffScanClassNow({
      role: 'petugas',
      teacher,
      targetClassName: 'X IPA 1',
      targetPersonType: 'siswa',
      dateStr: '2026-12-25',
      timeHHmm: '07:30',
      schedules: SAMPLE_SCHEDULES,
      overrides: [],
    }).allowed,
    true
  );

  // Wrong class
  assert.equal(
    canStaffScanClassNow({
      role: 'petugas',
      teacher,
      targetClassName: 'XI IPS 2',
      targetPersonType: 'siswa',
      dateStr: '2026-12-25',
      timeHHmm: '07:30',
      schedules: SAMPLE_SCHEDULES,
      overrides: [],
    }).allowed,
    false
  );

  // Wrong time
  assert.equal(
    canStaffScanClassNow({
      role: 'petugas',
      teacher,
      targetClassName: 'X IPA 1',
      targetPersonType: 'siswa',
      dateStr: '2026-12-25',
      timeHHmm: '14:00',
      schedules: SAMPLE_SCHEDULES,
      overrides: [],
    }).allowed,
    false
  );

  // Special unrestricted officer can scan any class anytime
  assert.equal(
    canStaffScanClassNow({
      role: 'petugas',
      unrestrictedOfficer: true,
      teacher,
      targetClassName: 'XII IPA 3',
      targetPersonType: 'siswa',
      dateStr: '2026-12-25',
      timeHHmm: '14:00',
      schedules: SAMPLE_SCHEDULES,
      overrides: [],
    }).allowed,
    true
  );
});
