import type { PeriodRecapResult } from '../shared/calendar';
import { formatEffectiveDaysSummary, formatIndoDate, formatIndoMonth } from '../shared/calendar';
import { getLessonSessionLabel, getPersonCodeLabel, getPersonTypeLabel, getPersonTypeShortLabel } from '../shared/rules';
import type { DayOfWeek, LessonSessionId, PersonRecord } from '../shared/types';

export interface DailyReportRowItem {
  no: number;
  person: PersonRecord;
  sessionLabel: string;
  checkIn: string;
  checkOut: string;
  status: string;
  note: string;
}

export interface IndividualDayRow {
  no: number;
  date: string;
  dayShort: string;
  calendarStatus: string;
  isEffective: boolean;
  sessionLabel: string;
  checkIn: string;
  checkOut: string;
  status: string;
  note: string;
}

interface ReportMeta {
  schoolName: string;
  academicYear: string;
  selectedClass: string;
  selectedSession: 'all' | LessonSessionId;
  effectiveDays: DayOfWeek[];
}

function sanitizeFilePart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'semua';
}

function applyColumnWidths(ws: import('xlsx').WorkSheet, rows: Array<Array<string | number>>) {
  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const cols: Array<{ wch: number }> = [];
  for (let c = 0; c < maxCols; c++) {
    let width = 8;
    for (let r = 0; r < rows.length; r++) {
      const val = rows[r]?.[c];
      if (val !== undefined && val !== null) {
        const len = String(val).length;
        if (len > width) width = len;
      }
    }
    cols.push({ wch: Math.min(44, Math.max(7, width + 2)) });
  }
  ws['!cols'] = cols;
}

function sessionLabelText(selectedSession: 'all' | LessonSessionId): string {
  return selectedSession === 'all' ? 'Semua Sesi' : getLessonSessionLabel(selectedSession);
}

function unitLabelText(selectedClass: string): string {
  return selectedClass === 'all' ? 'Semua Kelas, Guru & Tendik' : selectedClass;
}

