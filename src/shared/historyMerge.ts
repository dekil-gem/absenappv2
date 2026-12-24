import type {
  AttendanceRecord,
  AttendanceStatus,
  LessonSessionId,
  LeaveRequest,
  PersonRecord,
} from './types';
import { getTodayDateString, parseLessonSession, parsePersonType } from './rules';

const VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>([
  'Hadir',
  'Terlambat',
  'Pulang',
  'Izin',
  'Sakit',
  'Alpha',
]);

const VALID_METHODS = new Set<AttendanceRecord['method']>([
  'QR Kamera',
  'Input Manual',
  'Simulasi',
  'Izin/Sakit',
  'Portal Guru',
]);

/**
 * Normalizes a date cell from Google Sheets / Excel into strict YYYY-MM-DD.
 * Supports YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and ISO timestamps.
 */
export function normalizeSheetDate(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    return `${dmyMatch[3]}-${month}-${day}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return getTodayDateString(parsed);
  }
  return '';
}

function parseSortableTimestamp(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/\s*WIB$/i, '').replace(' ', 'T');
  const withTz = /(?:Z|[+-]\d{2}:\d{2})$/i.test(cleaned)
    ? cleaned
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(cleaned)
      ? `${cleaned}+07:00`
      : cleaned;
  const ms = Date.parse(withTz);
  return Number.isFinite(ms) ? ms : 0;
}

function attendanceFallbackKey(rec: Pick<AttendanceRecord, 'date' | 'sessionSlot' | 'code' | 'personId'>): string {
  const slot = parseLessonSession(rec.sessionSlot);
  const ident = String(rec.code || rec.personId || '').trim().toLowerCase();
  if (!rec.date || !ident) return '';
  return `${rec.date}||${slot}||${ident}`;
}

/**
 * Non-destructively merges incoming attendance records into existing records.
 * - NEVER deletes any existing record on any date.
 * - Deduplicates by exact `id` or fallback `(date, sessionSlot, code/personId)`.
 * - Keeps the newer record when both exist (by `updatedAt`), preserving non-empty fields.
 */
export function mergeAttendanceRecords(
  existing: AttendanceRecord[],
  incoming: AttendanceRecord[]
): { merged: AttendanceRecord[]; added: number; updated: number } {
  const merged = existing.map((item) => ({ ...item }));
  const byId = new Map<string, number>();
  const byFallback = new Map<string, number>();

  for (let i = 0; i < merged.length; i++) {
    const r = merged[i];
    if (r.id) byId.set(r.id, i);
    const fk = attendanceFallbackKey(r);
    if (fk) byFallback.set(fk, i);
  }

  let added = 0;
  let updated = 0;

  for (const raw of incoming) {
    if (!raw || !raw.date || !raw.name) continue;
    const fk = attendanceFallbackKey(raw);
    const matchIdx =
      raw.id && byId.has(raw.id)
        ? byId.get(raw.id)!
        : fk && byFallback.has(fk)
          ? byFallback.get(fk)!
          : -1;

    if (matchIdx >= 0) {
      const cur = merged[matchIdx];
      const curTs = parseSortableTimestamp(cur.updatedAt);
      const incTs = parseSortableTimestamp(raw.updatedAt);
      const incomingIsNewer = incTs > curTs;

      if (incomingIsNewer) {
        merged[matchIdx] = {
          ...cur,
          ...raw,
          id: cur.id || raw.id,
          personId: cur.personId || raw.personId,
          checkInTime: raw.checkInTime || cur.checkInTime,
          checkOutTime: raw.checkOutTime || cur.checkOutTime,
          note: raw.note || cur.note,
          subject: raw.subject || cur.subject,
        };
        updated++;
      } else {
        // Still fill blank fields without overwriting newer values
        let filled = false;
        if (!cur.checkOutTime && raw.checkOutTime) {
          cur.checkOutTime = raw.checkOutTime;
          if (cur.status === 'Hadir' && raw.status === 'Pulang') {
            cur.status = 'Pulang';
          }
          filled = true;
        }
        if (!cur.checkInTime && raw.checkInTime) {
          cur.checkInTime = raw.checkInTime;
          filled = true;
        }
        if (!cur.note && raw.note) {
          cur.note = raw.note;
          filled = true;
        }
        if (filled) updated++;
      }
    } else {
      const copy: AttendanceRecord = { ...raw };
      const idx = merged.length;
      merged.push(copy);
      if (copy.id) byId.set(copy.id, idx);
      if (fk) byFallback.set(fk, idx);
      added++;
    }
  }

  merged.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const ta = parseSortableTimestamp(a.updatedAt);
    const tb = parseSortableTimestamp(b.updatedAt);
    return tb - ta;
  });

  return { merged, added, updated };
}

function leaveFallbackKey(rec: Pick<LeaveRequest, 'code' | 'startDate' | 'endDate' | 'type'>): string {
  const code = String(rec.code ?? '').trim().toLowerCase();
  if (!code || !rec.startDate) return '';
  return `${code}||${rec.startDate}||${rec.endDate || rec.startDate}||${rec.type}`;
}

/**
 * Non-destructively merges incoming leave requests into existing leave requests.
 */
export function mergeLeaveRecords(
  existing: LeaveRequest[],
  incoming: LeaveRequest[]
): { merged: LeaveRequest[]; added: number; updated: number } {
  const merged = existing.map((item) => ({ ...item }));
  const byId = new Map<string, number>();
  const byFallback = new Map<string, number>();

  for (let i = 0; i < merged.length; i++) {
    const r = merged[i];
    if (r.id) byId.set(r.id, i);
    const fk = leaveFallbackKey(r);
    if (fk) byFallback.set(fk, i);
  }

  let added = 0;
  let updated = 0;

  for (const raw of incoming) {
    if (!raw || !raw.startDate || !raw.name) continue;
    const fk = leaveFallbackKey(raw);
    const matchIdx =
      raw.id && byId.has(raw.id)
        ? byId.get(raw.id)!
        : fk && byFallback.has(fk)
          ? byFallback.get(fk)!
          : -1;

    if (matchIdx >= 0) {
      const cur = merged[matchIdx];
      const curTs = parseSortableTimestamp(cur.updatedAt || cur.createdAt);
      const incTs = parseSortableTimestamp(raw.updatedAt || raw.createdAt);
      if (incTs > curTs || (cur.status === 'Menunggu' && raw.status !== 'Menunggu')) {
        merged[matchIdx] = {
          ...cur,
          ...raw,
          id: cur.id || raw.id,
          personId: cur.personId || raw.personId,
          attachmentUrl: raw.attachmentUrl || cur.attachmentUrl,
        };
        updated++;
      }
    } else {
      const copy: LeaveRequest = { ...raw };
      const idx = merged.length;
      merged.push(copy);
      if (copy.id) byId.set(copy.id, idx);
      if (fk) byFallback.set(fk, idx);
      added++;
    }
  }

  merged.sort((a, b) => {
    if (a.startDate !== b.startDate) return a.startDate < b.startDate ? 1 : -1;
    const ta = parseSortableTimestamp(a.updatedAt || a.createdAt);
    const tb = parseSortableTimestamp(b.updatedAt || b.createdAt);
    return tb - ta;
  });

  return { merged, added, updated };
}

export function parseAttendanceRowsFromSheet(
  rows: Array<Record<string, unknown>>,
  people: PersonRecord[],
  fallbackRecorder = 'Google Sheets'
): AttendanceRecord[] {
  const byCode = new Map<string, PersonRecord>();
  for (const p of people) {
    if (p.code) byCode.set(p.code.trim().toLowerCase(), p);
  }
  const nowIso = new Date().toISOString();
  const out: AttendanceRecord[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] ?? {};
    const date = normalizeSheetDate(r.Tanggal ?? r.date);
    const code = String(r.NISN_NIP ?? r.NISN ?? r.NIP ?? r.code ?? '').trim();
    const name = String(r.Nama ?? r.name ?? '').trim();
    if (!date || (!code && !name)) continue;

    const person = code ? byCode.get(code.toLowerCase()) : undefined;
    const resolvedName = name || person?.name || code;
    const sessionSlot: LessonSessionId = parseLessonSession(r.Sesi_Jam ?? r.sessionSlot);
    const statusRaw = String(r.Status ?? r.status ?? 'Hadir').trim() as AttendanceStatus;
    const status: AttendanceStatus = VALID_ATTENDANCE_STATUSES.has(statusRaw) ? statusRaw : 'Hadir';
    const methodRaw = String(r.Metode ?? r.method ?? 'Input Manual').trim() as AttendanceRecord['method'];
    const method: AttendanceRecord['method'] = VALID_METHODS.has(methodRaw) ? methodRaw : 'Input Manual';
    const rawId = String(r.ID ?? r.id ?? '').trim();
    const id = rawId || `att-sheet-${date}-${sessionSlot}-${(code || resolvedName).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
    const updatedRaw = String(r.Diperbarui ?? r.updatedAt ?? '').trim();

    out.push({
      id,
      personId: person?.id ?? `ext-${code || i}`,
      personType: r.Tipe ? parsePersonType(r.Tipe) : (person?.type ?? 'siswa'),
      code,
      name: resolvedName,
      className: String(r.Kelas ?? person?.className ?? '').trim(),
      date,
      checkInTime: String(r.Jam_Masuk ?? r.checkInTime ?? '').trim(),
      checkOutTime: String(r.Jam_Pulang ?? r.checkOutTime ?? '').trim(),
      status,
      method,
      sessionSlot,
      subject: String(r.Mapel ?? r.subject ?? '').trim(),
      note: String(r.Catatan ?? r.note ?? '').trim(),
      recordedBy: String(r.Pencatat ?? r.recordedBy ?? fallbackRecorder).trim() || fallbackRecorder,
      updatedAt: updatedRaw || `${date}T00:00:00+07:00` || nowIso,
    });
  }

  return out;
}

