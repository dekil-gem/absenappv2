import type { ComparisonBarDatum, DashboardRoleFilter, DashboardSessionFilter, MultiRoleTrendDatum } from './monitoring';

export interface ChartTrendExportRow {
  date: string;
  isEffective: boolean;
  statusLabel: string;
  Hadir: number;
  Terlambat: number;
  Izin: number;
  Sakit: number;
  Alpha: number;
  Belum: number;
  totalPresent: number;
  totalPeople: number;
  Persentase: number;
  hasRecords: boolean;
}

export interface ChartClassExportRow {
  className: string;
  total: number;
  Hadir: number;
  Terlambat: number;
  'Izin/Sakit': number;
  Belum: number;
  Persentase: number;
}

export interface ChartReportExportPayload {
  schoolName: string;
  foundationName?: string;
  academicYear?: string;
  activeDate: string;
  printedAtLabel: string;
  trendRange: number;
  roleFilter: DashboardRoleFilter;
  sessionFilter: DashboardSessionFilter;
  sessionLabel: string;
  classFilter: string;
  isDailySessionScope: boolean;
  trendRows: ChartTrendExportRow[];
  multiRoleRows: MultiRoleTrendDatum[];
  roleComparison: ComparisonBarDatum[];
  sessionComparison: ComparisonBarDatum[];
  classComparison: ChartClassExportRow[];
}

export interface ChartReportSummaryStats {
  avgRate: number;
  peakRate: number;
  peakDate: string;
  recordedDays: number;
  effectiveDays: number;
  totalDays: number;
  totalHadir: number;
  totalTerlambat: number;
  totalIzin: number;
  totalSakit: number;
  totalAlpha: number;
  totalBelum: number;
}

export function sanitizeChartFilePart(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || 'semua'
  );
}

export function getRoleFilterLabel(roleFilter: DashboardRoleFilter): string {
  if (roleFilter === 'siswa') return 'Siswa';
  if (roleFilter === 'guru') return 'Guru';
  if (roleFilter === 'tendik') return 'Tendik';
  return 'Semua Peran';
}

export function buildChartReportFilename(params: {
  activeDate: string;
  trendRange: number;
  roleFilter: DashboardRoleFilter;
  sessionFilter: DashboardSessionFilter;
  classFilter: string;
  ext: 'pdf' | 'xlsx';
}): string {
  const parts = [
    'laporan_grafik_kehadiran',
    params.activeDate,
    `${params.trendRange}h`,
    sanitizeChartFilePart(params.roleFilter),
    sanitizeChartFilePart(params.sessionFilter),
  ];
  if (params.classFilter && params.classFilter !== 'all') {
    parts.push(sanitizeChartFilePart(params.classFilter));
  }
  return `${parts.join('_')}.${params.ext}`;
}

export function summarizeTrendReport(rows: ChartTrendExportRow[]): ChartReportSummaryStats {
  const recorded = rows.filter((r) => r.hasRecords);
  const effectiveRecorded = recorded.filter((r) => r.isEffective);
  const base = effectiveRecorded.length > 0 ? effectiveRecorded : recorded;

  const avgRate =
    base.length > 0
      ? Math.round(base.reduce((acc, r) => acc + r.Persentase, 0) / base.length)
      : 0;

  let peakRate = 0;
  let peakDate = '—';
  for (const r of base) {
    if (peakDate === '—' || r.Persentase > peakRate) {
      peakRate = r.Persentase;
      peakDate = r.date;
    }
  }

  let totalHadir = 0;
  let totalTerlambat = 0;
  let totalIzin = 0;
  let totalSakit = 0;
  let totalAlpha = 0;
  let totalBelum = 0;
  for (const r of recorded) {
    totalHadir += r.Hadir;
    totalTerlambat += r.Terlambat;
    totalIzin += r.Izin;
    totalSakit += r.Sakit;
    totalAlpha += r.Alpha;
    totalBelum += r.Belum;
  }

  return {
    avgRate,
    peakRate,
    peakDate,
    recordedDays: recorded.length,
    effectiveDays: rows.filter((r) => r.isEffective).length,
    totalDays: rows.length,
    totalHadir,
    totalTerlambat,
    totalIzin,
    totalSakit,
    totalAlpha,
    totalBelum,
  };
}

