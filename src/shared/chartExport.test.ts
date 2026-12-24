import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChartExcelSheets,
  buildChartReportFilename,
  getRoleFilterLabel,
  summarizeTrendReport,
  type ChartReportExportPayload,
} from './chartExport';

const samplePayload: ChartReportExportPayload = {
  schoolName: 'MA BAITULHIKMAH',
  foundationName: 'Yayasan Baitulhikmah',
  academicYear: '2026/2027',
  activeDate: '2026-12-23',
  printedAtLabel: '23/12/2026 09:30 WIB',
  trendRange: 7,
  roleFilter: 'siswa',
  sessionFilter: 'jam_1_2',
  sessionLabel: 'Jam 1–2',
  classFilter: 'X IPA 1',
  isDailySessionScope: false,
  trendRows: [
    {
      date: '2026-12-22',
      isEffective: true,
      statusLabel: 'Hari Efektif',
      Hadir: 25,
      Terlambat: 3,
      Izin: 1,
      Sakit: 0,
      Alpha: 0,
      Belum: 1,
      totalPresent: 28,
      totalPeople: 30,
      Persentase: 93,
      hasRecords: true,
    },
    {
      date: '2026-12-23',
      isEffective: true,
      statusLabel: 'Hari Efektif',
      Hadir: 24,
      Terlambat: 2,
      Izin: 1,
      Sakit: 1,
      Alpha: 0,
      Belum: 2,
      totalPresent: 26,
      totalPeople: 30,
      Persentase: 87,
      hasRecords: true,
    },
  ],
  multiRoleRows: [
    {
      date: '2026-12-22',
      label: '22/12',
      Siswa: 93,
      Guru: 100,
      Tendik: 80,
      siswaTotal: 30,
      guruTotal: 10,
      tendikTotal: 5,
    },
  ],
  roleComparison: [
    {
      key: 'siswa',
      label: 'Siswa',
      total: 30,
      Hadir: 24,
      Terlambat: 2,
      'Izin/Sakit': 2,
      Alpha: 0,
      Belum: 2,
      Persentase: 87,
    },
  ],
  sessionComparison: [
    {
      key: 'jam_1_2',
      label: 'Jam 1–2',
      total: 30,
      Hadir: 24,
      Terlambat: 2,
      'Izin/Sakit': 2,
      Alpha: 0,
      Belum: 2,
      Persentase: 87,
    },
  ],
  classComparison: [
    {
      className: 'X IPA 1',
      total: 30,
      Hadir: 24,
      Terlambat: 2,
      'Izin/Sakit': 2,
      Belum: 2,
      Persentase: 87,
    },
  ],
};

test('buildChartReportFilename includes date, range, role, session, and sanitized class', () => {
  const xlsxName = buildChartReportFilename({
    activeDate: '2026-12-23',
    trendRange: 30,
    roleFilter: 'siswa',
    sessionFilter: 'jam_1_2',
    classFilter: 'X IPA 1',
    ext: 'xlsx',
  });
  assert.equal(xlsxName, 'laporan_grafik_kehadiran_2026-12-23_30h_siswa_jam_1_2_x_ipa_1.xlsx');

  const pdfName = buildChartReportFilename({
    activeDate: '2026-12-23',
    trendRange: 7,
    roleFilter: 'all',
    sessionFilter: 'all',
    classFilter: 'all',
    ext: 'pdf',
  });
  assert.equal(pdfName, 'laporan_grafik_kehadiran_2026-12-23_7h_all_all.pdf');
});

test('summarizeTrendReport computes accurate averages, peak, and totals', () => {
  const stats = summarizeTrendReport(samplePayload.trendRows);
  assert.equal(stats.avgRate, 90);
  assert.equal(stats.peakRate, 93);
  assert.equal(stats.peakDate, '2026-12-22');
  assert.equal(stats.recordedDays, 2);
  assert.equal(stats.totalHadir, 49);
  assert.equal(stats.totalTerlambat, 5);
  assert.equal(stats.totalIzin, 2);
  assert.equal(stats.totalSakit, 1);
  assert.equal(stats.totalBelum, 3);
});

test('buildChartExcelSheets produces 5 structured sheets with filter metadata', () => {
  const sheets = buildChartExcelSheets(samplePayload);
  assert.equal(sheets.length, 5);
  assert.deepEqual(
    sheets.map((s) => s.name),
    ['Ringkasan', 'Tren_Harian', 'Tren_Per_Peran', 'Peran_dan_Sesi', 'Perbandingan_Kelas']
  );
  assert.equal(getRoleFilterLabel('tendik'), 'Tendik');
  const ringkasanText = sheets[0].rows.map((r) => r.join(' ')).join('\n');
  assert.match(ringkasanText, /MA BAITULHIKMAH/);
  assert.match(ringkasanText, /Siswa/);
  assert.match(ringkasanText, /Jam 1–2/);
  assert.match(ringkasanText, /90%/);
  assert.match(ringkasanText, /Nonaktif/);
  assert.equal(sheets[1].rows.length, 6);
});
