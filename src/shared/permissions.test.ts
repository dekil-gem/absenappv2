import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ROLE_PERMISSIONS,
  FLEXIBLE_ROLE_PERMISSIONS,
  PERMISSION_KEYS,
  STRICT_ROLE_PERMISSIONS,
  countMatrixDifferences,
  countPermissionOverrides,
  hasEffectivePermission,
  resolveEffectivePermissions,
  resolveUserPermissionProfile,
  sanitizePermissionOverrides,
  sanitizeRolePermissionsMatrix,
} from './permissions.ts';

test('resolveUserPermissionProfile distinguishes petugas piket, guru mapel, and wali kelas', () => {
  assert.equal(resolveUserPermissionProfile({ role: 'admin', subject: '' }), 'admin');
  assert.equal(resolveUserPermissionProfile({ role: 'petugas', subject: '' }), 'petugas_piket');
  assert.equal(resolveUserPermissionProfile({ role: 'petugas', subject: 'Matematika' }), 'guru_mapel');
  assert.equal(resolveUserPermissionProfile({ role: 'wali_kelas', subject: 'Biologi' }), 'wali_kelas');
  assert.equal(
    resolveUserPermissionProfile({
      role: 'petugas',
      subject: '',
      permissionProfile: 'guru_mapel',
    }),
    'guru_mapel'
  );
  assert.equal(resolveUserPermissionProfile({ role: 'orang_tua' }), null);
});

test('resolveEffectivePermissions grants full access to admin regardless of matrix', () => {
  const perms = resolveEffectivePermissions({ role: 'admin' }, STRICT_ROLE_PERMISSIONS);
  for (const key of PERMISSION_KEYS) {
    assert.equal(perms[key], true, `Admin must always have ${key}`);
  }
});

test('resolveEffectivePermissions merges profile defaults and per-user overrides', () => {
  const perms = resolveEffectivePermissions(
    {
      role: 'wali_kelas',
      permissionOverrides: {
        scanQr: true,
        printQrCards: true,
        reviewLeaves: false,
      },
    },
    DEFAULT_ROLE_PERMISSIONS
  );
  assert.equal(perms.scanQr, true);
  assert.equal(perms.printQrCards, true);
  assert.equal(perms.reviewLeaves, false);
  assert.equal(perms.exportReports, true); // inherited from wali_kelas default
  assert.equal(perms.markAlpha, false); // inherited from wali_kelas default
});

test('sanitizeRolePermissionsMatrix and sanitizePermissionOverrides ignore invalid values', () => {
  const sanitized = sanitizeRolePermissionsMatrix({
    petugas_piket: { scanQr: false, unknownKey: true, markAlpha: 'yes' },
    wali_kelas: { printQrCards: true },
  });
  assert.equal(sanitized.petugas_piket.scanQr, false);
  assert.equal(sanitized.petugas_piket.markAlpha, DEFAULT_ROLE_PERMISSIONS.petugas_piket.markAlpha);
  assert.equal(sanitized.wali_kelas.printQrCards, true);

  assert.equal(sanitizePermissionOverrides({ foo: true, scanQr: 'true' }), undefined);
  const overrides = sanitizePermissionOverrides({ scanQr: true, foo: true });
  assert.deepEqual(overrides, { scanQr: true });
  assert.equal(countPermissionOverrides(overrides), 1);
});

test('hasEffectivePermission prefers session.effectivePermissions when present', () => {
  assert.equal(
    hasEffectivePermission(
      {
        role: 'petugas',
        effectivePermissions: {
          ...DEFAULT_ROLE_PERMISSIONS.petugas_piket,
          printQrCards: false,
        },
      },
      'printQrCards',
      FLEXIBLE_ROLE_PERMISSIONS
    ),
    false
  );
  assert.ok(countMatrixDifferences(STRICT_ROLE_PERMISSIONS, FLEXIBLE_ROLE_PERMISSIONS) > 0);
});
