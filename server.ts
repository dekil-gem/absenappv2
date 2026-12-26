import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import * as XLSX from 'xlsx';
import {
  attachSession,
  checkAuthRateLimit,
  clearFailedAuthAttempts,
  clearSelfAttendanceCookie,
  clearSessionCookie,
  createSelfAttendanceToken,
  createSession,
  csrfCheck,
  generateNumericPin,
  generateQrLoginToken,
  hasEnvAdminPasscode,
  hashPassword,
  needsFirstRunAdminSetup,
  recordFailedAuthAttempt,
  requireAuth,
  requireRole,
  resolveSelfAttendancePersonId,
  revokeSession,
  setSelfAttendanceCookie,
  setSessionCookie,
  verifyEnvAdminPasscode,
  verifyPassword,
  verifyQrLoginToken,
  type AuthenticatedRequest,
} from './server/auth';
import {
  extractQrLoginToken,
  formatQrLoginPayload,
  isValidPinFormat,
  normalizePinInput,
} from './src/shared/authCredentials';
import {
  broadcastDomainEvent,
  broadcastSettingsUpdated,
  getConnectedClientCount,
  registerSseClient,
  startSseHeartbeat,
  unregisterSseClient,
} from './server/sse';
import {
  appendAuditLog,
  buildClassStudentsTemplateBuffer,
  buildEmptyTemplateBuffer,
  buildFullBackupPayload,
  buildUsersTemplateBuffer,
  clearAttendanceOnly,
  EXCEL_PATH,
  getStorageHealth,
  listDailyArchiveSummaries,
  listScheduledBackupSnapshots,
  loadSettings,
  loadStore,
  readScheduledBackupSnapshotBuffer,
  restoreFullBackupMerge,
  sanitizeUserForAdmin,
  saveSheetsStatus,
  saveStore,
  sealUserCredentialVault,
  syncExcelWorkbook,
  updateSettings,
  verifyAndRepairStorage,
  writeDailyArchiveSnapshots,
  writeScheduledBackupSnapshot,
} from './server/storage';
import {
  AUDIT_CATEGORY_LABELS,
  filterAuditLogs,
  listUniqueAuditActions,
  sanitizeAuditLogs,
  summarizeAuditStats,
} from './src/shared/audit';
import {
  analyzeScheduleImportConflicts,
  buildScheduleCsvContent,
  buildScheduleExportRows,
  buildScheduleTemplateRows,
  buildSubjectSummaryCsvContent,
  buildSubjectSummaryRows,
  buildSubjectTemplateRows,
  canStaffScanClassNow,
  DAY_OF_WEEK_LABELS,
  filterTeacherSchedules,
  getDayOfWeekFromIsoDate,
  isTeacherRequiredOnDate,
  parseImportedScheduleRows,
  parseImportedSubjectRows,
  sanitizeScheduleOverrideEvent,
  sanitizeTeacherScheduleEntry,
  SCHEDULE_OVERRIDE_TYPE_LABELS,
} from './src/shared/schedules';
import {
  computeNextScheduledBackupIso,
  isScheduledBackupDue,
  sanitizeAutoBackupFrequency,
  sanitizeAutoBackupRetentionCount,
  sanitizeAutoBackupTarget,
  sanitizeAutoBackupTime,
} from './src/shared/backupSchedule';
import {
  analyzeChangeRequestDuplicates,
  analyzeLeaveConflicts,
  datesOverlap,
  isSamePersonForLeave,
} from './src/shared/approvals';
import { getDayCalendarStatus } from './src/shared/calendar';
import {
  buildAutoAlphaCandidates,
  buildFollowUpMessage,
  isDateClosedForAlpha,
} from './src/shared/monitoring';
import { buildMonthlyMultiTabWorkbookData } from './src/shared/monthlyExcel';
import {
  mergeAttendanceRecords,
  mergeLeaveRecords,
  mergePeopleRecords,
  parseAttendanceRowsFromSheet,
  parseLeaveRowsFromSheet,
  resolveScanTimestamp,
  summarizeAttendanceDates,
} from './src/shared/historyMerge';
import {
  buildWaMeUrl,
  createDefaultSheetsPullScopes,
  evaluateQrScan,
  getCurrentTimeString,
  getDefaultClassNameForType,
  getLessonSessionShortLabel,
  getQrPrefixForType,
  getTimeZoneShortLabel,
  getTodayDateString,
  isNonStudentUnit,
  isSafeAssetSrc,
  isSingleArrivalPersonType,
  isStaffSupervisionScope,
  isValidSafeHttpUrl,
  matchesAssignedScope,
  normalizePhoneWA,
  parseLessonSession,
  parsePersonType,
  resolveCounselorForClass,
  resolveTreasurerForClass,
  sanitizeBackupExport,
  sanitizeCounselorContacts,
  sanitizeFeedbackCategory,
  sanitizeFeedbackStatus,
  sanitizePersonForClient,
  sanitizeSettingsForClient,
  sanitizeSettingsForPublic,
  sanitizeSheetsLivePullIntervalSec,
  sanitizeSheetsPullScopes,
  sanitizeSheetsSyncMode,
  sanitizeTreasurerContacts,
  sanitizeUserForClient,
  timeToMinutes,
} from './src/shared/rules';
import {
  APPS_SCRIPT_MANIFEST_JSON,
  APPS_SCRIPT_VERSION,
  buildAllSpreadsheetTabs,
  buildAppsScriptTemplateCode,
  buildDailyDriveArchivePayload,
  buildFullSpreadsheetPayload,
  buildScheduleSpreadsheetPayload,
  buildServiceContactRows,
  buildServiceContactsSpreadsheetPayload,
  countTotalSpreadsheetRows,
  diagnoseAppsScriptError,
  diagnoseAppsScriptUrl,
  mergeDriveArchiveEntries,
  parseServiceContactsFromSheetRows,
  parseSettingsFromSheetRows,
} from './src/shared/sheetsSync';
import {
  DEFAULT_ROLE_PERMISSIONS,
  resolveEffectivePermissions,
  resolveUserPermissionProfile,
  sanitizePermissionOverrides,
  sanitizePermissionProfileInput,
  sanitizeRolePermissionsMatrix,
} from './src/shared/permissions';
import type {
  AttendanceRecord,
  ChangeRequestAction,
  DailyDriveArchiveEntry,
  DataChangeRequest,
  FeedbackEntry,
  FinanceInquiry,
  FinanceInquiryStatus,
  LeaveRequest,
  PermissionKey,
  PersonChangePayload,
  PersonRecord,
  ServerSettings,
  ServerUser,
  SessionInfo,
  SheetsLastPullSummary,
  SheetsPullScopes,
  WaLogEntry,
} from './src/shared/types';

const PORT = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use(attachSession);

// Basic security headers (no X-Frame-Options so AI Studio iframe works cleanly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// CSRF protection on all mutating /api/* calls
app.use('/api', csrfCheck);

function listUniqueClasses(people: PersonRecord[]): string[] {
  const set = new Set<string>();
  for (const p of people) {
    if (p.className && !isNonStudentUnit(p.className)) {
      set.add(p.className);
    }
  }
  if (set.size === 0) {
    return ['X IPA 1', 'XI IPS 1', 'XII IPA 1'];
  }
  return Array.from(set).sort();
}

function getDatesInRange(start: string, end: string): string[] {
  const out: string[] = [];
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    return [start];
  }
  const cur = new Date(s);
  let guard = 0;
  while (cur <= e && guard < 31) {
    out.push(getTodayDateString(cur));
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return out;
}

async function dispatchWhatsAppServer(
  recipientName: string,
  recipientPhone: string,
  category: WaLogEntry['category'],
  message: string
): Promise<{ entry: WaLogEntry; waMeUrl: string }> {
  const settings = loadSettings();
  const normalizedPhone = normalizePhoneWA(recipientPhone);
  const waMeUrl = buildWaMeUrl(normalizedPhone, message);
  const token = (settings.waToken ?? '').trim();

  let status: WaLogEntry['status'] = 'Tautan Manual';
  let provider: WaLogEntry['provider'] = 'wa.me';
  let detail = 'Token gateway WhatsApp belum dikonfigurasi di server. Gunakan tautan manual wa.me.';

  if (token && normalizedPhone && settings.waApiUrl && isValidSafeHttpUrl(settings.waApiUrl)) {
    try {
      provider = settings.waProvider;
      let resp: globalThis.Response;
      if (settings.waProvider === 'fonnte') {
        const body = new URLSearchParams({
          target: normalizedPhone,
          message,
          countryCode: '62',
        });
        resp = await fetch(settings.waApiUrl, {
          method: 'POST',
          headers: { Authorization: token },
          body,
        });
      } else if (settings.waProvider === 'wablas') {
        resp = await fetch(settings.waApiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: token,
          },
          body: JSON.stringify({ phone: normalizedPhone, message }),
        });
      } else {
        resp = await fetch(settings.waApiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ target: normalizedPhone, recipientName, message, category }),
        });
      }
      if (resp.ok) {
        status = 'Terkirim';
        detail = `Gateway ${settings.waProvider} merespons HTTP ${resp.status}.`;
      } else {
        status = 'Gagal';
        detail = `Gateway ${settings.waProvider} mengembalikan HTTP ${resp.status}.`;
      }
    } catch {
      status = 'Gagal';
      detail = `Koneksi ke gateway ${settings.waProvider} gagal. Gunakan tautan cadangan wa.me.`;
    }
  }

  const entry: WaLogEntry = {
    id: `wa-${crypto.randomBytes(5).toString('hex')}`,
    recipientName,
    recipientPhone: normalizedPhone,
    category,
    provider,
    message,
    status,
    detail,
    createdAt: new Date().toISOString(),
  };

  const store = loadStore();
  store.waLogs.unshift(entry);
  store.waLogs = store.waLogs.slice(0, 300);
  saveStore(store, false);
  broadcastDomainEvent('wa_logged', { summary: `WA ke ${recipientName}: ${status}` });

  return { entry, waMeUrl };
}

// =========================================================
// PUBLIC & AUTH ROUTES
// =========================================================

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, connectedClients: getConnectedClientCount() });
});

app.get('/api/public/settings', (_req: Request, res: Response) => {
  res.json({ settings: sanitizeSettingsForPublic(loadSettings()) });
});

app.get('/api/events', (req: AuthenticatedRequest, res: Response) => {
  const clientId = registerSseClient(res, req.session ?? null);
  req.on('close', () => {
    unregisterSseClient(clientId);
  });
});

function enrichSessionWithPermissions(
  session: SessionInfo | null | undefined,
  settings: ServerSettings = loadSettings()
): SessionInfo | null {
  if (!session) return null;
  if (session.role === 'orang_tua') return session;
  const store = loadStore();
  const user = store.users.find((u) => u.id === session.userId);
  const subject = user?.subject ?? session.subject ?? '';
  const permissionProfile = resolveUserPermissionProfile({
    role: session.role,
    subject,
    permissionProfile: user?.permissionProfile,
  });
  const permissionOverrides = user?.permissionOverrides;
  const effectivePermissions = resolveEffectivePermissions(
    {
      role: session.role,
      subject,
      permissionProfile: user?.permissionProfile,
      permissionOverrides,
    },
    settings.rolePermissions
  );
  return {
    ...session,
    subject,
    personId: user?.personId ?? session.personId,
    permissionProfile: permissionProfile ?? undefined,
    permissionOverrides,
    effectivePermissions,
    unrestrictedOfficer: session.role === 'admin' || Boolean(user?.unrestrictedOfficer),
  };
}

function hasServerPermission(session: SessionInfo | null | undefined, key: PermissionKey): boolean {
  if (!session) return false;
  if (session.role === 'admin') return true;
  const enriched = enrichSessionWithPermissions(session);
  return Boolean(enriched?.effectivePermissions?.[key]);
}

app.get('/api/auth/status', (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  res.json({
    authenticated: Boolean(req.session),
    session: enrichSessionWithPermissions(req.session ?? null, settings),
    needsAdminSetup: needsFirstRunAdminSetup(),
    hasEnvAdminPasscode: hasEnvAdminPasscode(),
    publicSettings: sanitizeSettingsForPublic(settings),
  });
});

app.post('/api/auth/setup-admin', (req: Request, res: Response) => {
  if (!needsFirstRunAdminSetup()) {
    res.status(409).json({ error: 'Akun Admin utama sudah dikonfigurasi.' });
    return;
  }

  const username = String(req.body?.username ?? 'admin').trim().toLowerCase();
  const name = String(req.body?.name ?? 'Administrator Utama').trim();
  const password = String(req.body?.password ?? '');
  const rawPin = String(req.body?.pin ?? '').trim();
  const createDemoStaff = Boolean(req.body?.createDemoStaff);

  if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: 'Username minimal 3 karakter (huruf kecil, angka, titik, atau garis bawah).' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }
  if (rawPin && !isValidPinFormat(rawPin)) {
    res.status(400).json({ error: 'PIN harus berupa 4–8 digit angka.' });
    return;
  }

  const store = loadStore();
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const pinCreds = rawPin ? hashPassword(rawPin) : null;

  const adminUser: ServerUser = {
    id: `u-admin-${crypto.randomBytes(4).toString('hex')}`,
    username,
    name: name || 'Administrator Utama',
    role: 'admin',
    assignedClass: '',
    phone: '',
    passwordHash: hash,
    passwordSalt: salt,
    ...(pinCreds ? { pinHash: pinCreds.hash, pinSalt: pinCreds.salt } : {}),
    active: true,
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(adminUser);

  if (createDemoStaff) {
    const existingNames = new Set(store.users.map((u) => u.username));
    if (!existingNames.has('petugas')) {
      const pHash = hashPassword(password);
      store.users.push({
        id: 'u-petugas-1',
        username: 'petugas',
        name: 'Petugas Piket Gerbang',
        role: 'petugas',
        assignedClass: '',
        phone: '081395001100',
        passwordHash: pHash.hash,
        passwordSalt: pHash.salt,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (!existingNames.has('walikelas')) {
      const wHash = hashPassword(password);
      store.users.push({
        id: 'u-wali-xipa1',
        username: 'walikelas',
        name: 'Ust. Cecep Maulana, S.Pd.',
        role: 'wali_kelas',
        assignedClass: 'X IPA 1',
        phone: '081395001101',
        passwordHash: wHash.hash,
        passwordSalt: wHash.salt,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  saveStore(store, false);

  const { rawToken, session } = createSession({
    role: 'admin',
    userId: adminUser.id,
    username: adminUser.username,
    name: adminUser.name,
    assignedClass: '',
  });
  setSessionCookie(req, res, rawToken);
  res.status(201).json({ session, token: rawToken });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const expectedRole = req.body?.role as string | undefined;

  if (!username || !password) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  // Optional env passcode override strictly for Admin
  if (hasEnvAdminPasscode() && (username === 'admin' || expectedRole === 'admin') && verifyEnvAdminPasscode(password)) {
    const { rawToken, session } = createSession({
      role: 'admin',
      userId: 'env-admin',
      username: 'admin',
      name: 'Administrator Utama',
      assignedClass: '',
    });
    setSessionCookie(req, res, rawToken);
    appendAuditLog({
      category: 'auth',
      action: 'Login Admin (Env Passcode)',
      actorId: 'env-admin',
      actorName: 'Administrator Utama',
      actorRole: 'admin',
      detail: 'Berhasil masuk ke portal Admin.',
      status: 'ok',
      ip: req.ip,
    });
    res.json({ session, token: rawToken });
    return;
  }

  const store = loadStore();
  const user = store.users.find((u) => u.username.toLowerCase() === username && u.active);
  if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    appendAuditLog({
      category: 'auth',
      action: 'Login gagal (sandi/username salah)',
      actorId: username,
      actorName: username,
      actorRole: expectedRole || 'unknown',
      detail: `Percobaan masuk gagal untuk username "${username}".`,
      status: 'error',
      ip: req.ip,
    });
    res.status(401).json({ error: 'Username atau kata sandi tidak valid.' });
    return;
  }

  if (expectedRole === 'admin' && user.role !== 'admin') {
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Admin.' });
    return;
  }
  if (expectedRole === 'petugas' && user.role !== 'petugas' && user.role !== 'admin') {
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Petugas.' });
    return;
  }
  if (expectedRole === 'wali_kelas' && user.role !== 'wali_kelas' && user.role !== 'admin') {
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Wali Kelas.' });
    return;
  }

  const { rawToken, session } = createSession({
    role: user.role,
    userId: user.id,
    username: user.username,
    name: user.name,
    assignedClass: user.assignedClass,
    subject: user.subject ?? '',
  });
  setSessionCookie(req, res, rawToken);
  appendAuditLog({
    category: 'auth',
    action: 'Login berhasil',
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    detail: `Masuk sebagai ${user.role}${user.assignedClass ? ` (${user.assignedClass})` : ''}.`,
    status: 'ok',
    ip: req.ip,
  });
  res.json({ session: enrichSessionWithPermissions(session), token: rawToken });
});

app.post('/api/auth/pin-login', (req: Request, res: Response) => {
  const limit = checkAuthRateLimit(req, 'pin');
  if (!limit.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan PIN gagal. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const pin = normalizePinInput(String(req.body?.pin ?? ''));
  const expectedRole = req.body?.role as string | undefined;

  if (!isValidPinFormat(pin)) {
    res.status(400).json({ error: 'PIN harus berupa 4–8 digit angka.' });
    return;
  }

  const store = loadStore();
  let matchedUser: ServerUser | null = null;

  if (username) {
    const candidate = store.users.find(
      (u) => u.active && u.username.toLowerCase() === username && u.pinHash && u.pinSalt
    );
    if (candidate && verifyPassword(pin, candidate.pinHash!, candidate.pinSalt!)) {
      matchedUser = candidate;
    }
  } else {
    const matches: ServerUser[] = [];
    for (const candidate of store.users) {
      if (!candidate.active || !candidate.pinHash || !candidate.pinSalt) continue;
      if (verifyPassword(pin, candidate.pinHash, candidate.pinSalt)) {
        matches.push(candidate);
      }
    }
    if (matches.length > 1) {
      res.status(409).json({
        error: 'PIN ini dipakai lebih dari satu akun. Masukkan username Anda untuk masuk.',
      });
      return;
    }
    matchedUser = matches[0] ?? null;
  }

  if (!matchedUser) {
    recordFailedAuthAttempt(req, 'pin');
    res.status(401).json({ error: 'Username atau PIN tidak valid, atau PIN belum diaktifkan oleh Admin.' });
    return;
  }

  if (expectedRole === 'admin' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'pin');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Admin.' });
    return;
  }
  if (expectedRole === 'petugas' && matchedUser.role !== 'petugas' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'pin');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Petugas.' });
    return;
  }
  if (expectedRole === 'wali_kelas' && matchedUser.role !== 'wali_kelas' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'pin');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Wali Kelas.' });
    return;
  }

  clearFailedAuthAttempts(req, 'pin');
  const { rawToken, session } = createSession({
    role: matchedUser.role,
    userId: matchedUser.id,
    username: matchedUser.username,
    name: matchedUser.name,
    assignedClass: matchedUser.assignedClass,
    subject: matchedUser.subject ?? '',
  });
  setSessionCookie(req, res, rawToken);
  res.json({ session, token: rawToken });
});

app.post('/api/auth/qr-login', (req: Request, res: Response) => {
  const limit = checkAuthRateLimit(req, 'qr');
  if (!limit.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan QR gagal. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const rawPayload = String(req.body?.token ?? req.body?.qr ?? '').trim();
  const expectedRole = req.body?.role as string | undefined;
  const extracted = extractQrLoginToken(rawPayload);

  if (!extracted) {
    recordFailedAuthAttempt(req, 'qr');
    res.status(400).json({ error: 'Kode QR bukan QR Login yang valid. Gunakan Kartu Login QR dari Admin.' });
    return;
  }

  const store = loadStore();
  const matchedUser = store.users.find(
    (u) => u.active && u.qrLoginTokenHash && verifyQrLoginToken(extracted, u.qrLoginTokenHash)
  );

  if (!matchedUser) {
    recordFailedAuthAttempt(req, 'qr');
    res.status(401).json({ error: 'Kartu Login QR tidak dikenali atau sudah dicabut oleh Admin.' });
    return;
  }

  if (expectedRole === 'admin' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'qr');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Admin.' });
    return;
  }
  if (expectedRole === 'petugas' && matchedUser.role !== 'petugas' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'qr');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Petugas.' });
    return;
  }
  if (expectedRole === 'wali_kelas' && matchedUser.role !== 'wali_kelas' && matchedUser.role !== 'admin') {
    recordFailedAuthAttempt(req, 'qr');
    res.status(403).json({ error: 'Akun ini tidak memiliki akses ke portal Wali Kelas.' });
    return;
  }

  clearFailedAuthAttempts(req, 'qr');
  const { rawToken, session } = createSession({
    role: matchedUser.role,
    userId: matchedUser.id,
    username: matchedUser.username,
    name: matchedUser.name,
    assignedClass: matchedUser.assignedClass,
    subject: matchedUser.subject ?? '',
  });
  setSessionCookie(req, res, rawToken);
  res.json({ session, token: rawToken });
});

app.post('/api/auth/parent-login', (req: Request, res: Response) => {
  const limit = checkAuthRateLimit(req, 'parent');
  if (!limit.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const nisn = String(req.body?.nisn ?? '').trim();
  const qrValue = String(req.body?.qrValue ?? '').trim();
  const phone = normalizePhoneWA(String(req.body?.phone ?? ''));

  if ((!nisn && !qrValue) || !phone) {
    res.status(400).json({ error: 'NISN (atau scan QR kartu siswa) dan Nomor WhatsApp terdaftar wajib diisi.' });
    return;
  }

  const store = loadStore();
  const student = store.people.find((p) => {
    if (p.type !== 'siswa' || !p.active) return false;
    if (normalizePhoneWA(p.phone) !== phone) return false;
    if (qrValue) {
      return p.qrValue.trim().toLowerCase() === qrValue.toLowerCase() || p.code.trim() === qrValue;
    }
    return p.code.trim() === nisn;
  });

  if (!student) {
    recordFailedAuthAttempt(req, 'parent');
    res.status(401).json({ error: 'Kombinasi NISN/QR Kartu dan Nomor WhatsApp tidak ditemukan dalam data sekolah.' });
    return;
  }

  clearFailedAuthAttempts(req, 'parent');
  const { rawToken, session } = createSession({
    role: 'orang_tua',
    userId: `parent-${student.id}`,
    username: student.code,
    name: student.parentName || `Wali ${student.name}`,
    assignedClass: student.className,
    studentId: student.id,
    studentCode: student.code,
    studentName: student.name,
  });
  setSessionCookie(req, res, rawToken);
  res.json({ session, token: rawToken });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
  if (req.session) {
    appendAuditLog({
      category: 'auth',
      action: 'Logout',
      actorId: req.session.userId,
      actorName: req.session.name,
      actorRole: req.session.role,
      detail: 'Keluar dari sesi portal.',
      status: 'ok',
      ip: req.ip,
    });
  }
  revokeSession(req.sessionTokenHash);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// =========================================================
// PARENT SELF-SERVICE ROUTES (/orang-tua)
// =========================================================

app.get('/api/parent/me', requireRole('orang_tua'), (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.session?.studentId;
  const store = loadStore();
  const settings = loadSettings();
  const student = store.people.find((p) => p.id === studentId);
  if (!student) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  const attendance = store.attendance
    .filter((a) => a.personId === student.id)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.checkInTime < b.checkInTime ? 1 : -1));
  const leaves = store.leaves
    .filter((l) => l.personId === student.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const today = getTodayDateString();
  const todayRecord = attendance.find((a) => a.date === today) ?? null;
  const homeroomWaUrl = student.homeroomPhone
    ? buildWaMeUrl(
        student.homeroomPhone,
        `Assalamualaikum ${student.homeroomTeacher ?? 'Bapak/Ibu Wali Kelas'}, saya wali murid dari ${student.name} (${student.className}).`
      )
    : '';
  const counselorList = sanitizeCounselorContacts(settings.counselorContacts);
  const resolvedCounselor = resolveCounselorForClass(student.className, settings);
  const counselorName = resolvedCounselor.name;
  const counselorPhone = resolvedCounselor.phone;
  const counselorWaUrl = counselorPhone
    ? buildWaMeUrl(
        counselorPhone,
        `Assalamualaikum ${counselorName}, saya wali murid dari ${student.name} (NISN: ${student.code}, Kelas: ${student.className}). Saya ingin berkonsultasi / menyampaikan laporan terkait ananda.`
      )
    : '';
  const treasurerList = sanitizeTreasurerContacts(settings.treasurerContacts);
  const resolvedTreasurer = resolveTreasurerForClass(student.className, settings);
  const treasurerName = resolvedTreasurer.name;
  const treasurerPhone = resolvedTreasurer.phone;
  const treasurerNote = (settings.treasurerNote ?? '').trim();
  const treasurerWaUrl = treasurerPhone
    ? buildWaMeUrl(
        treasurerPhone,
        `Assalamualaikum ${treasurerName}, saya wali murid dari ${student.name} (NISN: ${student.code}, Kelas: ${student.className}). Saya ingin menanyakan / mengonfirmasi perihal keuangan ananda.`
      )
    : '';
  const financeInquiries = (store.financeInquiries ?? [])
    .filter((item) => item.studentId === student.id)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

  res.json({
    student: {
      id: student.id,
      code: student.code,
      name: student.name,
      gender: student.gender,
      className: student.className,
      parentName: student.parentName ?? '',
      homeroomTeacher: student.homeroomTeacher ?? '',
      homeroomPhone: student.homeroomPhone ?? '',
      photoUrl: student.photoUrl,
      qrValue: student.qrValue,
    },
    todayRecord,
    attendance,
    leaves,
    homeroomWaUrl,
    counselorName,
    counselorPhone,
    counselorLevel: resolvedCounselor.level,
    counselorLevelLabel: resolvedCounselor.label,
    counselorWaUrl,
    counselorList: counselorList.map((c) => ({
      ...c,
      effectiveName: c.name.trim() || settings.counselorName || `Guru BP-BK ${c.label}`,
      effectivePhone: c.phone.trim() || settings.counselorPhone || '',
    })),
    treasurerName,
    treasurerPhone,
    treasurerLevel: resolvedTreasurer.level,
    treasurerLevelLabel: resolvedTreasurer.label,
    treasurerNote,
    treasurerWaUrl,
    treasurerList: treasurerList.map((t) => ({
      ...t,
      effectiveName: t.name.trim() || settings.treasurerName || `Bendahara ${t.label}`,
      effectivePhone: t.phone.trim() || settings.treasurerPhone || '',
    })),
    financeInquiries,
    feedback: (store.feedback ?? []).filter(
      (f) => f.senderRole === 'orang_tua' && f.senderUserId === student.id
    ),
    publicSettings: sanitizeSettingsForPublic(settings),
  });
});

app.post('/api/parent/bp-report', requireRole('orang_tua'), (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.session?.studentId;
  const store = loadStore();
  const settings = loadSettings();
  const student = store.people.find((p) => p.id === studentId);
  if (!student) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  const rawTopic = String(req.body?.topic ?? 'Konseling / Saran').trim().slice(0, 60);
  const message = String(req.body?.message ?? '').trim().slice(0, 800);
  if (!message || message.length < 6) {
    res.status(400).json({ error: 'Isi pesan konsultasi atau laporan minimal 6 karakter.' });
    return;
  }

  const overrideLevel = String(req.body?.counselorLevel ?? '').trim();
  const resolvedCounselor = resolveCounselorForClass(student.className, settings, overrideLevel);
  const counselorName = resolvedCounselor.name;
  const counselorPhone = resolvedCounselor.phone;
  const formattedWaMessage = [
    `Assalamualaikum ${counselorName},`,
    `Saya orang tua/wali dari *${student.name}* (NISN: ${student.code}, Kelas: ${student.className}).`,
    `Topik: *${rawTopic}*`,
    '',
    message,
    '',
    `Terima kasih. (${req.session?.name || 'Wali Murid'})`,
  ].join('\n');

  const waMeUrl = counselorPhone ? buildWaMeUrl(counselorPhone, formattedWaMessage) : '';

  const entry: WaLogEntry = {
    id: `bp-${crypto.randomBytes(5).toString('hex')}`,
    recipientName: `${counselorName} [${resolvedCounselor.label}] (dari Wali ${student.name})`,
    recipientPhone: counselorPhone || '-',
    category: 'rekap',
    provider: 'wa.me',
    message: `[BP-BK ${resolvedCounselor.level} · ${rawTopic}] ${student.name} (${student.className}): ${message}`,
    status: waMeUrl ? 'Tautan Manual' : 'Terkirim',
    detail: `Laporan/konseling orang tua (${req.session?.name || 'Wali Murid'})`,
    createdAt: new Date().toISOString(),
  };

  store.waLogs.unshift(entry);
  if (store.waLogs.length > 500) store.waLogs = store.waLogs.slice(0, 500);
  saveStore(store, true);
  broadcastDomainEvent('wa_logged', {
    className: student.className,
    summary: `Pesan BP-BK ${resolvedCounselor.level} dari wali ${student.name} (${rawTopic})`,
  });

  res.status(201).json({
    ok: true,
    entry,
    waMeUrl,
    counselorName,
    counselorLevelLabel: resolvedCounselor.label,
  });
});

function canManageFinanceInquiries(session: SessionInfo | undefined): boolean {
  if (!session) return false;
  if (session.role === 'admin') return true;
  if (session.role === 'wali_kelas' && isStaffSupervisionScope(session.assignedClass)) return true;
  return false;
}

app.post('/api/parent/finance-inquiries', requireRole('orang_tua'), (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.session?.studentId;
  const store = loadStore();
  const settings = loadSettings();
  const student = store.people.find((p) => p.id === studentId);
  if (!student) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  const topic = String(req.body?.topic ?? 'Tanya Tagihan / SPP').trim().slice(0, 80);
  const message = String(req.body?.message ?? '').trim().slice(0, 1000);
  if (!message || message.length < 5) {
    res.status(400).json({ error: 'Isi pesan keuangan minimal 5 karakter.' });
    return;
  }

  const overrideLevel = String(req.body?.treasurerLevel ?? '').trim();
  const resolvedTreasurer = resolveTreasurerForClass(student.className, settings, overrideLevel);
  const treasurerName = resolvedTreasurer.name;
  const treasurerPhone = resolvedTreasurer.phone;
  const now = new Date().toISOString();
  const parentName = student.parentName?.trim() || req.session?.name || `Wali ${student.name}`;

  const inquiry: FinanceInquiry = {
    id: `fin-${crypto.randomBytes(5).toString('hex')}`,
    studentId: student.id,
    studentCode: student.code,
    studentName: student.name,
    className: student.className,
    parentName,
    parentPhone: student.phone ?? '',
    topic,
    treasurerLevel: resolvedTreasurer.level,
    treasurerLevelLabel: resolvedTreasurer.label,
    treasurerName,
    status: 'Baru',
    messages: [
      {
        id: `msg-${crypto.randomBytes(4).toString('hex')}`,
        senderRole: 'orang_tua',
        senderName: parentName,
        text: message,
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  store.financeInquiries = [inquiry, ...(store.financeInquiries ?? [])].slice(0, 500);

  const formattedWaMessage = [
    `Assalamualaikum ${treasurerName},`,
    `Saya orang tua/wali dari *${student.name}* (NISN: ${student.code}, Kelas: ${student.className}).`,
    `Perihal: *${topic}*`,
    '',
    message,
    '',
    `Terima kasih. (${parentName})`,
  ].join('\n');
  const waMeUrl = treasurerPhone ? buildWaMeUrl(treasurerPhone, formattedWaMessage) : '';

  const logEntry: WaLogEntry = {
    id: `finlog-${crypto.randomBytes(5).toString('hex')}`,
    recipientName: `${treasurerName} [${resolvedTreasurer.label}] (dari Wali ${student.name})`,
    recipientPhone: treasurerPhone || '-',
    category: 'rekap',
    provider: 'wa.me',
    message: `[Bendahara ${resolvedTreasurer.level} · ${topic}] ${student.name} (${student.className}): ${message}`,
    status: waMeUrl ? 'Tautan Manual' : 'Terkirim',
    detail: `Pesan keuangan orang tua (${parentName})`,
    createdAt: now,
  };
  store.waLogs.unshift(logEntry);
  if (store.waLogs.length > 500) store.waLogs = store.waLogs.slice(0, 500);

  saveStore(store, true);
  broadcastDomainEvent('finance_updated', {
    className: student.className,
    summary: `Pesan keuangan baru untuk ${treasurerName} dari wali ${student.name} (${topic})`,
  });

  res.status(201).json({
    ok: true,
    inquiry,
    waMeUrl,
    treasurerName,
    treasurerLevelLabel: resolvedTreasurer.label,
  });
});

app.post('/api/parent/finance-inquiries/:id/reply', requireRole('orang_tua'), (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.session?.studentId;
  const text = String(req.body?.message ?? '').trim().slice(0, 1000);
  if (!text || text.length < 2) {
    res.status(400).json({ error: 'Balasan tidak boleh kosong.' });
    return;
  }

  const store = loadStore();
  const settings = loadSettings();
  const list = store.financeInquiries ?? [];
  const inquiry = list.find((item) => item.id === req.params.id && item.studentId === studentId);
  if (!inquiry) {
    res.status(404).json({ error: 'Percakapan keuangan tidak ditemukan.' });
    return;
  }

  const now = new Date().toISOString();
  const senderName = inquiry.parentName || req.session?.name || `Wali ${inquiry.studentName}`;
  inquiry.messages.push({
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    senderRole: 'orang_tua',
    senderName,
    text,
    createdAt: now,
  });
  inquiry.updatedAt = now;
  inquiry.status = 'Baru';
  store.financeInquiries = list;

  saveStore(store, true);
  broadcastDomainEvent('finance_updated', {
    className: inquiry.className,
    summary: `Balasan pesan keuangan dari wali ${inquiry.studentName}`,
  });

  const resolvedTreasurer = resolveTreasurerForClass(
    inquiry.className,
    settings,
    inquiry.treasurerLevel
  );
  const treasurerName = resolvedTreasurer.name;
  const treasurerPhone = resolvedTreasurer.phone;
  const waMeUrl = treasurerPhone
    ? buildWaMeUrl(
        treasurerPhone,
        `Assalamualaikum ${treasurerName}, lanjutan pesan mengenai *${inquiry.studentName}* (${inquiry.className}) — ${inquiry.topic}:\n\n${text}`
      )
    : '';

  res.json({ ok: true, inquiry, waMeUrl });
});

app.get('/api/finance-inquiries', requireRole('admin', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!canManageFinanceInquiries(req.session)) {
    res.status(403).json({ error: 'Hanya Admin atau KTU/Kepala Madrasah yang dapat mengakses pesan bendahara.' });
    return;
  }
  const store = loadStore();
  const inquiries = (store.financeInquiries ?? []).slice().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  res.json({ inquiries });
});

app.post('/api/finance-inquiries/:id/reply', requireRole('admin', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!canManageFinanceInquiries(req.session)) {
    res.status(403).json({ error: 'Hanya Admin atau KTU/Kepala Madrasah yang dapat membalas pesan bendahara.' });
    return;
  }
  const text = String(req.body?.message ?? '').trim().slice(0, 1000);
  if (!text || text.length < 2) {
    res.status(400).json({ error: 'Isi balasan bendahara tidak boleh kosong.' });
    return;
  }

  const nextStatusRaw = String(req.body?.status ?? '').trim();
  const allowedStatuses: FinanceInquiryStatus[] = ['Baru', 'Diproses', 'Selesai'];

  const store = loadStore();
  const settings = loadSettings();
  const list = store.financeInquiries ?? [];
  const inquiry = list.find((item) => item.id === req.params.id);
  if (!inquiry) {
    res.status(404).json({ error: 'Percakapan keuangan tidak ditemukan.' });
    return;
  }

  const now = new Date().toISOString();
  const senderLabel =
    inquiry.treasurerName ||
    (settings.treasurerName ?? '').trim() ||
    req.session?.name ||
    'Bendahara';
  inquiry.messages.push({
    id: `msg-${crypto.randomBytes(4).toString('hex')}`,
    senderRole: 'bendahara',
    senderName: senderLabel,
    text,
    createdAt: now,
  });
  inquiry.updatedAt = now;
  inquiry.status = allowedStatuses.includes(nextStatusRaw as FinanceInquiryStatus)
    ? (nextStatusRaw as FinanceInquiryStatus)
    : inquiry.status === 'Baru'
      ? 'Diproses'
      : inquiry.status;
  store.financeInquiries = list;

  saveStore(store, true);
  broadcastDomainEvent('finance_updated', {
    className: inquiry.className,
    summary: `Balasan bendahara untuk wali ${inquiry.studentName}`,
  });

  res.json({ ok: true, inquiry });
});

app.patch('/api/finance-inquiries/:id/status', requireRole('admin', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!canManageFinanceInquiries(req.session)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const status = String(req.body?.status ?? '').trim() as FinanceInquiryStatus;
  if (!['Baru', 'Diproses', 'Selesai'].includes(status)) {
    res.status(400).json({ error: 'Status tidak valid.' });
    return;
  }
  const store = loadStore();
  const list = store.financeInquiries ?? [];
  const inquiry = list.find((item) => item.id === req.params.id);
  if (!inquiry) {
    res.status(404).json({ error: 'Percakapan keuangan tidak ditemukan.' });
    return;
  }
  inquiry.status = status;
  inquiry.updatedAt = new Date().toISOString();
  store.financeInquiries = list;
  saveStore(store, true);
  broadcastDomainEvent('finance_updated', {
    className: inquiry.className,
    summary: `Status pesan keuangan ${inquiry.studentName}: ${status}`,
  });
  res.json({ ok: true, inquiry });
});

app.delete('/api/finance-inquiries/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const before = (store.financeInquiries ?? []).length;
  store.financeInquiries = (store.financeInquiries ?? []).filter((item) => item.id !== req.params.id);
  if (store.financeInquiries.length === before) {
    res.status(404).json({ error: 'Percakapan keuangan tidak ditemukan.' });
    return;
  }
  saveStore(store, true);
  broadcastDomainEvent('finance_updated', { summary: 'Percakapan keuangan dihapus Admin' });
  res.json({ ok: true });
});

app.post('/api/parent/leaves', requireRole('orang_tua'), (req: AuthenticatedRequest, res: Response) => {
  const studentId = req.session?.studentId;
  const store = loadStore();
  const student = store.people.find((p) => p.id === studentId);
  if (!student) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  const type = req.body?.type === 'Sakit' ? 'Sakit' : 'Izin';
  const startDate = String(req.body?.startDate ?? getTodayDateString()).trim();
  const endDate = String(req.body?.endDate ?? startDate).trim();
  const reason = String(req.body?.reason ?? '').trim();
  const attachmentUrl = String(req.body?.attachmentUrl ?? '').trim();

  if (!reason || reason.length < 4) {
    res.status(400).json({ error: 'Alasan izin atau sakit wajib diisi minimal 4 karakter.' });
    return;
  }
  if (!isSafeAssetSrc(attachmentUrl)) {
    res.status(400).json({ error: 'Format lampiran surat tidak valid.' });
    return;
  }

  const now = new Date().toISOString();
  const leave: LeaveRequest = {
    id: `lv-${crypto.randomBytes(5).toString('hex')}`,
    personId: student.id,
    code: student.code,
    name: student.name,
    className: student.className,
    type,
    startDate,
    endDate,
    reason,
    attachmentUrl,
    submittedByRole: 'orang_tua',
    submittedByName: req.session?.name || `Wali ${student.name}`,
    status: 'Menunggu',
    reviewedBy: '',
    reviewNote: '',
    createdAt: now,
    updatedAt: now,
  };

  store.leaves.unshift(leave);
  saveStore(store, true);
  broadcastDomainEvent('leaves_updated', {
    className: student.className,
    studentId: student.id,
    summary: `Pengajuan ${type} dari wali ${student.name}`,
  });

  res.status(201).json({ leave });
});

// =========================================================
// TEACHER & STAFF SELF-SERVICE PORTAL (/guru)
// Single daily arrival + quick reason submission (Terlambat / Izin / Sakit)
// =========================================================

function findLinkedUserForStaff(person: PersonRecord, users: ServerUser[]): ServerUser | undefined {
  const normCode = person.code.trim().toLowerCase();
  const normName = person.name.trim().toLowerCase();
  return users.find(
    (u) =>
      u.active &&
      ((u.personId && u.personId === person.id) ||
        (normCode && u.username.trim().toLowerCase() === normCode) ||
        (normName && u.name.trim().toLowerCase() === normName))
  );
}

function verifyStaffPin(person: PersonRecord, rawPin: string, users: ServerUser[]): boolean {
  if (person.pinHash && person.pinSalt && verifyPassword(rawPin, person.pinHash, person.pinSalt)) {
    return true;
  }
  const linked = findLinkedUserForStaff(person, users);
  if (linked && linked.pinHash && linked.pinSalt && verifyPassword(rawPin, linked.pinHash, linked.pinSalt)) {
    return true;
  }
  return false;
}

function buildTeacherPortalPersonPayload(store: ReturnType<typeof loadStore>, person: PersonRecord, settings: ReturnType<typeof loadSettings>) {
  const today = getTodayDateString(new Date(), settings.timeZone);
  const attendance = store.attendance
    .filter((a) => a.personId === person.id && parseLessonSession(a.sessionSlot) === 'harian')
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.checkInTime < b.checkInTime ? 1 : -1))
    .slice(0, 20);
  const todayRecord = attendance.find((a) => a.date === today) ?? null;
  const leaves = store.leaves
    .filter((l) => l.personId === person.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 12);

  return {
    person: {
      id: person.id,
      type: person.type,
      code: person.code,
      name: person.name,
      gender: person.gender,
      className: person.className,
      subject: person.subject ?? '',
      photoUrl: person.photoUrl,
      qrValue: person.qrValue,
    },
    today,
    todayRecord,
    attendance,
    leaves,
  };
}

// Public metadata only: teacher & staff names/directory/attendance are intentionally hidden for privacy!
app.get('/api/teacher-portal/directory', (_req: Request, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const today = getTodayDateString(new Date(), settings.timeZone);
  const staffCount = store.people.filter((p) => p.active && isSingleArrivalPersonType(p.type)).length;
  res.json({
    today,
    timeZoneLabel: getTimeZoneShortLabel(settings.timeZone),
    checkInStart: settings.checkInStart,
    checkInLate: settings.checkInLate,
    checkOutStart: settings.checkOutStart,
    schoolName: settings.schoolName,
    pinRequired: true,
    staffCount,
    staff: [],
  });
});

app.post('/api/teacher-portal/verify-pin', (req: Request, res: Response) => {
  const limit = checkAuthRateLimit(req, 'teacher_pin');
  if (!limit.allowed) {
    res.status(429).json({
      error: `Terlalu banyak percobaan PIN. Silakan coba lagi dalam ${limit.retryAfterSec} detik.`,
    });
    return;
  }

  const rawCode = String(req.body?.code ?? '').trim();
  const rawPin = normalizePinInput(String(req.body?.pin ?? ''));
  if (!isValidPinFormat(rawPin)) {
    res.status(400).json({ error: 'PIN harus terdiri dari 4 sampai 8 digit angka.' });
    return;
  }

  const store = loadStore();
  const settings = loadSettings();
  const activeStaff = store.people.filter((p) => p.active && isSingleArrivalPersonType(p.type));

  let matched: PersonRecord | null = null;
  if (rawCode) {
    const q = rawCode.toLowerCase();
    const candidate = activeStaff.find(
      (p) =>
        p.code.trim().toLowerCase() === q ||
        p.qrValue.trim().toLowerCase() === q ||
        p.id.trim().toLowerCase() === q ||
        findLinkedUserForStaff(p, store.users)?.username.trim().toLowerCase() === q
    );
    if (!candidate || !verifyStaffPin(candidate, rawPin, store.users)) {
      recordFailedAuthAttempt(req, 'teacher_pin');
      res.status(401).json({ error: 'NIP / Kode Staf atau PIN tidak cocok. Hubungi Admin bila belum memiliki PIN.' });
      return;
    }
    matched = candidate;
  } else {
    const hits = activeStaff.filter((p) => verifyStaffPin(p, rawPin, store.users));
    if (hits.length === 0) {
      recordFailedAuthAttempt(req, 'teacher_pin');
      res.status(401).json({ error: 'PIN salah atau belum diatur oleh Admin.' });
      return;
    }
    if (hits.length > 1) {
      res.status(409).json({
        needsCode: true,
        error: 'PIN ini digunakan lebih dari satu akun. Silakan masukkan juga NIP / ID Staf Anda.',
      });
      return;
    }
    matched = hits[0];
  }

  clearFailedAuthAttempts(req, 'teacher_pin');
  const token = createSelfAttendanceToken(matched.id);
  setSelfAttendanceCookie(req, res, token);

  res.json({
    ok: true,
    token,
    ...buildTeacherPortalPersonPayload(store, matched, settings),
  });
});

app.get('/api/teacher-portal/me', (req: AuthenticatedRequest, res: Response) => {
  const verifiedPersonId = resolveSelfAttendancePersonId(req);
  if (!verifiedPersonId) {
    res.status(401).json({ error: 'Silakan masukkan PIN pribadi Anda terlebih dahulu.' });
    return;
  }
  const store = loadStore();
  const settings = loadSettings();
  const person = store.people.find(
    (p) => p.active && isSingleArrivalPersonType(p.type) && p.id === verifiedPersonId
  );
  if (!person) {
    clearSelfAttendanceCookie(req, res);
    res.status(404).json({ error: 'Data guru atau staf tidak ditemukan.' });
    return;
  }
  res.json({
    ok: true,
    ...buildTeacherPortalPersonPayload(store, person, settings),
  });
});

app.post('/api/teacher-portal/logout', (req: Request, res: Response) => {
  clearSelfAttendanceCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/teacher-portal/admin/pin-status', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const staff = store.people
    .filter((p) => p.active && isSingleArrivalPersonType(p.type))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'))
    .map((p) => {
      const linked = findLinkedUserForStaff(p, store.users);
      return {
        id: p.id,
        type: p.type,
        code: p.code,
        name: p.name,
        className: p.className,
        subject: p.subject ?? '',
        hasPin: Boolean((p.pinHash && p.pinSalt) || (linked?.pinHash && linked?.pinSalt)),
      };
    });
  res.json({ ok: true, staff });
});

app.post('/api/teacher-portal/admin/set-pin', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const personId = String(req.body?.personId ?? '').trim();
  const generateRandom = Boolean(req.body?.generateRandom);
  const rawPin = generateRandom ? generateNumericPin(6) : normalizePinInput(String(req.body?.pin ?? ''));

  if (!personId) {
    res.status(400).json({ error: 'Pilih guru atau staf terlebih dahulu.' });
    return;
  }
  if (!isValidPinFormat(rawPin)) {
    res.status(400).json({ error: 'PIN harus berupa 4 sampai 8 digit angka.' });
    return;
  }

  const store = loadStore();
  const person = store.people.find((p) => p.id === personId && isSingleArrivalPersonType(p.type));
  if (!person) {
    res.status(404).json({ error: 'Data guru atau staf tidak ditemukan.' });
    return;
  }

  const { hash, salt } = hashPassword(rawPin);
  person.pinHash = hash;
  person.pinSalt = salt;
  person.updatedAt = new Date().toISOString();

  // Keep linked user login PIN in sync if account exists
  const linked = findLinkedUserForStaff(person, store.users);
  if (linked) {
    linked.pinHash = hash;
    linked.pinSalt = salt;
    linked.updatedAt = person.updatedAt;
  }

  saveStore(store, true);
  res.json({
    ok: true,
    personId: person.id,
    name: person.name,
    code: person.code,
    pin: rawPin,
    message: `PIN absensi mandiri untuk ${person.name} berhasil disimpan.`,
  });
});

app.post('/api/teacher-portal/admin/generate-missing-pins', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const activeStaff = store.people
    .filter((p) => p.active && isSingleArrivalPersonType(p.type))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const usedPins = new Set<string>();
  const generated: Array<{ id: string; code: string; name: string; type: PersonRecord['type']; className: string; pin: string }> = [];
  const nowIso = new Date().toISOString();

  for (const person of activeStaff) {
    const linked = findLinkedUserForStaff(person, store.users);
    const alreadyHas = Boolean((person.pinHash && person.pinSalt) || (linked?.pinHash && linked?.pinSalt));
    if (alreadyHas) continue;

    let pin = generateNumericPin(6);
    let tries = 0;
    while (usedPins.has(pin) && tries < 50) {
      pin = generateNumericPin(6);
      tries++;
    }
    usedPins.add(pin);
    const { hash, salt } = hashPassword(pin);
    person.pinHash = hash;
    person.pinSalt = salt;
    person.updatedAt = nowIso;
    if (linked) {
      linked.pinHash = hash;
      linked.pinSalt = salt;
      linked.updatedAt = nowIso;
    }
    generated.push({
      id: person.id,
      code: person.code,
      name: person.name,
      type: person.type,
      className: person.className,
      pin,
    });
  }

  if (generated.length > 0) {
    saveStore(store, true);
  }
  res.json({
    ok: true,
    count: generated.length,
    generated,
    message:
      generated.length > 0
        ? `Berhasil membuat ${generated.length} PIN baru untuk guru & staf. Segera salin/unduh daftarnya sebelum menutup jendela ini.`
        : 'Semua guru & staf aktif sudah memiliki PIN.',
  });
});

app.get('/api/teacher-portal/person/:id', (req: AuthenticatedRequest, res: Response) => {
  const verifiedPersonId = resolveSelfAttendancePersonId(req);
  const isAdminUser = req.session?.role === 'admin';
  if (!isAdminUser && !verifiedPersonId) {
    res.status(401).json({ error: 'Akses ditolak. Silakan masukkan PIN pribadi Anda terlebih dahulu.' });
    return;
  }
  const id = String(req.params.id ?? '').trim();
  const store = loadStore();
  const settings = loadSettings();
  const person = store.people.find(
    (p) => p.active && isSingleArrivalPersonType(p.type) && (p.id === id || p.code === id || p.qrValue === id)
  );
  if (!person) {
    res.status(404).json({ error: 'Data guru atau staf tidak ditemukan.' });
    return;
  }
  if (!isAdminUser && verifiedPersonId !== person.id) {
    res.status(401).json({ error: 'Akses ditolak. Silakan masukkan PIN pribadi Anda terlebih dahulu.' });
    return;
  }
  res.json(buildTeacherPortalPersonPayload(store, person, settings));
});

app.post('/api/teacher-portal/submit', (req: AuthenticatedRequest, res: Response) => {
  const verifiedPersonId = resolveSelfAttendancePersonId(req);
  const isAdminUser = req.session?.role === 'admin';
  if (!isAdminUser && !verifiedPersonId) {
    res.status(401).json({ error: 'Sesi PIN Anda tidak cocok atau sudah berakhir. Silakan masuk ulang dengan PIN.' });
    return;
  }

  const personId = String(req.body?.personId ?? '').trim();
  const choice = String(req.body?.choice ?? '').trim();
  const reason = String(req.body?.reason ?? '').trim().slice(0, 400);
  const attachmentUrl = String(req.body?.attachmentUrl ?? '').trim();

  if (!personId) {
    res.status(400).json({ error: 'Silakan masuk menggunakan PIN pribadi terlebih dahulu.' });
    return;
  }
  if (!['Hadir', 'Terlambat', 'Izin', 'Sakit'].includes(choice)) {
    res.status(400).json({ error: 'Pilihan kehadiran tidak valid.' });
    return;
  }
  if ((choice === 'Izin' || choice === 'Sakit' || choice === 'Terlambat') && reason.length < 3) {
    res.status(400).json({ error: `Tuliskan alasan ${choice.toLowerCase()} terlebih dahulu (minimal 3 karakter).` });
    return;
  }
  if (attachmentUrl && !isSafeAssetSrc(attachmentUrl)) {
    res.status(400).json({ error: 'Format lampiran foto tidak valid.' });
    return;
  }

  const store = loadStore();
  const settings = loadSettings();
  const person = store.people.find(
    (p) => p.active && isSingleArrivalPersonType(p.type) && (p.id === personId || p.code === personId || p.qrValue === personId)
  );
  if (!person) {
    res.status(404).json({ error: 'Data guru atau staf tidak ditemukan.' });
    return;
  }

  if (!isAdminUser && verifiedPersonId !== person.id) {
    res.status(401).json({ error: 'Sesi PIN Anda tidak cocok atau sudah berakhir. Silakan masuk ulang dengan PIN.' });
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const today = getTodayDateString(now, settings.timeZone);
  const timeStr = getCurrentTimeString(now, settings.timeZone);
  const hhmm = timeStr.slice(0, 5);
  const nowMin = timeToMinutes(hhmm);
  const lateMin = timeToMinutes(settings.checkInLate);

  const existing = store.attendance.find(
    (a) => a.personId === person.id && a.date === today && parseLessonSession(a.sessionSlot) === 'harian'
  );

  if (choice === 'Hadir' || choice === 'Terlambat') {
    const isPastLate = nowMin >= 0 && lateMin >= 0 && nowMin > lateMin;
    const finalStatus: AttendanceRecord['status'] =
      choice === 'Terlambat' || isPastLate ? 'Terlambat' : 'Hadir';
    const noteText =
      reason ||
      (finalStatus === 'Terlambat'
        ? `Absen mandiri melewati batas ${settings.checkInLate} WIB`
        : 'Hadir tepat waktu (Absen mandiri)');

    if (existing) {
      // Single-arrival rule: do not create check-out; allow updating note/reason if provided
      if (existing.status === 'Izin' || existing.status === 'Sakit') {
        res.status(409).json({
          error: `Hari ini Anda sudah tercatat ${existing.status}. Hubungi Admin/KTU bila ingin mengubah status.`,
          record: existing,
        });
        return;
      }
      if (reason) {
        existing.note = reason;
        if (choice === 'Terlambat') existing.status = 'Terlambat';
        existing.updatedAt = nowIso;
        saveStore(store, true);
        broadcastDomainEvent('attendance_updated', {
          className: person.className,
          studentId: person.id,
          summary: `Keterangan ${person.name} diperbarui (${existing.status})`,
        });
        scheduleAutoSheetsSync(`Keterangan absen ${person.name}`);
        res.json({
          ok: true,
          action: 'updated_note',
          message: `Alasan/keterangan kehadiran ${person.name} berhasil disimpan.`,
          record: existing,
        });
        return;
      }
      res.json({
        ok: true,
        action: 'already_done',
        message: `${person.name} sudah absen kedatangan hari ini (${existing.status} · ${existing.checkInTime} WIB). Guru & staf cukup 1× absen kedatangan.`,
        record: existing,
      });
      return;
    }

    const record: AttendanceRecord = {
      id: `att-${crypto.randomBytes(5).toString('hex')}`,
      personId: person.id,
      personType: person.type,
      code: person.code,
      name: person.name,
      className: person.className,
      date: today,
      checkInTime: timeStr,
      checkOutTime: '',
      status: finalStatus,
      method: 'Portal Guru',
      sessionSlot: 'harian',
      subject: person.subject ?? '',
      note: noteText,
      recordedBy: `${person.name} (Portal Guru)`,
      updatedAt: nowIso,
    };
    store.attendance.unshift(record);
    saveStore(store, true);
    broadcastDomainEvent('attendance_updated', {
      className: person.className,
      studentId: person.id,
      summary: `${person.name} tercatat ${finalStatus} via Portal Guru (${timeStr})`,
    });
    scheduleAutoSheetsSync(`Absen mandiri ${person.name}`);

    res.status(201).json({
      ok: true,
      action: 'check_in',
      autoLate: choice === 'Hadir' && isPastLate,
      message:
        choice === 'Hadir' && isPastLate
          ? `Absen kedatangan tercatat sebagai Terlambat pukul ${timeStr} WIB (melewati ${settings.checkInLate}). Anda dapat menambahkan alasan terlambat di bawah.`
          : `Terima kasih, ${person.name}. Absen kedatangan (${finalStatus}) tercatat pukul ${timeStr} WIB.`,
      record,
    });
    return;
  }

  // Izin or Sakit
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.startDate ?? '').trim())
    ? String(req.body.startDate).trim()
    : today;
  const endDateRaw = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.endDate ?? '').trim())
    ? String(req.body.endDate).trim()
    : startDate;
  const endDate = endDateRaw < startDate ? startDate : endDateRaw;
  const leaveType = choice === 'Sakit' ? 'Sakit' : 'Izin';

  const leave: LeaveRequest = {
    id: `lv-${crypto.randomBytes(5).toString('hex')}`,
    personId: person.id,
    code: person.code,
    name: person.name,
    className: person.className,
    type: leaveType,
    startDate,
    endDate,
    reason,
    attachmentUrl,
    submittedByRole: 'petugas',
    submittedByName: `${person.name} (Portal Guru)`,
    status: 'Menunggu',
    reviewedBy: '',
    reviewNote: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.leaves.unshift(leave);

  // Reflect immediately in daily attendance for the requested date range (single daily record)
  const dates = getDatesInRange(startDate, endDate);
  let primaryRecord: AttendanceRecord | null = null;
  for (const dt of dates) {
    const dayRec = store.attendance.find(
      (a) => a.personId === person.id && a.date === dt && parseLessonSession(a.sessionSlot) === 'harian'
    );
    if (dayRec) {
      dayRec.status = leaveType;
      dayRec.method = 'Portal Guru';
      dayRec.note = reason;
      dayRec.recordedBy = `${person.name} (Portal Guru)`;
      dayRec.updatedAt = nowIso;
      if (dt === today) primaryRecord = dayRec;
    } else {
      const created: AttendanceRecord = {
        id: `att-${crypto.randomBytes(5).toString('hex')}`,
        personId: person.id,
        personType: person.type,
        code: person.code,
        name: person.name,
        className: person.className,
        date: dt,
        checkInTime: '',
        checkOutTime: '',
        status: leaveType,
        method: 'Portal Guru',
        sessionSlot: 'harian',
        subject: person.subject ?? '',
        note: reason,
        recordedBy: `${person.name} (Portal Guru)`,
        updatedAt: nowIso,
      };
      store.attendance.unshift(created);
      if (dt === today) primaryRecord = created;
    }
  }

  saveStore(store, true);
  broadcastDomainEvent('leaves_updated', {
    className: person.className,
    studentId: person.id,
    summary: `Pengajuan ${leaveType} mandiri dari ${person.name}`,
  });
  broadcastDomainEvent('attendance_updated', {
    className: person.className,
    studentId: person.id,
    summary: `${person.name} tercatat ${leaveType} via Portal Guru`,
  });
  scheduleAutoSheetsSync(`Pengajuan ${leaveType} ${person.name}`);

  res.status(201).json({
    ok: true,
    action: 'leave_submitted',
    message: `Pengajuan ${leaveType} untuk ${person.name} (${startDate}${endDate !== startDate ? ` s.d. ${endDate}` : ''}) berhasil dicatat & diteruskan ke Admin/KTU.`,
    leave,
    record: primaryRecord,
  });
});

