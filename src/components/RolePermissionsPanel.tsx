import {
  Check,
  Lock,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  DEFAULT_ROLE_PERMISSIONS,
  FLEXIBLE_ROLE_PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_KEYS,
  PERMISSION_META,
  STAFF_PERMISSION_PROFILES,
  STRICT_ROLE_PERMISSIONS,
  cloneRolePermissionsMatrix,
  countMatrixDifferences,
  countPermissionOverrides,
  getPermissionProfileLabel,
  resolveEffectivePermissions,
  resolveUserPermissionProfile,
  sanitizeRolePermissionsMatrix,
} from '../shared/permissions';
import type {
  ClientUser,
  PermissionKey,
  PermissionOverrides,
  RolePermissionsMatrix,
  StaffPermissionProfile,
} from '../shared/types';
import { usePortal } from './PortalContext';

type PanelSection = 'matrix' | 'users';
type OverrideChoice = 'inherit' | 'allow' | 'deny';

export function RolePermissionsPanel() {
  const { users, staffSettings, publicSettings, toast, refreshBootstrap } = usePortal();
  const savedMatrix = useMemo(
    () => sanitizeRolePermissionsMatrix((staffSettings ?? publicSettings).rolePermissions),
    [staffSettings, publicSettings]
  );

  const [section, setSection] = useState<PanelSection>('matrix');
  const [draftMatrix, setDraftMatrix] = useState<RolePermissionsMatrix>(() =>
    cloneRolePermissionsMatrix(savedMatrix)
  );
  const [savingMatrix, setSavingMatrix] = useState(false);

  // Per-user override editor state
  const [userSearch, setUserSearch] = useState('');
  const [profileFilter, setProfileFilter] = useState<'all' | StaffPermissionProfile | 'customized'>('all');
  const [editingUser, setEditingUser] = useState<ClientUser | null>(null);
  const [editProfile, setEditProfile] = useState<StaffPermissionProfile>('petugas_piket');
  const [editOverrides, setEditOverrides] = useState<PermissionOverrides>({});
  const [savingUserPerms, setSavingUserPerms] = useState(false);

  useEffect(() => {
    setDraftMatrix(cloneRolePermissionsMatrix(savedMatrix));
  }, [savedMatrix]);

  const unsavedDiffs = useMemo(
    () => countMatrixDifferences(draftMatrix, savedMatrix),
    [draftMatrix, savedMatrix]
  );

  const staffUsers = useMemo(
    () =>
      users
        .filter((u) => u.role !== 'admin')
        .sort((a, b) => a.name.localeCompare(b.name, 'id')),
    [users]
  );

  const profileCounts = useMemo(() => {
    const counts = { petugas_piket: 0, wali_kelas: 0, guru_mapel: 0, customized: 0 };
    for (const u of staffUsers) {
      const p = resolveUserPermissionProfile(u);
      if (p === 'petugas_piket' || p === 'wali_kelas' || p === 'guru_mapel') {
        counts[p] += 1;
      }
      if (countPermissionOverrides(u.permissionOverrides) > 0 || u.permissionProfile) {
        counts.customized += 1;
      }
    }
    return counts;
  }, [staffUsers]);

  const filteredStaffUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return staffUsers.filter((u) => {
      const prof = resolveUserPermissionProfile(u);
      const customCount = countPermissionOverrides(u.permissionOverrides) + (u.permissionProfile ? 1 : 0);
      if (profileFilter === 'customized' && customCount === 0) return false;
      if (profileFilter !== 'all' && profileFilter !== 'customized' && prof !== profileFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.subject || '').toLowerCase().includes(q) ||
        (u.assignedClass || '').toLowerCase().includes(q)
      );
    });
  }, [staffUsers, userSearch, profileFilter]);

  const toggleMatrixCell = (profile: StaffPermissionProfile, key: PermissionKey) => {
    setDraftMatrix((prev) => ({
      ...prev,
      [profile]: {
        ...prev[profile],
        [key]: !prev[profile][key],
      },
    }));
  };

  const applyPreset = (preset: RolePermissionsMatrix, label: string) => {
    setDraftMatrix(cloneRolePermissionsMatrix(preset));
    toast(`Preset "${label}" diterapkan ke pratinjau. Klik Simpan Matriks untuk mengaktifkan.`, 'info');
  };

  const handleSaveMatrix = async () => {
    setSavingMatrix(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/permissions/matrix', {
        method: 'PUT',
        body: JSON.stringify({ matrix: draftMatrix }),
      });
      await refreshBootstrap();
      toast(res.message || 'Matriks hak akses berhasil disimpan.', 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan matriks hak akses.', 'error');
    } finally {
      setSavingMatrix(false);
    }
  };

  const openUserEditor = (user: ClientUser) => {
    const detected = resolveUserPermissionProfile(user);
    setEditingUser(user);
    setEditProfile(
      detected === 'petugas_piket' || detected === 'wali_kelas' || detected === 'guru_mapel'
        ? detected
        : 'petugas_piket'
    );
    setEditOverrides({ ...(user.permissionOverrides ?? {}) });
  };

  const setOverrideChoice = (key: PermissionKey, choice: OverrideChoice) => {
    setEditOverrides((prev) => {
      const next = { ...prev };
      if (choice === 'inherit') delete next[key];
      else next[key] = choice === 'allow';
      return next;
    });
  };

  const handleSaveUserPerms = async (reset = false) => {
    if (!editingUser) return;
    setSavingUserPerms(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        `/api/users/${editingUser.id}/permissions`,
        {
          method: 'PUT',
          body: JSON.stringify(
            reset
              ? { reset: true }
              : {
                  permissionProfile: editProfile,
                  permissionOverrides: editOverrides,
                }
          ),
        }
      );
      await refreshBootstrap();
      toast(res.message || 'Wewenang pengguna berhasil diperbarui.', 'success');
      setEditingUser(null);
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan wewenang pengguna.', 'error');
    } finally {
      setSavingUserPerms(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Manajemen Hak Akses &amp; Wewenang Terperinci
              </h3>
              {unsavedDiffs > 0 && (
                <span className="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                  {unsavedDiffs} perubahan belum disimpan
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Atur wewenang khusus secara fleksibel untuk <strong>Petugas Piket</strong>,{' '}
              <strong>Wali Kelas</strong>, dan <strong>Guru Mata Pelajaran</strong>. Perubahan berlaku langsung di sisi server tanpa perlu login ulang.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => setSection('matrix')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                section === 'matrix'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Matriks Peran
            </button>
            <button
              type="button"
              onClick={() => setSection('users')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                section === 'users'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Khusus Per User ({profileCounts.customized})
            </button>
          </div>
        </div>

        {/* Role Profile Counters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {STAFF_PERMISSION_PROFILES.map((prof) => {
            const enabledCount = PERMISSION_KEYS.filter((k) => draftMatrix[prof.id][k]).length;
            return (
              <div
                key={prof.id}
                className="rounded-lg border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/50 flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">{prof.label}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    {prof.description}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    {enabledCount}/{PERMISSION_KEYS.length} izin
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {profileCounts[prof.id]} akun
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 1: Interactive Role Matrix */}
      {section === 'matrix' && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mr-1">
                Preset Cepat:
              </span>
              <button
                type="button"
                onClick={() => applyPreset(DEFAULT_ROLE_PERMISSIONS, 'Default Madrasah')}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                Default Madrasah
              </button>
              <button
                type="button"
                onClick={() => applyPreset(STRICT_ROLE_PERMISSIONS, 'Mode Ketat')}
                className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
              >
                Mode Ketat
              </button>
              <button
                type="button"
                onClick={() => applyPreset(FLEXIBLE_ROLE_PERMISSIONS, 'Mode Fleksibel')}
                className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                Mode Fleksibel
              </button>
            </div>

            <div className="flex items-center gap-2">
              {unsavedDiffs > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftMatrix(cloneRolePermissionsMatrix(savedMatrix))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Batal
                </button>
              )}
              <button
                type="button"
                disabled={savingMatrix}
                onClick={() => void handleSaveMatrix()}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60 transition-colors"
              >
                <Save className="h-3.5 w-3.5" />
                {savingMatrix ? 'Menyimpan...' : 'Simpan Matriks Wewenang'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold min-w-[260px]">Hak Akses / Wewenang</th>
                  {STAFF_PERMISSION_PROFILES.map((prof) => (
                    <th key={prof.id} className="px-3 py-3 text-center font-semibold min-w-[130px]">
                      <span className="block text-slate-900 dark:text-white">{prof.shortLabel}</span>
                      <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        {profileCounts[prof.id]} akun
                      </span>
                    </th>
                  ))}
                  <th className="px-3 py-3 text-center font-semibold min-w-[90px] text-slate-500">
                    Admin
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {PERMISSION_GROUPS.map((group) => {
                  const groupItems = PERMISSION_META.filter((m) => m.group === group);
                  return (
                    <Fragment key={`grp-block-${group}`}>
                      <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                        <td
                          colSpan={5}
                          className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                        >
                          {group}
                        </td>
                      </tr>
                      {groupItems.map((item) => (
                        <tr
                          key={item.key}
                          className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {item.description}
                            </p>
                          </td>
                          {STAFF_PERMISSION_PROFILES.map((prof) => {
                            const allowed = draftMatrix[prof.id][item.key];
                            const changed = allowed !== savedMatrix[prof.id][item.key];
                            return (
                              <td key={`${prof.id}-${item.key}`} className="px-3 py-3 text-center">
                                <button
                                  type="button"
                                  aria-pressed={allowed}
                                  aria-label={`${item.label} untuk ${prof.label}: ${allowed ? 'Diizinkan' : 'Dibatasi'}`}
                                  onClick={() => toggleMatrixCell(prof.id, item.key)}
                                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-all ${
                                    allowed
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500'
                                  } ${changed ? 'ring-2 ring-amber-400/70' : ''}`}
                                >
                                  {allowed ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" />
                                      Aktif
                                    </>
                                  ) : (
                                    <>
                                      <X className="h-3.5 w-3.5" />
                                      Tutup
                                    </>
                                  )}
                                </button>
                              </td>
                            );
                          })}
                          <td className="px-3 py-3 text-center">
                            <span
                              title="Admin selalu memiliki akses penuh"
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            >
                              <Lock className="h-3 w-3" />
                              Penuh
                            </span>
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <Shield className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Semua pembatasan diverifikasi langsung di server (API Scan QR, Absen Manual, Izin/Sakit, Kelola Data, Foto Massal, &amp; Ekspor Laporan). Pengaturan Admin utama dan integrasi Spreadsheet Read-Only tetap dikunci khusus untuk Admin.
            </span>
          </div>
        </section>
      )}

      {/* Section 2: Per-User Special Overrides */}
      {section === 'users' && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="p-3.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Cari nama, username, mapel, atau kelas..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <select
              aria-label="Filter profil hak akses"
              value={profileFilter}
              onChange={(e) =>
                setProfileFilter(e.target.value as 'all' | StaffPermissionProfile | 'customized')
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Akun Staf ({staffUsers.length})</option>
              <option value="petugas_piket">Petugas Piket ({profileCounts.petugas_piket})</option>
              <option value="wali_kelas">Wali Kelas ({profileCounts.wali_kelas})</option>
              <option value="guru_mapel">Guru Mapel ({profileCounts.guru_mapel})</option>
              <option value="customized">Punya Wewenang Khusus ({profileCounts.customized})</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5">Nama &amp; Username</th>
                  <th className="px-4 py-2.5">Profil Wewenang</th>
                  <th className="px-4 py-2.5">Kelas / Mapel</th>
                  <th className="px-4 py-2.5">Status Khusus</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStaffUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Tidak ada akun staf yang sesuai dengan pencarian ini.
                    </td>
                  </tr>
                ) : (
                  filteredStaffUsers.map((user) => {
                    const prof = resolveUserPermissionProfile(user);
                    const overrideCount = countPermissionOverrides(user.permissionOverrides);
                    const effective = resolveEffectivePermissions(user, savedMatrix);
                    const activeTotal = PERMISSION_KEYS.filter((k) => effective[k]).length;
                    return (
                      <tr
                        key={user.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">{user.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{user.username}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {getPermissionProfileLabel(prof)}
                          </span>
                          {user.permissionProfile && (
                            <span className="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                              (khusus)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {user.assignedClass || user.subject || 'Lintas kelas'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {activeTotal}/{PERMISSION_KEYS.length} aktif
                            </span>
                            {overrideCount > 0 ? (
                              <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                {overrideCount} pengecualian
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">Ikuti default peran</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openUserEditor(user)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <UserCog className="h-3.5 w-3.5" />
                            Atur Wewenang
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Per-User Permission Override Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Atur wewenang ${editingUser.name}`}
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  Atur Wewenang Khusus: {editingUser.name}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  @{editingUser.username} · {editingUser.assignedClass || editingUser.subject || 'Umum'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup dialog"
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Profile Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Profil Dasar Pengguna
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {STAFF_PERMISSION_PROFILES.map((prof) => {
                    const active = editProfile === prof.id;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => setEditProfile(prof.id)}
                        className={`text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
                          active
                            ? 'accent-border accent-soft-bg accent-text font-bold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {prof.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Overrides List */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Pengecualian Wewenang Individual
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  {PERMISSION_META.map((item) => {
                    const defaultVal = savedMatrix[editProfile][item.key];
                    const overrideVal = editOverrides[item.key];
                    const choice: OverrideChoice =
                      overrideVal === true ? 'allow' : overrideVal === false ? 'deny' : 'inherit';
                    return (
                      <div
                        key={item.key}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900"
                      >
                        <div className="min-w-[180px] flex-1">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            {item.label}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            Default {getPermissionProfileLabel(editProfile)}:{' '}
                            <strong className={defaultVal ? 'text-emerald-600' : 'text-slate-500'}>
                              {defaultVal ? 'Aktif' : 'Tutup'}
                            </strong>
                          </p>
                        </div>
                        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950 text-[11px]">
                          {(
                            [
                              { id: 'inherit', label: 'Default' },
                              { id: 'allow', label: 'Izinkan' },
                              { id: 'deny', label: 'Tolak' },
                            ] as Array<{ id: OverrideChoice; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setOverrideChoice(item.key, opt.id)}
                              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                                choice === opt.id
                                  ? opt.id === 'allow'
                                    ? 'bg-emerald-600 text-white'
                                    : opt.id === 'deny'
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={savingUserPerms}
                onClick={() => void handleSaveUserPerms(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset ke Default
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={savingUserPerms}
                  onClick={() => void handleSaveUserPerms(false)}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingUserPerms ? 'Menyimpan...' : 'Simpan Wewenang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
