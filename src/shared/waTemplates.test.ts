import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHomeroomDailyRecapDrafts,
  buildPrincipalDailyRecapDraft,
  buildTeacherScheduleReminderDrafts,
  tokenizeWaInline,
} from './waTemplates';
import type { AttendanceRecord, PersonRecord } from './types';

const now = '2026-12-24T08:00:00.000Z';

const samplePeople: PersonRecord[] = [
  {
    id: 'g1',
    type: 'guru',
    code: '1980',
    name: 'Ust. Cecep',
    gender: 'L',
    className: 'Dewan Guru',
    subject: 'Matematika',
    phone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-G-1980',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 's1',
    type: 'siswa',
    code: '001',
    name: 'Aisyah',
    gender: 'P',
    className: 'X IPA 1',
    phone: '081200001111',
    homeroomTeacher: 'Ust. Cecep',
    homeroomPhone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-S-001',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    id: 's2',
    type: 'siswa',
    code: '002',
    name: 'Fauzan',
    gender: 'L',
    className: 'X IPA 1',
    phone: '081200002222',
    homeroomTeacher: 'Ust. Cecep',
    homeroomPhone: '081234567890',
    photoUrl: '',
    qrValue: 'MABH-S-002',
    active: true,
    createdAt: now,
    updatedAt: now,
  },
];

const sampleAttendance: AttendanceRecord[] = [
  {
    id: 'a1',
    personId: 's1',
    personType: 'siswa',
    code: '001',
    name: 'Aisyah',
    className: 'X IPA 1',
    date: '2026-12-24',
    checkInTime: '06:55:00',
    checkOutTime: '',
    status: 'Hadir',
    method: 'QR Kamera',
    sessionSlot: 'harian',
    note: '',
    recordedBy: 'admin',
    updatedAt: now,
  },
  {
    id: 'a2',
    personId: 's2',
    personType: 'siswa',
    code: '002',
    name: 'Fauzan',
    className: 'X IPA 1',
    date: '2026-12-24',
    checkInTime: '',
    checkOutTime: '',
    status: 'Sakit',
    method: 'Izin/Sakit',
    sessionSlot: 'harian',
    note: 'Demam',
    recordedBy: 'admin',
    updatedAt: now,
  },
];

test('buildTeacherScheduleReminderDrafts creates personalized teacher reminders with wa.me link', () => {
  const drafts = buildTeacherScheduleReminderDrafts({
    schoolName: 'MA BAITULHIKMAH',
    date: '2026-12-24',
    sessionSlot: 'jam_1_2',
    people: samplePeople,
    attendance: sampleAttendance,
    customNote: 'Harap isi jurnal kelas.',
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].hasPhone, true);
  assert.match(drafts[0].message, /Matematika/);
  assert.match(drafts[0].message, /Harap isi jurnal kelas/);
  assert.match(drafts[0].waMeUrl, /^https:\/\/wa\.me\/6281234567890/);
});

test('buildHomeroomDailyRecapDrafts summarizes attendance and lists students needing attention', () => {
  const drafts = buildHomeroomDailyRecapDrafts({
    schoolName: 'MA BAITULHIKMAH',
    date: '2026-12-24',
    people: samplePeople,
    attendance: sampleAttendance,
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].recipientName, 'Ust. Cecep');
  assert.match(drafts[0].message, /Total Siswa: \*2\*/);
  assert.match(drafts[0].message, /Hadir: 1/);
  assert.match(drafts[0].message, /Sakit: 1/);
  assert.match(drafts[0].message, /Fauzan \(Sakit\)/);
  assert.match(drafts[0].message, /Tingkat Kehadiran: \*50%\*/);
});

test('tokenizeWaInline parses bold and italic markers without raw HTML', () => {
  const tokens = tokenizeWaInline('Halo *Bapak* _terhormat_');
  assert.deepEqual(tokens, [
    { text: 'Halo ' },
    { text: 'Bapak', bold: true },
    { text: ' ' },
    { text: 'terhormat', italic: true },
  ]);
});

test('buildTeacherScheduleReminderDrafts includes actual daily teacher schedules and buildPrincipalDailyRecapDraft separates groups', () => {
  // 2026-12-24 is Thursday (dayOfWeek = 4)
  const drafts = buildTeacherScheduleReminderDrafts({
    schoolName: 'MA BAITULHIKMAH',
    date: '2026-12-24',
    people: samplePeople,
    attendance: sampleAttendance,
    teacherSchedules: [
      {
        id: 'sch-g1',
        personId: 'g1',
        teacherName: 'Ust. Cecep',
        dayOfWeek: 4,
        startTime: '13:00',
        endTime: '14:30',
        className: 'X IPA 1',
        subject: 'Matematika',
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
  });
  assert.match(drafts[0].message, /13:00–14:30 WIB/);
  assert.match(drafts[0].message, /X IPA 1/);
  assert.equal(drafts[0].badgeText, '1 kelas Kamis');

  const principal = buildPrincipalDailyRecapDraft({
    schoolName: 'MA BAITULHIKMAH',
    principalName: 'KH. Ahmad',
    principalPhone: '081299998888',
    date: '2026-12-24',
    people: [
      ...samplePeople,
      {
        id: 't1',
        type: 'tendik',
        code: 'T01',
        name: 'Staf TU',
        gender: 'P',
        className: 'TU',
        phone: '',
        photoUrl: '',
        qrValue: 'MABH-T-T01',
        active: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    attendance: sampleAttendance,
  });
  assert.equal(principal.kind, 'principal_recap');
  assert.equal(principal.hasPhone, true);
  assert.match(principal.message, /1\. Kehadiran Siswa \(2 orang\)/);
  assert.match(principal.message, /2\. Kehadiran Dewan Guru \(1 orang\)/);
  assert.match(principal.message, /3\. Kehadiran Staf TU \/ Tendik \(1 orang\)/);
});

