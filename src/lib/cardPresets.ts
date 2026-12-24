export type CardPrintSide = 'front' | 'both_paired' | 'both_duplex';

export type CardSizePresetId =
  | 'ktp'
  | 'nametag_saku'
  | 'id_vertical'
  | 'lanyard_b2'
  | 'lanyard_b3'
  | 'mini_qr';

export interface CardSizePreset {
  id: CardSizePresetId;
  label: string;
  shortLabel: string;
  dimensionLabel: string;
  description: string;
  widthMm: number;
  heightMm: number;
  orientation: 'landscape' | 'portrait';
  layoutVariant: 'landscape' | 'portrait' | 'mini';
  defaultHasSlot: boolean;
  /** Number of single-face cards per row on A4 portrait (190mm printable width) */
  duplexCols: number;
  /** Max photo/QR sizing in px calibrated to mm size so nothing overflows */
  qrSizePx: number;
  photoWidthPx: number;
  photoHeightPx: number;
}

export const CARD_SIZE_PRESETS: CardSizePreset[] = [
  {
    id: 'ktp',
    label: 'Kartu Identitas / KTP (CR80)',
    shortLabel: 'KTP / CR80',
    dimensionLabel: '85,6 × 54 mm',
    description: 'Standar kartu PVC / ATM horizontal, pas di dompet atau holder KTP.',
    widthMm: 85.6,
    heightMm: 54,
    orientation: 'landscape',
    layoutVariant: 'landscape',
    defaultHasSlot: false,
    duplexCols: 2,
    qrSizePx: 88,
    photoWidthPx: 54,
    photoHeightPx: 70,
  },
  {
    id: 'nametag_saku',
    label: 'Name Tag Saku (Horizontal)',
    shortLabel: 'Name Tag Saku',
    dimensionLabel: '90 × 60 mm',
    description: 'Ukuran horizontal sedikit lebih lega untuk jepit saku atau lanyard lebar.',
    widthMm: 90,
    heightMm: 60,
    orientation: 'landscape',
    layoutVariant: 'landscape',
    defaultHasSlot: true,
    duplexCols: 2,
    qrSizePx: 98,
    photoWidthPx: 58,
    photoHeightPx: 76,
  },
  {
    id: 'id_vertical',
    label: 'ID Card Vertikal (CR80 Potret)',
    shortLabel: 'ID Vertikal',
    dimensionLabel: '54 × 85,6 mm',
    description: 'Standar ID card gantung potret untuk holder plastik CR80.',
    widthMm: 54,
    heightMm: 85.6,
    orientation: 'portrait',
    layoutVariant: 'portrait',
    defaultHasSlot: true,
    duplexCols: 3,
    qrSizePx: 90,
    photoWidthPx: 54,
    photoHeightPx: 68,
  },
  {
    id: 'lanyard_b2',
    label: 'Gantungan Kartu B2 (Sedang)',
    shortLabel: 'Lanyard B2',
    dimensionLabel: '70 × 100 mm',
    description: 'Ukuran gantungan tali / panitia B2 yang populer untuk siswa dan guru.',
    widthMm: 70,
    heightMm: 100,
    orientation: 'portrait',
    layoutVariant: 'portrait',
    defaultHasSlot: true,
    duplexCols: 2,
    qrSizePx: 112,
    photoWidthPx: 66,
    photoHeightPx: 84,
  },
  {
    id: 'lanyard_b3',
    label: 'Gantungan Kartu B3 (Besar)',
    shortLabel: 'Lanyard B3',
    dimensionLabel: '85 × 115 mm',
    description: 'Ukuran besar untuk kejelasan maksimal nama, foto, dan kode QR.',
    widthMm: 85,
    heightMm: 115,
    orientation: 'portrait',
    layoutVariant: 'portrait',
    defaultHasSlot: true,
    duplexCols: 2,
    qrSizePx: 128,
    photoWidthPx: 76,
    photoHeightPx: 96,
  },
  {
    id: 'mini_qr',
    label: 'Gantungan Kunci / Mini QR',
    shortLabel: 'Tag Mini QR',
    dimensionLabel: '45 × 70 mm',
    description: 'Tag ringkas untuk gantungan kunci, tas sekolah, atau scan cepat.',
    widthMm: 45,
    heightMm: 70,
    orientation: 'portrait',
    layoutVariant: 'mini',
    defaultHasSlot: true,
    duplexCols: 4,
    qrSizePx: 108,
    photoWidthPx: 0,
    photoHeightPx: 0,
  },
];

