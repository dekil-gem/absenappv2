import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBatchPrintSheets,
  extractGradeLevel,
  getBatchGridLayout,
  getCardPreset,
} from './cardPresets.ts';

test('getBatchGridLayout packs CR80 KTP cards optimally on A4, F4, and PVC single tray', () => {
  const ktp = getCardPreset('ktp');

  const a4 = getBatchGridLayout(ktp, 'a4', 2.5);
  assert.equal(a4.cols, 2);
  assert.equal(a4.rows, 5);
  assert.equal(a4.perPage, 10);

  const f4 = getBatchGridLayout(ktp, 'f4', 2.5);
  assert.equal(f4.cols, 2);
  assert.equal(f4.rows, 5); // with 7mm top/bottom margin (316mm usable height): 5*54 + 4*2.5 = 280, 6*54 + 5*2.5 = 336.5 > 316

  const f4Tight = getBatchGridLayout(ktp, 'f4', 0);
  assert.equal(f4Tight.cols, 2);
  assert.equal(f4Tight.rows, 5);

  const pvc = getBatchGridLayout(ktp, 'pvc_single', 2.5);
  assert.equal(pvc.cols, 1);
  assert.equal(pvc.rows, 1);
  assert.equal(pvc.perPage, 1);
});

test('extractGradeLevel detects X, XI, XII, and staff groups reliably', () => {
  assert.equal(extractGradeLevel('X IPA 1'), 'X');
  assert.equal(extractGradeLevel('10-A'), 'X');
  assert.equal(extractGradeLevel('XI IPS 2'), 'XI');
  assert.equal(extractGradeLevel('XII MIPA 3'), 'XII');
  assert.equal(extractGradeLevel('Dewan Guru'), 'STAFF');
  assert.equal(extractGradeLevel('Staf TU / Tendik'), 'STAFF');
  assert.equal(extractGradeLevel('Tahfidz Khusus'), 'OTHER');
});

test('buildBatchPrintSheets splits sheets cleanly by class when requested and builds mirrored duplex backs', () => {
  const sample = [
    { id: '1', className: 'X-A' },
    { id: '2', className: 'X-A' },
    { id: '3', className: 'X-B' },
  ];

  const continuous = buildBatchPrintSheets(sample, 2, 2, false, false);
  assert.equal(continuous.length, 1);
  assert.equal(continuous[0].items.length, 3);

  const split = buildBatchPrintSheets(sample, 2, 2, true, true);
  assert.equal(split.length, 2);
  assert.equal(split[0].label, 'X-A');
  assert.equal(split[0].items.length, 2);
  assert.equal(split[0].backRows?.[0]?.[0]?.id, '2'); // horizontally mirrored!
  assert.equal(split[0].backRows?.[0]?.[1]?.id, '1');
  assert.equal(split[1].label, 'X-B');
  assert.equal(split[1].items.length, 1);
  assert.equal(split[1].backRows?.[0]?.[0], null);
  assert.equal(split[1].backRows?.[0]?.[1]?.id, '3');
});
