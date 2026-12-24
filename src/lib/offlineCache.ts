/**
 * Persistent browser-side cache (IndexedDB with localStorage fallback)
 * for non-secret settings, operational directory/attendance snapshots,
 * and queued offline actions so petugas/wali kelas can keep working even
 * when the main server temporarily sleeps or admin is logged out.
 *
 * Security invariant: NEVER stores waToken, sheetsSecret, passwordHash,
 * passwordSalt, or session tokens.
 */
import type {
  AttendanceRecord,
  ClientSettings,
  ClientUser,
  DataChangeRequest,
  FeedbackEntry,
  FinanceInquiry,
  LeaveRequest,
  PersonRecord,
  PublicSettings,
  WaLogEntry,
} from '../shared/types';

export interface OfflineSnapshot {
  savedAt: string;
  publicSettings?: PublicSettings;
  staffSettings?: ClientSettings | null;
  people?: PersonRecord[];
  attendance?: AttendanceRecord[];
  leaves?: LeaveRequest[];
  waLogs?: WaLogEntry[];
  users?: ClientUser[];
  feedback?: FeedbackEntry[];
  financeInquiries?: FinanceInquiry[];
  changeRequests?: DataChangeRequest[];
  classes?: string[];
  lastExcelSyncAt?: string;
}

export type OfflineQueueAction =
  | {
      id: string;
      kind: 'scan';
      createdAt: string;
      payload: {
        code: string;
        method: 'QR Kamera' | 'Input Manual' | 'Simulasi';
        sessionSlot: string;
        subject: string;
      };
      label: string;
    }
  | {
      id: string;
      kind: 'manual_attendance';
      createdAt: string;
      payload: Record<string, unknown>;
      label: string;
    }
  | {
      id: string;
      kind: 'leave';
      createdAt: string;
      payload: Record<string, unknown>;
      label: string;
    };

const DB_NAME = 'absensiqr_offline_db_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const SNAPSHOT_KEY = 'latest_snapshot';
const QUEUE_KEY = 'action_queue';
const LS_SNAPSHOT_FALLBACK = 'absensiqr_snapshot_lite_v1';
const LS_QUEUE_FALLBACK = 'absensiqr_offline_queue_v1';
const LS_UI_SCALE_KEY = 'absensiqr_ui_scale_v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function readLocalUiScale(): number | null {
  try {
    const raw = window.localStorage.getItem(LS_UI_SCALE_KEY);
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0.8 || n > 1.25) return null;
    return Math.round(n * 100) / 100;
  } catch {
    return null;
  }
}

export function writeLocalUiScale(scale: number): void {
  try {
    window.localStorage.setItem(LS_UI_SCALE_KEY, String(scale));
  } catch {
    // ignore storage quota errors
  }
}

/** Strips oversized inline data URLs only if writing fallback to localStorage */
function stripHeavyImagesForLiteCache(snapshot: OfflineSnapshot): OfflineSnapshot {
  const lightPeople = snapshot.people?.map((p) =>
    p.photoUrl?.startsWith('data:') || p.signatureUrl?.startsWith('data:')
      ? {
          ...p,
          photoUrl: p.photoUrl?.startsWith('data:') ? '' : p.photoUrl,
          signatureUrl: p.signatureUrl?.startsWith('data:') ? '' : p.signatureUrl,
        }
      : p
  );
  return {
    ...snapshot,
    people: lightPeople,
  };
}

let snapshotWriteChain: Promise<void> = Promise.resolve();
let queueWriteChain: Promise<void> = Promise.resolve();

export async function saveOfflineSnapshot(snapshot: OfflineSnapshot): Promise<void> {
  // Serialize read-modify-write so concurrent partial updates never race or clobber cached data
  const run = snapshotWriteChain.then(async () => {
    const existing = await loadOfflineSnapshot();
    const payload: OfflineSnapshot = {
      ...(existing ?? {}),
      ...snapshot,
      savedAt: snapshot.savedAt || new Date().toISOString(),
    };
    const ok = await idbSet(SNAPSHOT_KEY, payload);
    if (!ok) {
      try {
        window.localStorage.setItem(
          LS_SNAPSHOT_FALLBACK,
          JSON.stringify(stripHeavyImagesForLiteCache(payload))
        );
      } catch {
        // ignore quota errors
      }
    }
  });
  snapshotWriteChain = run.catch(() => {});
  return run;
}