export async function exportDailyReportExcel(params: {
  meta: ReportMeta;
  reportDate: string;
  dayStatusLabel: string;
  rows: DailyReportRowItem[];
}): Promise<string> {
  const XLSX = await import('xlsx');
  const { meta, reportDate, dayStatusLabel, rows } = params;

  const sheetRows: Array<Array<string | number>> = [
    ['LAPORAN REKAPITULASI KEHADIRAN HARIAN'],
    [meta.schoolName],
    [`Tanggal: ${formatIndoDate(reportDate)} (${dayStatusLabel})`],
    [`Unit: ${unitLabelText(meta.selectedClass)} | Sesi: ${sessionLabelText(meta.selectedSession)} | TA ${meta.academicYear}`],
    [`Hari Masuk Efektif: ${formatEffectiveDaysSummary(meta.effectiveDays)}`],
    [],
    ['No', 'NISN / NIP', 'Nama Lengkap', 'Tipe', 'Kelas / Unit', 'Sesi / Mapel', 'Jam Masuk', 'Jam Pulang', 'Status', 'Keterangan'],
  ];

  for (const r of rows) {
    sheetRows.push([
      r.no,
      r.person.code,
      r.person.name,
      getPersonTypeShortLabel(r.person.type),
      r.person.className,
      r.sessionLabel,
      r.checkIn,
      r.checkOut,
      r.status,
      r.note,
    ]);
  }

  const hadir = rows.filter((r) => r.status === 'Hadir' || r.status === 'Pulang').length;
  const terlambat = rows.filter((r) => r.status === 'Terlambat').length;
  const izin = rows.filter((r) => r.status === 'Izin').length;
  const sakit = rows.filter((r) => r.status === 'Sakit').length;
  const belum = rows.filter((r) => r.status === 'Belum Absen').length;

  sheetRows.push([]);
  sheetRows.push(['Ringkasan', `Total: ${rows.length}`, `Hadir/Pulang: ${hadir}`, `Terlambat: ${terlambat}`, `Izin: ${izin}`, `Sakit: ${sakit}`, `Belum Absen: ${belum}`]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  applyColumnWidths(ws, sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Harian');

  const filename = `laporan_harian_${reportDate}_${sanitizeFilePart(meta.selectedClass)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export async function exportWeeklyReportExcel(params: {
  meta: ReportMeta;
  weeklyDates: string[];
  recap: PeriodRecapResult;
}): Promise<string> {
  const XLSX = await import('xlsx');
  const { meta, weeklyDates, recap } = params;

  const header: Array<string | number> = [
    'No',
    'NISN / NIP',
    'Nama Lengkap',
    'Tipe',
    'Unit / Kelas',
    ...recap.dayStatuses.map((ds) => `${ds.shortDay} ${ds.date.slice(8)}`),
    'Hadir/Pulang',
    'Terlambat',
    'Hadir Efektif',
    'Izin Penuh',
    'Sakit Penuh',
    'Izin Sesi (+I)',
    'Sakit Sesi (+S)',
    'Alpha',
    'Persentase (%)',
  ];

  const sheetRows: Array<Array<string | number>> = [
    ['LAPORAN REKAPITULASI KEHADIRAN MINGGUAN'],
    [meta.schoolName],
    [`Periode: ${weeklyDates[0]} s.d. ${weeklyDates[weeklyDates.length - 1]} (${recap.effectiveDates.length} Hari Efektif)`],
    [`Unit: ${unitLabelText(meta.selectedClass)} | Sesi: ${sessionLabelText(meta.selectedSession)} | TA ${meta.academicYear}`],
    [`Hari Masuk Efektif: ${formatEffectiveDaysSummary(meta.effectiveDays)}`],
    [],
    header,
  ];

  for (const row of recap.rows) {
    sheetRows.push([
      row.no,
      row.person.code,
      row.person.name,
      getPersonTypeShortLabel(row.person.type),
      row.person.className,
      ...recap.dayStatuses.map((ds) => `${row.cells[ds.date] ?? '·'}${row.partialBadges[ds.date] ?? ''}`),
      row.hadir + row.pulang,
      row.terlambat,
      row.totalPresent,
      row.izin,
      row.sakit,
      row.izinSesi,
      row.sakitSesi,
      row.alpha,
      row.rate,
    ]);
  }

  sheetRows.push([
    '',
    '',
    'TOTAL / RATA-RATA MINGGUAN',
    '',
    '',
    ...recap.dayStatuses.map(() => ''),
    recap.totals.hadir + recap.totals.pulang,
    recap.totals.terlambat,
    recap.totals.hadir + recap.totals.pulang + recap.totals.terlambat,
    recap.totals.izin,
    recap.totals.sakit,
    recap.totals.izinSesi,
    recap.totals.sakitSesi,
    recap.totals.alpha,
    recap.totals.avgRate,
  ]);
  sheetRows.push([]);
  sheetRows.push(['Aturan: Dianggap Hadir jika H/P/T (termasuk bila ada Izin +I atau Sakit +S di awal, tengah, atau akhir sesi). I/S Penuh hanya bila tidak ada absen hadir sama sekali pada hari itu.']);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  applyColumnWidths(ws, sheetRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Mingguan');

  const filename = `laporan_mingguan_${weeklyDates[0]}_${sanitizeFilePart(meta.selectedClass)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export async function exportMonthlyReportExcel(params: {
  meta: ReportMeta;
  reportMonth: string;
  recap: PeriodRecapResult;
}): Promise<string> {
  const XLSX = await import('xlsx');
  const { meta, reportMonth, recap } = params;

  const summaryRows: Array<Array<string | number>> = [
    ['LAPORAN REKAPITULASI KEHADIRAN BULANAN'],
    [meta.schoolName],
    [`Bulan: ${formatIndoMonth(reportMonth)} (${recap.effectiveDates.length} Hari Efektif dari ${recap.dates.length} hari)`],
    [`Unit: ${unitLabelText(meta.selectedClass)} | Sesi: ${sessionLabelText(meta.selectedSession)} | TA ${meta.academicYear}`],
    [`Hari Masuk Efektif: ${formatEffectiveDaysSummary(meta.effectiveDays)} | Libur Kalender: ${recap.holidayDates.length} hari`],
    [],
    ['No', 'NISN / NIP', 'Nama Lengkap', 'Tipe', 'Unit / Kelas', 'Hadir/Pulang', 'Terlambat', 'Hadir Efektif', 'Izin Penuh', 'Sakit Penuh', 'Izin Sesi (+I)', 'Sakit Sesi (+S)', 'Alpha', 'Hari Efektif Berjalan', 'Persentase (%)'],
  ];

  for (const row of recap.rows) {
    summaryRows.push([
      row.no,
      row.person.code,
      row.person.name,
      getPersonTypeShortLabel(row.person.type),
      row.person.className,
      row.hadir + row.pulang,
      row.terlambat,
      row.totalPresent,
      row.izin,
      row.sakit,
      row.izinSesi,
      row.sakitSesi,
      row.alpha,
      row.effectiveTotal,
      row.rate,
    ]);
  }

  summaryRows.push([
    '',
    '',
    'TOTAL / RATA-RATA BULANAN',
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

  const matrixRows: Array<Array<string | number>> = [
    [`MATRIKS KEHADIRAN BULANAN - ${formatIndoMonth(reportMonth).toUpperCase()}`],
    [`Unit: ${unitLabelText(meta.selectedClass)} | Sesi: ${sessionLabelText(meta.selectedSession)}`],
    [],
    [
      'No',
      'Nama Lengkap',
      'Unit',
      ...recap.dayStatuses.map((ds) => `${Number(ds.date.slice(8))} (${ds.shortDay})`),
      'H/P/T',
      'I/S',
      'I/S Sesi',
      'A',
      '%',
    ],
  ];

  for (const row of recap.rows) {
    matrixRows.push([
      row.no,
      row.person.name,
      row.person.className,
      ...recap.dayStatuses.map((ds) => `${row.cells[ds.date] ?? '·'}${row.partialBadges[ds.date] ?? ''}`),
      row.totalPresent,
      row.izin + row.sakit,
      row.izinSesi + row.sakitSesi,
      row.alpha,
      row.rate,
    ]);
  }
  matrixRows.push([]);
  matrixRows.push(['Aturan: Dianggap Hadir jika H/P/T (termasuk bila ada +I atau +S di awal, tengah, atau akhir sesi). I/S Penuh hanya bila tidak ada absen hadir sama sekali.']);

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  applyColumnWidths(wsSummary, summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan_Bulanan');

  const wsMatrix = XLSX.utils.aoa_to_sheet(matrixRows);
  applyColumnWidths(wsMatrix, matrixRows);
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matriks_Tanggal');

  const filename = `laporan_bulanan_${reportMonth}_${sanitizeFilePart(meta.selectedClass)}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export async function exportIndividualReportExcel(params: {
  meta: ReportMeta;
  person: PersonRecord;
  startDate: string;
  endDate: string;
  summary: {
    effectiveDaysCount: number;
    elapsedEffectiveCount: number;
    hadirPulang: number;
    terlambat: number;
    izin: number;
    sakit: number;
    alpha: number;
    holidayCount: number;
    rate: number;
  };
  rows: IndividualDayRow[];
}): Promise<string> {
  const XLSX = await import('xlsx');
  const { meta, person, startDate, endDate, summary, rows } = params;

  const profileRows: Array<Array<string | number>> = [
    ['LAPORAN KEHADIRAN INDIVIDUAL (PER ORANG)'],
    [meta.schoolName],
    [`Periode: ${formatIndoDate(startDate, false)} s.d. ${formatIndoDate(endDate, false)} | TA ${meta.academicYear}`],
    [`Sesi Filter: ${sessionLabelText(meta.selectedSession)} | Hari Masuk Efektif: ${formatEffectiveDaysSummary(meta.effectiveDays)}`],
    [],
    ['DATA IDENTITAS', ''],
    ['Nama Lengkap', person.name],
    [getPersonCodeLabel(person.type), person.code],
    ['Tipe', getPersonTypeLabel(person.type)],
    ['Kelas / Unit', person.className],
    ['Jenis Kelamin', person.gender === 'L' ? 'Laki-laki' : 'Perempuan'],
    ['No. WhatsApp', person.phone || '—'],
    ...(person.type === 'siswa'
      ? [
          ['Nama Orang Tua / Wali', person.parentName || '—'],
          ['Wali Kelas', person.homeroomTeacher || '—'],
        ]
      : []),
    [],
    ['RINGKASAN KEHADIRAN', ''],
    ['Total Hari Efektif (Periode)', summary.effectiveDaysCount],
    ['Hari Efektif Berjalan (s.d. Hari Ini)', summary.elapsedEffectiveCount],
    ['Libur (Jumat / Kalender)', summary.holidayCount],
    ['Hadir / Pulang', summary.hadirPulang],
    ['Terlambat', summary.terlambat],
    ['Izin', summary.izin],
    ['Sakit', summary.sakit],
    ['Alpha', summary.alpha],
    ['Persentase Kehadiran (%)', summary.rate],
  ];

  const historyRows: Array<Array<string | number>> = [
    [`RIWAYAT KEHADIRAN - ${person.name.toUpperCase()} (${person.className})`],
    [`Periode: ${startDate} s.d. ${endDate}`],
    [],
    ['No', 'Tanggal', 'Hari', 'Kalender', 'Sesi / Mapel', 'Jam Masuk', 'Jam Pulang', 'Status', 'Keterangan'],
  ];

  for (const r of rows) {
    historyRows.push([
      r.no,
      r.date,
      r.dayShort,
      r.calendarStatus,
      r.sessionLabel,
      r.checkIn,
      r.checkOut,
      r.status,
      r.note,
    ]);
  }

  const wb = XLSX.utils.book_new();
  const wsProfile = XLSX.utils.aoa_to_sheet(profileRows);
  applyColumnWidths(wsProfile, profileRows);
  XLSX.utils.book_append_sheet(wb, wsProfile, 'Ringkasan_Profil');

  const wsHistory = XLSX.utils.aoa_to_sheet(historyRows);
  applyColumnWidths(wsHistory, historyRows);
  XLSX.utils.book_append_sheet(wb, wsHistory, 'Riwayat_Harian');

  const filename = `laporan_${sanitizeFilePart(person.name)}_${startDate}_${endDate}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}
