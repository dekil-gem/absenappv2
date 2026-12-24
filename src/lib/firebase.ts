import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  getTodayDateString,
  sanitizeQrVoiceName,
  sanitizeQrVoicePitch,
  sanitizeUiScale,
} from '../shared/rules';
import type {
  AccentColor,
  AttendanceRecord,
  AttendanceStatus,
  ClientSettings,
  QrVoiceGender,
  QrVoiceLanguage,
  TableDensity,
  ThemeMode,
  UiStyle,
} from '../shared/types';

// Initialize Firebase App and explicit named Firestore database.
// Force long-polling to avoid WebChannel streaming transport errors behind proxies/iframes.
const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  { experimentalForceLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

export const FIREBASE_RUNTIME_ADMIN_EMAIL = 'hasimfajari@gmail.com';
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirestoreError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  let inner = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string') {
      inner = parsed.error;
    }
  } catch {
    // plain error message
  }
  const lower = inner.toLowerCase();
  if (lower.includes('quota exceeded')) {
    return 'Kuota harian Firestore tercapai. Kuota akan direset esok hari (tengah malam Pacific).';
  }
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Akses Firestore ditolak. Pastikan akun Google terverifikasi dan memiliki izin admin cloud.';
  }
  if (lower.includes('the client is offline')) {
    return 'Koneksi ke Firestore sedang offline. Periksa koneksi internet dan konfigurasi Firebase.';
  }
  if (lower.includes('transport errored') || lower.includes('webchannel') || lower.includes('unavailable')) {
    return 'Koneksi jaringan ke Firestore terputus sementara. Periksa koneksi internet atau firewall lalu coba lagi.';
  }
  if (lower.includes('popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum proses selesai.';
  }
  if (lower.includes('popup-blocked')) {
    return 'Popup login Google diblokir browser. Izinkan popup untuk melanjutkan.';
  }
  return inner || 'Terjadi kesalahan saat berkomunikasi dengan Firestore.';
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

// Validation helpers mirroring firebase-blueprint.json verbatim
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DOC_ID_SAFE_REGEX = /[^a-zA-Z0-9_\-]/g;

const VALID_THEMES: ThemeMode[] = ['light', 'dark'];
const VALID_UI_STYLES: UiStyle[] = ['classic', 'modern', 'soft', 'ultra'];
const VALID_ACCENTS: AccentColor[] = ['emerald', 'blue', 'indigo', 'amber', 'rose', 'slate'];
const VALID_DENSITIES: TableDensity[] = ['compact', 'normal', 'comfortable'];
const VALID_STATUSES: AttendanceStatus[] = ['Hadir', 'Terlambat', 'Pulang', 'Izin', 'Sakit', 'Alpha'];

const VALID_VOICE_GENDERS: QrVoiceGender[] = ['female', 'male'];
const VALID_VOICE_LANGS: QrVoiceLanguage[] = ['id', 'en', 'ar', 'su'];

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : fallback;
  return s.slice(0, maxLen);
}

function sanitizeDocId(raw: string, fallbackPrefix: string): string {
  const clean = raw.replace(DOC_ID_SAFE_REGEX, '_').slice(0, 120);
  return clean.length >= 1 ? clean : `${fallbackPrefix}_${Date.now()}`;
}

export interface CloudSchoolSettings {
  foundationName: string;
  schoolName: string;
  schoolAddress: string;
  npsn: string;
  nsm: string;
  schoolEmail: string;
  academicYear: string;
  principalName: string;
  principalNip: string;
  checkInStart: string;
  checkInLate: string;
  checkOutStart: string;
  themeMode: ThemeMode;
  uiStyle: UiStyle;
  accentColor: AccentColor;
  tableDensity: TableDensity;
  uiScale: number;
  qrSoundEnabled: boolean;
  qrVoiceEnabled: boolean;
  qrVoiceGender: QrVoiceGender;
  qrVoiceLanguage: QrVoiceLanguage;
  qrVoiceName: string;
  qrVoicePitch: number;
  counselorName: string;
  syncIntervalSec: number;
  updatedByUid: string;
  updatedAt?: string;
}

export interface CloudSummary {
  hasSettings: boolean;
  settingsUpdatedAt: string;
  snapshotCount: number;
  lastAuditText: string;
  isCloudAdmin: boolean;
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  await upsertUserProfile(result.user);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function upsertUserProfile(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const path = `userProfiles/${user.uid}`;
  const ref = doc(db, 'userProfiles', user.uid);
  const displayName = clampString(user.displayName || user.email.split('@')[0], 120, 'Pengguna');
  const email = clampString(user.email, 160);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        role: 'member', // Never self-assign admin or elevated roles
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkIsCloudAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === FIREBASE_RUNTIME_ADMIN_EMAIL.toLowerCase()) return true;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

function toIsoString(ts: unknown): string {
  if (!ts) return '';
  if (typeof ts === 'string') return ts;
  if (typeof ts === 'object' && 'toDate' in ts && typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  return '';
}

export async function syncSchoolSettingsToFirestore(settings: ClientSettings): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Silakan masuk dengan akun Google terverifikasi terlebih dahulu.');
  }

