import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { MAX_AUDIT_LOGS } from '../src/shared/audit';
import {
  mergeAttendanceRecords,
  mergeLeaveRecords,
  summarizeAttendanceDates,
} from '../src/shared/historyMerge';
import {
  createDefaultSettings,
  formatWibTimestamp,
  getTodayDateString,
  mergeRestoredSettings,
  sanitizeUserForClient,
  setActiveTimeZone,
} from '../src/shared/rules';
import { DAY_OF_WEEK_LABELS, SCHEDULE_OVERRIDE_TYPE_LABELS } from '../src/shared/schedules';
import { buildAllSpreadsheetTabs, buildServiceContactRows } from '../src/shared/sheetsSync';
import type {
  AttendanceRecord,
  LeaveRequest,
  ServerSettings,
  SheetSyncCounts,
  StoreData,
  WaLogEntry,
} from '../src/shared/types';
import { buildInitialStore } from './seed';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
export const DAILY_BACKUP_DIR = path.resolve(BACKUP_DIR, 'daily');
export const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
export const STORE_BACKUP_PATH = path.resolve(BACKUP_DIR, 'store.latest.json');
export const STORE_PREV_PATH = path.resolve(BACKUP_DIR, 'store.prev.json');
export const SETTINGS_PATH = path.resolve(DATA_DIR, 'settings.json');
export const SESSION_PATH = path.resolve(DATA_DIR, 'session.json');
export const EXCEL_PATH = path.resolve(DATA_DIR, 'absensi_terpusat.xlsx');
export const SETTINGS_BACKUP_PATH = path.resolve(BACKUP_DIR, 'settings.latest.json');
export const SETTINGS_PREV_PATH = path.resolve(BACKUP_DIR, 'settings.prev.json');
export const USERS_BACKUP_PATH = path.resolve(BACKUP_DIR, 'users.latest.json');
export const STORAGE_MANIFEST_PATH = path.resolve(BACKUP_DIR, 'manifest.json');
export const SCHEDULED_BACKUP_DIR = path.resolve(BACKUP_DIR, 'scheduled');

const DAILY_DATE_FILE_REGEX = /^(\d{4}-\d{2}-\d{2})\.json$/;
const SCHEDULED_FILE_REGEX = /^auto-backup-[0-9TZ\-]+\.json$/;

export interface DailyArchiveFile {
  date: string;
  savedAt: string;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  waLogs?: WaLogEntry[];
}

export interface DailyArchiveSummary {
  date: string;
  savedAt: string;
  attendanceCount: number;
  leaveCount: number;
  waLogCount: number;
}

const lastDailySignatures = new Map<string, string>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
  if (!fs.existsSync(DAILY_BACKUP_DIR)) {
    fs.mkdirSync(DAILY_BACKUP_DIR, { recursive: true });
  }
  if (!fs.existsSync(SCHEDULED_BACKUP_DIR)) {
    fs.mkdirSync(SCHEDULED_BACKUP_DIR, { recursive: true });
  }
}

/** Ensures target path stays strictly inside DATA_DIR */
function assertInsideDataDir(filePath: string): void {
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path boundary');
  }
}

export interface StorageFileHealth {
  name: string;
  exists: boolean;
  sizeBytes: number;
  updatedAt: string;
  sha256Short: string;
}

export interface StorageManifest {
  version: number;
  updatedAt: string;
  storeSha256: string;
  settingsSha256: string;
  counts: {
    people: number;
    siswa: number;
    guru: number;
    tendik: number;
    attendance: number;
    leaves: number;
    users: number;
    waLogs: number;
  };
}

export interface StorageHealthReport {
  status: 'sehat' | 'pulih' | 'perhatian';
  statusLabel: string;
  checkedAt: string;
  recoverySource: string;
  settingsRecoverySource: string;
  orphanedTempRemoved: number;
  dailyArchiveCount: number;
  dailyArchiveRange: { earliest: string; latest: string } | null;
  safetySnapshotCount: number;
  totalDataBytes: number;
  counts: StorageManifest['counts'];
  files: StorageFileHealth[];
  manifestUpdatedAt: string;
  manifestMatch: boolean;
  notes: string[];
}

export interface FullBackupPayload {
  format: 'absensiqr-full-backup';
  schemaVersion: 1;
  exportedAt: string;
  checksumSha256: string;
  counts: StorageManifest['counts'];
  settings: Record<string, unknown>;
  store: {
    people: StoreData['people'];
    attendance: StoreData['attendance'];
    leaves: StoreData['leaves'];
    waLogs: StoreData['waLogs'];
    feedback: NonNullable<StoreData['feedback']>;
    financeInquiries: NonNullable<StoreData['financeInquiries']>;
    changeRequests: NonNullable<StoreData['changeRequests']>;
  };
}

let storeRecoverySource = 'store.json';
let settingsRecoverySource = 'settings.json';
let lastOrphanedCleanupCount = 0;

