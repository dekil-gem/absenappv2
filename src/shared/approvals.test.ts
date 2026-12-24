import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeChangeRequestDuplicates,
  analyzeLeaveConflicts,
  datesOverlap,
} from './approvals';
import type { AttendanceRecord, DataChangeRequest, LeaveRequest, PersonRecord } from './types';

function makeLeave(overrides: Partial<LeaveRequest>): LeaveRequest {
  return {
    id: overrides.id ?? 'lv-1',
    personId: overrides.personId ?? 'p-1',
    code: overrides.code ?? '001',
    name: overrides.name ?? 'Ahmad',
    className: overrides.className ?? 'X IPA 1',
    type: overrides.type ?? 'Izin',
    startDate: overrides.startDate ?? '2026-12-23',
    endDate: overrides.endDate ?? '2026-12-23',
    reason: overrides.reason ?? 'Keperluan keluarga',
    attachmentUrl: '',
    submittedByRole: 'orang_tua',
    submittedByName: 'Wali Ahmad',
    status: overrides.status ?? 'Menunggu',
    reviewedBy: '',
    reviewNote: '',
    createdAt: '2026-12-23T01:00:00Z',
    updatedAt: '2026-12-23T01:00:00Z',
  };
}

function makeAttendance(overrides: Partial<AttendanceRecord>): AttendanceRecord {
  return {
    id: overrides.id ?? 'att-1',
    personId: overrides.personId ?? 'p-1',
    personType: 'siswa',
    code: overrides.code ?? '001',
    name: overrides.name ?? 'Ahmad',
    className: overrides.className ?? 'X IPA 1',
    date: overrides.date ?? '2026-12-23',
    checkInTime: overrides.checkInTime ?? '13:05:00',
    checkOutTime: '',
    status: overrides.status ?? 'Hadir',
    method: 'QR Kamera',
    note: '',
    recordedBy: 'Petugas',
    updatedAt: '2026-12-23T06:05:00Z',
  };
}

test('datesOverlap detects single-day and multi-day overlaps accurately', () => {
  assert.equal(datesOverlap('2026-12-23', '2026-12-23', '2026-12-23', '2026-12-23'), true);
  assert.equal(datesOverlap('2026-12-22', '2026-12-24', '2026-12-24', '2026-12-25'), true);
  assert.equal(datesOverlap('2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'), false);
});

test('analyzeLeaveConflicts flags Hadir + Izin + Sakit conflict while keeping clean requests safe', () => {
  const leaves: LeaveRequest[] = [
    makeLeave({ id: 'lv-izin', personId: 'p-a', code: 'A01', name: 'Siswa A', type: 'Izin', startDate: '2026-12-23', endDate: '2026-12-23' }),
    makeLeave({ id: 'lv-sakit', personId: 'p-a', code: 'A01', name: 'Siswa A', type: 'Sakit', startDate: '2026-12-23', endDate: '2026-12-23' }),
    makeLeave({ id: 'lv-clean', personId: 'p-b', code: 'B02', name: 'Siswa B', type: 'Izin', startDate: '2026-12-23', endDate: '2026-12-23' }),
  ];
  const attendance: AttendanceRecord[] = [
    makeAttendance({ id: 'att-a', personId: 'p-a', code: 'A01', name: 'Siswa A', status: 'Hadir', date: '2026-12-23' }),
  ];

  const conflicts = analyzeLeaveConflicts(leaves, attendance);

  const cIzin = conflicts.get('lv-izin')!;
  assert.equal(cIzin.hasConflict, true);
  assert.equal(cIzin.hasExistingPresence, true);
  assert.equal(cIzin.isDuplicatePending, true);
  assert.deepEqual(cIzin.duplicatePendingIds, ['lv-sakit']);
  assert.deepEqual(cIzin.duplicateTypes.sort(), ['Izin', 'Sakit']);

  const cSakit = conflicts.get('lv-sakit')!;
  assert.equal(cSakit.hasConflict, true);
  assert.deepEqual(cSakit.duplicatePendingIds, ['lv-izin']);

  const cClean = conflicts.get('lv-clean')!;
  assert.equal(cClean.hasConflict, false);
  assert.equal(cClean.reasons.length, 0);
});

test('analyzeChangeRequestDuplicates detects duplicate pending requests and existing NISN adds', () => {
  const people: PersonRecord[] = [
    {
      id: 'p-1',
      type: 'siswa',
      code: '12345',
      name: 'Budi',
      gender: 'L',
      className: 'X IPA 1',
      phone: '',
      parentName: '',
      homeroomTeacher: '',
      homeroomPhone: '',
      photoUrl: '',
      qrValue: 'MABH-S-12345',
      active: true,
      createdAt: '',
      updatedAt: '',
    },
  ];
  const reqs: DataChangeRequest[] = [
    {
      id: 'cr-1',
      action: 'update',
      targetPersonId: 'p-1',
      targetName: 'Budi',
      targetCode: '12345',
      targetClass: 'X IPA 1',
      reason: 'Ganti WA 1',
      requestedByUserId: 'u-1',
      requestedByName: 'Wali',
      requestedByRole: 'wali_kelas',
      assignedClass: 'X IPA 1',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'cr-2',
      action: 'update',
      targetPersonId: 'p-1',
      targetName: 'Budi',
      targetCode: '12345',
      targetClass: 'X IPA 1',
      reason: 'Ganti WA 2',
      requestedByUserId: 'u-1',
      requestedByName: 'Wali',
      requestedByRole: 'wali_kelas',
      assignedClass: 'X IPA 1',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'cr-dup-add',
      action: 'add',
      targetName: 'Budi Baru',
      targetCode: '12345',
      targetClass: 'X IPA 1',
      proposedData: { code: '12345', name: 'Budi Baru', className: 'X IPA 1' },
      reason: 'Tambah',
      requestedByUserId: 'u-1',
      requestedByName: 'Wali',
      requestedByRole: 'wali_kelas',
      assignedClass: 'X IPA 1',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'cr-clean',
      action: 'add',
      targetName: 'Siti',
      targetCode: '99999',
      targetClass: 'X IPA 1',
      proposedData: { code: '99999', name: 'Siti', className: 'X IPA 1' },
      reason: 'Siswa baru',
      requestedByUserId: 'u-1',
      requestedByName: 'Wali',
      requestedByRole: 'wali_kelas',
      assignedClass: 'X IPA 1',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const conflicts = analyzeChangeRequestDuplicates(reqs, people);
  assert.equal(conflicts.get('cr-1')?.isDuplicatePending, true);
  assert.equal(conflicts.get('cr-2')?.isDuplicatePending, true);
  assert.equal(conflicts.get('cr-dup-add')?.codeAlreadyExists, true);
  assert.equal(conflicts.get('cr-clean')?.hasConflict, false);
});