  const schoolName = clampString(settings.schoolName, 120, 'MA BAITULHIKMAH');
  const checkInStart = TIME_REGEX.test(settings.checkInStart) ? settings.checkInStart : '06:00';
  const checkInLate = TIME_REGEX.test(settings.checkInLate) ? settings.checkInLate : '07:15';
  const checkOutStart = TIME_REGEX.test(settings.checkOutStart) ? settings.checkOutStart : '14:30';
  const themeMode: ThemeMode = VALID_THEMES.includes(settings.themeMode) ? settings.themeMode : 'light';
  const uiStyle: UiStyle =
    settings.uiStyle && VALID_UI_STYLES.includes(settings.uiStyle) ? settings.uiStyle : 'modern';
  const accentColor: AccentColor = VALID_ACCENTS.includes(settings.accentColor)
    ? settings.accentColor
    : 'emerald';
  const tableDensity: TableDensity = VALID_DENSITIES.includes(settings.tableDensity)
    ? settings.tableDensity
    : 'normal';
  const syncIntervalSec = Math.min(300, Math.max(5, Math.round(Number(settings.syncIntervalSec) || 15)));
  const uiScale = sanitizeUiScale(settings.uiScale);
  const qrSoundEnabled = settings.qrSoundEnabled !== false;
  const qrVoiceEnabled = settings.qrVoiceEnabled !== false;
  const qrVoiceGender: QrVoiceGender =
    settings.qrVoiceGender && VALID_VOICE_GENDERS.includes(settings.qrVoiceGender)
      ? settings.qrVoiceGender
      : 'female';
  const qrVoiceLanguage: QrVoiceLanguage =
    settings.qrVoiceLanguage && VALID_VOICE_LANGS.includes(settings.qrVoiceLanguage)
      ? settings.qrVoiceLanguage
      : 'id';
  const qrVoiceName = clampString(sanitizeQrVoiceName(settings.qrVoiceName), 120);
  const qrVoicePitch = sanitizeQrVoicePitch(settings.qrVoicePitch);
  const counselorName = clampString(settings.counselorName, 120);

  // Strictly exclude waToken, waApiUrl, counselorPhone, Sheets URLs, and heavy base64 assets
  const payload = {
    foundationName: clampString(settings.foundationName, 160),
    schoolName,
    schoolAddress: clampString(settings.schoolAddress, 300),
    npsn: clampString(settings.npsn, 30),
    nsm: clampString(settings.nsm, 30),
    schoolEmail: clampString(settings.schoolEmail, 160),
    academicYear: clampString(settings.academicYear, 20),
    principalName: clampString(settings.principalName, 120),
    principalNip: clampString(settings.principalNip, 40),
    checkInStart,
    checkInLate,
    checkOutStart,
    themeMode,
    uiStyle,
    accentColor,
    tableDensity,
    uiScale,
    qrSoundEnabled,
    qrVoiceEnabled,
    qrVoiceGender,
    qrVoiceLanguage,
    qrVoiceName,
    qrVoicePitch,
    counselorName,
    syncIntervalSec,
    updatedByUid: user.uid,
    updatedAt: serverTimestamp(),
  };