// =========================================================
// STAFF / HOMEROOM BOOTSTRAP & SETTINGS
// =========================================================

app.get('/api/bootstrap', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const role = req.session!.role;
  const assignedClass = req.session!.assignedClass;

  const enrichedSession = enrichSessionWithPermissions(req.session!, settings)!;
  const isStaffSupervisor =
    role === 'admin' || (role === 'wali_kelas' && isStaffSupervisionScope(assignedClass));
  const hasViewAll = Boolean(enrichedSession.effectivePermissions?.viewAllClasses);
  const isWali = role === 'wali_kelas' && !hasViewAll;

  // Strict privacy isolation: Guru & Tendik data MUST NEVER leak to regular petugas / homeroom wali kelas
  const people = store.people.filter((p) => {
    if (isStaffSupervisor) {
      return role === 'admin' ? true : matchesAssignedScope(p.className, assignedClass, p.type);
    }
    // Regular petugas / guru mapel / homeroom wali kelas: students only (plus own linked teacher profile for self-attendance)
    if (p.type !== 'siswa') {
      return Boolean(enrichedSession.personId && p.id === enrichedSession.personId);
    }
    if (isWali) {
      return matchesAssignedScope(p.className, assignedClass, p.type);
    }
    return true;
  });
  const personIds = new Set(people.map((p) => p.id));
  const attendance = store.attendance.filter((a) => {
    if (role === 'admin') return true;
    if (isStaffSupervisor) {
      return matchesAssignedScope(a.className, assignedClass, a.personType) || personIds.has(a.personId);
    }
    if (a.personType !== 'siswa') {
      return Boolean(enrichedSession.personId && a.personId === enrichedSession.personId);
    }
    if (isWali) {
      return matchesAssignedScope(a.className, assignedClass, a.personType) || personIds.has(a.personId);
    }
    return true;
  });
  const leaves = store.leaves.filter((l) => {
    if (role === 'admin') return true;
    return personIds.has(l.personId) || (isWali && matchesAssignedScope(l.className, assignedClass));
  });

  res.json({
    session: enrichedSession,
    settings: sanitizeSettingsForClient(settings),
    people: people.map(sanitizePersonForClient),
    attendance,
    leaves,
    waLogs: role === 'admin' ? store.waLogs : [],
    users: role === 'admin' ? store.users.map(sanitizeUserForAdmin) : [],
    feedback:
      role === 'admin'
        ? (store.feedback ?? [])
        : (store.feedback ?? []).filter((f) => f.senderUserId === req.session!.userId),
    financeInquiries: canManageFinanceInquiries(req.session)
      ? (store.financeInquiries ?? []).slice().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      : [],
    changeRequests:
      role === 'admin'
        ? (store.changeRequests ?? [])
        : role === 'wali_kelas'
          ? (store.changeRequests ?? []).filter(
              (r) =>
                r.requestedByUserId === req.session!.userId ||
                (Boolean(assignedClass) && r.assignedClass === assignedClass)
            )
          : [],
    classes: isWali && assignedClass ? [assignedClass] : listUniqueClasses(store.people),
    lastExcelSyncAt: store.lastExcelSyncAt,
    connectedClients: getConnectedClientCount(),
  });
});

app.get('/api/settings', requireRole('admin', 'petugas', 'wali_kelas'), (_req: AuthenticatedRequest, res: Response) => {
  res.json({ settings: sanitizeSettingsForClient(loadSettings()) });
});

app.put('/api/settings', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  let explicitWaToken: string | null = null;
  if (body.clearWaToken === true) {
    explicitWaToken = '';
  } else if (typeof body.newWaToken === 'string' && body.newWaToken.trim().length > 0) {
    explicitWaToken = body.newWaToken.trim();
  }

  let explicitSheetsSecret: string | null = null;
  if (body.clearSheetsSecret === true) {
    explicitSheetsSecret = '';
  } else if (typeof body.newSheetsSecret === 'string' && body.newSheetsSecret.trim().length > 0) {
    explicitSheetsSecret = body.newSheetsSecret.trim();
  }

  // Validate optional outbound URLs if provided
  if (
    typeof body.appsScriptWebhookUrl === 'string' &&
    body.appsScriptWebhookUrl.trim()
  ) {
    const diag = diagnoseAppsScriptUrl(body.appsScriptWebhookUrl);
    if (!diag.ok) {
      res.status(400).json({ error: diag.error || 'URL Webhook Apps Script tidak valid.', hint: diag.hint });
      return;
    }
  }
  if (
    typeof body.sheetsSpreadsheetUrl === 'string' &&
    body.sheetsSpreadsheetUrl.trim() &&
    !isValidSafeHttpUrl(body.sheetsSpreadsheetUrl)
  ) {
    res.status(400).json({ error: 'Tautan Google Spreadsheet harus berupa HTTP/HTTPS yang valid.' });
    return;
  }
  if (typeof body.waApiUrl === 'string' && body.waApiUrl.trim() && !isValidSafeHttpUrl(body.waApiUrl)) {
    res.status(400).json({ error: 'URL API Gateway WhatsApp harus berupa HTTP/HTTPS publik yang valid.' });
    return;
  }

  const saved = updateSettings(body, explicitWaToken, explicitSheetsSecret);
  restartLiveSheetsPullTimer();
  broadcastSettingsUpdated();
  res.json({ settings: sanitizeSettingsForClient(saved) });
});

app.get('/api/settings/backup', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const backup = sanitizeBackupExport(loadSettings());
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="cadangan_pengaturan_absensiqr.json"');
  res.send(JSON.stringify(backup, null, 2));
});

app.post('/api/settings/restore', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const payload = req.body as Record<string, unknown>;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    res.status(400).json({ error: 'Format berkas cadangan JSON tidak valid.' });
    return;
  }
  // Explicitly preserve server-side waToken & sheetsSecret
  const saved = updateSettings(payload, null, null);
  restartLiveSheetsPullTimer();
  broadcastSettingsUpdated();
  res.json({ settings: sanitizeSettingsForClient(saved) });
});

// =========================================================
// ATTENDANCE & QR SCAN ROUTES
// =========================================================

app.post('/api/attendance/scan', requireRole('admin', 'petugas', 'wali_kelas'), async (req: AuthenticatedRequest, res: Response) => {
  if (!hasServerPermission(req.session, 'scanQr')) {
    res.status(403).json({ error: 'Wewenang Scan QR tidak diaktifkan untuk akun Anda. Hubungi Admin.' });
    return;
  }
  const rawCode = String(req.body?.code ?? '').trim();
  const methodInput = String(req.body?.method ?? 'QR Kamera');
  const sessionSlot = parseLessonSession(req.body?.sessionSlot);
  const subject = String(req.body?.subject ?? '').trim().slice(0, 80);
  const sessionLabel = getLessonSessionShortLabel(sessionSlot);
  const method: AttendanceRecord['method'] =
    methodInput === 'Input Manual' ? 'Input Manual' : methodInput === 'Simulasi' ? 'Simulasi' : 'QR Kamera';

  if (!rawCode) {
    res.status(400).json({ error: 'Kode QR atau NISN/NIP wajib diisi.' });
    return;
  }

  const store = loadStore();
  const settings = loadSettings();
  const person = store.people.find(
    (p) =>
      p.active &&
      (p.qrValue.toLowerCase() === rawCode.toLowerCase() || p.code.toLowerCase() === rawCode.toLowerCase())
  );

  if (!person) {
    res.status(404).json({ error: `Kode "${rawCode}" tidak terdaftar pada direktori siswa, guru, atau tendik.` });
    return;
  }

  const now = resolveScanTimestamp(req.body?.clientTimestamp, new Date());
  const tzLabel = getTimeZoneShortLabel(settings.timeZone);
  const today = getTodayDateString(now, settings.timeZone);
  const timeStr = getCurrentTimeString(now, settings.timeZone);
  const hhmm = timeStr.slice(0, 5);

  // Enforce teaching schedule restriction for student scans unless Admin or Petugas Khusus (unrestrictedOfficer)
  const enrichedScanner = enrichSessionWithPermissions(req.session!, settings);
  if (person.type === 'siswa') {
    const scanCheck = canStaffScanClassNow({
      role: req.session!.role,
      unrestrictedOfficer: enrichedScanner?.unrestrictedOfficer,
      teacher: {
        userId: req.session!.userId,
        personId: enrichedScanner?.personId,
        name: req.session!.name,
      },
      targetClassName: person.className,
      targetPersonType: person.type,
      dateStr: today,
      timeHHmm: hhmm,
      schedules: store.teacherSchedules ?? [],
      overrides: store.scheduleOverrides ?? [],
    });
    if (!scanCheck.allowed) {
      appendAuditLog({
        category: 'scan',
        action: 'Scan QR ditolak (di luar jadwal)',
        actorId: req.session!.userId,
        actorName: req.session!.name,
        actorRole: req.session!.role,
        targetType: person.type,
        targetId: person.id,
        targetName: `${person.name} (${person.className})`,
        detail: scanCheck.reason,
        status: 'error',
        ip: req.ip,
      });
      res.status(403).json({
        error: scanCheck.reason,
        code: 'OUT_OF_SCHEDULE',
        targetClassName: person.className,
        targetName: person.name,
      });
      return;
    }
  }

  const emergencyReason = String(req.body?.overrideReason ?? '').trim().slice(0, 200);
  appendAuditLog({
    category: 'scan',
    action: emergencyReason
      ? `Scan darurat ${person.type} (Admin)`
      : `Scan QR ${person.type}`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: person.type,
    targetId: person.id,
    targetName: `${person.name} (${person.className})`,
    detail: emergencyReason
      ? `Sesi: ${sessionLabel} · Alasan darurat: ${emergencyReason} · Pukul ${hhmm} ${tzLabel}`
      : `Sesi: ${sessionLabel} · Metode: ${method} · Pukul ${hhmm} ${tzLabel}`,
    status: emergencyReason ? 'warning' : 'ok',
    ip: req.ip,
  });

  const existing = store.attendance.find(
    (a) =>
      a.personId === person.id &&
      a.date === today &&
      parseLessonSession(a.sessionSlot) === sessionSlot
  );

  let record: AttendanceRecord;
  let action: 'check_in' | 'check_out' | 'already_done';
  let message: string;

  if (sessionSlot === 'harian') {
    const evaluation = evaluateQrScan(existing, hhmm, settings, person.type);
    action = evaluation.action;
    if (evaluation.action === 'already_done' && existing) {
      const singleArrivalHint = isSingleArrivalPersonType(person.type)
        ? ` Guru & staf cukup satu kali absen kedatangan (tidak perlu absen pulang).`
        : '';
      res.json({
        action: 'already_done',
        message: `${person.name} sudah tercatat (${existing.status}${existing.checkInTime ? ` · ${existing.checkInTime}` : ''}) hari ini.${singleArrivalHint}`,
        record: existing,
        person,
      });
      return;
    }

    if (evaluation.action === 'check_in') {
      record = {
        id: `att-${crypto.randomBytes(5).toString('hex')}`,
        personId: person.id,
        personType: person.type,
        code: person.code,
        name: person.name,
        className: person.className,
        date: today,
        checkInTime: timeStr,
        checkOutTime: '',
        status: evaluation.status,
        method,
        sessionSlot: 'harian',
        subject: '',
        note: evaluation.status === 'Terlambat' ? 'Melewati batas jam masuk' : 'Tepat waktu',
        recordedBy: req.session?.name || 'Petugas',
        updatedAt: now.toISOString(),
      };
      store.attendance.unshift(record);
      message = `${person.name} berhasil absen masuk (${record.status}) pukul ${timeStr}.`;
    } else {
      existing!.checkOutTime = timeStr;
      existing!.status = 'Pulang';
      existing!.updatedAt = now.toISOString();
      record = existing!;
      message = `${person.name} berhasil absen pulang pukul ${timeStr}.`;
    }
  } else {
    // Lesson session (Jam 1-2, 3-4, 5-6, 7-8) — one record per person/date/session
    if (existing) {
      res.json({
        action: 'already_done',
        message: `${person.name} sudah tercatat pada sesi ${sessionLabel} hari ini (${existing.checkInTime || existing.status}).`,
        record: existing,
        person,
      });
      return;
    }
    action = 'check_in';
    record = {
      id: `att-${crypto.randomBytes(5).toString('hex')}`,
      personId: person.id,
      personType: person.type,
      code: person.code,
      name: person.name,
      className: person.className,
      date: today,
      checkInTime: timeStr,
      checkOutTime: '',
      status: 'Hadir',
      method,
      sessionSlot,
      subject,
      note: subject ? `${sessionLabel} — ${subject}` : sessionLabel,
      recordedBy: req.session?.name || 'Petugas',
      updatedAt: now.toISOString(),
    };
    store.attendance.unshift(record);
    message = `${person.name} berhasil absen ${sessionLabel}${subject ? ` (${subject})` : ''} pukul ${timeStr}.`;
  }

  saveStore(store, true);
  broadcastDomainEvent('attendance_updated', {
    className: person.className,
    studentId: person.id,
    summary: `${person.name} tercatat ${record.status} (${sessionLabel} · ${timeStr})`,
  });
  scheduleAutoSheetsSync(`Scan QR ${person.name}`);

  let waResult: { waMeUrl?: string; status?: string } | null = null;
  if (person.phone) {
    const waMsg = `Assalamualaikum, informasi dari ${settings.schoolName}: ${person.name} (${person.className}) tercatat *${record.status}* pada sesi *${sessionLabel}*${subject ? ` (${subject})` : ''} tanggal ${today} pukul ${timeStr.slice(0, 5)} ${tzLabel}.`;
    if (settings.waAutoSendScan) {
      const sent = await dispatchWhatsAppServer(person.parentName || person.name, person.phone, 'scan', waMsg);
      waResult = { waMeUrl: sent.waMeUrl, status: sent.entry.status };
    } else {
      waResult = { waMeUrl: buildWaMeUrl(person.phone, waMsg), status: 'Manual' };
    }
  }

  res.json({
    action,
    message,
    record,
    person,
    wa: waResult,
  });
});

app.post('/api/attendance/manual', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!hasServerPermission(req.session, 'manualAttendance')) {
    res.status(403).json({ error: 'Wewenang input absensi manual tidak diaktifkan untuk akun Anda.' });
    return;
  }
  const personId = String(req.body?.personId ?? '').trim();
  const date = String(req.body?.date ?? getTodayDateString()).trim();
  const status = String(req.body?.status ?? 'Hadir') as AttendanceRecord['status'];
  const sessionSlot = parseLessonSession(req.body?.sessionSlot);
  const subject = String(req.body?.subject ?? '').trim().slice(0, 80);
  const note = String(req.body?.note ?? '').trim();

  const store = loadStore();
  const person = store.people.find((p) => p.id === personId);
  if (!person) {
    res.status(404).json({ error: 'Siswa/guru/tendik tidak ditemukan.' });
    return;
  }

  const now = new Date();
  const timeStr = getCurrentTimeString(now);
  const settingsForCheck = loadSettings();
  const enrichedManual = enrichSessionWithPermissions(req.session!, settingsForCheck);
  if (person.type === 'siswa') {
    const manualCheck = canStaffScanClassNow({
      role: req.session!.role,
      unrestrictedOfficer: enrichedManual?.unrestrictedOfficer,
      teacher: {
        userId: req.session!.userId,
        personId: enrichedManual?.personId,
        name: req.session!.name,
      },
      targetClassName: person.className,
      targetPersonType: person.type,
      dateStr: date,
      timeHHmm: timeStr.slice(0, 5),
      schedules: store.teacherSchedules ?? [],
      overrides: store.scheduleOverrides ?? [],
    });
    if (!manualCheck.allowed) {
      res.status(403).json({ error: manualCheck.reason });
      return;
    }
  }
  appendAuditLog({
    category: 'attendance',
    action: `Absensi manual (${status})`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: person.type,
    targetId: person.id,
    targetName: `${person.name} (${person.className})`,
    detail: `Tanggal: ${date} · Status: ${status}${note ? ` · ${note}` : ''}`,
    status: 'ok',
    ip: req.ip,
  });
  let record = store.attendance.find(
    (a) =>
      a.personId === person.id &&
      a.date === date &&
      parseLessonSession(a.sessionSlot) === sessionSlot
  );

  if (record) {
    record.status = status;
    record.note = note;
    record.subject = subject;
    record.method = 'Input Manual';
    record.recordedBy = req.session?.name || 'Admin';
    record.updatedAt = now.toISOString();
    if (status === 'Pulang' && !record.checkOutTime) record.checkOutTime = timeStr;
  } else {
    record = {
      id: `att-${crypto.randomBytes(5).toString('hex')}`,
      personId: person.id,
      personType: person.type,
      code: person.code,
      name: person.name,
      className: person.className,
      date,
      checkInTime: status === 'Izin' || status === 'Sakit' || status === 'Alpha' ? '' : timeStr,
      checkOutTime: status === 'Pulang' ? timeStr : '',
      status,
      method: 'Input Manual',
      sessionSlot,
      subject,
      note,
      recordedBy: req.session?.name || 'Admin',
      updatedAt: now.toISOString(),
    };
    store.attendance.unshift(record);
  }

  saveStore(store, true);
  broadcastDomainEvent('attendance_updated', {
    className: person.className,
    studentId: person.id,
    summary: `Status ${person.name} diubah ke ${status}`,
  });
  scheduleAutoSheetsSync(`Absensi manual ${person.name}`);
  res.json({ record });
});

