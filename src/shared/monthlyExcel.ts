import {
  buildPeriodRecap,
  formatEffectiveDaysSummary,
  formatIndoMonth,
  getMonthDateList,
  type PeriodRecapResult,
  type PeriodRecapRow,
} from './calendar';
import { getLessonSessionLabel, isNonStudentUnit } from './rules';
import type {
  AcademicCalendarEvent,
  AttendanceRecord,
  DayOfWeek,
  LeaveRequest,
  LessonSessionId,
  PersonRecord,
} from './types';

export interface WorkbookSheetData {
  name: string;
  rows: Array<Array<string | number>>;
}

export interface MonthlyMultiTabInput {
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  leaves?: LeaveRequest[];
  yearMonth: string;
  schoolName: string;
  foundationName?: string;
  npsn?: string;
  academicYear: string;
  effectiveDays?: DayOfWeek[];
  events?: AcademicCalendarEvent[];
  sessionFilter?: 'all' | LessonSessionId;
  todayStr: string;
  restrictedClass?: string;
  sourceLabel?: string;
}

export interface MonthlyMultiTabOutput {
  yearMonth: string;
  monthLabel: string;
  filename: string;
  counts: {
    siswa: number;
    guru: number;
    tendik: number;
    classes: number;
    effectiveDays: number;
    elapsedEffectiveDays: number;
    holidayDays: number;
  };
  sheets: WorkbookSheetData[];
}

function sanitizeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet';
}

function sanitizeFileSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function resolveSessionLabel(sessionFilter: 'all' | LessonSessionId): string {
  return sessionFilter === 'all' ? 'Semua Sesi' : getLessonSessionLabel(sessionFilter);
}

function buildPersonSummaryRows(params: {
  title: string;
  metaLines: string[];
  codeHeader: string;
  extraHeader: string;
  getExtraValue: (p: PersonRecord) => string;
  recap: PeriodRecapResult;
}): Array<Array<string | number>> {
  const { title, metaLines, codeHeader, extraHeader, getExtraValue, recap } = params;
  const rows: Array<Array<string | number>> = [
    [title],
    ...metaLines.map((line) => [line]),
    [],
    [
      'No',
      codeHeader,
      'Nama Lengkap',
      'JK',
      'Kelas / Unit',
      extraHeader,
      'Hadir/Pulang',
      'Terlambat',
      'Hadir Efektif',
      'Izin Penuh',
      'Sakit Penuh',
      'Izin Sesi (+I)',
      'Sakit Sesi (+S)',
      'Alpha',
      'Hari Efektif Berjalan',
      'Persentase (%)',
    ],
  ];

  for (const r of recap.rows) {
    rows.push([
      r.no,
      r.person.code,
      r.person.name,
      r.person.gender,
      r.person.className,
      getExtraValue(r.person),
      r.hadir + r.pulang,
      r.terlambat,
      r.totalPresent,
      r.izin,
      r.sakit,
      r.izinSesi,
      r.sakitSesi,
      r.alpha,
      r.effectiveTotal,
      r.rate,
    ]);
  }

  rows.push([
    '',
    '',
    `TOTAL / RATA-RATA (${recap.rows.length} orang)`,
    '',
    '',
    '',
    recap.totals.hadir + recap.totals.pulang,
    recap.totals.terlambat,
    recap.totals.hadir + recap.totals.pulang + recap.totals.terlambat,
    recap.totals.izin,
    recap.totals.sakit,
    recap.totals.izinSesi,
    recap.totals.sakitSesi,
    recap.totals.alpha,
    recap.elapsedEffectiveDates.length,
    recap.totals.avgRate,
  ]);
  rows.push([]);
  rows.push([
    'Aturan: Hadir Efektif = H + P + T (termasuk bila ada Izin +I atau Sakit +S pada sebagian sesi). I/S Penuh hanya bila tidak hadir sama sekali pada hari tersebut.',
  ]);
  return rows;
}