  const path = 'schoolSettings/main';
  try {
    await setDoc(doc(db, 'schoolSettings', 'main'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pullSchoolSettingsFromFirestore(): Promise<CloudSchoolSettings | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Silakan masuk dengan akun Google terverifikasi terlebih dahulu.');
  }
  const path = 'schoolSettings/main';
  try {
    const snap = await getDoc(doc(db, 'schoolSettings', 'main'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      foundationName: clampString(data.foundationName, 160),
      schoolName: clampString(data.schoolName, 120, 'MA BAITULHIKMAH'),
      schoolAddress: clampString(data.schoolAddress, 300),
      npsn: clampString(data.npsn, 30),
      nsm: clampString(data.nsm, 30),
      schoolEmail: clampString(data.schoolEmail, 160),
      academicYear: clampString(data.academicYear, 20),
      principalName: clampString(data.principalName, 120),
      principalNip: clampString(data.principalNip, 40),
      checkInStart: TIME_REGEX.test(String(data.checkInStart)) ? String(data.checkInStart) : '06:30',
      checkInLate: TIME_REGEX.test(String(data.checkInLate)) ? String(data.checkInLate) : '07:15',
      checkOutStart: TIME_REGEX.test(String(data.checkOutStart)) ? String(data.checkOutStart) : '14:00',
      themeMode: VALID_THEMES.includes(data.themeMode as ThemeMode)
        ? (data.themeMode as ThemeMode)
        : 'light',
      uiStyle: VALID_UI_STYLES.includes(data.uiStyle as UiStyle)
        ? (data.uiStyle as UiStyle)
        : 'modern',
      accentColor: VALID_ACCENTS.includes(data.accentColor as AccentColor)
        ? (data.accentColor as AccentColor)
        : 'emerald',
      tableDensity: VALID_DENSITIES.includes(data.tableDensity as TableDensity)
        ? (data.tableDensity as TableDensity)
        : 'normal',
      uiScale: sanitizeUiScale(data.uiScale),
      qrSoundEnabled: data.qrSoundEnabled !== false,
      qrVoiceEnabled: data.qrVoiceEnabled !== false,
      qrVoiceGender: VALID_VOICE_GENDERS.includes(data.qrVoiceGender as QrVoiceGender)
        ? (data.qrVoiceGender as QrVoiceGender)
        : 'female',
      qrVoiceLanguage: VALID_VOICE_LANGS.includes(data.qrVoiceLanguage as QrVoiceLanguage)
        ? (data.qrVoiceLanguage as QrVoiceLanguage)
        : 'id',
      qrVoiceName: clampString(sanitizeQrVoiceName(data.qrVoiceName), 120),
      qrVoicePitch: sanitizeQrVoicePitch(data.qrVoicePitch),
      counselorName: clampString(data.counselorName, 120),
      syncIntervalSec: Math.min(300, Math.max(5, Math.round(Number(data.syncIntervalSec) || 15))),
      updatedByUid: String(data.updatedByUid ?? ''),
      updatedAt: toIsoString(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncAttendanceSnapshotsToFirestore(
  records: AttendanceRecord[]
): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Silakan masuk dengan akun Google terverifikasi terlebih dahulu.');
  }

  // Cap at 20 latest snapshots to stay well within free-tier write quotas
  const batch = records.slice(0, 20);
  let synced = 0;

  for (const record of batch) {
    const docId = sanitizeDocId(record.id || `${record.date}_${record.code}`, 'att');
    const path = `attendanceSnapshots/${docId}`;
    const ref = doc(db, 'attendanceSnapshots', docId);
    const status: AttendanceStatus = VALID_STATUSES.includes(record.status)
      ? record.status
      : 'Hadir';
    const date = DATE_REGEX.test(record.date)
      ? record.date
      : getTodayDateString();

    const common = {
      code: clampString(record.code, 40, 'N/A'),
      name: clampString(record.name, 120, 'Anonim'),
      className: clampString(record.className, 60, '-'),
      date,
      checkInTime: clampString(record.checkInTime, 10),
      checkOutTime: clampString(record.checkOutTime, 10),
      status,
      updatedAt: serverTimestamp(),
    };

    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, common);
      } else {
        await setDoc(ref, {
          ...common,
          recordedByUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      synced += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  return synced;
}

export async function writeCloudAuditLog(action: string, detail: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const docId = sanitizeDocId(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, 'audit');
  const path = `auditLogs/${docId}`;
  try {
    await setDoc(doc(db, 'auditLogs', docId), {
      action: clampString(action, 80, 'sync'),
      detail: clampString(detail, 300),
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCloudSummary(user: User): Promise<CloudSummary> {
  if (!user.emailVerified) {
    return {
      hasSettings: false,
      settingsUpdatedAt: '',
      snapshotCount: 0,
      lastAuditText: '',
      isCloudAdmin: false,
    };
  }

  const isCloudAdmin = await checkIsCloudAdmin(user);

  let hasSettings = false;
  let settingsUpdatedAt = '';
  try {
    const sSnap = await getDoc(doc(db, 'schoolSettings', 'main'));
    if (sSnap.exists()) {
      hasSettings = true;
      settingsUpdatedAt = toIsoString(sSnap.data().updatedAt);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'schoolSettings/main');
  }

  let snapshotCount = 0;
  try {
    const attQuery = isCloudAdmin
      ? query(collection(db, 'attendanceSnapshots'), limit(50))
      : query(
          collection(db, 'attendanceSnapshots'),
          where('recordedByUid', '==', user.uid),
          limit(50)
        );
    const attSnap = await getDocs(attQuery);
    snapshotCount = attSnap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'attendanceSnapshots');
  }

  let lastAuditText = '';
  try {
    const logQuery = isCloudAdmin
      ? query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(1))
      : query(
          collection(db, 'auditLogs'),
          where('createdByUid', '==', user.uid),
          limit(1)
        );
    const logSnap = await getDocs(logQuery);
    if (!logSnap.empty) {
      const first = logSnap.docs[0].data();
      const dt = toIsoString(first.createdAt);
      const timeLabel = dt ? new Date(dt).toLocaleString('id-ID') : '';
      lastAuditText = `${String(first.action ?? 'sync')}${timeLabel ? ` (${timeLabel})` : ''}`;
    }
  } catch (error) {
    // Missing composite index or empty log should not crash status card
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.LIST, 'auditLogs');
    }
  }

  return {
    hasSettings,
    settingsUpdatedAt,
    snapshotCount,
    lastAuditText,
    isCloudAdmin,
  };
}