export async function loadOfflineSnapshot(): Promise<OfflineSnapshot | null> {
  const fromIdb = await idbGet<OfflineSnapshot>(SNAPSHOT_KEY);
  if (fromIdb) return fromIdb;
  try {
    const raw = window.localStorage.getItem(LS_SNAPSHOT_FALLBACK);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineSnapshot;
  } catch {
    return null;
  }
}

export async function readOfflineQueue(): Promise<OfflineQueueAction[]> {
  const fromIdb = await idbGet<OfflineQueueAction[]>(QUEUE_KEY);
  if (Array.isArray(fromIdb)) return fromIdb;
  try {
    const raw = window.localStorage.getItem(LS_QUEUE_FALLBACK);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineQueueAction[]) : [];
  } catch {
    return [];
  }
}

async function writeOfflineQueue(queue: OfflineQueueAction[]): Promise<void> {
  const ok = await idbSet(QUEUE_KEY, queue);
  if (!ok) {
    try {
      window.localStorage.setItem(LS_QUEUE_FALLBACK, JSON.stringify(queue));
    } catch {
      // ignore quota errors
    }
  }
}

export async function enqueueOfflineAction(action: OfflineQueueAction): Promise<number> {
  let nextLen = 0;
  const run = queueWriteChain.then(async () => {
    const current = await readOfflineQueue();
    // Deduplicate identical scan code + session queued within the last 60 seconds
    if (action.kind === 'scan') {
      const nowMs = Date.parse(action.createdAt) || Date.now();
      const dup = current.some(
        (item) =>
          item.kind === 'scan' &&
          item.payload.code.trim().toLowerCase() === action.payload.code.trim().toLowerCase() &&
          item.payload.sessionSlot === action.payload.sessionSlot &&
          Math.abs(nowMs - (Date.parse(item.createdAt) || 0)) < 60_000
      );
      if (dup) {
        nextLen = current.length;
        return;
      }
    }
    const next = [...current, action];
    await writeOfflineQueue(next);
    nextLen = next.length;
  });
  queueWriteChain = run.catch(() => {});
  await run;
  return nextLen;
}

export async function removeOfflineQueueItem(id: string): Promise<number> {
  let nextLen = 0;
  const run = queueWriteChain.then(async () => {
    const current = await readOfflineQueue();
    const next = current.filter((item) => item.id !== id);
    await writeOfflineQueue(next);
    nextLen = next.length;
  });
  queueWriteChain = run.catch(() => {});
  await run;
  return nextLen;
}

export async function clearOfflineQueue(): Promise<void> {
  const run = queueWriteChain.then(() => writeOfflineQueue([]));
  queueWriteChain = run.catch(() => {});
  return run;
}

export interface BrowserStorageInfo {
  supported: boolean;
  persisted: boolean | null;
  usageBytes: number;
  quotaBytes: number;
  queueCount: number;
}

export async function requestPersistentBrowserStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getBrowserStorageInfo(): Promise<BrowserStorageInfo> {
  const queue = await readOfflineQueue();
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { supported: false, persisted: null, usageBytes: 0, quotaBytes: 0, queueCount: queue.length };
    }
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : null;
    const est = navigator.storage.estimate ? await navigator.storage.estimate() : null;
    return {
      supported: true,
      persisted,
      usageBytes: Number(est?.usage ?? 0),
      quotaBytes: Number(est?.quota ?? 0),
      queueCount: queue.length,
    };
  } catch {
    return { supported: false, persisted: null, usageBytes: 0, quotaBytes: 0, queueCount: queue.length };
  }
}

/** True when a fetch error indicates the server is unreachable or restarting. */
export function isNetworkOrServerUnavailable(err: unknown): boolean {
  if (!err) return false;
  const e = err as { status?: number; message?: string; name?: string };
  if (typeof e.status === 'number') {
    return e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504;
  }
  const msg = String(e.message ?? '').toLowerCase();
  return (
    e.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('tidak dapat terhubung') ||
    msg.includes('offline')
  );
}