app.post('/api/attendance/mark-alpha', requireRole('admin', 'petugas', 'wali_kelas'), async (req: AuthenticatedRequest, res: Response) => {
  if (!hasServerPermission(req.session, 'markAlpha')) {
    res.status(403).json({ error: 'Wewenang penandaan Alpha tidak diaktifkan untuk akun Anda.' });
    return;
  }
  const settings = loadSettings();
  const now = new Date();
  const todayDate = getTodayDateString(now, settings.timeZone);
  const nowHHMM = getCurrentTimeString(now, settings.timeZone).slice(0, 5);
  const rawDate = String(req.body?.date ?? todayDate).trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayDate;
  const className = String(req.body?.className ?? 'all').trim() || 'all';
  const roleFilterRaw = String(req.body?.roleFilter ?? 'all').trim();
  const roleFilter = (['all', 'siswa', 'guru', 'tendik'].includes(roleFilterRaw)
    ? roleFilterRaw
    : 'all') as 'all' | 'siswa' | 'guru' | 'tendik';
  const personIds = Array.isArray(req.body?.personIds)
    ? req.body.personIds.map((id: unknown) => String(id).trim()).filter(Boolean)
    : undefined;
  const dryRun = Boolean(req.body?.dryRun);
  const sendWa = Boolean(req.body?.sendWa);
  const force = Boolean(req.body?.force) && req.session!.role === 'admin';

  const cal = getDayCalendarStatus(date, settings.effectiveDays, settings.calendarEvents);
  if (!cal.isEffective && !force) {
    res.status(400).json({
      error: `Tanggal ${date} bukan hari efektif (${cal.statusLabel}). Alpha tidak dicatat otomatis.`,
    });
    return;
  }

  const alphaMode = settings.alphaMode ?? 'auto_after_checkout';
  if (
    !force &&
    date === todayDate &&
    alphaMode === 'auto_after_checkout' &&
    !isDateClosedForAlpha(date, todayDate, nowHHMM, settings.checkOutStart, cal.isEffective, alphaMode)
  ) {
    res.status(400).json({
      error: `Belum melewati jam pulang (${settings.checkOutStart}). Tunggu jam pulang atau gunakan override Admin.`,
    });
    return;
  }

  const store = loadStore();
  const candidates = buildAutoAlphaCandidates(store.people, store.attendance, date, {
    className,
    roleFilter,
    personIds,
  });

  if (dryRun) {
    res.json({
      dryRun: true,
      date,
      isEffective: cal.isEffective,
      statusLabel: cal.statusLabel,
      count: candidates.length,
      sample: candidates.slice(0, 12).map((p) => ({
        id: p.id,
        name: p.name,
        className: p.className,
        type: p.type,
      })),
    });
    return;
  }

  if (candidates.length === 0) {
    res.json({ date, createdCount: 0, records: [], waResults: [] });
    return;
  }

  const nowIso = now.toISOString();
  const createdRecords: AttendanceRecord[] = [];
  for (const person of candidates) {
    const rec: AttendanceRecord = {
      id: `att-${crypto.randomBytes(6).toString('hex')}`,
      personId: person.id,
      personType: person.type,
      code: person.code,
      name: person.name,
      className: person.className,
      date,
      checkInTime: '',
      checkOutTime: '',
      status: 'Alpha',
      sessionSlot: 'harian',
      method: 'Input Manual',
      note:
        alphaMode === 'weekly_batch'
          ? 'Ditandai Alpha otomatis (rekap akhir pekan)'
          : 'Ditandai Alpha otomatis (belum absen hingga jam pulang)',
      recordedBy: req.session?.name || 'Admin',
      updatedAt: nowIso,
    };
    store.attendance.push(rec);
    createdRecords.push(rec);
  }

  saveStore(store, true);
  broadcastDomainEvent('attendance_updated', {
    className: className !== 'all' ? className : undefined,
    summary: `${createdRecords.length} Alpha dicatat untuk ${date}`,
  });
  scheduleAutoSheetsSync(`Tandai Alpha ${date} (${createdRecords.length} orang)`);

  const waResults: Array<{ personId: string; name: string; status: string; waMeUrl: string }> = [];
  if (sendWa && (settings.waAutoSendAlpha || req.session!.role === 'admin')) {
    const waLimit = createdRecords.slice(0, 50);
    for (const rec of waLimit) {
      const person = candidates.find((p) => p.id === rec.personId);
      if (!person || !person.phone) continue;
      const msg = [
        `*Pemberitahuan Kehadiran ${settings.schoolName}*`,
        `Tanggal: ${date}`,
        `Nama: ${person.name} (${person.className})`,
        `Status: *ALPHA (Tanpa Keterangan)*`,
        '',
        'Mohon segera konfirmasi kepada wali kelas atau pihak madrasah apabila terdapat izin/sakit.',
      ].join('\n');
      const sent = await dispatchWhatsAppServer(person.name, person.phone, 'rekap', msg);
      waResults.push({
        personId: person.id,
        name: person.name,
        status: sent.entry.status,
        waMeUrl: sent.waMeUrl,
      });
    }
  }

  res.json({
    date,
    createdCount: createdRecords.length,
    waSentCount: waResults.filter((r) => r.status === 'Terkirim').length,
    waResults,
  });
});

app.delete('/api/attendance/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const idx = store.attendance.findIndex((a) => a.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Catatan absensi tidak ditemukan.' });
    return;
  }
  const removed = store.attendance[idx];
  store.attendance.splice(idx, 1);
  saveStore(store, true);
  broadcastDomainEvent('attendance_updated', {
    className: removed.className,
    studentId: removed.personId,
    summary: `Catatan absensi ${removed.name} dihapus`,
  });
  scheduleAutoSheetsSync('Hapus catatan absensi');
  res.json({ ok: true });
});

// =========================================================
// PEOPLE (SISWA & GURU) CRUD ROUTES
// =========================================================

app.post('/api/people', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!hasServerPermission(req.session, 'manageStudents')) {
    res.status(403).json({ error: 'Wewenang menambah data siswa/guru tidak diaktifkan untuk akun Anda.' });
    return;
  }
  const body = req.body ?? {};
  const type = parsePersonType(body.type);
  const code = String(body.code ?? '').trim();
  const name = String(body.name ?? '').trim();
  const gender = body.gender === 'P' ? 'P' : 'L';
  const className = String(body.className ?? getDefaultClassNameForType(type)).trim() || getDefaultClassNameForType(type);
  const phone = String(body.phone ?? '').trim();
  const photoUrl = String(body.photoUrl ?? '').trim();
  const signatureUrl = String(body.signatureUrl ?? '').trim();

  if (!code || !name) {
    res.status(400).json({ error: 'NISN/NIP dan Nama lengkap wajib diisi.' });
    return;
  }
  if (!isSafeAssetSrc(photoUrl) || !isSafeAssetSrc(signatureUrl)) {
    res.status(400).json({ error: 'Format foto atau tanda tangan tidak valid.' });
    return;
  }

  const store = loadStore();
  if (store.people.some((p) => p.code === code)) {
    res.status(409).json({ error: `NISN/NIP ${code} sudah terdaftar.` });
    return;
  }

  const now = new Date().toISOString();
  const qrPrefix = getQrPrefixForType(type);
  const subject = String(body.subject ?? '').trim().slice(0, 80);
  const person: PersonRecord = {
    id: `p-${type[0]}-${crypto.randomBytes(4).toString('hex')}`,
    type,
    code,
    name,
    gender,
    className,
    phone,
    parentName: String(body.parentName ?? '').trim(),
    homeroomTeacher: String(body.homeroomTeacher ?? '').trim(),
    homeroomPhone: String(body.homeroomPhone ?? '').trim(),
    ...(type === 'guru' || subject ? { subject } : {}),
    photoUrl,
    signatureUrl,
    qrValue: String(body.qrValue ?? `MABH-${qrPrefix}-${code}`).trim(),
    active: body.active !== false,
    createdAt: now,
    updatedAt: now,
  };

  store.people.push(person);

  let createdUser: CreatedUserCredential | null = null;
  const shouldAutoCreateUser =
    type === 'guru' && req.session?.role === 'admin' && body.autoCreateUser !== false;
  if (shouldAutoCreateUser) {
    const taken = new Set(store.users.map((u) => u.username.toLowerCase()));
    const alreadyLinked = store.users.some(
      (u) =>
        u.personId === person.id ||
        normalizePersonNameForMatch(u.name) === normalizePersonNameForMatch(person.name)
    );
    if (!alreadyLinked) {
      const settings = loadSettings();
      const requestedRole = body.userRole === 'wali_kelas' ? 'wali_kelas' : 'petugas';
      const assignedClass =
        requestedRole === 'wali_kelas'
          ? String(body.userAssignedClass ?? body.assignedClass ?? 'Guru & Tendik').trim() || 'Guru & Tendik'
          : '';
      const username = generateShortUsername(person.name, taken);
      const rawCustomPass = String(body.userPassword ?? '').trim();
      const passwordToUse =
        rawCustomPass.length >= 4 && rawCustomPass.length <= 32
          ? rawCustomPass
          : generateReadableTempPassword();
      const { hash, salt } = hashPassword(passwordToUse);
      const newUser: ServerUser = {
        id: `u-${crypto.randomBytes(4).toString('hex')}`,
        username,
        name: person.name,
        role: requestedRole,
        assignedClass,
        subject,
        personId: person.id,
        phone: person.phone,
        passwordHash: hash,
        passwordSalt: salt,
        active: person.active,
        createdAt: now,
        updatedAt: now,
      };
      store.users.push(newUser);
      const portalLabel =
        requestedRole === 'wali_kelas'
          ? assignedClass === 'Guru & Tendik'
            ? 'Portal Wali Kelas (KTU / Kepsek)'
            : `Portal Wali Kelas (${assignedClass})`
          : `Portal Petugas / Guru Mapel${subject ? ` (${subject})` : ''}`;
      const shareText = [
        `Info Akun ${settings.schoolName}`,
        `Nama: ${person.name}`,
        `Portal: ${portalLabel}`,
        `Username: ${username}`,
        `Kata Sandi: ${passwordToUse}`,
        '',
        'Silakan simpan baik-baik untuk absensi kelas.',
      ].join('\n');
      createdUser = {
        username,
        name: person.name,
        role: requestedRole,
        assignedClass,
        subject,
        phone: person.phone,
        temporaryPassword: passwordToUse,
        waMeUrl: person.phone ? buildWaMeUrl(person.phone, shareText) : '',
      };
    }
  }

  saveStore(store, true);
  broadcastDomainEvent('people_updated', { className: person.className, summary: `Data ${person.name} ditambahkan` });
  if (createdUser) {
    broadcastDomainEvent('users_updated', { summary: `Akun guru ${createdUser.username} dibuat otomatis` });
  }
  scheduleAutoSheetsSync(`Tambah ${person.name}`);
  res.status(201).json({ person, ...(createdUser ? { createdUser } : {}) });
});

app.put('/api/people/:id', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const bodyKeys = Object.keys(body);
  const photoOnly = bodyKeys.length > 0 && bodyKeys.every((k) => k === 'photoUrl');
  const allowed = photoOnly
    ? hasServerPermission(req.session, 'bulkPhotos') || hasServerPermission(req.session, 'manageStudents')
    : hasServerPermission(req.session, 'manageStudents');
  if (!allowed) {
    res.status(403).json({
      error: photoOnly
        ? 'Wewenang upload foto kartu tidak diaktifkan untuk akun Anda.'
        : 'Wewenang mengubah data siswa/guru tidak diaktifkan untuk akun Anda.',
    });
    return;
  }
  const id = req.params.id;
  const store = loadStore();
  const person = store.people.find((p) => p.id === id);
  if (!person) {
    res.status(404).json({ error: 'Data siswa/guru/tendik tidak ditemukan.' });
    return;
  }

  if (typeof body.photoUrl === 'string' && !isSafeAssetSrc(body.photoUrl)) {
    res.status(400).json({ error: 'Format foto tidak valid.' });
    return;
  }
  if (typeof body.signatureUrl === 'string' && !isSafeAssetSrc(body.signatureUrl)) {
    res.status(400).json({ error: 'Format tanda tangan tidak valid.' });
    return;
  }

  if (typeof body.name === 'string' && body.name.trim()) person.name = body.name.trim();
  if (typeof body.code === 'string' && body.code.trim()) person.code = body.code.trim();
  if (body.type === 'guru' || body.type === 'siswa' || body.type === 'tendik') person.type = body.type;
  if (body.gender === 'L' || body.gender === 'P') person.gender = body.gender;
  if (typeof body.className === 'string' && body.className.trim()) person.className = body.className.trim();
  if (typeof body.phone === 'string') person.phone = body.phone.trim();
  if (typeof body.parentName === 'string') person.parentName = body.parentName.trim();
  if (typeof body.homeroomTeacher === 'string') person.homeroomTeacher = body.homeroomTeacher.trim();
  if (typeof body.homeroomPhone === 'string') person.homeroomPhone = body.homeroomPhone.trim();
  if (typeof body.subject === 'string') person.subject = body.subject.trim().slice(0, 80);
  if (typeof body.photoUrl === 'string') person.photoUrl = body.photoUrl;
  if (typeof body.signatureUrl === 'string') person.signatureUrl = body.signatureUrl;
  if (typeof body.qrValue === 'string' && body.qrValue.trim()) person.qrValue = body.qrValue.trim();
  if (typeof body.active === 'boolean') person.active = body.active;
  person.updatedAt = new Date().toISOString();

  // Keep linked teacher user account synchronized
  let userSynced = false;
  if (person.type === 'guru') {
    const linkedUser = store.users.find((u) => u.personId === person.id);
    if (linkedUser) {
      linkedUser.name = person.name;
      if (person.phone) linkedUser.phone = person.phone;
      if (typeof body.subject === 'string') linkedUser.subject = person.subject;
      linkedUser.updatedAt = person.updatedAt;
      userSynced = true;
    }
  }

  saveStore(store, true);
  broadcastDomainEvent('people_updated', { className: person.className, summary: `Data ${person.name} diperbarui` });
  if (userSynced) {
    broadcastDomainEvent('users_updated', { summary: `Data akun guru ${person.name} ikut diperbarui` });
  }
  scheduleAutoSheetsSync(`Perbarui ${person.name}`);
  res.json({ person });
});

app.post('/api/people/bulk-photos', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  if (!hasServerPermission(req.session, 'bulkPhotos')) {
    res.status(403).json({ error: 'Wewenang upload foto kartu massal tidak diaktifkan untuk akun Anda.' });
    return;
  }
  const rawItems = req.body?.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    res.status(400).json({ error: 'Tidak ada foto yang dikirim.' });
    return;
  }
  if (rawItems.length > 200) {
    res.status(400).json({ error: 'Maksimal 200 foto per sekali unggah.' });
    return;
  }

  const store = loadStore();
  const byId = new Map(store.people.map((p) => [p.id, p]));
  const now = new Date().toISOString();
  let updatedCount = 0;

  for (const item of rawItems) {
    const id = String(item?.id ?? '').trim();
    const photoUrl = String(item?.photoUrl ?? '').trim();
    if (!id || !isSafeAssetSrc(photoUrl)) continue;
    const person = byId.get(id);
    if (!person) continue;
    person.photoUrl = photoUrl;
    person.updatedAt = now;
    updatedCount++;
  }

  if (updatedCount > 0) {
    saveStore(store, true);
    broadcastDomainEvent('people_updated', { summary: `${updatedCount} foto kartu diperbarui` });
    scheduleAutoSheetsSync(`Upload massal ${updatedCount} foto kartu`);
  }

  res.json({ ok: true, updatedCount });
});

app.delete('/api/people/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const idx = store.people.findIndex((p) => p.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Data siswa/guru tidak ditemukan.' });
    return;
  }
  const removed = store.people[idx];
  store.people.splice(idx, 1);
  saveStore(store, true);
  broadcastDomainEvent('people_updated', { className: removed.className, summary: `Data ${removed.name} dihapus` });
  scheduleAutoSheetsSync(`Hapus ${removed.name}`);
  res.json({ ok: true });
});

app.post('/api/people/bulk-delete', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const rawIds = req.body?.ids;
  const deleteRelated = req.body?.deleteRelated !== false;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu data untuk dihapus.' });
    return;
  }
  const idSet = new Set(
    rawIds
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0)
  );
  if (idSet.size === 0) {
    res.status(400).json({ error: 'Daftar ID yang dipilih tidak valid.' });
    return;
  }

  const store = loadStore();
  const beforePeople = store.people.length;
  const removedIds = new Set<string>();
  store.people = store.people.filter((p) => {
    if (idSet.has(p.id)) {
      removedIds.add(p.id);
      return false;
    }
    return true;
  });

  const deletedCount = beforePeople - store.people.length;
  if (deletedCount === 0) {
    res.status(404).json({ error: 'Tidak ada data yang cocok untuk dihapus.' });
    return;
  }

  let deletedAttendance = 0;
  let deletedLeaves = 0;
  if (deleteRelated) {
    const beforeAtt = store.attendance.length;
    store.attendance = store.attendance.filter((a) => !removedIds.has(a.personId));
    deletedAttendance = beforeAtt - store.attendance.length;

    const beforeLeaves = store.leaves.length;
    store.leaves = store.leaves.filter((l) => !removedIds.has(l.personId));
    deletedLeaves = beforeLeaves - store.leaves.length;
  }

  saveStore(store, true);
  broadcastDomainEvent('people_updated', { summary: `${deletedCount} data direktori dihapus` });
  if (deletedAttendance > 0) {
    broadcastDomainEvent('attendance_updated', { summary: `${deletedAttendance} riwayat absensi dibersihkan` });
  }
  if (deletedLeaves > 0) {
    broadcastDomainEvent('leaves_updated', { summary: `${deletedLeaves} pengajuan izin dibersihkan` });
  }
  scheduleAutoSheetsSync(`Hapus terpilih (${deletedCount} data)`);
  res.json({ ok: true, deletedCount, deletedAttendance, deletedLeaves });
});

app.post('/api/people/delete-all', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const scope = String(req.body?.scope ?? '').trim();
  const deleteRelated = req.body?.deleteRelated !== false;
  if (scope !== 'all' && scope !== 'siswa' && scope !== 'guru' && scope !== 'tendik') {
    res.status(400).json({ error: 'Cakupan penghapusan tidak valid.' });
    return;
  }

  const store = loadStore();
  const removedIds = new Set<string>();
  const beforePeople = store.people.length;

  store.people = store.people.filter((p) => {
    const match = scope === 'all' ? true : p.type === scope;
    if (match) {
      removedIds.add(p.id);
      return false;
    }
    return true;
  });

  const deletedCount = beforePeople - store.people.length;
  if (deletedCount === 0) {
    res.json({ ok: true, scope, deletedCount: 0, deletedAttendance: 0, deletedLeaves: 0 });
    return;
  }

  let deletedAttendance = 0;
  let deletedLeaves = 0;
  if (deleteRelated) {
    const beforeAtt = store.attendance.length;
    store.attendance = store.attendance.filter((a) => !removedIds.has(a.personId));
    deletedAttendance = beforeAtt - store.attendance.length;

    const beforeLeaves = store.leaves.length;
    store.leaves = store.leaves.filter((l) => !removedIds.has(l.personId));
    deletedLeaves = beforeLeaves - store.leaves.length;
  }

  const scopeLabel =
    scope === 'siswa'
      ? 'siswa'
      : scope === 'guru'
        ? 'dewan guru'
        : scope === 'tendik'
          ? 'staf TU / tendik'
          : 'seluruh direktori';

  saveStore(store, true);
  broadcastDomainEvent('people_updated', { summary: `Hapus semua ${scopeLabel} (${deletedCount} data)` });
  if (deletedAttendance > 0) {
    broadcastDomainEvent('attendance_updated', { summary: `${deletedAttendance} riwayat absensi dibersihkan` });
  }
  if (deletedLeaves > 0) {
    broadcastDomainEvent('leaves_updated', { summary: `${deletedLeaves} pengajuan izin dibersihkan` });
  }
  scheduleAutoSheetsSync(`Hapus semua ${scopeLabel}`);
  res.json({ ok: true, scope, deletedCount, deletedAttendance, deletedLeaves });
});

// =========================================================
// LEAVES (IZIN & SAKIT) ROUTES
// =========================================================

app.post('/api/leaves', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const personId = String(req.body?.personId ?? '').trim();
  const person = store.people.find((p) => p.id === personId);
  if (!person) {
    res.status(404).json({ error: 'Siswa/guru tidak ditemukan.' });
    return;
  }
  if (
    req.session!.role === 'wali_kelas' &&
    !matchesAssignedScope(person.className, req.session!.assignedClass, person.type)
  ) {
    res.status(403).json({ error: 'Anda hanya dapat mengajukan izin untuk unit atau kelas binaan Anda.' });
    return;
  }

  const type = req.body?.type === 'Sakit' ? 'Sakit' : 'Izin';
  const startDate = String(req.body?.startDate ?? getTodayDateString()).trim();
  const endDate = String(req.body?.endDate ?? startDate).trim();
  const reason = String(req.body?.reason ?? '').trim();
  const attachmentUrl = String(req.body?.attachmentUrl ?? '').trim();

  if (!reason || reason.length < 4) {
    res.status(400).json({ error: 'Alasan izin atau sakit wajib diisi.' });
    return;
  }
  if (!isSafeAssetSrc(attachmentUrl)) {
    res.status(400).json({ error: 'Format lampiran surat dokter tidak valid.' });
    return;
  }

  const now = new Date().toISOString();
  const leave: LeaveRequest = {
    id: `lv-${crypto.randomBytes(5).toString('hex')}`,
    personId: person.id,
    code: person.code,
    name: person.name,
    className: person.className,
    type,
    startDate,
    endDate,
    reason,
    attachmentUrl,
    submittedByRole: req.session!.role,
    submittedByName: req.session!.name,
    status: 'Menunggu',
    reviewedBy: '',
    reviewNote: '',
    createdAt: now,
    updatedAt: now,
  };

  store.leaves.unshift(leave);
  saveStore(store, true);
  broadcastDomainEvent('leaves_updated', {
    className: person.className,
    studentId: person.id,
    summary: `Pengajuan ${type} baru untuk ${person.name}`,
  });
  scheduleAutoSheetsSync(`Pengajuan ${type} ${person.name}`);

  res.status(201).json({ leave });
});

app.post('/api/leaves/approve-all-safe', requireRole('admin', 'petugas', 'wali_kelas'), async (req: AuthenticatedRequest, res: Response) => {
  const session = req.session!;
  if (!hasServerPermission(session, 'reviewLeaves')) {
    res.status(403).json({ error: 'Wewenang meninjau izin/sakit tidak diaktifkan untuk akun Anda.' });
    return;
  }

  const store = loadStore();
  const conflicts = analyzeLeaveConflicts(store.leaves, store.attendance);
  const now = new Date().toISOString();
  const approvedLeaves: LeaveRequest[] = [];
  const skippedIds: string[] = [];

  for (const leave of store.leaves) {
    if (leave.status !== 'Menunggu') continue;
    if (session.role === 'wali_kelas') {
      const target = store.people.find((p) => p.id === leave.personId);
      if (!matchesAssignedScope(leave.className, session.assignedClass, target?.type)) continue;
    }

    const info = conflicts.get(leave.id);
    if (info?.hasConflict) {
      skippedIds.push(leave.id);
      continue;
    }

    leave.status = 'Disetujui';
    leave.reviewedBy = session.name;
    leave.reviewNote = 'Disetujui massal (tanpa konflik/duplikat) dan tercatat pada rekap absensi.';
    leave.updatedAt = now;

    const dates = getDatesInRange(leave.startDate, leave.endDate);
    for (const dt of dates) {
      const existing = store.attendance.find((a) => a.personId === leave.personId && a.date === dt);
      if (existing) {
        existing.status = leave.type;
        existing.method = 'Izin/Sakit';
        existing.note = leave.reason;
        existing.recordedBy = session.name;
        existing.updatedAt = now;
      } else {
        const p = store.people.find((item) => item.id === leave.personId);
        store.attendance.unshift({
          id: `att-${crypto.randomBytes(5).toString('hex')}`,
          personId: leave.personId,
          personType: p?.type ?? 'siswa',
          code: leave.code,
          name: leave.name,
          className: leave.className,
          date: dt,
          checkInTime: '',
          checkOutTime: '',
          status: leave.type,
          method: 'Izin/Sakit',
          note: leave.reason,
          recordedBy: session.name,
          updatedAt: now,
        });
      }
    }
    approvedLeaves.push(leave);
  }

  if (approvedLeaves.length > 0) {
    saveStore(store, true);
    broadcastDomainEvent('leaves_updated', {
      summary: `${approvedLeaves.length} pengajuan izin/sakit disetujui massal (tanpa konflik)`,
    });
    broadcastDomainEvent('attendance_updated', {
      summary: `Absensi diperbarui dari persetujuan massal (${approvedLeaves.length})`,
    });
    scheduleAutoSheetsSync(`Setujui massal ${approvedLeaves.length} izin/sakit`);

    const settings = loadSettings();
    if (settings.waAutoSendLeave) {
      for (const lv of approvedLeaves) {
        const person = store.people.find((p) => p.id === lv.personId);
        if (person?.phone) {
          const msg = `Assalamualaikum, pengajuan *${lv.type}* untuk ${lv.name} (${lv.startDate}) telah *Disetujui* oleh ${settings.schoolName}.`;
          await dispatchWhatsAppServer(person.parentName || person.name, person.phone, 'izin', msg);
        }
      }
    }
  }

  res.json({
    ok: true,
    approvedCount: approvedLeaves.length,
    skippedConflictCount: skippedIds.length,
    skippedIds,
    message:
      approvedLeaves.length > 0
        ? `${approvedLeaves.length} pengajuan bersih berhasil disetujui.${skippedIds.length > 0 ? ` ${skippedIds.length} pengajuan duplikat/konflik dilewati untuk ditinjau manual.` : ''}`
        : skippedIds.length > 0
          ? `Tidak ada pengajuan tanpa konflik. Seluruh ${skippedIds.length} pengajuan perlu ditinjau manual terlebih dahulu.`
          : 'Tidak ada pengajuan menunggu yang perlu diproses.',
  });
});

app.patch('/api/leaves/:id/review', requireRole('admin', 'petugas', 'wali_kelas'), async (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const status = req.body?.status === 'Disetujui' ? 'Disetujui' : req.body?.status === 'Ditolak' ? 'Ditolak' : null;
  const reviewNote = String(req.body?.reviewNote ?? '').trim();

  if (!status) {
    res.status(400).json({ error: 'Status tinjauan harus Disetujui atau Ditolak.' });
    return;
  }

  const store = loadStore();
  const leave = store.leaves.find((l) => l.id === id);
  if (!leave) {
    res.status(404).json({ error: 'Pengajuan izin/sakit tidak ditemukan.' });
    return;
  }

  if (!hasServerPermission(req.session, 'reviewLeaves')) {
    res.status(403).json({ error: 'Wewenang meninjau izin/sakit tidak diaktifkan untuk akun Anda.' });
    return;
  }
  if (req.session!.role === 'wali_kelas' && !hasServerPermission(req.session, 'viewAllClasses')) {
    const target = store.people.find((p) => p.id === leave.personId);
    if (!matchesAssignedScope(leave.className, req.session!.assignedClass, target?.type)) {
      res.status(403).json({ error: 'Pengajuan ini berada di luar lingkup pengawasan Anda.' });
      return;
    }
  }

  const now = new Date().toISOString();
  leave.status = status;
  leave.reviewedBy = req.session!.name;
  leave.reviewNote = reviewNote;
  leave.updatedAt = now;

  const autoRejectedIds: string[] = [];

  if (status === 'Disetujui') {
    const dates = getDatesInRange(leave.startDate, leave.endDate);
    for (const dt of dates) {
      const existing = store.attendance.find((a) => a.personId === leave.personId && a.date === dt);
      if (existing) {
        existing.status = leave.type;
        existing.method = 'Izin/Sakit';
        existing.note = leave.reason;
        existing.recordedBy = req.session!.name;
        existing.updatedAt = now;
      } else {
        const p = store.people.find((item) => item.id === leave.personId);
        store.attendance.unshift({
          id: `att-${crypto.randomBytes(5).toString('hex')}`,
          personId: leave.personId,
          personType: p?.type ?? 'siswa',
          code: leave.code,
          name: leave.name,
          className: leave.className,
          date: dt,
          checkInTime: '',
          checkOutTime: '',
          status: leave.type,
          method: 'Izin/Sakit',
          note: leave.reason,
          recordedBy: req.session!.name,
          updatedAt: now,
        });
      }
    }

    // Automatically reject any other pending duplicate/overlapping leave requests for the same person
    const rangeLabel = leave.endDate !== leave.startDate ? `${leave.startDate} s.d. ${leave.endDate}` : leave.startDate;
    for (const other of store.leaves) {
      if (other.id === leave.id || other.status !== 'Menunggu') continue;
      if (!isSamePersonForLeave(leave, other)) continue;
      if (!datesOverlap(leave.startDate, leave.endDate, other.startDate, other.endDate)) continue;
      other.status = 'Ditolak';
      other.reviewedBy = req.session!.name;
      other.reviewNote = `Otomatis ditolak karena pengajuan ${leave.type} (${rangeLabel}) telah disetujui.`;
      other.updatedAt = now;
      autoRejectedIds.push(other.id);
    }
  }

  saveStore(store, true);
  broadcastDomainEvent('leaves_updated', {
    className: leave.className,
    studentId: leave.personId,
    summary: `Pengajuan ${leave.type} ${leave.name} ${status}${autoRejectedIds.length > 0 ? ` (${autoRejectedIds.length} duplikat otomatis ditolak)` : ''}`,
  });
  broadcastDomainEvent('attendance_updated', {
    className: leave.className,
    studentId: leave.personId,
    summary: `Absensi diperbarui dari izin ${leave.name}`,
  });
  scheduleAutoSheetsSync(`Tinjauan ${leave.type} ${leave.name}`);

  const settings = loadSettings();
  const person = store.people.find((p) => p.id === leave.personId);
  if (settings.waAutoSendLeave && person?.phone) {
    const msg = `Assalamualaikum, pengajuan *${leave.type}* untuk ${leave.name} (${leave.startDate}) telah *${status}* oleh ${settings.schoolName}. ${reviewNote}`;
    await dispatchWhatsAppServer(person.parentName || person.name, person.phone, 'izin', msg);
  }

  res.json({
    leave,
    autoRejectedIds,
    autoRejectedCount: autoRejectedIds.length,
  });
});

// =========================================================
// EXCEL (.XLSX) & GOOGLE SPREADSHEET SYNC ROUTES (NO CSV)
// =========================================================

let autoSheetsTimer: ReturnType<typeof setTimeout> | null = null;
let autoSheetsInFlight = false;
let startupHydrationDone = false;
let autoSheetsPendingReason: string | null = null;
let livePullTimer: ReturnType<typeof setInterval> | null = null;
let livePullInFlight = false;

function isReadOnlySheetSync(settings: ServerSettings): boolean {
  return sanitizeSheetsSyncMode(settings.sheetsSyncMode) === 'read_only';
}

async function fetchAppsScriptJson(
  url: string,
  bodyObj: Record<string, unknown>,
  timeoutMs = 20000
): Promise<{
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  data: Record<string, unknown> | null;
  error?: string;
  hint?: string;
}> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify(bodyObj),
    });
    const latencyMs = Date.now() - startedAt;
    const rawText = await resp.text();
    const trimmed = rawText.trim();

    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('<HTML')) {
      return {
        ok: false,
        httpStatus: resp.status,
        latencyMs,
        data: null,
        error: 'Google Apps Script mengembalikan halaman HTML / Login Google, bukan respons JSON.',
        hint: 'Pastikan saat Deploy → Aplikasi web, pilihan "Yang memiliki akses" disetel ke "Siapa saja" (Anyone), lalu salin ulang URL /exec.',
      };
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        httpStatus: resp.status,
        latencyMs,
        data: null,
        error: `Respons Apps Script tidak berformat JSON (HTTP ${resp.status}).`,
        hint: 'Pastikan Anda menempel kode Apps Script resmi dari menu "Excel & Sheets" di bawah lalu klik Deploy versi baru.',
      };
    }

    if (!resp.ok || parsed.ok === false) {
      const serverErr = typeof parsed.error === 'string' ? parsed.error : `HTTP ${resp.status}`;
      const diagErr = diagnoseAppsScriptError(serverErr);
      return {
        ok: false,
        httpStatus: resp.status,
        latencyMs,
        data: parsed,
        error: diagErr.message,
        hint: diagErr.hint,
      };
    }

    return { ok: true, httpStatus: resp.status, latencyMs, data: parsed };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      httpStatus: 0,
      latencyMs,
      data: null,
      error: isAbort
        ? `Koneksi ke Google Apps Script melewati batas waktu (${Math.round(timeoutMs / 1000)} detik).`
        : 'Tidak dapat menghubungi URL Google Apps Script.',
      hint: 'Periksa koneksi internet server, URL /exec, dan pastikan Deployment Web App aktif.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runFullSheetsSync(
  triggeredBy: string,
  reason: string,
  overrideUrl?: string,
  persistUrlIfValid = false,
  options?: { isAutoSync?: boolean }
): Promise<{
  ok: boolean;
  blockedByReadOnly?: boolean;
  message: string;
  hint?: string;
  latencyMs: number;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  counts?: ReturnType<typeof buildFullSpreadsheetPayload>['counts'];
  totalRows?: number;
  settings: ReturnType<typeof sanitizeSettingsForClient>;
}> {
  const isAutoSync = Boolean(options?.isAutoSync);
  const settings = loadSettings();
  if (isReadOnlySheetSync(settings)) {
    return {
      ok: false,
      blockedByReadOnly: true,
      message: 'Mode Read-Only Sheet Sync aktif: penulisan ke Google Spreadsheet diblokir. Aplikasi hanya membaca data referensi.',
      hint: 'Jika Anda memang ingin mengizinkan penambahan baris baru (Append-Only), ubah mode di Panel Proteksi Read-Only terlebih dahulu.',
      latencyMs: 0,
      settings: sanitizeSettingsForClient(settings),
    };
  }
  const webhookUrl = String(overrideUrl ?? settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    const now = new Date().toISOString();
    const saved = saveSheetsStatus({
      sheetsLastSyncAt: now,
      sheetsLastSyncOk: false,
      sheetsLastSyncMessage: diag.error || 'URL Web App tidak valid.',
    });
    broadcastSettingsUpdated();
    return {
      ok: false,
      message: diag.error || 'URL Web App tidak valid.',
      hint: diag.hint,
      latencyMs: 0,
      settings: sanitizeSettingsForClient(saved),
    };
  }

  const store = loadStore();
  // Safety guard: auto-sync must NEVER push an empty directory or run before startup pull completes
  if (isAutoSync && (!startupHydrationDone || store.people.length === 0)) {
    return {
      ok: true,
      message: 'Sinkron otomatis ditunda sampai pemulihan awal dari Spreadsheet selesai.',
      latencyMs: 0,
      settings: sanitizeSettingsForClient(settings),
    };
  }

  const fullPayload = buildFullSpreadsheetPayload(store, settings, triggeredBy, reason, undefined, {
    preserveEmptyHistoryTabs: true,
    skipSettings: isAutoSync,
    appendOnly: true,
  });
  const bodyObj: Record<string, unknown> = {
    ...fullPayload,
    appendOnly: true,
    preserveExisting: true,
    protectFormat: settings.sheetsProtectFormat !== false,
    ...(isAutoSync ? { skipSettings: true } : {}),
    ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
  };

  const result = await fetchAppsScriptJson(webhookUrl, bodyObj, 30000);
  const now = new Date().toISOString();
  const totalRows = countTotalSpreadsheetRows(fullPayload.counts);

  if (!result.ok) {
    const msg = result.error || 'Gagal menyinkronkan data ke Google Spreadsheet.';
    const saved = saveSheetsStatus({
      ...(persistUrlIfValid ? { appsScriptWebhookUrl: webhookUrl } : {}),
      sheetsLastSyncAt: now,
      sheetsLastSyncOk: false,
      sheetsLastSyncMessage: msg,
    });
    broadcastSettingsUpdated();
    return {
      ok: false,
      message: msg,
      hint: result.hint,
      latencyMs: result.latencyMs,
      settings: sanitizeSettingsForClient(saved),
    };
  }

  const spreadsheetName =
    typeof result.data?.spreadsheetName === 'string' ? result.data.spreadsheetName : undefined;
  const spreadsheetUrl =
    typeof result.data?.spreadsheetUrl === 'string' && isValidSafeHttpUrl(result.data.spreadsheetUrl)
      ? result.data.spreadsheetUrl
      : undefined;

  const modeLabel = isAutoSync ? 'mode tambah baris baru (Pengaturan tidak diubah)' : 'mode append-only (isi lama tetap utuh)';
  const successMsg = `Sinkron aman (${modeLabel}) selesai${spreadsheetName ? ` ke "${spreadsheetName}"` : ''} (${result.latencyMs} ms).`;
  const saved = saveSheetsStatus({
    ...(persistUrlIfValid ? { appsScriptWebhookUrl: webhookUrl } : {}),
    ...(spreadsheetUrl ? { sheetsSpreadsheetUrl: spreadsheetUrl } : {}),
    sheetsLastSyncAt: now,
    sheetsLastSyncOk: true,
    sheetsLastSyncMessage: successMsg,
    sheetsLastSyncCounts: fullPayload.counts,
  });
  broadcastSettingsUpdated();
  return {
    ok: true,
    message: successMsg,
    latencyMs: result.latencyMs,
    spreadsheetName,
    spreadsheetUrl,
    counts: fullPayload.counts,
    totalRows,
    settings: sanitizeSettingsForClient(saved),
  };
}

function runQueuedAutoSheetsSync(reason: string): void {
  if (!startupHydrationDone) {
    autoSheetsPendingReason = reason;
    return;
  }
  if (autoSheetsInFlight) {
    autoSheetsPendingReason = reason;
    return;
  }
  autoSheetsInFlight = true;
  void runFullSheetsSync('Sinkron Otomatis', reason, undefined, false, { isAutoSync: true }).finally(() => {
    autoSheetsInFlight = false;
    if (autoSheetsPendingReason) {
      const nextReason = autoSheetsPendingReason;
      autoSheetsPendingReason = null;
      if (autoSheetsTimer) clearTimeout(autoSheetsTimer);
      autoSheetsTimer = setTimeout(() => {
        autoSheetsTimer = null;
        runQueuedAutoSheetsSync(nextReason);
      }, 2500);
    }
  });
}

function scheduleAutoSheetsSync(reason: string): void {
  const settings = loadSettings();
  if (isReadOnlySheetSync(settings)) return;
  if (!settings.sheetsAutoSync || !settings.appsScriptWebhookUrl) return;
  if (!startupHydrationDone) {
    autoSheetsPendingReason = reason;
    return;
  }
  if (autoSheetsTimer) clearTimeout(autoSheetsTimer);
  autoSheetsTimer = setTimeout(() => {
    autoSheetsTimer = null;
    runQueuedAutoSheetsSync(reason);
  }, 4000);
}

interface CreatedUserCredential {
  username: string;
  name: string;
  role: ServerUser['role'];
  assignedClass: string;
  subject?: string;
  phone: string;
  temporaryPassword: string;
  pin?: string;
  waMeUrl: string;
}

