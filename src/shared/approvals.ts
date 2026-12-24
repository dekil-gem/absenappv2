import type { AttendanceRecord, DataChangeRequest, LeaveRequest, PersonRecord } from './types';

export interface LeaveConflictInfo {
  hasConflict: boolean;
  isDuplicatePending: boolean;
  duplicatePendingIds: string[];
  duplicateTypes: string[];
  hasExistingPresence: boolean;
  existingPresenceDates: string[];
  existingPresenceStatuses: string[];
  hasApprovedLeave: boolean;
  approvedLeaveIds: string[];
  reasons: string[];
}

export interface ChangeRequestConflictInfo {
  hasConflict: boolean;
  isDuplicatePending: boolean;
  duplicatePendingIds: string[];
  codeAlreadyExists: boolean;
  reasons: string[];
}

const PRESENCE_STATUSES = new Set<AttendanceRecord['status']>(['Hadir', 'Terlambat', 'Pulang']);

export function normalizeDateKey(raw: string): string {
  const s = String(raw ?? '').trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : s;
}

export function datesOverlap(aStartRaw: string, aEndRaw: string, bStartRaw: string, bEndRaw: string): boolean {
  const aStart = normalizeDateKey(aStartRaw);
  const aEnd = normalizeDateKey(aEndRaw || aStartRaw);
  const bStart = normalizeDateKey(bStartRaw);
  const bEnd = normalizeDateKey(bEndRaw || bStartRaw);
  if (!aStart || !bStart) return false;
  const minA = aStart <= aEnd ? aStart : aEnd;
  const maxA = aStart <= aEnd ? aEnd : aStart;
  const minB = bStart <= bEnd ? bStart : bEnd;
  const maxB = bStart <= bEnd ? bEnd : bStart;
  return minA <= maxB && minB <= maxA;
}

export function isSamePersonForLeave(a: Pick<LeaveRequest, 'personId' | 'code'>, b: Pick<LeaveRequest, 'personId' | 'code'>): boolean {
  if (a.personId && b.personId && a.personId === b.personId) return true;
  const codeA = String(a.code ?? '').trim().toLowerCase();
  const codeB = String(b.code ?? '').trim().toLowerCase();
  return Boolean(codeA && codeB && codeA === codeB);
}

/**
 * Analyzes every pending (`Menunggu`) leave request for:
 * 1) Duplicate/overlapping pending leave requests (e.g. Izin + Sakit for the same student)
 * 2) Existing attendance presence (Hadir / Terlambat / Pulang) on overlapping date(s)
 * 3) Existing approved leave overlapping the date(s)
 */
