import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractQrLoginToken,
  formatQrLoginPayload,
  isSafePortalRole,
  isValidPinFormat,
  normalizePinInput,
  QR_LOGIN_PREFIX,
} from './authCredentials';

test('normalizePinInput strips non-digits and clamps to max length', () => {
  assert.equal(normalizePinInput('12-34 56'), '123456');
  assert.equal(normalizePinInput('abc123456789xyz'), '12345678');
  assert.equal(normalizePinInput(''), '');
});

test('isValidPinFormat accepts 4 to 8 numeric digits only', () => {
  assert.equal(isValidPinFormat('1234'), true);
  assert.equal(isValidPinFormat('084729'), true);
  assert.equal(isValidPinFormat('12345678'), true);
  assert.equal(isValidPinFormat('123'), false);
  assert.equal(isValidPinFormat('123456789'), false);
  assert.equal(isValidPinFormat('12a456'), false);
  assert.equal(isValidPinFormat(''), false);
});

test('formatQrLoginPayload prefixes token idempotently', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz012345';
  assert.equal(formatQrLoginPayload(token), `${QR_LOGIN_PREFIX}${token}`);
  assert.equal(formatQrLoginPayload(`${QR_LOGIN_PREFIX}${token}`), `${QR_LOGIN_PREFIX}${token}`);
});

test('extractQrLoginToken parses prefixed codes, URLs, and rejects attendance QR codes', () => {
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  assert.equal(extractQrLoginToken(`${QR_LOGIN_PREFIX}${token}`), token);
  assert.equal(
    extractQrLoginToken(`https://absen.example.com/petugas?qr=${encodeURIComponent(`${QR_LOGIN_PREFIX}${token}`)}`),
    token
  );
  assert.equal(extractQrLoginToken(token), token);
  assert.equal(extractQrLoginToken('SIS-0084512001'), null);
  assert.equal(extractQrLoginToken('GUR-198001012005'), null);
  assert.equal(extractQrLoginToken('short-token'), null);
  assert.equal(extractQrLoginToken('https://evil.example.com/login'), null);
});

test('isSafePortalRole allows only staff portal roles', () => {
  assert.equal(isSafePortalRole('admin'), true);
  assert.equal(isSafePortalRole('petugas'), true);
  assert.equal(isSafePortalRole('wali_kelas'), true);
  assert.equal(isSafePortalRole('orang_tua'), false);
  assert.equal(isSafePortalRole('superadmin'), false);
});