function sha256Hex(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function fsyncDirBestEffort(dirPath: string): void {
  let fd: number | null = null;
  try {
    fd = fs.openSync(dirPath, 'r');
    fs.fsyncSync(fd);
  } catch {
    // Some filesystems do not support fsync on directories
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

/** Crash-safe atomic write: temp file + fsync + close + rename + best-effort dir fsync */
export function atomicWriteJson(filePath: string, data: unknown): void {
  ensureDataDir();
  assertInsideDataDir(filePath);
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const content = JSON.stringify(data, null, 2);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeFileSync(fd, content, { encoding: 'utf8' });
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, filePath);
    fsyncDirBestEffort(path.dirname(filePath));
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

function rotateBackupFile(srcPath: string, prevPath: string): void {
  try {
    assertInsideDataDir(srcPath);
    assertInsideDataDir(prevPath);
    if (!fs.existsSync(srcPath)) return;
    const raw = fs.readFileSync(srcPath, 'utf8');
    // Only rotate a valid JSON file so we never overwrite a good prev backup with corruption
    JSON.parse(raw);
    const tmpPrev = `${prevPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmpPrev, 'w', 0o600);
    try {
      fs.writeFileSync(fd, raw, { encoding: 'utf8' });
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPrev, prevPath);
  } catch {
    // Keep previous backup intact if rotation cannot verify source
  }
}

function quarantineCorruptFile(filePath: string): void {
  try {
    if (!fs.existsSync(filePath)) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.resolve(
      BACKUP_DIR,
      `${path.basename(filePath)}.corrupt-${stamp}.bak`
    );
    assertInsideDataDir(target);
    fs.renameSync(filePath, target);
    console.warn(`Quarantined corrupt file to ${path.basename(target)}`);
  } catch (err) {
    console.error(`Failed to quarantine ${path.basename(filePath)}:`, err);
  }
}

/** Removes orphaned .tmp / .tmp.xlsx files left by abrupt restarts */
export function cleanupOrphanedTempFiles(minAgeMs = 5_000): number {
  ensureDataDir();
  let removed = 0;
  const now = Date.now();
  for (const dir of [DATA_DIR, BACKUP_DIR, DAILY_BACKUP_DIR]) {
    try {
      const entries = fs.readdirSync(dir);
      for (const entry of entries) {
        if (!/\.tmp(\.xlsx)?$/i.test(entry)) continue;
        const full = path.resolve(dir, entry);
        assertInsideDataDir(full);
        const stat = fs.statSync(full);
        if (stat.isFile() && now - stat.mtimeMs >= minAgeMs) {
          fs.unlinkSync(full);
          removed += 1;
        }
      }
    } catch {
      // ignore individual directory scan errors
    }
  }
  return removed;
}

function computeStoreCounts(store: StoreData): StorageManifest['counts'] {
  let siswa = 0;
  let guru = 0;
  let tendik = 0;
  for (const p of store.people) {
    if (p.type === 'siswa') siswa += 1;
    else if (p.type === 'guru') guru += 1;
    else if (p.type === 'tendik') tendik += 1;
  }
  return {
    people: store.people.length,
    siswa,
    guru,
    tendik,
    attendance: store.attendance.length,
    leaves: store.leaves.length,
    users: store.users.length,
    waLogs: store.waLogs.length,
  };
}

function writeStorageManifest(store: StoreData, settings?: ServerSettings): void {
  try {
    const storeRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : '';
    const settingsRaw = fs.existsSync(SETTINGS_PATH) ? fs.readFileSync(SETTINGS_PATH, 'utf8') : '';
    const manifest: StorageManifest = {
      version: 1,
      updatedAt: new Date().toISOString(),
      storeSha256: storeRaw ? sha256Hex(storeRaw) : '',
      settingsSha256: settingsRaw
        ? sha256Hex(settingsRaw)
        : settings
          ? sha256Hex(JSON.stringify(settings))
          : '',
      counts: computeStoreCounts(store),
    };
    atomicWriteJson(STORAGE_MANIFEST_PATH, manifest);
  } catch (err) {
    console.error('Failed updating storage manifest:', err);
  }
}

export function readJsonSafe<T>(filePath: string): T | null {
  try {
    assertInsideDataDir(filePath);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    console.error(`Failed to read ${path.basename(filePath)}:`, err);
    return null;
  }
}

let cachedSettings: ServerSettings | null = null;
let cachedStore: StoreData | null = null;

export function loadSettings(): ServerSettings {
  if (cachedSettings) return cachedSettings;
  ensureDataDir();
  const base = createDefaultSettings();
  settingsRecoverySource = 'settings.json';
  let disk = readJsonSafe<Partial<ServerSettings>>(SETTINGS_PATH);
  if (!disk && fs.existsSync(SETTINGS_PATH)) {
    quarantineCorruptFile(SETTINGS_PATH);
  }
  // Auto-recover from latest then previous rolling backup if main settings.json was missing or corrupt
  if (!disk) {
    const backup = readJsonSafe<Partial<ServerSettings>>(SETTINGS_BACKUP_PATH);
    if (backup && typeof backup === 'object') {
      disk = backup;
      settingsRecoverySource = 'settings.latest.json';
      console.info('Recovered settings from data/backups/settings.latest.json');
    }
  }
  if (!disk) {
    const prev = readJsonSafe<Partial<ServerSettings>>(SETTINGS_PREV_PATH);
    if (prev && typeof prev === 'object') {
      disk = prev;
      settingsRecoverySource = 'settings.prev.json';
      console.info('Recovered settings from data/backups/settings.prev.json');
    }
  }
  if (!disk) {
    settingsRecoverySource = 'default';
  }
  const merged: ServerSettings = disk
    ? {
        ...base,
        ...disk,
        assets: {
          ...base.assets,
          ...(disk.assets ?? {}),
        },
        // Keep server env fallback if disk values are empty (survives container resets)
        appsScriptWebhookUrl:
          typeof disk.appsScriptWebhookUrl === 'string' && disk.appsScriptWebhookUrl.trim()
            ? disk.appsScriptWebhookUrl.trim()
            : (process.env.APPS_SCRIPT_WEBHOOK_URL ?? '').trim(),
        sheetsSpreadsheetUrl:
          typeof disk.sheetsSpreadsheetUrl === 'string' && disk.sheetsSpreadsheetUrl.trim()
            ? disk.sheetsSpreadsheetUrl.trim()
            : (process.env.SHEETS_SPREADSHEET_URL ?? '').trim(),
        waToken:
          typeof disk.waToken === 'string' && disk.waToken.trim()
            ? disk.waToken.trim()
            : (process.env.WA_GATEWAY_TOKEN ?? '').trim(),
        sheetsSecret:
          typeof disk.sheetsSecret === 'string' && disk.sheetsSecret.trim()
            ? disk.sheetsSecret.trim()
            : (process.env.SHEETS_SECRET_TOKEN ?? '').trim(),
      }
    : {
        ...base,
        appsScriptWebhookUrl: (process.env.APPS_SCRIPT_WEBHOOK_URL ?? '').trim(),
        sheetsSpreadsheetUrl: (process.env.SHEETS_SPREADSHEET_URL ?? '').trim(),
        waToken: (process.env.WA_GATEWAY_TOKEN ?? '').trim(),
        sheetsSecret: (process.env.SHEETS_SECRET_TOKEN ?? '').trim(),
      };

  setActiveTimeZone(merged.timeZone);
  cachedSettings = merged;
  atomicWriteJson(SETTINGS_PATH, merged);
  if (!fs.existsSync(SETTINGS_BACKUP_PATH)) {
    atomicWriteJson(SETTINGS_BACKUP_PATH, merged);
  }
  return merged;
}

export function saveSettings(next: ServerSettings): ServerSettings {
  setActiveTimeZone(next.timeZone);
  cachedSettings = next;
  rotateBackupFile(SETTINGS_BACKUP_PATH, SETTINGS_PREV_PATH);
  atomicWriteJson(SETTINGS_PATH, next);
  atomicWriteJson(SETTINGS_BACKUP_PATH, next);
  settingsRecoverySource = 'settings.json';
  if (cachedStore) {
    writeStorageManifest(cachedStore, next);
  }
  return next;
}

export function updateSettings(
  partial: Record<string, unknown>,
  explicitWaToken?: string | null,
  explicitSheetsSecret?: string | null
): ServerSettings {
  const current = loadSettings();
  const merged = mergeRestoredSettings(current, partial);
  if (typeof explicitWaToken === 'string') {
    merged.waToken = explicitWaToken.trim();
  }
  if (typeof explicitSheetsSecret === 'string') {
    merged.sheetsSecret = explicitSheetsSecret.trim();
  }
  return saveSettings(merged);
}

export function saveSheetsStatus(patch: {
  appsScriptWebhookUrl?: string;
  sheetsSpreadsheetUrl?: string;
  sheetsLastTestAt?: string;
  sheetsLastTestOk?: boolean | null;
  sheetsLastTestMessage?: string;
  sheetsLastSyncAt?: string;
  sheetsLastSyncOk?: boolean | null;
  sheetsLastSyncMessage?: string;
  sheetsLastSyncCounts?: SheetSyncCounts | null;
  sheetsLastPullAt?: string;
  sheetsLastPullOk?: boolean | null;
  sheetsLastPullMessage?: string;
  sheetsLastPullSummary?: import('../src/shared/types').SheetsLastPullSummary | null;
  sheetsDriveAutoArchive?: boolean;
  sheetsDriveFolderName?: string;
  sheetsDriveFolderUrl?: string;
  sheetsLastArchiveAt?: string;
  sheetsLastArchiveUrl?: string;
  sheetsDailyArchives?: import('../src/shared/types').DailyDriveArchiveEntry[];
  autoBackupEnabled?: boolean;
  autoBackupTarget?: import('../src/shared/types').AutoBackupTarget;
  autoBackupFrequency?: import('../src/shared/types').AutoBackupFrequency;
  autoBackupTime?: string;
  autoBackupRetentionCount?: number;
  autoBackupLastRunAt?: string;
  autoBackupLastRunOk?: boolean | null;
  autoBackupLastRunMessage?: string;
  autoBackupNextRunAt?: string;
  rolePermissions?: import('../src/shared/types').RolePermissionsMatrix;
}): ServerSettings {
  const current = loadSettings();
  const next: ServerSettings = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
    version: current.version + 1,
  };
  return saveSettings(next);
}

function hydrateUsersWithBackup(usersFromDisk: StoreData['users']): StoreData['users'] {
  const current = Array.isArray(usersFromDisk) ? usersFromDisk : [];
  const backup = readJsonSafe<StoreData['users']>(USERS_BACKUP_PATH);
  const validBackup = Array.isArray(backup) ? backup : [];
  if (current.length === 0 && validBackup.length > 0) {
    console.info(`Recovered ${validBackup.length} user(s) from data/backups/users.latest.json`);
    return validBackup;
  }
  const hasStarterOnly =
    current.length <= 3 &&
    validBackup.length > current.length &&
    validBackup.some((u) => u && u.role === 'admin' && u.active !== false);
  if (hasStarterOnly) {
    console.info(`Recovered ${validBackup.length} user(s) from backup (store had ${current.length})`);
    return validBackup;
  }
  return current;
}

function normalizeStoreObject(disk: Partial<StoreData>): StoreData {
  return {
    people: Array.isArray(disk.people) ? disk.people : [],
    attendance: Array.isArray(disk.attendance) ? disk.attendance : [],
    leaves: Array.isArray(disk.leaves) ? disk.leaves : [],
    waLogs: Array.isArray(disk.waLogs) ? disk.waLogs : [],
    users: hydrateUsersWithBackup(Array.isArray(disk.users) ? disk.users : []),
    feedback: Array.isArray(disk.feedback) ? disk.feedback : [],
    financeInquiries: Array.isArray(disk.financeInquiries) ? disk.financeInquiries : [],
    changeRequests: Array.isArray(disk.changeRequests) ? disk.changeRequests : [],
    auditLogs: Array.isArray(disk.auditLogs) ? disk.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
    teacherSchedules: Array.isArray(disk.teacherSchedules) ? disk.teacherSchedules : [],
    scheduleOverrides: Array.isArray(disk.scheduleOverrides) ? disk.scheduleOverrides : [],
    lastExcelSyncAt:
      typeof disk.lastExcelSyncAt === 'string'
        ? disk.lastExcelSyncAt
        : formatWibTimestamp(new Date()),
  };
}

const VAULT_KEY_PATH = path.resolve(DATA_DIR, '.vault-key');

function getOrCreateVaultKey(): Buffer {
  const envKey = (process.env.CREDENTIAL_VAULT_KEY ?? '').trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  ensureDataDir();
  if (fs.existsSync(VAULT_KEY_PATH)) {
    const raw = fs.readFileSync(VAULT_KEY_PATH, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(VAULT_KEY_PATH, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export interface UserCredentialVaultPayload {
  password?: string;
  pin?: string;
  qrPayload?: string;
}

export function openUserCredentialVault(enc?: string): UserCredentialVaultPayload {
  if (!enc || typeof enc !== 'string') return {};
  try {
    const parts = enc.split('.');
    if (parts.length !== 3) return {};
    const [ivB64, tagB64, dataB64] = parts;
    const key = getOrCreateVaultKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
    const parsed = JSON.parse(dec.toString('utf8')) as UserCredentialVaultPayload;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function sealUserCredentialVault(
  patch: Partial<UserCredentialVaultPayload>,
  existingEnc?: string
): string {
  const current = openUserCredentialVault(existingEnc);
  const next: UserCredentialVaultPayload = { ...current };
  if ('password' in patch) {
    if (patch.password) next.password = String(patch.password);
    else delete next.password;
  }
  if ('pin' in patch) {
    if (patch.pin) next.pin = String(patch.pin);
    else delete next.pin;
  }
  if ('qrPayload' in patch) {
    if (patch.qrPayload) next.qrPayload = String(patch.qrPayload);
    else delete next.qrPayload;
  }
  const key = getOrCreateVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(next), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

export function sanitizeUserForAdmin(user: import('../src/shared/types').ServerUser): import('../src/shared/types').ClientUser {
  const base = sanitizeUserForClient(user);
  const vault = openUserCredentialVault(user.credentialVaultEnc);
  return {
    ...base,
    plainPasswordPreview: vault.password,
    plainPinPreview: vault.pin,
    qrLoginPayloadPreview: vault.qrPayload,
  };
}

export function appendAuditLog(entry: Omit<import('../src/shared/types').AuditLogEntry, 'id' | 'timestamp'>): import('../src/shared/types').AuditLogEntry {
  const store = loadStore();
  const full: import('../src/shared/types').AuditLogEntry = {
    id: `aud-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  const next = [full, ...(Array.isArray(store.auditLogs) ? store.auditLogs : [])].slice(0, MAX_AUDIT_LOGS);
  store.auditLogs = next;
  saveStore(store, false);
  return full;
}

/** Writes automatic per-day archive snapshots (data/backups/daily/YYYY-MM-DD.json) */
export function writeDailyArchiveSnapshots(
  store: StoreData,
  extraDates: string[] = [],
  force = false
): number {
  ensureDataDir();
  const attByDate = new Map<string, AttendanceRecord[]>();
  for (const rec of store.attendance) {
    if (!rec.date) continue;
    const list = attByDate.get(rec.date) ?? [];
    list.push(rec);
    attByDate.set(rec.date, list);
  }
  const leaveByDate = new Map<string, LeaveRequest[]>();
  for (const lv of store.leaves) {
    if (!lv.startDate) continue;
    const list = leaveByDate.get(lv.startDate) ?? [];
    list.push(lv);
    leaveByDate.set(lv.startDate, list);
  }
  const waByDate = new Map<string, WaLogEntry[]>();
  for (const w of store.waLogs) {
    const dt = w.createdAt ? getTodayDateString(new Date(w.createdAt)) : '';
    if (!dt || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    const list = waByDate.get(dt) ?? [];
    list.push(w);
    waByDate.set(dt, list);
  }

  const datesToWrite = new Set<string>([
    ...attByDate.keys(),
    ...leaveByDate.keys(),
    ...extraDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  ]);

  let written = 0;
  const savedAt = new Date().toISOString();
  for (const date of datesToWrite) {
    const dayAtt = attByDate.get(date) ?? [];
    const dayLeaves = leaveByDate.get(date) ?? [];
    const dayWa = waByDate.get(date) ?? [];
    // Skip creating empty daily files unless explicitly requested
    if (dayAtt.length === 0 && dayLeaves.length === 0 && !force) continue;

    const latestAttTs = dayAtt.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), '');
    const latestLvTs = dayLeaves.reduce((m, l) => ((l.updatedAt || l.createdAt) > m ? l.updatedAt || l.createdAt : m), '');
    const sig = `${dayAtt.length}:${latestAttTs}|${dayLeaves.length}:${latestLvTs}|${dayWa.length}`;
    const filePath = path.resolve(DAILY_BACKUP_DIR, `${date}.json`);
    if (!force && lastDailySignatures.get(date) === sig && fs.existsSync(filePath)) {
      continue;
    }

    // Never overwrite a non-empty existing archive with an empty snapshot
    if (dayAtt.length === 0 && dayLeaves.length === 0 && fs.existsSync(filePath)) {
      const existing = readJsonSafe<DailyArchiveFile>(filePath);
      if (existing && ((existing.attendance?.length ?? 0) > 0 || (existing.leaves?.length ?? 0) > 0)) {
        continue;
      }
    }

    try {
      atomicWriteJson(filePath, {
        date,
        savedAt,
        attendance: dayAtt,
        leaves: dayLeaves,
        waLogs: dayWa,
      } satisfies DailyArchiveFile);
      lastDailySignatures.set(date, sig);
      written++;
    } catch (err) {
      console.error(`Failed writing daily backup ${date}:`, err);
    }
  }
  return written;
}

/** Non-destructively merges missing records from data/backups/daily/*.json into the store */
export function restoreFromDailyArchives(store: StoreData): {
  attendanceAdded: number;
  leavesAdded: number;
  filesRead: number;
} {
  ensureDataDir();
  let filesRead = 0;
  const incomingAtt: AttendanceRecord[] = [];
  const incomingLeaves: LeaveRequest[] = [];
  try {
    const entries = fs.readdirSync(DAILY_BACKUP_DIR);
    for (const entry of entries) {
      if (!DAILY_DATE_FILE_REGEX.test(entry)) continue;
      const filePath = path.resolve(DAILY_BACKUP_DIR, entry);
      const data = readJsonSafe<DailyArchiveFile>(filePath);
      if (!data) continue;
      filesRead++;
      if (Array.isArray(data.attendance)) incomingAtt.push(...data.attendance);
      if (Array.isArray(data.leaves)) incomingLeaves.push(...data.leaves);
    }
  } catch (err) {
    console.error('Failed reading daily archives:', err);
  }

  let attendanceAdded = 0;
  let leavesAdded = 0;
  if (incomingAtt.length > 0) {
    const res = mergeAttendanceRecords(store.attendance, incomingAtt);
    store.attendance = res.merged;
    attendanceAdded = res.added;
  }
  if (incomingLeaves.length > 0) {
    const res = mergeLeaveRecords(store.leaves, incomingLeaves);
    store.leaves = res.merged;
    leavesAdded = res.added;
  }
  return { attendanceAdded, leavesAdded, filesRead };
}

export function listDailyArchiveSummaries(storeArg?: StoreData): {
  archives: DailyArchiveSummary[];
  activeDates: ReturnType<typeof summarizeAttendanceDates>;
} {
  ensureDataDir();
  const store = storeArg ?? loadStore();
  const archives: DailyArchiveSummary[] = [];
  try {
    const entries = fs.readdirSync(DAILY_BACKUP_DIR).sort().reverse();
    for (const entry of entries) {
      const m = DAILY_DATE_FILE_REGEX.exec(entry);
      if (!m) continue;
      const data = readJsonSafe<DailyArchiveFile>(path.resolve(DAILY_BACKUP_DIR, entry));
      if (!data) continue;
      archives.push({
        date: data.date || m[1],
        savedAt: data.savedAt || '',
        attendanceCount: Array.isArray(data.attendance) ? data.attendance.length : 0,
        leaveCount: Array.isArray(data.leaves) ? data.leaves.length : 0,
        waLogCount: Array.isArray(data.waLogs) ? data.waLogs.length : 0,
      });
    }
  } catch (err) {
    console.error('Failed listing daily archives:', err);
  }
  return {
    archives,
    activeDates: summarizeAttendanceDates(store.attendance),
  };
}

export function loadStore(): StoreData {
  if (cachedStore) return cachedStore;
  ensureDataDir();
  lastOrphanedCleanupCount += cleanupOrphanedTempFiles();
  storeRecoverySource = 'store.json';
  let disk = readJsonSafe<Partial<StoreData>>(STORE_PATH);
  let recoveredFromBackup = false;

  if (!disk && fs.existsSync(STORE_PATH)) {
    quarantineCorruptFile(STORE_PATH);
  }

  if (!disk || !Array.isArray(disk.people)) {
    const rolling = readJsonSafe<Partial<StoreData>>(STORE_BACKUP_PATH);
    if (rolling && Array.isArray(rolling.people)) {
      disk = rolling;
      recoveredFromBackup = true;
      storeRecoverySource = 'store.latest.json';
      console.info('Recovered store from data/backups/store.latest.json');
    }
  }

  if (!disk || !Array.isArray(disk.people)) {
    const prev = readJsonSafe<Partial<StoreData>>(STORE_PREV_PATH);
    if (prev && Array.isArray(prev.people)) {
      disk = prev;
      recoveredFromBackup = true;
      storeRecoverySource = 'store.prev.json';
      console.info('Recovered store from data/backups/store.prev.json');
    }
  }

  if (!disk || !Array.isArray(disk.people)) {
    const initial = buildInitialStore();
    initial.users = hydrateUsersWithBackup(initial.users);
    restoreFromDailyArchives(initial);
    storeRecoverySource = 'initial_seed';
    cachedStore = initial;
    atomicWriteJson(STORE_PATH, initial);
    atomicWriteJson(STORE_BACKUP_PATH, initial);
    if (initial.users.length > 0) {
      atomicWriteJson(USERS_BACKUP_PATH, initial.users);
    }
    writeStorageManifest(initial, cachedSettings ?? undefined);
    syncExcelWorkbook(initial);
    return initial;
  }

  const hydrated = normalizeStoreObject(disk);

  // Merge any historical records present in daily archives but missing from store.json
  const archiveRecovery = restoreFromDailyArchives(hydrated);
  const needsRewrite =
    recoveredFromBackup ||
    archiveRecovery.attendanceAdded > 0 ||
    archiveRecovery.leavesAdded > 0;

  if (archiveRecovery.attendanceAdded > 0 || archiveRecovery.leavesAdded > 0) {
    console.info(
      `Recovered ${archiveRecovery.attendanceAdded} attendance & ${archiveRecovery.leavesAdded} leave record(s) from daily backups.`
    );
  }

  cachedStore = hydrated;
  if (needsRewrite) {
    atomicWriteJson(STORE_PATH, hydrated);
  }
  if (!fs.existsSync(STORE_BACKUP_PATH)) {
    atomicWriteJson(STORE_BACKUP_PATH, hydrated);
  }
  if (!fs.existsSync(STORE_PREV_PATH)) {
    atomicWriteJson(STORE_PREV_PATH, hydrated);
  }
  if (hydrated.users.length > 0 && !fs.existsSync(USERS_BACKUP_PATH)) {
    atomicWriteJson(USERS_BACKUP_PATH, hydrated.users);
  }
  if (hydrated.attendance.length > 0 || hydrated.leaves.length > 0) {
    writeDailyArchiveSnapshots(hydrated);
  }
  if (!fs.existsSync(STORAGE_MANIFEST_PATH)) {
    writeStorageManifest(hydrated, cachedSettings ?? undefined);
  }
  if (!fs.existsSync(EXCEL_PATH)) {
    syncExcelWorkbook(hydrated);
  }
  return hydrated;
}

export function saveStore(
  next: StoreData,
  syncExcel = true,
  options?: { allowEmptyPeople?: boolean }
): StoreData {
  const previous = cachedStore;
  // Shrink Guard: if active directory unexpectedly drops from >=20 to 0, keep a safety copy first
  if (
    previous &&
    previous.people.length >= 20 &&
    next.people.length === 0 &&
    !options?.allowEmptyPeople
  ) {
    try {
      ensureDataDir();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      atomicWriteJson(path.resolve(BACKUP_DIR, `store.pre-shrink-${stamp}.json`), previous);
      console.warn('Shrink guard saved pre-shrink snapshot before emptying people directory.');
    } catch (err) {
      console.error('Shrink guard snapshot failed:', err);
    }
  }

  // Rotate previous valid rolling backup BEFORE writing the new one
  rotateBackupFile(STORE_BACKUP_PATH, STORE_PREV_PATH);

  // Always persist JSON + rolling backups + daily archives FIRST before Excel serialization
  if (syncExcel) {
    next.lastExcelSyncAt = formatWibTimestamp(new Date());
  }
  cachedStore = next;
  atomicWriteJson(STORE_PATH, next);
  storeRecoverySource = 'store.json';
  try {
    atomicWriteJson(STORE_BACKUP_PATH, next);
  } catch (err) {
    console.error('Failed writing rolling store backup:', err);
  }
  if (Array.isArray(next.users) && next.users.length > 0) {
    try {
      atomicWriteJson(USERS_BACKUP_PATH, next.users);
    } catch (err) {
      console.error('Failed writing users backup:', err);
    }
  }
  try {
    writeDailyArchiveSnapshots(next);
  } catch (err) {
    console.error('Failed writing daily archive snapshot:', err);
  }
  writeStorageManifest(next, cachedSettings ?? undefined);
  if (syncExcel) {
    syncExcelWorkbook(next);
  }
  return next;
}

function inspectFileHealth(filePath: string, label: string): StorageFileHealth {
  try {
    assertInsideDataDir(filePath);
    if (!fs.existsSync(filePath)) {
      return { name: label, exists: false, sizeBytes: 0, updatedAt: '', sha256Short: '' };
    }
    const stat = fs.statSync(filePath);
    const buf = fs.readFileSync(filePath);
    return {
      name: label,
      exists: true,
      sizeBytes: stat.size,
      updatedAt: stat.mtime.toISOString(),
      sha256Short: sha256Hex(buf).slice(0, 12),
    };
  } catch {
    return { name: label, exists: false, sizeBytes: 0, updatedAt: '', sha256Short: '' };
  }
}

export function getStorageHealth(): StorageHealthReport {
  ensureDataDir();
  const store = loadStore();
  const settings = loadSettings();
  const counts = computeStoreCounts(store);

  const files: StorageFileHealth[] = [
    inspectFileHealth(STORE_PATH, 'store.json'),
    inspectFileHealth(STORE_BACKUP_PATH, 'backups/store.latest.json'),
    inspectFileHealth(STORE_PREV_PATH, 'backups/store.prev.json'),
    inspectFileHealth(SETTINGS_PATH, 'settings.json'),
    inspectFileHealth(SETTINGS_BACKUP_PATH, 'backups/settings.latest.json'),
    inspectFileHealth(USERS_BACKUP_PATH, 'backups/users.latest.json'),
    inspectFileHealth(EXCEL_PATH, 'absensi_terpusat.xlsx'),
  ];

  const totalDataBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);

  let dailyArchiveDates: string[] = [];
  let safetySnapshotCount = 0;
  try {
    dailyArchiveDates = fs
      .readdirSync(DAILY_BACKUP_DIR)
      .map((f) => DAILY_DATE_FILE_REGEX.exec(f)?.[1] ?? '')
      .filter(Boolean)
      .sort();
  } catch {
    // ignore
  }
  try {
    safetySnapshotCount = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => /^(store\.pre-|attendance-backup-|.*corrupt-)/i.test(f)).length;
  } catch {
    // ignore
  }

  const manifest = readJsonSafe<StorageManifest>(STORAGE_MANIFEST_PATH);
  const currentStoreRaw = fs.existsSync(STORE_PATH) ? fs.readFileSync(STORE_PATH, 'utf8') : '';
  const currentStoreSha = currentStoreRaw ? sha256Hex(currentStoreRaw) : '';
  const manifestMatch = Boolean(manifest && manifest.storeSha256 && manifest.storeSha256 === currentStoreSha);

  const notes: string[] = [];
  let status: StorageHealthReport['status'] = 'sehat';
  if (storeRecoverySource !== 'store.json' || settingsRecoverySource !== 'settings.json') {
    status = 'pulih';
    notes.push(`Data dipulihkan otomatis dari cadangan (${storeRecoverySource} / ${settingsRecoverySource}).`);
  }
  if (!files[0].exists || !files[3].exists) {
    status = 'perhatian';
    notes.push('Berkas utama penyimpanan belum ditemukan; jalankan verifikasi untuk membangun ulang.');
  }
  if (!manifestMatch && manifest) {
    status = status === 'perhatian' ? 'perhatian' : 'pulih';
    notes.push('Checksum berkas berubah sejak manifest terakhir; klik Periksa & Perkuat untuk menyinkronkan manifest.');
  }
  if (store.people.length === 0) {
    status = 'perhatian';
    notes.push('Direktori siswa/guru masih kosong. Gunakan Read-Only Sheet Sync atau pulihkan cadangan JSON.');
  }
  if (settings.sheetsSyncMode !== 'append_only') {
    notes.push('Proteksi Read-Only Google Sheets aktif: data sumber eksternal aman dari penulisan keluar.');
  }
  if (notes.length === 0) {
    notes.push('Seluruh berkas utama, cadangan berlapis, dan checksum SHA-256 berada dalam kondisi sehat.');
  }

  const statusLabel =
    status === 'sehat'
      ? 'Sehat & Terlindungi'
      : status === 'pulih'
        ? 'Pulih Otomatis'
        : 'Perlu Pemeriksaan';

  return {
    status,
    statusLabel,
    checkedAt: new Date().toISOString(),
    recoverySource: storeRecoverySource,
    settingsRecoverySource,
    orphanedTempRemoved: lastOrphanedCleanupCount,
    dailyArchiveCount: dailyArchiveDates.length,
    dailyArchiveRange:
      dailyArchiveDates.length > 0
        ? { earliest: dailyArchiveDates[0], latest: dailyArchiveDates[dailyArchiveDates.length - 1] }
        : null,
    safetySnapshotCount,
    totalDataBytes,
    counts,
    files,
    manifestUpdatedAt: manifest?.updatedAt ?? '',
    manifestMatch,
    notes,
  };
}

export function verifyAndRepairStorage(): StorageHealthReport {
  ensureDataDir();
  lastOrphanedCleanupCount += cleanupOrphanedTempFiles(0);
  const store = loadStore();
  const settings = loadSettings();
  writeDailyArchiveSnapshots(store, [getTodayDateString()], true);
  if (!fs.existsSync(STORE_BACKUP_PATH)) {
    atomicWriteJson(STORE_BACKUP_PATH, store);
  }
  if (!fs.existsSync(STORE_PREV_PATH)) {
    atomicWriteJson(STORE_PREV_PATH, store);
  }
  if (store.users.length > 0) {
    atomicWriteJson(USERS_BACKUP_PATH, store.users);
  }
  if (!fs.existsSync(SETTINGS_BACKUP_PATH)) {
    atomicWriteJson(SETTINGS_BACKUP_PATH, settings);
  }
  if (!fs.existsSync(SETTINGS_PREV_PATH)) {
    atomicWriteJson(SETTINGS_PREV_PATH, settings);
  }
  writeStorageManifest(store, settings);
  syncExcelWorkbook(store, settings);
  return getStorageHealth();
}

export function buildFullBackupPayload(sanitizedSettings: Record<string, unknown>): FullBackupPayload {
  const store = loadStore();
  const body: Omit<FullBackupPayload, 'checksumSha256'> = {
    format: 'absensiqr-full-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    counts: computeStoreCounts(store),
    settings: sanitizedSettings,
    store: {
      people: store.people,
      attendance: store.attendance,
      leaves: store.leaves,
      waLogs: store.waLogs,
      feedback: store.feedback ?? [],
      financeInquiries: store.financeInquiries ?? [],
      changeRequests: store.changeRequests ?? [],
    },
  };
  const checksumSha256 = sha256Hex(JSON.stringify(body));
  return { ...body, checksumSha256 };
}

/** Non-destructively merges a full JSON backup into current store (never removes existing people, users, or server secrets) */
export function restoreFullBackupMerge(rawPayload: unknown): {
  peopleAdded: number;
  attendanceAdded: number;
  leavesAdded: number;
  waLogsAdded: number;
  settingsRestored: boolean;
  safetySnapshot: string;
} {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new Error('Format berkas cadangan penuh JSON tidak valid.');
  }
  const obj = rawPayload as Record<string, unknown>;
  const storeSection = (obj.store && typeof obj.store === 'object' ? obj.store : obj) as Record<string, unknown>;

  const current = loadStore();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safetyFile = `store.pre-restore-${stamp}.json`;
  atomicWriteJson(path.resolve(BACKUP_DIR, safetyFile), current);

  // Merge people non-destructively by id or (type + code)
  const existingPersonKeys = new Set<string>();
  const existingPersonIds = new Set<string>();
  for (const p of current.people) {
    existingPersonIds.add(p.id);
    if (p.code) existingPersonKeys.add(`${p.type}:${p.code.toLowerCase()}`);
  }
  let peopleAdded = 0;
  const incomingPeople = Array.isArray(storeSection.people) ? storeSection.people : [];
  const mergedPeople = [...current.people];
  for (const raw of incomingPeople) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as StoreData['people'][number];
    if (!p.id || !p.name || !p.type) continue;
    const key = p.code ? `${p.type}:${String(p.code).toLowerCase()}` : '';
    if (existingPersonIds.has(p.id) || (key && existingPersonKeys.has(key))) continue;
    mergedPeople.push(p);
    existingPersonIds.add(p.id);
    if (key) existingPersonKeys.add(key);
    peopleAdded += 1;
  }

  // Merge attendance & leaves using existing safe merge utilities
  const incomingAtt = Array.isArray(storeSection.attendance)
    ? (storeSection.attendance as AttendanceRecord[])
    : [];
  const attMerge = mergeAttendanceRecords(current.attendance, incomingAtt);

  const incomingLeaves = Array.isArray(storeSection.leaves)
    ? (storeSection.leaves as LeaveRequest[])
    : [];
  const leaveMerge = mergeLeaveRecords(current.leaves, incomingLeaves);

  // Merge WA logs by id
  const waIds = new Set(current.waLogs.map((w) => w.id));
  const mergedWa = [...current.waLogs];
  let waLogsAdded = 0;
  const incomingWa = Array.isArray(storeSection.waLogs) ? (storeSection.waLogs as WaLogEntry[]) : [];
  for (const w of incomingWa) {
    if (!w || !w.id || waIds.has(w.id)) continue;
    mergedWa.push(w);
    waIds.add(w.id);
    waLogsAdded += 1;
  }

  const nextStore: StoreData = {
    ...current,
    people: mergedPeople,
    attendance: attMerge.merged,
    leaves: leaveMerge.merged,
    waLogs: mergedWa.slice(0, 2000),
  };
  saveStore(nextStore, true);

  let settingsRestored = false;
  if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
    updateSettings(obj.settings as Record<string, unknown>, null, null);
    settingsRestored = true;
  }

  return {
    peopleAdded,
    attendanceAdded: attMerge.added,
    leavesAdded: leaveMerge.added,
    waLogsAdded,
    settingsRestored,
    safetySnapshot: safetyFile,
  };
}