/** Generates a readable, unambiguous 6-character password (max 6 chars) */
function generateReadableTempPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/** Normalizes Indonesian teacher name for matching (strips titles/degrees/punctuation) */
function normalizePersonNameForMatch(raw: string): string {
  let s = String(raw ?? '').toLowerCase();
  // Remove academic degrees after comma (e.g. ", S.Pd", ", M.Pd.I")
  s = s.replace(/,.*$/g, '');
  // Remove common prefixes
  s = s.replace(/\b(h|hj|kh|k\.h|drs|dra|dr|ir|ust|ustadz|ustadzah|prof|bpk|ibu)\.?\b/g, ' ');
  return s.replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Generates a unique lowercase username strictly <= 6 chars from a person's name */
function generateShortUsername(fullName: string, taken: Set<string>): string {
  let cleaned = normalizePersonNameForMatch(fullName).replace(/\s+/g, '');
  // Strip trailing degree-like fragments if no comma existed
  cleaned = cleaned.replace(/(skomi|spdi|mpdi|spd|mpd|ssos|msi|mag|se|shi|spsi|skom|st)$/g, '');
  let base = cleaned.slice(0, 6);
  if (base.length < 3) base = `${base}gru`.slice(0, 6);

  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let n = 1; n <= 99; n++) {
    const suffix = String(n);
    const candidate = `${base.slice(0, 6 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  const fallback = `g${crypto.randomBytes(3).toString('hex').slice(0, 5)}`;
  taken.add(fallback);
  return fallback;
}

function normalizeUserRole(raw: unknown): ServerUser['role'] {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'admin' || s === 'administrator') return 'admin';
  if (
    s === 'wali_kelas' ||
    s === 'wali kelas' ||
    s === 'walikelas' ||
    s === 'wali' ||
    s === 'ktu' ||
    s === 'kepsek' ||
    s === 'kepala madrasah'
  ) {
    return 'wali_kelas';
  }
  return 'petugas';
}

/**
 * Non-destructively merges/upserts Pengguna rows from Excel or Google Spreadsheet.
 * - Never deletes existing local users.
 * - Preserves existing user's passwordHash/passwordSalt unless a new Kata_Sandi (>= 4 chars) is supplied.
 * - Generates a readable 6-char temporary password for brand-new users without a password.
 */
function cleanImportedUserName(raw: string): string {
  return String(raw ?? '')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+\b(wali\s*kelas|walikelas|petugas|admin|tendik|staf)\b\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingTeacherForUser(
  people: PersonRecord[],
  name: string,
  phone: string
): PersonRecord | undefined {
  const normPhone = normalizePhoneWA(phone);
  if (normPhone) {
    const byPhone = people.find(
      (p) => isSingleArrivalPersonType(p.type) && normalizePhoneWA(p.phone) === normPhone
    );
    if (byPhone) return byPhone;
  }
  const normName = normalizePersonNameForMatch(name);
  if (!normName) return undefined;
  return people.find(
    (p) => isSingleArrivalPersonType(p.type) && normalizePersonNameForMatch(p.name) === normName
  );
}

function syncHomeroomToClassStudents(
  store: ReturnType<typeof loadStore>,
  className: string,
  teacherName: string,
  teacherPhone: string
): number {
  const target = className.trim().toLowerCase();
  if (!target || isStaffSupervisionScope(className)) return 0;
  let updated = 0;
  for (const s of store.people) {
    if (s.type === 'siswa' && s.className.trim().toLowerCase() === target) {
      if (s.homeroomTeacher !== teacherName || (teacherPhone && s.homeroomPhone !== teacherPhone)) {
        s.homeroomTeacher = teacherName;
        if (teacherPhone) s.homeroomPhone = teacherPhone;
        updated++;
      }
    }
  }
  return updated;
}

function upsertUsersFromRows(
  store: ReturnType<typeof loadStore>,
  rows: Array<Record<string, unknown>>,
  schoolName: string
): {
  added: number;
  updated: number;
  skipped: number;
  homeroomClassesSynced: number;
  createdCredentials: CreatedUserCredential[];
} {
  const now = new Date().toISOString();
  let added = 0;
  let updated = 0;
  let skipped = 0;
  const syncedClasses = new Set<string>();
  const createdCredentials: CreatedUserCredential[] = [];

  for (const r of rows) {
    const normMap = new Map<string, unknown>();
    for (const [k, v] of Object.entries(r)) {
      normMap.set(k.trim().toLowerCase().replace(/[\s_-]+/g, ''), v);
    }
    const pick = (...keys: string[]): unknown => {
      for (const k of keys) {
        if (normMap.has(k) && normMap.get(k) !== undefined && normMap.get(k) !== null) {
          const val = String(normMap.get(k)).trim();
          if (val !== '') return val;
        }
      }
      return '';
    };

    const rawUsername = String(pick('username', 'namapengguna', 'akun', 'user', 'login', 'id')).trim().toLowerCase();
    const username = rawUsername.replace(/\s+/g, '');
    const name = cleanImportedUserName(String(pick('nama', 'name', 'namalengkap', 'fullname')));
    if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username) || !name) {
      skipped++;
      continue;
    }

    const role = normalizeUserRole(pick('peran', 'role', 'hakakses', 'level') || 'petugas');
    const assignedClassRaw = String(pick('kelasbinaan', 'kelas', 'assignedclass', 'unit', 'unitkelas')).trim();
    const assignedClass = role === 'wali_kelas' ? assignedClassRaw : '';
    const subject = String(pick('mapel', 'matapelajaran', 'subject', 'bidangstudi')).trim().slice(0, 80);
    const phone = String(pick('nowa', 'wa', 'whatsapp', 'nomorwa', 'nohp', 'hp', 'telepon', 'phone')).trim();
    const activeRaw = String(pick('aktif', 'active', 'status') || 'Ya').trim().toLowerCase();
    const active = !(activeRaw === 'tidak' || activeRaw === 'false' || activeRaw === '0' || activeRaw === 'nonaktif' || activeRaw === 'no');
    const explicitPassword = String(pick('katasandi', 'password', 'sandi', 'pass')).trim();
    const rawPin = normalizePinInput(String(pick('pin', 'pinabsen', 'pinlogin', 'pinmandiri')).trim());
    const validPin = isValidPinFormat(rawPin) ? rawPin : '';
    const matchedTeacher = findMatchingTeacherForUser(store.people, name, phone);
    const normName = name.toLowerCase().replace(/\s+/g, ' ');
    const normPhone = phone.replace(/\D/g, '');
    const rawUpdated = String(pick('diperbarui', 'updatedat')).trim();
    const incomingUpdatedMs = rawUpdated
      ? Date.parse(
          rawUpdated.replace(/\s*WIB$/i, '').replace(' ', 'T') +
            (/(?:Z|[+-]\d{2}:\d{2})$/i.test(rawUpdated) ? '' : '+07:00')
        )
      : NaN;

    const existing =
      store.users.find((u) => u.username.toLowerCase() === username) ??
      store.users.find((u) => {
        if (u.role !== role) return false;
        const uNormName = u.name.toLowerCase().replace(/\s+/g, ' ');
        if (uNormName !== normName) return false;
        const uNormPhone = (u.phone || '').replace(/\D/g, '');
        if (normPhone && uNormPhone && normPhone !== uNormPhone) return false;
        return true;
      });
    if (existing) {
      const existingUpdatedMs = Date.parse(existing.updatedAt || '');
      const incomingIsNewer =
        Number.isFinite(incomingUpdatedMs) &&
        (!Number.isFinite(existingUpdatedMs) || incomingUpdatedMs > existingUpdatedMs);
      let changed = false;

      if (incomingIsNewer || !existing.name) {
        if (existing.name !== name) {
          existing.name = name;
          changed = true;
        }
      }
      if (incomingIsNewer && existing.role !== role) {
        existing.role = role;
        changed = true;
      }
      if (assignedClass && (!existing.assignedClass || incomingIsNewer)) {
        if (existing.assignedClass !== assignedClass) {
          existing.assignedClass = assignedClass;
          changed = true;
        }
      }
      if (subject && (!existing.subject || incomingIsNewer)) {
        if (existing.subject !== subject) {
          existing.subject = subject;
          changed = true;
        }
      }
      if (phone && (!existing.phone || incomingIsNewer)) {
        if (existing.phone !== phone) {
          existing.phone = phone;
          changed = true;
        }
      }
      if (!existing.personId && matchedTeacher) {
        existing.personId = matchedTeacher.id;
        changed = true;
      }
      if (incomingIsNewer && existing.active !== active) {
        existing.active = active;
        changed = true;
      }
      // Preserve existing password, PIN, and QR login hash unless a valid explicit new password/PIN is provided
      if (explicitPassword.length >= 4) {
        const { hash, salt } = hashPassword(explicitPassword);
        existing.passwordHash = hash;
        existing.passwordSalt = salt;
        changed = true;
      }
      if (validPin) {
        const { hash: pHash, salt: pSalt } = hashPassword(validPin);
        existing.pinHash = pHash;
        existing.pinSalt = pSalt;
        const linkedPerson =
          store.people.find((p) => p.id === existing.personId) ?? matchedTeacher;
        if (linkedPerson) {
          linkedPerson.pinHash = pHash;
          linkedPerson.pinSalt = pSalt;
          linkedPerson.updatedAt = now;
        }
        changed = true;
      }
      if (changed) {
        existing.updatedAt = incomingIsNewer ? new Date(incomingUpdatedMs).toISOString() : now;
        updated++;
      }
    } else {
      const passwordToUse = explicitPassword.length >= 4 ? explicitPassword : generateReadableTempPassword();
      const { hash, salt } = hashPassword(passwordToUse);
      const pinCreds = validPin ? hashPassword(validPin) : null;
      if (pinCreds && matchedTeacher) {
        matchedTeacher.pinHash = pinCreds.hash;
        matchedTeacher.pinSalt = pinCreds.salt;
        matchedTeacher.updatedAt = now;
      }
      store.users.push({
        id: `u-${crypto.randomBytes(4).toString('hex')}`,
        username,
        name,
        role,
        assignedClass,
        ...(subject ? { subject } : {}),
        ...(matchedTeacher ? { personId: matchedTeacher.id } : {}),
        phone,
        passwordHash: hash,
        passwordSalt: salt,
        ...(pinCreds ? { pinHash: pinCreds.hash, pinSalt: pinCreds.salt } : {}),
        active,
        createdAt: now,
        updatedAt: now,
      });
      if (explicitPassword.length < 4) {
        const shareText = [
          `Info Akun ${schoolName}`,
          `Nama: ${name}`,
          `Username: ${username}`,
          `Kata Sandi Sementara: ${passwordToUse}`,
          ...(validPin ? [`PIN Login / Absen Mandiri: ${validPin}`] : []),
          '',
          'Silakan login dan simpan baik-baik.',
        ].join('\n');
        createdCredentials.push({
          username,
          name,
          role,
          assignedClass,
          subject,
          phone,
          temporaryPassword: passwordToUse,
          ...(validPin ? { pin: validPin } : {}),
          waMeUrl: phone ? buildWaMeUrl(phone, shareText) : '',
        });
      }
      added++;
    }

    if (role === 'wali_kelas' && assignedClass && !isStaffSupervisionScope(assignedClass)) {
      const stuCount = syncHomeroomToClassStudents(
        store,
        assignedClass,
        name,
        phone || matchedTeacher?.phone || ''
      );
      if (stuCount > 0) syncedClasses.add(assignedClass);
    }
  }

  return { added, updated, skipped, homeroomClassesSynced: syncedClasses.size, createdCredentials };
}

app.get('/api/excel/download', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  saveStore(store, true);
  if (!fs.existsSync(EXCEL_PATH)) {
    res.status(404).json({ error: 'Berkas absensi_terpusat.xlsx belum tersedia.' });
    return;
  }
  res.download(EXCEL_PATH, 'absensi_terpusat.xlsx');
});

app.get('/api/excel/monthly-recap', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const session = req.session!;
  if (!hasServerPermission(session, 'exportReports')) {
    res.status(403).json({ error: 'Wewenang ekspor laporan tidak diaktifkan untuk akun Anda.' });
    return;
  }
  const store = loadStore();
  const settings = loadSettings();
  const todayStr = getTodayDateString(new Date(), settings.timeZone);
  const rawMonth = String(req.query?.month ?? '').trim();
  const yearMonth = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : todayStr.slice(0, 7);
  const rawSession = String(req.query?.session ?? 'all').trim();
  const sessionFilter: 'all' | import('./src/shared/types').LessonSessionId =
    rawSession === 'all' ? 'all' : parseLessonSession(rawSession);
  const rawScope = String(req.query?.scope ?? '').trim().toLowerCase();
  const isAdminOrSupervisor =
    session.role === 'admin' || (session.role === 'wali_kelas' && isStaffSupervisionScope(session.assignedClass));
  const reportScope: 'siswa' | 'guru' | 'tendik' =
    rawScope === 'guru' || rawScope === 'tendik' || rawScope === 'siswa'
      ? rawScope
      : session.role === 'wali_kelas' && session.assignedClass === 'Dewan Guru'
        ? 'guru'
        : session.role === 'wali_kelas' && session.assignedClass === 'Staf TU / Tendik'
          ? 'tendik'
          : 'siswa';

  // Hard privacy wall: Guru & Tendik reports are strictly blocked for regular petugas & class wali kelas
  if ((reportScope === 'guru' || reportScope === 'tendik') && !isAdminOrSupervisor) {
    res.status(403).json({
      error: 'Laporan Guru & Tendik bersifat privat dan hanya dapat diakses oleh Admin atau KTU/Kepala Madrasah.',
    });
    return;
  }

  const scopedPeople = store.people.filter((p) => p.type === reportScope);
  const restrictedClass =
    reportScope === 'siswa' && session.role === 'wali_kelas' && session.assignedClass && !isStaffSupervisionScope(session.assignedClass)
      ? session.assignedClass
      : undefined;

  const built = buildMonthlyMultiTabWorkbookData({
    people: scopedPeople,
    attendance: store.attendance.filter((a) => a.personType === reportScope),
    leaves: store.leaves,
    yearMonth,
    schoolName: settings.schoolName,
    foundationName: settings.foundationName,
    npsn: settings.npsn,
    academicYear: settings.academicYear,
    effectiveDays: settings.effectiveDays,
    events: settings.calendarEvents,
    sessionFilter,
    todayStr,
    restrictedClass,
    sourceLabel:
      sanitizeSheetsSyncMode(settings.sheetsSyncMode) === 'read_only'
        ? 'Read-Only Sheet Sync (data sumber tidak diubah)'
        : 'Append-Only Sheet Sync',
  });

  const wb = XLSX.utils.book_new();
  for (const sheet of built.sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    const maxCols = sheet.rows.reduce((max, r) => Math.max(max, r.length), 0);
    const cols: Array<{ wch: number }> = [];
    for (let c = 0; c < maxCols; c++) {
      let width = 8;
      for (let r = 0; r < sheet.rows.length; r++) {
        const val = sheet.rows[r]?.[c];
        if (val !== undefined && val !== null) {
          const len = String(val).length;
          if (len > width) width = len;
        }
      }
      cols.push({ wch: Math.min(44, Math.max(7, width + 2)) });
    }
    ws['!cols'] = cols;
    XLSX.utils.book_append_sheet(wb, ws, sheet.name);
  }

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);
  res.send(buffer);
});

app.get('/api/excel/template', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const buf = buildEmptyTemplateBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="template_absensiqr_mabaitulhikmah.xlsx"');
  res.send(buf);
});

app.get('/api/excel/template-class', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const session = req.session!;
  const requested = String(req.query?.className ?? '').trim();
  const targetClass =
    session.role === 'wali_kelas' && session.assignedClass && !isStaffSupervisionScope(session.assignedClass)
      ? session.assignedClass
      : requested || 'X IPA 1';
  const buf = buildClassStudentsTemplateBuffer(targetClass);
  const safeSlug = targetClass.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'kelas';
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="template_siswa_${safeSlug}.xlsx"`);
  res.send(buf);
});

app.post('/api/excel/import-class', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const session = req.session!;
  const base64 = String(req.body?.base64 ?? '').trim();
  const rawDefaultClass = String(req.body?.defaultClass ?? '').trim().slice(0, 60);
  if (!base64) {
    res.status(400).json({ error: 'Berkas Excel siswa kosong.' });
    return;
  }

  try {
    const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
    const buf = Buffer.from(cleanB64, 'base64');
    const wb = XLSX.read(buf, { type: 'buffer' });
    if (wb.SheetNames.length === 0) {
      res.status(400).json({ error: 'Workbook Excel tidak memiliki sheet.' });
      return;
    }

    const siswaSheetName =
      wb.SheetNames.find((n) => ['siswa', 'students', 'kelas', 'data siswa', 'daftar siswa'].includes(n.trim().toLowerCase())) ??
      wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[siswaSheetName], { defval: '' });
    if (rows.length === 0) {
      res.status(400).json({ error: `Sheet "${siswaSheetName}" kosong.` });
      return;
    }

    const store = loadStore();
    const now = new Date().toISOString();
    const isWali = session.role === 'wali_kelas';
    const assignedClass = session.assignedClass?.trim() || '';
    const isStaffScope = isWali && isStaffSupervisionScope(assignedClass);

    if (isWali && !assignedClass) {
      res.status(400).json({ error: 'Akun wali kelas belum memiliki kelas/unit binaan.' });
      return;
    }

    let added = 0;
    let updated = 0;
    let requested = 0;
    let skipped = 0;
    const touchedClasses = new Set<string>();

    const pickVal = (row: Record<string, unknown>, ...keys: string[]): string => {
      const map = new Map<string, string>();
      for (const [k, v] of Object.entries(row)) {
        map.set(k.trim().toLowerCase().replace(/[\s_-]+/g, ''), String(v ?? '').trim());
      }
      for (const k of keys) {
        const val = map.get(k);
        if (val) return val;
      }
      return '';
    };

    for (const r of rows) {
      const code = pickVal(r, 'nisn', 'nis', 'noinduk', 'nip', 'nuptk', 'nipnuptk', 'nisnnip', 'kode', 'code');
      const name = pickVal(r, 'nama', 'namalengkap', 'namasiswa', 'fullname', 'name');
      if (!code || !name || name.toUpperCase().startsWith('CONTOH ')) {
        skipped++;
        continue;
      }

      const genderRaw = pickVal(r, 'jk', 'jeniskelamin', 'kelamin', 'gender', 'lp');
      const gender: 'L' | 'P' = genderRaw.toUpperCase().startsWith('P') || genderRaw.toUpperCase().startsWith('W') ? 'P' : 'L';
      const phone = pickVal(r, 'nowa', 'wa', 'whatsapp', 'nomorwa', 'nohp', 'hp', 'telepon', 'phone');
      const parentName = pickVal(r, 'namawali', 'wali', 'orangtua', 'namaortu', 'parentname');
      const homeroomTeacher = pickVal(r, 'walikelas', 'homeroomteacher');
      const homeroomPhone = pickVal(r, 'wawalikelas', 'nowawalikelas', 'homeroomphone');
      const activeStr = pickVal(r, 'aktif', 'active', 'status').toLowerCase();
      const active = !(activeStr === 'tidak' || activeStr === 'false' || activeStr === '0' || activeStr === 'nonaktif');
      const fileClass = pickVal(r, 'kelas', 'rombel', 'unitkelas', 'unit', 'class', 'classname');

      if (isWali) {
        const personType: PersonRecord['type'] = isStaffScope
          ? assignedClass === 'Staf TU / Tendik'
            ? 'tendik'
            : 'guru'
          : 'siswa';
        const lockedClass = isStaffScope ? assignedClass : assignedClass;
        if (!store.changeRequests) store.changeRequests = [];
        const alreadyPending = store.changeRequests.some(
          (cr) => cr.status === 'Menunggu' && cr.action === 'add' && cr.proposedData?.code === code
        );
        if (alreadyPending) {
          skipped++;
          continue;
        }
        const existingPerson = store.people.find((p) => p.code === code);
        if (existingPerson && existingPerson.className.toLowerCase() !== lockedClass.toLowerCase()) {
          skipped++;
          continue;
        }
        const entry: DataChangeRequest = {
          id: `cr-${crypto.randomBytes(4).toString('hex')}`,
          action: existingPerson ? 'update' : 'add',
          status: 'Menunggu',
          requestedByUserId: session.userId,
          requestedByName: session.name,
          requestedByRole: 'wali_kelas',
          assignedClass: lockedClass,
          targetPersonId: existingPerson?.id,
          targetName: existingPerson?.name ?? name,
          targetCode: existingPerson?.code ?? code,
          targetClass: existingPerson?.className ?? lockedClass,
          ...(existingPerson
            ? {
                beforeSnapshot: {
                  type: existingPerson.type,
                  code: existingPerson.code,
                  name: existingPerson.name,
                  gender: existingPerson.gender,
                  className: existingPerson.className,
                  phone: existingPerson.phone,
                  parentName: existingPerson.parentName,
                  homeroomTeacher: existingPerson.homeroomTeacher,
                  homeroomPhone: existingPerson.homeroomPhone,
                  active: existingPerson.active,
                },
              }
            : {}),
          reason: `Impor Excel kelas ${lockedClass} oleh ${session.name}`,
          proposedData: {
            type: personType,
            code,
            name,
            gender,
            className: lockedClass,
            phone,
            parentName,
            homeroomTeacher: homeroomTeacher || session.name,
            homeroomPhone,
            active,
          },
          reviewedBy: '',
          reviewNote: '',
          createdAt: now,
          updatedAt: now,
        };
        store.changeRequests.unshift(entry);
        touchedClasses.add(lockedClass);
        requested++;
      } else {
        const className = fileClass || rawDefaultClass || 'X IPA 1';
        touchedClasses.add(className);
        const existing = store.people.find((p) => p.code === code);
        if (existing) {
          existing.name = name;
          existing.type = 'siswa';
          existing.gender = gender;
          existing.className = className;
          existing.active = active;
          if (phone) existing.phone = phone;
          if (parentName) existing.parentName = parentName;
          if (homeroomTeacher) existing.homeroomTeacher = homeroomTeacher;
          if (homeroomPhone) existing.homeroomPhone = homeroomPhone;
          existing.updatedAt = now;
          updated++;
        } else {
          store.people.push({
            id: `p-s-${crypto.randomBytes(4).toString('hex')}`,
            type: 'siswa',
            code,
            name,
            gender,
            className,
            phone,
            parentName,
            homeroomTeacher,
            homeroomPhone,
            photoUrl: '',
            qrValue: `MABH-S-${code}`,
            active,
            createdAt: now,
            updatedAt: now,
          });
          added++;
        }
      }
    }

    if (added > 0 || updated > 0 || requested > 0) {
      saveStore(store, true);
      if (isWali) {
        broadcastDomainEvent('change_requests_updated', {
          summary: `${requested} pengajuan siswa dari Excel kelas ${assignedClass}`,
        });
      } else {
        broadcastDomainEvent('people_updated', {
          summary: `Impor Excel siswa: ${added} baru, ${updated} diperbarui`,
        });
        scheduleAutoSheetsSync(`Impor Excel siswa (${added} baru, ${updated} diperbarui)`);
      }
    }

    res.json({
      ok: true,
      mode: isWali ? 'change_request' : 'direct',
      sheetName: siswaSheetName,
      added,
      updated,
      requested,
      skipped,
      classes: Array.from(touchedClasses).sort(),
      message: isWali
        ? requested > 0
          ? `${requested} data dari Excel diajukan ke Admin untuk kelas ${assignedClass}${skipped > 0 ? ` (${skipped} dilewati)` : ''}.`
          : 'Tidak ada baris baru untuk diajukan (pastikan NISN dan Nama terisi, dan bukan baris CONTOH).'
        : `Impor siswa selesai: ${added} baru, ${updated} diperbarui${skipped > 0 ? `, ${skipped} dilewati` : ''}.`,
    });
  } catch {
    res.status(400).json({ error: 'Berkas Excel tidak dapat dibaca. Gunakan format .xlsx atau .xls yang valid.' });
  }
});

app.post('/api/excel/import', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const base64 = String(req.body?.base64 ?? '').trim();
  const includeHistory = Boolean(req.body?.includeHistory);
  if (!base64) {
    res.status(400).json({ error: 'Berkas Excel kosong.' });
    return;
  }

  try {
    const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
    const buf = Buffer.from(cleanB64, 'base64');
    const wb = XLSX.read(buf, { type: 'buffer' });
    if (wb.SheetNames.length === 0) {
      res.status(400).json({ error: 'Workbook Excel tidak memiliki sheet.' });
      return;
    }

    const store = loadStore();
    const now = new Date().toISOString();
    let added = 0;
    let updated = 0;
    let attendanceAdded = 0;
    let leavesAdded = 0;
    let totalRows = 0;
    const sheetsRead: string[] = [];

    const upsertPeopleRows = (rows: Array<Record<string, unknown>>, forcedType?: PersonRecord['type']) => {
      for (const r of rows) {
        const code = String(r.NISN ?? r.NIP_NUPTK ?? r.NIP_ID_Staf ?? r.NISN_NIP ?? r.NIP ?? r.code ?? '').trim();
        const name = String(r.Nama ?? r.name ?? '').trim();
        if (!code || !name) continue;
        totalRows++;
        const rawType = r.Tipe ?? r.type ?? '';
        const type: PersonRecord['type'] = forcedType ?? parsePersonType(rawType);
        const gender = String(r.JK ?? r.gender ?? 'L').toUpperCase().startsWith('P') ? 'P' : 'L';
        const className = String(
          r.Kelas ?? r.Unit_Kelas ?? r.Unit_Jabatan ?? r.className ?? getDefaultClassNameForType(type)
        ).trim() || getDefaultClassNameForType(type);
        const phone = String(r.No_WA ?? r.phone ?? '').trim();
        const parentName = String(r.Nama_Wali ?? r.parentName ?? '').trim();
        const homeroomTeacher = String(r.Wali_Kelas ?? r.homeroomTeacher ?? '').trim();
        const homeroomPhone = String(r.WA_Wali_Kelas ?? r.homeroomPhone ?? '').trim();
        const activeStr = String(r.Aktif ?? 'Ya').toLowerCase();
        const active = !(activeStr === 'tidak' || activeStr === 'false' || activeStr === '0');

        const existing = store.people.find((p) => p.code === code);
        if (existing) {
          existing.name = name;
          existing.type = type;
          existing.gender = gender;
          existing.className = className;
          existing.active = active;
          if (phone) existing.phone = phone;
          if (parentName) existing.parentName = parentName;
          if (homeroomTeacher) existing.homeroomTeacher = homeroomTeacher;
          if (homeroomPhone) existing.homeroomPhone = homeroomPhone;
          existing.updatedAt = now;
          updated++;
        } else {
          store.people.push({
            id: `p-${type[0]}-${crypto.randomBytes(4).toString('hex')}`,
            type,
            code,
            name,
            gender,
            className,
            phone,
            parentName,
            homeroomTeacher,
            homeroomPhone,
            photoUrl: '',
            qrValue: String(r.Kode_QR ?? `MABH-${getQrPrefixForType(type)}-${code}`).trim(),
            active,
            createdAt: now,
            updatedAt: now,
          });
          added++;
        }
      }
    };

    const findSheet = (candidates: string[]) =>
      wb.SheetNames.find((n) => candidates.some((c) => n.trim().toLowerCase() === c.toLowerCase()));

    const siswaSheet = findSheet(['Siswa']);
    const guruSheet = findSheet(['Guru']);
    const tendikSheet = findSheet(['Tendik', 'Staf TU', 'Staf_TU']);
    const combinedSheet = findSheet(['Siswa_Guru']);

    if (siswaSheet) {
      sheetsRead.push(siswaSheet);
      upsertPeopleRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[siswaSheet], { defval: '' }), 'siswa');
    }
    if (guruSheet) {
      sheetsRead.push(guruSheet);
      upsertPeopleRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[guruSheet], { defval: '' }), 'guru');
    }
    if (tendikSheet) {
      sheetsRead.push(tendikSheet);
      upsertPeopleRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[tendikSheet], { defval: '' }), 'tendik');
    }
    if (!siswaSheet && !guruSheet && !tendikSheet && combinedSheet) {
      sheetsRead.push(combinedSheet);
      upsertPeopleRows(XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[combinedSheet], { defval: '' }));
    }
    if (!siswaSheet && !guruSheet && !tendikSheet && !combinedSheet) {
      const first = wb.SheetNames[0];
      const firstRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[first], { defval: '' });
      const sampleKeys = firstRows.length > 0 ? Object.keys(firstRows[0]).map((k) => k.trim().toLowerCase()) : [];
      const looksLikeAttendance =
        sampleKeys.includes('tanggal') &&
        (sampleKeys.includes('status') || sampleKeys.includes('jam_masuk') || sampleKeys.includes('sesi_jam'));
      const looksLikeLeaves =
        sampleKeys.includes('mulai') && sampleKeys.includes('jenis') && sampleKeys.includes('alasan');

      if (looksLikeAttendance) {
        sheetsRead.push(first);
        const parsedAtt = parseAttendanceRowsFromSheet(firstRows, store.people, req.session!.name);
        const mergedAtt = mergeAttendanceRecords(store.attendance, parsedAtt);
        store.attendance = mergedAtt.merged;
        attendanceAdded += mergedAtt.added;
        totalRows += mergedAtt.added + mergedAtt.updated;
      } else if (looksLikeLeaves) {
        sheetsRead.push(first);
        const parsedLv = parseLeaveRowsFromSheet(firstRows, store.people);
        const mergedLv = mergeLeaveRecords(store.leaves, parsedLv);
        store.leaves = mergedLv.merged;
        leavesAdded += mergedLv.added;
        totalRows += mergedLv.added + mergedLv.updated;
      } else {
        sheetsRead.push(first);
        upsertPeopleRows(firstRows);
      }
    }

    if (includeHistory) {
      const attSheet = findSheet(['Absensi', 'Rekap_Absensi']);
      if (attSheet) {
        sheetsRead.push(attSheet);
        const attRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[attSheet], { defval: '' });
        const parsedAtt = parseAttendanceRowsFromSheet(attRows, store.people, req.session!.name);
        const mergedAtt = mergeAttendanceRecords(store.attendance, parsedAtt);
        store.attendance = mergedAtt.merged;
        attendanceAdded += mergedAtt.added;
        totalRows += mergedAtt.added + mergedAtt.updated;
      }

      const leaveSheet = findSheet(['Izin_Sakit']);
      if (leaveSheet) {
        sheetsRead.push(leaveSheet);
        const leaveRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[leaveSheet], { defval: '' });
        const parsedLv = parseLeaveRowsFromSheet(leaveRows, store.people);
        const mergedLv = mergeLeaveRecords(store.leaves, parsedLv);
        store.leaves = mergedLv.merged;
        leavesAdded += mergedLv.added;
        totalRows += mergedLv.added + mergedLv.updated;
      }
    }

    let usersAdded = 0;
    let usersUpdated = 0;
    let createdUserCredentials: CreatedUserCredential[] = [];
    const usersSheet = findSheet(['Pengguna', 'Users', 'Akun']);
    if (usersSheet) {
      sheetsRead.push(usersSheet);
      const userRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[usersSheet], { defval: '' });
      const userRes = upsertUsersFromRows(store, userRows, loadSettings().schoolName);
      usersAdded = userRes.added;
      usersUpdated = userRes.updated;
      createdUserCredentials = userRes.createdCredentials;
      totalRows += userRes.added + userRes.updated;
    }

    saveStore(store, true);
    broadcastDomainEvent('people_updated', {
      summary: `Impor Excel/CSV: ${added} baru, ${updated} diperbarui${usersAdded + usersUpdated > 0 ? `, ${usersAdded + usersUpdated} pengguna` : ''}${attendanceAdded + leavesAdded > 0 ? `, ${attendanceAdded} absensi, ${leavesAdded} izin` : ''}`,
    });
    if (attendanceAdded > 0) {
      broadcastDomainEvent('attendance_updated', {
        summary: `Impor riwayat absensi: +${attendanceAdded} baris baru`,
      });
    }
    if (usersAdded > 0 || usersUpdated > 0) {
      broadcastDomainEvent('users_updated', {
        summary: `Impor pengguna Excel/CSV: ${usersAdded} baru, ${usersUpdated} diperbarui`,
      });
    }
    scheduleAutoSheetsSync('Impor Excel/CSV');
    res.json({
      added,
      updated,
      usersAdded,
      usersUpdated,
      createdUserCredentials,
      attendanceAdded,
      leavesAdded,
      totalRows,
      sheetsRead,
    });
  } catch {
    res.status(400).json({ error: 'Berkas tidak dapat dibaca. Gunakan format Excel (.xlsx / .xls) atau CSV (.csv) yang valid.' });
  }
});

interface ReadOnlyPullOutcome {
  ok: boolean;
  skipped?: boolean;
  message: string;
  hint?: string;
  spreadsheetName?: string;
  summary?: SheetsLastPullSummary;
  applied?: {
    peopleAdded: number;
    peopleUpdated: number;
    usersAdded: number;
    usersUpdated: number;
    attendanceAdded: number;
    attendanceUpdated: number;
    leavesAdded: number;
    leavesUpdated: number;
    settingsKeys: number;
  };
  settings: ReturnType<typeof sanitizeSettingsForClient>;
}

async function performReadOnlySheetPull(
  reason: string,
  opts?: { recordStatus?: boolean; scopeOverride?: SheetsPullScopes }
): Promise<ReadOnlyPullOutcome> {
  const curSettings = loadSettings();
  if (livePullInFlight) {
    return {
      ok: true,
      skipped: true,
      message: 'Penarikan data Read-Only sebelumnya masih berjalan.',
      settings: sanitizeSettingsForClient(curSettings),
    };
  }

  const webhookUrl = String(curSettings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    const msg = diag.error || 'URL Web App Google Apps Script belum siap.';
    if (opts?.recordStatus) {
      const saved = saveSheetsStatus({
        sheetsLastPullAt: new Date().toISOString(),
        sheetsLastPullOk: false,
        sheetsLastPullMessage: msg,
      });
      broadcastSettingsUpdated();
      return { ok: false, message: msg, hint: diag.hint, settings: sanitizeSettingsForClient(saved) };
    }
    return { ok: false, message: msg, hint: diag.hint, settings: sanitizeSettingsForClient(curSettings) };
  }

  const scopes = opts?.scopeOverride
    ? sanitizeSheetsPullScopes(opts.scopeOverride)
    : sanitizeSheetsPullScopes(curSettings.sheetsPullScopes ?? createDefaultSheetsPullScopes());

  livePullInFlight = true;
  try {
    const result = await fetchAppsScriptJson(
      webhookUrl,
      {
        action: 'pull_master',
        readOnly: true,
        requestedBy: reason,
        ...(curSettings.sheetsSecret ? { secret: curSettings.sheetsSecret } : {}),
      },
      25000
    );
    const now = new Date().toISOString();

    if (!result.ok) {
      const msg = result.error || 'Gagal menarik data referensi dari Google Spreadsheet.';
      if (opts?.recordStatus) {
        const saved = saveSheetsStatus({
          sheetsLastPullAt: now,
          sheetsLastPullOk: false,
          sheetsLastPullMessage: msg,
        });
        broadcastSettingsUpdated();
        return { ok: false, message: msg, hint: result.hint, settings: sanitizeSettingsForClient(saved) };
      }
      return { ok: false, message: msg, hint: result.hint, settings: sanitizeSettingsForClient(curSettings) };
    }

    const storeNow = loadStore();
    const spreadsheetName =
      typeof result.data?.spreadsheetName === 'string' ? result.data.spreadsheetName : 'Google Spreadsheet';
    const siswaRows = Array.isArray(result.data?.siswa) ? (result.data!.siswa as Array<Record<string, unknown>>) : [];
    const guruRows = Array.isArray(result.data?.guru) ? (result.data!.guru as Array<Record<string, unknown>>) : [];
    const tendikRows = Array.isArray(result.data?.tendik) ? (result.data!.tendik as Array<Record<string, unknown>>) : [];
    const penggunaRows = Array.isArray(result.data?.pengguna) ? (result.data!.pengguna as Array<Record<string, unknown>>) : [];
    const pengaturanRows = Array.isArray(result.data?.pengaturan) ? (result.data!.pengaturan as Array<Record<string, unknown>>) : [];
    const absensiRows = Array.isArray(result.data?.absensi) ? (result.data!.absensi as Array<Record<string, unknown>>) : [];
    const izinRows = Array.isArray(result.data?.izinSakit) ? (result.data!.izinSakit as Array<Record<string, unknown>>) : [];

    const summary: SheetsLastPullSummary = {
      siswa: scopes.siswa ? siswaRows.length : 0,
      guru: scopes.guru ? guruRows.length : 0,
      tendik: scopes.tendik ? tendikRows.length : 0,
      absensi: scopes.absensi ? absensiRows.length : 0,
      izinSakit: scopes.izinSakit ? izinRows.length : 0,
      pengguna: scopes.pengguna ? penggunaRows.length : 0,
      pengaturan: scopes.pengaturan ? pengaturanRows.length : 0,
    };

    let peopleAdded = 0;
    let peopleUpdated = 0;
    const toRecover = (rows: Array<Record<string, unknown>>, forcedType: PersonRecord['type']): PersonRecord[] => {
      const out: PersonRecord[] = [];
      for (const r of rows) {
        const code = String(r.NISN ?? r.NIP_NUPTK ?? r.NIP_ID_Staf ?? r.NISN_NIP ?? r.code ?? '').trim();
        const name = String(r.Nama ?? r.name ?? '').trim();
        if (!code || !name) continue;
        const gender = String(r.JK ?? 'L').toUpperCase().startsWith('P') ? 'P' : 'L';
        const className =
          String(r.Kelas ?? r.Unit_Kelas ?? r.Unit_Jabatan ?? getDefaultClassNameForType(forcedType)).trim() ||
          getDefaultClassNameForType(forcedType);
        const rawUpdated = String(r.Diperbarui ?? r.updatedAt ?? '').trim();
        const parsedTs = rawUpdated
          ? Date.parse(
              rawUpdated.replace(/\s*WIB$/i, '').replace(' ', 'T') +
                (/(?:Z|[+-]\d{2}:\d{2})$/i.test(rawUpdated) ? '' : '+07:00')
            )
          : NaN;
        const updatedAt = Number.isFinite(parsedTs) ? new Date(parsedTs).toISOString() : now;
        const activeRaw = String(r.Aktif ?? 'Ya').trim().toLowerCase();
        const active = !(activeRaw === 'tidak' || activeRaw === 'false' || activeRaw === '0' || activeRaw === 'nonaktif');
        out.push({
          id: `p-${forcedType[0]}-${crypto.randomBytes(4).toString('hex')}`,
          type: forcedType,
          code,
          name,
          gender,
          className,
          phone: String(r.No_WA ?? '').trim(),
          parentName: String(r.Nama_Wali ?? '').trim(),
          homeroomTeacher: String(r.Wali_Kelas ?? '').trim(),
          homeroomPhone: String(r.WA_Wali_Kelas ?? '').trim(),
          subject: String(r.Mapel ?? '').trim(),
          photoUrl: '',
          qrValue: String(r.Kode_QR ?? `MABH-${getQrPrefixForType(forcedType)}-${code}`).trim(),
          active,
          createdAt: now,
          updatedAt,
        });
      }
      return out;
    };

    const incomingPeople: PersonRecord[] = [
      ...(scopes.siswa ? toRecover(siswaRows, 'siswa') : []),
      ...(scopes.guru ? toRecover(guruRows, 'guru') : []),
      ...(scopes.tendik ? toRecover(tendikRows, 'tendik') : []),
    ];
    if (incomingPeople.length > 0) {
      const mergedP = mergePeopleRecords(storeNow.people, incomingPeople);
      storeNow.people = mergedP.merged;
      peopleAdded = mergedP.added;
      peopleUpdated = mergedP.updated + mergedP.mergedDuplicates;
    }

    let usersAdded = 0;
    let usersUpdated = 0;
    if (scopes.pengguna && penggunaRows.length > 0) {
      const uRes = upsertUsersFromRows(storeNow, penggunaRows, curSettings.schoolName);
      usersAdded = uRes.added;
      usersUpdated = uRes.updated;
    }

    let attendanceAdded = 0;
    let attendanceUpdated = 0;
    if (scopes.absensi && absensiRows.length > 0) {
      const parsedAtt = parseAttendanceRowsFromSheet(absensiRows, storeNow.people);
      const mergedAtt = mergeAttendanceRecords(storeNow.attendance, parsedAtt);
      storeNow.attendance = mergedAtt.merged;
      attendanceAdded = mergedAtt.added;
      attendanceUpdated = mergedAtt.updated;
    }

    let leavesAdded = 0;
    let leavesUpdated = 0;
    if (scopes.izinSakit && izinRows.length > 0) {
      const parsedLv = parseLeaveRowsFromSheet(izinRows, storeNow.people);
      const mergedLv = mergeLeaveRecords(storeNow.leaves, parsedLv);
      storeNow.leaves = mergedLv.merged;
      leavesAdded = mergedLv.added;
      leavesUpdated = mergedLv.updated;
    }

    const usersChanged = usersAdded > 0 || usersUpdated > 0;
    if (
      peopleAdded > 0 ||
      peopleUpdated > 0 ||
      usersChanged ||
      attendanceAdded > 0 ||
      attendanceUpdated > 0 ||
      leavesAdded > 0 ||
      leavesUpdated > 0
    ) {
      saveStore(storeNow, true);
      if (peopleAdded > 0 || peopleUpdated > 0) {
        broadcastDomainEvent('people_updated', {
          summary: `Read-Only Sync dari Spreadsheet: ${peopleAdded} baru, ${peopleUpdated} diperbarui.`,
        });
      }
      if (usersChanged) {
        broadcastDomainEvent('users_updated', {
          summary: `Read-Only Sync akun pengguna: +${usersAdded} baru, ${usersUpdated} diperbarui.`,
        });
      }
      if (attendanceAdded > 0 || attendanceUpdated > 0 || leavesAdded > 0 || leavesUpdated > 0) {
        broadcastDomainEvent('attendance_updated', {
          summary: `Read-Only Sync riwayat: +${attendanceAdded} absensi, +${leavesAdded} izin.`,
        });
      }
    }

    let settingsKeys = 0;
    if (scopes.pengaturan && pengaturanRows.length > 0) {
      const parsed = parseSettingsFromSheetRows(pengaturanRows);
      if (parsed.appliedKeys.length > 0) {
        settingsKeys = parsed.appliedKeys.length;
        updateSettings(parsed.patch);
      }
    }

    const spreadsheetUrl =
      typeof result.data?.spreadsheetUrl === 'string' && isValidSafeHttpUrl(result.data.spreadsheetUrl)
        ? result.data.spreadsheetUrl
        : undefined;
    const msg = `Read-Only Sync berhasil dari "${spreadsheetName}" (Siswa ${summary.siswa}, Guru ${summary.guru}, Tendik ${summary.tendik}, Absensi ${summary.absensi} · +${peopleAdded}/${peopleUpdated} direktori, +${attendanceAdded} absensi).`;

    const saved = saveSheetsStatus({
      ...(spreadsheetUrl ? { sheetsSpreadsheetUrl: spreadsheetUrl } : {}),
      sheetsLastPullAt: now,
      sheetsLastPullOk: true,
      sheetsLastPullMessage: msg,
      sheetsLastPullSummary: summary,
    });
    broadcastSettingsUpdated();

    return {
      ok: true,
      message: msg,
      spreadsheetName,
      summary,
      applied: {
        peopleAdded,
        peopleUpdated,
        usersAdded,
        usersUpdated,
        attendanceAdded,
        attendanceUpdated,
        leavesAdded,
        leavesUpdated,
        settingsKeys,
      },
      settings: sanitizeSettingsForClient(saved),
    };
  } finally {
    livePullInFlight = false;
  }
}