export function analyzeLeaveConflicts(
  leaves: LeaveRequest[],
  attendance: AttendanceRecord[]
): Map<string, LeaveConflictInfo> {
  const result = new Map<string, LeaveConflictInfo>();
  const pending = leaves.filter((l) => l.status === 'Menunggu');
  const approved = leaves.filter((l) => l.status === 'Disetujui');

  for (const lv of pending) {
    const duplicatePending = pending.filter(
      (other) =>
        other.id !== lv.id &&
        isSamePersonForLeave(lv, other) &&
        datesOverlap(lv.startDate, lv.endDate, other.startDate, other.endDate)
    );
    const duplicateTypes = Array.from(new Set([lv.type, ...duplicatePending.map((d) => d.type)]));

    const overlappingApproved = approved.filter(
      (other) =>
        other.id !== lv.id &&
        isSamePersonForLeave(lv, other) &&
        datesOverlap(lv.startDate, lv.endDate, other.startDate, other.endDate)
    );

    const presenceRecords = attendance.filter((att) => {
      if (!PRESENCE_STATUSES.has(att.status)) return false;
      const samePerson =
        (lv.personId && att.personId === lv.personId) ||
        (lv.code && att.code && lv.code.trim().toLowerCase() === att.code.trim().toLowerCase());
      if (!samePerson) return false;
      return datesOverlap(lv.startDate, lv.endDate, att.date, att.date);
    });

    const existingPresenceDates = Array.from(
      new Set(presenceRecords.map((r) => normalizeDateKey(r.date)).filter(Boolean))
    ).sort();
    const existingPresenceStatuses = Array.from(new Set(presenceRecords.map((r) => r.status)));

    const reasons: string[] = [];
    if (existingPresenceStatuses.length > 0) {
      const dateText = existingPresenceDates.length > 0 ? ` (${existingPresenceDates.join(', ')})` : '';
      reasons.push(`Sudah tercatat ${existingPresenceStatuses.join('/')}${dateText}`);
    }
    if (duplicatePending.length > 0) {
      const typeList = duplicateTypes.join(' & ');
      reasons.push(`Duplikat: ${duplicatePending.length + 1} pengajuan menunggu (${typeList})`);
    }
    if (overlappingApproved.length > 0) {
      const appTypes = Array.from(new Set(overlappingApproved.map((a) => a.type))).join('/');
      reasons.push(`Sudah ada pengajuan ${appTypes} yang disetujui pada tanggal ini`);
    }

    const isDuplicatePending = duplicatePending.length > 0;
    const hasExistingPresence = presenceRecords.length > 0;
    const hasApprovedLeave = overlappingApproved.length > 0;

    result.set(lv.id, {
      hasConflict: isDuplicatePending || hasExistingPresence || hasApprovedLeave,
      isDuplicatePending,
      duplicatePendingIds: duplicatePending.map((d) => d.id),
      duplicateTypes,
      hasExistingPresence,
      existingPresenceDates,
      existingPresenceStatuses,
      hasApprovedLeave,
      approvedLeaveIds: overlappingApproved.map((a) => a.id),
      reasons,
    });
  }

  return result;
}

function getChangeRequestIdentityKey(req: DataChangeRequest): string {
  if (req.targetPersonId) return `id:${req.targetPersonId}`;
  const code = String(req.proposedData?.code || req.targetCode || '').trim().toLowerCase();
  if (code) return `code:${code}`;
  const name = String(req.proposedData?.name || req.targetName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const cls = String(req.proposedData?.className || req.targetClass || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  return `name:${name}|${cls}`;
}

/**
 * Analyzes every pending (`Menunggu`) directory change request for:
 * 1) Multiple pending requests targeting the same person (id / NISN / name+class)
 * 2) `add` requests whose NISN/NIP already exists in `people`
 */
export function analyzeChangeRequestDuplicates(
  changeRequests: DataChangeRequest[],
  people: PersonRecord[]
): Map<string, ChangeRequestConflictInfo> {
  const result = new Map<string, ChangeRequestConflictInfo>();
  const pending = changeRequests.filter((r) => r.status === 'Menunggu');
  const existingCodes = new Set(people.map((p) => p.code.trim().toLowerCase()).filter(Boolean));

  const byKey = new Map<string, DataChangeRequest[]>();
  for (const req of pending) {
    const key = getChangeRequestIdentityKey(req);
    const bucket = byKey.get(key) ?? [];
    bucket.push(req);
    byKey.set(key, bucket);
  }

  for (const req of pending) {
    const key = getChangeRequestIdentityKey(req);
    const peers = (byKey.get(key) ?? []).filter((other) => other.id !== req.id);
    const proposedCode = String(req.proposedData?.code || req.targetCode || '').trim().toLowerCase();
    const codeAlreadyExists = req.action === 'add' && Boolean(proposedCode && existingCodes.has(proposedCode));

    const reasons: string[] = [];
    if (peers.length > 0) {
      reasons.push(`Duplikat: ${peers.length + 1} pengajuan menunggu untuk data orang yang sama`);
    }
    if (codeAlreadyExists) {
      reasons.push(`NISN/NIP "${req.proposedData?.code || req.targetCode}" sudah terdaftar di direktori`);
    }

    result.set(req.id, {
      hasConflict: peers.length > 0 || codeAlreadyExists,
      isDuplicatePending: peers.length > 0,
      duplicatePendingIds: peers.map((p) => p.id),
      codeAlreadyExists,
      reasons,
    });
  }

  return result;
}