export interface ScheduledSnapshotSummary {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
  sha256Short: string;
  peopleCount: number;
  attendanceCount: number;
  leavesCount: number;
}

export function writeScheduledBackupSnapshot(
  sanitizedSettings: Record<string, unknown>,
  retentionCount = 14
): ScheduledSnapshotSummary {
  ensureDataDir();
  const payload = buildFullBackupPayload(sanitizedSettings);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `auto-backup-${stamp}.json`;
  const targetPath = path.resolve(SCHEDULED_BACKUP_DIR, fileName);
  assertInsideDataDir(targetPath);
  atomicWriteJson(targetPath, payload);

  // Prune older snapshots beyond retention cap safely
  const safeCap = Math.max(3, Math.min(60, Math.round(retentionCount || 14)));
  try {
    const files = fs
      .readdirSync(SCHEDULED_BACKUP_DIR)
      .filter((f) => SCHEDULED_FILE_REGEX.test(f))
      .sort()
      .reverse();
    for (const stale of files.slice(safeCap)) {
      const stalePath = path.resolve(SCHEDULED_BACKUP_DIR, stale);
      assertInsideDataDir(stalePath);
      fs.unlinkSync(stalePath);
    }
  } catch (err) {
    console.error('Failed pruning old scheduled snapshots:', err);
  }

  const stat = fs.statSync(targetPath);
  return {
    fileName,
    createdAt: payload.exportedAt,
    sizeBytes: stat.size,
    sha256Short: payload.checksumSha256.slice(0, 12),
    peopleCount: payload.counts.people,
    attendanceCount: payload.counts.attendance,
    leavesCount: payload.counts.leaves,
  };
}

