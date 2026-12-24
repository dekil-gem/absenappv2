import type {
  ClientUser,
  PermissionKey,
  PermissionOverrides,
  PermissionProfile,
  PermissionSet,
  RolePermissionsMatrix,
  ServerUser,
  SessionInfo,
  StaffPermissionProfile,
} from './types';

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  shortLabel: string;
  description: string;
  group: 'Kehadiran' | 'Kesiswaan & Izin' | 'Kartu & Laporan' | 'Komunikasi & Sistem';
}

export const PERMISSION_KEYS: PermissionKey[] = [
  'scanQr',
  'manualAttendance',
  'markAlpha',
  'reviewLeaves',
  'manageStudents',
  'bulkPhotos',
  'printQrCards',
  'exportReports',
  'sendWaReminders',
  'viewAllClasses',
];

export const PERMISSION_META: PermissionMeta[] = [
  {
    key: 'scanQr',
    label: 'Scan QR Kehadiran',
    shortLabel: 'Scan QR',
    description: 'Membuka pemindai QR gerbang/kelas untuk mencatat hadir & pulang.',
    group: 'Kehadiran',
  },
  {
    key: 'manualAttendance',
    label: 'Input Absensi Manual',
    shortLabel: 'Absen Manual',
    description: 'Mencatat atau mengoreksi status hadir, terlambat, izin, atau sakit secara manual.',
    group: 'Kehadiran',
  },
  {
    key: 'markAlpha',
    label: 'Tandai Alpha Otomatis',
    shortLabel: 'Tandai Alpha',
    description: 'Menjalankan penandaan tanpa keterangan (Alpha) bagi yang belum presensi.',
    group: 'Kehadiran',
  },
  {
    key: 'reviewLeaves',
    label: 'Tinjau Izin & Sakit',
    shortLabel: 'Tinjau Izin',
    description: 'Menyetujui atau menolak pengajuan izin dan sakit dari orang tua maupun staf.',
    group: 'Kesiswaan & Izin',
  },
  {
    key: 'manageStudents',
    label: 'Kelola Data Siswa & Guru',
    shortLabel: 'Kelola Data',
    description: 'Menambah atau mengubah profil siswa, guru, dan tendik secara langsung.',
    group: 'Kesiswaan & Izin',
  },
  {
    key: 'bulkPhotos',
    label: 'Upload Foto Kartu',
    shortLabel: 'Upload Foto',
    description: 'Mengunggah foto profil satuan maupun massal untuk kartu identitas QR.',
    group: 'Kesiswaan & Izin',
  },
  {
    key: 'printQrCards',
    label: 'Cetak & Ekspor Kartu QR',
    shortLabel: 'Cetak Kartu',
    description: 'Mencetak kartu QR massal dan mengunduh arsip foto kartu (ZIP).',
    group: 'Kartu & Laporan',
  },
  {
    key: 'exportReports',
    label: 'Unduh Rekap Excel & PDF',
    shortLabel: 'Ekspor Laporan',
    description: 'Mengunduh laporan harian PDF resmi serta rekapitulasi mingguan/bulanan Excel.',
    group: 'Kartu & Laporan',
  },
  {
    key: 'sendWaReminders',
    label: 'Kirim Pengingat WhatsApp',
    shortLabel: 'Pengingat WA',
    description: 'Menggunakan tautan/pengiriman pengingat jadwal dan rekap harian ke wali murid atau guru.',
    group: 'Komunikasi & Sistem',
  },
  {
    key: 'viewAllClasses',
    label: 'Pantau Seluruh Kelas',
    shortLabel: 'Semua Kelas',
    description: 'Melihat data kehadiran lintas kelas, tidak terbatas pada kelas binaan saja.',
    group: 'Komunikasi & Sistem',
  },
];

export const PERMISSION_GROUPS: Array<PermissionMeta['group']> = [
  'Kehadiran',
  'Kesiswaan & Izin',
  'Kartu & Laporan',
  'Komunikasi & Sistem',
];

