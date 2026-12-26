import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeScheduleImportConflicts,
  buildDailyGroupedScheduleRows,
  buildMadrasahDailyGroups,
  buildScheduleCsvContent,
  buildScheduleExportRows,
  buildScheduleTemplateRows,
  buildSubjectSummaryCsvContent,
  buildSubjectSummaryRows,
  buildSubjectTemplateRows,
  canStaffScanClassNow,
  filterTeacherSchedules,
  formatActiveDaysSummary,
  groupSchedulesByDay,
  isTeacherRequiredOnDate,
  parseDayOfWeekInput,
  parseImportedScheduleRows,
  parseImportedSubjectRows,
  parseScheduleDayExpression,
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

test('parseDayOfWeekInput and schedule Excel import/export handle Indonesian headers and validation', () => {
  assert.equal(parseDayOfWeekInput('Senin'), 1);
  assert.equal(parseDayOfWeekInput('Jumat'), 5);
  assert.equal(parseDayOfWeekInput('Minggu'), 0);
  assert.equal(parseDayOfWeekInput('Ahad'), 0);
  assert.equal(parseDayOfWeekInput(3), 3);
  assert.equal(parseDayOfWeekInput('invalid'), null);

  const exported = buildScheduleExportRows(SAMPLE_SCHEDULES);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].Hari, 'Jumat');
  assert.equal(exported[0].Nama_Guru, 'Budi Santoso');

  const tpl = buildScheduleTemplateRows('Ajay Sanjaya, S.H.I', 'X IPA 1');
  assert.equal(tpl.length, 2);

  const parsed = parseImportedScheduleRows(
    [
      {
        Nama_Guru: 'Budi Santoso',
        Hari: 'Senin',
        Jam_Mulai: 13 / 24,
        Jam_Selesai: '14.30 WIB',
        Kelas: 'X IPA 2',
        Mapel: 'Matematika',
      },
      {
        Nama_Guru: 'Tanpa Hari Valid',
        Hari: 'Libur',
        Kelas: 'X IPA 1',
      },
    ],
    [{ id: 'p-1', name: 'Budi Santoso', subject: 'MTK' }],
    [{ id: 'u-1', name: 'Budi Santoso', personId: 'p-1' }]
  );
  assert.equal(parsed.entries.length, 1);
  assert.equal(parsed.entries[0].personId, 'p-1');
  assert.equal(parsed.entries[0].userId, 'u-1');
  assert.equal(parsed.entries[0].dayOfWeek, 1);
  assert.equal(parsed.entries[0].startTime, '13:00');
  assert.equal(parsed.entries[0].endTime, '14:30');
  assert.equal(parsed.errors.length, 1);
});

test('buildSubjectSummaryRows groups subjects and buildScheduleCsvContent outputs UTF-8 BOM CSV with safe quoting', () => {
  const entries: TeacherScheduleEntry[] = [
    ...SAMPLE_SCHEDULES,
    {
      id: 'sch-2',
      userId: 'u-guru2',
      teacherName: 'Ajay Sanjaya, S.H.I',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: 'X IPA 2',
      subject: 'Matematika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'sch-3',
      userId: 'u-guru2',
      teacherName: 'Ajay Sanjaya, S.H.I',
      dayOfWeek: 3,
      startTime: '14:30',
      endTime: '16:00',
      className: 'XI IPS 1',
      subject: 'Fiqih',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const subjects = buildSubjectSummaryRows(entries);
  assert.equal(subjects.length, 2);
  const math = subjects.find((s) => s.Mata_Pelajaran === 'Matematika');
  assert.ok(math);
  assert.equal(math.Jumlah_Sesi, 2);
  assert.equal(math.Hari, 'Senin, Jumat');

  const csv = buildScheduleCsvContent(entries);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('ID,Nama_Guru,Hari,Jam_Mulai,Jam_Selesai,Kelas,Mapel,Sesi,Aktif'), true);
  // Comma inside teacher name MUST be quoted
  assert.equal(csv.includes('"Ajay Sanjaya, S.H.I"'), true);
});

test('smart day summary, expression parser, filter, day grouping, and Mata_Pelajaran import/CSV handle Informatika scenario', () => {
  const effectiveDays = [6, 0, 1, 2, 3, 4]; // Friday (5) off
  assert.equal(
    formatActiveDaysSummary([1, 2, 3, 6, 0], effectiveDays),
    'Senin – Minggu (kecuali Kamis tanpa jadwal, Jumat libur)'
  );
  assert.equal(
    formatActiveDaysSummary([1, 2, 3, 4, 6, 0], effectiveDays),
    'Senin – Minggu (Jumat libur)'
  );
  assert.deepEqual(
    parseScheduleDayExpression("Senin - Minggu kecuali kamis tidak ada jadwal dan jum'at libur", effectiveDays),
    [1, 2, 3, 6, 0]
  );

  const tpl = buildSubjectTemplateRows('Akik Hasim Fajari', 'Informatika');
  assert.equal(tpl.length, 1);
  const parsed = parseImportedSubjectRows(
    tpl as unknown as Array<Record<string, unknown>>,
    [{ id: 'g-akik', name: 'Akik Hasim Fajari', subject: 'Informatika' }],
    [],
    effectiveDays
  );
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.entries.length, 14);
  assert.equal(parsed.entries.every((e) => e.dayOfWeek !== 4 && e.dayOfWeek !== 5), true);

  const summary = buildSubjectSummaryRows(parsed.entries, effectiveDays);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].Mata_Pelajaran, 'Informatika');
  assert.equal(summary[0].Jumlah_Sesi, 14);
  assert.equal(summary[0].Guru_Pengampu, 'Akik Hasim Fajari');
  assert.equal(summary[0].Hari, 'Senin – Minggu (kecuali Kamis tanpa jadwal, Jumat libur)');

  const mapelCsv = buildSubjectSummaryCsvContent(summary);
  assert.equal(mapelCsv.startsWith('\uFEFF'), true);
  assert.equal(mapelCsv.includes('Mata_Pelajaran,Jumlah_Sesi,Guru_Pengampu,Kelas,Hari'), true);

  const filtered = filterTeacherSchedules(parsed.entries, {
    subject: 'Informatika',
    teacher: 'Akik Hasim Fajari',
    search: '12 IPS 2',
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].className, '12 IPS 2');

  const grouped = groupSchedulesByDay(parsed.entries, effectiveDays);
  assert.equal(grouped.length, 7);
  assert.equal(grouped.find((g) => g.dayOfWeek === 5)?.isHoliday, true);
  assert.equal(grouped.find((g) => g.dayOfWeek === 5)?.entries.length, 0);
  assert.equal(grouped.find((g) => g.dayOfWeek === 4)?.entries.length, 0);
});

