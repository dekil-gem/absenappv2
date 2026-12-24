import {
  DEFAULT_AVATAR_FEMALE_URL,
  DEFAULT_AVATAR_MALE_URL,
  getTodayDateString,
} from '../src/shared/rules';
import type { AttendanceRecord, LeaveRequest, PersonRecord, StoreData, WaLogEntry } from '../src/shared/types';

function offsetDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return getTodayDateString(d);
}

export function buildSeedPeople(): PersonRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'p-s01',
      type: 'siswa',
      code: '0084512001',
      name: 'Muhammad Rizky Pratama',
      gender: 'L',
      className: 'X IPA 1',
      phone: '081223344501',
      parentName: 'H. Dedi Supriadi',
      homeroomTeacher: 'Ust. Cecep Maulana, S.Pd.',
      homeroomPhone: '081395001101',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-S-0084512001',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s02',
      type: 'siswa',
      code: '0084512002',
      name: 'Siti Nurhaliza',
      gender: 'P',
      className: 'X IPA 1',
      phone: '081223344502',
      parentName: 'Hj. Yati Rohayati',
      homeroomTeacher: 'Ust. Cecep Maulana, S.Pd.',
      homeroomPhone: '081395001101',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-S-0084512002',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s03',
      type: 'siswa',
      code: '0084512003',
      name: 'Ahmad Fauzi Hidayat',
      gender: 'L',
      className: 'X IPA 1',
      phone: '081223344503',
      parentName: 'Bpk. Asep Hidayat',
      homeroomTeacher: 'Ust. Cecep Maulana, S.Pd.',
      homeroomPhone: '081395001101',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-S-0084512003',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s04',
      type: 'siswa',
      code: '0084512004',
      name: 'Aisyah Rahmawati',
      gender: 'P',
      className: 'X IPA 1',
      phone: '081223344504',
      parentName: 'Ibu Neneng Hasanah',
      homeroomTeacher: 'Ust. Cecep Maulana, S.Pd.',
      homeroomPhone: '081395001101',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-S-0084512004',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s05',
      type: 'siswa',
      code: '0084512005',
      name: 'Dzikri Al-Ghifari',
      gender: 'L',
      className: 'XI IPS 1',
      phone: '081223344505',
      parentName: 'Bpk. Tatang Suryana',
      homeroomTeacher: 'Usth. Rina Marlina, S.Ag.',
      homeroomPhone: '081395001102',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-S-0084512005',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s06',
      type: 'siswa',
      code: '0084512006',
      name: 'Nabila Az-Zahra',
      gender: 'P',
      className: 'XI IPS 1',
      phone: '081223344506',
      parentName: 'Ibu Euis Kartika',
      homeroomTeacher: 'Usth. Rina Marlina, S.Ag.',
      homeroomPhone: '081395001102',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-S-0084512006',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s07',
      type: 'siswa',
      code: '0084512007',
      name: 'Ilham Saputra',
      gender: 'L',
      className: 'XI IPS 1',
      phone: '081223344507',
      parentName: 'Bpk. Ujang Rohman',
      homeroomTeacher: 'Usth. Rina Marlina, S.Ag.',
      homeroomPhone: '081395001102',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-S-0084512007',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s08',
      type: 'siswa',
      code: '0084512008',
      name: 'Fatimah Azzahra Putri',
      gender: 'P',
      className: 'XII IPA 1',
      phone: '081223344508',
      parentName: 'H. Rahmat Hidayat',
      homeroomTeacher: 'Ust. Hendra Gunawan, M.Pd.',
      homeroomPhone: '081395001103',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-S-0084512008',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s09',
      type: 'siswa',
      code: '0084512009',
      name: 'Salman Al-Farisi',
      gender: 'L',
      className: 'XII IPA 1',
      phone: '081223344509',
      parentName: 'Bpk. Wahyu Hidayat',
      homeroomTeacher: 'Ust. Hendra Gunawan, M.Pd.',
      homeroomPhone: '081395001103',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-S-0084512009',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-s10',
      type: 'siswa',
      code: '0084512010',
      name: 'Salwa Salsabila',
      gender: 'P',
      className: 'XII IPA 1',
      phone: '081223344510',
      parentName: 'Ibu Ai Kurniasih',
      homeroomTeacher: 'Ust. Hendra Gunawan, M.Pd.',
      homeroomPhone: '081395001103',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-S-0084512010',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-g01',
      type: 'guru',
      code: '198405102010011002',
      name: 'Ust. Cecep Maulana, S.Pd.',
      gender: 'L',
      className: 'Dewan Guru',
      phone: '081395001101',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-G-198405102010011002',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-g02',
      type: 'guru',
      code: '198709142014022005',
      name: 'Usth. Rina Marlina, S.Ag.',
      gender: 'P',
      className: 'Dewan Guru',
      phone: '081395001102',
      photoUrl: DEFAULT_AVATAR_FEMALE_URL,
      qrValue: 'MABH-G-198709142014022005',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p-g03',
      type: 'guru',
      code: '198011222008011008',
      name: 'Ust. Hendra Gunawan, M.Pd.',
      gender: 'L',
      className: 'Dewan Guru',
      phone: '081395001103',
      photoUrl: DEFAULT_AVATAR_MALE_URL,
      qrValue: 'MABH-G-198011222008011008',
      active: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildSeedAttendance(people: PersonRecord[]): AttendanceRecord[] {
  const today = getTodayDateString();
  const y1 = offsetDate(1);
  const y2 = offsetDate(2);
  const y3 = offsetDate(3);
  const y4 = offsetDate(4);
  const now = new Date().toISOString();

  const records: AttendanceRecord[] = [
    // Today's live snapshot
    { id: 'att-t1', personId: 'p-s01', personType: 'siswa', code: '0084512001', name: 'Muhammad Rizky Pratama', className: 'X IPA 1', date: today, checkInTime: '06:42:18', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: 'Tepat waktu', recordedBy: 'Petugas Gerbang', updatedAt: now },
    { id: 'att-t2', personId: 'p-s02', personType: 'siswa', code: '0084512002', name: 'Siti Nurhaliza', className: 'X IPA 1', date: today, checkInTime: '06:48:04', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: 'Tepat waktu', recordedBy: 'Petugas Gerbang', updatedAt: now },
    { id: 'att-t3', personId: 'p-s03', personType: 'siswa', code: '0084512003', name: 'Ahmad Fauzi Hidayat', className: 'X IPA 1', date: today, checkInTime: '07:24:31', checkOutTime: '', status: 'Terlambat', method: 'QR Kamera', note: 'Hujan di perjalanan', recordedBy: 'Petugas Gerbang', updatedAt: now },
    { id: 'att-t4', personId: 'p-s05', personType: 'siswa', code: '0084512005', name: 'Dzikri Al-Ghifari', className: 'XI IPS 1', date: today, checkInTime: '06:51:12', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: '', recordedBy: 'Petugas Gerbang', updatedAt: now },
    { id: 'att-t5', personId: 'p-s06', personType: 'siswa', code: '0084512006', name: 'Nabila Az-Zahra', className: 'XI IPS 1', date: today, checkInTime: '', checkOutTime: '', status: 'Sakit', method: 'Izin/Sakit', note: 'Demam, surat dokter terlampir', recordedBy: 'Admin', updatedAt: now },
    { id: 'att-t6', personId: 'p-s08', personType: 'siswa', code: '0084512008', name: 'Fatimah Azzahra Putri', className: 'XII IPA 1', date: today, checkInTime: '06:35:49', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: '', recordedBy: 'Petugas Gerbang', updatedAt: now },
    { id: 'att-t7', personId: 'p-s09', personType: 'siswa', code: '0084512009', name: 'Salman Al-Farisi', className: 'XII IPA 1', date: today, checkInTime: '06:57:02', checkOutTime: '', status: 'Hadir', method: 'Input Manual', note: 'Kartu tertinggal', recordedBy: 'Admin', updatedAt: now },
    { id: 'att-t8', personId: 'p-g01', personType: 'guru', code: '198405102010011002', name: 'Ust. Cecep Maulana, S.Pd.', className: 'Dewan Guru', date: today, checkInTime: '06:30:11', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: 'Guru Piket', recordedBy: 'Admin', updatedAt: now },
    { id: 'att-t9', personId: 'p-g02', personType: 'guru', code: '198709142014022005', name: 'Usth. Rina Marlina, S.Ag.', className: 'Dewan Guru', date: today, checkInTime: '06:44:27', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: '', recordedBy: 'Admin', updatedAt: now },
    { id: 'att-t10', personId: 'p-g03', personType: 'guru', code: '198011222008011008', name: 'Ust. Hendra Gunawan, M.Pd.', className: 'Dewan Guru', date: today, checkInTime: '06:50:19', checkOutTime: '', status: 'Hadir', method: 'QR Kamera', note: '', recordedBy: 'Admin', updatedAt: now },
  ];

  // Historical 4 days for dashboard trend chart & parent history
  const histDates = [y1, y2, y3, y4];
  histDates.forEach((dt, idx) => {
    people.forEach((p, pIdx) => {
      if ((idx + pIdx) % 11 === 0) {
        records.push({
          id: `att-h-${idx}-${p.id}`,
          personId: p.id,
          personType: p.type,
          code: p.code,
          name: p.name,
          className: p.className,
          date: dt,
          checkInTime: '',
          checkOutTime: '',
          status: 'Izin',
          method: 'Izin/Sakit',
          note: 'Keperluan keluarga',
          recordedBy: 'Admin',
          updatedAt: now,
        });
      } else if ((idx + pIdx) % 7 === 0) {
        records.push({
          id: `att-h-${idx}-${p.id}`,
          personId: p.id,
          personType: p.type,
          code: p.code,
          name: p.name,
          className: p.className,
          date: dt,
          checkInTime: '07:22:00',
          checkOutTime: '14:40:00',
          status: 'Terlambat',
          method: 'QR Kamera',
          note: '',
          recordedBy: 'Petugas Gerbang',
          updatedAt: now,
        });
      } else {
        const min = 35 + ((idx * 7 + pIdx * 3) % 25);
        records.push({
          id: `att-h-${idx}-${p.id}`,
          personId: p.id,
          personType: p.type,
          code: p.code,
          name: p.name,
          className: p.className,
          date: dt,
          checkInTime: `06:${String(min).padStart(2, '0')}:10`,
          checkOutTime: '14:35:00',
          status: 'Pulang',
          method: 'QR Kamera',
          note: '',
          recordedBy: 'Petugas Gerbang',
          updatedAt: now,
        });
      }
    });
  });

  return records;
}

