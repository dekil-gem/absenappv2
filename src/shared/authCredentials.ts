export const QR_LOGIN_PREFIX = 'ABQRLOGIN:';
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 8;

export function normalizePinInput(raw: string): string {
  return String(raw ?? '').replace(/\D+/g, '').slice(0, PIN_MAX_LENGTH);
}

export function isValidPinFormat(raw: string): boolean {
  const cleaned = String(raw ?? '').trim();
  return /^\d{4,8}$/.test(cleaned);
}

export function formatQrLoginPayload(token: string): string {
  const cleaned = String(token ?? '').trim();
  return cleaned.startsWith(QR_LOGIN_PREFIX) ? cleaned : `${QR_LOGIN_PREFIX}${cleaned}`;
}

/**
 * Extracts a raw QR login token from either:
 * - "ABQRLOGIN:<token>"
 * - a full URL containing "?qr=ABQRLOGIN:<token>" or "?token=<token>"
 * - or a raw high-entropy base64url/hex token pasted directly
 */
export function extractQrLoginToken(rawInput: string): string | null {
  const raw = String(rawInput ?? '').trim();
  if (!raw) return null;

  // Handle prefixed payload directly
  if (raw.toUpperCase().startsWith(QR_LOGIN_PREFIX)) {
    const token = raw.slice(QR_LOGIN_PREFIX.length).trim();
    return /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null;
  }

  // Handle URL containing ?qr=... or ?qrToken=...
  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const candidate =
        parsed.searchParams.get('qr') ??
        parsed.searchParams.get('qrToken') ??
        parsed.searchParams.get('token') ??
        '';
      if (candidate) {
        return extractQrLoginToken(candidate);
      }
      return null;
    } catch {
      return null;
    }
  }

  // Reject student/teacher attendance card prefixes
  if (/^(SIS|GUR|TND|GTK|STF)[-_]/i.test(raw)) {
    return null;
  }

  // Direct high-entropy token fallback
  return /^[A-Za-z0-9_-]{24,128}$/.test(raw) ? raw : null;
}

export function isSafePortalRole(role: string | undefined): role is 'admin' | 'petugas' | 'wali_kelas' {
  return role === 'admin' || role === 'petugas' || role === 'wali_kelas';
}