export function listScheduledBackupSnapshots(): ScheduledSnapshotSummary[] {
  ensureDataDir();
  const list: ScheduledSnapshotSummary[] = [];
  try {
    const entries = fs
      .readdirSync(SCHEDULED_BACKUP_DIR)
      .filter((f) => SCHEDULED_FILE_REGEX.test(f))
      .sort()
      .reverse();
    for (const fileName of entries) {
      const fullPath = path.resolve(SCHEDULED_BACKUP_DIR, fileName);
      assertInsideDataDir(fullPath);
      const stat = fs.statSync(fullPath);
      const parsed = readJsonSafe<Partial<FullBackupPayload>>(fullPath);
      list.push({
        fileName,
        createdAt: typeof parsed?.exportedAt === 'string' ? parsed.exportedAt : stat.mtime.toISOString(),
        sizeBytes: stat.size,
        sha256Short:
          typeof parsed?.checksumSha256 === 'string' ? parsed.checksumSha256.slice(0, 12) : '',
        peopleCount: Number(parsed?.counts?.people ?? 0),
        attendanceCount: Number(parsed?.counts?.attendance ?? 0),
        leavesCount: Number(parsed?.counts?.leaves ?? 0),
      });
    }
  } catch (err) {
    console.error('Failed listing scheduled snapshots:', err);
  }
  return list;
}