export const STAFF_PERMISSION_PROFILES: Array<{
  id: StaffPermissionProfile;
  label: string;
  shortLabel: string;
  description: string;
  baseRoleHint: string;
}> = [
  {
    id: 'petugas_piket',
    label: 'Petugas Piket',
    shortLabel: 'Petugas Piket',
    description: 'Bertugas di gerbang/piket harian untuk pemindaian QR, input manual, foto, dan kartu.',
    baseRoleHint: 'Akun Petugas tanpa mapel',
  },
  {
    id: 'wali_kelas',
    label: 'Wali Kelas',
    shortLabel: 'Wali Kelas',
    description: 'Memantau kehadiran kelas binaan, meninjau izin/sakit, mengunduh rekap, dan menyapa wali murid.',
    baseRoleHint: 'Akun Wali Kelas / KTU & Kepsek',
  },
  {
    id: 'guru_mapel',
    label: 'Guru Mata Pelajaran',
    shortLabel: 'Guru Mapel',
    description: 'Mengambil presensi sesi pelajaran, memantau kelas ajar, dan mengunduh rekap mengajar.',
    baseRoleHint: 'Akun Petugas dengan mapel',
  },
];

export const FULL_PERMISSION_SET: PermissionSet = {
  scanQr: true,
  manualAttendance: true,
  markAlpha: true,
  reviewLeaves: true,
  manageStudents: true,
  bulkPhotos: true,
  printQrCards: true,
  exportReports: true,
  sendWaReminders: true,
  viewAllClasses: true,
};

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMatrix = {
  petugas_piket: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: true,
    reviewLeaves: true,
    manageStudents: true,
    bulkPhotos: true,
    printQrCards: true,
    exportReports: true,
    sendWaReminders: false,
    viewAllClasses: true,
  },
  wali_kelas: {
    scanQr: false,
    manualAttendance: false,
    markAlpha: false,
    reviewLeaves: true,
    manageStudents: false,
    bulkPhotos: false,
    printQrCards: false,
    exportReports: true,
    sendWaReminders: true,
    viewAllClasses: false,
  },
  guru_mapel: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: false,
    reviewLeaves: false,
    manageStudents: false,
    bulkPhotos: true,
    printQrCards: true,
    exportReports: true,
    sendWaReminders: false,
    viewAllClasses: true,
  },
};

export const STRICT_ROLE_PERMISSIONS: RolePermissionsMatrix = {
  petugas_piket: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: false,
    reviewLeaves: false,
    manageStudents: false,
    bulkPhotos: false,
    printQrCards: false,
    exportReports: true,
    sendWaReminders: false,
    viewAllClasses: true,
  },
  wali_kelas: {
    scanQr: false,
    manualAttendance: false,
    markAlpha: false,
    reviewLeaves: true,
    manageStudents: false,
    bulkPhotos: false,
    printQrCards: false,
    exportReports: true,
    sendWaReminders: true,
    viewAllClasses: false,
  },
  guru_mapel: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: false,
    reviewLeaves: false,
    manageStudents: false,
    bulkPhotos: false,
    printQrCards: false,
    exportReports: true,
    sendWaReminders: false,
    viewAllClasses: false,
  },
};

export const FLEXIBLE_ROLE_PERMISSIONS: RolePermissionsMatrix = {
  petugas_piket: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: true,
    reviewLeaves: true,
    manageStudents: true,
    bulkPhotos: true,
    printQrCards: true,
    exportReports: true,
    sendWaReminders: true,
    viewAllClasses: true,
  },
  wali_kelas: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: false,
    reviewLeaves: true,
    manageStudents: false,
    bulkPhotos: true,
    printQrCards: true,
    exportReports: true,
    sendWaReminders: true,
    viewAllClasses: false,
  },
  guru_mapel: {
    scanQr: true,
    manualAttendance: true,
    markAlpha: false,
    reviewLeaves: true,
    manageStudents: false,
    bulkPhotos: true,
    printQrCards: true,
    exportReports: true,
    sendWaReminders: true,
    viewAllClasses: true,
  },
};

export function cloneRolePermissionsMatrix(
  matrix: RolePermissionsMatrix = DEFAULT_ROLE_PERMISSIONS
): RolePermissionsMatrix {
  return {
    petugas_piket: { ...matrix.petugas_piket },
    wali_kelas: { ...matrix.wali_kelas },
    guru_mapel: { ...matrix.guru_mapel },
  };
}

export function sanitizePermissionProfileInput(raw: unknown): StaffPermissionProfile | undefined {
  if (raw === 'petugas_piket' || raw === 'wali_kelas' || raw === 'guru_mapel') {
    return raw;
  }
  return undefined;
}

function sanitizePermissionSet(raw: unknown, fallback: PermissionSet): PermissionSet {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result = { ...fallback };
  for (const key of PERMISSION_KEYS) {
    if (typeof obj[key] === 'boolean') {
      result[key] = obj[key] as boolean;
    }
  }
  return result;
}