export function buildChartExcelSheets(payload: ChartReportExportPayload): Array<{
  name: string;
  rows: Array<Array<string | number>>;
}> {
  const stats = summarizeTrendReport(payload.trendRows);
  const roleLabel = getRoleFilterLabel(payload.roleFilter);
  const classLabel = payload.classFilter === 'all' ? 'Semua Kelas / Unit' : payload.classFilter;
  const startDate = payload.trendRows[0]?.date ?? payload.activeDate;
  const endDate = payload.trendRows[payload.trendRows.length - 1]?.date ?? payload.activeDate;

  const summaryRows: Array<Array<string | number>> = [
    ['LAPORAN GRAFIK & TREN KEHADIRAN MADRASAH'],
    [payload.schoolName],
    payload.foundationName ? [payload.foundationName] : [''],
    [],
    ['Parameter Laporan', 'Nilai'],
    ['Periode Analisis', `${startDate} s.d. ${endDate} (${payload.trendRange} hari)`],
    ['Tanggal Acuan', payload.activeDate],
    ['Tahun Ajaran', payload.academicYear || '-'],
    ['Filter Peran', roleLabel],
    ['Filter Sesi Pelajaran', payload.sessionLabel],
    ['Filter Kelas / Unit', classLabel],
    [
      'Mode Proyeksi Alpha',
      payload.isDailySessionScope
        ? 'Aktif (mode harian)'
        : 'Nonaktif (mode sesi pelajaran)',
    ],
    ['Dicetak Pada', payload.printedAtLabel],
    [],
    ['Ringkasan Statistik Periode', 'Nilai'],
    ['Rata-rata Tingkat Kehadiran (%)', `${stats.avgRate}%`],
    ['Kehadiran Tertinggi (%)', `${stats.peakRate}%`],
    ['Tanggal Tertinggi', stats.peakDate],
    ['Hari Tercatat / Total Hari', `${stats.recordedDays} / ${stats.totalDays}`],
    ['Total Hari Efektif', stats.effectiveDays],
    ['Total Hadir Tepat Waktu', stats.totalHadir],
    ['Total Terlambat', stats.totalTerlambat],
    ['Total Izin', stats.totalIzin],
    ['Total Sakit', stats.totalSakit],
    ['Total Alpha', stats.totalAlpha],
    ['Total Belum Absen (hari tercatat)', stats.totalBelum],
  ];

  const dailyRows: Array<Array<string | number>> = [
    ['TREN REKAPITULASI KEHADIRAN HARIAN'],
    [`Filter: ${roleLabel} | ${payload.sessionLabel} | ${classLabel}`],
    [],
    [
      'No',
      'Tanggal',
      'Status Hari',
      'Hadir Tepat Waktu',
      'Terlambat',
      'Izin',
      'Sakit',
      'Alpha',
      'Belum Absen',
      'Total Hadir',
      'Total Aktif',
      'Kehadiran (%)',
    ],
    ...payload.trendRows.map((r, idx) => [
      idx + 1,
      r.date,
      r.isEffective ? 'Hari Efektif' : r.statusLabel,
      r.Hadir,
      r.Terlambat,
      r.Izin,
      r.Sakit,
      r.Alpha,
      r.Belum,
      r.totalPresent,
      r.totalPeople,
      r.Persentase,
    ]),
  ];

  const multiRoleSheetRows: Array<Array<string | number>> = [
    ['TREN PERSENTASE KEHADIRAN PER PERAN (%)'],
    [`Sesi: ${payload.sessionLabel} | Kelas/Unit: ${classLabel}`],
    [],
    [
      'No',
      'Tanggal',
      'Siswa (%)',
      'Total Siswa',
      'Guru (%)',
      'Total Guru',
      'Tendik (%)',
      'Total Tendik',
    ],
    ...payload.multiRoleRows.map((r, idx) => [
      idx + 1,
      r.date,
      r.Siswa,
      r.siswaTotal,
      r.Guru,
      r.guruTotal,
      r.Tendik,
      r.tendikTotal,
    ]),
  ];

  const comparisonSheetRows: Array<Array<string | number>> = [
    ['PERBANDINGAN PERAN & SESI PELAJARAN'],
    [`Tanggal Acuan: ${payload.activeDate} | Kelas/Unit: ${classLabel}`],
    [],
    ['Perbandingan Peran (Siswa, Guru, Tendik)'],
    ['Peran', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Alpha', 'Belum', 'Total', 'Kehadiran (%)'],
    ...payload.roleComparison.map((r) => [
      r.label,
      r.Hadir,
      r.Terlambat,
      r['Izin/Sakit'],
      r.Alpha,
      r.Belum,
      r.total,
      r.Persentase,
    ]),
    [],
    [`Perbandingan Sesi Pelajaran (Filter Peran: ${roleLabel})`],
    ['Sesi', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Alpha', 'Belum', 'Total', 'Kehadiran (%)'],
    ...payload.sessionComparison.map((r) => [
      r.label,
      r.Hadir,
      r.Terlambat,
      r['Izin/Sakit'],
      r.Alpha,
      r.Belum,
      r.total,
      r.Persentase,
    ]),
  ];

  const classSheetRows: Array<Array<string | number>> = [
    ['PERBANDINGAN KEHADIRAN PER KELAS / UNIT'],
    [`Tanggal Acuan: ${payload.activeDate} | Filter: ${roleLabel} | ${payload.sessionLabel}`],
    [],
    ['No', 'Kelas / Unit', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Belum', 'Total', 'Kehadiran (%)'],
    ...payload.classComparison.map((c, idx) => [
      idx + 1,
      c.className,
      c.Hadir,
      c.Terlambat,
      c['Izin/Sakit'],
      c.Belum,
      c.total,
      c.Persentase,
    ]),
  ];

  return [
    { name: 'Ringkasan', rows: summaryRows },
    { name: 'Tren_Harian', rows: dailyRows },
    { name: 'Tren_Per_Peran', rows: multiRoleSheetRows },
    { name: 'Peran_dan_Sesi', rows: comparisonSheetRows },
    { name: 'Perbandingan_Kelas', rows: classSheetRows },
  ];
}
