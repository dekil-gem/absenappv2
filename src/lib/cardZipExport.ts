/**
 * Client-side high-resolution QR card PNG generator & ZIP packager.
 * Produces clean, printable PNGs grouped into folders by Class/Unit
 * with standardized filenames: <Kelas>/<001>_<NISN>_<Nama>_Depan.png
 */
import type { CardSizePreset } from './cardPresets';
import { isCustomPhotoUrl } from './photoUtils';
import { generateQrDataUrl } from './qr';
import { getPersonCodeLabel, getTimeZoneShortLabel, getTodayDateString, resolveCardDesign } from '../shared/rules';
import { ACCENT_PRESETS, type PersonRecord, type PublicSettings } from '../shared/types';

function slugName(raw: string, maxLen = 40): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'data').slice(0, maxLen);
}

export function buildCardZipEntryName(
  person: PersonRecord,
  index: number,
  side: 'Depan' | 'Belakang'
): string {
  const folder = slugName(person.className || person.type, 28);
  const seq = String(index + 1).padStart(3, '0');
  const code = slugName(person.code || 'tanpa_id', 20);
  const name = slugName(person.name || 'tanpa_nama', 36);
  return `${folder}/${seq}_${code}_${name}_${side}.png`;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 2,
  align: CanvasTextAlign = 'left'
): number {
  ctx.textAlign = align;
  const words = text.trim().split(/\s+/);
  let line = '';
  let lines = 0;
  let curY = y;

  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      lines++;
      curY += lineHeight;
      line = words[i];
      if (lines >= maxLines - 1) {
        const rest = [line, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}...`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        ctx.fillText(clipped === rest ? rest : `${clipped}...`, x, curY);
        return curY + lineHeight;
      }
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const ir = img.width / img.height;
  const dr = dw / dh;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (ir > dr) {
    sw = img.height * dr;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / dr;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

/** Draws a crisp matching Muslim madrasah avatar onto Canvas when a person has no custom photo. */
function drawGenderAvatarCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  gender: 'L' | 'P',
  accent: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 100, h / 128);

  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  if (gender === 'P') {
    grad.addColorStop(0, '#ecfdf5');
    grad.addColorStop(1, '#bae6fd');
  } else {
    grad.addColorStop(0, '#f1f5f9');
    grad.addColorStop(1, '#a7f3d0');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 100, 128);

  if (gender === 'P') {
    // Shoulders
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(12, 96, 28, 84, 50, 84);
    ctx.bezierCurveTo(72, 84, 88, 96, 88, 128);
    ctx.closePath();
    ctx.fill();

    // Hijab outer
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(21, 56);
    ctx.bezierCurveTo(21, 26, 33, 17, 50, 17);
    ctx.bezierCurveTo(67, 17, 79, 26, 79, 56);
    ctx.lineTo(84, 89);
    ctx.bezierCurveTo(85, 95, 76, 105, 50, 109);
    ctx.bezierCurveTo(24, 105, 15, 95, 16, 89);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Accent trim
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(22, 87);
    ctx.bezierCurveTo(32, 97, 42, 101, 50, 102);
    ctx.bezierCurveTo(58, 101, 68, 97, 78, 87);
    ctx.stroke();

    // Face
    ctx.fillStyle = '#fbd7bd';
    ctx.beginPath();
    ctx.ellipse(50, 54, 18, 21, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hijab pin
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(50, 83.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(42.5, 52.5, 2.4, 2.7, 0, 0, Math.PI * 2);
    ctx.ellipse(57.5, 52.5, 2.4, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Smile
    ctx.strokeStyle = 'rgba(154,52,18,0.68)';
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(44.5, 62.5);
    ctx.quadraticCurveTo(50, 67.2, 55.5, 62.5);
    ctx.stroke();
  } else {
    // Shirt
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(12, 96, 27, 83, 50, 83);
    ctx.bezierCurveTo(73, 83, 88, 96, 88, 128);
    ctx.closePath();
    ctx.fill();

    // Vest shoulders
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(12, 128);
    ctx.bezierCurveTo(12, 96, 25, 85, 38, 85);
    ctx.lineTo(44, 128);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(88, 128);
    ctx.bezierCurveTo(88, 96, 75, 85, 62, 85);
    ctx.lineTo(56, 128);
    ctx.closePath();
    ctx.fill();

    // Tie
    ctx.beginPath();
    ctx.moveTo(47, 93);
    ctx.lineTo(53, 93);
    ctx.lineTo(54, 114);
    ctx.lineTo(50, 119);
    ctx.lineTo(46, 114);
    ctx.closePath();
    ctx.fill();

    // Neck & Ears
    ctx.fillStyle = '#f3c6a5';
    ctx.fillRect(43, 72, 14, 16);
    ctx.beginPath();
    ctx.ellipse(30, 54, 3.4, 5, 0, 0, Math.PI * 2);
    ctx.ellipse(70, 54, 3.4, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Face
    ctx.fillStyle = '#fbd4b6';
    ctx.beginPath();
    ctx.ellipse(50, 53, 19.5, 22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Peci
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(27, 36);
    ctx.bezierCurveTo(27, 23, 33, 17, 50, 17);
    ctx.bezierCurveTo(67, 17, 73, 23, 73, 36);
    ctx.lineTo(71, 42);
    ctx.quadraticCurveTo(50, 36, 29, 42);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(251,191,36,0.7)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(29.5, 39.2);
    ctx.quadraticCurveTo(50, 35, 70.5, 39.2);
    ctx.stroke();

    // Eyes
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(42, 52, 2.4, 2.7, 0, 0, Math.PI * 2);
    ctx.ellipse(58, 52, 2.4, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Smile
    ctx.strokeStyle = 'rgba(154,52,18,0.68)';
    ctx.lineWidth = 1.75;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(44, 62.5);
    ctx.quadraticCurveTo(50, 67.5, 56, 62.5);
    ctx.stroke();
  }

  ctx.restore();
}

async function renderCardFrontCanvas(
  person: PersonRecord,
  settings: PublicSettings,
  preset: CardSizePreset,
  cardBgImg: HTMLImageElement | null,
  logoImg: HTMLImageElement | null,
  sigImg: HTMLImageElement | null
): Promise<HTMLCanvasElement> {
  // High-res output scaled from mm (~10 px/mm ≈ 254 DPI)
  const scale = 10;
  const W = Math.round(preset.widthMm * scale);
  const H = Math.round(preset.heightMm * scale);
  const design = resolveCardDesign(settings, person.type);
  const accent =
    design.theme === 'navy_gold'
      ? '#0f2942'
      : design.theme === 'emerald_gold'
        ? '#064e3b'
        : (ACCENT_PRESETS[settings.accentColor] ?? ACCENT_PRESETS.emerald).hex;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  if (cardBgImg) {
    drawCoverImage(ctx, cardBgImg, 0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.fillRect(0, 0, W, H);
  }

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(2, scale * 0.25);
  ctx.strokeRect(1, 1, W - 2, H - 2);

  const qrUrl = await generateQrDataUrl(person.qrValue, Math.max(360, Math.round(Math.min(W, H) * 0.6)));
  const qrImg = await loadImageSafe(qrUrl);
  const photoImg = isCustomPhotoUrl(person.photoUrl) ? await loadImageSafe(person.photoUrl) : null;

  const pad = Math.round(Math.min(W, H) * 0.055);
  const isPortrait = preset.layoutVariant === 'portrait';
  const isMini = preset.layoutVariant === 'mini';

  // Header
  const headerH = isPortrait ? Math.round(H * 0.13) : isMini ? Math.round(H * 0.17) : Math.round(H * 0.2);
  ctx.fillStyle = accent;
  ctx.fillRect(0, headerH, W, Math.max(3, Math.round(scale * 0.45)));

  const logoSize = Math.round(headerH * 0.72);
  const logoY = Math.round((headerH - logoSize) / 2);
  if (logoImg) {
    ctx.drawImage(logoImg, pad, logoY, logoSize, logoSize);
  }
  const textX = logoImg ? pad + logoSize + Math.round(pad * 0.5) : pad;
  ctx.fillStyle = accent;
  ctx.font = `700 ${Math.round(headerH * 0.3)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(settings.schoolName, textX, Math.round(headerH * 0.2), W - textX - pad);

  ctx.fillStyle = '#475569';
  ctx.font = `500 ${Math.round(headerH * 0.2)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(
    isMini ? `${design.badgeLabel} · TA ${settings.academicYear}` : design.cardTitle,
    textX,
    Math.round(headerH * 0.56),
    W - textX - pad
  );

  if (isMini) {
    const qrSide = Math.round(Math.min(W - pad * 3, H * 0.5));
    const qrX = Math.round((W - qrSide) / 2);
    const qrY = headerH + Math.round((H - headerH) * 0.08);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    drawRoundedRect(ctx, qrX - 8, qrY - 8, qrSide + 16, qrSide + 16, 10);
    ctx.fill();
    ctx.stroke();
    if (qrImg) ctx.drawImage(qrImg, qrX, qrY, qrSide, qrSide);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(W * 0.068)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    drawWrappedText(ctx, person.name, W / 2, qrY + qrSide + pad * 0.8, W - pad * 1.5, Math.round(W * 0.08), 2, 'center');
    ctx.fillStyle = '#475569';
    ctx.font = `500 ${Math.round(W * 0.048)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${person.className} · ${person.code}`, W / 2, H - pad * 1.5, W - pad * 1.5);
    return canvas;
  }

  if (isPortrait) {
    const photoW = Math.round(W * 0.34);
    const photoH = Math.round(photoW * 1.28);
    const photoX = Math.round((W - photoW) / 2);
    const photoY = headerH + pad;
    drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 8);
    ctx.save();
    ctx.clip();
    if (photoImg) {
      drawCoverImage(ctx, photoImg, photoX, photoY, photoW, photoH);
    } else {
      drawGenderAvatarCanvas(ctx, photoX, photoY, photoW, photoH, person.gender, accent);
    }
    ctx.restore();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 8);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(W * 0.062)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    let nextY = drawWrappedText(ctx, person.name, W / 2, photoY + photoH + pad * 0.6, W - pad * 2, Math.round(W * 0.072), 2, 'center');

    ctx.fillStyle = '#334155';
    ctx.font = `500 ${Math.round(W * 0.044)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${person.type === 'guru' ? 'NIP' : person.type === 'tendik' ? 'ID' : 'NISN'}: ${person.code}`, W / 2, nextY + 4, W - pad * 2);
    nextY += Math.round(W * 0.06);

    ctx.fillStyle = '#1e293b';
    ctx.font = `600 ${Math.round(W * 0.046)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(person.type === 'siswa' ? `Kelas ${person.className}` : person.className, W / 2, nextY + 4, W - pad * 2);

    const footerH = Math.round(H * 0.11);
    const qrSpace = H - footerH - nextY - pad * 2;
    const qrSide = Math.max(80, Math.min(Math.round(W * 0.56), Math.round(qrSpace)));
    const qrX = Math.round((W - qrSide) / 2);
    const qrY = nextY + pad * 0.7;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    drawRoundedRect(ctx, qrX - 8, qrY - 8, qrSide + 16, qrSide + 16, 10);
    ctx.fill();
    ctx.stroke();
    if (qrImg) ctx.drawImage(qrImg, qrX, qrY, qrSide, qrSide);

    ctx.fillStyle = '#475569';
    ctx.font = `500 ${Math.round(W * 0.035)}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(person.qrValue, W / 2, qrY + qrSide + 14, W - pad * 2);

    // Footer
    const fy = H - footerH;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, fy);
    ctx.lineTo(W - pad, fy);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${Math.round(W * 0.034)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(`TA ${settings.academicYear}`, pad, fy + pad * 0.45);
    ctx.fillStyle = '#0f172a';
    ctx.font = `600 ${Math.round(W * 0.036)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(settings.principalName, pad, fy + pad * 0.95, W - pad * 3);
    if (sigImg) {
      ctx.drawImage(sigImg, W - pad - Math.round(W * 0.24), fy + 8, Math.round(W * 0.24), Math.round(footerH * 0.7));
    }
    return canvas;
  }

  // Landscape (KTP / Name Tag)
  const contentY = headerH + pad;
  const contentH = H - contentY - pad;
  const qrSide = Math.round(Math.min(contentH * 0.88, W * 0.28));
  const qrX = W - pad - qrSide;
  const qrY = contentY + Math.round((contentH - qrSide) / 2) - 8;

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, qrX - 8, qrY - 8, qrSide + 16, qrSide + 28, 10);
  ctx.fill();
  ctx.stroke();
  if (qrImg) ctx.drawImage(qrImg, qrX, qrY, qrSide, qrSide);

  ctx.fillStyle = '#475569';
  ctx.font = `500 ${Math.round(W * 0.017)}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(person.qrValue, qrX + qrSide / 2, qrY + qrSide + 4, qrSide);

  const photoW = Math.round(W * 0.175);
  const photoH = Math.round(photoW * 1.28);
  const photoX = pad;
  const photoY = contentY + Math.round((contentH - photoH) / 2);

  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 8);
  ctx.save();
  ctx.clip();
  if (photoImg) {
    drawCoverImage(ctx, photoImg, photoX, photoY, photoW, photoH);
  } else {
    drawGenderAvatarCanvas(ctx, photoX, photoY, photoW, photoH, person.gender, accent);
  }
  ctx.restore();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, photoX, photoY, photoW, photoH, 8);
  ctx.stroke();

  const infoX = photoX + photoW + Math.round(pad * 0.7);
  const infoW = qrX - infoX - pad;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(W * 0.031)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  let iy = drawWrappedText(ctx, person.name, infoX, contentY + 6, infoW, Math.round(W * 0.037), 2, 'left');

  ctx.fillStyle = '#334155';
  ctx.font = `500 ${Math.round(W * 0.022)}px "IBM Plex Mono", monospace`;
  ctx.fillText(`${getPersonCodeLabel(person.type)}: ${person.code}`, infoX, iy + 8, infoW);
  iy += Math.round(W * 0.031);

  ctx.fillStyle = '#1e293b';
  ctx.font = `600 ${Math.round(W * 0.023)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(`${person.type === 'siswa' ? 'Kelas' : 'Unit'}: ${person.className}`, infoX, iy + 8, infoW);
  iy += Math.round(W * 0.031);

  ctx.fillStyle = '#64748b';
  ctx.font = `500 ${Math.round(W * 0.019)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(`Tahun Ajaran ${settings.academicYear}`, infoX, iy + 8, infoW);

  // Principal sign block bottom
  const sigY = H - pad - Math.round(H * 0.19);
  ctx.fillStyle = '#64748b';
  ctx.font = `500 ${Math.round(W * 0.017)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText('Kepala Madrasah,', infoX, sigY);
  if (sigImg) {
    ctx.drawImage(sigImg, infoX, sigY + Math.round(H * 0.035), Math.round(W * 0.14), Math.round(H * 0.1));
  }
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(W * 0.02)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(settings.principalName, infoX, H - pad - Math.round(H * 0.045), infoW);

  return canvas;
}

async function renderCardBackCanvas(
  person: PersonRecord,
  settings: PublicSettings,
  preset: CardSizePreset,
  cardBgImg: HTMLImageElement | null,
  sigImg: HTMLImageElement | null
): Promise<HTMLCanvasElement> {
  const scale = 10;
  const W = Math.round(preset.widthMm * scale);
  const H = Math.round(preset.heightMm * scale);
  const design = resolveCardDesign(settings, person.type);
  const accent =
    design.theme === 'navy_gold'
      ? '#0f2942'
      : design.theme === 'emerald_gold'
        ? '#064e3b'
        : (ACCENT_PRESETS[settings.accentColor] ?? ACCENT_PRESETS.emerald).hex;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  if (cardBgImg) {
    drawCoverImage(ctx, cardBgImg, 0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.90)';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = Math.max(2, scale * 0.25);
  ctx.strokeRect(1, 1, W - 2, H - 2);

  const pad = Math.round(Math.min(W, H) * 0.06);
  const barH = Math.round(Math.min(W, H) * 0.12);
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, barH, 6);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(barH * 0.42)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(design.backTitle, W / 2, pad + barH / 2, W - pad * 3);

  const rules = design.rules.map((line, idx) => `${idx + 1}. ${line}`);
  ctx.fillStyle = '#334155';
  const baseFont = Math.round(Math.min(W, H) * 0.044);
  ctx.font = `500 ${baseFont}px "Plus Jakarta Sans", sans-serif`;
  ctx.textBaseline = 'top';
  let ry = pad * 2 + barH;
  for (const line of rules) {
    ry = drawWrappedText(ctx, line, pad, ry, W - pad * 2, Math.round(baseFont * 1.45), 2, 'left');
    ry += Math.round(baseFont * 0.2);
  }

  // Info Box
  const infoBoxY = Math.max(ry + 8, Math.round(H * 0.58));
  const infoBoxH = Math.round(H * 0.2);
  ctx.fillStyle = 'rgba(241,245,249,0.9)';
  ctx.strokeStyle = '#cbd5e1';
  drawRoundedRect(ctx, pad, infoBoxY, W - pad * 2, infoBoxH, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(baseFont * 0.92)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(settings.schoolName, pad + 14, infoBoxY + 12, W - pad * 2 - 28);
  ctx.fillStyle = '#475569';
  ctx.font = `500 ${Math.round(baseFont * 0.78)}px "IBM Plex Mono", monospace`;
  ctx.fillText(
    `Masuk ${settings.checkInStart}–${settings.checkInLate} | Pulang ${settings.checkOutStart} ${getTimeZoneShortLabel(settings.timeZone)}`,
    pad + 14,
    infoBoxY + 14 + Math.round(baseFont * 1.25),
    W - pad * 2 - 28
  );

  // Signature Footer
  const footY = H - pad - Math.round(H * 0.14);
  if (sigImg) {
    ctx.drawImage(sigImg, W - pad - Math.round(W * 0.28), footY - 8, Math.round(W * 0.24), Math.round(H * 0.1));
  }
  ctx.fillStyle = '#475569';
  ctx.font = `500 ${Math.round(baseFont * 0.78)}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(`${person.name} · ${person.code}`, pad, footY + Math.round(H * 0.04), W * 0.6);
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.round(baseFont * 0.8)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(`Kepala: ${settings.principalName}`, pad, footY + Math.round(H * 0.095), W * 0.65);

  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Gagal membuat gambar PNG kartu QR.'));
    }, 'image/png');
  });
}

export async function exportCardsToZip(params: {
  people: PersonRecord[];
  settings: PublicSettings;
  preset: CardSizePreset;
  cardBgUrl: string;
  includeBack: boolean;
  onProgress?: (current: number, total: number, currentName: string) => void;
}): Promise<{ filename: string; count: number }> {
  const { people, settings, preset, cardBgUrl, includeBack, onProgress } = params;
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  const sorted = [...people].sort((a, b) => {
    const c = a.className.localeCompare(b.className, 'id');
    if (c !== 0) return c;
    const code = a.code.localeCompare(b.code, 'id');
    if (code !== 0) return code;
    return a.name.localeCompare(b.name, 'id');
  });

  const siswaDesign = resolveCardDesign(settings, 'siswa');
  const guruDesign = resolveCardDesign(settings, 'guru');

  const [fallbackBgImg, siswaBgImg, guruBgImg, logoImg, sigImg] = await Promise.all([
    loadImageSafe(cardBgUrl),
    loadImageSafe(siswaDesign.bgUrl || cardBgUrl),
    loadImageSafe(guruDesign.bgUrl || cardBgUrl),
    loadImageSafe(settings.assets.logoUrl),
    loadImageSafe(settings.assets.signatureUrl),
  ]);

  const total = sorted.length;
  for (let i = 0; i < total; i++) {
    const p = sorted[i];
    onProgress?.(i + 1, total, p.name);
    const roleBgImg = (p.type === 'siswa' ? siswaBgImg : guruBgImg) ?? fallbackBgImg;

    const frontCanvas = await renderCardFrontCanvas(p, settings, preset, roleBgImg, logoImg, sigImg);
    const frontBlob = await canvasToBlob(frontCanvas);
    zip.file(buildCardZipEntryName(p, i, 'Depan'), frontBlob);

    if (includeBack) {
      const backCanvas = await renderCardBackCanvas(p, settings, preset, roleBgImg, sigImg);
      const backBlob = await canvasToBlob(backCanvas);
      zip.file(buildCardZipEntryName(p, i, 'Belakang'), backBlob);
    }
  }

  zip.file(
    'BACA_SAYA.txt',
    [
      `Paket Foto Kartu QR - ${settings.schoolName}`,
      `Tahun Ajaran: ${settings.academicYear}`,
      `Tanggal Ekspor: ${getTodayDateString()}`,
      `Ukuran Preset: ${preset.label} (${preset.dimensionLabel})`,
      `Total Data: ${total} kartu${includeBack ? ' (Depan + Belakang)' : ' (Sisi Depan)'}`,
      '',
      'Aturan penamaan berkas:',
      '  <Kelas_atau_Unit>/<No_Urut>_<NISN_NIP>_<Nama_Lengkap>_<Sisi>.png',
      '',
      'File ini berformat .zip agar bisa dibuka langsung di Windows, Mac, Android, maupun iPhone.',
    ].join('\n')
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `KartuQR_${slugName(settings.schoolName, 24)}_${getTodayDateString()}.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return { filename, count: total };
}