export const PRINT_SIDE_OPTIONS: Array<{
  id: CardPrintSide;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    id: 'front',
    label: 'Depan Saja',
    shortLabel: 'Depan',
    hint: 'Hanya mencetak sisi depan kartu (hemat kertas).',
  },
  {
    id: 'both_paired',
    label: 'Depan & Belakang (Berdampingan)',
    shortLabel: 'Depan + Belakang (Lipat)',
    hint: 'Depan dan belakang diletakkan berdampingan — cocok dilipat lalu dilaminating.',
  },
  {
    id: 'both_duplex',
    label: 'Depan & Belakang (Bolak-Balik)',
    shortLabel: 'Bolak-Balik (Duplex)',
    hint: 'Halaman 1 berisi sisi depan, halaman berikutnya sisi belakang terbalik otomatis agar sejajar saat cetak bolak-balik.',
  },
];

export function getCardPreset(id: CardSizePresetId): CardSizePreset {
  return CARD_SIZE_PRESETS.find((preset) => preset.id === id) ?? CARD_SIZE_PRESETS[0];
}

/**
 * Splits items into fixed-size rows and reverses each row for duplex long-edge flip printing,
 * padding empty slots on the left so back faces align directly behind their matching front face.
 */
export function buildDuplexBackPages<T>(
  items: T[],
  columns: number,
  rowsPerPage: number
): Array<Array<Array<T | null>>> {
  const safeCols = Math.max(1, Math.floor(columns));
  const safeRows = Math.max(1, Math.floor(rowsPerPage));
  const perPage = safeCols * safeRows;
  const pages: Array<Array<Array<T | null>>> = [];

  for (let offset = 0; offset < items.length; offset += perPage) {
    const chunk = items.slice(offset, offset + perPage);
    const rows: Array<Array<T | null>> = [];
    for (let r = 0; r < chunk.length; r += safeCols) {
      const row: Array<T | null> = chunk.slice(r, r + safeCols);
      while (row.length < safeCols) {
        row.push(null);
      }
      rows.push(row.reverse());
    }
    pages.push(rows);
  }
  return pages;
}

/** Splits items into printable A4 pages so front & back pages always align 1:1. */
export function paginateCards<T>(
  items: T[],
  columns: number,
  rowsPerPage: number
): T[][] {
  const safeCols = Math.max(1, Math.floor(columns));
  const safeRows = Math.max(1, Math.floor(rowsPerPage));
  const perPage = safeCols * safeRows;
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) {
    pages.push(items.slice(i, i + perPage));
  }
  return pages;
}

/** Calculates how many rows fit cleanly inside A4 portrait printable height (285mm with 6mm margins). */
export function getRowsPerA4Page(preset: CardSizePreset, gapMm = 2.5): number {
  const usableHeightMm = 280;
  const raw = Math.floor((usableHeightMm + gapMm) / (preset.heightMm + gapMm));
  return Math.max(1, raw);
}

/** Checks if a paired (front + back side-by-side) fits horizontally inside A4 portrait (196mm). */
export function canPairSideBySideOnA4(preset: CardSizePreset, gapMm = 0): boolean {
  const usableWidthMm = 196;
  return preset.widthMm * 2 + gapMm <= usableWidthMm;
}

export type CardPaperPresetId = 'a4' | 'f4' | 'pvc_single';

export interface CardPaperPreset {
  id: CardPaperPresetId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
  marginXMm: number;
  marginYMm: number;
  description: string;
}

export const CARD_PAPER_PRESETS: CardPaperPreset[] = [
  {
    id: 'a4',
    label: 'A4 Standar (210 × 297 mm)',
    shortLabel: 'Kertas A4',
    widthMm: 210,
    heightMm: 297,
    marginXMm: 7,
    marginYMm: 7,
    description: 'Muat 10 kartu KTP/CR80 (2 × 5) dengan margin rapi untuk laminating atau kertas PVC.',
  },
  {
    id: 'f4',
    label: 'F4 / Folio Madrasah (215 × 330 mm)',
    shortLabel: 'Kertas F4 / Folio',
    widthMm: 215,
    heightMm: 330,
    marginXMm: 7,
    marginYMm: 7,
    description: 'Muat 10 kartu KTP/CR80 (2 × 5) dengan ruang header kelas & margin potong ekstra lega.',
  },
  {
    id: 'pvc_single',
    label: 'PVC Tray / Satuan (1 Kartu per Hal.)',
    shortLabel: 'PVC Tray Satuan',
    widthMm: 85.6,
    heightMm: 54,
    marginXMm: 0,
    marginYMm: 0,
    description: 'Satu kartu penuh per halaman untuk printer ID card / tray PVC langsung.',
  },
];

