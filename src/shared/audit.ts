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
  status?: AuditLogEntry['status'] | 'all';
  search?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
}

export function filterAuditLogs(logs: AuditLogEntry[], filter: AuditFilterOptions): AuditLogEntry[] {
  const q = (filter.search ?? '').trim().toLowerCase();
  const from = (filter.dateFrom ?? '').trim();
  const to = (filter.dateTo ?? '').trim();
  return logs.filter((entry) => {
    if (filter.category && filter.category !== 'all' && entry.category !== filter.category) {
      return false;
    }
    if (filter.status && filter.status !== 'all' && entry.status !== filter.status) {
      return false;
    }
    const day = entry.timestamp.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.actorName.toLowerCase().includes(q) ||
      entry.actorRole.toLowerCase().includes(q) ||
      (entry.targetName ?? '').toLowerCase().includes(q) ||
      entry.detail.toLowerCase().includes(q)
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