function buildPersonMatrixRows(params: {
  title: string;
  metaLine: string;
  codeHeader: string;
  recap: PeriodRecapResult;
}): Array<Array<string | number>> {
  const { title, metaLine, codeHeader, recap } = params;
  const rows: Array<Array<string | number>> = [
    [title],
    [metaLine],
    [],
    [
      'No',
      codeHeader,
      'Nama Lengkap',
      'Kelas / Unit',
      ...recap.dayStatuses.map((ds) => `${Number(ds.date.slice(8))} (${ds.shortDay})`),
      'H/P/T',
      'I/S',
      'I/S Sesi',
      'A',
      '%',
    ],
  ];

  for (const r of recap.rows) {
    rows.push([
      r.no,
      r.person.code,
      r.person.name,
      r.person.className,
      ...recap.dayStatuses.map((ds) => `${r.cells[ds.date] ?? '·'}${r.partialBadges[ds.date] ?? ''}`),
      r.totalPresent,
      r.izin + r.sakit,
      r.izinSesi + r.sakitSesi,
      r.alpha,
      r.rate,
    ]);
  }
  rows.push([]);
  rows.push([
    'Legenda: H=Hadir · T=Terlambat · P=Pulang · I=Izin Penuh · S=Sakit Penuh · +I/+S=Izin/Sakit Sebagian Sesi · A=Alpha · L=Libur · ·=Belum Berjalan',
  ]);
  return rows;
}

function aggregateGroupRow(rows: PeriodRecapRow[]): {
  count: number;
  hadirPulang: number;
  terlambat: number;
  totalPresent: number;
  izin: number;
  sakit: number;
  izinSesi: number;
  sakitSesi: number;
  alpha: number;
  avgRate: number;
} {
  let hadirPulang = 0;
  let terlambat = 0;
  let totalPresent = 0;
  let izin = 0;
  let sakit = 0;
  let izinSesi = 0;
  let sakitSesi = 0;
  let alpha = 0;
  let denom = 0;

  for (const r of rows) {
    hadirPulang += r.hadir + r.pulang;
    terlambat += r.terlambat;
    totalPresent += r.totalPresent;
    izin += r.izin;
    sakit += r.sakit;
    izinSesi += r.izinSesi;
    sakitSesi += r.sakitSesi;
    alpha += r.alpha;
    denom += r.effectiveTotal;
  }

  return {
    count: rows.length,
    hadirPulang,
    terlambat,
    totalPresent,
    izin,
    sakit,
    izinSesi,
    sakitSesi,
    alpha,
    avgRate: denom > 0 ? Math.min(100, Math.round((totalPresent / denom) * 100)) : 0,
  };
}

function sortClassNames(names: string[]): string[] {
  const rank = (name: string) => {
    const n = name.trim().toUpperCase();
    if (/^(X|10)\b/.test(n) && !/^(XI|XII)\b/.test(n)) return 10;
    if (/^(XI|11)\b/.test(n) && !/^XII\b/.test(n)) return 11;
    if (/^(XII|12)\b/.test(n)) return 12;
    return 99;
  };
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'id'));
}