export const CARD_GAP_OPTIONS = [
  { value: 0, label: 'Rapat (0 mm)' },
  { value: 2.5, label: 'Standar (2,5 mm)' },
  { value: 4, label: 'Lega (4 mm)' },
] as const;

export function getCardPaperPreset(id: CardPaperPresetId): CardPaperPreset {
  return CARD_PAPER_PRESETS.find((p) => p.id === id) ?? CARD_PAPER_PRESETS[0];
}

export interface BatchGridLayout {
  cols: number;
  rows: number;
  perPage: number;
  gapMm: number;
  paper: CardPaperPreset;
}

export function getBatchGridLayout(
  preset: CardSizePreset,
  paperId: CardPaperPresetId,
  gapMm = 2.5,
  reserveHeaderMm = 0
): BatchGridLayout {
  const paper = getCardPaperPreset(paperId);
  if (paper.id === 'pvc_single') {
    return {
      cols: 1,
      rows: 1,
      perPage: 1,
      gapMm: 0,
      paper,
    };
  }
  const safeGap = Math.max(0, Math.min(8, Number.isFinite(gapMm) ? gapMm : 2.5));
  const usableWidth = paper.widthMm - paper.marginXMm * 2;
  const usableHeight = Math.max(preset.heightMm, paper.heightMm - paper.marginYMm * 2 - reserveHeaderMm);
  const cols = Math.max(1, Math.floor((usableWidth + safeGap) / (preset.widthMm + safeGap)));
  const rows = Math.max(1, Math.floor((usableHeight + safeGap) / (preset.heightMm + safeGap)));
  return {
    cols,
    rows,
    perPage: cols * rows,
    gapMm: safeGap,
    paper,
  };
}

/** Extracts normalized grade level ('X' | 'XI' | 'XII' | 'STAFF' | 'OTHER') from a class name. */
export function extractGradeLevel(className: string): 'X' | 'XI' | 'XII' | 'STAFF' | 'OTHER' {
  const clean = (className || '').trim().toUpperCase();
  if (clean.includes('DEWAN GURU') || clean.includes('STAF TU') || clean.includes('TENDIK')) {
    return 'STAFF';
  }
  if (/^XII(\b|[\s\-_/.]|$)/.test(clean) || /^12(\b|[\s\-_/.]|$)/.test(clean)) return 'XII';
  if (/^XI(\b|[\s\-_/.]|$)/.test(clean) || /^11(\b|[\s\-_/.]|$)/.test(clean)) return 'XI';
  if (/^X(\b|[\s\-_/.]|$)/.test(clean) || /^10(\b|[\s\-_/.]|$)/.test(clean)) return 'X';
  return 'OTHER';
}

export interface BatchPrintSheet<T> {
  label: string;
  pageIndexInGroup: number;
  totalPagesInGroup: number;
  items: T[];
  backRows?: Array<Array<T | null>>;
}

/**
 * Builds print sheets either continuously or separated cleanly per class so
 * batch printing multiple classes starts each class on a fresh sheet.
 */
export function buildBatchPrintSheets<T extends { className: string }>(
  items: T[],
  cols: number,
  rowsPerPage: number,
  splitByClass: boolean,
  includeDuplexBack = false
): BatchPrintSheet<T>[] {
  if (items.length === 0) return [];
  const groups: Array<{ label: string; members: T[] }> = [];
  if (!splitByClass) {
    groups.push({ label: '', members: items });
  } else {
    const byClass = new Map<string, T[]>();
    for (const item of items) {
      const key = item.className || 'Lainnya';
      const arr = byClass.get(key);
      if (arr) arr.push(item);
      else byClass.set(key, [item]);
    }
    for (const [label, members] of byClass.entries()) {
      groups.push({ label, members });
    }
  }

  const sheets: BatchPrintSheet<T>[] = [];
  for (const group of groups) {
    const frontPages = paginateCards(group.members, cols, rowsPerPage);
    const backPages = includeDuplexBack
      ? buildDuplexBackPages(group.members, cols, rowsPerPage)
      : [];
    frontPages.forEach((pageItems, idx) => {
      sheets.push({
        label: group.label,
        pageIndexInGroup: idx + 1,
        totalPagesInGroup: frontPages.length,
        items: pageItems,
        backRows: includeDuplexBack ? backPages[idx] : undefined,
      });
    });
  }
  return sheets;
}

