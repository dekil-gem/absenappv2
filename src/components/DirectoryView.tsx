import {
  Check,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Info,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { apiDownloadFile, apiFetch, readFileAsDataUrl } from '../lib/api';
import { compressCardPhotoFile, isCustomPhotoUrl } from '../lib/photoUtils';
import { generateQrDataUrl } from '../lib/qr';
import { hasEffectivePermission } from '../shared/permissions';
import {
  getDefaultClassNameForType,
  getPersonCodeLabel,
  getPersonTypeLabel,
  getPersonTypeShortLabel,
  getTodayDateString,
  isStaffSupervisionScope,
  STAFF_SUPERVISION_SCOPES,
  TEACHER_UNIT_NAME,
  TENDIK_UNIT_NAME,
} from '../shared/rules';
import type { PersonRecord, PersonType } from '../shared/types';
import { ChangeRequestsPanel } from './ChangeRequestsPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { GenderAvatar } from './GenderAvatar';
import { PaginationBar } from './PaginationBar';
import { usePortal } from './PortalContext';

const LIMIT_OPTIONS = [5, 10, 25, 50, 100, 250, 0] as const;

export function DirectoryView() {
  const { people, attendance, classes, changeRequests, session, staffSettings, toast, refreshBootstrap } = usePortal();
  const today = getTodayDateString();
  const isAdmin = session?.role === 'admin';
  const isWali = session?.role === 'wali_kelas';
  const isStaffScope = isWali && isStaffSupervisionScope(session?.assignedClass);
  const isClassOnlyWali = isWali && !isStaffScope;
  const assignedScope = session?.assignedClass ?? '';

  const canDirectEdit = isAdmin || hasEffectivePermission(session, 'manageStudents', staffSettings?.rolePermissions);
  const canDirectDelete = isAdmin;
  const canEdit = canDirectEdit || isWali;
  const canDelete = canDirectDelete || isWali;
  const canExportExcel = isAdmin;
  const canSeeApprovals = isAdmin || isWali;
  const pendingRequestCount = useMemo(
    () => changeRequests.filter((r) => r.status === 'Menunggu').length,
    [changeRequests]
  );

  const density = staffSettings?.tableDensity ?? 'normal';
  const rowPad = density === 'compact' ? 'py-1.5 px-3' : density === 'comfortable' ? 'py-3.5 px-4' : 'py-2.5 px-3.5';

  const [activeTab, setActiveTab] = useState<'list' | 'approvals'>('list');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | PersonType>('all');
  const [classFilter, setClassFilter] = useState('all');
  const [limit, setLimit] = useState<number>(25);
  const [page, setPage] = useState<number>(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PersonRecord | null>(null);
  const [requestReason, setRequestReason] = useState('');
  const [form, setForm] = useState({
    type: 'siswa' as PersonType,
    code: '',
    name: '',
    gender: 'L' as 'L' | 'P',
    className: 'X IPA 1',
    phone: '',
    parentName: '',
    homeroomTeacher: '',
    homeroomPhone: '',
    subject: '',
    photoUrl: '',
    signatureUrl: '',
    autoCreateUser: true,
    userRole: 'petugas' as 'petugas' | 'wali_kelas',
    userAssignedClass: 'Guru & Tendik',
  });
  const [saving, setSaving] = useState(false);
  const [teacherCred, setTeacherCred] = useState<{
    name: string;
    username: string;
    password: string;
    role: string;
    subject: string;
    assignedClass: string;
    waMeUrl: string;
  } | null>(null);
  const [copiedCred, setCopiedCred] = useState(false);

  const [qrPerson, setQrPerson] = useState<PersonRecord | null>(null);
  const [qrImg, setQrImg] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PersonRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [submittingDeleteRequest, setSubmittingDeleteRequest] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [deleteMenuOpen, setDeleteMenuOpen] = useState(false);
  const [deleteAllScope, setDeleteAllScope] = useState<'all' | PersonType | null>(null);
  const [deletingBatch, setDeletingBatch] = useState(false);

  // Hybrid class selector (dropdown vs manual input)
  const [classInputMode, setClassInputMode] = useState<'select' | 'manual'>('select');

  // Class Excel import modal (Admin, Petugas & Wali Kelas)
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [excelClassMode, setExcelClassMode] = useState<'select' | 'manual'>('select');
  const [excelTargetClass, setExcelTargetClass] = useState('');
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const classExcelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const valid = new Set(people.map((p) => p.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [people]);

  useEffect(() => {
    if (!qrPerson) {
      setQrImg('');
      return;
    }
    void generateQrDataUrl(qrPerson.qrValue, 360).then(setQrImg);
  }, [qrPerson]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return people.filter((p) => {
      if (typeFilter !== 'all' && p.type !== typeFilter) return false;
      if (classFilter !== 'all' && p.className !== classFilter) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.className.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [people, search, typeFilter, classFilter]);

  const typeCounts = useMemo(() => {
    let siswa = 0;
    let guru = 0;
    let tendik = 0;
    for (const p of people) {
      if (p.type === 'guru') guru++;
      else if (p.type === 'tendik') tendik++;
      else siswa++;
    }
    return { all: people.length, siswa, guru, tendik };
  }, [people]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter, classFilter, limit]);

  const totalPages = limit > 0 ? Math.max(1, Math.ceil(filtered.length / limit)) : 1;
  const safePage = Math.min(page, totalPages);
  const displayed = useMemo(() => {
    if (limit <= 0) return filtered;
    const start = (safePage - 1) * limit;
    return filtered.slice(start, start + limit);
  }, [filtered, limit, safePage]);

  const todayMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of attendance) {
      if (a.date === today) m.set(a.personId, a.status);
    }
    return m;
  }, [attendance, today]);

  const openAdd = () => {
    setEditing(null);
    setRequestReason('');
    let defaultType: PersonType = 'siswa';
    let defaultClass = classes[0] ?? 'X IPA 1';
    if (isClassOnlyWali) {
      defaultType = 'siswa';
      defaultClass = assignedScope || defaultClass;
    } else if (isStaffScope) {
      if (assignedScope === TENDIK_UNIT_NAME) {
        defaultType = 'tendik';
        defaultClass = TENDIK_UNIT_NAME;
      } else {
        defaultType = 'guru';
        defaultClass = TEACHER_UNIT_NAME;
      }
    }
    setForm({
      type: defaultType,
      code: '',
      name: '',
      gender: 'L',
      className: defaultClass,
      phone: '',
      parentName: '',
      homeroomTeacher: isClassOnlyWali ? (session?.name ?? '') : '',
      homeroomPhone: '',
      subject: '',
      photoUrl: '',
      signatureUrl: '',
      autoCreateUser: true,
      userRole: 'petugas',
      userAssignedClass: classes[0] ?? 'Guru & Tendik',
    });
    setModalOpen(true);
  };

  const openEdit = (p: PersonRecord) => {
    setEditing(p);
    setRequestReason('');
    setForm({
      type: p.type,
      code: p.code,
      name: p.name,
      gender: p.gender,
      className: p.className,
      phone: p.phone,
      parentName: p.parentName ?? '',
      homeroomTeacher: p.homeroomTeacher ?? '',
      homeroomPhone: p.homeroomPhone ?? '',
      subject: p.subject ?? '',
      photoUrl: p.photoUrl,
      signatureUrl: p.signatureUrl ?? '',
      autoCreateUser: false,
      userRole: 'petugas',
      userAssignedClass: classes[0] ?? 'Guru & Tendik',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (isWali) {
        await apiFetch('/api/change-requests', {
          method: 'POST',
          body: JSON.stringify({
            action: editing ? 'update' : 'add',
            targetPersonId: editing?.id,
            reason: requestReason.trim(),
            data: form,
          }),
        });
        toast(
          editing
            ? `Pengajuan perubahan data ${form.name} dikirim ke Admin.`
            : `Pengajuan tambah data ${form.name} dikirim ke Admin.`,
          'success'
        );
        setModalOpen(false);
        setActiveTab('approvals');
        await refreshBootstrap();
        return;
      }

      if (editing) {
        await apiFetch(`/api/people/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        toast(`Data ${form.name} diperbarui.`, 'success');
      } else {
        const res = await apiFetch<{
          person: PersonRecord;
          createdUser?: {
            username: string;
            name: string;
            role: string;
            assignedClass: string;
            subject?: string;
            temporaryPassword: string;
            waMeUrl: string;
          };
        }>('/api/people', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        if (res.createdUser) {
          setTeacherCred({
            name: res.createdUser.name,
            username: res.createdUser.username,
            password: res.createdUser.temporaryPassword,
            role: res.createdUser.role,
            subject: res.createdUser.subject ?? '',
            assignedClass: res.createdUser.assignedClass,
            waMeUrl: res.createdUser.waMeUrl,
          });
          toast(
            `Data guru & akun login (${res.createdUser.username}) berhasil dibuat otomatis.`,
            'success'
          );
        } else {
          toast(`Data ${form.name} ditambahkan.`, 'success');
        }
      }
      setModalOpen(false);
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/people/${deleteTarget.id}`, { method: 'DELETE' });
      toast(`Data ${deleteTarget.name} dihapus.`, 'success');
      setDeleteTarget(null);
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleRequestDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setSubmittingDeleteRequest(true);
    try {
      await apiFetch('/api/change-requests', {
        method: 'POST',
        body: JSON.stringify({
          action: 'delete',
          targetPersonId: deleteTarget.id,
          reason: deleteReason.trim(),
        }),
      });
      toast(`Pengajuan hapus ${deleteTarget.name} dikirim ke Admin.`, 'success');
      setDeleteTarget(null);
      setDeleteReason('');
      setActiveTab('approvals');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmittingDeleteRequest(false);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const displayedIds = displayed.map((p) => p.id);
  const allDisplayedSelected =
    displayedIds.length > 0 && displayedIds.every((id) => selectedIds.has(id));
  const someDisplayedSelected = displayedIds.some((id) => selectedIds.has(id));

  const toggleSelectAllDisplayed = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allDisplayedSelected) {
        for (const id of displayedIds) next.delete(id);
      } else {
        for (const id of displayedIds) next.add(id);
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filtered.map((p) => p.id)));
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setDeletingBatch(true);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        deletedAttendance: number;
        deletedLeaves: number;
      }>('/api/people/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids, deleteRelated: true }),
      });
      setSelectedIds(new Set());
      setBulkConfirmOpen(false);
      toast(
        `${res.deletedCount} data berhasil dihapus${
          res.deletedAttendance > 0 ? ` (${res.deletedAttendance} log absensi ikut dibersihkan)` : ''
        }.`,
        'success'
      );
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setDeletingBatch(false);
    }
  };

  const handleDeleteAll = async () => {
    if (!deleteAllScope) return;
    setDeletingBatch(true);
    try {
      const res = await apiFetch<{
        deletedCount: number;
        deletedAttendance: number;
        deletedLeaves: number;
      }>('/api/people/delete-all', {
        method: 'POST',
        body: JSON.stringify({ scope: deleteAllScope, deleteRelated: true }),
      });
      setSelectedIds(new Set());
      setDeleteAllScope(null);
      setDeleteMenuOpen(false);
      const label =
        deleteAllScope === 'siswa'
          ? 'siswa'
          : deleteAllScope === 'guru'
            ? 'dewan guru'
            : deleteAllScope === 'tendik'
              ? 'staf TU / tendik'
              : 'direktori';
      toast(
        `Seluruh data ${label} (${res.deletedCount} data) berhasil dihapus.`,
        'success'
      );
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setDeletingBatch(false);
    }
  };

  const deleteAllMeta = (() => {
    if (deleteAllScope === 'siswa') {
      return { title: 'Hapus Semua Data Siswa?', label: 'siswa', count: typeCounts.siswa };
    }
    if (deleteAllScope === 'guru') {
      return { title: 'Hapus Semua Data Dewan Guru?', label: 'dewan guru', count: typeCounts.guru };
    }
    if (deleteAllScope === 'tendik') {
      return { title: 'Hapus Semua Data Staf TU / Tendik?', label: 'staf TU / tendik', count: typeCounts.tendik };
    }
    return { title: 'Hapus Semua Data Direktori?', label: 'siswa, guru & staf TU / tendik', count: typeCounts.all };
  })();

  const handleExcelDownload = async () => {
    try {
      await apiDownloadFile('/api/excel/download', 'absensi_terpusat.xlsx');
      toast('Buku kerja absensi_terpusat.xlsx berhasil diunduh.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const openExcelImportModal = () => {
    if (isWali) {
      setExcelTargetClass(assignedScope);
      setExcelClassMode('select');
    } else {
      const initial = classFilter !== 'all' ? classFilter : (classes[0] ?? 'X IPA 1');
      setExcelTargetClass(initial);
      setExcelClassMode(classes.includes(initial) ? 'select' : 'manual');
    }
    setExcelModalOpen(true);
  };

  const handleDownloadClassTemplate = async () => {
    try {
      const cls = isWali ? assignedScope : excelTargetClass.trim() || classes[0] || 'X IPA 1';
      const safe = cls.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'kelas';
      await apiDownloadFile(
        `/api/excel/template-class?className=${encodeURIComponent(cls)}`,
        `template_siswa_${safe}.xlsx`
      );
      toast(`Template Excel siswa kelas ${cls} berhasil diunduh.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleUploadClassExcel = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      toast('Gunakan berkas Excel (.xlsx / .xls) atau CSV (.csv).', 'error');
      return;
    }
    setUploadingExcel(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiFetch<{
        ok: boolean;
        mode: 'direct' | 'change_request';
        message: string;
        added: number;
        updated: number;
        requested: number;
        skipped: number;
      }>('/api/excel/import-class', {
        method: 'POST',
        body: JSON.stringify({
          base64: dataUrl,
          defaultClass: isWali ? assignedScope : excelTargetClass.trim() || 'X IPA 1',
        }),
      });
      await refreshBootstrap();
      toast(res.message || 'Impor Excel selesai.', 'success');
      setExcelModalOpen(false);
      if (res.mode === 'change_request' && res.requested > 0) {
        setActiveTab('approvals');
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setUploadingExcel(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {isClassOnlyWali
              ? `Data Siswa Kelas ${assignedScope}`
              : isStaffScope
                ? `Data ${assignedScope}`
                : 'Direktori Siswa, Guru & Staf TU / Tendik'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Menampilkan <span className="font-mono">{displayed.length}</span> dari <span className="font-mono">{filtered.length}</span> data terdaftar.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {canExportExcel && activeTab === 'list' && (
            <button
              type="button"
              onClick={() => void handleExcelDownload()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              Unduh Excel
            </button>
          )}
          {canDirectDelete && activeTab === 'list' && people.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setDeleteMenuOpen((v) => !v)}
                aria-expanded={deleteMenuOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-4 w-4" />
                Hapus Semua
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              {deleteMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    aria-hidden="true"
                    onClick={() => setDeleteMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    className="absolute right-0 mt-1.5 z-30 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={typeCounts.siswa === 0}
                      onClick={() => {
                        setDeleteMenuOpen(false);
                        setDeleteAllScope('siswa');
                      }}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      <span>Hapus Semua Siswa</span>
                      <span className="font-mono text-[11px]">{typeCounts.siswa}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={typeCounts.guru === 0}
                      onClick={() => {
                        setDeleteMenuOpen(false);
                        setDeleteAllScope('guru');
                      }}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      <span>Hapus Semua Dewan Guru</span>
                      <span className="font-mono text-[11px]">{typeCounts.guru}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={typeCounts.tendik === 0}
                      onClick={() => {
                        setDeleteMenuOpen(false);
                        setDeleteAllScope('tendik');
                      }}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      <span>Hapus Semua Staf TU / Tendik</span>
                      <span className="font-mono text-[11px]">{typeCounts.tendik}</span>
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setDeleteMenuOpen(false);
                        setDeleteAllScope('all');
                      }}
                      className="w-full flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                    >
                      <span>Hapus Semua Data Direktori</span>
                      <span className="font-mono text-[11px]">{typeCounts.all}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                onClick={openExcelImportModal}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                Upload Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setClassInputMode(classes.length > 0 ? 'select' : 'manual');
                  openAdd();
                }}
                className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                {isWali ? 'Ajukan Tambah' : 'Tambah Data'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Tabs for Admin & Wali Kelas (Daftar vs Persetujuan) */}
      {canSeeApprovals && (
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'list'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {isClassOnlyWali ? `Daftar Siswa (${people.length})` : `Daftar Data (${people.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'approvals'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Persetujuan Data</span>
            {pendingRequestCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold font-mono">
                {pendingRequestCount}
              </span>
            )}
          </button>
        </div>
      )}

      {activeTab === 'approvals' && canSeeApprovals ? (
        <ChangeRequestsPanel />
      ) : (
        <>
          {isWali && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/35 dark:text-amber-200">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <p>
                Setiap pengajuan <strong>tambah</strong>, <strong>ubah</strong>, atau <strong>hapus</strong> data dari akun Wali Kelas akan dikirim ke <strong>Admin Madrasah</strong> untuk disetujui. Setelah disetujui, data utama, Excel, dan Google Spreadsheet otomatis tersinkronisasi (WIB).
              </p>
            </div>
          )}

          {/* Category Switch Tabs — hidden for single-class Wali Kelas */}
          {!isClassOnlyWali && !(isStaffScope && assignedScope !== 'Guru & Tendik') && (
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Kategori direktori">
              {(isStaffScope
                ? ([
                    { id: 'all', label: 'Semua', count: typeCounts.all },
                    { id: 'guru', label: 'Dewan Guru', count: typeCounts.guru },
                    { id: 'tendik', label: 'Staf TU / Tendik', count: typeCounts.tendik },
                  ] as Array<{ id: 'all' | PersonType; label: string; count: number }>)
                : ([
                    { id: 'all', label: 'Semua', count: typeCounts.all },
                    { id: 'siswa', label: 'Siswa', count: typeCounts.siswa },
                    { id: 'guru', label: 'Dewan Guru', count: typeCounts.guru },
                    { id: 'tendik', label: 'Staf TU / Tendik', count: typeCounts.tendik },
                  ] as Array<{ id: 'all' | PersonType; label: string; count: number }>)
              ).map((tab) => {
                const active = typeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTypeFilter(tab.id)}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'accent-border accent-soft-bg accent-text'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] opacity-80">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Filter Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-col lg:flex-row gap-3 lg:items-center">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Cari siswa atau guru"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isClassOnlyWali
                    ? `Cari nama, NISN, atau nomor WA siswa ${assignedScope}...`
                    : 'Cari nama, NISN/NIP, kelas, atau nomor WA...'
                }
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isClassOnlyWali ? (
                <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Kelas Binaan: {assignedScope}
                </span>
              ) : isStaffScope && assignedScope !== 'Guru & Tendik' ? (
                <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  Unit: {assignedScope}
                </span>
              ) : (
                <>
                  <select
                    aria-label="Filter tipe"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as 'all' | PersonType)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="all">Semua Tipe</option>
                    {!isStaffScope && <option value="siswa">Siswa</option>}
                    <option value="guru">Guru</option>
                    <option value="tendik">Staf TU / Tendik</option>
                  </select>
                  <select
                    aria-label="Filter kelas"
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="all">{isStaffScope ? 'Semua Unit' : 'Semua Kelas / Unit'}</option>
                    {!isStaffScope &&
                      classes.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    <option value={TEACHER_UNIT_NAME}>{TEACHER_UNIT_NAME}</option>
                    <option value={TENDIK_UNIT_NAME}>{TENDIK_UNIT_NAME}</option>
                  </select>
                </>
              )}
              <select
                aria-label="Jumlah tampil"
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 font-mono"
              >
                {LIMIT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt === 0 ? 'Tampil: Semua' : `Tampil: ${opt}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Multi-Select Batch Action Bar */}
          {canDirectDelete && selectedIds.size > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 dark:border-rose-900/70 dark:bg-rose-950/40">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="font-semibold text-rose-900 dark:text-rose-200">
              <span className="font-mono">{selectedIds.size}</span> data dipilih
            </span>
            {filtered.length > selectedIds.size && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="underline font-medium text-rose-700 hover:text-rose-900 dark:text-rose-300 dark:hover:text-rose-100"
              >
                Pilih semua hasil filter ({filtered.length})
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Batal Pilih
            </button>
            <button
              type="button"
              disabled={deletingBatch}
              onClick={() => setBulkConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Terpilih ({selectedIds.size})
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="max-h-[62vh] overflow-auto">
          <table className="w-full text-sm text-left">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 shadow-sm">
              <tr>
                {canDirectDelete && (
                  <th className={`${rowPad} w-10`}>
                    <input
                      type="checkbox"
                      aria-label="Pilih semua baris yang tampil"
                      checked={allDisplayedSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allDisplayedSelected && someDisplayedSelected;
                      }}
                      onChange={toggleSelectAllDisplayed}
                      className="h-4 w-4 rounded border-slate-300 accent-rose-600 cursor-pointer"
                    />
                  </th>
                )}
                <th className={rowPad}>Nama Lengkap</th>
                <th className={rowPad}>NISN / NIP</th>
                <th className={rowPad}>Tipe · Kelas</th>
                <th className={rowPad}>No. WhatsApp</th>
                <th className={rowPad}>Status Hari Ini</th>
                <th className={`${rowPad} text-right`}>Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayed.length === 0 ? (
                <tr>
                  <td colSpan={canDirectDelete ? 7 : 6} className="px-5 py-10 text-center text-slate-500 dark:text-slate-400">
                    Tidak ada data siswa, guru, atau tendik yang cocok dengan pencarian.
                  </td>
                </tr>
              ) : (
                displayed.map((p) => {
                  const status = todayMap.get(p.id) ?? 'Belum Absen';
                  const checked = selectedIds.has(p.id);
                  return (
                    <tr
                      key={p.id}
                      className={
                        checked
                          ? 'bg-rose-50/60 dark:bg-rose-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      {canDirectDelete && (
                        <td className={`${rowPad} w-10`}>
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${p.name}`}
                            checked={checked}
                            onChange={() => toggleSelectRow(p.id)}
                            className="h-4 w-4 rounded border-slate-300 accent-rose-600 cursor-pointer"
                          />
                        </td>
                      )}
                      <td className={rowPad}>
                        <div className="flex items-center gap-3 min-w-[200px]">
                          {isCustomPhotoUrl(p.photoUrl) ? (
                            <img
                              src={p.photoUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          ) : (
                            <GenderAvatar
                              gender={p.gender}
                              name={p.name}
                              seed={p.id}
                              animate={false}
                              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {p.name}
                            </p>
                            {p.parentName && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                Wali: {p.parentName}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className={`${rowPad} font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300`}>
                        {p.code}
                      </td>
                      <td className={`${rowPad} text-slate-700 dark:text-slate-300 whitespace-nowrap`}>
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold mr-1.5 ${
                            p.type === 'guru'
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                              : p.type === 'tendik'
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {getPersonTypeShortLabel(p.type)}
                        </span>
                        {p.className}
                      </td>
                      <td className={`${rowPad} font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400`}>
                        {p.phone || '—'}
                      </td>
                      <td className={rowPad}>
                        <span
                          className={`text-xs font-semibold ${
                            status === 'Hadir' || status === 'Pulang'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : status === 'Terlambat'
                                ? 'text-amber-700 dark:text-amber-400'
                                : status === 'Izin' || status === 'Sakit'
                                  ? 'text-blue-700 dark:text-blue-400'
                                  : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {status}
                        </span>
                      </td>
                      <td className={`${rowPad} text-right whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setQrPerson(p)}
                            aria-label={`Tampilkan QR ${p.name}`}
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              aria-label={`Edit ${p.name}`}
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteReason('');
                                setDeleteTarget(p);
                              }}
                              aria-label={isWali ? `Ajukan hapus ${p.name}` : `Hapus ${p.name}`}
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filtered.length}
          page={safePage}
          pageSize={limit}
          pageSizeOptions={LIMIT_OPTIONS}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setLimit(nextSize);
            setPage(1);
          }}
          unitLabel="data"
        />
      </div>
        </>
      )}

      {/* Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 my-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isWali
                  ? editing
                    ? `Ajukan Perubahan Data ${getPersonTypeLabel(form.type)}`
                    : `Ajukan Tambah ${isClassOnlyWali ? `Siswa ${assignedScope}` : assignedScope}`
                  : editing
                    ? `Ubah Data ${getPersonTypeLabel(form.type)}`
                    : 'Tambah Siswa / Guru / Tendik Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup modal"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tipe</label>
                  <select
                    value={form.type}
                    disabled={isClassOnlyWali || (isStaffScope && assignedScope !== 'Guru & Tendik')}
                    onChange={(e) => {
                      const nextType = e.target.value as PersonType;
                      setForm({
                        ...form,
                        type: nextType,
                        className: getDefaultClassNameForType(nextType, classes[0] ?? 'X IPA 1'),
                      });
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-900"
                  >
                    {!isStaffScope && <option value="siswa">Siswa</option>}
                    {(!isClassOnlyWali) && <option value="guru">Guru</option>}
                    {(!isClassOnlyWali) && <option value="tendik">Staf TU / Tendik</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {getPersonCodeLabel(form.type)}
                  </label>
                  <input
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Lengkap</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis Kelamin</label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value as 'L' | 'P' })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Kelas / Unit
                    </label>
                    {!isWali && form.type === 'siswa' && classes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setClassInputMode((m) => (m === 'select' ? 'manual' : 'select'))}
                        className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        {classInputMode === 'select' ? '+ Input Manual' : 'Pilih dari Daftar'}
                      </button>
                    )}
                  </div>
                  {!isWali && form.type === 'siswa' && classInputMode === 'select' && classes.length > 0 ? (
                    <select
                      required
                      value={classes.includes(form.className) ? form.className : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setClassInputMode('manual');
                          setForm({ ...form, className: '' });
                        } else {
                          setForm({ ...form, className: e.target.value });
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      {classes.map((cls) => (
                        <option key={cls} value={cls}>
                          {cls}
                        </option>
                      ))}
                      <option value="__custom__">+ Input Kelas Baru Manual...</option>
                    </select>
                  ) : (
                    <input
                      required
                      value={form.className}
                      disabled={isWali}
                      placeholder={form.type === 'siswa' ? 'Contoh: X IPA 1' : 'Unit / Jabatan'}
                      onChange={(e) => setForm({ ...form, className: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:disabled:bg-slate-900"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">No. WA Terdaftar</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                {form.type === 'siswa' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Orang Tua / Wali</label>
                      <input
                        value={form.parentName}
                        onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Wali Kelas</label>
                      <input
                        value={form.homeroomTeacher}
                        onChange={(e) => setForm({ ...form, homeroomTeacher: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">WA Wali Kelas</label>
                      <input
                        value={form.homeroomPhone}
                        onChange={(e) => setForm({ ...form, homeroomPhone: e.target.value })}
                        placeholder="0813xxxxxxxx"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </>
                )}
                {form.type === 'guru' && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Mata Pelajaran (Mapel)
                      </label>
                      <input
                        value={form.subject}
                        onChange={(e) => setForm({ ...form, subject: e.target.value })}
                        placeholder="Contoh: Matematika, PAI, Bahasa Indonesia"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    {isAdmin && !editing && (
                      <div className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5 dark:border-emerald-900/70 dark:bg-emerald-950/35">
                        <label className="flex items-start gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.autoCreateUser}
                            onChange={(e) => setForm({ ...form, autoCreateUser: e.target.checked })}
                            className="mt-0.5"
                          />
                          <span>
                            Otomatis buatkan akun pengguna guru (username &amp; sandi maks. 6 karakter)
                          </span>
                        </label>
                        {form.autoCreateUser && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pl-5">
                            <div>
                              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                                Portal Akses Guru
                              </label>
                              <select
                                value={form.userRole}
                                onChange={(e) =>
                                  setForm({
                                    ...form,
                                    userRole: e.target.value as 'petugas' | 'wali_kelas',
                                  })
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="petugas">Portal Petugas / Guru Mapel</option>
                                <option value="wali_kelas">Portal Wali Kelas / KTU / Kepsek</option>
                              </select>
                            </div>
                            {form.userRole === 'wali_kelas' && (
                              <div>
                                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                                  Kelas / Lingkup Portal
                                </label>
                                <select
                                  value={form.userAssignedClass}
                                  onChange={(e) =>
                                    setForm({ ...form, userAssignedClass: e.target.value })
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                >
                                  <optgroup label="KTU / Kepala Madrasah">
                                    {STAFF_SUPERVISION_SCOPES.map((scope) => (
                                      <option key={scope} value={scope}>
                                        {scope} (KTU / Kepsek)
                                      </option>
                                    ))}
                                  </optgroup>
                                  <optgroup label="Wali Kelas">
                                    {classes.map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                  </optgroup>
                                </select>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Pas Foto Kartu</label>
                  <div className="flex items-center gap-3">
                    {isCustomPhotoUrl(form.photoUrl) ? (
                      <img
                        src={form.photoUrl}
                        alt="Pratinjau foto"
                        className="h-14 w-11 rounded border border-slate-300 object-cover shrink-0"
                      />
                    ) : (
                      <GenderAvatar
                        gender={form.gender}
                        name={form.name}
                        className="h-14 w-11 rounded border border-slate-300 shrink-0"
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <Upload className="h-3.5 w-3.5" />
                        {isCustomPhotoUrl(form.photoUrl) ? 'Ganti Foto' : 'Unggah Foto'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const url = await compressCardPhotoFile(file);
                              setForm((prev) => ({ ...prev, photoUrl: url }));
                            } catch (err) {
                              toast((err as Error).message, 'error');
                            }
                          }}
                        />
                      </label>
                      {isCustomPhotoUrl(form.photoUrl) && (
                        <button
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, photoUrl: '' }))}
                          className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/50"
                        >
                          Pakai Avatar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Tanda Tangan (Opsional)</label>
                  <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <Upload className="h-3.5 w-3.5" />
                    Unggah TTD
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const url = await readFileAsDataUrl(file, 1 * 1024 * 1024);
                          setForm((prev) => ({ ...prev, signatureUrl: url }));
                        } catch (err) {
                          toast((err as Error).message, 'error');
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              {isWali && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan / Keterangan Pengajuan untuk Admin
                  </label>
                  <textarea
                    rows={2}
                    value={requestReason}
                    onChange={(e) => setRequestReason(e.target.value)}
                    placeholder={
                      editing
                        ? 'Contoh: Koreksi nomor WA orang tua / perbaikan ejaan nama / NISN'
                        : 'Contoh: Siswa pindahan baru masuk semester ini'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="accent-bg rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {saving
                    ? 'Mengirim...'
                    : isWali
                      ? 'Kirim Pengajuan ke Admin'
                      : 'Simpan Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Presentation Modal */}
      {qrPerson && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Presentasi Kode QR
              </span>
              <button
                type="button"
                onClick={() => setQrPerson(null)}
                aria-label="Tutup QR"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex justify-center">
              {qrImg ? (
                <img
                  src={qrImg}
                  alt={`QR ${qrPerson.name}`}
                  className="h-60 w-60 rounded-xl border border-slate-200 bg-white p-2"
                />
              ) : (
                <div className="h-60 w-60 rounded-xl bg-slate-100 animate-pulse" />
              )}
            </div>
            <div>
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">{qrPerson.name}</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {qrPerson.className} · <span className="font-mono">{qrPerson.qrValue}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {isWali ? (
        deleteTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Ajukan Hapus Data?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Data tidak langsung terhapus — pengajuan dikirim ke Admin untuk disetujui.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  aria-label="Tutup modal"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold text-slate-900 dark:text-white">{deleteTarget.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {deleteTarget.code} · {deleteTarget.className}
                </p>
              </div>
              <form onSubmit={handleRequestDelete} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Penghapusan
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder="Contoh: Pindah sekolah, lulus, atau data duplikat..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submittingDeleteRequest}
                    className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    {submittingDeleteRequest ? 'Mengirim...' : 'Kirim Pengajuan Hapus'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      ) : (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title="Hapus Data?"
          message={`Anda yakin ingin menghapus ${deleteTarget?.name ?? ''} dari direktori? Tindakan ini tidak dapat dibatalkan.`}
          confirmLabel="Hapus"
          danger
          onConfirm={() => void handleDelete()}
          onCancel={() => setDeleteTarget(null)}
        />
      )}

      <ConfirmDialog
        open={bulkConfirmOpen}
        title={`Hapus ${selectedIds.size} Data Terpilih?`}
        message={`Sebanyak ${selectedIds.size} data terpilih beserta riwayat absensi dan izin terkait akan dihapus permanen. Akun login pengguna tetap aman.`}
        confirmLabel={deletingBatch ? 'Menghapus...' : `Hapus ${selectedIds.size} Data`}
        danger
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setBulkConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteAllScope)}
        title={deleteAllMeta.title}
        message={`Seluruh ${deleteAllMeta.count} data ${deleteAllMeta.label} beserta riwayat absensi dan pengajuan izin terkait akan dihapus permanen. Akun login, pengaturan, dan logo madrasah tidak ikut terhapus.`}
        confirmLabel={deletingBatch ? 'Menghapus...' : 'Ya, Hapus Semua'}
        danger
        onConfirm={() => void handleDeleteAll()}
        onCancel={() => setDeleteAllScope(null)}
      />
      {teacherCred && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-emerald-300 bg-white p-6 dark:border-emerald-800 dark:bg-slate-900 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                Akun Guru Siap Dipakai
              </h3>
              <button
                type="button"
                onClick={() => setTeacherCred(null)}
                aria-label="Tutup info akun guru"
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              <p className="font-semibold text-sm text-slate-900 dark:text-white">{teacherCred.name}</p>
              {teacherCred.subject && (
                <p className="text-slate-600 dark:text-slate-300">Mapel: {teacherCred.subject}</p>
              )}
              <p className="text-slate-600 dark:text-slate-300">
                Portal:{' '}
                <strong>
                  {teacherCred.role === 'wali_kelas'
                    ? teacherCred.assignedClass === 'Guru & Tendik'
                      ? 'Wali Kelas (KTU / Kepsek)'
                      : `Wali Kelas (${teacherCred.assignedClass})`
                    : 'Petugas / Guru Mapel'}
                </strong>
              </p>
              <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 font-mono space-y-1">
                <p>
                  Username: <strong className="text-sm select-all">{teacherCred.username}</strong>
                </p>
                <p>
                  Kata Sandi:{' '}
                  <strong className="text-sm text-emerald-700 dark:text-emerald-400 select-all">
                    {teacherCred.password}
                  </strong>
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={async () => {
                  const text = `Info Akun ${teacherCred.name}\nUsername: ${teacherCred.username}\nKata Sandi: ${teacherCred.password}`;
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopiedCred(true);
                    toast('Username & kata sandi disalin.', 'success');
                    window.setTimeout(() => setCopiedCred(false), 1800);
                  } catch {
                    toast('Salin teks yang tampil di layar.', 'info');
                  }
                }}
                className="accent-bg w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
              >
                {copiedCred ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedCred ? 'Tersalin!' : 'Salin Username & Sandi'}
              </button>
              {teacherCred.waMeUrl && (
                <a
                  href={teacherCred.waMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  Kirim ke WhatsApp Guru
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setTeacherCred(null)}
                className="w-full rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Excel Data Siswa / Kelas Modal */}
      {excelModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Upload Excel Data Siswa"
        >
          <input
            ref={classExcelInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => void handleUploadClassExcel(e)}
          />
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Upload Excel / CSV Data {isStaffScope ? assignedScope : 'Siswa / Kelas'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Format didukung: <strong>.xlsx</strong>, <strong>.xls</strong>, atau <strong>.csv</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExcelModalOpen(false)}
                aria-label="Tutup modal upload Excel"
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            {isWali ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-900 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-200">
                <p>
                  Kelas / Unit terkunci ke binaan Anda: <strong>{assignedScope}</strong>. Baris data dari Excel akan masuk ke tab <strong>Persetujuan</strong> agar ditinjau &amp; disetujui oleh Admin sebelum aktif.
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Kelas Tujuan (jika kolom Kelas di Excel kosong)
                  </label>
                  {classes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExcelClassMode((m) => (m === 'select' ? 'manual' : 'select'))}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {excelClassMode === 'select' ? '+ Input Manual' : 'Pilih dari Daftar'}
                    </button>
                  )}
                </div>
                {excelClassMode === 'select' && classes.length > 0 ? (
                  <select
                    value={classes.includes(excelTargetClass) ? excelTargetClass : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setExcelClassMode('manual');
                        setExcelTargetClass('');
                      } else {
                        setExcelTargetClass(e.target.value);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {classes.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                    <option value="__custom__">+ Input Kelas Baru Manual...</option>
                  </select>
                ) : (
                  <input
                    value={excelTargetClass}
                    onChange={(e) => setExcelTargetClass(e.target.value)}
                    placeholder="Contoh: X IPA 1"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
              </div>
            )}

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Kolom wajib: <code>NISN</code> dan <code>Nama</code>. Kolom opsional: <code>JK</code>, <code>Kelas</code>, <code>No_WA</code>, <code>Nama_Wali</code>, <code>Wali_Kelas</code>, <code>WA_Wali_Kelas</code>. Data yang sudah ada dengan NISN sama akan diperbarui tanpa menghapus data lain.
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void handleDownloadClassTemplate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Template
              </button>
              <button
                type="button"
                disabled={uploadingExcel}
                onClick={() => classExcelInputRef.current?.click()}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploadingExcel ? 'Mengunggah...' : 'Pilih Berkas Excel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