export function readScheduledBackupSnapshotBuffer(fileName: string): Buffer | null {
  if (!SCHEDULED_FILE_REGEX.test(fileName)) return null;
  const fullPath = path.resolve(SCHEDULED_BACKUP_DIR, fileName);
  assertInsideDataDir(fullPath);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

/** Resets ONLY local active attendance/leaves/WA logs — creates a backup first and strictly preserves settings, people, users & Spreadsheet history */
export function clearAttendanceOnly(): StoreData {
  const current = loadStore();
  // Always keep a dated safety snapshot before clearing local attendance records
  try {
    ensureDataDir();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    atomicWriteJson(path.resolve(BACKUP_DIR, `attendance-backup-${stamp}.json`), {
      savedAt: new Date().toISOString(),
      attendance: current.attendance,
      leaves: current.leaves,
      waLogs: current.waLogs,
    });
    writeDailyArchiveSnapshots(current, [], true);
  } catch (err) {
    console.error('Safety backup before clear failed:', err);
  }
  lastDailySignatures.clear();
  const next: StoreData = {
    ...current,
    attendance: [],
    leaves: [],
    waLogs: [],
    lastExcelSyncAt: new Date().toISOString(),
  };
  return saveStore(next, true);
}

function appendSheetWithHeaders(
  wb: XLSX.WorkBook,
  sheetName: string,
  rows: Array<Record<string, string | number>>,
  fallbackHeaders: string[]
): void {
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([fallbackHeaders]);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
}

export function syncExcelWorkbook(store: StoreData, settingsArg?: ServerSettings): void {
  try {
    ensureDataDir();
    assertInsideDataDir(EXCEL_PATH);
    const settings = settingsArg ?? loadSettings();
    const { tabs } = buildAllSpreadsheetTabs(store, settings);
    const wb = XLSX.utils.book_new();

    appendSheetWithHeaders(wb, 'Ringkasan', tabs.Ringkasan, ['Tanggal_Sinkron', 'Tanggal_Laporan', 'Status_Hari_Ini', 'Hari_Efektif_Mingguan', 'Sekolah', 'Total_Siswa', 'Total_Guru', 'Total_Tendik']);
    appendSheetWithHeaders(wb, 'Siswa', tabs.Siswa, ['NISN', 'Nama', 'JK', 'Kelas', 'No_WA', 'Nama_Wali', 'Wali_Kelas', 'WA_Wali_Kelas', 'Kode_QR', 'Aktif', 'Diperbarui']);
    appendSheetWithHeaders(wb, 'Guru', tabs.Guru, ['NIP_NUPTK', 'Nama', 'JK', 'Unit_Kelas', 'No_WA', 'Kode_QR', 'Aktif', 'Diperbarui']);
    appendSheetWithHeaders(wb, 'Tendik', tabs.Tendik, ['NIP_ID_Staf', 'Nama', 'JK', 'Unit_Jabatan', 'No_WA', 'Kode_QR', 'Aktif', 'Diperbarui']);
    appendSheetWithHeaders(wb, 'Absensi', tabs.Absensi, ['ID', 'Tanggal', 'Sesi_Jam', 'Mapel', 'Tipe', 'NISN_NIP', 'Nama', 'Kelas', 'Jam_Masuk', 'Jam_Pulang', 'Status', 'Metode', 'Catatan', 'Pencatat', 'Diperbarui']);
    appendSheetWithHeaders(wb, 'Izin_Sakit', tabs.Izin_Sakit, ['ID', 'NISN_NIP', 'Nama', 'Kelas', 'Jenis', 'Mulai', 'Selesai', 'Alasan', 'Status', 'Pengaju', 'Peran_Pengaju', 'Peninjau', 'Catatan_Tinjau', 'Dibuat']);
    appendSheetWithHeaders(wb, 'Rekap_Kelas', tabs.Rekap_Kelas as unknown as Array<Record<string, string | number>>, ['Tanggal', 'Kelas', 'Wali_Kelas', 'WA_Wali_Kelas', 'Total_Siswa', 'Hadir', 'Terlambat', 'Pulang', 'Izin', 'Sakit', 'Belum_Absen', 'Persentase_Hadir']);
    appendSheetWithHeaders(wb, 'Kalender', tabs.Kalender, ['ID', 'Judul', 'Kategori', 'Tanggal_Mulai', 'Tanggal_Selesai', 'Status_Hari', 'Catatan']);
    appendSheetWithHeaders(wb, 'Pengguna', tabs.Pengguna, ['Username', 'Nama', 'Peran', 'Kelas_Binaan', 'No_WA', 'Aktif', 'Diperbarui']);
    appendSheetWithHeaders(wb, 'Log_WA', tabs.Log_WA, ['ID', 'Waktu', 'Penerima', 'No_WA', 'Kategori', 'Provider', 'Status', 'Pesan', 'Detail']);
    appendSheetWithHeaders(wb, 'Pengaturan', tabs.Pengaturan, ['Kunci', 'Nilai']);
    appendSheetWithHeaders(
      wb,
      'Kontak_Layanan',
      buildServiceContactRows(settings).map((r) => ({ ...r })),
      ['ID', 'Kategori', 'Tingkat', 'Label', 'Nama', 'No_WA', 'Diperbarui']
    );

    const scheduleRows = (store.teacherSchedules ?? []).map((s) => ({
      ID: s.id,
      Guru: s.teacherName,
      Hari: DAY_OF_WEEK_LABELS[s.dayOfWeek] ?? String(s.dayOfWeek),
      Mulai: s.startTime,
      Selesai: s.endTime,
      Kelas: s.className,
      Mapel: s.subject,
      Aktif: s.active ? 'Ya' : 'Tidak',
    }));
    appendSheetWithHeaders(wb, 'Jadwal_Guru', scheduleRows, ['ID', 'Guru', 'Hari', 'Mulai', 'Selesai', 'Kelas', 'Mapel', 'Aktif']);

    const overrideRows = (store.scheduleOverrides ?? []).map((o) => ({
      ID: o.id,
      Tanggal: o.date,
      Jenis: SCHEDULE_OVERRIDE_TYPE_LABELS[o.type] ?? o.type,
      Judul: o.title,
      Mulai: o.startTime || 'Seharian',
      Selesai: o.endTime || '-',
      Kelas: o.classNames.length > 0 ? o.classNames.join(', ') : 'Semua Kelas',
      Guru: o.teacherIds.length > 0 ? o.teacherIds.join(', ') : 'Semua Guru',
      Catatan: o.note,
      Aktif: o.active ? 'Ya' : 'Tidak',
    }));
    appendSheetWithHeaders(wb, 'Acara_Khusus', overrideRows, ['ID', 'Tanggal', 'Jenis', 'Judul', 'Mulai', 'Selesai', 'Kelas', 'Guru', 'Catatan', 'Aktif']);

    const auditRows = (store.auditLogs ?? []).slice(0, 500).map((a) => ({
      ID: a.id,
      Waktu: a.timestamp,
      Kategori: a.category,
      Aktivitas: a.action,
      Pelaku: a.actorName,
      Peran: a.actorRole,
      Sasaran: a.targetName || '-',
      Status: a.status,
      Detail: a.detail,
    }));
    appendSheetWithHeaders(wb, 'Log_Audit', auditRows, ['ID', 'Waktu', 'Kategori', 'Aktivitas', 'Pelaku', 'Peran', 'Sasaran', 'Status', 'Detail']);

    // Rotate previous permanent Excel snapshot before atomic replace
    if (fs.existsSync(EXCEL_PATH)) {
      const prevExcel = path.resolve(BACKUP_DIR, 'absensi_terpusat.prev.xlsx');
      try {
        fs.copyFileSync(EXCEL_PATH, prevExcel);
      } catch {
        // non-fatal
      }
    }

    const tmpExcel = `${EXCEL_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp.xlsx`;
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    fs.writeFileSync(tmpExcel, buf);
    fs.renameSync(tmpExcel, EXCEL_PATH);
  } catch (err) {
    console.error('Excel workbook sync error:', err);
  }
}

export function buildEmptyTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const wsSiswa = XLSX.utils.json_to_sheet([
    {
      NISN: '0081234567',
      Nama: 'Nama Lengkap Siswa Contoh',
      JK: 'L',
      Kelas: 'X IPA 1',
      No_WA: '081234567890',
      Nama_Wali: 'Nama Orang Tua / Wali',
      Wali_Kelas: 'Ust. Cecep Maulana, S.Pd.',
      WA_Wali_Kelas: '081395001101',
      Kode_QR: 'MABH-S-0081234567',
      Aktif: 'Ya',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsSiswa, 'Siswa');

  const wsGuru = XLSX.utils.json_to_sheet([
    {
      NIP_NUPTK: '198501012010011001',
      Nama: 'Nama Lengkap Guru Contoh',
      JK: 'L',
      Unit_Kelas: 'Dewan Guru',
      No_WA: '081312345678',
      Kode_QR: 'MABH-G-198501012010011001',
      Aktif: 'Ya',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsGuru, 'Guru');

  const wsTendik = XLSX.utils.json_to_sheet([
    {
      NIP_ID_Staf: 'TU-2026-001',
      Nama: 'Nama Staf TU / Tendik Contoh',
      JK: 'L',
      Unit_Jabatan: 'Staf TU / Tendik',
      No_WA: '081398765432',
      Kode_QR: 'MABH-T-TU-2026-001',
      Aktif: 'Ya',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsTendik, 'Tendik');

  const wsPengguna = XLSX.utils.json_to_sheet([
    {
      Username: 'walikelas.xipa1',
      Nama: 'Nama Wali Kelas / Petugas',
      Peran: 'wali_kelas',
      Kelas_Binaan: 'X IPA 1',
      No_WA: '081395001101',
      Aktif: 'Ya',
      Kata_Sandi: '',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsPengguna, 'Pengguna');

  const wsGuide = XLSX.utils.json_to_sheet([
    { Langkah: 1, Keterangan: 'Isi data siswa pada sheet Siswa. Jangan mengubah nama kolom baris pertama.' },
    { Langkah: 2, Keterangan: 'Isi data guru pada sheet Guru (format JK: L atau P).' },
    { Langkah: 3, Keterangan: 'Isi data staf tata usaha / tenaga kependidikan pada sheet Tendik.' },
    { Langkah: 4, Keterangan: 'Isi akun admin/petugas/wali kelas pada sheet Pengguna (Peran: admin, petugas, atau wali_kelas).' },
    { Langkah: 5, Keterangan: 'Kolom Kata_Sandi pada sheet Pengguna boleh dikosongkan untuk akun lama (kata sandi tetap aman) atau otomatis dibuatkan untuk akun baru.' },
    { Langkah: 6, Keterangan: 'Format nomor WA diawali 08 atau 62. Kosongkan Kode_QR bila ingin dibuat otomatis.' },
    { Langkah: 7, Keterangan: 'Simpan berkas sebagai .xlsx (Excel Workbook), lalu unggah lewat menu Excel & Sheets atau Pengguna.' },
  ]);
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildUsersTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const wsPengguna = XLSX.utils.json_to_sheet([
    {
      Username: 'petugas1',
      Nama: 'CONTOH Guru Mapel 1 (Ganti dengan nama asli)',
      Peran: 'petugas',
      Mapel: 'Matematika',
      Kelas_Binaan: '',
      No_WA: '081234567890',
      Aktif: 'Ya',
      Kata_Sandi: 'mapel01',
      PIN: '123456',
    },
    {
      Username: 'petugas2',
      Nama: 'CONTOH Guru Mapel 2 (Ganti dengan nama asli)',
      Peran: 'petugas',
      Mapel: 'Bahasa Indonesia',
      Kelas_Binaan: '',
      No_WA: '081234567891',
      Aktif: 'Ya',
      Kata_Sandi: 'mapel02',
      PIN: '112233',
    },
    {
      Username: 'walix1',
      Nama: 'CONTOH Wali Kelas X IPA 1',
      Peran: 'wali_kelas',
      Mapel: 'PAI',
      Kelas_Binaan: 'X IPA 1',
      No_WA: '081395001101',
      Aktif: 'Ya',
      Kata_Sandi: '',
      PIN: '',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsPengguna, 'Pengguna');

  const wsGuide = XLSX.utils.json_to_sheet([
    { Langkah: 1, Keterangan: 'Username wajib unik (min. 3 karakter, huruf kecil/angka). Contoh: petugas1, petugas2, atau nama pendek.' },
    { Langkah: 2, Keterangan: 'Nilai Peran: petugas (Guru Mapel/Piket), wali_kelas (Wali Kelas/KTU/Kepsek), atau admin.' },
    { Langkah: 3, Keterangan: 'Isi Mapel untuk guru agar otomatis tampil saat guru masuk kelas dan melakukan absensi.' },
    { Langkah: 4, Keterangan: 'Isi Kelas_Binaan khusus untuk peran wali_kelas (misal: X IPA 1, atau "Guru & Tendik" untuk KTU/Kepsek).' },
    { Langkah: 5, Keterangan: 'Kata_Sandi opsional (min. 4 karakter, contoh: mapel01, mapel02). Kosongkan agar sistem membuat sandi acak aman otomatis.' },
    { Langkah: 6, Keterangan: 'PIN opsional (4-8 digit angka, contoh: 123456 / 112233) untuk Login PIN & Absen Mandiri. Disarankan mengganti PIN contoh sebelum dipakai.' },
  ]);
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildClassStudentsTemplateBuffer(defaultClass = 'X IPA 1'): Buffer {
  const wb = XLSX.utils.book_new();
  const wsSiswa = XLSX.utils.json_to_sheet([
    {
      NISN: '0081234561',
      Nama: 'CONTOH Ahmad Fauzi (Ganti dengan data asli)',
      JK: 'L',
      Kelas: defaultClass,
      No_WA: '081234567890',
      Nama_Wali: 'Bpk. Fauzi',
      Wali_Kelas: '',
      WA_Wali_Kelas: '',
      Aktif: 'Ya',
    },
    {
      NISN: '0081234562',
      Nama: 'CONTOH Siti Aminah (Ganti dengan data asli)',
      JK: 'P',
      Kelas: defaultClass,
      No_WA: '081234567891',
      Nama_Wali: 'Ibu Aminah',
      Wali_Kelas: '',
      WA_Wali_Kelas: '',
      Aktif: 'Ya',
    },
  ]);
  XLSX.utils.book_append_sheet(wb, wsSiswa, 'Siswa');

  const wsGuide = XLSX.utils.json_to_sheet([
    { Langkah: 1, Keterangan: 'NISN dan Nama wajib diisi. Baris tanpa NISN atau Nama akan dilewati otomatis.' },
    { Langkah: 2, Keterangan: 'JK diisi L (Laki-laki) atau P (Perempuan).' },
    { Langkah: 3, Keterangan: 'Kolom Kelas boleh dikosongkan jika Anda sudah memilih Kelas Tujuan saat upload.' },
    { Langkah: 4, Keterangan: 'Wali Kelas hanya dapat menambahkan siswa ke kelas binaannya sendiri (pengajuan dikirim ke Admin).' },
  ]);
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export interface StoredSessionRecord {
  tokenHash: string;
  role: 'admin' | 'petugas' | 'wali_kelas' | 'orang_tua';
  userId: string;
  username: string;
  name: string;
  assignedClass: string;
  subject?: string;
  studentId?: string;
  studentCode?: string;
  studentName?: string;
  createdAt: string;
  expiresAt: string;
}

export function loadSessions(): StoredSessionRecord[] {
  const data = readJsonSafe<StoredSessionRecord[]>(SESSION_PATH);
  if (!Array.isArray(data)) return [];
  const now = Date.now();
  return data.filter((s) => s && typeof s.tokenHash === 'string' && Date.parse(s.expiresAt) > now);
}

export function saveSessions(sessions: StoredSessionRecord[]): void {
  atomicWriteJson(SESSION_PATH, sessions);
}
