import { formatIndoDate } from '../shared/calendar';
import {
  buildDailyPdfFilename,
  buildDailyPdfReportModel,
} from '../shared/dailyPdfReport';
import { formatWibTimestamp } from '../shared/rules';
import type {
  AttendanceRecord,
  LessonSessionId,
  PersonRecord,
  PublicSettings,
} from '../shared/types';

interface LoadedImageAsset {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

async function loadImageAsset(src: string | undefined): Promise<LoadedImageAsset | null> {
  if (!src || !src.trim()) return null;
  const trimmed = src.trim();
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = (err) => reject(err);
      el.src = trimmed;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    // Limit max dimension so PDF stays crisp yet fast & lightweight
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    // Preserve transparency for logos & signatures via PNG
    const dataUrl = canvas.toDataURL('image/png');
    return { dataUrl, format: 'PNG', width, height };
  } catch {
    return null;
  }
}

export interface ExportOfficialDailyPdfParams {
  settings: PublicSettings;
  date: string;
  sessionFilter?: 'all' | LessonSessionId;
  classFilter?: string;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
}

export async function exportOfficialDailySummaryPdf(
  params: ExportOfficialDailyPdfParams
): Promise<{ filename: string; documentId: string }> {
  const [{ jsPDF }, autoTableModule, QRCode] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('qrcode'),
  ]);
  const autoTable = autoTableModule.default;

  const { settings } = params;
  const model = buildDailyPdfReportModel({
    schoolName: settings.schoolName,
    schoolAddress: settings.schoolAddress,
    date: params.date,
    sessionFilter: params.sessionFilter,
    classFilter: params.classFilter,
    people: params.people,
    attendance: params.attendance,
    lessonSessions: settings.lessonSessions,
    effectiveDays: settings.effectiveDays,
    calendarEvents: settings.calendarEvents,
    maxAttentionRows: 60,
  });

  // Load official visual assets + verification QR in parallel
  const [headerImg, logoImg, signatureImg, qrDataUrl] = await Promise.all([
    settings.headerUseFullImage ? loadImageAsset(settings.assets.headerBgUrl) : Promise.resolve(null),
    loadImageAsset(settings.assets.logoUrl),
    loadImageAsset(settings.assets.signatureUrl),
    QRCode.toDataURL(model.verificationText, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    }).catch(() => null),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  let y = 10;

  // 1. Official Madrasah Letterhead (Kop Resmi)
  if (headerImg) {
    const ratio = headerImg.height / headerImg.width;
    const targetH = Math.min(34, Math.max(18, contentWidth * ratio));
    doc.addImage(headerImg.dataUrl, headerImg.format, margin, y, contentWidth, targetH, undefined, 'FAST');
    y += targetH + 2;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    y += 5;
  } else {
    const logoW = 19;
    if (logoImg) {
      const ratio = logoImg.height / logoImg.width;
      const drawH = Math.min(20, logoW * ratio);
      doc.addImage(logoImg.dataUrl, logoImg.format, margin, y + 1, logoW, drawH, undefined, 'FAST');
    }
    const textCenterX = pageWidth / 2;
    if (settings.foundationName) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(settings.foundationName.toUpperCase(), textCenterX, y + 4.5, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(settings.schoolName.toUpperCase(), textCenterX, y + 10.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const addrLines = doc.splitTextToSize(settings.schoolAddress || '-', contentWidth - 46);
    doc.text(addrLines, textCenterX, y + 15, { align: 'center' });
    const metaLine = [
      settings.npsn ? `NPSN: ${settings.npsn}` : '',
      settings.nsm ? `NSM: ${settings.nsm}` : '',
      settings.schoolEmail ? `Email: ${settings.schoolEmail}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const afterAddrY = y + 15 + addrLines.length * 3.2;
    if (metaLine) {
      doc.text(metaLine, textCenterX, afterAddrY, { align: 'center' });
    }
    y = Math.max(y + 23, afterAddrY + 3.5);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.8);
    doc.line(margin, y, pageWidth - margin, y);
    doc.setLineWidth(0.25);
    doc.line(margin, y + 1.1, pageWidth - margin, y + 1.1);
    y += 5.5;
  }

  // 2. Document Title & Metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('RINGKASAN LAPORAN HARIAN KEHADIRAN MADRASAH', pageWidth / 2, y, { align: 'center' });
  const titleW = doc.getTextWidth('RINGKASAN LAPORAN HARIAN KEHADIRAN MADRASAH');
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.45);
  doc.line(pageWidth / 2 - titleW / 2, y + 1.2, pageWidth / 2 + titleW / 2, y + 1.2);
  y += 5.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Hari/Tanggal: ${formatIndoDate(model.date)} (${model.dayStatusLabel})  ·  TA ${settings.academicYear}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 4;
  doc.text(
    `Sesi: ${model.sessionLabel}  ·  Unit: ${model.scopeLabel}  ·  ID Dok: ${model.documentId}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 6;

  // 3. KPI Summary Cards (6 cards in 1 row)
  const kpiGap = 2.5;
  const kpiCount = 6;
  const kpiW = (contentWidth - kpiGap * (kpiCount - 1)) / kpiCount;
  const kpiH = 15.5;
  const kpiItems: Array<{ label: string; value: string; accent: [number, number, number] }> = [
    { label: 'Total Aktif', value: String(model.overall.totalActive), accent: [30, 41, 59] },
    { label: 'Hadir + Pulang', value: String(model.overall.hadir + model.overall.pulang), accent: [15, 118, 110] },
    { label: 'Terlambat', value: String(model.overall.terlambat), accent: [180, 83, 9] },
    { label: 'Izin / Sakit', value: `${model.overall.izin} / ${model.overall.sakit}`, accent: [29, 78, 216] },
    { label: 'Alpha / Belum', value: `${model.overall.alpha} / ${model.overall.belumAbsen}`, accent: [190, 18, 60] },
    { label: 'Kehadiran', value: `${model.overall.attendanceRate}%`, accent: [15, 118, 110] },
  ];

  kpiItems.forEach((item, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, kpiW, kpiH, 1.5, 1.5, 'FD');
    doc.setFillColor(item.accent[0], item.accent[1], item.accent[2]);
    doc.rect(x, y, kpiW, 1.4, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + kpiW / 2, y + 5.8, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(item.accent[0], item.accent[1], item.accent[2]);
    doc.text(item.value, x + kpiW / 2, y + 12, { align: 'center' });
  });
  y += kpiH + 6;

  // 4. Rekap per Peran Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text('A. Rekapitulasi Berdasarkan Peran', margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['Peran / Kelompok', 'Total', 'Hadir', 'Telat', 'Pulang', 'Izin', 'Sakit', 'Alpha', 'Belum', '% Hadir']],
    body: model.byRole.map((r) => [
      r.label,
      r.totalActive,
      r.hadir,
      r.terlambat,
      r.pulang,
      r.izin,
      r.sakit,
      r.alpha,
      r.belumAbsen,
      `${r.attendanceRate}%`,
    ]),
    styles: { fontSize: 7.8, cellPadding: 2, lineColor: [203, 213, 225], lineWidth: 0.2 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold', halign: 'center' },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold' },
      1: { halign: 'center' },
      2: { halign: 'center' },
      3: { halign: 'center' },
      4: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
      9: { halign: 'center', fontStyle: 'bold' },
    },
    theme: 'grid',
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 6;

  // 5. Rekap per Kelas / Unit Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text('B. Rekapitulasi per Kelas / Unit', margin, y);
  y += 2;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['No', 'Kelas / Unit', 'Wali Kelas', 'Total', 'Hadir', 'Telat', 'Izin', 'Sakit', 'Alpha', 'Belum', '%']],
    body:
      model.byClass.length > 0
        ? model.byClass.map((c, idx) => [
            idx + 1,
            c.className,
            c.homeroomTeacher,
            c.totalActive,
            c.hadir + c.pulang,
            c.terlambat,
            c.izin,
            c.sakit,
            c.alpha,
            c.belumAbsen,
            `${c.attendanceRate}%`,
          ])
        : [['—', 'Tidak ada data aktif', '—', 0, 0, 0, 0, 0, 0, 0, '0%']],
    styles: { fontSize: 7.2, cellPadding: 1.6, lineColor: [203, 213, 225], lineWidth: 0.18 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold', halign: 'center' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      1: { halign: 'left', fontStyle: 'bold', cellWidth: 28 },
      2: { halign: 'left', cellWidth: 38 },
      3: { halign: 'center' },
      4: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'center' },
      9: { halign: 'center' },
      10: { halign: 'center', fontStyle: 'bold' },
    },
    theme: 'grid',
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = (doc as any).lastAutoTable.finalY + 6;

  // 6. Attention List (Terlambat / Izin / Sakit / Alpha)
  if (model.attentionRows.length > 0) {
    if (y > pageHeight - 62) {
      doc.addPage();
      y = 14;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    const suffix =
      model.attentionTotalCount > model.attentionRows.length
        ? ` (menampilkan ${model.attentionRows.length} dari ${model.attentionTotalCount})`
        : ` (${model.attentionTotalCount} orang)`;
    doc.text(`C. Daftar Catatan Khusus (Alpha, Sakit, Izin & Terlambat)${suffix}`, margin, y);
    y += 2;

    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [['No', 'NISN/NIP', 'Nama', 'Unit', 'Status', 'Jam', 'Keterangan']],
      body: model.attentionRows.map((row, idx) => [
        idx + 1,
        row.code,
        row.name,
        row.className,
        row.status,
        row.time,
        row.note,
      ]),
      styles: { fontSize: 7.0, cellPadding: 1.5, lineColor: [203, 213, 225], lineWidth: 0.18 },
      headStyles: { fillColor: [180, 83, 9], textColor: 255, fontStyle: 'bold', halign: 'center' },
      alternateRowStyles: { fillColor: [255, 251, 235] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        1: { halign: 'left', cellWidth: 22 },
        2: { halign: 'left', cellWidth: 42 },
        3: { halign: 'left', cellWidth: 24 },
        4: { halign: 'center', cellWidth: 20, fontStyle: 'bold' },
        5: { halign: 'center', cellWidth: 13 },
        6: { halign: 'left' },
      },
      theme: 'grid',
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = (doc as any).lastAutoTable.finalY + 8;
  } else {
    y += 3;
  }

  // 7. Principal Digital Signature Block + QR Verification Badge
  const sigBlockH = 44;
  if (y + sigBlockH > pageHeight - 16) {
    doc.addPage();
    y = 18;
  }

  // Left side: Digital Verification Box
  if (qrDataUrl) {
    const boxW = 74;
    const boxH = 27;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y + 6, boxW, boxH, 1.5, 1.5, 'FD');
    doc.addImage(qrDataUrl, 'PNG', margin + 2.5, y + 8.5, 22, 22, undefined, 'FAST');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(15, 118, 110);
    doc.text('VERIFIKASI DIGITAL', margin + 27, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    doc.text(`ID: ${model.documentId}`, margin + 27, y + 16.5);
    doc.text(`Tanggal: ${model.date}`, margin + 27, y + 20.2);
    doc.text('Dokumen sah dihasilkan', margin + 27, y + 24.3);
    doc.text('otomatis oleh sistem.', margin + 27, y + 27.6);
  }

  // Right side: Kepala Madrasah signature
  const sigCenterX = pageWidth - margin - 34;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${model.cityName}, ${formatIndoDate(model.date, false)}`, sigCenterX, y + 4, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(`Kepala ${settings.schoolName},`, sigCenterX, y + 8.8, { align: 'center' });

  if (signatureImg) {
    const ratio = signatureImg.height / signatureImg.width;
    const maxW = 42;
    const maxH = 19;
    let drawW = maxW;
    let drawH = drawW * ratio;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH / ratio;
    }
    doc.addImage(
      signatureImg.dataUrl,
      signatureImg.format,
      sigCenterX - drawW / 2,
      y + 10.5 + (maxH - drawH) / 2,
      drawW,
      drawH,
      undefined,
      'FAST'
    );
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const pName = settings.principalName || 'Kepala Madrasah';
  doc.text(pName, sigCenterX, y + 33.5, { align: 'center' });
  const nameW = doc.getTextWidth(pName);
  doc.setLineWidth(0.3);
  doc.line(sigCenterX - nameW / 2, y + 34.4, sigCenterX + nameW / 2, y + 34.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(71, 85, 105);
  const nipText =
    settings.principalNip && settings.principalNip.trim() && settings.principalNip.trim() !== '-'
      ? `NIP. ${settings.principalNip.trim()}`
      : 'Kepala Madrasah';
  doc.text(nipText, sigCenterX, y + 38.2, { align: 'center' });

  // 8. Footer on every page
  const pageCount = doc.getNumberOfPages();
  const stamp = formatWibTimestamp(new Date());
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 10.5, pageWidth - margin, pageHeight - 10.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dicetak otomatis oleh AbsensiQR ${settings.schoolName} · ${stamp} · ID ${model.documentId}`,
      margin,
      pageHeight - 6.5
    );
    doc.text(`Halaman ${p} / ${pageCount}`, pageWidth - margin, pageHeight - 6.5, { align: 'right' });
  }

  const filename = buildDailyPdfFilename(
    settings.schoolName,
    model.date,
    model.classFilter === 'all' ? model.sessionFilter : model.classFilter
  );
  doc.save(filename);
  return { filename, documentId: model.documentId };
}
