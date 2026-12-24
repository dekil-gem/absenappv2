import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SessionInfo, UserRole } from '../src/shared/types';
import { loadSessions, loadStore, saveSessions, type StoredSessionRecord } from './storage';

const COOKIE_NAME = 'absensiqr_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthenticatedRequest extends Request {
  session?: SessionInfo;
  sessionTokenHash?: string;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!password || !expectedHash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function verifyEnvAdminPasscode(input: string): boolean {
  const envPass = (process.env.ADMIN_PASSCODE ?? '').trim();
  if (!envPass || !input) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

export function hasEnvAdminPasscode(): boolean {
  return Boolean((process.env.ADMIN_PASSCODE ?? '').trim());
}

export function needsFirstRunAdminSetup(): boolean {
  if (hasEnvAdminPasscode()) return false;
  const store = loadStore();
  return !store.users.some((u) => u.role === 'admin' && u.active && Boolean(u.passwordHash));
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateNumericPin(length = 6): string {
  const safeLen = Math.min(8, Math.max(4, Math.floor(length)));
  let pin = '';
  for (let i = 0; i < safeLen; i++) {
    pin += String(crypto.randomInt(0, 10));
  }
  return pin;
}

export function generateQrLoginToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashQrLoginToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashQrLoginToken(rawToken: string): string {
  return crypto.createHash('sha256').update(`abqr-login::${rawToken}`).digest('hex');
}

export function verifyQrLoginToken(rawToken: string, expectedHash: string | undefined): boolean {
  if (!rawToken || !expectedHash) return false;
  const candidate = Buffer.from(hashQrLoginToken(rawToken), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

const AUTH_RATE_WINDOW_MS = 5 * 60 * 1000;
const AUTH_RATE_MAX_ATTEMPTS = 10;
const failedAuthAttempts = new Map<string, { count: number; resetAt: number }>();

function getAuthAttemptKey(req: Request, bucket: string): string {
  const ip = String(req.ip ?? req.socket?.remoteAddress ?? 'unknown').trim();
  return `${bucket}:${ip}`;
}

export function checkAuthRateLimit(req: Request, bucket: string): { allowed: boolean; retryAfterSec: number } {
  const key = getAuthAttemptKey(req, bucket);
  const now = Date.now();
  const entry = failedAuthAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    failedAuthAttempts.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= AUTH_RATE_MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAuthAttempt(req: Request, bucket: string): void {
  const key = getAuthAttemptKey(req, bucket);
  const now = Date.now();
  const entry = failedAuthAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    failedAuthAttempts.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (failedAuthAttempts.size > 5000) {
    for (const [k, v] of failedAuthAttempts.entries()) {
      if (v.resetAt <= now) failedAuthAttempts.delete(k);
    }
  }
}

export function clearFailedAuthAttempts(req: Request, bucket: string): void {
  failedAuthAttempts.delete(getAuthAttemptKey(req, bucket));
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  if (xfProto === 'https') return true;
  if (req.secure) return true;
  return false;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
    );
  }
}

export function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
    );
  }
}

export function createSession(payload: Omit<SessionInfo, 'expiresAt'>): { rawToken: string; session: SessionInfo } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  const record: StoredSessionRecord = {
    tokenHash,
    role: payload.role,
    userId: payload.userId,
    username: payload.username,
    name: payload.name,
    assignedClass: payload.assignedClass,
    subject: payload.subject,
    studentId: payload.studentId,
    studentCode: payload.studentCode,
    studentName: payload.studentName,
    createdAt: now.toISOString(),
    expiresAt,
  };

  const existing = loadSessions();
  existing.push(record);
  // Keep latest 500 sessions max
  saveSessions(existing.slice(-500));

  return {
    rawToken,
    session: {
      ...payload,
      expiresAt,
    },
  };
}

export function revokeSession(tokenHash: string | undefined): void {
  if (!tokenHash) return;
  const remaining = loadSessions().filter((s) => s.tokenHash !== tokenHash);
  saveSessions(remaining);
}

