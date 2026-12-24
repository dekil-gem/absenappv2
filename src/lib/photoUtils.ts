/**
 * Helpers for QR card photo validation, compression, ZIP extraction,
 * legacy default detection, and flexible matching rules (per person,
 * per group/class, sequence/alphabetical, or entire school).
 */
import JSZip from 'jszip';
import type { PersonRecord } from '../shared/types';

/** Returns true only when photoUrl is a real uploaded/custom photo (not empty or legacy static placeholder). */
export function isCustomPhotoUrl(photoUrl: string | undefined | null): boolean {
  const val = (photoUrl ?? '').trim();
  if (!val) return false;
  if (val.includes('/src/assets/images/avatar_student_male_')) return false;
  if (val.includes('/src/assets/images/avatar_student_female_')) return false;
  return true;
}

/**
 * Compresses & resizes an uploaded image file into a crisp portrait JPEG data URL
 * so cards stay sharp while keeping store.json fast and compact.
 */
export async function compressCardPhotoFile(
  file: File,
  options?: { maxWidth?: number; maxHeight?: number; quality?: number; maxRawBytes?: number }
): Promise<string> {
  const maxWidth = options?.maxWidth ?? 420;
  const maxHeight = options?.maxHeight ?? 540;
  const quality = options?.quality ?? 0.84;
  const maxRawBytes = options?.maxRawBytes ?? 8 * 1024 * 1024;

  const isImg =
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
  if (!isImg) {
    throw new Error(`Berkas "${file.name}" bukan gambar (JPG/PNG/WebP).`);
  }
  if (file.size > maxRawBytes) {
    throw new Error(
      `Ukuran foto "${file.name}" terlalu besar (maks ${(maxRawBytes / (1024 * 1024)).toFixed(0)} MB).`
    );
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error(`Gagal membaca berkas "${file.name}".`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Gagal memproses gambar "${file.name}".`));
    el.src = dataUrl;
  });

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) throw new Error(`Dimensi gambar "${file.name}" tidak valid.`);

  // Scale down gently to fit within maxWidth x maxHeight (preserve aspect ratio)
  const scale = Math.min(1, maxWidth / iw, maxHeight / ih);
  const dw = Math.max(1, Math.round(iw * scale));
  const dh = Math.max(1, Math.round(ih * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(img, 0, 0, dw, dh);

  return canvas.toDataURL('image/jpeg', quality);
}

function normalizeMatchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\.(jpe?g|png|webp|gif|bmp)$/i, '')
    .replace(/_(depan|belakang|front|back)$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface PhotoFileEntry {
  file: File;
  relativePath: string; // e.g. "X IPA 1/0081234567.jpg"
}

export type PhotoMatchRule = 'auto' | 'sequence_name' | 'sequence_code';
export type PhotoMatchReason = 'NISN/NIP' | 'Nama' | 'Urut Abjad' | 'Urut NISN' | 'Folder+Nama' | 'Manual' | 'Belum Cocok';

export interface BulkPhotoMatch {
  file: File;
  relativePath: string;
  person: PersonRecord;
  reason: Exclude<PhotoMatchReason, 'Manual' | 'Belum Cocok'>;
}

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' });
}

function inferMimeFromName(name: string): string {
  const low = name.toLowerCase();
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.gif')) return 'image/gif';
  if (low.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
}

/** Extracts all image files from a FileList (including nested folder uploads or .zip archives). */
export async function expandPhotoInputFiles(fileList: FileList | File[]): Promise<PhotoFileEntry[]> {
  const list = Array.from(fileList);
  const out: PhotoFileEntry[] = [];

  for (const file of list) {
    const isZip =
      file.name.toLowerCase().endsWith('.zip') ||
      file.type === 'application/zip' ||
      file.type === 'application/x-zip-compressed';
    if (isZip) {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files);
      for (const entry of entries) {
        if (entry.dir) continue;
        const path = entry.name;
        if (path.includes('__MACOSX/') || path.split('/').pop()?.startsWith('.')) continue;
        if (!/\.(jpe?g|png|webp|gif|bmp)$/i.test(path)) continue;
        const blob = await entry.async('blob');
        const baseName = path.split('/').pop() || path;
        const imgFile = new File([blob], baseName, {
          type: inferMimeFromName(baseName),
        });
        out.push({ file: imgFile, relativePath: path });
      }
      continue;
    }

    const isImg =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (isImg) {
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      out.push({ file, relativePath: rel });
    }
  }

  return out;
}

/**
 * Matches uploaded photo files to target people using flexible rules:
 * - 'auto': matches NISN/NIP/ID first, then full name (narrowing by subfolder class if present).
 * - 'sequence_name': pairs sorted filenames (1.jpg, 2.jpg, IMG_001.jpg...) with people sorted A-Z by name.
 * - 'sequence_code': pairs sorted filenames with people sorted numerically/alphabetically by NISN/NIP.
 */
export function matchPhotoEntriesToPeople(
  entries: PhotoFileEntry[],
  people: PersonRecord[],
  rule: PhotoMatchRule = 'auto'
): { matched: BulkPhotoMatch[]; unmatched: PhotoFileEntry[] } {
  if (rule === 'sequence_name' || rule === 'sequence_code') {
    const sortedEntries = [...entries].sort((a, b) => naturalCompare(a.relativePath, b.relativePath));
    const sortedPeople = [...people].sort((a, b) =>
      rule === 'sequence_name'
        ? naturalCompare(a.name, b.name)
        : naturalCompare(a.code, b.code)
    );
    const reason: BulkPhotoMatch['reason'] =
      rule === 'sequence_name' ? 'Urut Abjad' : 'Urut NISN';

    const matched: BulkPhotoMatch[] = [];
    const unmatched: PhotoFileEntry[] = [];
    for (let i = 0; i < sortedEntries.length; i++) {
      const entry = sortedEntries[i];
      const target = sortedPeople[i];
      if (target) {
        matched.push({
          file: entry.file,
          relativePath: entry.relativePath,
          person: target,
          reason,
        });
      } else {
        unmatched.push(entry);
      }
    }
    return { matched, unmatched };
  }

  const byCodeDesc = [...people]
    .filter((p) => p.code.trim().length >= 3)
    .sort((a, b) => b.code.length - a.code.length);

  const byNameDesc = [...people]
    .filter((p) => normalizeMatchText(p.name).length >= 3)
    .sort((a, b) => b.name.length - a.name.length);

  const matched: BulkPhotoMatch[] = [];
  const unmatched: PhotoFileEntry[] = [];
  const usedIds = new Set<string>();

  for (const entry of entries) {
    const baseNorm = normalizeMatchText(entry.file.name);
    const compact = baseNorm.replace(/\s+/g, '');
    const pathSegments = entry.relativePath.split('/').slice(0, -1).map(normalizeMatchText).filter(Boolean);

    // Narrow search pool to matching subfolder class name if available (e.g. "X IPA 1/Ahmad.jpg")
    let narrowPool: PersonRecord[] | null = null;
    if (pathSegments.length > 0) {
      const candidates = people.filter((p) => {
        const clsNorm = normalizeMatchText(p.className);
        if (!clsNorm) return false;
        return pathSegments.some((seg) => seg === clsNorm || seg.includes(clsNorm) || clsNorm.includes(seg));
      });
      if (candidates.length > 0) {
        narrowPool = candidates;
      }
    }

    let found: PersonRecord | undefined;
    let reason: BulkPhotoMatch['reason'] = 'NISN/NIP';

    const codePool = narrowPool
      ? [...narrowPool].filter((p) => p.code.trim().length >= 3).sort((a, b) => b.code.length - a.code.length)
      : byCodeDesc;
    const namePool = narrowPool
      ? [...narrowPool].filter((p) => normalizeMatchText(p.name).length >= 3).sort((a, b) => b.name.length - a.name.length)
      : byNameDesc;

    for (const p of codePool) {
      if (usedIds.has(p.id)) continue;
      const codeCompact = normalizeMatchText(p.code).replace(/\s+/g, '');
      if (codeCompact.length >= 3 && compact.includes(codeCompact)) {
        found = p;
        reason = 'NISN/NIP';
        break;
      }
    }

    if (!found) {
      for (const p of namePool) {
        if (usedIds.has(p.id)) continue;
        const nameNorm = normalizeMatchText(p.name);
        if (nameNorm && (baseNorm === nameNorm || baseNorm.includes(nameNorm))) {
          found = p;
          reason = narrowPool ? 'Folder+Nama' : 'Nama';
          break;
        }
      }
    }

    // Fallback: check full pool if subfolder narrowing didn't find a code match
    if (!found && narrowPool) {
      for (const p of byCodeDesc) {
        if (usedIds.has(p.id)) continue;
        const codeCompact = normalizeMatchText(p.code).replace(/\s+/g, '');
        if (codeCompact.length >= 3 && compact.includes(codeCompact)) {
          found = p;
          reason = 'NISN/NIP';
          break;
        }
      }
    }

    if (found) {
      usedIds.add(found.id);
      matched.push({
        file: entry.file,
        relativePath: entry.relativePath,
        person: found,
        reason,
      });
    } else {
      unmatched.push(entry);
    }
  }

  return { matched, unmatched };
}

/** Backwards-compatible wrapper for simple file-array matching */
export function matchPhotoFilesToPeople(
  files: File[],
  people: PersonRecord[]
): { matched: BulkPhotoMatch[]; unmatched: File[] } {
  const entries = files.map((file) => ({ file, relativePath: file.name }));
  const result = matchPhotoEntriesToPeople(entries, people, 'auto');
  return {
    matched: result.matched,
    unmatched: result.unmatched.map((e) => e.file),
  };
}