function restartLiveSheetsPullTimer(): void {
  if (livePullTimer) {
    clearInterval(livePullTimer);
    livePullTimer = null;
  }
  const cur = loadSettings();
  if (!cur.sheetsLivePullEnabled || !cur.appsScriptWebhookUrl) return;
  if (!diagnoseAppsScriptUrl(cur.appsScriptWebhookUrl).ok) return;
  const intervalMs = sanitizeSheetsLivePullIntervalSec(cur.sheetsLivePullIntervalSec) * 1000;
  livePullTimer = setInterval(() => {
    void performReadOnlySheetPull('Live Sync Real-Time', { recordStatus: true }).catch((err) => {
      console.error('Live Read-Only Sheet Sync error:', err instanceof Error ? err.message : err);
    });
  }, intervalMs);
  livePullTimer.unref?.();
}

app.get('/api/sheets/apps-script-code', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
  const readOnly =
    modeParam === 'read_only'
      ? true
      : modeParam === 'append_only'
        ? false
        : isReadOnlySheetSync(settings);
  const pfParam = typeof req.query.protectFormat === 'string' ? req.query.protectFormat.trim().toLowerCase() : '';
  const protectFormat =
    pfParam === 'false' || pfParam === '0'
      ? false
      : pfParam === 'true' || pfParam === '1'
        ? true
        : settings.sheetsProtectFormat !== false;
  const code = buildAppsScriptTemplateCode(Boolean(settings.sheetsSecret), { readOnly, protectFormat });
  res.json({
    code,
    manifestJson: APPS_SCRIPT_MANIFEST_JSON,
    scriptVersion: APPS_SCRIPT_VERSION,
    hasSecret: Boolean(settings.sheetsSecret),
    readOnly,
    protectFormat,
  });
});

app.post('/api/sheets/live-config', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const webhookUrl = typeof body.appsScriptWebhookUrl === 'string' ? body.appsScriptWebhookUrl.trim() : undefined;
  const spreadsheetUrl = typeof body.sheetsSpreadsheetUrl === 'string' ? body.sheetsSpreadsheetUrl.trim() : undefined;

  if (webhookUrl) {
    const diag = diagnoseAppsScriptUrl(webhookUrl);
    if (!diag.ok) {
      res.status(400).json({ ok: false, error: diag.error || 'URL Web App Apps Script tidak valid.', hint: diag.hint });
      return;
    }
  }
  if (spreadsheetUrl && !isValidSafeHttpUrl(spreadsheetUrl)) {
    res.status(400).json({ ok: false, error: 'Tautan Google Spreadsheet harus berupa HTTP/HTTPS yang valid.' });
    return;
  }

  let explicitSheetsSecret: string | null = null;
  if (body.clearSheetsSecret === true) {
    explicitSheetsSecret = '';
  } else if (typeof body.newSheetsSecret === 'string' && body.newSheetsSecret.trim().length > 0) {
    explicitSheetsSecret = body.newSheetsSecret.trim();
  }

  const nextMode = sanitizeSheetsSyncMode(body.sheetsSyncMode ?? loadSettings().sheetsSyncMode);
  const nextProtectFormat = body.sheetsProtectFormat === undefined
    ? loadSettings().sheetsProtectFormat !== false
    : Boolean(body.sheetsProtectFormat);
  const nextLivePullEnabled = Boolean(body.sheetsLivePullEnabled);
  const nextInterval = sanitizeSheetsLivePullIntervalSec(body.sheetsLivePullIntervalSec);
  const nextScopes = sanitizeSheetsPullScopes(body.sheetsPullScopes);

  const patch: Record<string, unknown> = {
    sheetsSyncMode: nextMode,
    sheetsProtectFormat: nextProtectFormat,
    sheetsLivePullEnabled: nextLivePullEnabled,
    sheetsLivePullIntervalSec: nextInterval,
    sheetsPullScopes: nextScopes,
    sheetsAutoSync: nextMode === 'read_only' ? false : Boolean(body.sheetsAutoSync),
    ...(webhookUrl !== undefined ? { appsScriptWebhookUrl: webhookUrl } : {}),
    ...(spreadsheetUrl !== undefined ? { sheetsSpreadsheetUrl: spreadsheetUrl } : {}),
  };

  const saved = updateSettings(patch, null, explicitSheetsSecret);
  restartLiveSheetsPullTimer();
  broadcastSettingsUpdated();

  res.json({
    ok: true,
    message:
      nextMode === 'read_only'
        ? `Konfigurasi tersimpan — Mode Read-Only aktif${nextLivePullEnabled ? `, Live Sync tiap ${nextInterval} detik` : ' (tarik manual)'}.`
        : `Konfigurasi tersimpan — Mode Append-Only aktif${nextLivePullEnabled ? `, Live Pull tiap ${nextInterval} detik` : ''}.`,
    settings: sanitizeSettingsForClient(saved),
  });
});

app.post('/api/sheets/live-pull-now', requireRole('admin', 'petugas'), async (_req: AuthenticatedRequest, res: Response) => {
  const outcome = await performReadOnlySheetPull('Tarik Live Manual', { recordStatus: true });
  res.json(outcome);
});

app.post('/api/sheets/test', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(req.body?.url ?? settings.appsScriptWebhookUrl ?? '').trim();
  const saveUrl = req.body?.saveUrl === true;

  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    const saved = saveSheetsStatus({
      sheetsLastTestAt: new Date().toISOString(),
      sheetsLastTestOk: false,
      sheetsLastTestMessage: diag.error || 'URL Web App tidak valid.',
    });
    broadcastSettingsUpdated();
    res.status(400).json({
      ok: false,
      message: diag.error || 'URL Web App tidak valid.',
      hint: diag.hint,
      settings: sanitizeSettingsForClient(saved),
    });
    return;
  }

  const pingBody: Record<string, unknown> = {
    action: 'ping',
    requestedBy: req.session!.name,
    requestedAt: new Date().toISOString(),
    schoolName: settings.schoolName,
    ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
  };

  const result = await fetchAppsScriptJson(webhookUrl, pingBody, 15000);
  const now = new Date().toISOString();

  if (!result.ok) {
    const msg = result.error || 'Tes koneksi Google Spreadsheet gagal.';
    const saved = saveSheetsStatus({
      sheetsLastTestAt: now,
      sheetsLastTestOk: false,
      sheetsLastTestMessage: msg,
    });
    broadcastSettingsUpdated();
    res.json({
      ok: false,
      latencyMs: result.latencyMs,
      message: msg,
      hint: result.hint,
      settings: sanitizeSettingsForClient(saved),
    });
    return;
  }

  const spreadsheetName =
    typeof result.data?.spreadsheetName === 'string' ? result.data.spreadsheetName : 'Google Spreadsheet';
  const spreadsheetUrl =
    typeof result.data?.spreadsheetUrl === 'string' && isValidSafeHttpUrl(result.data.spreadsheetUrl)
      ? result.data.spreadsheetUrl
      : undefined;
  const sheetNames = Array.isArray(result.data?.sheetNames)
    ? result.data!.sheetNames.filter((s): s is string => typeof s === 'string')
    : [];

  const scriptVersion = typeof result.data?.scriptVersion === 'string' ? result.data.scriptVersion : '';
  const isLegacyScript = scriptVersion !== APPS_SCRIPT_VERSION;
  const readOnlyScript = result.data?.readOnly === true;
  const protectFormatScript = result.data?.protectFormat === true;
  const scheduleTabPresent =
    typeof result.data?.scheduleTabPresent === 'boolean'
      ? result.data.scheduleTabPresent
      : sheetNames.some((n) => n.trim().toLowerCase() === 'jadwal_guru');

  const baseMsg = `Terhubung ke "${spreadsheetName}" (${result.latencyMs} ms · ${sheetNames.length} tab terdeteksi).`;
  const msg = isLegacyScript
    ? `${baseMsg} Versi skrip lama terdeteksi — perbarui Code.gs & otorisasi Drive jika memakai arsip Drive atau tabel jadwal guru.`
    : `${baseMsg} Skrip terbaru (${scriptVersion}) aktif.`;
  const permissionHint = isLegacyScript
    ? 'Deployment Anda aktif, tetapi masih memakai Code.gs lama (tanpa helper otorisasi Drive & sinkron tabel Jadwal_Guru terbaru). Salin Code.gs & appsscript.json terbaru, jalankan otorisasiIzinDriveDanSheets() sekali, lalu Deploy → Kelola deployment → Edit → Versi baru.'
    : undefined;

  const saved = saveSheetsStatus({
    ...(saveUrl ? { appsScriptWebhookUrl: webhookUrl } : {}),
    ...(spreadsheetUrl ? { sheetsSpreadsheetUrl: spreadsheetUrl } : {}),
    sheetsLastTestAt: now,
    sheetsLastTestOk: true,
    sheetsLastTestMessage: msg,
  });
  broadcastSettingsUpdated();

  res.json({
    ok: true,
    latencyMs: result.latencyMs,
    spreadsheetName,
    spreadsheetUrl,
    sheetNames,
    scriptVersion: scriptVersion || 'lama',
    latestScriptVersion: APPS_SCRIPT_VERSION,
    isLegacyScript,
    readOnlyScript,
    protectFormatScript,
    scheduleTabPresent,
    hint: permissionHint,
    message: msg,
    settings: sanitizeSettingsForClient(saved),
  });
});

app.post('/api/sheets/sync-all', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const overrideUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : undefined;
  const saveUrl = req.body?.saveUrl === true;
  const outcome = await runFullSheetsSync(
    req.session!.name,
    'Kirim Semua Data Manual',
    overrideUrl,
    saveUrl
  );
  res.json(outcome);
});

app.post('/api/sheets/sync-two-way', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const mode = sanitizeSheetsSyncMode(settings.sheetsSyncMode);
  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();

  if (!webhookUrl) {
    res.status(400).json({
      ok: false,
      message: 'URL Web App Google Apps Script belum diatur.',
      hint: 'Buka menu Excel & Sheets lalu tempel URL deployment berakhiran /exec.',
    });
    return;
  }

  // Step 1: Safe Read-Only pull from Google Spreadsheet first
  const pullOutcome = await performReadOnlySheetPull('Sinkron Dua Arah (Tarik)', {
    recordStatus: true,
  });

  if (mode === 'read_only') {
    res.json({
      ok: pullOutcome.ok,
      mode,
      pulled: pullOutcome,
      pushed: null,
      blockedWriteByReadOnly: true,
      message: pullOutcome.ok
        ? 'Tahap tarik selesai. Tahap kirim dilewati karena mode masih Read-Only (database luar terlindungi penuh).'
        : pullOutcome.message,
      hint: 'Untuk mengaktifkan sinkronisasi dua arah otomatis ke semua tab, perbarui Code.gs terbaru lalu ubah mode menjadi "Dua Arah (Two-Way)" di menu Excel & Sheets.',
    });
    return;
  }

  // Step 2: Safe append-only/upsert push to Google Spreadsheet
  const pushOutcome = await runFullSheetsSync(
    req.session!.name,
    'Sinkron Dua Arah (Kirim)',
    webhookUrl,
    false
  );

  appendAuditLog({
    category: 'sync',
    action: 'Sinkronisasi dua arah Google Spreadsheet',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'system',
    targetName: 'Google Spreadsheet',
    detail: `Tarik: ${pullOutcome.ok ? 'OK' : 'Gagal'} · Kirim: ${pushOutcome.ok ? 'OK' : 'Gagal'}`,
    status: pullOutcome.ok && pushOutcome.ok ? 'ok' : 'warning',
    ip: req.ip,
  });

  res.json({
    ok: pullOutcome.ok && pushOutcome.ok,
    mode,
    pulled: pullOutcome,
    pushed: pushOutcome,
    blockedWriteByReadOnly: false,
    message:
      pullOutcome.ok && pushOutcome.ok
        ? 'Sinkronisasi dua arah selesai: data terbaru berhasil ditarik & dikirim ke Google Spreadsheet.'
        : `Sinkronisasi sebagian selesai — Tarik: ${pullOutcome.ok ? 'OK' : 'Gagal'}, Kirim: ${pushOutcome.ok ? 'OK' : 'Gagal'}.`,
  });
});

// Backwards-compatible alias forwarding to full sync
app.post('/api/sheets/push-webhook', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const overrideUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : undefined;
  const outcome = await runFullSheetsSync(req.session!.name, 'Sinkronisasi Penuh', overrideUrl, false);
  res.json(outcome);
});

async function runDailyDriveArchive(
  date: string,
  triggeredBy: string,
  overrideFolderName?: string
): Promise<{
  ok: boolean;
  message: string;
  hint?: string;
  entry?: DailyDriveArchiveEntry;
  folderUrl?: string;
  spreadsheetUrl?: string;
  jsonBackupUrl?: string;
  archives?: DailyDriveArchiveEntry[];
  settings?: ReturnType<typeof sanitizeSettingsForClient>;
}> {
  const settings = loadSettings();
  if (isReadOnlySheetSync(settings)) {
    return {
      ok: false,
      message: 'Mode Read-Only Sheet Sync aktif: arsip tulis ke Google Drive/Spreadsheet diblokir agar lembar kerja eksternal tidak berubah.',
      hint: 'Ubah mode proteksi ke Append-Only bila Anda ingin mengaktifkan pembuatan arsip Drive.',
    };
  }
  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    return { ok: false, message: diag.error || 'URL Web App Apps Script belum siap.', hint: diag.hint };
  }

  const store = loadStore();
  const archivePayload = buildDailyDriveArchivePayload(store, settings, date, triggeredBy, overrideFolderName);
  const bodyObj: Record<string, unknown> = {
    ...archivePayload,
    ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
  };

  const result = await fetchAppsScriptJson(webhookUrl, bodyObj, 45000);
  if (!result.ok) {
    return {
      ok: false,
      message: result.error || 'Gagal membuat spreadsheet rekap harian di Google Drive.',
      hint: result.hint,
    };
  }

  const d = result.data ?? {};
  const entryRow = (d.entry ?? {}) as Record<string, unknown>;
  const folderUrl = typeof d.folderUrl === 'string' && isValidSafeHttpUrl(d.folderUrl) ? d.folderUrl : '';
  const spreadsheetUrl =
    typeof d.spreadsheetUrl === 'string' && isValidSafeHttpUrl(d.spreadsheetUrl) ? d.spreadsheetUrl : '';
  const jsonBackupUrl =
    typeof d.jsonBackupUrl === 'string' && isValidSafeHttpUrl(d.jsonBackupUrl) ? d.jsonBackupUrl : '';

  if (!spreadsheetUrl) {
    return {
      ok: false,
      message: 'Apps Script versi lama terdeteksi (belum mendukung archive_daily_drive).',
      hint: 'Salin ulang Code.gs terbaru dari tab Skrip Apps Script, lalu Deploy → Kelola deployment → Edit → Versi baru.',
    };
  }

  const entry: DailyDriveArchiveEntry = {
    date: archivePayload.date,
    fileName: String(d.fileName ?? archivePayload.fileName),
    spreadsheetUrl,
    folderUrl,
    statusLabel: String(entryRow.Status_Hari ?? archivePayload.meta.dayStatus),
    effectivePresent: Number(entryRow.Hadir_Efektif ?? archivePayload.summary.hadirEfektif) || 0,
    hadir: Number(entryRow.Hadir ?? archivePayload.summary.hadir) || 0,
    terlambat: Number(entryRow.Terlambat ?? archivePayload.summary.terlambat) || 0,
    pulang: Number(entryRow.Pulang ?? archivePayload.summary.pulang) || 0,
    izin: Number(entryRow.Izin_Penuh ?? archivePayload.summary.izin) || 0,
    sakit: Number(entryRow.Sakit_Penuh ?? archivePayload.summary.sakit) || 0,
    izinSesi: Number(entryRow.Izin_Sesi ?? archivePayload.summary.izinSesi) || 0,
    sakitSesi: Number(entryRow.Sakit_Sesi ?? archivePayload.summary.sakitSesi) || 0,
    alphaBelum: Number(entryRow.Belum_Absen ?? archivePayload.summary.belumAbsen) || 0,
    rate: String(entryRow.Persentase_Hadir ?? archivePayload.summary.persentaseHadir),
    settingsCount: Number(entryRow.Total_Pengaturan ?? archivePayload.summary.totalPengaturan) || 0,
    updatedAt: String(d.archivedAt ?? archivePayload.meta.syncedAt),
  };

  const mergedArchives = mergeDriveArchiveEntries(settings.sheetsDailyArchives, [entry]);
  const saved = saveSheetsStatus({
    ...(folderUrl ? { sheetsDriveFolderUrl: folderUrl } : {}),
    sheetsLastArchiveAt: new Date().toISOString(),
    sheetsLastArchiveUrl: spreadsheetUrl,
    sheetsDailyArchives: mergedArchives,
  });
  broadcastSettingsUpdated();

  return {
    ok: true,
    message: `Rekap harian ${archivePayload.date} berhasil disimpan ke Google Drive & tautannya otomatis masuk ke tab Arsip_Harian.`,
    entry,
    folderUrl,
    spreadsheetUrl,
    jsonBackupUrl,
    archives: mergedArchives,
    settings: sanitizeSettingsForClient(saved),
  };
}

app.post('/api/sheets/archive-drive', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const rawDate = String(req.body?.date ?? '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : getTodayDateString(new Date(), settings.timeZone);
  const folderName = typeof req.body?.folderName === 'string' && req.body.folderName.trim()
    ? req.body.folderName.trim().slice(0, 120)
    : undefined;
  const outcome = await runDailyDriveArchive(date, req.session!.name, folderName);
  res.json(outcome);
});

app.post('/api/sheets/pull-archives', requireRole('admin'), async (_req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, message: diag.error || 'URL Web App belum siap.', hint: diag.hint });
    return;
  }
  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_daily_archives',
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    20000
  );
  if (!result.ok) {
    res.json({ ok: false, message: result.error || 'Gagal memuat daftar arsip harian.', hint: result.hint });
    return;
  }

  const rawRows = Array.isArray(result.data?.archives)
    ? (result.data!.archives as Array<Record<string, unknown>>)
    : [];
  const parsed: DailyDriveArchiveEntry[] = rawRows
    .map((r) => ({
      date: String(r.Tanggal ?? '').trim(),
      fileName: String(r.Nama_File ?? '').trim(),
      spreadsheetUrl: String(r.Tautan_Spreadsheet ?? '').trim(),
      folderUrl: String(r.Tautan_Folder_Drive ?? '').trim(),
      statusLabel: String(r.Status_Hari ?? '').trim(),
      effectivePresent: Number(r.Hadir_Efektif ?? 0) || 0,
      hadir: Number(r.Hadir ?? 0) || 0,
      terlambat: Number(r.Terlambat ?? 0) || 0,
      pulang: Number(r.Pulang ?? 0) || 0,
      izin: Number(r.Izin_Penuh ?? 0) || 0,
      sakit: Number(r.Sakit_Penuh ?? 0) || 0,
      izinSesi: Number(r.Izin_Sesi ?? 0) || 0,
      sakitSesi: Number(r.Sakit_Sesi ?? 0) || 0,
      alphaBelum: Number(r.Belum_Absen ?? 0) || 0,
      rate: String(r.Persentase_Hadir ?? '0%'),
      settingsCount: Number(r.Total_Pengaturan ?? 0) || 0,
      updatedAt: String(r.Diperbarui ?? '').trim(),
    }))
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date));

  const merged = mergeDriveArchiveEntries(settings.sheetsDailyArchives, parsed);
  const firstFolderUrl = merged.find((a) => a.folderUrl && isValidSafeHttpUrl(a.folderUrl))?.folderUrl;
  const saved = saveSheetsStatus({
    ...(firstFolderUrl ? { sheetsDriveFolderUrl: firstFolderUrl } : {}),
    sheetsDailyArchives: merged,
  });
  broadcastSettingsUpdated();

  res.json({
    ok: true,
    archives: merged,
    folderUrl: saved.sheetsDriveFolderUrl ?? '',
    settings: sanitizeSettingsForClient(saved),
  });
});

app.post('/api/sheets/pull-master', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(req.body?.url ?? settings.appsScriptWebhookUrl ?? '').trim();
  const importToDirectory = Boolean(req.body?.importToDirectory);
  const importUsers = Boolean(req.body?.importUsers);
  const importSettings = Boolean(req.body?.importSettings);
  const importHistory = Boolean(req.body?.importHistory);

  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, error: diag.error, hint: diag.hint });
    return;
  }

  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_master',
      requestedBy: req.session!.name,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    25000
  );

  if (!result.ok) {
    res.json({ ok: false, error: result.error, hint: result.hint });
    return;
  }

  const siswaRows = Array.isArray(result.data?.siswa) ? (result.data!.siswa as Array<Record<string, unknown>>) : [];
  const guruRows = Array.isArray(result.data?.guru) ? (result.data!.guru as Array<Record<string, unknown>>) : [];
  const tendikRows = Array.isArray(result.data?.tendik) ? (result.data!.tendik as Array<Record<string, unknown>>) : [];
  const penggunaRows = Array.isArray(result.data?.pengguna) ? (result.data!.pengguna as Array<Record<string, unknown>>) : [];
  const pengaturanRows = Array.isArray(result.data?.pengaturan) ? (result.data!.pengaturan as Array<Record<string, unknown>>) : [];
  const absensiRows = Array.isArray(result.data?.absensi) ? (result.data!.absensi as Array<Record<string, unknown>>) : [];
  const izinRows = Array.isArray(result.data?.izinSakit) ? (result.data!.izinSakit as Array<Record<string, unknown>>) : [];

  let added = 0;
  let updated = 0;
  let usersAdded = 0;
  let usersUpdated = 0;
  let attendanceAdded = 0;
  let attendanceUpdated = 0;
  let leavesAdded = 0;
  let leavesUpdated = 0;
  let createdUserCredentials: CreatedUserCredential[] = [];
  let settingsAppliedKeys: string[] = [];

  if (importToDirectory || importUsers || importHistory) {
    const store = loadStore();
    const now = new Date().toISOString();
    if (importToDirectory) {
      const toPersonRecords = (rows: Array<Record<string, unknown>>, forcedType: PersonRecord['type']): PersonRecord[] => {
        const out: PersonRecord[] = [];
        for (const r of rows) {
          const code = String(r.NISN ?? r.NIP_NUPTK ?? r.NIP_ID_Staf ?? r.NISN_NIP ?? r.code ?? '').trim();
          const name = String(r.Nama ?? r.name ?? '').trim();
          if (!code || !name) continue;
          const gender = String(r.JK ?? 'L').toUpperCase().startsWith('P') ? 'P' : 'L';
          const className = String(
            r.Kelas ?? r.Unit_Kelas ?? r.Unit_Jabatan ?? getDefaultClassNameForType(forcedType)
          ).trim() || getDefaultClassNameForType(forcedType);
          const rawUpdated = String(r.Diperbarui ?? r.updatedAt ?? '').trim();
          const parsedTs = rawUpdated
            ? Date.parse(
                rawUpdated.replace(/\s*WIB$/i, '').replace(' ', 'T') +
                  (/(?:Z|[+-]\d{2}:\d{2})$/i.test(rawUpdated) ? '' : '+07:00')
              )
            : NaN;
          const updatedAt = Number.isFinite(parsedTs) ? new Date(parsedTs).toISOString() : now;
          const activeRaw = String(r.Aktif ?? 'Ya').trim().toLowerCase();
          const active = !(activeRaw === 'tidak' || activeRaw === 'false' || activeRaw === '0' || activeRaw === 'nonaktif');
          out.push({
            id: `p-${forcedType[0]}-${crypto.randomBytes(4).toString('hex')}`,
            type: forcedType,
            code,
            name,
            gender,
            className,
            phone: String(r.No_WA ?? '').trim(),
            parentName: String(r.Nama_Wali ?? '').trim(),
            homeroomTeacher: String(r.Wali_Kelas ?? '').trim(),
            homeroomPhone: String(r.WA_Wali_Kelas ?? '').trim(),
            subject: String(r.Mapel ?? '').trim(),
            photoUrl: '',
            qrValue: String(r.Kode_QR ?? `MABH-${getQrPrefixForType(forcedType)}-${code}`).trim(),
            active,
            createdAt: now,
            updatedAt,
          });
        }
        return out;
      };
      const incomingPeople = [
        ...toPersonRecords(siswaRows, 'siswa'),
        ...toPersonRecords(guruRows, 'guru'),
        ...toPersonRecords(tendikRows, 'tendik'),
      ];
      const mergedPeople = mergePeopleRecords(store.people, incomingPeople);
      store.people = mergedPeople.merged;
      added = mergedPeople.added;
      updated = mergedPeople.updated + mergedPeople.mergedDuplicates;
    }

    if (importUsers && penggunaRows.length > 0) {
      const userRes = upsertUsersFromRows(store, penggunaRows, settings.schoolName);
      usersAdded = userRes.added;
      usersUpdated = userRes.updated;
      createdUserCredentials = userRes.createdCredentials;
    }

    if (importHistory) {
      if (absensiRows.length > 0) {
        const parsedAtt = parseAttendanceRowsFromSheet(absensiRows, store.people);
        const mergedAtt = mergeAttendanceRecords(store.attendance, parsedAtt);
        store.attendance = mergedAtt.merged;
        attendanceAdded = mergedAtt.added;
        attendanceUpdated = mergedAtt.updated;
      }
      if (izinRows.length > 0) {
        const parsedLv = parseLeaveRowsFromSheet(izinRows, store.people);
        const mergedLv = mergeLeaveRecords(store.leaves, parsedLv);
        store.leaves = mergedLv.merged;
        leavesAdded = mergedLv.added;
        leavesUpdated = mergedLv.updated;
      }
    }

    if (
      added > 0 ||
      updated > 0 ||
      usersAdded > 0 ||
      usersUpdated > 0 ||
      attendanceAdded > 0 ||
      attendanceUpdated > 0 ||
      leavesAdded > 0 ||
      leavesUpdated > 0
    ) {
      saveStore(store, true);
      if (added > 0 || updated > 0) {
        broadcastDomainEvent('people_updated', {
          summary: `Tarik Google Spreadsheet: ${added} baru, ${updated} diperbarui`,
        });
      }
      if (usersAdded > 0 || usersUpdated > 0) {
        broadcastDomainEvent('users_updated', {
          summary: `Tarik pengguna Spreadsheet: ${usersAdded} baru, ${usersUpdated} diperbarui`,
        });
      }
      if (attendanceAdded > 0 || attendanceUpdated > 0) {
        broadcastDomainEvent('attendance_updated', {
          summary: `Pulih riwayat absensi Spreadsheet: +${attendanceAdded} baru, ${attendanceUpdated} diperbarui`,
        });
      }
      if (leavesAdded > 0 || leavesUpdated > 0) {
        broadcastDomainEvent('leaves_updated', {
          summary: `Pulih riwayat izin Spreadsheet: +${leavesAdded} baru, ${leavesUpdated} diperbarui`,
        });
      }
    }
  }

  let updatedSettingsClient: ReturnType<typeof sanitizeSettingsForClient> | undefined;
  if (importSettings && pengaturanRows.length > 0) {
    const parsed = parseSettingsFromSheetRows(pengaturanRows);
    if (parsed.appliedKeys.length > 0) {
      const saved = updateSettings(parsed.patch);
      settingsAppliedKeys = parsed.appliedKeys;
      updatedSettingsClient = sanitizeSettingsForClient(saved);
      broadcastSettingsUpdated();
    }
  }

  const outdatedScript =
    !Array.isArray(result.data?.pengguna) ||
    !Array.isArray(result.data?.pengaturan) ||
    !Array.isArray(result.data?.absensi);

  res.json({
    ok: true,
    outdatedScript,
    spreadsheetName: typeof result.data?.spreadsheetName === 'string' ? result.data.spreadsheetName : 'Google Spreadsheet',
    siswaCount: siswaRows.length,
    guruCount: guruRows.length,
    tendikCount: tendikRows.length,
    penggunaCount: penggunaRows.length,
    pengaturanCount: pengaturanRows.length,
    absensiCount: absensiRows.length,
    izinSakitCount: izinRows.length,
    previewSiswa: siswaRows.slice(0, 12),
    previewGuru: guruRows.slice(0, 8),
    previewTendik: tendikRows.slice(0, 8),
    previewPengguna: penggunaRows.slice(0, 12).map((u) => ({
      Username: String(u.Username ?? u.username ?? ''),
      Nama: String(u.Nama ?? u.name ?? ''),
      Peran: String(u.Peran ?? u.Role ?? ''),
      Kelas_Binaan: String(u.Kelas_Binaan ?? u.Kelas ?? ''),
      No_WA: String(u.No_WA ?? ''),
      Aktif: String(u.Aktif ?? 'Ya'),
    })),
    previewPengaturan: pengaturanRows.slice(0, 16).map((p) => ({
      Kunci: String(p.Kunci ?? p.key ?? ''),
      Nilai: String(p.Nilai ?? p.value ?? ''),
    })),
    added,
    updated,
    usersAdded,
    usersUpdated,
    attendanceAdded,
    attendanceUpdated,
    leavesAdded,
    leavesUpdated,
    createdUserCredentials,
    settingsAppliedKeys,
    ...(updatedSettingsClient ? { settings: updatedSettingsClient } : {}),
  });
});

app.post('/api/sheets/pull-settings', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(req.body?.url ?? settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, error: diag.error, hint: diag.hint });
    return;
  }

  let result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_settings',
      requestedBy: req.session!.name,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    20000
  );

  // Fallback to pull_master if older Apps Script deployment doesn't have pull_settings yet
  if (result.ok && !Array.isArray(result.data?.pengaturan)) {
    result = await fetchAppsScriptJson(
      webhookUrl,
      {
        action: 'pull_master',
        requestedBy: req.session!.name,
        ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
      },
      20000
    );
  }

  if (!result.ok) {
    res.json({ ok: false, error: result.error, hint: result.hint });
    return;
  }

  if (!Array.isArray(result.data?.pengaturan)) {
    res.json({
      ok: false,
      outdatedScript: true,
      error: 'Skrip Google Apps Script di Spreadsheet Anda masih versi lama sehingga tab Pengaturan belum ikut terkirim.',
      hint: 'Buka menu Excel & Sheets → Salin Kode Apps Script Terbaru → tempel di Apps Script Spreadsheet → Deploy → Kelola deployment → Edit → Versi baru → Deploy.',
    });
    return;
  }

  const rows = result.data!.pengaturan as Array<Record<string, unknown>>;
  if (rows.length === 0) {
    res.json({
      ok: false,
      error: 'Tab Pengaturan masih kosong di Google Spreadsheet.',
      hint: 'Jalankan "Kirim Semua Data" dari menu Excel & Sheets agar tab Pengaturan terisi terlebih dahulu.',
    });
    return;
  }

  const parsed = parseSettingsFromSheetRows(rows);
  if (parsed.appliedKeys.length === 0) {
    res.json({
      ok: false,
      error: 'Tidak ada baris pengaturan valid yang dapat dipulihkan dari tab Pengaturan.',
    });
    return;
  }

  // Strictly preserves waToken, sheetsSecret, and uploaded image assets
  const saved = updateSettings(parsed.patch);
  broadcastSettingsUpdated();
  res.json({
    ok: true,
    appliedCount: parsed.appliedKeys.length,
    appliedKeys: parsed.appliedKeys,
    settings: sanitizeSettingsForClient(saved),
    message: `Berhasil memulihkan ${parsed.appliedKeys.length} pengaturan dari Google Spreadsheet. Token WA & aset gambar tetap aman.`,
  });
});

app.get('/api/settings/service-contacts/export', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const rows = buildServiceContactRows(settings);
  const wb = XLSX.utils.book_new();
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Kategori', 'Tingkat', 'Label', 'Nama', 'No_WA', 'Diperbarui']]);
  XLSX.utils.book_append_sheet(wb, ws, 'Kontak_Layanan');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="kontak_bpbk_bendahara.xlsx"');
  res.send(buf);
});

app.post('/api/sheets/push-service-contacts', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const allowDirect = req.body?.allowWrite === true;
  if (isReadOnlySheetSync(settings) && !allowDirect) {
    res.json({
      ok: false,
      blockedByReadOnly: true,
      message: 'Pengiriman kontak BP-BK & Bendahara ditahan karena mode proteksi Google Spreadsheet masih Read-Only.',
      hint: 'Ubah mode ke "Append-Only (Tambah Baru)" di menu Excel & Sheets, lalu klik lagi tombol kirim agar nomor tersimpan rapi di tab Kontak_Layanan & Pengaturan.',
    });
    return;
  }

  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, message: diag.error || 'URL Web App Google Apps Script belum valid.', hint: diag.hint });
    return;
  }

  const payload = buildServiceContactsSpreadsheetPayload(settings, req.session!.name);
  let result = await fetchAppsScriptJson(
    webhookUrl,
    {
      ...payload,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    25000
  );

  // Fallback for older Apps Script deployment without upsert_service_contacts (returns written: {})
  const firstWritten =
    result.data?.written && typeof result.data.written === 'object'
      ? Object.keys(result.data.written as Record<string, unknown>)
      : [];
  if (result.ok && result.data?.blockedByReadOnly !== true && firstWritten.length === 0) {
    result = await fetchAppsScriptJson(
      webhookUrl,
      {
        action: 'sync_all',
        appendOnly: true,
        preserveExisting: true,
        tabs: { Pengaturan: payload.tabs.Pengaturan },
        ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
      },
      25000
    );
  }

  if (!result.ok) {
    res.json({
      ok: false,
      message: result.error || 'Gagal mengirim kontak BP-BK & Bendahara ke Google Spreadsheet.',
      hint: result.hint,
    });
    return;
  }

  const data = (result.data ?? {}) as Record<string, unknown>;
  if (data.blockedByReadOnly === true) {
    res.json({
      ok: false,
      blockedByReadOnly: true,
      message: String(data.error || 'Skrip Apps Script masih di mode Read-Only.'),
      hint: 'Perbarui Code.gs ke versi Append-Only terbaru lalu Deploy → Versi baru.',
    });
    return;
  }

  const spreadsheetUrl =
    typeof data.spreadsheetUrl === 'string' && isValidSafeHttpUrl(data.spreadsheetUrl)
      ? data.spreadsheetUrl
      : settings.sheetsSpreadsheetUrl || undefined;

  appendAuditLog({
    category: 'settings',
    action: 'Kirim kontak BP-BK & Bendahara ke Google Spreadsheet',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'spreadsheet',
    targetName: 'Kontak_Layanan / Pengaturan',
    detail: `${payload.tabs.Kontak_Layanan.length} baris kontak BP-BK & Bendahara disinkronkan (Append-Only).`,
    status: 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    count: payload.tabs.Kontak_Layanan.length,
    spreadsheetUrl,
    message: `${payload.tabs.Kontak_Layanan.length} kontak BP-BK & Bendahara berhasil dikirim ke Google Spreadsheet dan dapat diedit langsung di sana maupun dari aplikasi.`,
  });
});

