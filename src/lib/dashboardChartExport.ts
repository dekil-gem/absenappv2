import {
  buildChartExcelSheets,
  buildChartReportFilename,
  getRoleFilterLabel,
  summarizeTrendReport,
  type ChartReportExportPayload,
} from '../shared/chartExport';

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
    cols.push({ wch: Math.min(44, Math.max(8, width + 2)) });
  }
  ws['!cols'] = cols;
}

function isLightFill(color: string | null): boolean {
  if (!color) return false;
  const c = color.trim().toLowerCase();
  if (c === '#fff' || c === '#ffffff' || c === 'white') return true;
  const rgbMatch = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    return (r * 299 + g * 587 + b * 114) / 1000 > 180;
  }
  return false;
}

/**
 * Captures the rendered Recharts SVG inside a container element into a white-backed PNG data URL.
 * Safely falls back to null if SVG serialization or canvas rendering is unavailable.
 */
export async function captureChartContainerPng(
  container: HTMLElement | null
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!container) return null;
  const svg = container.querySelector('svg.recharts-surface') ?? container.querySelector('svg');
  if (!svg) return null;

  try {
    const rect = svg.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width || 640));
    const height = Math.max(180, Math.round(rect.height || 260));

    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    if (!clone.getAttribute('viewBox')) {
      clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }

    // Ensure axis labels and legends stay legible on white PDF paper even in dark mode
    clone.querySelectorAll('text').forEach((node) => {
      const fill = node.getAttribute('fill') || getComputedStyle(node).fill;
      if (!fill || isLightFill(fill)) {
        node.setAttribute('fill', '#334155');
      }
      if (!node.getAttribute('font-family')) {
        node.setAttribute('font-family', 'Arial, Helvetica, sans-serif');
      }
    });

    const svgData = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = (err) => reject(err);
        image.src = url;
      });

      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);
      return {
        dataUrl: canvas.toDataURL('image/png'),
        width,
        height,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export async function exportDashboardChartsExcel(
  payload: ChartReportExportPayload
): Promise<string> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const sheets = buildChartExcelSheets(payload);

  for (const sheet of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    applyColumnWidths(ws, sheet.rows);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }

  const filename = buildChartReportFilename({
    activeDate: payload.activeDate,
    trendRange: payload.trendRange,
    roleFilter: payload.roleFilter,
    sessionFilter: payload.sessionFilter,
    classFilter: payload.classFilter,
    ext: 'xlsx',
  });
  XLSX.writeFile(wb, filename);
  return filename;
}