export function buildMonthlyMultiTabWorkbookData(input: MonthlyMultiTabInput): MonthlyMultiTabOutput {
  const {
    people,
    attendance,
    leaves = [],
    yearMonth,
    schoolName,
    foundationName,
    npsn,
    academicYear,
    effectiveDays,
    events,
    sessionFilter = 'all',
    todayStr,
    restrictedClass,
    sourceLabel,
  } = input;

  const dates = getMonthDateList(yearMonth);
  const monthLabel = formatIndoMonth(yearMonth);
  const effSummary = formatEffectiveDaysSummary(effectiveDays);
  const sessionLabel = resolveSessionLabel(sessionFilter);
  const activePeople = people.filter((p) => p.active);

  const students = activePeople
    .filter((p) => p.type === 'siswa' && (!restrictedClass || p.className === restrictedClass))
    .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id'));
  const teachers = restrictedClass
    ? []
    : activePeople
        .filter((p) => p.type === 'guru')
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const tendik = restrictedClass
    ? []
    : activePeople
        .filter((p) => p.type === 'tendik')
        .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const studentRecap = buildPeriodRecap({
    people: students,
    attendance,
    leaves,
    dates,
    effectiveDays,
    events,
    sessionFilter,
    todayStr,
  });
  const teacherRecap = buildPeriodRecap({
    people: teachers,
    attendance,
    leaves,
    dates,
    effectiveDays,
    events,
    sessionFilter,
    todayStr,
  });
  const tendikRecap = buildPeriodRecap({
    people: tendik,
    attendance,
    leaves,
    dates,
    effectiveDays,
    events,
    sessionFilter,
    todayStr,
  });

  // Group student rows by class
  const classBuckets = new Map<string, PeriodRecapRow[]>();
  for (const row of studentRecap.rows) {
    const cls = row.person.className && !isNonStudentUnit(row.person.className)
      ? row.person.className
      : 'Belum Ada Kelas';
    const list = classBuckets.get(cls);
    if (list) list.push(row);
    else classBuckets.set(cls, [row]);
  }
  const sortedClasses = sortClassNames(Array.from(classBuckets.keys()));

  const classRecapRows: Array<Array<string | number>> = [
    [`REKAPITULASI KEHADIRAN BULANAN PER KELAS — ${monthLabel.toUpperCase()}`],
    [schoolName],
    [`Sesi: ${sessionLabel} | TA ${academicYear} | Hari Masuk Efektif: ${effSummary}`],
    [`Total Hari Efektif: ${studentRecap.effectiveDates.length} hari (Berjalan s.d. ${todayStr}: ${studentRecap.elapsedEffectiveDates.length} hari) | Libur Kalender: ${studentRecap.holidayDates.length} hari`],
    [],
    [
      'No',
      'Kelas / Unit',
      'Wali Kelas',
      'No. WA Wali Kelas',
      'Jumlah Personel',
      'Hari Efektif Berjalan',
      'Hadir/Pulang',
      'Terlambat',
      'Hadir Efektif',
      'Izin Penuh',
      'Sakit Penuh',
      'Izin Sesi (+I)',
      'Sakit Sesi (+S)',
      'Alpha',
      'Persentase (%)',
    ],
  ];

  sortedClasses.forEach((cls, idx) => {
    const groupRows = classBuckets.get(cls) ?? [];
    const agg = aggregateGroupRow(groupRows);
    const homeroomTeacher = groupRows.find((r) => r.person.homeroomTeacher)?.person.homeroomTeacher ?? '—';
    const homeroomPhone = groupRows.find((r) => r.person.homeroomPhone)?.person.homeroomPhone ?? '—';
    classRecapRows.push([
      idx + 1,
      cls,
      homeroomTeacher,
      homeroomPhone,
      agg.count,
      studentRecap.elapsedEffectiveDates.length,
      agg.hadirPulang,
      agg.terlambat,
      agg.totalPresent,
      agg.izin,
      agg.sakit,
      agg.izinSesi,
      agg.sakitSesi,
      agg.alpha,
      agg.avgRate,
    ]);
  });

  if (sortedClasses.length > 0) {
    const stuTotal = aggregateGroupRow(studentRecap.rows);
    classRecapRows.push([
      '',
      'SUBTOTAL SISWA',
      '',
      '',
      stuTotal.count,
      studentRecap.elapsedEffectiveDates.length,
      stuTotal.hadirPulang,
      stuTotal.terlambat,
      stuTotal.totalPresent,
      stuTotal.izin,
      stuTotal.sakit,
      stuTotal.izinSesi,
      stuTotal.sakitSesi,
      stuTotal.alpha,
      stuTotal.avgRate,
    ]);
  }

  if (!restrictedClass) {
    const guruAgg = aggregateGroupRow(teacherRecap.rows);
    const tendikAgg = aggregateGroupRow(tendikRecap.rows);
    classRecapRows.push([
      sortedClasses.length + 1,
      'Dewan Guru',
      '—',
      '—',
      guruAgg.count,
      teacherRecap.elapsedEffectiveDates.length,
      guruAgg.hadirPulang,
      guruAgg.terlambat,
      guruAgg.totalPresent,
      guruAgg.izin,
      guruAgg.sakit,
      guruAgg.izinSesi,
      guruAgg.sakitSesi,
      guruAgg.alpha,
      guruAgg.avgRate,
    ]);
    classRecapRows.push([
      sortedClasses.length + 2,
      'Staf TU / Tendik',
      '—',
      '—',
      tendikAgg.count,
      tendikRecap.elapsedEffectiveDates.length,
      tendikAgg.hadirPulang,
      tendikAgg.terlambat,
      tendikAgg.totalPresent,
      tendikAgg.izin,
      tendikAgg.sakit,
      tendikAgg.izinSesi,
      tendikAgg.sakitSesi,
      tendikAgg.alpha,
      tendikAgg.avgRate,
    ]);

    const grandAgg = aggregateGroupRow([
      ...studentRecap.rows,
      ...teacherRecap.rows,
      ...tendikRecap.rows,
    ]);
    classRecapRows.push([
      '',
      'TOTAL KESELURUHAN MADRASAH',
      '',
      '',
      grandAgg.count,
      studentRecap.elapsedEffectiveDates.length,
      grandAgg.hadirPulang,
      grandAgg.terlambat,
      grandAgg.totalPresent,
      grandAgg.izin,
      grandAgg.sakit,
      grandAgg.izinSesi,
      grandAgg.sakitSesi,
      grandAgg.alpha,
      grandAgg.avgRate,
    ]);
  }

  const stuAgg = aggregateGroupRow(studentRecap.rows);
  const guruAgg = aggregateGroupRow(teacherRecap.rows);
  const tendikAgg = aggregateGroupRow(tendikRecap.rows);
  const grandAgg = aggregateGroupRow([
    ...studentRecap.rows,
    ...teacherRecap.rows,
    ...tendikRecap.rows,
  ]);

  const overviewRows: Array<Array<string | number>> = [
    ['REKAPITULASI KEHADIRAN BULANAN LENGKAP (MULTI-TAB)'],
    [schoolName],
    ...(foundationName ? [[foundationName]] : []),
    [`Tahun Ajaran: ${academicYear}${npsn ? ` | NPSN: ${npsn}` : ''}`],
    [`Periode Bulan: ${monthLabel} (${yearMonth})`],
    [`Filter Sesi: ${sessionLabel}${restrictedClass ? ` | Kelas: ${restrictedClass}` : ' | Cakupan: Seluruh Madrasah'}`],
    [`Hari Masuk Efektif: ${effSummary} | Libur Kalender: ${studentRecap.holidayDates.length} hari | Libur Mingguan: ${studentRecap.weeklyOffDates.length} hari`],
    [`Total Hari Efektif Bulan Ini: ${studentRecap.effectiveDates.length} | Sudah Berjalan s.d. ${todayStr}: ${studentRecap.elapsedEffectiveDates.length}`],
    ...(sourceLabel ? [[`Sumber Sinkronisasi: ${sourceLabel}`]] : []),
    [],
    ['Kategori', 'Jumlah Aktif', 'Hadir/Pulang', 'Terlambat', 'Hadir Efektif', 'Izin Penuh', 'Sakit Penuh', 'Izin Sesi (+I)', 'Sakit Sesi (+S)', 'Alpha', 'Persentase (%)'],
    ['Siswa', stuAgg.count, stuAgg.hadirPulang, stuAgg.terlambat, stuAgg.totalPresent, stuAgg.izin, stuAgg.sakit, stuAgg.izinSesi, stuAgg.sakitSesi, stuAgg.alpha, stuAgg.avgRate],
    ...(!restrictedClass
      ? [
          ['Guru', guruAgg.count, guruAgg.hadirPulang, guruAgg.terlambat, guruAgg.totalPresent, guruAgg.izin, guruAgg.sakit, guruAgg.izinSesi, guruAgg.sakitSesi, guruAgg.alpha, guruAgg.avgRate],
          ['Tendik / Staf TU', tendikAgg.count, tendikAgg.hadirPulang, tendikAgg.terlambat, tendikAgg.totalPresent, tendikAgg.izin, tendikAgg.sakit, tendikAgg.izinSesi, tendikAgg.sakitSesi, tendikAgg.alpha, tendikAgg.avgRate],
          ['TOTAL KESELURUHAN', grandAgg.count, grandAgg.hadirPulang, grandAgg.terlambat, grandAgg.totalPresent, grandAgg.izin, grandAgg.sakit, grandAgg.izinSesi, grandAgg.sakitSesi, grandAgg.alpha, grandAgg.avgRate],
        ]
      : []),
    [],
    ['DAFTAR TAB DALAM BERKAS EXCEL INI'],
    ['1. Ringkasan_Bulanan', 'Identitas madrasah, parameter periode, & ringkasan KPI per kategori'],
    ['2. Rekap_Per_Kelas', 'Rekapitulasi bulanan per kelas (wali kelas, hadir, izin, sakit, alpha, %)'],
    ['3. Rekap_Siswa', 'Rekapitulasi kehadiran seluruh siswa aktif'],
    ['4. Matriks_Siswa', 'Matriks status harian tanggal 1–31 untuk seluruh siswa aktif'],
    ...(!restrictedClass
      ? [
          ['5. Rekap_Guru', 'Rekapitulasi kehadiran seluruh dewan guru aktif'],
          ['6. Matriks_Guru', 'Matriks status harian tanggal 1–31 untuk seluruh dewan guru aktif'],
          ['7. Rekap_Tendik', 'Rekapitulasi kehadiran staf TU & tenaga kependidikan aktif'],
          ['8. Hari_Kalender', 'Daftar status hari efektif, libur mingguan & kalender akademik'],
        ]
      : [['5. Hari_Kalender', 'Daftar status hari efektif, libur mingguan & kalender akademik']]),
    [],
    ['Legenda Kode: H=Hadir, T=Terlambat, P=Pulang, I=Izin Penuh, S=Sakit Penuh, +I/+S=Izin/Sakit Sesi, A=Alpha, L=Libur, ·=Belum Berjalan'],
  ];

  const metaLinesCommon = [
    schoolName,
    `Bulan: ${monthLabel} | Sesi: ${sessionLabel} | TA ${academicYear}`,
    `Hari Efektif Berjalan: ${studentRecap.elapsedEffectiveDates.length} dari ${studentRecap.effectiveDates.length} hari (${effSummary})`,
  ];

  const studentSummaryRows = buildPersonSummaryRows({
    title: `REKAPITULASI KEHADIRAN SISWA — ${monthLabel.toUpperCase()}`,
    metaLines: metaLinesCommon,
    codeHeader: 'NISN',
    extraHeader: 'Wali Kelas',
    getExtraValue: (p) => p.homeroomTeacher || '—',
    recap: studentRecap,
  });
  const studentMatrixRows = buildPersonMatrixRows({
    title: `MATRIKS TANGGAL KEHADIRAN SISWA — ${monthLabel.toUpperCase()}`,
    metaLine: `${schoolName} | Sesi: ${sessionLabel} | TA ${academicYear}`,
    codeHeader: 'NISN',
    recap: studentRecap,
  });

  const calendarRows: Array<Array<string | number>> = [
    [`KALENDER HARI EFEKTIF & LIBUR — ${monthLabel.toUpperCase()}`],
    [schoolName],
    [],
    ['Tanggal', 'Hari', 'Jenis Hari', 'Keterangan / Agenda'],
    ...studentRecap.dayStatuses.map((ds) => [
      ds.date,
      ds.dayName,
      ds.isEffective ? (ds.isSpecialIn ? 'Masuk Khusus' : 'Hari Efektif') : ds.isHoliday ? 'Libur Kalender' : 'Libur Mingguan',
      ds.statusLabel,
    ]),
  ];

  const sheets: WorkbookSheetData[] = [
    { name: sanitizeSheetName('Ringkasan_Bulanan'), rows: overviewRows },
    { name: sanitizeSheetName('Rekap_Per_Kelas'), rows: classRecapRows },
    { name: sanitizeSheetName('Rekap_Siswa'), rows: studentSummaryRows },
    { name: sanitizeSheetName('Matriks_Siswa'), rows: studentMatrixRows },
  ];

  if (!restrictedClass) {
    sheets.push(
      {
        name: sanitizeSheetName('Rekap_Guru'),
        rows: buildPersonSummaryRows({
          title: `REKAPITULASI KEHADIRAN DEWAN GURU — ${monthLabel.toUpperCase()}`,
          metaLines: metaLinesCommon,
          codeHeader: 'NIP / NUPTK',
          extraHeader: 'Mata Pelajaran',
          getExtraValue: (p) => p.subject || '—',
          recap: teacherRecap,
        }),
      },
      {
        name: sanitizeSheetName('Matriks_Guru'),
        rows: buildPersonMatrixRows({
          title: `MATRIKS TANGGAL KEHADIRAN DEWAN GURU — ${monthLabel.toUpperCase()}`,
          metaLine: `${schoolName} | Sesi: ${sessionLabel} | TA ${academicYear}`,
          codeHeader: 'NIP / NUPTK',
          recap: teacherRecap,
        }),
      },
      {
        name: sanitizeSheetName('Rekap_Tendik'),
        rows: buildPersonSummaryRows({
          title: `REKAPITULASI KEHADIRAN TENDIK / STAF TU — ${monthLabel.toUpperCase()}`,
          metaLines: metaLinesCommon,
          codeHeader: 'NIP / ID Staf',
          extraHeader: 'Jabatan / Unit',
          getExtraValue: (p) => p.className || 'Staf TU / Tendik',
          recap: tendikRecap,
        }),
      }
    );
  }

  sheets.push({ name: sanitizeSheetName('Hari_Kalender'), rows: calendarRows });

  const suffix = restrictedClass ? `_${sanitizeFileSlug(restrictedClass)}` : '';
  const sessionSlug = sessionFilter !== 'all' ? `_${sessionFilter}` : '';
  return {
    yearMonth,
    monthLabel,
    filename: `rekap_bulanan_lengkap_${yearMonth}${suffix}${sessionSlug}.xlsx`,
    counts: {
      siswa: students.length,
      guru: teachers.length,
      tendik: tendik.length,
      classes: sortedClasses.length,
      effectiveDays: studentRecap.effectiveDates.length,
      elapsedEffectiveDays: studentRecap.elapsedEffectiveDates.length,
      holidayDays: studentRecap.holidayDates.length,
    },
    sheets,
  };
}