app.post('/api/sheets/pull-service-contacts', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, message: diag.error || 'URL Web App Google Apps Script belum valid.', hint: diag.hint });
    return;
  }

  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_settings',
      requestedBy: req.session!.name,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    20000
  );

  if (!result.ok) {
    res.json({
      ok: false,
      message: result.error || 'Gagal mengambil kontak BP-BK & Bendahara dari Google Spreadsheet.',
      hint: result.hint,
    });
    return;
  }

  const hasKontakField = Array.isArray(result.data?.kontakLayanan);
  const hasPengaturanField = Array.isArray(result.data?.pengaturan);
  if (!hasKontakField && !hasPengaturanField) {
    res.json({
      ok: false,
      outdatedScript: true,
      message: 'Skrip Google Apps Script yang terpasang masih versi lama sehingga belum bisa membaca tab Kontak_Layanan / Pengaturan.',
      hint: 'Buka menu Jadwal Guru → Panduan Izin, salin Code.gs terbaru (v5), tempel di Apps Script Spreadsheet, lalu Deploy → Versi baru agar editan dari Spreadsheet bisa ditarik kembali ke aplikasi.',
    });
    return;
  }

  const kontakRows = hasKontakField
    ? (result.data!.kontakLayanan as Array<Record<string, unknown>>)
    : [];
  const settingRows = hasPengaturanField
    ? (result.data!.pengaturan as Array<Record<string, unknown>>)
    : [];

  const fromKontak = parseServiceContactsFromSheetRows(kontakRows);
  const fromSettings = parseSettingsFromSheetRows(settingRows);
  const patch: Partial<ServerSettings> = {};
  const updatedGroups: string[] = [];

  const settingsCounselors = Array.isArray(fromSettings.patch.counselorContacts)
    ? (fromSettings.patch.counselorContacts as ServerSettings['counselorContacts'])
    : undefined;
  const settingsTreasurers = Array.isArray(fromSettings.patch.treasurerContacts)
    ? (fromSettings.patch.treasurerContacts as ServerSettings['treasurerContacts'])
    : undefined;

  if (fromKontak.counselorContacts || settingsCounselors) {
    patch.counselorContacts = fromKontak.counselorContacts ?? settingsCounselors;
    updatedGroups.push('BP-BK');
  }
  if (fromKontak.treasurerContacts || settingsTreasurers) {
    patch.treasurerContacts = fromKontak.treasurerContacts ?? settingsTreasurers;
    updatedGroups.push('Bendahara');
  }

  if (updatedGroups.length === 0) {
    res.json({
      ok: false,
      message: 'Belum ditemukan baris kontak BP-BK / Bendahara di tab Kontak_Layanan maupun Pengaturan pada Google Spreadsheet.',
      hint: 'Gunakan tombol "Kirim ke Spreadsheet" terlebih dahulu setelah mode Append-Only aktif.',
    });
    return;
  }

  const saved = updateSettings(patch);
  syncExcelWorkbook(loadStore(), saved);
  broadcastSettingsUpdated();

  appendAuditLog({
    category: 'settings',
    action: 'Tarik kontak BP-BK & Bendahara dari Google Spreadsheet',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'settings',
    targetName: updatedGroups.join(' & '),
    detail: `Memperbarui daftar kontak ${updatedGroups.join(' dan ')} dari Spreadsheet.`,
    status: 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    updatedGroups,
    settings: sanitizeSettingsForClient(saved),
    message: `Kontak ${updatedGroups.join(' & ')} berhasil diperbarui dari Google Spreadsheet dan disimpan ke aplikasi & Excel lokal.`,
  });
});

// =========================================================
// WHATSAPP AUTOMATION ROUTES
// =========================================================

app.post('/api/wa/send', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const recipientName = String(req.body?.recipientName ?? 'Penerima').trim();
  const recipientPhone = String(req.body?.recipientPhone ?? '').trim();
  const message = String(req.body?.message ?? '').trim();
  const category = (['scan', 'izin', 'rekap', 'uji'].includes(req.body?.category)
    ? req.body.category
    : 'uji') as WaLogEntry['category'];

  if (!recipientPhone || !message) {
    res.status(400).json({ error: 'Nomor WhatsApp dan isi pesan wajib diisi.' });
    return;
  }

  const result = await dispatchWhatsAppServer(recipientName, recipientPhone, category, message);
  res.json(result);
});

app.post(
  '/api/wa/send-followup',
  requireRole('admin', 'petugas', 'wali_kelas'),
  async (req: AuthenticatedRequest, res: Response) => {
    const personId = String(req.body?.personId ?? '').trim();
    const recipientRole = req.body?.recipientRole === 'homeroom' ? 'homeroom' : 'parent';
    const customMessage = String(req.body?.message ?? '').trim().slice(0, 1500);
    const alphaTotal = Math.max(0, Number(req.body?.alphaTotal ?? 0) || 0);
    const terlambat = Math.max(0, Number(req.body?.terlambat ?? 0) || 0);
    const izin = Math.max(0, Number(req.body?.izin ?? 0) || 0);
    const sakit = Math.max(0, Number(req.body?.sakit ?? 0) || 0);
    const windowDays = Math.max(1, Math.min(180, Number(req.body?.windowDays ?? 30) || 30));
    const rate = Math.max(0, Math.min(100, Number(req.body?.rate ?? 0) || 0));

    if (!personId) {
      res.status(400).json({ error: 'ID peserta wajib diisi.' });
      return;
    }

    const store = loadStore();
    const settings = loadSettings();
    const person = store.people.find((p) => p.id === personId);
    if (!person) {
      res.status(404).json({ error: 'Data peserta tidak ditemukan.' });
      return;
    }

    if (
      req.session!.role === 'wali_kelas' &&
      !matchesAssignedScope(person.className, req.session!.assignedClass, person.type)
    ) {
      res.status(403).json({ error: 'Anda hanya dapat mengirim tindak lanjut untuk kelas/unit binaan.' });
      return;
    }

    const recipientPhone =
      recipientRole === 'homeroom' ? person.homeroomPhone ?? '' : person.phone ?? '';
    const recipientName =
      recipientRole === 'homeroom'
        ? person.homeroomTeacher || `Wali Kelas ${person.className}`
        : person.parentName || person.name;

    if (!normalizePhoneWA(recipientPhone)) {
      res.status(400).json({
        error:
          recipientRole === 'homeroom'
            ? `Nomor WhatsApp wali kelas ${person.className} belum diisi.`
            : `Nomor WhatsApp orang tua/peserta ${person.name} belum diisi.`,
      });
      return;
    }

    const message =
      customMessage ||
      buildFollowUpMessage({
        schoolName: settings.schoolName,
        recipientRole,
        person,
        alphaTotal,
        terlambat,
        izin,
        sakit,
        windowDays,
        rate,
      });

    const result = await dispatchWhatsAppServer(recipientName, recipientPhone, 'rekap', message);
    res.json(result);
  }
);

app.post('/api/wa/daily-recap', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const today = String(req.body?.date ?? getTodayDateString()).trim();
  const classes = listUniqueClasses(store.people);
  const results: Array<{ className: string; teacher: string; waMeUrl: string; status: string }> = [];

  for (const cls of classes) {
    const students = store.people.filter((p) => p.type === 'siswa' && p.className === cls && p.active);
    const teacherName = students.find((s) => s.homeroomTeacher)?.homeroomTeacher || `Wali Kelas ${cls}`;
    const teacherPhone = students.find((s) => s.homeroomPhone)?.homeroomPhone || '';
    const todayAtt = store.attendance.filter((a) => a.date === today && a.className === cls);
    const hadir = todayAtt.filter((a) => a.status === 'Hadir' || a.status === 'Pulang').length;
    const telat = todayAtt.filter((a) => a.status === 'Terlambat').length;
    const izin = todayAtt.filter((a) => a.status === 'Izin').length;
    const sakit = todayAtt.filter((a) => a.status === 'Sakit').length;
    const belum = Math.max(0, students.length - (hadir + telat + izin + sakit));

    const msg = [
      `*Rekap Kehadiran ${settings.schoolName}*`,
      `Kelas: ${cls} | Tanggal: ${today}`,
      `Total Siswa: ${students.length}`,
      `- Hadir: ${hadir}`,
      `- Terlambat: ${telat}`,
      `- Izin: ${izin}`,
      `- Sakit: ${sakit}`,
      `- Belum Absen: ${belum}`,
    ].join('\n');

    if (teacherPhone) {
      const sent = await dispatchWhatsAppServer(teacherName, teacherPhone, 'rekap', msg);
      results.push({ className: cls, teacher: teacherName, waMeUrl: sent.waMeUrl, status: sent.entry.status });
    } else {
      results.push({ className: cls, teacher: teacherName, waMeUrl: '', status: 'No WA Wali Kelas belum diisi' });
    }
  }

  res.json({ date: today, results });
});

// =========================================================
// ADMIN-ONLY USER MANAGEMENT & SAFE RESET
// =========================================================

app.get('/api/users', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  res.json({ users: store.users.map(sanitizeUserForAdmin) });
});

app.get('/api/users/template', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const buf = buildUsersTemplateBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="template_pengguna_absensiqr.xlsx"');
  res.send(buf);
});

app.post('/api/users/import-excel', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const base64 = String(req.body?.base64 ?? '').trim();
  if (!base64) {
    res.status(400).json({ error: 'Berkas Excel pengguna kosong.' });
    return;
  }

  try {
    const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
    const buf = Buffer.from(cleanB64, 'base64');
    const wb = XLSX.read(buf, { type: 'buffer' });
    if (wb.SheetNames.length === 0) {
      res.status(400).json({ error: 'Berkas Excel tidak memiliki sheet.' });
      return;
    }

    const sheetName =
      wb.SheetNames.find((n) => ['pengguna', 'users', 'akun'].includes(n.trim().toLowerCase())) ?? wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
    if (rows.length === 0) {
      res.status(400).json({ error: `Sheet "${sheetName}" kosong.` });
      return;
    }

    const store = loadStore();
    const settings = loadSettings();
    const result = upsertUsersFromRows(store, rows, settings.schoolName);
    if (result.added > 0 || result.updated > 0) {
      saveStore(store, true);
      broadcastDomainEvent('users_updated', {
        summary: `Impor pengguna Excel: ${result.added} baru, ${result.updated} diperbarui`,
      });
      scheduleAutoSheetsSync('Impor pengguna dari Excel');
    }

    res.json({
      ok: true,
      sheetName,
      ...result,
      users: store.users.map(sanitizeUserForClient),
    });
  } catch {
    res.status(400).json({ error: 'Berkas Excel pengguna tidak dapat dibaca. Gunakan template .xlsx yang valid.' });
  }
});

app.post('/api/users/pull-sheets', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(req.body?.url ?? settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, error: diag.error, hint: diag.hint });
    return;
  }

  let result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_users',
      requestedBy: req.session!.name,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    20000
  );

  // Fallback to pull_master if older Apps Script deployment doesn't support pull_users yet
  if (result.ok && !Array.isArray(result.data?.pengguna)) {
    result = await fetchAppsScriptJson(
      webhookUrl,
      {
        action: 'pull_master',
        requestedBy: req.session!.name,
        ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
      },
      20000
    );
  }

  if (!result.ok) {
    res.json({ ok: false, error: result.error, hint: result.hint });
    return;
  }

  let rows: Array<Record<string, unknown>> | null = Array.isArray(result.data?.pengguna)
    ? (result.data!.pengguna as Array<Record<string, unknown>>)
    : null;

  // Fallback: read Pengguna sheet directly via Google Spreadsheet xlsx export if Apps Script is older
  if (!rows && settings.sheetsSpreadsheetUrl) {
    const match = /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(settings.sheetsSpreadsheetUrl);
    if (match) {
      try {
        const exportUrl = `https://docs.google.com/spreadsheets/d/${match[1]}/export?format=xlsx`;
        if (isValidSafeHttpUrl(exportUrl)) {
          const rx = await fetch(exportUrl, { redirect: 'follow' });
          const ctype = rx.headers.get('content-type') || '';
          if (rx.ok && ctype.includes('spreadsheet')) {
            const buf = Buffer.from(await rx.arrayBuffer());
            const wb = XLSX.read(buf, { type: 'buffer' });
            const sheetName = wb.SheetNames.find((n) =>
              ['pengguna', 'users', 'akun'].includes(n.trim().toLowerCase())
            );
            if (sheetName) {
              rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
            }
          }
        }
      } catch {
        // Ignore fallback error and show clear guidance below
      }
    }
  }

  if (!rows) {
    res.json({
      ok: false,
      outdatedScript: true,
      error: 'Skrip Google Apps Script di Spreadsheet Anda masih versi lama sehingga tab Pengguna belum terbaca.',
      hint: 'Klik "Salin Kode Apps Script Terbaru", buka Google Spreadsheet → Ekstensi → Apps Script → ganti kode lama & Simpan → Deploy → Kelola deployment → Edit → pilih Versi baru → Deploy.',
    });
    return;
  }

  if (rows.length === 0) {
    res.json({
      ok: false,
      error: 'Tab Pengguna belum berisi baris akun di bawah baris judul (header).',
      hint: 'Pastikan baris 1 adalah header (Username, Nama, Peran, Kelas_Binaan, No_WA, Aktif) dan data akun berada di baris 2 dst.',
    });
    return;
  }

  const store = loadStore();
  const merged = upsertUsersFromRows(store, rows, settings.schoolName);
  if (merged.added > 0 || merged.updated > 0 || merged.homeroomClassesSynced > 0) {
    saveStore(store, true);
    broadcastDomainEvent('users_updated', {
      summary: `Tarik pengguna dari Spreadsheet: ${merged.added} baru, ${merged.updated} diperbarui`,
    });
    if (merged.homeroomClassesSynced > 0) {
      broadcastDomainEvent('people_updated', {
        summary: `Wali kelas disinkronkan ke ${merged.homeroomClassesSynced} kelas`,
      });
    }
  }

  res.json({
    ok: true,
    ...merged,
    users: store.users.map(sanitizeUserForClient),
    message: `Berhasil menarik pengguna dari Spreadsheet (${merged.added} baru, ${merged.updated} diperbarui${merged.homeroomClassesSynced > 0 ? `, ${merged.homeroomClassesSynced} kelas tersinkron wali kelasnya` : ''}${merged.skipped > 0 ? `, ${merged.skipped} dilewati` : ''}). Kata sandi akun lama tetap aman.`,
  });
});

app.post('/api/users/push-sheets', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  if (isReadOnlySheetSync(settings)) {
    res.status(403).json({
      ok: false,
      blockedByReadOnly: true,
      error: 'Mode Read-Only Sheet Sync aktif: pengiriman data pengguna ke Spreadsheet diblokir.',
    });
    return;
  }
  const webhookUrl = String(req.body?.url ?? settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({ ok: false, error: diag.error, hint: diag.hint });
    return;
  }

  const store = loadStore();
  const { tabs } = buildAllSpreadsheetTabs(store, settings);

  // Optional one-time credential overrides sent by Admin straight from the credential modal
  // (never persisted in plaintext inside store.json)
  const rawOverrides = Array.isArray(req.body?.credentialOverrides)
    ? (req.body.credentialOverrides as Array<{ username?: string; temporaryPassword?: string; pin?: string }>)
    : [];
  const overrideMap = new Map<string, { password: string; pin: string }>();
  for (const ov of rawOverrides) {
    const uname = String(ov?.username ?? '').trim().toLowerCase();
    if (!uname) continue;
    overrideMap.set(uname, {
      password: String(ov?.temporaryPassword ?? '').trim(),
      pin: String(ov?.pin ?? '').trim(),
    });
  }
  const hasOverrides = overrideMap.size > 0;
  const rowsToSend = hasOverrides
    ? tabs.Pengguna.map((row) => {
        const key = String(row.Username ?? '').trim().toLowerCase();
        const ov = overrideMap.get(key);
        if (!ov) return row;
        return {
          ...row,
          ...(ov.password ? { Kata_Sandi: ov.password } : {}),
          ...(ov.pin ? { PIN: ov.pin } : {}),
        };
      })
    : tabs.Pengguna;

  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'upsert_users',
      rows: rowsToSend,
      appendOnly: true,
      preserveExisting: true,
      protectFormat: settings.sheetsProtectFormat !== false,
      forceUpdateCredentials: false,
      requestedBy: req.session!.name,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    20000
  );

  if (result.ok && result.data?.stats) {
    const stats = result.data.stats as { added?: number; updated?: number; preserved?: number };
    res.json({
      ok: true,
      mode: 'append-only-preserve-sheet',
      count: rowsToSend.length,
      stats,
      message: `Data pengguna (${rowsToSend.length} akun) dikirim secara aman tanpa mengubah baris lama (${stats.added ?? 0} baris baru ditambahkan, ${stats.preserved ?? 0} baris tetap utuh).`,
    });
    return;
  }

  // Clean fallback to full non-destructive sync if older Apps Script deployment responded without upsert_users stats
  const full = await runFullSheetsSync(req.session!.name, 'Kirim data pengguna', webhookUrl, false);
  res.json({
    ok: full.ok,
    message: full.ok
      ? `Data pengguna (${tabs.Pengguna.length} akun) ikut disinkronkan melalui sinkronisasi penuh.`
      : full.message,
    hint: full.hint,
  });
});

app.post('/api/users/provision-guru-credentials', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const usernameMode = req.body?.usernameMode === 'sequential' ? 'sequential' : 'keep';
  const usernamePrefix =
    String(req.body?.usernamePrefix ?? 'petugas')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'petugas';
  const passwordMode = req.body?.passwordMode === 'sequential' ? 'sequential' : 'random';
  const passwordPrefix =
    String(req.body?.passwordPrefix ?? 'mapel')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'mapel';
  const pinMode: 'random' | 'keep' | 'custom' =
    req.body?.pinMode === 'keep' ? 'keep' : req.body?.pinMode === 'custom' ? 'custom' : 'random';
  const customPin = normalizePinInput(String(req.body?.customPin ?? '').trim());
  if (pinMode === 'custom' && !isValidPinFormat(customPin)) {
    res.status(400).json({ error: 'PIN kustom harus berupa 4–8 digit angka.' });
    return;
  }

  const targetRole = req.body?.targetScope === 'all_staff' ? 'all_staff' : 'guru_users';
  const targets = store.users
    .filter((u) => {
      if (!u.active || u.role === 'admin') return false;
      if (targetRole === 'all_staff') return true;
      return u.role === 'petugas';
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  if (targets.length === 0) {
    res.status(400).json({ error: 'Belum ada akun guru/petugas aktif. Klik "Buat Akun Semua Guru" terlebih dahulu.' });
    return;
  }

  const takenUsernames = new Set(store.users.filter((u) => !targets.includes(u)).map((u) => u.username.toLowerCase()));
  const usedPins = new Set<string>();
  const nowIso = new Date().toISOString();
  const credentials: CreatedUserCredential[] = [];

  targets.forEach((user, idx) => {
    const num = idx + 1;
    const padded = String(num).padStart(2, '0');

    let nextUsername = user.username;
    if (usernameMode === 'sequential') {
      let cand = `${usernamePrefix}${num}`;
      let suffix = num;
      while (takenUsernames.has(cand.toLowerCase())) {
        suffix++;
        cand = `${usernamePrefix}${suffix}`;
      }
      nextUsername = cand;
    }
    takenUsernames.add(nextUsername.toLowerCase());

    const nextPassword =
      passwordMode === 'sequential' ? `${passwordPrefix}${padded}` : generateReadableTempPassword();

    let nextPin = '';
    if (pinMode === 'random') {
      let candidate = generateNumericPin(6);
      let tries = 0;
      while (usedPins.has(candidate) && tries < 50) {
        candidate = generateNumericPin(6);
        tries++;
      }
      usedPins.add(candidate);
      nextPin = candidate;
    } else if (pinMode === 'custom') {
      nextPin = customPin;
    }

    user.username = nextUsername;
    const { hash: pwHash, salt: pwSalt } = hashPassword(nextPassword);
    user.passwordHash = pwHash;
    user.passwordSalt = pwSalt;

    if (nextPin) {
      const { hash: pHash, salt: pSalt } = hashPassword(nextPin);
      user.pinHash = pHash;
      user.pinSalt = pSalt;
      const linkedPerson = store.people.find(
        (p) =>
          p.id === user.personId ||
          (isSingleArrivalPersonType(p.type) &&
            normalizePersonNameForMatch(p.name) === normalizePersonNameForMatch(user.name))
      );
      if (linkedPerson) {
        linkedPerson.pinHash = pHash;
        linkedPerson.pinSalt = pSalt;
        linkedPerson.updatedAt = nowIso;
        if (!user.personId) user.personId = linkedPerson.id;
      }
    }
    user.updatedAt = nowIso;

    const shareText = [
      `Info Akun ${settings.schoolName}`,
      `Nama: ${user.name}`,
      `Username: ${user.username}`,
      `Kata Sandi: ${nextPassword}`,
      ...(nextPin ? [`PIN Login / Absen Mandiri: ${nextPin}`] : []),
      '',
      'Silakan simpan baik-baik dan ganti kata sandi bila diperlukan.',
    ].join('\n');

    credentials.push({
      username: user.username,
      name: user.name,
      role: user.role,
      assignedClass: user.assignedClass,
      subject: user.subject,
      phone: user.phone,
      temporaryPassword: nextPassword,
      ...(nextPin ? { pin: nextPin } : {}),
      waMeUrl: user.phone ? buildWaMeUrl(user.phone, shareText) : '',
    });
  });

  saveStore(store, true);
  broadcastDomainEvent('users_updated', {
    summary: `Kredensial & PIN ${credentials.length} akun guru/petugas diperbarui`,
  });
  scheduleAutoSheetsSync(`Perbarui kredensial ${credentials.length} akun guru`);

  res.json({
    ok: true,
    count: credentials.length,
    credentials,
    message: `Berhasil menyiapkan ${credentials.length} akun guru/petugas beserta kata sandi${pinMode === 'keep' ? '' : ' & PIN'}. Unduh Excel atau kirim langsung ke tab Pengguna Google Spreadsheet sekarang.`,
  });
});

app.post('/api/users/sync-teachers', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const teachers = store.people.filter((p) => p.type === 'guru' && p.active);
  const takenUsernames = new Set(store.users.map((u) => u.username.toLowerCase()));
  const linkedPersonIds = new Set(store.users.map((u) => u.personId).filter(Boolean) as string[]);
  const existingUserNames = new Set(store.users.map((u) => normalizePersonNameForMatch(u.name)).filter(Boolean));

  // Detect homeroom teachers from student records
  const homeroomClassByNormName = new Map<string, string>();
  for (const s of store.people) {
    if (s.type === 'siswa' && s.homeroomTeacher && s.className) {
      const key = normalizePersonNameForMatch(s.homeroomTeacher);
      if (key && !homeroomClassByNormName.has(key)) {
        homeroomClassByNormName.set(key, s.className);
      }
    }
  }
  const principalNorm = normalizePersonNameForMatch(settings.principalName || '');
  const now = new Date().toISOString();
  let added = 0;
  let skippedExisting = 0;
  const createdCredentials: CreatedUserCredential[] = [];

  for (const teacher of teachers) {
    const normName = normalizePersonNameForMatch(teacher.name);
    if (linkedPersonIds.has(teacher.id) || (normName && existingUserNames.has(normName))) {
      skippedExisting++;
      continue;
    }

    const homeroomClass = normName ? homeroomClassByNormName.get(normName) : undefined;
    const isPrincipal = Boolean(principalNorm && normName && normName === principalNorm);
    const lowerUnit = `${teacher.className} ${teacher.name}`.toLowerCase();
    const isKtuOrHead = isPrincipal || /\b(ktu|kepala madrasah|kepala tata usaha|kepsek)\b/.test(lowerUnit);

    const role: ServerUser['role'] = homeroomClass || isKtuOrHead ? 'wali_kelas' : 'petugas';
    const assignedClass = isKtuOrHead ? 'Guru & Tendik' : homeroomClass ?? '';
    const subject = (teacher.subject ?? '').trim();
    const username = generateShortUsername(teacher.name, takenUsernames);
    const tempPass = generateReadableTempPassword();
    const { hash, salt } = hashPassword(tempPass);

    store.users.push({
      id: `u-${crypto.randomBytes(4).toString('hex')}`,
      username,
      name: teacher.name,
      role,
      assignedClass,
      subject,
      personId: teacher.id,
      phone: teacher.phone,
      passwordHash: hash,
      passwordSalt: salt,
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    linkedPersonIds.add(teacher.id);
    if (normName) existingUserNames.add(normName);

    const portalLabel =
      role === 'wali_kelas'
        ? assignedClass === 'Guru & Tendik'
          ? 'Portal Wali Kelas (KTU / Kepsek)'
          : `Portal Wali Kelas (${assignedClass})`
        : `Portal Petugas / Guru Mapel${subject ? ` (${subject})` : ''}`;
    const shareText = [
      `Info Akun ${settings.schoolName}`,
      `Nama: ${teacher.name}`,
      `Portal: ${portalLabel}`,
      `Username: ${username}`,
      `Kata Sandi: ${tempPass}`,
      '',
      'Silakan simpan baik-baik untuk absensi kelas.',
    ].join('\n');

    createdCredentials.push({
      username,
      name: teacher.name,
      role,
      assignedClass,
      subject,
      phone: teacher.phone,
      temporaryPassword: tempPass,
      waMeUrl: teacher.phone ? buildWaMeUrl(teacher.phone, shareText) : '',
    });
    added++;
  }

  if (added > 0) {
    saveStore(store, true);
    broadcastDomainEvent('users_updated', {
      summary: `${added} akun guru dibuat otomatis (username & sandi maks. 6 karakter)`,
    });
    scheduleAutoSheetsSync(`Buat otomatis ${added} akun guru`);
  }

  res.json({
    ok: true,
    added,
    skippedExisting,
    totalTeachers: teachers.length,
    createdCredentials,
    users: store.users.map(sanitizeUserForClient),
    message:
      added > 0
        ? `Berhasil membuat ${added} akun guru baru (username & sandi maks. 6 karakter). ${skippedExisting} guru sudah memiliki akun dan tetap aman.`
        : `Seluruh ${teachers.length} guru aktif sudah memiliki akun pengguna.`,
  });
});

app.post('/api/users', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const username = String(body.username ?? '').trim().toLowerCase();
  const name = String(body.name ?? '').trim();
  const role = ['admin', 'petugas', 'wali_kelas'].includes(body.role)
    ? (body.role as ServerUser['role'])
    : 'petugas';
  const assignedClass = role === 'wali_kelas' ? String(body.assignedClass ?? 'X IPA 1').trim() : '';
  const subject = String(body.subject ?? '').trim().slice(0, 80);
  const phone = String(body.phone ?? '').trim();
  const password = String(body.password ?? '');
  const rawPin = String(body.pin ?? '').trim();

  if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: 'Username minimal 3 karakter (disarankan maks. 6 huruf/angka kecil).' });
    return;
  }
  if (!name) {
    res.status(400).json({ error: 'Nama pengguna wajib diisi.' });
    return;
  }
  if (password.length < 4) {
    res.status(400).json({ error: 'Kata sandi minimal 4 karakter (disarankan maks. 6 karakter).' });
    return;
  }
  if (rawPin && !isValidPinFormat(rawPin)) {
    res.status(400).json({ error: 'PIN harus berupa 4–8 digit angka.' });
    return;
  }

  const store = loadStore();
  if (store.users.some((u) => u.username.toLowerCase() === username)) {
    res.status(409).json({ error: `Username "${username}" sudah digunakan.` });
    return;
  }

  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const pinCreds = rawPin ? hashPassword(rawPin) : null;
  const user: ServerUser = {
    id: `u-${crypto.randomBytes(4).toString('hex')}`,
    username,
    name,
    role,
    assignedClass,
    ...(subject ? { subject } : {}),
    phone,
    passwordHash: hash,
    passwordSalt: salt,
    ...(pinCreds ? { pinHash: pinCreds.hash, pinSalt: pinCreds.salt } : {}),
    unrestrictedOfficer: Boolean(body.unrestrictedOfficer),
    credentialVaultEnc: sealUserCredentialVault({
      password,
      ...(rawPin ? { pin: rawPin } : {}),
    }),
    active: body.active !== false,
    createdAt: now,
    updatedAt: now,
  };

  store.users.push(user);
  saveStore(store, true);
  appendAuditLog({
    category: 'users',
    action: 'Tambah akun pengguna',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'user',
    targetId: user.id,
    targetName: `${user.name} (@${user.username})`,
    detail: `Peran: ${user.role}${user.unrestrictedOfficer ? ' · Petugas Khusus' : ''}`,
    status: 'ok',
    ip: req.ip,
  });
  broadcastDomainEvent('users_updated', { summary: `Akun ${user.username} ditambahkan` });
  scheduleAutoSheetsSync(`Tambah akun ${user.username}`);
  res.status(201).json({ user: sanitizeUserForAdmin(user) });
});

app.put('/api/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const body = req.body ?? {};
  if (typeof body.name === 'string' && body.name.trim()) user.name = body.name.trim();
  if (['admin', 'petugas', 'wali_kelas'].includes(body.role)) user.role = body.role;
  if (typeof body.assignedClass === 'string') user.assignedClass = user.role === 'wali_kelas' ? body.assignedClass.trim() : '';
  if (typeof body.subject === 'string') user.subject = body.subject.trim().slice(0, 80);
  if (typeof body.phone === 'string') user.phone = body.phone.trim();
  if (typeof body.active === 'boolean') user.active = body.active;
  if (typeof body.unrestrictedOfficer === 'boolean') user.unrestrictedOfficer = body.unrestrictedOfficer;
  let vaultPatch: { password?: string; pin?: string } | null = null;
  if (typeof body.password === 'string' && body.password.trim().length > 0) {
    if (body.password.length < 4) {
      res.status(400).json({ error: 'Kata sandi baru minimal 4 karakter (disarankan maks. 6 karakter).' });
      return;
    }
    const { hash, salt } = hashPassword(body.password);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    vaultPatch = { ...(vaultPatch ?? {}), password: body.password };
  }
  if (typeof body.pin === 'string' && body.pin.trim().length > 0) {
    const cleanPin = body.pin.trim();
    if (!isValidPinFormat(cleanPin)) {
      res.status(400).json({ error: 'PIN harus berupa 4–8 digit angka.' });
      return;
    }
    const { hash, salt } = hashPassword(cleanPin);
    user.pinHash = hash;
    user.pinSalt = salt;
    vaultPatch = { ...(vaultPatch ?? {}), pin: cleanPin };
    // Sync linked staff PersonRecord PIN so Absen Mandiri Guru matches Data Pengguna/Petugas
    if (user.personId) {
      const linkedPerson = store.people.find((p) => p.id === user.personId);
      if (linkedPerson) {
        linkedPerson.pinHash = hash;
        linkedPerson.pinSalt = salt;
        linkedPerson.hasPin = true;
      }
    }
  }
  if (vaultPatch) {
    user.credentialVaultEnc = sealUserCredentialVault(vaultPatch, user.credentialVaultEnc);
  }
  user.updatedAt = new Date().toISOString();

  saveStore(store, true);
  appendAuditLog({
    category: 'users',
    action: 'Perbarui akun pengguna',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'user',
    targetId: user.id,
    targetName: `${user.name} (@${user.username})`,
    detail: `Peran: ${user.role}${user.unrestrictedOfficer ? ' · Petugas Khusus' : ''}`,
    status: 'ok',
    ip: req.ip,
  });
  broadcastDomainEvent('users_updated', { summary: `Akun ${user.username} diperbarui` });
  scheduleAutoSheetsSync(`Perbarui akun ${user.username}`);
  res.json({ user: sanitizeUserForAdmin(user) });
});

app.get('/api/permissions/matrix', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const store = loadStore();
  res.json({
    matrix: sanitizeRolePermissionsMatrix(settings.rolePermissions),
    defaults: DEFAULT_ROLE_PERMISSIONS,
    users: store.users.filter((u) => u.role !== 'admin').map(sanitizeUserForClient),
  });
});

app.put('/api/permissions/matrix', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const matrix = sanitizeRolePermissionsMatrix(req.body?.matrix ?? req.body);
  const saved = saveSheetsStatus({ rolePermissions: matrix });
  broadcastSettingsUpdated();
  broadcastDomainEvent('users_updated', { summary: 'Matriks hak akses peran diperbarui oleh Admin.' });
  res.json({
    ok: true,
    matrix: sanitizeRolePermissionsMatrix(saved.rolePermissions),
    settings: sanitizeSettingsForClient(saved),
    message: 'Matriks wewenang Petugas Piket, Wali Kelas, dan Guru Mapel berhasil disimpan permanen.',
  });
});

app.put('/api/users/:id/permissions', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  if (user.role === 'admin') {
    res.status(400).json({ error: 'Akun Admin utama selalu memiliki seluruh wewenang penuh.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (body.reset === true) {
    delete user.permissionProfile;
    delete user.permissionOverrides;
  } else {
    if (body.permissionProfile === null || body.permissionProfile === '') {
      delete user.permissionProfile;
    } else if (body.permissionProfile !== undefined) {
      const profile = sanitizePermissionProfileInput(body.permissionProfile);
      if (profile) user.permissionProfile = profile;
    }
    if (body.permissionOverrides !== undefined) {
      const cleaned = sanitizePermissionOverrides(body.permissionOverrides);
      if (cleaned) user.permissionOverrides = cleaned;
      else delete user.permissionOverrides;
    }
  }
  user.updatedAt = new Date().toISOString();
  saveStore(store, true);
  broadcastDomainEvent('users_updated', { summary: `Wewenang khusus ${user.name} diperbarui.` });
  res.json({
    ok: true,
    user: sanitizeUserForClient(user),
    effectivePermissions: resolveEffectivePermissions(user, loadSettings().rolePermissions),
    message:
      body.reset === true
        ? `Wewenang ${user.name} dikembalikan ke default peran.`
        : `Wewenang khusus ${user.name} berhasil disimpan.`,
  });
});

app.post('/api/users/:id/reset-password', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const requested = String(req.body?.newPassword ?? '').trim();
  let newPassword = requested;
  if (!newPassword) {
    newPassword = generateReadableTempPassword();
  } else if (newPassword.length < 4) {
    res.status(400).json({ error: 'Kata sandi baru minimal 4 karakter (disarankan maks. 6 karakter).' });
    return;
  }

  const { hash, salt } = hashPassword(newPassword);
  user.passwordHash = hash;
  user.passwordSalt = salt;
  user.credentialVaultEnc = sealUserCredentialVault({ password: newPassword }, user.credentialVaultEnc);
  user.updatedAt = new Date().toISOString();

  saveStore(store, true);
  appendAuditLog({
    category: 'users',
    action: 'Reset kata sandi',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'user',
    targetId: user.id,
    targetName: `${user.name} (@${user.username})`,
    detail: 'Kata sandi diperbarui oleh Admin.',
    status: 'warning',
    ip: req.ip,
  });
  broadcastDomainEvent('users_updated', { summary: `Kata sandi ${user.username} direset` });
  scheduleAutoSheetsSync(`Reset sandi ${user.username}`);

  const settings = loadSettings();
  const shareText = [
    `Info Akun ${settings.schoolName}`,
    `Nama: ${user.name}`,
    `Username: ${user.username}`,
    `Kata Sandi Baru: ${newPassword}`,
    '',
    'Silakan login dan simpan baik-baik.',
  ].join('\n');
  const waMeUrl = user.phone ? buildWaMeUrl(user.phone, shareText) : '';

  res.json({
    ok: true,
    user: sanitizeUserForAdmin(user),
    temporaryPassword: newPassword,
    shareText,
    waMeUrl,
  });
});

app.post('/api/users/:id/pin', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const requested = String(req.body?.pin ?? '').trim();
  let newPin = requested;
  if (!newPin) {
    newPin = generateNumericPin(6);
  } else if (!isValidPinFormat(newPin)) {
    res.status(400).json({ error: 'PIN harus berupa 4–8 digit angka.' });
    return;
  }

  const { hash, salt } = hashPassword(newPin);
  user.pinHash = hash;
  user.pinSalt = salt;
  user.credentialVaultEnc = sealUserCredentialVault({ pin: newPin }, user.credentialVaultEnc);
  if (user.personId) {
    const linked = store.people.find((p) => p.id === user.personId);
    if (linked) {
      linked.pinHash = hash;
      linked.pinSalt = salt;
      linked.hasPin = true;
    }
  }
  user.updatedAt = new Date().toISOString();

  saveStore(store, true);
  broadcastDomainEvent('users_updated', { summary: `PIN login ${user.username} diperbarui` });
  scheduleAutoSheetsSync(`Perbarui PIN ${user.username}`);

  const settings = loadSettings();
  const shareText = [
    `Info PIN Login ${settings.schoolName}`,
    `Nama: ${user.name}`,
    `Username: ${user.username}`,
    `PIN Login: ${newPin}`,
    '',
    'Gunakan PIN ini pada tab "PIN" di halaman login. Jangan bagikan ke orang lain.',
  ].join('\n');
  const waMeUrl = user.phone ? buildWaMeUrl(user.phone, shareText) : '';

  res.json({
    ok: true,
    user: sanitizeUserForAdmin(user),
    pin: newPin,
    shareText,
    waMeUrl,
  });
});

app.delete('/api/users/:id/pin', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  delete user.pinHash;
  delete user.pinSalt;
  user.updatedAt = new Date().toISOString();
  saveStore(store, true);
  broadcastDomainEvent('users_updated', { summary: `PIN login ${user.username} dinonaktifkan` });
  scheduleAutoSheetsSync(`Hapus PIN ${user.username}`);
  res.json({ ok: true, user: sanitizeUserForClient(user) });
});

