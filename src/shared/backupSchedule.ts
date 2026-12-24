import type { AutoBackupFrequency, AutoBackupTarget } from './types';

export const AUTO_BACKUP_FREQUENCY_LABELS: Record<AutoBackupFrequency, string> = {
  hourly: 'Tiap 1 Jam',
  every_6h: 'Tiap 6 Jam',
  daily: 'Harian (Terjadwal)',
  weekly: 'Mingguan (Senin)',
};

export const AUTO_BACKUP_TARGET_LABELS: Record<AutoBackupTarget, string> = {
  local_and_drive: 'Lokal Server + Google Drive Terpisah',
  local_and_cloud: 'Lokal Server + Cloud Firestore',
  local_only: 'Lokal Server Berlapis Saja',
};

export function sanitizeAutoBackupFrequency(raw: unknown): AutoBackupFrequency {
  return raw === 'hourly' || raw === 'every_6h' || raw === 'daily' || raw === 'weekly'
    ? raw
    : 'daily';
}

export function sanitizeAutoBackupTarget(raw: unknown): AutoBackupTarget {
  return raw === 'local_and_drive' || raw === 'local_and_cloud' || raw === 'local_only'
    ? raw
    : 'local_and_drive';
}

export function sanitizeAutoBackupTime(raw: unknown, fallback = '22:00'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : fallback;
}

export function sanitizeAutoBackupRetentionCount(raw: unknown, fallback = 14): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(3, Math.min(60, n));
}

/**
 * Computes the next ISO timestamp for a scheduled backup (WIB UTC+7 for daily/weekly wall-clock schedules).
 */
export function computeNextScheduledBackupIso(params: {
  enabled: boolean;
  frequency: AutoBackupFrequency;
  timeHHmm: string;
  now?: Date;
  lastRunAt?: string;
}): string {
  if (!params.enabled) return '';
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const frequency = sanitizeAutoBackupFrequency(params.frequency);

  if (frequency === 'hourly') {
    const baseMs =
      params.lastRunAt && Number.isFinite(Date.parse(params.lastRunAt))
        ? Date.parse(params.lastRunAt)
        : nowMs;
    const next = baseMs + 60 * 60 * 1000;
    return new Date(next > nowMs ? next : nowMs + 60 * 60 * 1000).toISOString();
  }

  if (frequency === 'every_6h') {
    const baseMs =
      params.lastRunAt && Number.isFinite(Date.parse(params.lastRunAt))
        ? Date.parse(params.lastRunAt)
        : nowMs;
    const next = baseMs + 6 * 60 * 60 * 1000;
    return new Date(next > nowMs ? next : nowMs + 6 * 60 * 60 * 1000).toISOString();
  }

  // WIB is fixed UTC+7 (no DST)
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const [hhStr, mmStr] = sanitizeAutoBackupTime(params.timeHHmm).split(':');
  const hh = Number(hhStr);
  const mm = Number(mmStr);

  const wibNow = new Date(nowMs + wibOffsetMs);
  const candidateWibMs = Date.UTC(
    wibNow.getUTCFullYear(),
    wibNow.getUTCMonth(),
    wibNow.getUTCDate(),
    hh,
    mm,
    0,
    0
  );
  let targetUtcMs = candidateWibMs - wibOffsetMs;

  if (frequency === 'daily') {
    if (targetUtcMs <= nowMs) {
      targetUtcMs += 24 * 60 * 60 * 1000;
    }
    return new Date(targetUtcMs).toISOString();
  }

  // Weekly: target Monday (getUTCDay() === 1) in WIB
  const currentDay = wibNow.getUTCDay();
  let daysAhead = (1 - currentDay + 7) % 7;
  targetUtcMs += daysAhead * 24 * 60 * 60 * 1000;
  if (targetUtcMs <= nowMs) {
    targetUtcMs += 7 * 24 * 60 * 60 * 1000;
  }
  return new Date(targetUtcMs).toISOString();
}

export function isScheduledBackupDue(nextRunAt: string | undefined, now: Date = new Date()): boolean {
  if (!nextRunAt) return false;
  const targetMs = Date.parse(nextRunAt);
  if (!Number.isFinite(targetMs)) return false;
  return now.getTime() >= targetMs;
}
