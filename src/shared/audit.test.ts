import assert from 'node:assert/strict';
import test from 'node:test';
import { filterAuditLogs, sanitizeAuditLogs, summarizeAuditStats } from './audit.ts';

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

test('filterAuditLogs filters by category, status, date range, and search', () => {
  const logs = sanitizeAuditLogs([
    {
      id: '1',
      timestamp: '2026-12-24T01:00:00.000Z',
      category: 'auth',
      action: 'Login Admin',
      actorName: 'Administrator',
      actorRole: 'admin',
      detail: 'Berhasil masuk',
      status: 'ok',
    },
    {
      id: '2',
      timestamp: '2026-12-25T02:00:00.000Z',
      category: 'scan',
      action: 'Scan QR ditolak',
      actorName: 'Guru Mapel',
      actorRole: 'petugas',
      targetName: 'X IPA 2',
      detail: 'Di luar jadwal mengajar',
      status: 'error',
    },
  ]);
  assert.equal(filterAuditLogs(logs, { category: 'scan' }).length, 1);
  assert.equal(filterAuditLogs(logs, { status: 'error' }).length, 1);
  assert.equal(filterAuditLogs(logs, { dateFrom: '2026-12-25' }).length, 1);
  assert.equal(filterAuditLogs(logs, { search: 'jadwal' }).length, 1);
  const stats = summarizeAuditStats(logs);
  assert.equal(stats.total, 2);
  assert.equal(stats.ok, 1);
  assert.equal(stats.error, 1);
});