export async function exportDashboardChartsPdf(
  payload: ChartReportExportPayload,
  charts: {
    barChartEl?: HTMLElement | null;
    trendChartEl?: HTMLElement | null;
    compareChartEl?: HTMLElement | null;
  } = {}
): Promise<string> {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const stats = summarizeTrendReport(payload.trendRows);
  const roleLabel = getRoleFilterLabel(payload.roleFilter);
  const classLabel = payload.classFilter === 'all' ? 'Semua Kelas / Unit' : payload.classFilter;
  const startDate = payload.trendRows[0]?.date ?? payload.activeDate;
  const endDate = payload.trendRows[payload.trendRows.length - 1]?.date ?? payload.activeDate;

  // Header Banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageWidth, 27, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('LAPORAN GRAFIK & TREN KEHADIRAN MADRASAH', margin, 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(
    `${payload.schoolName}${payload.foundationName ? ` · ${payload.foundationName}` : ''}`,
    margin,
    16.5
  );
  doc.setFontSize(8.2);
  doc.text(
    `Periode: ${startDate} s.d. ${endDate} (${payload.trendRange} hari)  |  Filter: ${roleLabel} · ${payload.sessionLabel} · ${classLabel}`,
    margin,
    22
  );

  let y = 33;

  // KPI Summary Cards (4 boxes)
  const kpiCards = [
    {
      label: 'Rata-rata Kehadiran',
      value: `${stats.avgRate}%`,
      sub: `Tertinggi: ${stats.peakRate}% (${stats.peakDate})`,
      accent: [15, 118, 110] as const,
    },
    {
      label: 'Hari Tercatat',
      value: `${stats.recordedDays}/${stats.totalDays}`,
      sub: `Hari Efektif: ${stats.effectiveDays}`,
      accent: [37, 99, 235] as const,
    },
    {
      label: 'Hadir & Terlambat',
      value: `${stats.totalHadir + stats.totalTerlambat}`,
      sub: `Tepat: ${stats.totalHadir} · Telat: ${stats.totalTerlambat}`,
      accent: [5, 150, 105] as const,
    },
    {
      label: 'Izin / Sakit / Alpha',
      value: `${stats.totalIzin + stats.totalSakit} / ${stats.totalAlpha}`,
      sub: `Izin: ${stats.totalIzin} · Sakit: ${stats.totalSakit}`,
      accent: [225, 29, 72] as const,
    },
  ];
  const cardGap = 3;
  const cardW = (contentWidth - cardGap * 3) / 4;
  kpiCards.forEach((card, idx) => {
    const x = margin + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, 18, 2, 2, 'FD');
    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(x, y, cardW, 1.3, 'F');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'bold');
    doc.text(card.label.toUpperCase(), x + 2.8, y + 5.6);
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(12);
    doc.text(card.value, x + 2.8, y + 11.7);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.text(card.sub, x + 2.8, y + 15.8);
  });
  y += 23;

  // Capture rendered charts in parallel
  const [barImg, trendImg, compareImg] = await Promise.all([
    captureChartContainerPng(charts.barChartEl ?? null),
    captureChartContainerPng(charts.trendChartEl ?? null),
    captureChartContainerPng(charts.compareChartEl ?? null),
  ]);

  const drawChartBox = (
    title: string,
    img: { dataUrl: string; width: number; height: number },
    x: number,
    topY: number,
    boxW: number,
    maxH: number
  ): number => {
    const ratio = img.width > 0 ? img.height / img.width : 0.45;
    const drawW = boxW - 4;
    const drawH = Math.min(maxH, Math.max(30, drawW * ratio));
    const totalH = drawH + 9.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, topY, boxW, totalH, 2, 2, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(title, x + 3, topY + 5.5);
    doc.addImage(img.dataUrl, 'PNG', x + 2, topY + 7.5, drawW, drawH);
    return totalH;
  };

  if (barImg) {
    const usedH = drawChartBox(
      `Grafik Batang Rekapitulasi Harian (${payload.trendRange} Hari · ${roleLabel})`,
      barImg,
      margin,
      y,
      contentWidth,
      58
    );
    y += usedH + 4;
  }

  if (trendImg && compareImg) {
    const leftW = Math.round(contentWidth * 0.56);
    const rightW = contentWidth - leftW - 3;
    const h1 = drawChartBox(
      'Tren Persentase Kehadiran Harian (%)',
      trendImg,
      margin,
      y,
      leftW,
      50
    );
    const h2 = drawChartBox(
      `Perbandingan (${payload.activeDate})`,
      compareImg,
      margin + leftW + 3,
      y,
      rightW,
      50
    );
    y += Math.max(h1, h2) + 5;
  } else if (trendImg) {
    const usedH = drawChartBox('Tren Persentase Kehadiran Harian (%)', trendImg, margin, y, contentWidth, 52);
    y += usedH + 5;
  } else if (compareImg) {
    const usedH = drawChartBox(`Perbandingan (${payload.activeDate})`, compareImg, margin, y, contentWidth, 52);
    y += usedH + 5;
  }

  if (y > pageHeight - 72) {
    doc.addPage();
    y = 14;
  }

  // Table 1: Tren Kehadiran Harian
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('1. Rincian Tren Kehadiran Harian', margin, y);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: margin, right: margin },
    head: [['No', 'Tanggal', 'Status Hari', 'Hadir', 'Terlambat', 'Izin', 'Sakit', 'Alpha', 'Belum', '%']],
    body: payload.trendRows.map((r, i) => [
      i + 1,
      r.date,
      r.isEffective ? 'Efektif' : r.statusLabel,
      r.Hadir,
      r.Terlambat,
      r.Izin,
      r.Sakit,
      r.Alpha,
      r.Belum,
      `${r.Persentase}%`,
    ]),
    headStyles: { fillColor: [15, 118, 110], fontSize: 7.5, halign: 'center' },
    bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 23 },
      2: { cellWidth: 26 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right', fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 30) + 7;

  if (y > pageHeight - 60) {
    doc.addPage();
    y = 14;
  }

  // Table 2: Perbandingan Peran
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Perbandingan Per Peran (${payload.activeDate})`, margin, y);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: margin, right: margin },
    head: [['Peran', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Alpha', 'Belum', 'Total', 'Kehadiran (%)']],
    body: payload.roleComparison.map((r) => [
      r.label,
      r.Hadir,
      r.Terlambat,
      r['Izin/Sakit'],
      r.Alpha,
      r.Belum,
      r.total,
      `${r.Persentase}%`,
    ]),
    headStyles: { fillColor: [37, 99, 235], fontSize: 7.5, halign: 'center' },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 24) + 7;

  if (y > pageHeight - 60) {
    doc.addPage();
    y = 14;
  }

  // Table 3: Perbandingan Sesi Pelajaran
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`3. Perbandingan Sesi Pelajaran (${payload.activeDate} · ${roleLabel})`, margin, y);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: margin, right: margin },
    head: [['Sesi', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Alpha', 'Belum', 'Total', 'Kehadiran (%)']],
    body: payload.sessionComparison.map((r) => [
      r.label,
      r.Hadir,
      r.Terlambat,
      r['Izin/Sakit'],
      r.Alpha,
      r.Belum,
      r.total,
      `${r.Persentase}%`,
    ]),
    headStyles: { fillColor: [15, 118, 110], fontSize: 7.5, halign: 'center' },
    bodyStyles: { fontSize: 7.4 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 28) + 7;

  if (payload.classComparison.length > 0) {
    if (y > pageHeight - 60) {
      doc.addPage();
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `4. Rekapitulasi Per Kelas / Unit (${Math.min(25, payload.classComparison.length)} dari ${payload.classComparison.length})`,
      margin,
      y
    );
    autoTable(doc, {
      startY: y + 2,
      margin: { left: margin, right: margin },
      head: [['No', 'Kelas / Unit', 'Hadir', 'Terlambat', 'Izin/Sakit', 'Belum', 'Total', '%']],
      body: payload.classComparison.slice(0, 25).map((c, i) => [
        i + 1,
        c.className,
        c.Hadir,
        c.Terlambat,
        c['Izin/Sakit'],
        c.Belum,
        c.total,
        `${c.Persentase}%`,
      ]),
      headStyles: { fillColor: [51, 65, 85], fontSize: 7.4, halign: 'center' },
      bodyStyles: { fontSize: 7.2 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'right' },
        7: { halign: 'right', fontStyle: 'bold' },
      },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = ((doc as any).lastAutoTable?.finalY ?? y + 30) + 10;
  }

  // Signature block
  if (y > pageHeight - 36) {
    doc.addPage();
    y = 20;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  const leftSigX = margin + 12;
  const rightSigX = pageWidth - margin - 52;
  doc.text('Mengetahui,', leftSigX, y);
  doc.text(`Dicetak: ${payload.printedAtLabel}`, rightSigX, y);
  doc.setFont('helvetica', 'bold');
  doc.text('Kepala Madrasah', leftSigX, y + 4.5);
  doc.text('Administrator Absensi', rightSigX, y + 4.5);
  doc.setDrawColor(148, 163, 184);
  doc.line(leftSigX, y + 21, leftSigX + 42, y + 21);
  doc.line(rightSigX, y + 21, rightSigX + 42, y + 21);

  // Page footer numbering
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${payload.schoolName} · Laporan Bulanan Kehadiran`,
      margin,
      pageHeight - 6
    );
    doc.text(
      `Halaman ${p} dari ${pageCount}`,
      pageWidth - margin,
      pageHeight - 6,
      { align: 'right' }
    );
  }

  const filename = buildChartReportFilename({
    activeDate: payload.activeDate,
    trendRange: payload.trendRange,
    roleFilter: payload.roleFilter,
    sessionFilter: payload.sessionFilter,
    classFilter: payload.classFilter,
    ext: 'pdf',
  });
  doc.save(filename);
  return filename;
}
