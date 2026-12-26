import type { AuditCategory, AuditLogEntry } from './types';

export const MAX_AUDIT_LOGS = 2000;

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = {
  auth: 'Masuk / Keluar',
  scan: 'Scan QR',
  attendance: 'Absensi',
  people: 'Siswa / Guru / Tendik',
  users: 'Akun Pengguna',
  permissions: 'Hak Akses',
  schedule: 'Jadwal Guru',
  settings: 'Pengaturan',
  leaves: 'Izin & Sakit',
  sync: 'Sinkron & Cadangan',
  system: 'Sistem',
};

export const AUDIT_STATUS_LABELS: Record<AuditLogEntry['status'], string> = {
  ok: 'Berhasil',
  warning: 'Peringatan',
  error: 'Ditolak / Gagal',
};

export const ALL_AUDIT_CATEGORIES: AuditCategory[] = [
  'auth',
  'scan',
  'attendance',
  'people',
  'users',
  'permissions',
  'schedule',
  'settings',
  'leaves',
  'sync',
  'system',
];

export function isValidAuditCategory(raw: unknown): raw is AuditCategory {
  return typeof raw === 'string' && ALL_AUDIT_CATEGORIES.includes(raw as AuditCategory);
}

export function sanitizeAuditLogs(raw: unknown): AuditLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AuditLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<AuditLogEntry>;
    if (!obj.id || !obj.timestamp || !obj.action) continue;
    out.push({
      id: String(obj.id).slice(0, 80),
      timestamp: String(obj.timestamp).slice(0, 40),
      category: isValidAuditCategory(obj.category) ? obj.category : 'system',
      action: String(obj.action).slice(0, 140),
      actorId: String(obj.actorId ?? '').slice(0, 80),
      actorName: String(obj.actorName ?? 'Sistem').slice(0, 120),
      actorRole: String(obj.actorRole ?? 'system').slice(0, 40),
      targetType: obj.targetType ? String(obj.targetType).slice(0, 60) : undefined,
      targetId: obj.targetId ? String(obj.targetId).slice(0, 80) : undefined,
      targetName: obj.targetName ? String(obj.targetName).slice(0, 140) : undefined,
      detail: String(obj.detail ?? '').slice(0, 500),
      status: obj.status === 'warning' || obj.status === 'error' ? obj.status : 'ok',
      ip: obj.ip ? String(obj.ip).slice(0, 64) : undefined,
    });
    if (out.length >= MAX_AUDIT_LOGS) break;
  }
  return out;
}

export interface AuditFilterOptions {
  category?: AuditCategory | 'all';
  activityType?: string | 'all';
  actorRole?: string | 'all';
  status?: AuditLogEntry['status'] | 'all';
  search?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  timeFrom?: string; // HH:mm
  timeTo?: string; // HH:mm
  timeZone?: string;
}

export function extractAuditLocalDateTime(
  isoTimestamp: string,
  timeZone = 'Asia/Jakarta'
): { date: string; time: string } {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) {
    const raw = String(isoTimestamp ?? '');
    return {
      date: raw.slice(0, 10),
      time: /^\d{4}-\d{2}-\d{2}[T\s](\d{2}:\d{2})/.exec(raw)?.[1] ?? '',
    };
  }
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const hourNum = Number(get('hour')) % 24;
    const hh = String(hourNum).padStart(2, '0');
    return {
      date: `${get('year')}-${get('month')}-${get('day')}`,
      time: `${hh}:${get('minute')}`,
    };
  } catch {
    return {
      date: isoTimestamp.slice(0, 10),
      time: isoTimestamp.slice(11, 16),
    };
  }
}

export function getAuditDateRangePreset(
  preset: 'today' | '7d' | '30d',
  timeZone = 'Asia/Jakarta',
  now: Date = new Date()
): { dateFrom: string; dateTo: string } {
  const today = extractAuditLocalDateTime(now.toISOString(), timeZone).date;
  if (preset === 'today') return { dateFrom: today, dateTo: today };
  const days = preset === '7d' ? 6 : 29;
  const start = new Date(now.getTime() - days * 86400000);
  const from = extractAuditLocalDateTime(start.toISOString(), timeZone).date;
  return { dateFrom: from, dateTo: today };
}

export function listUniqueAuditActions(logs: AuditLogEntry[]): string[] {
  const set = new Set<string>();
  for (const entry of logs) {
    const act = entry.action.trim();
    if (act) set.add(act);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
}

export function filterAuditLogs(logs: AuditLogEntry[], filter: AuditFilterOptions): AuditLogEntry[] {
  const q = (filter.search ?? '').trim().toLowerCase();
  const from = (filter.dateFrom ?? '').trim();
  const to = (filter.dateTo ?? '').trim();
  const timeFrom = (filter.timeFrom ?? '').trim();
  const timeTo = (filter.timeTo ?? '').trim();
  const actFilter = (filter.activityType ?? 'all').trim().toLowerCase();
  const roleFilter = (filter.actorRole ?? 'all').trim().toLowerCase();
  const tz = filter.timeZone || 'Asia/Jakarta';
  const needLocalDt = Boolean(from || to || timeFrom || timeTo);

  return logs.filter((entry) => {
    if (filter.category && filter.category !== 'all' && entry.category !== filter.category) {
      return false;
    }
    if (actFilter && actFilter !== 'all' && entry.action.trim().toLowerCase() !== actFilter) {
      return false;
    }
    if (roleFilter && roleFilter !== 'all' && entry.actorRole.trim().toLowerCase() !== roleFilter) {
      return false;
    }
    if (filter.status && filter.status !== 'all' && entry.status !== filter.status) {
      return false;
    }
    if (needLocalDt) {
      const local = extractAuditLocalDateTime(entry.timestamp, tz);
      if (from && local.date < from) return false;
      if (to && local.date > to) return false;
      if (timeFrom && local.time && local.time < timeFrom) return false;
      if (timeTo && local.time && local.time > timeTo) return false;
    }
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.actorName.toLowerCase().includes(q) ||
      entry.actorRole.toLowerCase().includes(q) ||
      (entry.targetName ?? '').toLowerCase().includes(q) ||
      entry.detail.toLowerCase().includes(q) ||
      (AUDIT_CATEGORY_LABELS[entry.category] ?? '').toLowerCase().includes(q)
    );
  });
}

export function summarizeAuditStats(logs: AuditLogEntry[]): {
  total: number;
  ok: number;
  warning: number;
  error: number;
  byCategory: Record<AuditCategory, number>;
} {
  const byCategory = ALL_AUDIT_CATEGORIES.reduce((acc, c) => {
    acc[c] = 0;
    return acc;
  }, {} as Record<AuditCategory, number>);
  let ok = 0;
  let warning = 0;
  let error = 0;
  for (const l of logs) {
    byCategory[l.category] = (byCategory[l.category] ?? 0) + 1;
    if (l.status === 'error') error += 1;
    else if (l.status === 'warning') warning += 1;
    else ok += 1;
  }
  return { total: logs.length, ok, warning, error, byCategory };
}