app.post('/api/users/:id/qr-login', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  const { rawToken, tokenHash } = generateQrLoginToken();
  const qrPayload = formatQrLoginPayload(rawToken);
  const now = new Date().toISOString();
  user.qrLoginTokenHash = tokenHash;
  user.qrLoginUpdatedAt = now;
  user.credentialVaultEnc = sealUserCredentialVault({ qrPayload }, user.credentialVaultEnc);
  user.updatedAt = now;

  saveStore(store, true);
  broadcastDomainEvent('users_updated', { summary: `Kartu QR login ${user.username} diperbarui` });
  scheduleAutoSheetsSync(`Perbarui QR login ${user.username}`);

  res.json({
    ok: true,
    user: sanitizeUserForAdmin(user),
    qrPayload,
  });
});

app.delete('/api/users/:id/qr-login', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const user = store.users.find((u) => u.id === id);
  if (!user) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  delete user.qrLoginTokenHash;
  delete user.qrLoginUpdatedAt;
  user.updatedAt = new Date().toISOString();
  saveStore(store, true);
  broadcastDomainEvent('users_updated', { summary: `Kartu QR login ${user.username} dicabut` });
  scheduleAutoSheetsSync(`Cabut QR login ${user.username}`);
  res.json({ ok: true, user: sanitizeUserForClient(user) });
});

app.delete('/api/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  if (id === req.session?.userId) {
    res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri yang sedang aktif.' });
    return;
  }
  const store = loadStore();
  const idx = store.users.findIndex((u) => u.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  const target = store.users[idx];
  const adminCount = store.users.filter((u) => u.role === 'admin' && u.active).length;
  if (target.role === 'admin' && adminCount <= 1 && !hasEnvAdminPasscode()) {
    res.status(400).json({ error: 'Minimal harus tersisa satu akun Admin aktif.' });
    return;
  }
  store.users.splice(idx, 1);
  saveStore(store, true);
  appendAuditLog({
    category: 'users',
    action: 'Hapus akun pengguna',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'user',
    targetId: target.id,
    targetName: `${target.name} (@${target.username})`,
    detail: `Peran: ${target.role}`,
    status: 'warning',
    ip: req.ip,
  });
  broadcastDomainEvent('users_updated', { summary: `Akun ${target.username} dihapus` });
  scheduleAutoSheetsSync(`Hapus akun ${target.username}`);
  res.json({ ok: true });
});

app.post('/api/users/bulk-delete', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map((v: unknown) => String(v).trim()).filter(Boolean)
    : [];
  if (ids.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu akun pengguna untuk dihapus.' });
    return;
  }
  const store = loadStore();
  const idSet = new Set(ids);
  const activeAdminsRemaining = store.users.filter(
    (u) => u.role === 'admin' && u.active && !idSet.has(u.id)
  ).length;
  const deleted: string[] = [];
  const skipped: string[] = [];
  store.users = store.users.filter((u) => {
    if (!idSet.has(u.id)) return true;
    if (u.id === req.session?.userId) {
      skipped.push(`${u.username} (akun aktif Anda)`);
      return true;
    }
    if (u.role === 'admin' && activeAdminsRemaining === 0 && !hasEnvAdminPasscode()) {
      skipped.push(`${u.username} (Admin terakhir)`);
      return true;
    }
    deleted.push(u.username);
    return false;
  });
  if (deleted.length > 0) {
    saveStore(store, true);
    appendAuditLog({
      category: 'users',
      action: `Hapus massal ${deleted.length} akun`,
      actorId: req.session!.userId,
      actorName: req.session!.name,
      actorRole: req.session!.role,
      detail: `Dihapus: ${deleted.slice(0, 12).join(', ')}${deleted.length > 12 ? '…' : ''}`,
      status: 'warning',
      ip: req.ip,
    });
    broadcastDomainEvent('users_updated', { summary: `${deleted.length} akun pengguna dihapus massal.` });
  }
  res.json({
    ok: true,
    deletedCount: deleted.length,
    skipped,
    message:
      deleted.length > 0
        ? `${deleted.length} akun pengguna berhasil dihapus.${skipped.length > 0 ? ` Dilewati: ${skipped.join(', ')}.` : ''}`
        : `Tidak ada akun yang dihapus.${skipped.length > 0 ? ` (${skipped.join(', ')})` : ''}`,
  });
});

// =========================================================
// AUDIT LOG TERPUSAT (ADMIN ONLY)
// =========================================================

app.get('/api/audit-logs', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const logs = sanitizeAuditLogs(store.auditLogs ?? []);
  const category = String(req.query?.category ?? 'all');
  const activityType = String(req.query?.activityType ?? 'all');
  const actorRole = String(req.query?.actorRole ?? 'all');
  const status = String(req.query?.status ?? 'all');
  const search = String(req.query?.search ?? '');
  const dateFrom = String(req.query?.dateFrom ?? '');
  const dateTo = String(req.query?.dateTo ?? '');
  const timeFrom = String(req.query?.timeFrom ?? '');
  const timeTo = String(req.query?.timeTo ?? '');
  const filtered = filterAuditLogs(logs, {
    category: category as import('./src/shared/types').AuditCategory | 'all',
    activityType,
    actorRole,
    status: status as import('./src/shared/types').AuditLogEntry['status'] | 'all',
    search,
    dateFrom,
    dateTo,
    timeFrom,
    timeTo,
    timeZone: settings.timeZone,
  });
  res.json({
    logs: filtered,
    stats: summarizeAuditStats(logs),
    filteredStats: summarizeAuditStats(filtered),
    availableActions: listUniqueAuditActions(logs),
  });
});

app.get('/api/audit-logs/export', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const allLogs = sanitizeAuditLogs(store.auditLogs ?? []);
  const category = String(req.query?.category ?? 'all');
  const activityType = String(req.query?.activityType ?? 'all');
  const actorRole = String(req.query?.actorRole ?? 'all');
  const status = String(req.query?.status ?? 'all');
  const search = String(req.query?.search ?? '');
  const dateFrom = String(req.query?.dateFrom ?? '');
  const dateTo = String(req.query?.dateTo ?? '');
  const timeFrom = String(req.query?.timeFrom ?? '');
  const timeTo = String(req.query?.timeTo ?? '');
  const logs = filterAuditLogs(allLogs, {
    category: category as import('./src/shared/types').AuditCategory | 'all',
    activityType,
    actorRole,
    status: status as import('./src/shared/types').AuditLogEntry['status'] | 'all',
    search,
    dateFrom,
    dateTo,
    timeFrom,
    timeTo,
    timeZone: settings.timeZone,
  });
  const wb = XLSX.utils.book_new();
  const rows = logs.map((l) => ({
    ID: l.id,
    Waktu_ISO: l.timestamp,
    Kategori: AUDIT_CATEGORY_LABELS[l.category] ?? l.category,
    Aktivitas: l.action,
    Pelaku: l.actorName,
    Peran: l.actorRole,
    Sasaran: l.targetName || '-',
    Status: l.status === 'ok' ? 'Berhasil' : l.status === 'warning' ? 'Peringatan' : 'Gagal / Ditolak',
    Detail: l.detail,
  }));
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Waktu_ISO', 'Kategori', 'Aktivitas', 'Pelaku', 'Peran', 'Sasaran', 'Status', 'Detail']]);
  XLSX.utils.book_append_sheet(wb, ws, 'Log_Audit');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="log_audit_absensiqr.xlsx"');
  res.send(buf);
});

// =========================================================
// JADWAL MENGAJAR GURU & ACARA KHUSUS SEKOLAH
// =========================================================

app.get('/api/schedules', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const today = getTodayDateString(new Date(), settings.timeZone);
  const allSchedules = store.teacherSchedules ?? [];
  const allOverrides = store.scheduleOverrides ?? [];
  const isAdmin = req.session!.role === 'admin';
  const myCheck = isTeacherRequiredOnDate({
    teacher: {
      userId: req.session!.userId,
      personId: enrichSessionWithPermissions(req.session!, settings)?.personId,
      name: req.session!.name,
    },
    dateStr: today,
    schedules: allSchedules,
    overrides: allOverrides,
  });
  res.json({
    schedules: isAdmin
      ? allSchedules
      : allSchedules.filter(
          (s) =>
            s.userId === req.session!.userId ||
            (s.teacherName && s.teacherName.toLowerCase() === req.session!.name.toLowerCase())
        ),
    overrides: allOverrides,
    todayStatus: myCheck,
    teachers: isAdmin
      ? store.people.filter((p) => p.type === 'guru' && p.active).map(sanitizePersonForClient)
      : [],
    classes: listUniqueClasses(store.people),
  });
});

app.post('/api/schedules', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const entry = sanitizeTeacherScheduleEntry((req.body ?? {}) as Record<string, unknown>);
  if (!entry) {
    res.status(400).json({ error: 'Nama guru dan kelas wajib diisi.' });
    return;
  }
  const store = loadStore();
  store.teacherSchedules = [...(store.teacherSchedules ?? []), entry];
  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: 'Tambah jadwal mengajar guru',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule',
    targetId: entry.id,
    targetName: `${entry.teacherName} · ${entry.className}`,
    detail: `${DAY_OF_WEEK_LABELS[entry.dayOfWeek]} ${entry.startTime}–${entry.endTime} (${entry.subject || 'Umum'})`,
    status: 'ok',
    ip: req.ip,
  });
  res.status(201).json({ ok: true, schedule: entry });
});

app.put('/api/schedules/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const list = store.teacherSchedules ?? [];
  const idx = list.findIndex((s) => s.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const updated = sanitizeTeacherScheduleEntry({ ...list[idx], ...(req.body ?? {}) }, id);
  if (!updated) {
    res.status(400).json({ error: 'Data jadwal tidak valid.' });
    return;
  }
  list[idx] = updated;
  store.teacherSchedules = list;
  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: 'Ubah jadwal mengajar guru',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule',
    targetId: updated.id,
    targetName: `${updated.teacherName} · ${updated.className}`,
    detail: `${DAY_OF_WEEK_LABELS[updated.dayOfWeek]} ${updated.startTime}–${updated.endTime} (${updated.subject || 'Umum'})`,
    status: 'ok',
    ip: req.ip,
  });
  res.json({ ok: true, schedule: updated });
});

app.delete('/api/schedules/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const before = store.teacherSchedules ?? [];
  const removed = before.find((s) => s.id === id);
  store.teacherSchedules = before.filter((s) => s.id !== id);
  saveStore(store, true);
  if (removed) {
    appendAuditLog({
      category: 'schedule',
      action: 'Hapus jadwal mengajar guru',
      actorId: req.session!.userId,
      actorName: req.session!.name,
      actorRole: req.session!.role,
      targetType: 'schedule',
      targetId: id,
      targetName: `${removed.teacherName} · ${removed.className}`,
      detail: `${DAY_OF_WEEK_LABELS[removed.dayOfWeek]} ${removed.startTime}–${removed.endTime}`,
      status: 'warning',
      ip: req.ip,
    });
  }
  res.json({ ok: true });
});

app.get('/api/schedules/template', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const scope = String(req.query.scope ?? 'jadwal').trim().toLowerCase();
  const sampleTeacher = store.people.find((p) => p.type === 'guru' && p.active)?.name || 'Nama Guru Contoh';
  const sampleClass = listUniqueClasses(store.people)[0] || '11 IPA 1';
  const wb = XLSX.utils.book_new();

  if (scope === 'mapel') {
    const wsMapel = XLSX.utils.json_to_sheet(
      buildSubjectTemplateRows(
        store.people.find((p) => p.type === 'guru' && /akik|hasim/i.test(p.name))?.name || sampleTeacher,
        'Informatika'
      )
    );
    XLSX.utils.book_append_sheet(wb, wsMapel, 'Mata_Pelajaran');
    const guide = XLSX.utils.aoa_to_sheet([
      ['Kolom', 'Keterangan / Contoh'],
      ['Mata_Pelajaran', 'Nama mata pelajaran, contoh: Informatika.'],
      ['Jumlah_Sesi', 'Jumlah kelas / sesi yang diajar (dihitung otomatis saat ekspor).'],
      ['Guru_Pengampu', 'Wajib sama dengan nama guru di Direktori, contoh: Akik Hasim Fajari.'],
      ['Kelas', 'Pisahkan dengan koma, contoh: 11 IPA 1, 11 IPA 2, 12 IPA 1.'],
      ['Hari', "Bisa rentang & pengecualian, contoh: Senin - Minggu kecuali kamis tidak ada jadwal dan jum'at libur."],
      ['Jam_Mulai', 'Opsional (HH:mm). Jika kosong menggunakan default 13:00.'],
      ['Jam_Selesai', 'Opsional (HH:mm). Jika kosong menggunakan default 14:30.'],
    ]);
    XLSX.utils.book_append_sheet(wb, guide, 'Petunjuk');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="template_mata_pelajaran.xlsx"');
    res.send(buf);
    return;
  }

  const ws = XLSX.utils.json_to_sheet(buildScheduleTemplateRows(sampleTeacher, sampleClass));
  XLSX.utils.book_append_sheet(wb, ws, 'Jadwal_Guru');
  const wsMapel = XLSX.utils.json_to_sheet(
    buildSubjectTemplateRows(
      store.people.find((p) => p.type === 'guru' && /akik|hasim/i.test(p.name))?.name || sampleTeacher,
      'Informatika'
    )
  );
  XLSX.utils.book_append_sheet(wb, wsMapel, 'Mata_Pelajaran');
  const guide = XLSX.utils.aoa_to_sheet([
    ['Kolom', 'Keterangan / Contoh'],
    ['ID', 'Kosongkan untuk jadwal baru. Isi ID hasil ekspor bila ingin memperbarui baris lama.'],
    ['Nama_Guru', 'Wajib sama dengan nama guru di menu Direktori (contoh: ' + sampleTeacher + ').'],
    ['Hari', 'Gunakan Senin, Selasa, Rabu, Kamis, Jumat, Sabtu, Minggu (atau angka 0–6).'],
    ['Jam_Mulai', 'Format 24 jam HH:mm (contoh: 13:00).'],
    ['Jam_Selesai', 'Format 24 jam HH:mm (contoh: 14:30).'],
    ['Kelas', 'Nama kelas siswa persis seperti di Direktori (contoh: ' + sampleClass + ').'],
    ['Mapel', 'Mata pelajaran (opsional).'],
    ['Sesi', 'Opsional: harian, jam_1_2, jam_3_4, jam_5_6, jam_7_8.'],
    ['Aktif', 'Isi Ya atau Tidak (default Ya).'],
  ]);
  XLSX.utils.book_append_sheet(wb, guide, 'Petunjuk');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="template_jadwal_guru.xlsx"');
  res.send(buf);
});

app.get('/api/schedules/export', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const isAdmin = req.session!.role === 'admin';
  const format = String(req.query.format ?? 'xlsx').trim().toLowerCase();
  const scope = String(req.query.scope ?? 'jadwal').trim().toLowerCase();
  const rawDay = String(req.query.day ?? 'all').trim();
  const dayOfWeek =
    rawDay !== 'all' && /^[0-6]$/.test(rawDay) ? Number(rawDay) : 'all';
  const teacher = String(req.query.teacher ?? '').trim();
  const subject = String(req.query.subject ?? '').trim();
  const className = String(req.query.className ?? '').trim();
  const search = String(req.query.q ?? '').trim();

  const allSchedules = store.teacherSchedules ?? [];
  const roleVisible = isAdmin
    ? allSchedules
    : allSchedules.filter(
        (s) =>
          s.userId === req.session!.userId ||
          (s.teacherName && s.teacherName.toLowerCase() === req.session!.name.toLowerCase())
      );

  const visibleSchedules = filterTeacherSchedules(roleVisible, {
    dayOfWeek,
    teacher,
    subject,
    className,
    search,
  });

  if (format === 'csv') {
    if (scope === 'mapel') {
      const subjectRows = buildSubjectSummaryRows(visibleSchedules, settings.effectiveDays);
      const csv = buildSubjectSummaryCsvContent(subjectRows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="ringkasan_mata_pelajaran.csv"');
      res.send(csv);
      return;
    }
    const csv = buildScheduleCsvContent(visibleSchedules);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="jadwal_guru_dan_mapel.csv"');
    res.send(csv);
    return;
  }

  const wb = XLSX.utils.book_new();
  const schRows = buildScheduleExportRows(visibleSchedules);
  const wsSch =
    schRows.length > 0
      ? XLSX.utils.json_to_sheet(schRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Nama_Guru', 'Hari', 'Jam_Mulai', 'Jam_Selesai', 'Kelas', 'Mapel', 'Sesi', 'Aktif']]);
  XLSX.utils.book_append_sheet(wb, wsSch, 'Jadwal_Guru');

  const subjectRows = buildSubjectSummaryRows(visibleSchedules, settings.effectiveDays);
  const wsSubjects =
    subjectRows.length > 0
      ? XLSX.utils.json_to_sheet(subjectRows)
      : XLSX.utils.aoa_to_sheet([['Mata_Pelajaran', 'Jumlah_Sesi', 'Guru_Pengampu', 'Kelas', 'Hari']]);
  XLSX.utils.book_append_sheet(wb, wsSubjects, 'Mata_Pelajaran');

  const ovRows = (store.scheduleOverrides ?? []).map((o) => ({
    ID: o.id,
    Tanggal: o.date,
    Jenis: SCHEDULE_OVERRIDE_TYPE_LABELS[o.type] ?? o.type,
    Judul: o.title,
    Mulai: o.startTime || 'Seharian',
    Selesai: o.endTime || 'Seharian',
    Kelas: o.classNames.length > 0 ? o.classNames.join(', ') : 'Semua Kelas',
    Catatan: o.note || '',
    Aktif: o.active ? 'Ya' : 'Tidak',
  }));
  const wsOv =
    ovRows.length > 0
      ? XLSX.utils.json_to_sheet(ovRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Tanggal', 'Jenis', 'Judul', 'Mulai', 'Selesai', 'Kelas', 'Catatan', 'Aktif']]);
  XLSX.utils.book_append_sheet(wb, wsOv, 'Acara_Khusus');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="jadwal_guru_dan_mapel.xlsx"');
  res.send(buf);
});

app.post('/api/schedules/bulk', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const body = (req.body ?? {}) as Record<string, unknown>;
  const teacherId = String(body.personId ?? '').trim();
  const rawTeacherName = String(body.teacherName ?? '').trim();
  const subject = String(body.subject ?? '').trim();
  const startTime = String(body.startTime ?? '13:00').trim();
  const endTime = String(body.endTime ?? '14:30').trim();
  const classesInput = Array.isArray(body.classNames)
    ? body.classNames.map((c) => String(c ?? '').trim()).filter(Boolean)
    : [];
  const daysInput = Array.isArray(body.daysOfWeek)
    ? Array.from(
        new Set(
          body.daysOfWeek
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      )
    : [];

  if (!rawTeacherName && !teacherId) {
    res.status(400).json({ error: 'Pilih guru terlebih dahulu.' });
    return;
  }
  if (classesInput.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu kelas.' });
    return;
  }
  if (daysInput.length === 0) {
    res.status(400).json({ error: 'Pilih minimal satu hari mengajar.' });
    return;
  }

  const matchedTeacher =
    store.people.find((p) => p.type === 'guru' && p.id === teacherId) ||
    store.people.find(
      (p) => p.type === 'guru' && p.name.trim().toLowerCase() === rawTeacherName.toLowerCase()
    );
  const matchedUser = store.users.find(
    (u) =>
      (matchedTeacher && u.personId === matchedTeacher.id) ||
      u.name.trim().toLowerCase() === (matchedTeacher?.name || rawTeacherName).toLowerCase()
  );
  const teacherName = matchedTeacher?.name || rawTeacherName;
  const resolvedSubject = subject || matchedTeacher?.subject || '';

  const existing = [...(store.teacherSchedules ?? [])];
  let added = 0;
  let updated = 0;

  classesInput.forEach((cls, idx) => {
    const dayOfWeek = daysInput[idx % daysInput.length];
    const entry = sanitizeTeacherScheduleEntry({
      personId: matchedTeacher?.id,
      userId: matchedUser?.id,
      teacherName,
      dayOfWeek,
      startTime,
      endTime,
      className: cls,
      subject: resolvedSubject,
      active: true,
    });
    if (!entry) return;
    const matchIdx = existing.findIndex(
      (cur) =>
        cur.teacherName.trim().toLowerCase() === teacherName.toLowerCase() &&
        cur.className.trim().toLowerCase() === cls.toLowerCase() &&
        (cur.subject || '').trim().toLowerCase() === resolvedSubject.toLowerCase() &&
        cur.dayOfWeek === dayOfWeek
    );
    if (matchIdx >= 0) {
      existing[matchIdx] = { ...entry, id: existing[matchIdx].id, createdAt: existing[matchIdx].createdAt };
      updated += 1;
    } else {
      existing.push(entry);
      added += 1;
    }
  });

  store.teacherSchedules = existing;
  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: `Tambah massal jadwal: ${teacherName} (${resolvedSubject || 'Umum'})`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule',
    targetName: teacherName,
    detail: `${classesInput.length} kelas · +${added} baru, ${updated} diperbarui.`,
    status: 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    added,
    updated,
    totalSchedules: store.teacherSchedules.length,
    message: `Jadwal massal ${teacherName} (${resolvedSubject || 'Umum'}) tersimpan: +${added} baru, ${updated} diperbarui.`,
  });
});

app.post('/api/schedules/import', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const rawBase64 = String(req.body?.base64 ?? '').trim();
  const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
  if (!rawBase64) {
    res.status(400).json({ error: 'Berkas Excel jadwal guru tidak ditemukan.' });
    return;
  }
  const cleanB64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(Buffer.from(cleanB64, 'base64'), { type: 'buffer' });
  } catch {
    res.status(400).json({ error: 'Format berkas tidak dapat dibaca. Gunakan .xlsx, .xls, atau .csv.' });
    return;
  }
  const preferredSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('jadwal')) ||
    wb.SheetNames.find((n) => n.toLowerCase().includes('mapel') || n.toLowerCase().includes('pelajaran')) ||
    wb.SheetNames.find((n) => n.toLowerCase() !== 'petunjuk') ||
    wb.SheetNames[0];
  if (!preferredSheetName) {
    res.status(400).json({ error: 'Berkas Excel kosong (tidak ada sheet).' });
    return;
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[preferredSheetName], {
    defval: '',
  });
  const headersNorm = Object.keys(rows[0] ?? {}).map((k) =>
    k.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  );
  const isSubjectSummarySheet =
    preferredSheetName.toLowerCase().includes('mapel') ||
    preferredSheetName.toLowerCase().includes('pelajaran') ||
    (headersNorm.includes('matapelajaran') && headersNorm.includes('gurupengampu')) ||
    (headersNorm.includes('jumlahsesi') && !headersNorm.includes('jammulai'));

  const store = loadStore();
  const settings = loadSettings();
  const teachers = store.people.filter((p) => p.type === 'guru');
  const { entries, errors } = isSubjectSummarySheet
    ? parseImportedSubjectRows(rows, teachers, store.users, settings.effectiveDays)
    : parseImportedScheduleRows(rows, teachers, store.users);

  if (entries.length === 0) {
    res.status(400).json({
      error: errors[0] || 'Tidak ada baris jadwal valid yang dapat diimpor.',
      errors: errors.slice(0, 20),
    });
    return;
  }

  let added = 0;
  let updated = 0;
  if (mode === 'replace') {
    store.teacherSchedules = entries;
    added = entries.length;
  } else {
    const existing = [...(store.teacherSchedules ?? [])];
    for (const incoming of entries) {
      const idx = existing.findIndex(
        (cur) =>
          (incoming.id && cur.id === incoming.id) ||
          (cur.teacherName.trim().toLowerCase() === incoming.teacherName.trim().toLowerCase() &&
            cur.dayOfWeek === incoming.dayOfWeek &&
            cur.className.trim().toLowerCase() === incoming.className.trim().toLowerCase() &&
            cur.startTime === incoming.startTime)
      );
      if (idx >= 0) {
        existing[idx] = { ...incoming, id: existing[idx].id, createdAt: existing[idx].createdAt };
        updated += 1;
      } else {
        existing.push(incoming);
        added += 1;
      }
    }
    store.teacherSchedules = existing;
  }

  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: `Import Excel ${isSubjectSummarySheet ? 'mata pelajaran' : 'jadwal mengajar guru'}`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule',
    targetName: `Mode ${mode === 'replace' ? 'Ganti Semua' : 'Gabung'}`,
    detail: `Sheet "${preferredSheetName}": +${added} baru, ${updated} diperbarui, ${errors.length} dilewati.`,
    status: errors.length > 0 ? 'warning' : 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    mode,
    sheetRead: preferredSheetName,
    added,
    updated,
    skipped: errors.length,
    errors: errors.slice(0, 20),
    totalSchedules: store.teacherSchedules.length,
  });
});

app.get('/api/schedules/active-now', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const settings = loadSettings();
  const now = new Date();
  const today = getTodayDateString(now, settings.timeZone);
  const hhmm = getCurrentTimeString(now, settings.timeZone).slice(0, 5);
  const dow = getDayOfWeekFromIsoDate(today);
  const isHoliday = !settings.effectiveDays.includes(dow as DayOfWeek);
  const enriched = enrichSessionWithPermissions(req.session!, settings);

  const toMin = (t: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(t.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
  };
  const nowMin = toMin(hhmm);
  const allToday = (store.teacherSchedules ?? []).filter((s) => s.active && s.dayOfWeek === dow);
  const isActiveNow = (s: { startTime: string; endTime: string }) => {
    const st = toMin(s.startTime);
    const en = toMin(s.endTime);
    return st >= 0 && en >= 0 && nowMin >= st - 15 && nowMin <= en + 15;
  };

  const allActiveNow = allToday.filter(isActiveNow);
  const matchesMe = (s: { userId?: string; personId?: string; teacherName?: string }) => {
    if (s.userId && s.userId === req.session!.userId) return true;
    if (enriched?.personId && s.personId === enriched.personId) return true;
    return Boolean(
      s.teacherName && s.teacherName.trim().toLowerCase() === req.session!.name.trim().toLowerCase()
    );
  };
  const myToday = allToday.filter(matchesMe);
  const myActiveNow = myToday.filter(isActiveNow);

  res.json({
    date: today,
    timeHHmm: hhmm,
    dayOfWeek: dow,
    dayLabel: DAY_OF_WEEK_LABELS[dow] ?? '',
    isHoliday,
    canScanAll: req.session!.role === 'admin' || Boolean(enriched?.unrestrictedOfficer),
    myActiveNow,
    myTodayCount: myToday.length,
    allActiveNow: req.session!.role === 'admin' ? allActiveNow : [],
    activeClassNames: Array.from(new Set(allActiveNow.map((s) => s.className))).sort((a, b) =>
      a.localeCompare(b, 'id', { numeric: true })
    ),
  });
});

app.post('/api/schedules/import-preview', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const rawBase64 = String(req.body?.base64 ?? '').trim();
  const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
  if (!rawBase64) {
    res.status(400).json({ error: 'Berkas Excel jadwal guru tidak ditemukan.' });
    return;
  }
  const cleanB64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(Buffer.from(cleanB64, 'base64'), { type: 'buffer' });
  } catch {
    res.status(400).json({ error: 'Format berkas tidak dapat dibaca. Gunakan .xlsx, .xls, atau .csv.' });
    return;
  }
  const preferredSheetName =
    wb.SheetNames.find((n) => n.toLowerCase().includes('jadwal')) ||
    wb.SheetNames.find((n) => n.toLowerCase().includes('mapel') || n.toLowerCase().includes('pelajaran')) ||
    wb.SheetNames.find((n) => n.toLowerCase() !== 'petunjuk') ||
    wb.SheetNames[0];
  if (!preferredSheetName) {
    res.status(400).json({ error: 'Berkas Excel kosong (tidak ada sheet).' });
    return;
  }
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[preferredSheetName], {
    defval: '',
  });
  const headersNorm = Object.keys(rows[0] ?? {}).map((k) =>
    k.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  );
  const isSubjectSummarySheet =
    preferredSheetName.toLowerCase().includes('mapel') ||
    preferredSheetName.toLowerCase().includes('pelajaran') ||
    (headersNorm.includes('matapelajaran') && headersNorm.includes('gurupengampu')) ||
    (headersNorm.includes('jumlahsesi') && !headersNorm.includes('jammulai'));

  const store = loadStore();
  const settings = loadSettings();
  const teachers = store.people.filter((p) => p.type === 'guru');
  const { entries, errors } = isSubjectSummarySheet
    ? parseImportedSubjectRows(rows, teachers, store.users, settings.effectiveDays)
    : parseImportedScheduleRows(rows, teachers, store.users);

  const conflicts = analyzeScheduleImportConflicts(
    entries,
    store.teacherSchedules ?? [],
    settings.effectiveDays,
    mode
  );

  res.json({
    ok: true,
    mode,
    sheetRead: preferredSheetName,
    isSubjectSummarySheet,
    totalParsed: entries.length,
    errors: errors.slice(0, 20),
    skipped: errors.length,
    conflicts,
  });
});

app.post('/api/sheets/push-schedules', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  if (isReadOnlySheetSync(settings)) {
    res.json({
      ok: false,
      blockedByReadOnly: true,
      message: 'Pengiriman tabel Jadwal_Guru ditahan karena mode proteksi Google Spreadsheet masih Read-Only.',
      hint: 'Agar aman menambahkan tab Jadwal_Guru, Mata_Pelajaran, dan Acara_Khusus tanpa menimpa data lama, buka menu Excel & Sheets → ubah mode ke "Append-Only (Tambah Baru)", simpan, lalu perbarui Code.gs v4 di Apps Script.',
    });
    return;
  }

  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({
      ok: false,
      message: diag.error || 'URL Web App Google Apps Script belum valid.',
      hint: diag.hint,
    });
    return;
  }

  const store = loadStore();
  const payload = buildScheduleSpreadsheetPayload(store, settings, req.session!.name);
  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      ...payload,
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    30000
  );

  if (!result.ok) {
    appendAuditLog({
      category: 'schedule',
      action: 'Kirim tabel jadwal guru ke Google Spreadsheet gagal',
      actorId: req.session!.userId,
      actorName: req.session!.name,
      actorRole: req.session!.role,
      targetType: 'spreadsheet',
      targetName: 'Jadwal_Guru / Mata_Pelajaran / Acara_Khusus',
      detail: result.error || 'Gagal menghubungi Apps Script.',
      status: 'error',
      ip: req.ip,
    });
    res.json({
      ok: false,
      message: result.error || 'Gagal mengirim tabel jadwal ke Google Spreadsheet.',
      hint: result.hint,
    });
    return;
  }

  const data = (result.data ?? {}) as Record<string, unknown>;
  const blockedByReadOnly = data.blockedByReadOnly === true;
  if (blockedByReadOnly) {
    res.json({
      ok: false,
      blockedByReadOnly: true,
      message: String(data.error || 'Skrip Apps Script masih berada di mode Read-Only.'),
      hint: 'Pastikan Code.gs di Google Apps Script sudah memakai versi Mode Append-Only (bukan Read-Only), lalu lakukan Deploy → Versi baru.',
    });
    return;
  }

  const written = (data.written && typeof data.written === 'object' ? data.written : {}) as Record<
    string,
    { added?: number; skippedExisting?: number; total?: number } | number
  >;
  if (Object.keys(written).length === 0) {
    res.json({
      ok: false,
      outdatedScript: true,
      message: 'Skrip Google Apps Script Anda masih versi lama sehingga belum mengenali perintah pengiriman tabel Jadwal_Guru.',
      hint: 'Salin Code.gs terbaru (v5) dari panel Panduan Izin Apps Script, jalankan otorisasiIzinDriveDanSheets() sekali, lalu Deploy → Kelola deployment → Edit → Versi baru.',
    });
    return;
  }
  const spreadsheetUrl =
    typeof data.spreadsheetUrl === 'string' && isValidSafeHttpUrl(data.spreadsheetUrl)
      ? data.spreadsheetUrl
      : settings.sheetsSpreadsheetUrl || undefined;
  const scheduleTabPresent = data.scheduleTabPresent === true || Boolean(written.Jadwal_Guru);

  const summaryParts = ['Jadwal_Guru', 'Mata_Pelajaran', 'Acara_Khusus'].map((tab) => {
    const info = written[tab];
    if (info === undefined) return `${tab}: dilewati`;
    if (typeof info === 'number') return `${tab}: +${info} baris`;
    return `${tab}: +${info.added ?? 0} baru (${info.skippedExisting ?? 0} lama aman)`;
  });

  appendAuditLog({
    category: 'schedule',
    action: 'Kirim tabel jadwal guru & mapel ke Google Spreadsheet',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'spreadsheet',
    targetName: 'Jadwal_Guru / Mata_Pelajaran / Acara_Khusus',
    detail: summaryParts.join(' · '),
    status: 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    message: `Tabel Jadwal_Guru, Mata_Pelajaran, dan Acara_Khusus berhasil dikirim secara Append-Only (${summaryParts.join(' · ')}). Data lama tidak diubah.`,
    written,
    scheduleTabPresent,
    spreadsheetUrl,
  });
});

app.post('/api/sheets/pull-schedules', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const settings = loadSettings();
  const webhookUrl = String(settings.appsScriptWebhookUrl ?? '').trim();
  const diag = diagnoseAppsScriptUrl(webhookUrl);
  if (!diag.ok) {
    res.status(400).json({
      ok: false,
      message: diag.error || 'URL Web App Google Apps Script belum valid.',
      hint: diag.hint,
    });
    return;
  }

  const result = await fetchAppsScriptJson(
    webhookUrl,
    {
      action: 'pull_schedules',
      ...(settings.sheetsSecret ? { secret: settings.sheetsSecret } : {}),
    },
    30000
  );

  if (!result.ok) {
    res.json({
      ok: false,
      message: result.error || 'Gagal menarik jadwal guru dari Google Spreadsheet.',
      hint: result.hint,
    });
    return;
  }

  const rows = Array.isArray(result.data?.jadwalGuru)
    ? (result.data!.jadwalGuru as Array<Record<string, unknown>>)
    : [];

  if (rows.length === 0) {
    res.json({
      ok: true,
      added: 0,
      updated: 0,
      skipped: 0,
      errors: [],
      totalSchedules: (loadStore().teacherSchedules ?? []).length,
      message: 'Tab Jadwal_Guru di Spreadsheet belum berisi baris jadwal (atau belum dibuat). Gunakan tombol "Kirim ke Spreadsheet" setelah mode Append-Only aktif.',
    });
    return;
  }

  const store = loadStore();
  const teachers = store.people.filter((p) => p.type === 'guru');
  const { entries, errors } = parseImportedScheduleRows(rows, teachers, store.users);

  let added = 0;
  let updated = 0;
  const existing = [...(store.teacherSchedules ?? [])];
  for (const incoming of entries) {
    const idx = existing.findIndex(
      (cur) =>
        (incoming.id && cur.id === incoming.id) ||
        (cur.teacherName.trim().toLowerCase() === incoming.teacherName.trim().toLowerCase() &&
          cur.dayOfWeek === incoming.dayOfWeek &&
          cur.className.trim().toLowerCase() === incoming.className.trim().toLowerCase() &&
          cur.startTime === incoming.startTime)
    );
    if (idx >= 0) {
      existing[idx] = { ...incoming, id: existing[idx].id, createdAt: existing[idx].createdAt };
      updated += 1;
    } else {
      existing.push(incoming);
      added += 1;
    }
  }
  store.teacherSchedules = existing;
  saveStore(store, true);

  appendAuditLog({
    category: 'schedule',
    action: 'Tarik tabel Jadwal_Guru dari Google Spreadsheet',
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule',
    targetName: 'Jadwal_Guru',
    detail: `+${added} baru, ${updated} diperbarui, ${errors.length} dilewati.`,
    status: errors.length > 0 ? 'warning' : 'ok',
    ip: req.ip,
  });

  res.json({
    ok: true,
    added,
    updated,
    skipped: errors.length,
    errors: errors.slice(0, 20),
    totalSchedules: store.teacherSchedules.length,
    message: `Berhasil menarik dari tab Jadwal_Guru: +${added} baru, ${updated} diperbarui${errors.length > 0 ? `, ${errors.length} dilewati` : ''}.`,
  });
});

app.post('/api/schedule-overrides', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const ev = sanitizeScheduleOverrideEvent((req.body ?? {}) as Record<string, unknown>, req.session!.name);
  if (!ev) {
    res.status(400).json({ error: 'Tanggal (YYYY-MM-DD) dan judul acara khusus wajib diisi.' });
    return;
  }
  const store = loadStore();
  store.scheduleOverrides = [ev, ...(store.scheduleOverrides ?? [])];
  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: `Acara khusus: ${ev.title}`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule_override',
    targetId: ev.id,
    targetName: ev.title,
    detail: `${ev.date} · ${SCHEDULE_OVERRIDE_TYPE_LABELS[ev.type]}`,
    status: 'ok',
    ip: req.ip,
  });
  res.status(201).json({ ok: true, override: ev });
});

app.put('/api/schedule-overrides/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const list = store.scheduleOverrides ?? [];
  const idx = list.findIndex((o) => o.id === id);
  if (idx < 0) {
    res.status(404).json({ error: 'Acara khusus tidak ditemukan.' });
    return;
  }
  const updated = sanitizeScheduleOverrideEvent({ ...list[idx], ...(req.body ?? {}) }, req.session!.name, id);
  if (!updated) {
    res.status(400).json({ error: 'Data acara khusus tidak valid.' });
    return;
  }
  list[idx] = updated;
  store.scheduleOverrides = list;
  saveStore(store, true);
  appendAuditLog({
    category: 'schedule',
    action: `Ubah acara khusus: ${updated.title}`,
    actorId: req.session!.userId,
    actorName: req.session!.name,
    actorRole: req.session!.role,
    targetType: 'schedule_override',
    targetId: updated.id,
    targetName: updated.title,
    detail: `${updated.date} · ${SCHEDULE_OVERRIDE_TYPE_LABELS[updated.type]}`,
    status: 'ok',
    ip: req.ip,
  });
  res.json({ ok: true, override: updated });
});

app.delete('/api/schedule-overrides/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = req.params.id;
  const store = loadStore();
  const removed = (store.scheduleOverrides ?? []).find((o) => o.id === id);
  store.scheduleOverrides = (store.scheduleOverrides ?? []).filter((o) => o.id !== id);
  saveStore(store, true);
  if (removed) {
    appendAuditLog({
      category: 'schedule',
      action: `Hapus acara khusus: ${removed.title}`,
      actorId: req.session!.userId,
      actorName: req.session!.name,
      actorRole: req.session!.role,
      targetType: 'schedule_override',
      targetId: id,
      targetName: removed.title,
      detail: `${removed.date}`,
      status: 'warning',
      ip: req.ip,
    });
  }
  res.json({ ok: true });
});

// =========================================================
// Kotak Saran & Masukan (Pengguna / Petugas & Orang Tua)
// =========================================================