export function buildSeedLeaves(): LeaveRequest[] {
  const today = getTodayDateString();
  const now = new Date().toISOString();
  return [
    {
      id: 'lv-01',
      personId: 'p-s06',
      code: '0084512006',
      name: 'Nabila Az-Zahra',
      className: 'XI IPS 1',
      type: 'Sakit',
      startDate: today,
      endDate: today,
      reason: 'Demam tinggi sejak semalam, istirahat sesuai anjuran dokter puskesmas Salopa.',
      attachmentUrl: '',
      submittedByRole: 'orang_tua',
      submittedByName: 'Ibu Euis Kartika',
      status: 'Disetujui',
      reviewedBy: 'Admin',
      reviewNote: 'Disetujui, semoga lekas sembuh.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'lv-02',
      personId: 'p-s04',
      code: '0084512004',
      name: 'Aisyah Rahmawati',
      className: 'X IPA 1',
      type: 'Izin',
      startDate: today,
      endDate: today,
      reason: 'Menghadiri acara keluarga di Tasikmalaya.',
      attachmentUrl: '',
      submittedByRole: 'wali_kelas',
      submittedByName: 'Ust. Cecep Maulana, S.Pd.',
      status: 'Menunggu',
      reviewedBy: '',
      reviewNote: '',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function buildSeedWaLogs(): WaLogEntry[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'wa-01',
      recipientName: 'H. Dedi Supriadi (Wali Muhammad Rizky)',
      recipientPhone: '6281223344501',
      category: 'scan',
      provider: 'wa.me',
      message: 'Assalamualaikum, ananda Muhammad Rizky Pratama (X IPA 1) telah hadir di MA BAITULHIKMAH pukul 06:42 WIB.',
      status: 'Tautan Manual',
      detail: 'Gateway token belum dikonfigurasi, tersedia tautan wa.me',
      createdAt: now,
    },
  ];
}

export function buildInitialStore(): StoreData {
  const people = buildSeedPeople();
  return {
    people,
    attendance: buildSeedAttendance(people),
    leaves: buildSeedLeaves(),
    waLogs: buildSeedWaLogs(),
    users: [],
    lastExcelSyncAt: new Date().toISOString(),
  };
}