test('buildMadrasahDailyGroups neatly aggregates subjects, sessions, classes, and teaching days', () => {
  const effectiveDays = [6, 0, 1, 2, 3, 4];
  const entries: TeacherScheduleEntry[] = [
    {
      id: 'd1',
      teacherName: 'Akik Hasim Fajari',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: '11 IPA 2',
      subject: 'Informatika',
      sessionSlot: 'jam_1_2',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'd2',
      teacherName: 'Akik Hasim Fajari',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: '11 IPA 1',
      subject: 'Informatika',
      sessionSlot: 'jam_1_2',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'd3',
      teacherName: 'Budi Santoso',
      dayOfWeek: 1,
      startTime: '14:30',
      endTime: '16:00',
      className: '12 IPS 1',
      subject: 'Matematika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const rowsMonday = buildDailyGroupedScheduleRows(entries);
  assert.equal(rowsMonday.length, 2);
  assert.equal(rowsMonday[0].subject, 'Informatika');
  assert.equal(rowsMonday[0].sessionCount, 2);
  assert.deepEqual(rowsMonday[0].classes, ['11 IPA 1', '11 IPA 2']);
  assert.deepEqual(rowsMonday[0].timeRanges, ['13:00–14:30']);
  assert.deepEqual(rowsMonday[0].sessionLabels, ['Sesi 1–2']);

  const madrasahDays = buildMadrasahDailyGroups(entries, effectiveDays);
  assert.equal(madrasahDays.length, 7);
  const monday = madrasahDays.find((d) => d.dayOfWeek === 1)!;
  assert.equal(monday.totalSessions, 3);
  assert.equal(monday.uniqueSubjects, 2);
  assert.equal(monday.uniqueTeachers, 2);
  assert.equal(monday.uniqueClasses, 3);
  assert.equal(monday.groupedRows.length, 2);
  const friday = madrasahDays.find((d) => d.dayOfWeek === 5)!;
  assert.equal(friday.isHoliday, true);
  assert.equal(friday.groupedRows.length, 0);
});

test('analyzeScheduleImportConflicts catches duplicates, teacher overlaps, class overlaps, and holiday days', () => {
  const effectiveDays = [6, 0, 1, 2, 3, 4]; // Friday (5) is holiday
  const existing: TeacherScheduleEntry[] = [
    {
      id: 'ex-1',
      teacherName: 'Akik Hasim Fajari',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: '11 IPA 1',
      subject: 'Informatika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const incoming: TeacherScheduleEntry[] = [
    // Exact duplicate (will update)
    {
      id: '',
      teacherName: 'Akik Hasim Fajari',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: '11 IPA 1',
      subject: 'Informatika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    // Teacher overlap (same teacher, different class, overlapping time)
    {
      id: '',
      teacherName: 'Akik Hasim Fajari',
      dayOfWeek: 1,
      startTime: '13:30',
      endTime: '15:00',
      className: '11 IPA 2',
      subject: 'Informatika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    // Class overlap (same class, different teacher, overlapping time)
    {
      id: '',
      teacherName: 'Budi Santoso',
      dayOfWeek: 1,
      startTime: '14:00',
      endTime: '15:30',
      className: '11 IPA 1',
      subject: 'Matematika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
    // Scheduled on Friday holiday
    {
      id: '',
      teacherName: 'Budi Santoso',
      dayOfWeek: 5,
      startTime: '08:00',
      endTime: '09:30',
      className: '12 IPS 1',
      subject: 'Matematika',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const report = analyzeScheduleImportConflicts(incoming, existing, effectiveDays, 'merge');
  assert.equal(report.updateCount, 1);
  assert.equal(report.newCount, 3);
  assert.equal(report.duplicates.length, 1);
  assert.equal(report.teacherOverlaps.length, 1);
  assert.equal(report.classOverlaps.length, 1);
  assert.equal(report.holidayWarnings.length, 1);
  assert.equal(report.totalIssues, 4);
});