app.get('/api/feedback', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.feedback ?? [];
  const role = req.session!.role;
  if (role === 'admin') {
    res.json({ feedback: list });
    return;
  }
  const ownerId = role === 'orang_tua' ? req.session!.studentId : req.session!.userId;
  res.json({
    feedback: list.filter((f) => f.senderRole === role && f.senderUserId === ownerId),
  });
});

app.post('/api/feedback', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const message = String(req.body?.message ?? '').trim().slice(0, 1000);
  if (message.length < 5) {
    res.status(400).json({ error: 'Tuliskan saran atau masukan minimal 5 karakter.' });
    return;
  }

  const rawRating = Number(req.body?.rating ?? 5);
  const rating = Number.isFinite(rawRating)
    ? Math.min(5, Math.max(1, Math.round(rawRating)))
    : 5;
  const category = sanitizeFeedbackCategory(req.body?.category);
  const session = req.session!;
  const store = loadStore();

  let senderUserId = session.userId;
  let senderName = session.name || session.username || 'Pengguna';
  let senderDetail = session.assignedClass || '';
  let senderPhone = '';

  if (session.role === 'orang_tua') {
    const student = store.people.find((p) => p.id === session.studentId);
    senderUserId = session.studentId || session.userId;
    senderName = student?.parentName?.trim() || session.name || 'Orang Tua / Wali';
    senderDetail = student
      ? `Wali dari ${student.name} (${student.className})`
      : session.studentName || 'Orang Tua / Wali';
    senderPhone = student?.phone || '';
  } else {
    const staffUser = store.users.find((u) => u.id === session.userId);
    senderPhone = staffUser?.phone || '';
    if (!senderDetail) {
      senderDetail =
        session.role === 'admin'
          ? 'Admin Madrasah'
          : session.role === 'petugas'
            ? 'Petugas / Guru Mapel'
            : 'Wali Kelas';
    }
  }

  const now = new Date().toISOString();
  const entry: FeedbackEntry = {
    id: `fb-${crypto.randomBytes(5).toString('hex')}`,
    senderRole: session.role,
    senderUserId,
    senderName: senderName.slice(0, 120),
    senderDetail: senderDetail.slice(0, 140),
    senderPhone: senderPhone.slice(0, 40),
    rating,
    category,
    message,
    status: 'Baru',
    adminNote: '',
    createdAt: now,
    updatedAt: now,
  };

  store.feedback = [entry, ...(store.feedback ?? [])].slice(0, 500);
  saveStore(store, false);

  broadcastDomainEvent('feedback_updated', {
    studentId: session.role === 'orang_tua' ? senderUserId : undefined,
    senderUserId: session.role !== 'orang_tua' ? senderUserId : undefined,
    summary: `Saran baru (${rating}/5) dari ${entry.senderName}`,
  });

  res.status(201).json({ ok: true, entry });
});

app.patch('/api/feedback/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.feedback ?? [];
  const target = list.find((f) => f.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Saran tidak ditemukan.' });
    return;
  }

  if (req.body?.status !== undefined) {
    target.status = sanitizeFeedbackStatus(req.body.status);
  }
  if (typeof req.body?.adminNote === 'string') {
    target.adminNote = req.body.adminNote.trim().slice(0, 600);
  }
  target.updatedAt = new Date().toISOString();
  store.feedback = list;
  saveStore(store, false);

  broadcastDomainEvent('feedback_updated', {
    studentId: target.senderRole === 'orang_tua' ? target.senderUserId : undefined,
    senderUserId: target.senderRole !== 'orang_tua' ? target.senderUserId : undefined,
    summary: `Tanggapan saran diperbarui (${target.status})`,
  });

  res.json({ ok: true, entry: target });
});

app.delete('/api/feedback/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.feedback ?? [];
  const idx = list.findIndex((f) => f.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Saran tidak ditemukan.' });
    return;
  }
  const [removed] = list.splice(idx, 1);
  store.feedback = list;
  saveStore(store, false);

  broadcastDomainEvent('feedback_updated', {
    studentId: removed.senderRole === 'orang_tua' ? removed.senderUserId : undefined,
    senderUserId: removed.senderRole !== 'orang_tua' ? removed.senderUserId : undefined,
    summary: 'Saran dihapus',
  });

  res.json({ ok: true });
});

// =========================================================
// Pengajuan Perubahan Data Siswa/Guru oleh Wali Kelas (Persetujuan Admin)
// =========================================================

app.get('/api/change-requests', requireRole('admin', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.changeRequests ?? [];
  if (req.session!.role === 'admin') {
    res.json({ changeRequests: list });
    return;
  }
  const assignedClass = req.session!.assignedClass;
  res.json({
    changeRequests: list.filter(
      (r) =>
        r.requestedByUserId === req.session!.userId ||
        (Boolean(assignedClass) && r.assignedClass === assignedClass)
    ),
  });
});

app.post('/api/change-requests', requireRole('wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const rawAction = String(req.body?.action ?? '').trim().toLowerCase();
  if (rawAction !== 'add' && rawAction !== 'update' && rawAction !== 'delete') {
    res.status(400).json({ error: 'Jenis pengajuan tidak valid (add/update/delete).' });
    return;
  }
  const action = rawAction as ChangeRequestAction;
  const session = req.session!;
  const assignedClass = session.assignedClass?.trim() || '';
  if (!assignedClass) {
    res.status(400).json({ error: 'Akun wali kelas belum memiliki kelas/unit binaan.' });
    return;
  }

  const store = loadStore();
  const reason = String(req.body?.reason ?? '').trim().slice(0, 400);
  const incoming = (req.body?.data ?? {}) as Record<string, unknown>;
  const targetPersonId = String(req.body?.targetPersonId ?? '').trim();
  const staffScope = isStaffSupervisionScope(assignedClass);
  const now = new Date().toISOString();

  let requestEntry: DataChangeRequest;

  if (action === 'add') {
    const name = String(incoming.name ?? '').trim().slice(0, 120);
    const code = String(incoming.code ?? '').trim().slice(0, 40);
    if (!name || !code) {
      res.status(400).json({ error: 'Nama lengkap dan NISN/NIP wajib diisi.' });
      return;
    }

    let type = parsePersonType(incoming.type);
    let className = String(incoming.className ?? '').trim().slice(0, 60);
    if (!staffScope) {
      type = 'siswa';
      className = assignedClass;
    } else {
      if (assignedClass === 'Dewan Guru') {
        type = 'guru';
        className = 'Dewan Guru';
      } else if (assignedClass === 'Staf TU / Tendik') {
        type = 'tendik';
        className = 'Staf TU / Tendik';
      } else {
        if (type === 'siswa') type = 'guru';
        className = getDefaultClassNameForType(type, className || assignedClass);
      }
    }

    const rawPhoto = typeof incoming.photoUrl === 'string' && isSafeAssetSrc(incoming.photoUrl) ? incoming.photoUrl : '';
    const proposedData: PersonChangePayload = {
      type,
      code,
      name,
      gender: incoming.gender === 'P' ? 'P' : 'L',
      className,
      phone: String(incoming.phone ?? '').trim().slice(0, 40),
      parentName: String(incoming.parentName ?? '').trim().slice(0, 120),
      homeroomTeacher: String(incoming.homeroomTeacher ?? session.name ?? '').trim().slice(0, 120),
      homeroomPhone: String(incoming.homeroomPhone ?? '').trim().slice(0, 40),
      photoUrl: rawPhoto,
      active: true,
    };

    requestEntry = {
      id: `cr-${crypto.randomBytes(5).toString('hex')}`,
      action: 'add',
      targetName: name,
      targetCode: code,
      targetClass: className,
      proposedData,
      reason: reason || 'Pengajuan tambah data baru oleh wali kelas/pengawas.',
      requestedByUserId: session.userId,
      requestedByName: session.name,
      requestedByRole: session.role as Exclude<typeof session.role, 'orang_tua'>,
      assignedClass,
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: now,
      updatedAt: now,
    };
  } else {
    const target = store.people.find((p) => p.id === targetPersonId);
    if (!target) {
      res.status(404).json({ error: 'Data siswa/guru tidak ditemukan.' });
      return;
    }
    if (!matchesAssignedScope(target.className, assignedClass, target.type)) {
      res.status(403).json({ error: 'Anda hanya dapat mengajukan perubahan untuk kelas/unit binaan Anda.' });
      return;
    }

    const beforeSnapshot: Partial<PersonRecord> = {
      type: target.type,
      code: target.code,
      name: target.name,
      gender: target.gender,
      className: target.className,
      phone: target.phone,
      parentName: target.parentName ?? '',
      homeroomTeacher: target.homeroomTeacher ?? '',
      homeroomPhone: target.homeroomPhone ?? '',
      active: target.active,
    };

    if (action === 'update') {
      const name = String(incoming.name ?? target.name).trim().slice(0, 120);
      const code = String(incoming.code ?? target.code).trim().slice(0, 40);
      if (!name || !code) {
        res.status(400).json({ error: 'Nama lengkap dan NISN/NIP tidak boleh kosong.' });
        return;
      }
      const nextPhoto =
        typeof incoming.photoUrl === 'string' && isSafeAssetSrc(incoming.photoUrl)
          ? incoming.photoUrl
          : target.photoUrl;
      const proposedData: PersonChangePayload = {
        type: target.type,
        code,
        name,
        gender: incoming.gender === 'P' ? 'P' : incoming.gender === 'L' ? 'L' : target.gender,
        className: target.className,
        phone: incoming.phone !== undefined ? String(incoming.phone).trim().slice(0, 40) : target.phone,
        parentName:
          incoming.parentName !== undefined ? String(incoming.parentName).trim().slice(0, 120) : (target.parentName ?? ''),
        homeroomTeacher:
          incoming.homeroomTeacher !== undefined
            ? String(incoming.homeroomTeacher).trim().slice(0, 120)
            : (target.homeroomTeacher ?? ''),
        homeroomPhone:
          incoming.homeroomPhone !== undefined
            ? String(incoming.homeroomPhone).trim().slice(0, 40)
            : (target.homeroomPhone ?? ''),
        photoUrl: nextPhoto,
        active: typeof incoming.active === 'boolean' ? incoming.active : target.active,
      };

      requestEntry = {
        id: `cr-${crypto.randomBytes(5).toString('hex')}`,
        action: 'update',
        targetPersonId: target.id,
        targetName: target.name,
        targetCode: target.code,
        targetClass: target.className,
        beforeSnapshot,
        proposedData,
        reason: reason || 'Pembaruan data oleh wali kelas/pengawas.',
        requestedByUserId: session.userId,
        requestedByName: session.name,
        requestedByRole: session.role as Exclude<typeof session.role, 'orang_tua'>,
        assignedClass,
        status: 'Menunggu',
        reviewedBy: '',
        reviewNote: '',
        createdAt: now,
        updatedAt: now,
      };
    } else {
      requestEntry = {
        id: `cr-${crypto.randomBytes(5).toString('hex')}`,
        action: 'delete',
        targetPersonId: target.id,
        targetName: target.name,
        targetCode: target.code,
        targetClass: target.className,
        beforeSnapshot,
        reason: reason || 'Pengajuan hapus data oleh wali kelas/pengawas.',
        requestedByUserId: session.userId,
        requestedByName: session.name,
        requestedByRole: session.role as Exclude<typeof session.role, 'orang_tua'>,
        assignedClass,
        status: 'Menunggu',
        reviewedBy: '',
        reviewNote: '',
        createdAt: now,
        updatedAt: now,
      };
    }
  }

  store.changeRequests = [requestEntry, ...(store.changeRequests ?? [])].slice(0, 400);
  saveStore(store, false);

  broadcastDomainEvent('change_requests_updated', {
    senderUserId: session.userId,
    summary: `Pengajuan ${action === 'add' ? 'tambah' : action === 'update' ? 'ubah' : 'hapus'} data ${requestEntry.targetName}`,
  });

  res.status(201).json({ ok: true, request: requestEntry });
});

app.post('/api/change-requests/approve-all-safe', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.changeRequests ?? [];
  const duplicates = analyzeChangeRequestDuplicates(list, store.people);
  const now = new Date().toISOString();
  let approvedCount = 0;
  const skippedIds: string[] = [];

  for (const target of list) {
    if (target.status !== 'Menunggu') continue;
    const info = duplicates.get(target.id);
    if (info?.hasConflict) {
      skippedIds.push(target.id);
      continue;
    }

    let ok = false;
    if (target.action === 'add' && target.proposedData) {
      const d = target.proposedData;
      const pType = d.type ?? 'siswa';
      const pCode = (d.code ?? '').trim();
      const prefix = getQrPrefixForType(pType);
      const existsQr = new Set(store.people.map((p) => p.qrValue.toLowerCase()));
      let qrValue = `MABH-${prefix}-${pCode}`;
      if (existsQr.has(qrValue.toLowerCase())) {
        qrValue = `MABH-${prefix}-${pCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      }
      store.people.unshift({
        id: `${pType.slice(0, 1)}-${crypto.randomBytes(5).toString('hex')}`,
        type: pType,
        code: pCode,
        name: (d.name ?? target.targetName).trim(),
        gender: d.gender === 'P' ? 'P' : 'L',
        className: (d.className ?? target.targetClass).trim(),
        phone: (d.phone ?? '').trim(),
        parentName: (d.parentName ?? '').trim(),
        homeroomTeacher: (d.homeroomTeacher ?? '').trim(),
        homeroomPhone: (d.homeroomPhone ?? '').trim(),
        photoUrl: typeof d.photoUrl === 'string' && isSafeAssetSrc(d.photoUrl) ? d.photoUrl : '',
        qrValue,
        active: d.active !== false,
        createdAt: now,
        updatedAt: now,
      });
      ok = true;
    } else if (target.action === 'update' && target.targetPersonId && target.proposedData) {
      const person = store.people.find((p) => p.id === target.targetPersonId);
      if (person) {
        const d = target.proposedData;
        if (d.code !== undefined && d.code.trim()) person.code = d.code.trim();
        if (d.name !== undefined && d.name.trim()) person.name = d.name.trim();
        if (d.gender === 'L' || d.gender === 'P') person.gender = d.gender;
        if (d.className !== undefined && d.className.trim()) person.className = d.className.trim();
        if (d.phone !== undefined) person.phone = d.phone.trim();
        if (d.parentName !== undefined) person.parentName = d.parentName.trim();
        if (d.homeroomTeacher !== undefined) person.homeroomTeacher = d.homeroomTeacher.trim();
        if (d.homeroomPhone !== undefined) person.homeroomPhone = d.homeroomPhone.trim();
        if (typeof d.photoUrl === 'string' && isSafeAssetSrc(d.photoUrl)) person.photoUrl = d.photoUrl;
        if (typeof d.active === 'boolean') person.active = d.active;
        person.updatedAt = now;
        for (const att of store.attendance) {
          if (att.personId === person.id) {
            att.name = person.name;
            att.code = person.code;
            att.className = person.className;
          }
        }
        for (const lv of store.leaves) {
          if (lv.personId === person.id) {
            lv.name = person.name;
            lv.code = person.code;
            lv.className = person.className;
          }
        }
        ok = true;
      }
    } else if (target.action === 'delete' && target.targetPersonId) {
      const idx = store.people.findIndex((p) => p.id === target.targetPersonId);
      if (idx >= 0) {
        store.people.splice(idx, 1);
        ok = true;
      }
    }

    if (ok) {
      target.status = 'Disetujui';
      target.reviewedBy = req.session!.name;
      target.reviewNote = 'Disetujui massal (tanpa duplikat data orang).';
      target.updatedAt = now;
      approvedCount++;
    } else {
      skippedIds.push(target.id);
    }
  }

  store.changeRequests = list;
  if (approvedCount > 0) {
    saveStore(store, true);
    broadcastDomainEvent('people_updated', {
      summary: `Setujui massal ${approvedCount} pengajuan perubahan data`,
    });
    broadcastDomainEvent('change_requests_updated', {
      summary: `${approvedCount} pengajuan disetujui massal`,
    });
    scheduleAutoSheetsSync(`Setujui massal ${approvedCount} perubahan data`);
  }

  res.json({
    ok: true,
    approvedCount,
    skippedConflictCount: skippedIds.length,
    skippedIds,
    message:
      approvedCount > 0
        ? `${approvedCount} pengajuan bersih berhasil disetujui.${skippedIds.length > 0 ? ` ${skippedIds.length} pengajuan duplikat dilewati untuk ditinjau manual.` : ''}`
        : skippedIds.length > 0
          ? `Seluruh ${skippedIds.length} pengajuan memiliki duplikat/konflik dan perlu ditinjau manual terlebih dahulu.`
          : 'Tidak ada pengajuan menunggu yang perlu diproses.',
  });
});

app.patch('/api/change-requests/:id/review', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.changeRequests ?? [];
  const target = list.find((r) => r.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Pengajuan perubahan tidak ditemukan.' });
    return;
  }
  if (target.status !== 'Menunggu') {
    res.status(400).json({ error: `Pengajuan ini sudah berstatus ${target.status}.` });
    return;
  }

  const decision = String(req.body?.decision ?? '').trim();
  if (decision !== 'Disetujui' && decision !== 'Ditolak') {
    res.status(400).json({ error: 'Keputusan wajib Disetujui atau Ditolak.' });
    return;
  }
  const duplicateMap = analyzeChangeRequestDuplicates(list, store.people);
  const targetConflict = duplicateMap.get(target.id);
  const reviewNote = String(req.body?.reviewNote ?? '').trim().slice(0, 400);
  const now = new Date().toISOString();
  target.status = decision;
  target.reviewedBy = req.session!.name;
  target.reviewNote = reviewNote;
  target.updatedAt = now;

  let applied = false;
  let syncReason = '';
  const autoRejectedIds: string[] = [];

  if (decision === 'Disetujui') {
    if (target.action === 'add' && target.proposedData) {
      const d = target.proposedData;
      const pType = d.type ?? 'siswa';
      const pCode = (d.code ?? '').trim();
      const prefix = getQrPrefixForType(pType);
      const existsQr = new Set(store.people.map((p) => p.qrValue.toLowerCase()));
      let qrValue = `MABH-${prefix}-${pCode}`;
      if (existsQr.has(qrValue.toLowerCase())) {
        qrValue = `MABH-${prefix}-${pCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      }
      const newPerson: PersonRecord = {
        id: `${pType.slice(0, 1)}-${crypto.randomBytes(5).toString('hex')}`,
        type: pType,
        code: pCode,
        name: (d.name ?? target.targetName).trim(),
        gender: d.gender === 'P' ? 'P' : 'L',
        className: (d.className ?? target.targetClass).trim(),
        phone: (d.phone ?? '').trim(),
        parentName: (d.parentName ?? '').trim(),
        homeroomTeacher: (d.homeroomTeacher ?? '').trim(),
        homeroomPhone: (d.homeroomPhone ?? '').trim(),
        photoUrl: typeof d.photoUrl === 'string' && isSafeAssetSrc(d.photoUrl) ? d.photoUrl : '',
        qrValue,
        active: d.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      store.people.unshift(newPerson);
      applied = true;
      syncReason = `Setujui tambah ${newPerson.name}`;
    } else if (target.action === 'update' && target.targetPersonId && target.proposedData) {
      const person = store.people.find((p) => p.id === target.targetPersonId);
      if (!person) {
        res.status(404).json({ error: 'Data target sudah tidak ada di direktori.' });
        return;
      }
      const d = target.proposedData;
      if (d.code !== undefined && d.code.trim()) person.code = d.code.trim();
      if (d.name !== undefined && d.name.trim()) person.name = d.name.trim();
      if (d.gender === 'L' || d.gender === 'P') person.gender = d.gender;
      if (d.className !== undefined && d.className.trim()) person.className = d.className.trim();
      if (d.phone !== undefined) person.phone = d.phone.trim();
      if (d.parentName !== undefined) person.parentName = d.parentName.trim();
      if (d.homeroomTeacher !== undefined) person.homeroomTeacher = d.homeroomTeacher.trim();
      if (d.homeroomPhone !== undefined) person.homeroomPhone = d.homeroomPhone.trim();
      if (typeof d.photoUrl === 'string' && isSafeAssetSrc(d.photoUrl)) person.photoUrl = d.photoUrl;
      if (typeof d.active === 'boolean') person.active = d.active;
      person.updatedAt = now;

      // Keep attendance & leave display fields aligned with updated master record
      for (const att of store.attendance) {
        if (att.personId === person.id) {
          att.name = person.name;
          att.code = person.code;
          att.className = person.className;
        }
      }
      for (const lv of store.leaves) {
        if (lv.personId === person.id) {
          lv.name = person.name;
          lv.code = person.code;
          lv.className = person.className;
        }
      }
      applied = true;
      syncReason = `Setujui ubah ${person.name}`;
    } else if (target.action === 'delete' && target.targetPersonId) {
      const idx = store.people.findIndex((p) => p.id === target.targetPersonId);
      if (idx < 0) {
        res.status(404).json({ error: 'Data target sudah tidak ada di direktori.' });
        return;
      }
      const [removed] = store.people.splice(idx, 1);
      applied = true;
      syncReason = `Setujui hapus ${removed.name}`;
    }

    // Automatically reject duplicate pending change requests for the same person
    if (applied && targetConflict?.duplicatePendingIds?.length) {
      const dupSet = new Set(targetConflict.duplicatePendingIds);
      for (const other of list) {
        if (!dupSet.has(other.id) || other.status !== 'Menunggu') continue;
        other.status = 'Ditolak';
        other.reviewedBy = req.session!.name;
        other.reviewNote = `Otomatis ditolak karena pengajuan lain (${target.action}) untuk ${target.targetName} telah disetujui.`;
        other.updatedAt = now;
        autoRejectedIds.push(other.id);
      }
    }
  }

  store.changeRequests = list;
  saveStore(store, applied);

  if (applied) {
    broadcastDomainEvent('people_updated', {
      className: target.targetClass,
      summary: syncReason,
    });
    scheduleAutoSheetsSync(syncReason);
  }
  broadcastDomainEvent('change_requests_updated', {
    senderUserId: target.requestedByUserId,
    summary: `Pengajuan ${target.targetName} ${decision}${autoRejectedIds.length > 0 ? ` (${autoRejectedIds.length} duplikat otomatis ditolak)` : ''}`,
  });

  res.json({
    ok: true,
    request: target,
    applied,
    autoRejectedIds,
    autoRejectedCount: autoRejectedIds.length,
  });
});

app.delete('/api/change-requests/:id', requireRole('admin', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const list = store.changeRequests ?? [];
  const idx = list.findIndex((r) => r.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
    return;
  }
  const target = list[idx];
  if (req.session!.role === 'wali_kelas') {
    if (target.requestedByUserId !== req.session!.userId || target.status !== 'Menunggu') {
      res.status(403).json({ error: 'Hanya dapat membatalkan pengajuan milik sendiri yang masih menunggu.' });
      return;
    }
  }
  list.splice(idx, 1);
  store.changeRequests = list;
  saveStore(store, false);
  broadcastDomainEvent('change_requests_updated', {
    senderUserId: target.requestedByUserId,
    summary: 'Pengajuan dibatalkan/dihapus',
  });
  res.json({ ok: true });
});

app.get('/api/backups/daily', requireRole('admin', 'petugas', 'wali_kelas'), (req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const isWali = req.session!.role === 'wali_kelas';
  const assignedClass = req.session!.assignedClass;
  if (isWali) {
    const scopedAtt = store.attendance.filter((a) =>
      matchesAssignedScope(a.className, assignedClass, a.personType)
    );
    res.json({
      archives: [],
      activeDates: summarizeAttendanceDates(scopedAtt),
      totalRecords: scopedAtt.length,
    });
    return;
  }
  const summary = listDailyArchiveSummaries(store);
  res.json({
    ...summary,
    totalRecords: store.attendance.length,
  });
});

app.post('/api/backups/daily/snapshot', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const store = loadStore();
  const today = getTodayDateString();
  const written = writeDailyArchiveSnapshots(store, [today], true);
  saveStore(store, true);
  res.json({
    ok: true,
    written,
    ...listDailyArchiveSummaries(store),
    message: `Arsip cadangan harian & berkas Excel lokal berhasil diperbarui (${store.attendance.length} catatan absensi tersimpan).`,
  });
});

app.get('/api/storage/health', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  res.json({ health: getStorageHealth() });
});

app.post('/api/storage/verify', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const health = verifyAndRepairStorage();
  res.json({
    ok: true,
    health,
    message: `Verifikasi selesai: ${health.counts.people} anggota, ${health.counts.attendance} absensi, ${health.dailyArchiveCount} arsip harian terjamin (${health.statusLabel}).`,
  });
});

app.get('/api/storage/backup-full', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const backup = buildFullBackupPayload(sanitizeBackupExport(loadSettings()));
  const today = getTodayDateString();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="cadangan_penuh_absensiqr_${today}.json"`);
  res.send(JSON.stringify(backup, null, 2));
});

app.post('/api/storage/restore-full', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = restoreFullBackupMerge(req.body);
    restartLiveSheetsPullTimer();
    broadcastSettingsUpdated();
    broadcastDomainEvent('people_updated', { summary: 'Pemulihan gabung aman cadangan penuh JSON.' });
    broadcastDomainEvent('attendance_updated', { summary: 'Pemulihan gabung aman cadangan penuh JSON.' });
    broadcastDomainEvent('leaves_updated', { summary: 'Pemulihan gabung aman cadangan penuh JSON.' });
    res.json({
      ok: true,
      result,
      health: getStorageHealth(),
      message: `Pemulihan gabung aman selesai (+${result.peopleAdded} anggota, +${result.attendanceAdded} absensi, +${result.leavesAdded} izin). Cadangan pengaman: ${result.safetySnapshot}.`,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message || 'Gagal memulihkan cadangan penuh.' });
  }
});

let autoBackupRunning = false;
let autoBackupTimer: ReturnType<typeof setInterval> | null = null;

async function runScheduledBackupJob(triggeredBy: string) {
  if (autoBackupRunning) {
    return {
      ok: false,
      message: 'Pencadangan terjadwal sedang berjalan. Tunggu beberapa saat.',
      settings: sanitizeSettingsForClient(loadSettings()),
      snapshots: listScheduledBackupSnapshots(),
    };
  }
  autoBackupRunning = true;
  try {
    const settings = loadSettings();
    const target = sanitizeAutoBackupTarget(settings.autoBackupTarget);
    const retention = sanitizeAutoBackupRetentionCount(settings.autoBackupRetentionCount);
    const frequency = sanitizeAutoBackupFrequency(settings.autoBackupFrequency);
    const backupTime = sanitizeAutoBackupTime(settings.autoBackupTime);
    const enabled = settings.autoBackupEnabled !== false;

    const snapshot = writeScheduledBackupSnapshot(sanitizeBackupExport(settings), retention);
    const nowIso = new Date().toISOString();
    const nextRunAt = computeNextScheduledBackupIso({
      enabled,
      frequency,
      timeHHmm: backupTime,
      lastRunAt: nowIso,
    });

    let ok = true;
    let message = `Cadangan otomatis lokal berhasil disimpan (${snapshot.fileName}, ${snapshot.peopleCount} anggota, SHA-256: ${snapshot.sha256Short}).`;

    if (target === 'local_and_drive') {
      if (isReadOnlySheetSync(settings)) {
        message += ' Arsip Google Drive dilewati otomatis karena mode Read-Only aktif (spreadsheet sumber aman tidak tersentuh).';
      } else if (settings.appsScriptWebhookUrl?.trim()) {
        const driveRes = await runDailyDriveArchive(
          getTodayDateString(new Date(), settings.timeZone),
          triggeredBy,
          settings.sheetsDriveFolderName
        );
        if (driveRes.ok) {
          message += ' Salinan terpisah juga berhasil diarsipkan ke Google Drive.';
        } else {
          ok = false;
          message += ` Catatan Drive: ${driveRes.message}`;
        }
      } else {
        message += ' Hubungkan URL Web App Apps Script untuk menambahkan salinan Google Drive otomatis.';
      }
    } else if (target === 'local_and_cloud') {
      message += ' Cadangan Cloud Firestore dapat disinkronkan oleh Admin melalui kartu Cadangan Cloud Firestore (data sensitif tetap lokal).';
    }

    const saved = saveSheetsStatus({
      autoBackupLastRunAt: nowIso,
      autoBackupLastRunOk: ok,
      autoBackupLastRunMessage: message,
      autoBackupNextRunAt: nextRunAt,
    });
    broadcastSettingsUpdated();

    return {
      ok,
      snapshot,
      message,
      settings: sanitizeSettingsForClient(saved),
      snapshots: listScheduledBackupSnapshots(),
    };
  } catch (err) {
    const msg = (err as Error).message || 'Gagal menjalankan pencadangan otomatis.';
    const saved = saveSheetsStatus({
      autoBackupLastRunAt: new Date().toISOString(),
      autoBackupLastRunOk: false,
      autoBackupLastRunMessage: msg,
    });
    broadcastSettingsUpdated();
    return {
      ok: false,
      message: msg,
      settings: sanitizeSettingsForClient(saved),
      snapshots: listScheduledBackupSnapshots(),
    };
  } finally {
    autoBackupRunning = false;
  }
}

function ensureAutoBackupScheduleTimer() {
  if (autoBackupTimer) {
    clearInterval(autoBackupTimer);
    autoBackupTimer = null;
  }
  const current = loadSettings();
  const enabled = current.autoBackupEnabled !== false;
  if (enabled && !current.autoBackupNextRunAt) {
    const nextIso = computeNextScheduledBackupIso({
      enabled: true,
      frequency: sanitizeAutoBackupFrequency(current.autoBackupFrequency),
      timeHHmm: sanitizeAutoBackupTime(current.autoBackupTime),
      lastRunAt: current.autoBackupLastRunAt || undefined,
    });
    saveSheetsStatus({ autoBackupNextRunAt: nextIso });
  }
  if (!enabled) return;

  autoBackupTimer = setInterval(() => {
    const latest = loadSettings();
    if (latest.autoBackupEnabled === false) return;
    if (isScheduledBackupDue(latest.autoBackupNextRunAt)) {
      void runScheduledBackupJob('Jadwal Otomatis Server');
    }
  }, 60_000);
  autoBackupTimer.unref?.();
}

app.get('/api/storage/scheduled-snapshots', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    snapshots: listScheduledBackupSnapshots(),
    settings: sanitizeSettingsForClient(loadSettings()),
  });
});

app.get('/api/storage/scheduled-snapshots/:filename', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const fileName = String(req.params.filename ?? '');
  const buf = readScheduledBackupSnapshotBuffer(fileName);
  if (!buf) {
    res.status(404).json({ error: 'Berkas snapshot tidak ditemukan.' });
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(buf);
});

app.post('/api/storage/schedule-config', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const enabled = Boolean(body.autoBackupEnabled);
  const target = sanitizeAutoBackupTarget(body.autoBackupTarget);
  const frequency = sanitizeAutoBackupFrequency(body.autoBackupFrequency);
  const timeHHmm = sanitizeAutoBackupTime(body.autoBackupTime);
  const retentionCount = sanitizeAutoBackupRetentionCount(body.autoBackupRetentionCount);
  const folderName =
    typeof body.sheetsDriveFolderName === 'string' && body.sheetsDriveFolderName.trim()
      ? body.sheetsDriveFolderName.trim().slice(0, 120)
      : loadSettings().sheetsDriveFolderName || 'Arsip AbsensiQR MA BAITULHIKMAH';

  const nextRunAt = computeNextScheduledBackupIso({ enabled, frequency, timeHHmm });
  const saved = saveSheetsStatus({
    autoBackupEnabled: enabled,
    autoBackupTarget: target,
    autoBackupFrequency: frequency,
    autoBackupTime: timeHHmm,
    autoBackupRetentionCount: retentionCount,
    autoBackupNextRunAt: nextRunAt,
    sheetsDriveAutoArchive: enabled && target === 'local_and_drive',
    sheetsDriveFolderName: folderName,
  });
  ensureAutoBackupScheduleTimer();
  broadcastSettingsUpdated();

  res.json({
    ok: true,
    settings: sanitizeSettingsForClient(loadSettings()),
    message: enabled
      ? `Jadwal cadangan otomatis aktif (${frequency === 'daily' || frequency === 'weekly' ? `pukul ${timeHHmm} WIB` : frequency}).`
      : 'Jadwal pencadangan otomatis dijeda (cadangan atomik lokal tetap aktif).',
    nextRunAt: saved.autoBackupNextRunAt,
  });
});

app.post('/api/storage/run-scheduled-backup', requireRole('admin'), async (req: AuthenticatedRequest, res: Response) => {
  const outcome = await runScheduledBackupJob(req.session!.name || 'Admin');
  res.json(outcome);
});

app.post('/api/reset/clear-attendance', requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  clearAttendanceOnly();
  broadcastDomainEvent('data_reset', { summary: 'Data absensi aktif dikosongkan; arsip cadangan & Spreadsheet tetap aman.' });
  res.json({
    ok: true,
    message:
      'Data absensi aktif, izin, dan log WA lokal berhasil dikosongkan (cadangan otomatis disimpan). Seluruh riwayat di Google Spreadsheet, pengaturan madrasah, pengguna, aset gambar, tema, token WA, dan data siswa/guru tetap aman.',
  });
});

// Require auth catch-all for unknown /api/* endpoints
app.use('/api', requireAuth, (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

// =========================================================
// STATIC ASSETS / VITE MIDDLEWARE
// =========================================================

async function startServer() {
  // Ensure disk persistence files are booted & synced on startup
  loadSettings();
  loadStore();
  startSseHeartbeat();

  // Lightweight midnight-WIB daily rollover watcher:
  // Archives previous day's records locally & to Spreadsheet before refreshing live daily views.
  let lastWibDate = getTodayDateString();
  const rolloverTimer = setInterval(() => {
    const currentWibDate = getTodayDateString();
    if (currentWibDate !== lastWibDate) {
      const prevWibDate = lastWibDate;
      lastWibDate = currentWibDate;
      try {
        const curStore = loadStore();
        writeDailyArchiveSnapshots(curStore, [prevWibDate], true);
      } catch (err) {
        console.error('Midnight rollover daily snapshot failed:', err);
      }
      broadcastDomainEvent('attendance_updated', {
        summary: `Pergantian hari otomatis (${currentWibDate} WIB) — arsip ${prevWibDate} tersimpan aman.`,
      });
      scheduleAutoSheetsSync(`Arsip otomatis pergantian hari ${prevWibDate} → ${currentWibDate} WIB`);
      const rolloverSettings = loadSettings();
      if (
        !isReadOnlySheetSync(rolloverSettings) &&
        rolloverSettings.sheetsDriveAutoArchive &&
        rolloverSettings.appsScriptWebhookUrl
      ) {
        void runDailyDriveArchive(prevWibDate, 'Arsip Otomatis Tengah Malam').catch((err) => {
          console.error('Midnight Drive archive failed:', err);
        });
      }
    }
  }, 60_000);
  rolloverTimer.unref?.();

  // Periodic read-first + optional append-only backup sync every 15 minutes
  const periodicSyncTimer = setInterval(() => {
    const cur = loadSettings();
    if (!cur.appsScriptWebhookUrl) return;
    if (cur.sheetsLivePullEnabled) {
      // Real-time read-only pulls are already handled by livePullTimer
      if (!isReadOnlySheetSync(cur) && cur.sheetsAutoSync) {
        scheduleAutoSheetsSync('Sinkron berkala otomatis');
      }
      return;
    }
    void performReadOnlySheetPull('Penyegaran Berkala Spreadsheet', { recordStatus: true })
      .catch((err) => console.error('Periodic Spreadsheet pull skipped:', err instanceof Error ? err.message : err))
      .finally(() => {
        if (!isReadOnlySheetSync(cur) && cur.sheetsAutoSync) {
          scheduleAutoSheetsSync('Sinkron berkala otomatis');
        }
      });
  }, 15 * 60_000);
  periodicSyncTimer.unref?.();

  // ALWAYS hydrate master data, users, settings, AND attendance/leave history from Spreadsheet on startup
  // (strictly read-only pull so Spreadsheet remains untouched).
  const startupSettings = loadSettings();
  if (startupSettings.appsScriptWebhookUrl && diagnoseAppsScriptUrl(startupSettings.appsScriptWebhookUrl).ok) {
    void performReadOnlySheetPull('Pemulihan Otomatis Server', { recordStatus: true })
      .catch((err) => {
        console.error('Startup Spreadsheet hydration skipped:', err instanceof Error ? err.message : err);
      })
      .finally(() => {
        startupHydrationDone = true;
        restartLiveSheetsPullTimer();
        if (autoSheetsPendingReason && !isReadOnlySheetSync(loadSettings())) {
          const pending = autoSheetsPendingReason;
          autoSheetsPendingReason = null;
          scheduleAutoSheetsSync(pending);
        }
      });
  } else {
    startupHydrationDone = true;
    restartLiveSheetsPullTimer();
  }
  ensureAutoBackupScheduleTimer();

  if (!isProd) {
    const manifestJson = {
      id: '/',
      name: 'AbsensiQR MA BAITULHIKMAH',
      short_name: 'AbsensiQR',
      description:
        'Sistem absensi QR terpusat MA BAITULHIKMAH dengan sinkronisasi waktu nyata, cetak kartu QR depan-belakang & laporan A4, Excel, dan WhatsApp.',
      lang: 'id',
      theme_color: '#0f766e',
      background_color: '#f8fafc',
      display: 'standalone',
      orientation: 'any',
      start_url: '/',
      scope: '/',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [
        {
          name: 'Scan QR Petugas',
          short_name: 'Petugas',
          description: 'Buka portal pemindaian QR petugas & guru mapel',
          url: '/petugas',
          icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
        },
        {
          name: 'Absensi Mandiri Guru',
          short_name: 'Absen Guru',
          description: 'Buka absensi kedatangan mandiri guru & staf',
          url: '/guru',
          icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
        },
        {
          name: 'Portal Orang Tua',
          short_name: 'Orang Tua',
          description: 'Cek kehadiran anak dan ajukan izin atau sakit',
          url: '/orang-tua',
          icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
        },
      ],
    };
    app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.json(manifestJson);
    });

    const disableHmr = process.env.DISABLE_HMR === 'true';
    if (disableHmr) {
      // Vite 8 injects /@vite/client which still attempts a WebSocket connection to :24678
      // even with hmr: false / ws: false in middlewareMode. Serve a safe style-capable stub.
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AbsensiQR MA BAITULHIK server listening on http://localhost:${PORT}`);
  });

  const gracefulFlush = (signal: string) => {
    try {
      const currentStore = loadStore();
      writeDailyArchiveSnapshots(currentStore, [getTodayDateString()], true);
      saveStore(currentStore, false);
    } catch (err) {
      console.error(`Shutdown flush (${signal}) failed:`, err);
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2500).unref();
  };
  process.once('SIGTERM', () => gracefulFlush('SIGTERM'));
  process.once('SIGINT', () => gracefulFlush('SIGINT'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