export function sanitizeRolePermissionsMatrix(raw: unknown): RolePermissionsMatrix {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    petugas_piket: sanitizePermissionSet(obj.petugas_piket, DEFAULT_ROLE_PERMISSIONS.petugas_piket),
    wali_kelas: sanitizePermissionSet(obj.wali_kelas, DEFAULT_ROLE_PERMISSIONS.wali_kelas),
    guru_mapel: sanitizePermissionSet(obj.guru_mapel, DEFAULT_ROLE_PERMISSIONS.guru_mapel),
  };
}

export function sanitizePermissionOverrides(raw: unknown): PermissionOverrides | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const cleaned: PermissionOverrides = {};
  let count = 0;
  for (const key of PERMISSION_KEYS) {
    if (typeof obj[key] === 'boolean') {
      cleaned[key] = obj[key] as boolean;
      count += 1;
    }
  }
  return count > 0 ? cleaned : undefined;
}

export function resolveUserPermissionProfile(
  user: Pick<ServerUser | ClientUser | SessionInfo, 'role' | 'subject' | 'permissionProfile'> | null | undefined
): PermissionProfile | null {
  if (!user) return null;
  if (user.role === 'admin') return 'admin';
  if (user.role === 'orang_tua') return null;
  const explicit = sanitizePermissionProfileInput(user.permissionProfile);
  if (explicit) return explicit;
  if (user.role === 'wali_kelas') return 'wali_kelas';
  // petugas role: distinguish Guru Mapel (has subject) vs Petugas Piket
  if (typeof user.subject === 'string' && user.subject.trim().length > 0) {
    return 'guru_mapel';
  }
  return 'petugas_piket';
}

export function getPermissionProfileLabel(profile: PermissionProfile | null | undefined): string {
  if (profile === 'admin') return 'Admin Madrasah';
  if (profile === 'petugas_piket') return 'Petugas Piket';
  if (profile === 'wali_kelas') return 'Wali Kelas';
  if (profile === 'guru_mapel') return 'Guru Mapel';
  return 'Pengguna';
}

export function resolveEffectivePermissions(
  user:
    | Pick<ServerUser | ClientUser | SessionInfo, 'role' | 'subject' | 'permissionProfile' | 'permissionOverrides'>
    | null
    | undefined,
  matrix?: RolePermissionsMatrix | null
): PermissionSet {
  if (!user) {
    return PERMISSION_KEYS.reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {} as PermissionSet);
  }
  if (user.role === 'admin') {
    return { ...FULL_PERMISSION_SET };
  }
  const profile = resolveUserPermissionProfile(user);
  if (!profile || profile === 'admin') {
    return { ...FULL_PERMISSION_SET };
  }
  const safeMatrix = sanitizeRolePermissionsMatrix(matrix);
  const effective: PermissionSet = { ...safeMatrix[profile] };
  const overrides = sanitizePermissionOverrides(user.permissionOverrides);
  if (overrides) {
    for (const key of PERMISSION_KEYS) {
      if (typeof overrides[key] === 'boolean') {
        effective[key] = overrides[key] as boolean;
      }
    }
  }
  return effective;
}

export function hasEffectivePermission(
  session:
    | Pick<SessionInfo, 'role' | 'subject' | 'permissionProfile' | 'permissionOverrides' | 'effectivePermissions'>
    | null
    | undefined,
  key: PermissionKey,
  matrix?: RolePermissionsMatrix | null
): boolean {
  if (!session) return false;
  if (session.role === 'admin') return true;
  if (session.effectivePermissions && typeof session.effectivePermissions[key] === 'boolean') {
    return session.effectivePermissions[key];
  }
  return resolveEffectivePermissions(session, matrix)[key];
}

export function countPermissionOverrides(overrides?: PermissionOverrides | null): number {
  if (!overrides) return 0;
  let total = 0;
  for (const key of PERMISSION_KEYS) {
    if (typeof overrides[key] === 'boolean') total += 1;
  }
  return total;
}

export function countMatrixDifferences(a: RolePermissionsMatrix, b: RolePermissionsMatrix): number {
  let diffs = 0;
  for (const profile of ['petugas_piket', 'wali_kelas', 'guru_mapel'] as StaffPermissionProfile[]) {
    for (const key of PERMISSION_KEYS) {
      if (Boolean(a[profile]?.[key]) !== Boolean(b[profile]?.[key])) {
        diffs += 1;
      }
    }
  }
  return diffs;
}