export function parseLeaveRowsFromSheet(
  rows: Array<Record<string, unknown>>,
  people: PersonRecord[],
  fallbackSubmitter = 'Google Sheets'
): LeaveRequest[] {
  const byCode = new Map<string, PersonRecord>();
  for (const p of people) {
    if (p.code) byCode.set(p.code.trim().toLowerCase(), p);
  }
  const nowIso = new Date().toISOString();
  const out: LeaveRequest[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] ?? {};
    const startDate = normalizeSheetDate(r.Mulai ?? r.startDate);
    const code = String(r.NISN_NIP ?? r.NISN ?? r.code ?? '').trim();
    const name = String(r.Nama ?? r.name ?? '').trim();
    if (!startDate || (!code && !name)) continue;

    const person = code ? byCode.get(code.toLowerCase()) : undefined;
    const endDate = normalizeSheetDate(r.Selesai ?? r.endDate) || startDate;
    const typeRaw = String(r.Jenis ?? r.type ?? 'Izin').trim();
    const statusRaw = String(r.Status ?? r.status ?? 'Menunggu').trim();
    const roleRaw = String(r.Peran_Pengaju ?? r.submittedByRole ?? 'admin').trim();
    const submittedByRole =
      roleRaw === 'admin' || roleRaw === 'petugas' || roleRaw === 'wali_kelas' || roleRaw === 'orang_tua'
        ? roleRaw
        : 'admin';
    const rawId = String(r.ID ?? r.id ?? '').trim();
    const id = rawId || `lv-sheet-${startDate}-${(code || name).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
    const createdRaw = String(r.Dibuat ?? r.createdAt ?? '').trim();

    out.push({
      id,
      personId: person?.id ?? `ext-${code || i}`,
      code,
      name: name || person?.name || code,
      className: String(r.Kelas ?? person?.className ?? '').trim(),
      type: typeRaw === 'Sakit' ? 'Sakit' : 'Izin',
      startDate,
      endDate,
      reason: String(r.Alasan ?? r.reason ?? '').trim(),
      attachmentUrl: '',
      submittedByRole,
      submittedByName: String(r.Pengaju ?? r.submittedByName ?? fallbackSubmitter).trim() || fallbackSubmitter,
      status: statusRaw === 'Disetujui' || statusRaw === 'Ditolak' ? statusRaw : 'Menunggu',
      reviewedBy: String(r.Peninjau ?? r.reviewedBy ?? '').trim(),
      reviewNote: String(r.Catatan_Tinjau ?? r.reviewNote ?? '').trim(),
      createdAt: createdRaw || nowIso,
      updatedAt: createdRaw || nowIso,
    });
  }

  return out;
}

export interface DailyAttendanceSummary {
  date: string;
  total: number;
  hadir: number;
  terlambat: number;
  pulang: number;
  izin: number;
  sakit: number;
  alpha: number;
}

export function summarizeAttendanceDates(attendance: AttendanceRecord[]): DailyAttendanceSummary[] {
  const byDate = new Map<string, DailyAttendanceSummary>();
  for (const a of attendance) {
    if (!a.date) continue;
    let bucket = byDate.get(a.date);
    if (!bucket) {
      bucket = { date: a.date, total: 0, hadir: 0, terlambat: 0, pulang: 0, izin: 0, sakit: 0, alpha: 0 };
      byDate.set(a.date, bucket);
    }
    bucket.total++;
    if (a.status === 'Hadir') bucket.hadir++;
    else if (a.status === 'Terlambat') bucket.terlambat++;
    else if (a.status === 'Pulang') bucket.pulang++;
    else if (a.status === 'Izin') bucket.izin++;
    else if (a.status === 'Sakit') bucket.sakit++;
    else if (a.status === 'Alpha') bucket.alpha++;
  }
  return Array.from(byDate.values()).sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Strips empty historical tabs from a `sync_all` payload so even an older Apps Script
 * deployment cannot overwrite previous days' rows with empty arrays after a restart.
 */
export function filterEmptyHistoryTabs<T extends Record<string, unknown[]>>(
  tabs: T,
  protectedTabNames: readonly string[] = ['Absensi', 'Izin_Sakit', 'Log_WA']
): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(tabs) as Array<keyof T>) {
    const val = tabs[key];
    if (protectedTabNames.includes(String(key)) && Array.isArray(val) && val.length === 0) {
      continue;
    }
    out[key] = val;
  }
  return out;
}

/**
 * Validates an optional client-side timestamp for offline queued scans.
 * Accepts timestamps up to 30 days in the past and at most 5 minutes in the future.
 */
export function resolveScanTimestamp(clientTimestamp: unknown, fallbackNow: Date = new Date()): Date {
  if (typeof clientTimestamp !== 'string' || !clientTimestamp.trim()) {
    return fallbackNow;
  }
  const parsed = new Date(clientTimestamp.trim());
  const ms = parsed.getTime();
  if (Number.isNaN(ms)) return fallbackNow;
  const nowMs = fallbackNow.getTime();
  const maxPastMs = 30 * 24 * 60 * 60 * 1000;
  const maxFutureMs = 5 * 60 * 1000;
  if (ms > nowMs + maxFutureMs || nowMs - ms > maxPastMs) {
    return fallbackNow;
  }
  return parsed;
}

function normalizeIdentityText(raw: string | undefined): string {
  return String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function personFallbackKey(p: Pick<PersonRecord, 'type' | 'name' | 'className'>): string {
  const name = normalizeIdentityText(p.name);
  if (!name) return '';
  if (p.type === 'siswa') {
    const cls = normalizeIdentityText(p.className);
    return cls ? `${p.type}||${name}||${cls}` : '';
  }
  return `${p.type}||${name}`;
}

function mergePersonIntoTarget(target: PersonRecord, inc: PersonRecord): boolean {
  const curTs = parseSortableTimestamp(target.updatedAt);
  const incTs = parseSortableTimestamp(inc.updatedAt);
  const preferIncoming = incTs > curTs;
  let changed = false;

  const fillText = (field: 'name' | 'className' | 'phone' | 'parentName' | 'homeroomTeacher' | 'homeroomPhone' | 'subject' | 'qrValue' | 'photoUrl' | 'signatureUrl') => {
    const curVal = String(target[field] ?? '').trim();
    const incVal = String(inc[field] ?? '').trim();
    if (!incVal) return;
    if (!curVal) {
      target[field] = incVal;
      changed = true;
    } else if (curVal !== incVal && preferIncoming && field !== 'photoUrl' && field !== 'signatureUrl') {
      target[field] = incVal;
      changed = true;
    }
  };

  fillText('name');
  fillText('className');
  fillText('phone');
  fillText('parentName');
  fillText('homeroomTeacher');
  fillText('homeroomPhone');
  fillText('subject');
  fillText('qrValue');
  // Never lose existing photos/signatures
  fillText('photoUrl');
  fillText('signatureUrl');

  if (preferIncoming) {
    if (inc.gender && target.gender !== inc.gender) {
      target.gender = inc.gender;
      changed = true;
    }
    if (typeof inc.active === 'boolean' && target.active !== inc.active) {
      target.active = inc.active;
      changed = true;
    }
    if (inc.updatedAt && target.updatedAt !== inc.updatedAt) {
      target.updatedAt = inc.updatedAt;
    }
  }
  if (!target.code && inc.code) {
    target.code = inc.code;
    changed = true;
  }
  return changed;
}

/**
 * Non-destructively merges incoming people (Siswa / Guru / Tendik) into existing records
 * and consolidates duplicates in-place without deleting previous records or local photos.
 */
export function mergePeopleRecords(
  existing: PersonRecord[],
  incoming: PersonRecord[]
): { merged: PersonRecord[]; added: number; updated: number; mergedDuplicates: number } {
  const merged: PersonRecord[] = [];
  const byCode = new Map<string, number>();
  const byFallback = new Map<string, number>();

  const indexPerson = (idx: number, p: PersonRecord) => {
    const codeKey = normalizeIdentityText(p.code);
    if (codeKey) byCode.set(codeKey, idx);
    const fk = personFallbackKey(p);
    if (fk) byFallback.set(fk, idx);
  };

  let mergedDuplicates = 0;

  for (const raw of existing) {
    if (!raw || (!raw.code && !raw.name)) continue;
    const copy: PersonRecord = { ...raw };
    const codeKey = normalizeIdentityText(copy.code);
    const fk = personFallbackKey(copy);
    const dupIdx =
      codeKey && byCode.has(codeKey)
        ? byCode.get(codeKey)!
        : fk && byFallback.has(fk)
          ? byFallback.get(fk)!
          : -1;
    if (dupIdx >= 0) {
      mergePersonIntoTarget(merged[dupIdx], copy);
      indexPerson(dupIdx, merged[dupIdx]);
      mergedDuplicates++;
    } else {
      const idx = merged.length;
      merged.push(copy);
      indexPerson(idx, copy);
    }
  }

  let added = 0;
  let updated = 0;

  for (const raw of incoming) {
    if (!raw || !raw.name) continue;
    const codeKey = normalizeIdentityText(raw.code);
    const fk = personFallbackKey(raw);
    const matchIdx =
      codeKey && byCode.has(codeKey)
        ? byCode.get(codeKey)!
        : fk && byFallback.has(fk)
          ? byFallback.get(fk)!
          : -1;

    if (matchIdx >= 0) {
      const target = merged[matchIdx];
      if (mergePersonIntoTarget(target, raw)) {
        updated++;
      }
      indexPerson(matchIdx, target);
    } else {
      const copy: PersonRecord = { ...raw };
      const idx = merged.length;
      merged.push(copy);
      indexPerson(idx, copy);
      added++;
    }
  }

  return { merged, added, updated, mergedDuplicates };
}

/**
 * Deduplicates class recap rows strictly by `(Tanggal, Kelas)` so previous days remain separate
 * and duplicate rows for the same date+class consolidate into one unified row.
 */
export function deduplicateClassRecapRows<
  T extends {
    Tanggal: string;
    Kelas: string;
    Wali_Kelas?: string;
    WA_Wali_Kelas?: string;
    Total_Siswa?: number;
    Hadir?: number;
    Terlambat?: number;
    Pulang?: number;
    Izin?: number;
    Sakit?: number;
    Belum_Absen?: number;
    Persentase_Hadir?: string;
  },
>(rows: T[]): T[] {
  const out: T[] = [];
  const byKey = new Map<string, number>();

  for (const row of rows) {
    if (!row || !row.Tanggal || !row.Kelas) continue;
    const key = `${row.Tanggal.trim()}||${normalizeIdentityText(row.Kelas)}`;
    const existingIdx = byKey.get(key);
    if (existingIdx === undefined) {
      const idx = out.length;
      out.push({ ...row });
      byKey.set(key, idx);
      continue;
    }
    const target = out[existingIdx];
    const targetActivity =
      (target.Hadir ?? 0) + (target.Terlambat ?? 0) + (target.Pulang ?? 0) + (target.Izin ?? 0) + (target.Sakit ?? 0);
    const incActivity =
      (row.Hadir ?? 0) + (row.Terlambat ?? 0) + (row.Pulang ?? 0) + (row.Izin ?? 0) + (row.Sakit ?? 0);

    if (!target.Wali_Kelas && row.Wali_Kelas) target.Wali_Kelas = row.Wali_Kelas;
    if (!target.WA_Wali_Kelas && row.WA_Wali_Kelas) target.WA_Wali_Kelas = row.WA_Wali_Kelas;
    if (incActivity > targetActivity) {
      target.Total_Siswa = row.Total_Siswa ?? target.Total_Siswa;
      target.Hadir = row.Hadir;
      target.Terlambat = row.Terlambat;
      target.Pulang = row.Pulang;
      target.Izin = row.Izin;
      target.Sakit = row.Sakit;
      target.Belum_Absen = row.Belum_Absen;
      target.Persentase_Hadir = row.Persentase_Hadir;
    }
  }

  return out;
}

