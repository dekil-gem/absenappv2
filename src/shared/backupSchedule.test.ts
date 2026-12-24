import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeNextScheduledBackupIso,
  isScheduledBackupDue,
  sanitizeAutoBackupFrequency,
  sanitizeAutoBackupRetentionCount,
  sanitizeAutoBackupTarget,
  sanitizeAutoBackupTime,
} from './backupSchedule';

test('sanitizers clamp scheduled backup settings safely', () => {
  assert.equal(sanitizeAutoBackupFrequency('every_6h'), 'every_6h');
  assert.equal(sanitizeAutoBackupFrequency('invalid'), 'daily');
  assert.equal(sanitizeAutoBackupTarget('local_and_cloud'), 'local_and_cloud');
  assert.equal(sanitizeAutoBackupTarget('bogus'), 'local_and_drive');
  assert.equal(sanitizeAutoBackupTime('06:30'), '06:30');
  assert.equal(sanitizeAutoBackupTime('25:99'), '22:00');
  assert.equal(sanitizeAutoBackupRetentionCount(1), 3);
  assert.equal(sanitizeAutoBackupRetentionCount(200), 60);
  assert.equal(sanitizeAutoBackupRetentionCount(21), 21);
});

test('computeNextScheduledBackupIso handles daily WIB time before and after cutoff', () => {
  // 2026-12-24 10:00 UTC = 17:00 WIB -> next 22:00 WIB is same day 15:00 UTC
  const before = new Date('2026-12-24T10:00:00.000Z');
  assert.equal(
    computeNextScheduledBackupIso({ enabled: true, frequency: 'daily', timeHHmm: '22:00', now: before }),
    '2026-12-24T15:00:00.000Z'
  );

  // 2026-12-24 16:00 UTC = 23:00 WIB -> next 22:00 WIB is next day 15:00 UTC
  const after = new Date('2026-12-24T16:00:00.000Z');
  assert.equal(
    computeNextScheduledBackupIso({ enabled: true, frequency: 'daily', timeHHmm: '22:00', now: after }),
    '2026-12-25T15:00:00.000Z'
  );
});

test('computeNextScheduledBackupIso returns empty when disabled and checks due state', () => {
  assert.equal(
    computeNextScheduledBackupIso({ enabled: false, frequency: 'daily', timeHHmm: '22:00' }),
    ''
  );
  const now = new Date('2026-12-24T12:00:00.000Z');
  assert.equal(isScheduledBackupDue('2026-12-24T11:59:59.000Z', now), true);
  assert.equal(isScheduledBackupDue('2026-12-24T12:05:00.000Z', now), false);
});