export function resolveSessionFromRequest(req: Request): { session: SessionInfo; tokenHash: string; source: 'cookie' | 'bearer' } | null {
  const authHeader = req.headers.authorization;
  let rawToken = '';
  let source: 'cookie' | 'bearer' = 'cookie';

  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    rawToken = authHeader.slice(7).trim();
    source = 'bearer';
  } else {
    const cookies = parseCookies(req.headers.cookie);
    rawToken = cookies[COOKIE_NAME] ?? '';
    source = 'cookie';
  }

  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = hashSessionToken(rawToken);
  const sessions = loadSessions();
  const found = sessions.find((s) => s.tokenHash === tokenHash);
  if (!found) return null;

  return {
    tokenHash,
    source,
    session: {
      role: found.role,
      userId: found.userId,
      username: found.username,
      name: found.name,
      assignedClass: found.assignedClass,
      studentId: found.studentId,
      studentCode: found.studentCode,
      studentName: found.studentName,
      expiresAt: found.expiresAt,
    },
  };
}

/** Verifies Origin or custom header on cookie-authenticated state-changing requests */
export function csrfCheck(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const hasBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.toLowerCase().startsWith('bearer ');
  if (hasBearer) {
    next();
    return;
  }

  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'AbsensiQR') {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }

  res.status(403).json({ error: 'Permintaan ditolak oleh perlindungan CSRF. Gunakan header yang valid.' });
}

export function attachSession(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const resolved = resolveSessionFromRequest(req);
  if (resolved) {
    req.session = resolved.session;
    req.sessionTokenHash = resolved.tokenHash;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.session) {
    res.status(401).json({ error: 'Sesi tidak aktif. Silakan masuk terlebih dahulu.' });
    return;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.session) {
      res.status(401).json({ error: 'Sesi tidak aktif. Silakan masuk terlebih dahulu.' });
      return;
    }
    if (!allowedRoles.includes(req.session.role)) {
      res.status(403).json({ error: 'Akses ditolak. Peran akun Anda tidak memiliki izin untuk fitur ini.' });
      return;
    }
    next();
  };
}

const SELF_COOKIE_NAME = 'absensiqr_self_sid';
const SELF_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const ephemeralSelfKey = crypto.randomBytes(32).toString('hex');

function getSelfSigningKey(): string {
  return (process.env.SELF_PORTAL_SECRET || process.env.SESSION_SECRET || ephemeralSelfKey).trim();
}

export function createSelfAttendanceToken(personId: string): string {
  const exp = Date.now() + SELF_TOKEN_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ personId, exp }), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSelfSigningKey())
    .update(`self:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySelfAttendanceToken(rawToken: string | undefined): string | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const dot = rawToken.indexOf('.');
  if (dot <= 0) return null;
  const payload = rawToken.slice(0, dot);
  const sig = rawToken.slice(dot + 1);
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac('sha256', getSelfSigningKey())
    .update(`self:${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      personId?: string;
      exp?: number;
    };
    if (!parsed.personId || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed.personId;
  } catch {
    return null;
  }
}

export function resolveSelfAttendancePersonId(req: Request): string | null {
  const headerToken = req.headers['x-self-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    const fromHeader = verifySelfAttendanceToken(headerToken.trim());
    if (fromHeader) return fromHeader;
  }
  const cookies = parseCookies(req.headers.cookie);
  return verifySelfAttendanceToken(cookies[SELF_COOKIE_NAME]);
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(prev)) {
    res.setHeader('Set-Cookie', [...prev.map(String), cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(prev), cookieStr]);
  }
}

export function setSelfAttendanceCookie(req: Request, res: Response, rawToken: string): void {
  const maxAge = Math.floor(SELF_TOKEN_TTL_MS / 1000);
  const cookie = isHttpsRequest(req)
    ? `${SELF_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/api/teacher-portal; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAge}`
    : `${SELF_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/api/teacher-portal; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
  appendSetCookie(res, cookie);
}

export function clearSelfAttendanceCookie(req: Request, res: Response): void {
  const cookie = isHttpsRequest(req)
    ? `${SELF_COOKIE_NAME}=; Path=/api/teacher-portal; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
    : `${SELF_COOKIE_NAME}=; Path=/api/teacher-portal; HttpOnly; SameSite=Lax; Max-Age=0`;
  appendSetCookie(res, cookie);
}

