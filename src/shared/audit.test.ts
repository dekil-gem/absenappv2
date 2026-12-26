import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterAuditLogs,
  getAuditDateRangePreset,
  listUniqueAuditActions,
  sanitizeAuditLogs,
  summarizeAuditStats,
} from './audit.ts';

test('sanitizeAuditLogs validates categories and drops malformed entries', () => {
  const cleaned = sanitizeAuditLogs([
    null,
    { id: '1' }, // missing timestamp & action
    {
      id: 'a-1',
      timestamp: '2026-12-25T07:00:00.000Z',
      category: 'scan',
      action: 'Scan QR hadir',
      actorName: 'Ustadz Ahmad',
      actorRole: 'petugas',
      detail: 'Scan X-A',
      status: 'ok',
    },
    {
      id: 'a-2',
      timestamp: '2026-12-25T08:00:00.000Z',
      category: 'unknown_cat',
      action: 'Login gagal',
      actorName: 'unknown',
      actorRole: 'guest',
      detail: 'Sandi salah',
      status: 'error',
    },
  ]);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].category, 'scan');
  assert.equal(cleaned[1].category, 'system');
  assert.equal(cleaned[1].status, 'error');
});

test('filterAuditLogs filters by category, activityType, actorRole, status, timezone date/time range, and search', () => {
  const logs = sanitizeAuditLogs([
    {
      id: '1',
      timestamp: '2026-12-24T01:00:00.000Z', // 08:00 WIB on 2026-12-24
      category: 'auth',
      action: 'Login Admin',
      actorName: 'Administrator',
      actorRole: 'admin',
      detail: 'Berhasil masuk',
      status: 'ok',
    },
    {
      id: '2',
      timestamp: '2026-12-25T06:30:00.000Z', // 13:30 WIB on 2026-12-25
      category: 'scan',
      action: 'Scan QR ditolak',
      actorName: 'Guru Mapel',
      actorRole: 'petugas',
      targetName: 'X IPA 2',
      detail: 'Di luar jadwal mengajar',
      status: 'error',
    },
    {
      id: '3',
      timestamp: '2026-12-24T19:00:00.000Z', // 02:00 WIB on 2026-12-25!
      category: 'schedule',
      action: 'Import Excel jadwal mengajar guru',
      actorName: 'Administrator',
      actorRole: 'admin',
      detail: 'Tambah 12 jadwal',
      status: 'ok',
    },
  ]);
  assert.equal(filterAuditLogs(logs, { category: 'scan' }).length, 1);
  assert.equal(filterAuditLogs(logs, { activityType: 'Scan QR ditolak' }).length, 1);
  assert.equal(filterAuditLogs(logs, { actorRole: 'admin' }).length, 2);
  assert.equal(filterAuditLogs(logs, { status: 'error' }).length, 1);
  assert.equal(filterAuditLogs(logs, { dateFrom: '2026-12-25', timeZone: 'Asia/Jakarta' }).length, 2);
  assert.equal(
    filterAuditLogs(logs, {
      dateFrom: '2026-12-25',
      dateTo: '2026-12-25',
      timeFrom: '12:00',
      timeTo: '15:00',
      timeZone: 'Asia/Jakarta',
    }).length,
    1
  );
  assert.equal(filterAuditLogs(logs, { search: 'jadwal' }).length, 2);
  assert.deepEqual(listUniqueAuditActions(logs), [
    'Import Excel jadwal mengajar guru',
    'Login Admin',
    'Scan QR ditolak',
  ]);
  const preset7 = getAuditDateRangePreset('7d', 'Asia/Jakarta', new Date('2026-12-25T05:00:00.000Z'));
  assert.equal(preset7.dateTo, '2026-12-25');
  assert.equal(preset7.dateFrom, '2026-12-19');

  const stats = summarizeAuditStats(logs);
  assert.equal(stats.total, 3);
  assert.equal(stats.ok, 2);
  assert.equal(stats.error, 1);
});
