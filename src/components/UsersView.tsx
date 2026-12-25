import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Hash,
  KeyRound,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { apiDownloadFile, apiFetch, readFileAsDataUrl } from '../lib/api';
import { generateQrDataUrl } from '../lib/qr';
import { isValidPinFormat, normalizePinInput } from '../shared/authCredentials';
import { resolveUserPermissionProfile } from '../shared/permissions';
import { buildWaMeUrl, formatDateTimeInTimeZone, isStaffSupervisionScope, STAFF_SUPERVISION_SCOPES } from '../shared/rules';
import type { ClientUser, StaffPermissionProfile } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';
import { RolePermissionsPanel } from './RolePermissionsPanel';

const ROLE_LABELS = {
  admin: 'Admin',
  petugas: 'Petugas / Guru Mapel',
  wali_kelas: 'Wali Kelas / KTU & Kepsek',
} as const;

interface CredentialCard {
  name: string;
  username: string;
  password: string;
  phone: string;
  shareText: string;
  waMeUrl: string;
  heading: string;
}

interface ImportedCredential {
  username: string;
  name: string;
  role: ClientUser['role'];
  assignedClass: string;
  subject?: string;
  phone: string;
  temporaryPassword: string;
  pin?: string;
  waMeUrl: string;
}

type UsersSubTab = 'list' | 'sync' | 'roles';

export function UsersView({ initialSubTab }: { initialSubTab?: string }) {
  const { users, people, classes, session, publicSettings, toast, refreshBootstrap } = usePortal();
  const [subTab, setSubTab] = useState<UsersSubTab>(
    initialSubTab === 'sync' || initialSubTab === 'roles' ? initialSubTab : 'list'
  );
  useEffect(() => {
    if (initialSubTab === 'list' || initialSubTab === 'sync' || initialSubTab === 'roles') {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ClientUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [resetModalUser, setResetModalUser] = useState<ClientUser | null>(null);
  const [customResetPass, setCustomResetPass] = useState('');
  const [credentialCard, setCredentialCard] = useState<CredentialCard | null>(null);
  const [pinQrUserId, setPinQrUserId] = useState<string | null>(null);
  const [customPin, setCustomPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [generatedPinInfo, setGeneratedPinInfo] = useState<{
    pin: string;
    shareText: string;
    waMeUrl: string;
  } | null>(null);
  const [generatedQrInfo, setGeneratedQrInfo] = useState<{
    payload: string;
    dataUrl: string;
  } | null>(null);
  const [bulkCreds, setBulkCreds] = useState<ImportedCredential[]>([]);
  const [bulkCredsTitle, setBulkCredsTitle] = useState('Akun Baru Berhasil Dibuat');
  const [importingExcel, setImportingExcel] = useState(false);
  const [pullingSheets, setPullingSheets] = useState(false);
  const [pushingSheets, setPushingSheets] = useState(false);
  const [pushingCredsSheets, setPushingCredsSheets] = useState(false);
  const [syncingTeachers, setSyncingTeachers] = useState(false);
  const [confirmSyncTeachers, setConfirmSyncTeachers] = useState(false);
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provForm, setProvForm] = useState({
    targetScope: 'guru_users' as 'guru_users' | 'all_staff',
    usernameMode: 'sequential' as 'keep' | 'sequential',
    usernamePrefix: 'petugas',
    passwordMode: 'sequential' as 'random' | 'sequential',
    passwordPrefix: 'mapel',
    pinMode: 'random' as 'random' | 'keep' | 'custom',
    customPin: '',
  });
  const [copyingScript, setCopyingScript] = useState(false);
  const [sheetsAlert, setSheetsAlert] = useState<{
    error: string;
    hint?: string;
    outdatedScript?: boolean;
  } | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Filters & bulk selection
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'petugas' | 'wali_kelas' | 'ktu_kepsek'>('all');
  const [profileFilter, setProfileFilter] = useState<'all' | StaffPermissionProfile | 'unrestricted'>('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [credentialFilter, setCredentialFilter] = useState<'all' | 'complete' | 'no_pin' | 'no_qr' | 'no_preview'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deletingBulk, setDeletingBulk] = useState(false);
  const [revealedCredIds, setRevealedCredIds] = useState<Set<string>>(() => new Set());
  const [showAllCreds, setShowAllCreds] = useState(false);
  const [previewQrUser, setPreviewQrUser] = useState<ClientUser | null>(null);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState('');

  const [form, setForm] = useState({
    username: '',
    name: '',
    role: 'petugas' as ClientUser['role'],
    assignedClass: classes[0] ?? 'X IPA 1',
    subject: '',
    phone: '',
    password: '',
    pin: '',
    active: true,
    unrestrictedOfficer: false,
  });

  const pinQrUser = useMemo(
    () => (pinQrUserId ? users.find((u) => u.id === pinQrUserId) ?? null : null),
    [pinQrUserId, users]
  );

  const teacherCount = useMemo(
    () => people.filter((p) => p.type === 'guru' && p.active).length,
    [people]
  );

  const availableSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const u of users) {
      if (u.subject && u.subject.trim()) set.add(u.subject.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [users]);

  useEffect(() => {
    const valid = new Set(users.map((u) => u.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id) && id !== session?.userId) next.add(id);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [users, session?.userId]);

  useEffect(() => {
    if (!previewQrUser?.qrLoginPayloadPreview) {
      setPreviewQrDataUrl('');
      return;
    }
    let active = true;
    void generateQrDataUrl(previewQrUser.qrLoginPayloadPreview, 340).then((url) => {
      if (active) setPreviewQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [previewQrUser]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && !u.active) return false;
      if (statusFilter === 'inactive' && u.active) return false;
      if (roleFilter === 'admin' && u.role !== 'admin') return false;
      if (roleFilter === 'petugas' && u.role !== 'petugas') return false;
      if (roleFilter === 'ktu_kepsek') {
        if (!(u.role === 'wali_kelas' && isStaffSupervisionScope(u.assignedClass))) return false;
      } else if (roleFilter === 'wali_kelas') {
        if (!(u.role === 'wali_kelas' && !isStaffSupervisionScope(u.assignedClass))) return false;
      }
      if (profileFilter === 'unrestricted') {
        if (!u.unrestrictedOfficer && u.role !== 'admin') return false;
      } else if (profileFilter !== 'all') {
        if (resolveUserPermissionProfile(u) !== profileFilter) return false;
      }
      if (credentialFilter === 'complete' && !(u.hasPin && u.hasQrLogin)) return false;
      if (credentialFilter === 'no_pin' && u.hasPin) return false;
      if (credentialFilter === 'no_qr' && u.hasQrLogin) return false;
      if (credentialFilter === 'no_preview' && u.plainPasswordPreview) return false;
      if (subjectFilter !== 'all' && (u.subject ?? '').trim() !== subjectFilter) return false;
      if (q) {
        const hay = `${u.username} ${u.name} ${u.subject ?? ''} ${u.assignedClass} ${u.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, profileFilter, subjectFilter, statusFilter, credentialFilter]);

  const selectableFilteredIds = useMemo(
    () => filteredUsers.filter((u) => u.id !== session?.userId).map((u) => u.id),
    [filteredUsers, session?.userId]
  );
  const allFilteredSelected =
    selectableFilteredIds.length > 0 && selectableFilteredIds.every((id) => selectedIds.has(id));
  const someFilteredSelected = selectableFilteredIds.some((id) => selectedIds.has(id));

  const toggleSelectRow = (id: string) => {
    if (id === session?.userId) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const id of selectableFilteredIds) next.delete(id);
      } else {
        for (const id of selectableFilteredIds) next.add(id);
      }
      return next;
    });
  };

  const toggleRevealCred = (id: string) => {
    setRevealedCredIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDeleteUsers = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setDeletingBulk(true);
    try {
      const res = await apiFetch<{ ok: boolean; deletedCount: number; message?: string }>(
        '/api/users/bulk-delete',
        {
          method: 'POST',
          body: JSON.stringify({ ids }),
        }
      );
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
      await refreshBootstrap();
      toast(res.message || `${res.deletedCount} akun berhasil dihapus.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setDeletingBulk(false);
    }
  };

  const copyText = async (text: string, key: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast(successLabel, 'success');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast('Salin manual teks yang tampil di layar.', 'info');
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm({
      username: '',
      name: '',
      role: 'petugas',
      assignedClass: classes[0] ?? 'X IPA 1',
      subject: '',
      phone: '',
      password: '',
      pin: '',
      active: true,
      unrestrictedOfficer: false,
    });
    setModalOpen(true);
  };

  const openEdit = (u: ClientUser) => {
    setEditing(u);
    setForm({
      username: u.username,
      name: u.name,
      role: u.role,
      assignedClass: u.assignedClass || (classes[0] ?? 'X IPA 1'),
      subject: u.subject ?? '',
      phone: u.phone,
      password: '',
      pin: '',
      active: u.active,
      unrestrictedOfficer: Boolean(u.unrestrictedOfficer),
    });
    setModalOpen(true);
  };

  const openPinQrModal = (u: ClientUser) => {
    setPinQrUserId(u.id);
    setCustomPin('');
    setGeneratedPinInfo(null);
    setGeneratedQrInfo(null);
  };

  const closePinQrModal = () => {
    setPinQrUserId(null);
    setCustomPin('');
    setGeneratedPinInfo(null);
    setGeneratedQrInfo(null);
  };

  const handleSetPin = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!pinQrUser) return;
    const trimmed = customPin.trim();
    if (trimmed && !isValidPinFormat(trimmed)) {
      toast('PIN harus berupa 4–8 digit angka (atau kosongkan untuk otomatis).', 'error');
      return;
    }
    setPinBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        pin: string;
        shareText: string;
        waMeUrl: string;
      }>(`/api/users/${pinQrUser.id}/pin`, {
        method: 'POST',
        body: JSON.stringify({ pin: trimmed }),
      });
      setGeneratedPinInfo({
        pin: res.pin,
        shareText: res.shareText,
        waMeUrl: res.waMeUrl,
      });
      setCustomPin('');
      await refreshBootstrap();
      toast(`PIN login untuk ${pinQrUser.username} aktif.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPinBusy(false);
    }
  };

  const handleDisablePin = async () => {
    if (!pinQrUser) return;
    setPinBusy(true);
    try {
      await apiFetch(`/api/users/${pinQrUser.id}/pin`, { method: 'DELETE' });
      setGeneratedPinInfo(null);
      await refreshBootstrap();
      toast(`PIN login untuk ${pinQrUser.username} dinonaktifkan.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPinBusy(false);
    }
  };

  const handleGenerateQrLogin = async () => {
    if (!pinQrUser) return;
    setQrBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; qrPayload: string }>(
        `/api/users/${pinQrUser.id}/qr-login`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      const dataUrl = await generateQrDataUrl(res.qrPayload, 360);
      setGeneratedQrInfo({ payload: res.qrPayload, dataUrl });
      await refreshBootstrap();
      toast(`Kartu QR Login baru untuk ${pinQrUser.username} siap digunakan.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setQrBusy(false);
    }
  };

  const handleRevokeQrLogin = async () => {
    if (!pinQrUser) return;
    setQrBusy(true);
    try {
      await apiFetch(`/api/users/${pinQrUser.id}/qr-login`, { method: 'DELETE' });
      setGeneratedQrInfo(null);
      await refreshBootstrap();
      toast(`Kartu QR Login untuk ${pinQrUser.username} dicabut.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setQrBusy(false);
    }
  };

  const renderQrCardCanvas = async (): Promise<string | null> => {
    if (!pinQrUser || !generatedQrInfo) return null;
    const width = 640;
    const height = 860;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return generatedQrInfo.dataUrl;

    // Background & outer border
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#0f766e';
    ctx.lineWidth = 8;
    ctx.strokeRect(20, 20, width - 40, height - 40);

    // Header band
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(24, 24, width - 48, 138);
    ctx.fillStyle = '#ccfbf1';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KARTU LOGIN QR RESMI', width / 2, 74);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(publicSettings.schoolName.slice(0, 34), width / 2, 120);

    // QR image
    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => reject(new Error('Gagal memuat gambar QR'));
      qrImg.src = generatedQrInfo.dataUrl;
    });
    const qrSize = 380;
    const qrX = (width - qrSize) / 2;
    const qrY = 200;
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrX - 16, qrY - 16, qrSize + 32, qrSize + 32);
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

    // User metadata
    const roleLabel =
      pinQrUser.role === 'wali_kelas' && isStaffSupervisionScope(pinQrUser.assignedClass)
        ? 'KTU / Kepala Madrasah'
        : ROLE_LABELS[pinQrUser.role];
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(pinQrUser.name.slice(0, 32), width / 2, 650);
    ctx.fillStyle = '#334155';
    ctx.font = '600 22px monospace';
    ctx.fillText(`@${pinQrUser.username}`, width / 2, 692);
    ctx.fillStyle = '#0f766e';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(roleLabel, width / 2, 730);

    // Warning footer
    ctx.fillStyle = '#fef2f2';
    ctx.fillRect(48, 760, width - 96, 60);
    ctx.fillStyle = '#991b1b';
    ctx.font = '600 16px sans-serif';
    ctx.fillText('Rahasia: Jangan dibagikan atau difoto sembarangan.', width / 2, 796);

    return canvas.toDataURL('image/png');
  };

  const handleDownloadQrCard = async () => {
    if (!pinQrUser || !generatedQrInfo) return;
    try {
      const cardUrl = await renderQrCardCanvas();
      if (!cardUrl) return;
      const a = document.createElement('a');
      a.href = cardUrl;
      a.download = `kartu-qr-login-${pinQrUser.username}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Kartu QR Login berhasil diunduh sebagai PNG.', 'success');
    } catch {
      toast('Gagal membuat file gambar kartu QR.', 'error');
    }
  };

  const handlePrintQrCard = async () => {
    if (!pinQrUser || !generatedQrInfo) return;
    try {
      const cardUrl = await renderQrCardCanvas();
      if (!cardUrl) return;
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.srcdoc = `<!doctype html><html><head><title>Kartu QR Login ${pinQrUser.username}</title><style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff}img{width:85mm;height:auto;border:1px solid #cbd5e1;border-radius:8px}@media print{body{min-height:auto;padding:12mm}}</style></head><body><img src="${cardUrl}" alt="Kartu QR Login" /></body></html>`;
      document.body.appendChild(iframe);
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          window.setTimeout(() => iframe.remove(), 1500);
        }
      };
    } catch {
      toast('Gagal menyiapkan pratinjau cetak kartu QR.', 'error');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/users/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        toast(`Akun ${form.username} diperbarui.`, 'success');
        if (form.password.trim()) {
          const shareText = [
            `Info Akun ${publicSettings.schoolName}`,
            `Nama: ${form.name}`,
            `Username: ${form.username}`,
            `Kata Sandi Baru: ${form.password}`,
          ].join('\n');
          setCredentialCard({
            heading: 'Kata Sandi Diperbarui',
            name: form.name,
            username: form.username,
            password: form.password,
            phone: form.phone,
            shareText,
            waMeUrl: form.phone ? buildWaMeUrl(form.phone, shareText) : '',
          });
        }
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        toast(`Akun ${form.username} ditambahkan.`, 'success');
        const shareText = [
          `Info Akun ${publicSettings.schoolName}`,
          `Nama: ${form.name}`,
          `Username: ${form.username}`,
          `Kata Sandi: ${form.password}`,
        ].join('\n');
        setCredentialCard({
          heading: 'Akun Baru Siap Digunakan',
          name: form.name,
          username: form.username,
          password: form.password,
          phone: form.phone,
          shareText,
          waMeUrl: form.phone ? buildWaMeUrl(form.phone, shareText) : '',
        });
      }
      setModalOpen(false);
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetModalUser) return;
    setResettingId(resetModalUser.id);
    try {
      const res = await apiFetch<{
        ok: boolean;
        temporaryPassword: string;
        shareText: string;
        waMeUrl: string;
      }>(`/api/users/${resetModalUser.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: customResetPass.trim() }),
      });
      setCredentialCard({
        heading: 'Sandi Baru Berhasil Dibuat',
        name: resetModalUser.name,
        username: resetModalUser.username,
        password: res.temporaryPassword,
        phone: resetModalUser.phone,
        shareText: res.shareText,
        waMeUrl: res.waMeUrl,
      });
      setResetModalUser(null);
      setCustomResetPass('');
      await refreshBootstrap();
      toast(`Kata sandi akun ${resetModalUser.username} berhasil direset.`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setResettingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
      toast(`Akun ${deleteTarget.username} dihapus.`, 'success');
      setDeleteTarget(null);
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleImportExcelFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingExcel(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiFetch<{
        ok: boolean;
        added: number;
        updated: number;
        skipped: number;
        createdCredentials: ImportedCredential[];
      }>('/api/users/import-excel', {
        method: 'POST',
        body: JSON.stringify({ base64: dataUrl }),
      });
      await refreshBootstrap();
      toast(
        `Impor pengguna selesai: ${res.added} baru, ${res.updated} diperbarui${res.skipped > 0 ? `, ${res.skipped} dilewati` : ''}.`,
        'success'
      );
      if (res.createdCredentials && res.createdCredentials.length > 0) {
        setBulkCreds(res.createdCredentials);
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setImportingExcel(false);
    }
  };

  const handleCopyLatestScript = async () => {
    setCopyingScript(true);
    try {
      const res = await apiFetch<{ code: string }>('/api/sheets/apps-script-code');
      if (res.code) {
        await navigator.clipboard.writeText(res.code);
        setCopiedKey('apps-script');
        toast('Kode Apps Script terbaru disalin. Tempel di Apps Script lalu Deploy → Versi baru.', 'success');
        window.setTimeout(() => setCopiedKey(null), 2500);
      }
    } catch {
      toast('Gagal menyalin kode otomatis. Buka menu Excel & Sheets untuk menyalin manual.', 'error');
    } finally {
      setCopyingScript(false);
    }
  };

  const handlePullFromSheets = async () => {
    setPullingSheets(true);
    setSheetsAlert(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message?: string;
        error?: string;
        hint?: string;
        outdatedScript?: boolean;
        createdCredentials?: ImportedCredential[];
      }>('/api/users/pull-sheets', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setSheetsAlert({
          error: res.error || 'Gagal menarik pengguna dari Spreadsheet.',
          hint: res.hint,
          outdatedScript: res.outdatedScript,
        });
        toast(res.error || 'Gagal menarik pengguna dari Spreadsheet.', 'error');
        return;
      }
      await refreshBootstrap();
      toast(res.message || 'Pengguna berhasil ditarik dari Spreadsheet.', 'success');
      if (res.createdCredentials && res.createdCredentials.length > 0) {
        setBulkCredsTitle('Akun Baru dari Spreadsheet');
        setBulkCreds(res.createdCredentials);
      }
    } catch (err) {
      const msg = (err as Error).message;
      setSheetsAlert({ error: msg });
      toast(msg, 'error');
    } finally {
      setPullingSheets(false);
    }
  };

  const handleSyncTeachers = async () => {
    setConfirmSyncTeachers(false);
    setSyncingTeachers(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        added: number;
        skippedExisting: number;
        message: string;
        createdCredentials?: ImportedCredential[];
      }>('/api/users/sync-teachers', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshBootstrap();
      toast(res.message || 'Sinkronisasi akun guru selesai.', 'success');
      if (res.createdCredentials && res.createdCredentials.length > 0) {
        setBulkCredsTitle('Akun Guru Baru (Maks. 6 Karakter)');
        setBulkCreds(res.createdCredentials);
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSyncingTeachers(false);
    }
  };

  const handleDownloadBulkCredsExcel = () => {
    if (bulkCreds.length === 0) return;
    const rows = bulkCreds.map((c) => ({
      Username: c.username,
      Nama: c.name,
      Peran:
        c.role === 'wali_kelas'
          ? isStaffSupervisionScope(c.assignedClass)
            ? 'wali_kelas'
            : 'wali_kelas'
          : c.role,
      Mapel: c.subject ?? '',
      Kelas_Binaan: c.assignedClass ?? '',
      No_WA: c.phone ?? '',
      Aktif: 'Ya',
      Kata_Sandi: c.temporaryPassword,
      PIN: c.pin ?? '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pengguna');
    XLSX.writeFile(wb, 'daftar_akun_pengguna_absensiqr.xlsx');
    toast('Daftar akun, kata sandi & PIN diunduh sebagai Excel (sheet Pengguna).', 'success');
  };

  const handlePushBulkCredsToSheets = async () => {
    if (bulkCreds.length === 0) return;
    setPushingCredsSheets(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string; error?: string }>('/api/users/push-sheets', {
        method: 'POST',
        body: JSON.stringify({
          credentialOverrides: bulkCreds.map((c) => ({
            username: c.username,
            temporaryPassword: c.temporaryPassword,
            ...(c.pin ? { pin: c.pin } : {}),
          })),
        }),
      });
      if (!res.ok) {
        toast(res.message || res.error || 'Gagal mengirim kredensial ke Spreadsheet.', 'error');
        return;
      }
      toast(res.message || 'Kata sandi & PIN berhasil dikirim ke tab Pengguna Spreadsheet.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPushingCredsSheets(false);
    }
  };

  const handleProvisionGuruCreds = async (e: FormEvent) => {
    e.preventDefault();
    if (provForm.pinMode === 'custom' && !isValidPinFormat(normalizePinInput(provForm.customPin))) {
      toast('PIN kustom harus berupa 4–8 digit angka.', 'error');
      return;
    }
    setProvisioning(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        count: number;
        credentials: ImportedCredential[];
        message: string;
      }>('/api/users/provision-guru-credentials', {
        method: 'POST',
        body: JSON.stringify({
          ...provForm,
          customPin: normalizePinInput(provForm.customPin),
        }),
      });
      await refreshBootstrap();
      setProvisionOpen(false);
      setBulkCredsTitle('Daftar Username, Sandi & PIN Guru');
      setBulkCreds(res.credentials || []);
      toast(res.message || 'Kredensial guru berhasil diperbarui.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setProvisioning(false);
    }
  };

  const handlePushToSheets = async () => {
    setPushingSheets(true);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string; error?: string }>('/api/users/push-sheets', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        toast(res.message || res.error || 'Gagal mengirim pengguna ke Spreadsheet.', 'error');
        return;
      }
      toast(res.message || 'Data pengguna dikirim ke Spreadsheet secara aman.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setPushingSheets(false);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await apiDownloadFile('/api/users/template', 'template_pengguna_absensiqr.xlsx');
      toast('Template Excel pengguna berhasil diunduh.', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => void handleImportExcelFile(e)}
      />

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Manajemen Pengguna &amp; Hak Akses
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Username tampil lengkap untuk admin. Gunakan <strong>Reset Sandi</strong> jika petugas lupa kata sandi, atau tambah/pulihkan banyak akun langsung dari Excel &amp; Google Spreadsheet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              const url = `${window.location.origin}/guru`;
              try {
                await navigator.clipboard.writeText(url);
                setCopiedKey('guru-portal-link');
                toast('Link Portal Absen Guru (/guru) disalin!', 'success');
                window.setTimeout(() => setCopiedKey(null), 1800);
              } catch {
                toast(`Salin manual: ${url}`, 'info');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200 whitespace-nowrap"
          >
            {copiedKey === 'guru-portal-link' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copiedKey === 'guru-portal-link' ? 'Link /guru Tersalin' : 'Salin Link Absen Guru'}
          </button>
          {teacherCount > 0 && (
            <button
              type="button"
              disabled={syncingTeachers}
              onClick={() => setConfirmSyncTeachers(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              {syncingTeachers ? 'Membuat Akun...' : `Buat Akun Semua Guru (${teacherCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Tambah Pengguna
          </button>
        </div>
      </div>

      {/* Sub-Menu Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
        {([
          { id: 'list', label: `Daftar Akun (${users.length})` },
          { id: 'sync', label: 'Impor & Sinkron Sheets' },
          { id: 'roles', label: 'Hak Akses Peran' },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'sync' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Tambah &amp; Pulihkan Akun dari Excel / Google Spreadsheet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Seluruh perubahan bersifat <em>non-destruktif</em>: tidak menghapus baris lama di Spreadsheet dan kata sandi lama tetap aman kecuali kolom <code>Kata_Sandi</code> diisi baru.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={pullingSheets}
              onClick={() => void handlePullFromSheets()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${pullingSheets ? 'animate-spin' : ''}`} />
              {pullingSheets ? 'Menarik...' : 'Tarik dari Sheets'}
            </button>
            <button
              type="button"
              disabled={importingExcel}
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Upload className="h-3.5 w-3.5" />
              {importingExcel ? 'Mengimpor...' : 'Impor Excel'}
            </button>
            <button
              type="button"
              disabled={pushingSheets}
              onClick={() => void handlePushToSheets()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {pushingSheets ? 'Mengirim...' : 'Kirim ke Sheets'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Download className="h-3.5 w-3.5" />
              Template Excel
            </button>
            <button
              type="button"
              onClick={() => setProvisionOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Atur Sandi &amp; PIN Massal Guru
            </button>
          </div>
          {sheetsAlert && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1 flex-1 min-w-0">
                  <p className="font-semibold">{sheetsAlert.error}</p>
                  {sheetsAlert.hint && (
                    <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                      {sheetsAlert.hint}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSheetsAlert(null)}
                  className="text-amber-700 hover:text-amber-950 dark:text-amber-300"
                  aria-label="Tutup peringatan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {sheetsAlert.outdatedScript && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  <button
                    type="button"
                    disabled={copyingScript}
                    onClick={() => void handleCopyLatestScript()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    {copiedKey === 'apps-script' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copyingScript
                      ? 'Menyalin...'
                      : copiedKey === 'apps-script'
                        ? 'Kode Tersalin!'
                        : 'Salin Kode Apps Script Terbaru'}
                  </button>
                  <span className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                    Setelah ganti kode di Spreadsheet, wajib pilih <strong>Deploy → Kelola deployment → Edit → Versi baru → Deploy</strong>.
                  </span>
                </div>
              )}
            </div>
          )}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <p>
              <strong>Tersimpan Permanen:</strong> Akun pengguna dicadangkan otomatis di server dan bisa dipulihkan kembali kapan saja dari tab <strong>Pengguna</strong> di Google Spreadsheet.
            </p>
          </div>
        </section>
      )}

      {subTab === 'roles' && <RolePermissionsPanel />}

      {subTab === 'list' && (
      <div className="space-y-3">
        {/* Filter Bar */}
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari username, nama guru, mapel, kelas, atau WA..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            aria-label="Filter peran pengguna"
          >
            <option value="all">Semua Portal</option>
            <option value="petugas">Petugas / Guru Mapel</option>
            <option value="wali_kelas">Wali Kelas</option>
            <option value="ktu_kepsek">KTU / Kepsek</option>
            <option value="admin">Admin</option>
          </select>
          <select
            value={profileFilter}
            onChange={(e) => setProfileFilter(e.target.value as typeof profileFilter)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            aria-label="Filter profil hak akses"
          >
            <option value="all">Semua Profil</option>
            <option value="petugas_piket">Petugas Piket</option>
            <option value="guru_mapel">Guru Mapel</option>
            <option value="wali_kelas">Wali Kelas</option>
            <option value="unrestricted">Petugas Khusus (Semua Kelas)</option>
          </select>
          {availableSubjects.length > 0 && (
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              aria-label="Filter mata pelajaran"
            >
              <option value="all">Semua Mapel</option>
              {availableSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <select
            value={credentialFilter}
            onChange={(e) => setCredentialFilter(e.target.value as typeof credentialFilter)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            aria-label="Filter kelengkapan kredensial"
          >
            <option value="all">Semua Kredensial</option>
            <option value="complete">Lengkap (PIN + QR)</option>
            <option value="no_pin">Belum Ada PIN</option>
            <option value="no_qr">Belum Ada QR</option>
            <option value="no_preview">Sandi Perlu Direset</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            aria-label="Filter status akun"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
          <button
            type="button"
            onClick={() => setShowAllCreds((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              showAllCreds
                ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
            }`}
            title="Tampilkan atau sembunyikan Sandi & PIN seluruh baris (khusus Admin)"
          >
            {showAllCreds ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showAllCreds ? 'Sembunyikan Sandi' : 'Tampilkan Sandi'}
          </button>
          {(searchQuery ||
            roleFilter !== 'all' ||
            profileFilter !== 'all' ||
            subjectFilter !== 'all' ||
            statusFilter !== 'all' ||
            credentialFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setRoleFilter('all');
                setProfileFilter('all');
                setSubjectFilter('all');
                setStatusFilter('all');
                setCredentialFilter('all');
              }}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Reset Filter
            </button>
          )}
          <span className="ml-auto text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {filteredUsers.length} / {users.length}
          </span>
        </div>

        {/* Bulk Action Bar */}
        {selectedIds.size > 0 && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 dark:border-rose-900/70 dark:bg-rose-950/40">
            <span className="text-xs font-semibold text-rose-900 dark:text-rose-200">
              <span className="font-mono">{selectedIds.size}</span> akun pengguna dipilih
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Batal Pilih
              </button>
              <button
                type="button"
                disabled={deletingBulk}
                onClick={() => setBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Terpilih ({selectedIds.size})
              </button>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua pengguna yang tampil"
                      checked={allFilteredSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allFilteredSelected && someFilteredSelected;
                      }}
                      onChange={toggleSelectAllFiltered}
                      className="h-4 w-4 rounded border-slate-300 accent-rose-600 cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-3">Username</th>
                  <th className="px-3 py-3">Nama &amp; Unit</th>
                  <th className="px-3 py-3">Peran &amp; Mapel</th>
                  <th className="px-3 py-3">Sandi &amp; PIN (Admin)</th>
                  <th className="px-3 py-3">QR &amp; Kelola</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      {users.length === 0
                        ? 'Belum ada pengguna tersimpan.'
                        : 'Tidak ada pengguna yang cocok dengan filter saat ini.'}
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isSelf = u.id === session?.userId;
                    const checked = selectedIds.has(u.id);
                    const revealed = showAllCreds || revealedCredIds.has(u.id);
                    return (
                    <tr
                      key={u.id}
                      className={
                        checked
                          ? 'bg-rose-50/60 dark:bg-rose-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-3 py-2.5 w-10">
                        <input
                          type="checkbox"
                          disabled={isSelf}
                          aria-label={`Pilih ${u.username}`}
                          checked={checked}
                          onChange={() => toggleSelectRow(u.id)}
                          className="h-4 w-4 rounded border-slate-300 accent-rose-600 cursor-pointer disabled:opacity-30"
                        />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {u.username}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyText(u.username, `u-${u.id}`, `Username "${u.username}" disalin.`)}
                            title="Salin username"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                          >
                            {copiedKey === `u-${u.id}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-xs sm:text-sm text-slate-900 dark:text-white">{u.name}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {u.role === 'wali_kelas' && u.assignedClass && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">{u.assignedClass}</span>
                          )}
                          {u.unrestrictedOfficer && u.role !== 'admin' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              <Star className="h-2.5 w-2.5" />
                              Petugas Khusus
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {u.role === 'wali_kelas' && isStaffSupervisionScope(u.assignedClass)
                            ? 'KTU / Kepsek'
                            : ROLE_LABELS[u.role]}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {u.subject || '—'}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="space-y-1 text-[11px]">
                          <div className="flex items-center gap-1">
                            <span className="text-slate-400 w-9">Pass:</span>
                            {u.plainPasswordPreview ? (
                              <>
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                                  {revealed ? u.plainPasswordPreview : '••••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyText(u.plainPasswordPreview!, `pw-${u.id}`, `Kata sandi ${u.username} disalin.`)
                                  }
                                  title="Salin kata sandi"
                                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  {copiedKey === `pw-${u.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-400 italic">Reset dulu</span>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleRevealCred(u.id)}
                              aria-label={revealed ? 'Sembunyikan sandi dan PIN' : 'Tampilkan sandi dan PIN'}
                              className="ml-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              {revealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-slate-400 w-9">PIN:</span>
                            {u.plainPinPreview ? (
                              <>
                                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                                  {revealed ? u.plainPinPreview : '••••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyText(u.plainPinPreview!, `pn-${u.id}`, `PIN ${u.username} disalin.`)
                                  }
                                  title="Salin PIN"
                                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  {copiedKey === `pn-${u.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                </button>
                              </>
                            ) : u.hasPin ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">Aktif (tersimpan)</span>
                            ) : (
                              <span className="text-slate-400">Belum ada</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-col gap-1.5 items-start">
                          <div className="flex items-center gap-1">
                            <span
                              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                u.hasPin
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                              }`}
                            >
                              <Hash className="h-2.5 w-2.5" />
                              {u.hasPin ? 'PIN' : 'No PIN'}
                            </span>
                            {u.hasQrLogin && u.qrLoginPayloadPreview ? (
                              <button
                                type="button"
                                onClick={() => setPreviewQrUser(u)}
                                className="inline-flex items-center gap-0.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-200 dark:bg-sky-950/70 dark:text-sky-300"
                              >
                                <QrCode className="h-2.5 w-2.5" />
                                Lihat QR
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  u.hasQrLogin
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                                    : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                                }`}
                              >
                                <QrCode className="h-2.5 w-2.5" />
                                {u.hasQrLogin ? 'QR Aktif' : 'No QR'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setResetModalUser(u);
                                setCustomResetPass('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                            >
                              <KeyRound className="h-3 w-3" />
                              Reset
                            </button>
                            <button
                              type="button"
                              onClick={() => openPinQrModal(u)}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
                            >
                              <QrCode className="h-3 w-3" />
                              PIN &amp; QR
                            </button>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-semibold">
                        <span className={u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>
                          {u.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          aria-label={`Edit ${u.username}`}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(u)}
                            aria-label={`Hapus ${u.username}`}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );})
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{editing ? 'Ubah Akun Pengguna' : 'Tambah Pengguna Baru'}</h3>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Tutup modal">
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Username</label>
                <input
                  required
                  disabled={Boolean(editing)}
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Nama Lengkap</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Peran</label>
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as ClientUser['role'] })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="admin">Admin</option>
                    <option value="petugas">Petugas</option>
                    <option value="wali_kelas">Wali Kelas / KTU &amp; Kepsek</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">No. WA</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              {form.role === 'wali_kelas' && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Kelas / Lingkup Kontrol</label>
                  <select
                    value={form.assignedClass}
                    onChange={(e) => setForm({ ...form, assignedClass: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <optgroup label="Kontrol Guru & Staf (KTU / Kepala Madrasah)">
                      {STAFF_SUPERVISION_SCOPES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope} (Rekap &amp; Izin Pegawai)
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Wali Kelas Siswa">
                      {classes.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </optgroup>
                  </select>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pilih <strong>Guru &amp; Tendik</strong> untuk akun <strong>KTU</strong> atau <strong>Kepala Madrasah</strong> agar bisa memantau &amp; meninjau izin guru serta staf.
                  </p>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">Mata Pelajaran / Mapel (Opsional untuk Guru)</label>
                <input
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder="Contoh: Matematika, PAI, Bahasa Indonesia"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {editing ? 'Kata Sandi Baru (kosongkan jika tetap)' : 'Kata Sandi (disarankan maks. 6 karakter)'}
                </label>
                <input
                  type="text"
                  required={!editing}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editing ? 'Biarkan kosong jika tetap' : 'Contoh: a7k4m2 (maks. 6 karakter)'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {editing ? 'PIN Login Baru (4–8 digit, kosongkan jika tetap)' : 'PIN Login (4–8 digit angka, opsional)'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  value={form.pin}
                  onChange={(e) => setForm({ ...form, pin: normalizePinInput(e.target.value) })}
                  placeholder={editing ? 'Biarkan kosong jika tetap' : 'Contoh: 246810'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono placeholder:font-sans dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm({ ...form, active: e.target.checked })}
                />
                Akun aktif (dapat masuk)
              </label>
              {form.role !== 'admin' && (
                <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs dark:border-amber-900/70 dark:bg-amber-950/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.unrestrictedOfficer}
                    onChange={(e) => setForm({ ...form, unrestrictedOfficer: e.target.checked })}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-amber-900 dark:text-amber-200">Petugas Khusus (Akses Semua Kelas)</strong>
                    <span className="block text-[11px] text-amber-800/90 dark:text-amber-300/90">
                      Boleh scan &amp; absen siswa di seluruh kelas kapan saja di luar jadwal mengajar.
                    </span>
                  </span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="accent-bg rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Reset &amp; Lihat Sandi</h3>
              <button
                type="button"
                onClick={() => setResetModalUser(null)}
                aria-label="Tutup modal reset sandi"
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Akun: <strong>{resetModalUser.name}</strong> (<span className="font-mono font-semibold">{resetModalUser.username}</span>).
              <br />
              Kosongkan kolom di bawah agar sistem membuat sandi sementara otomatis yang mudah dibaca, lalu tampil langsung untuk disalin atau dikirim via WhatsApp.
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Kata Sandi Baru (Opsional)</label>
              <input
                type="text"
                value={customResetPass}
                onChange={(e) => setCustomResetPass(e.target.value)}
                placeholder="Kosongkan untuk buat otomatis"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setResetModalUser(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={resettingId === resetModalUser.id}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {resettingId === resetModalUser.id ? 'Membuat...' : 'Buat & Tampilkan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* One-time Credential Card Modal (Username + Password + Copy + WA) */}
      {credentialCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-emerald-300 bg-white p-6 dark:border-emerald-800 dark:bg-slate-900 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                {credentialCard.heading}
              </h3>
              <button
                type="button"
                onClick={() => setCredentialCard(null)}
                aria-label="Tutup kartu akses"
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              <div>
                <p className="text-slate-500">Nama Pengguna</p>
                <p className="font-semibold text-sm">{credentialCard.name}</p>
              </div>
              <div>
                <p className="text-slate-500">Username</p>
                <p className="font-mono text-sm font-bold">{credentialCard.username}</p>
              </div>
              <div>
                <p className="text-slate-500">Kata Sandi</p>
                <p className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 select-all">
                  {credentialCard.password}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Simpan atau kirimkan info ini sekarang. Demi keamanan, kata sandi tidak disimpan dalam teks biasa setelah jendela ini ditutup.
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    credentialCard.shareText,
                    'cred-card',
                    'Username & kata sandi disalin.'
                  )
                }
                className="accent-bg w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
              >
                {copiedKey === 'cred-card' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedKey === 'cred-card' ? 'Tersalin!' : 'Salin Username & Sandi'}
              </button>
              {credentialCard.waMeUrl && (
                <a
                  href={credentialCard.waMeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  Kirim ke WhatsApp Pengguna
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setCredentialCard(null)}
                className="w-full rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Imported / Generated Users Temporary Passwords Modal */}
      {bulkCreds.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-emerald-300 bg-white p-6 dark:border-emerald-800 dark:bg-slate-900 space-y-4 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                {bulkCredsTitle} ({bulkCreds.length})
              </h3>
              <button
                type="button"
                onClick={() => setBulkCreds([])}
                aria-label="Tutup daftar sandi sementara"
              >
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 shrink-0">
              Salin, unduh Excel, atau kirim info login berikut ke WhatsApp guru sebelum menutup jendela ini. Demi keamanan, kata sandi tidak disimpan dalam teks biasa.
            </p>
            <div className="overflow-y-auto space-y-2 pr-1">
              {bulkCreds.map((c) => {
                const text = [
                  `Info Akun ${publicSettings.schoolName}`,
                  `Nama: ${c.name}`,
                  `Username: ${c.username}`,
                  `Kata Sandi: ${c.temporaryPassword}`,
                  ...(c.pin ? [`PIN: ${c.pin}`] : []),
                ].join('\n');
                return (
                  <div
                    key={c.username}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs flex flex-wrap items-center justify-between gap-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {c.name}{' '}
                        <span className="font-normal text-slate-500">
                          ({c.role === 'wali_kelas' && isStaffSupervisionScope(c.assignedClass)
                            ? 'KTU / Kepsek'
                            : ROLE_LABELS[c.role]}
                          {c.subject ? ` · ${c.subject}` : ''})
                        </span>
                      </p>
                      <p className="font-mono text-[11px]">
                        User: <strong>{c.username}</strong> · Sandi:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400 select-all">
                          {c.temporaryPassword}
                        </strong>
                        {c.pin && (
                          <>
                            {' '}· PIN:{' '}
                            <strong className="text-indigo-700 dark:text-indigo-300 select-all">
                              {c.pin}
                            </strong>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyText(text, `bulk-${c.username}`, `Info akun ${c.username} disalin.`)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
                      >
                        {copiedKey === `bulk-${c.username}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        Salin
                      </button>
                      {c.waMeUrl && (
                        <a
                          href={c.waMeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                        >
                          WA
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const allText = bulkCreds
                      .map((c) => `${c.name} | ${c.username} | ${c.temporaryPassword}${c.pin ? ` | PIN: ${c.pin}` : ''}${c.subject ? ` | ${c.subject}` : ''}`)
                      .join('\n');
                    void copyText(allText, 'bulk-all', 'Seluruh daftar username, sandi & PIN disalin.');
                  }}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
                >
                  {copiedKey === 'bulk-all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  Salin Semua
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBulkCredsExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh Excel
                </button>
                <button
                  type="button"
                  disabled={pushingCredsSheets}
                  onClick={() => void handlePushBulkCredsToSheets()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-60 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {pushingCredsSheets ? 'Mengirim...' : 'Kirim ke Sheet Pengguna'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setBulkCreds([])}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Provision Guru Username / Password / PIN Modal */}
      {provisionOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Atur Sandi dan PIN Massal Guru"
        >
          <form
            onSubmit={handleProvisionGuruCreds}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Atur Username, Sandi &amp; PIN Massal Guru
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Data di server tetap terenkripsi aman. Setelah dibuat, Anda bisa mengunduh Excel atau langsung mengirim kolom <code>Kata_Sandi</code> &amp; <code>PIN</code> ke tab <strong>Pengguna</strong> di Google Spreadsheet.
                </p>
              </div>
              <button type="button" onClick={() => setProvisionOpen(false)} aria-label="Tutup modal">
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Akun Tujuan</label>
                <select
                  value={provForm.targetScope}
                  onChange={(e) =>
                    setProvForm((f) => ({
                      ...f,
                      targetScope: e.target.value === 'all_staff' ? 'all_staff' : 'guru_users',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="guru_users">Akun Guru / Petugas saja</option>
                  <option value="all_staff">Semua Guru, Petugas &amp; Wali Kelas (kecuali Admin)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Format Username</label>
                  <select
                    value={provForm.usernameMode}
                    onChange={(e) =>
                      setProvForm((f) => ({
                        ...f,
                        usernameMode: e.target.value === 'keep' ? 'keep' : 'sequential',
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="sequential">Berurutan (petugas1, petugas2...)</option>
                    <option value="keep">Pertahankan username lama</option>
                  </select>
                </div>
                {provForm.usernameMode === 'sequential' && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Awalan Username</label>
                    <input
                      value={provForm.usernamePrefix}
                      onChange={(e) => setProvForm((f) => ({ ...f, usernamePrefix: e.target.value }))}
                      placeholder="petugas"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Format Kata Sandi</label>
                  <select
                    value={provForm.passwordMode}
                    onChange={(e) =>
                      setProvForm((f) => ({
                        ...f,
                        passwordMode: e.target.value === 'random' ? 'random' : 'sequential',
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="sequential">Berurutan (mapel01, mapel02...)</option>
                    <option value="random">Acak Aman 6 Karakter (Disarankan)</option>
                  </select>
                </div>
                {provForm.passwordMode === 'sequential' && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Awalan Kata Sandi</label>
                    <input
                      value={provForm.passwordPrefix}
                      onChange={(e) => setProvForm((f) => ({ ...f, passwordPrefix: e.target.value }))}
                      placeholder="mapel"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">PIN Login &amp; Absen Mandiri</label>
                  <select
                    value={provForm.pinMode}
                    onChange={(e) =>
                      setProvForm((f) => ({
                        ...f,
                        pinMode:
                          e.target.value === 'keep'
                            ? 'keep'
                            : e.target.value === 'custom'
                              ? 'custom'
                              : 'random',
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="random">Acak 6 Digit Unik (Disarankan)</option>
                    <option value="custom">PIN Awal Kustom (4–8 digit)</option>
                    <option value="keep">Pertahankan PIN lama</option>
                  </select>
                </div>
                {provForm.pinMode === 'custom' && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Nilai PIN (4–8 digit)</label>
                    <input
                      value={provForm.customPin}
                      onChange={(e) => setProvForm((f) => ({ ...f, customPin: normalizePinInput(e.target.value) }))}
                      placeholder="Contoh: 123456"
                      maxLength={8}
                      inputMode="numeric"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setProvisionOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={provisioning}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {provisioning ? 'Memproses...' : 'Buat & Tampilkan Daftar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Kelola PIN & Kartu Login QR Modal */}
      {pinQrUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Kelola PIN dan QR Login untuk ${pinQrUser.name}`}
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Kelola PIN &amp; Kartu Login QR
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <strong>{pinQrUser.name}</strong> (<span className="font-mono">{pinQrUser.username}</span>) ·{' '}
                  {pinQrUser.role === 'wali_kelas' && isStaffSupervisionScope(pinQrUser.assignedClass)
                    ? 'KTU / Kepsek'
                    : ROLE_LABELS[pinQrUser.role]}
                </p>
              </div>
              <button
                type="button"
                onClick={closePinQrModal}
                aria-label="Tutup modal PIN dan QR"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Section 1: PIN Login */}
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold flex items-center gap-1.5 text-slate-900 dark:text-white">
                  <Hash className="h-4 w-4 text-teal-600" />
                  PIN Login Cepat
                </h4>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                    pinQrUser.hasPin
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {pinQrUser.hasPin ? 'Aktif' : 'Belum Diatur'}
                </span>
              </div>

              <form onSubmit={handleSetPin} className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[160px]">
                  <label htmlFor="manage-user-pin" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    PIN Baru (4–8 digit, kosongkan untuk acak 6 digit)
                  </label>
                  <input
                    id="manage-user-pin"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={8}
                    value={customPin}
                    onChange={(e) => setCustomPin(normalizePinInput(e.target.value))}
                    placeholder="Otomatis 6 digit"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono placeholder:font-sans dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pinBusy}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
                >
                  <Hash className="h-3.5 w-3.5" />
                  {pinBusy ? 'Menyimpan...' : pinQrUser.hasPin ? 'Reset PIN' : 'Buat PIN'}
                </button>
                {pinQrUser.hasPin && (
                  <button
                    type="button"
                    disabled={pinBusy}
                    onClick={() => void handleDisablePin()}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Nonaktifkan
                  </button>
                )}
              </form>

              {generatedPinInfo && (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 space-y-2 dark:border-emerald-800 dark:bg-emerald-950/50">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                        PIN Baru (tampil sekali):
                      </p>
                      <p className="font-mono text-2xl font-bold tracking-[0.2em] text-emerald-900 dark:text-emerald-100 select-all">
                        {generatedPinInfo.pin}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            generatedPinInfo.shareText,
                            `pin-${pinQrUser.id}`,
                            'Info PIN login berhasil disalin.'
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-emerald-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:bg-slate-900 dark:text-emerald-200"
                      >
                        {copiedKey === `pin-${pinQrUser.id}` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        Salin
                      </button>
                      {generatedPinInfo.waMeUrl && (
                        <a
                          href={generatedPinInfo.waMeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                        >
                          WA
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80">
                    PIN dienkripsi aman di server. Catat atau kirim ke pemilik akun sekarang sebelum menutup jendela.
                  </p>
                </div>
              )}
            </section>

            {/* Section 2: QR Login Card */}
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <QrCode className="h-4 w-4 text-sky-600" />
                    Kartu Login QR
                  </h4>
                  {pinQrUser.qrLoginUpdatedAt && (
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      Diperbarui: {formatDateTimeInTimeZone(pinQrUser.qrLoginUpdatedAt, publicSettings.timeZone)}
                    </p>
                  )}
                </div>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                    pinQrUser.hasQrLogin
                      ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {pinQrUser.hasQrLogin ? 'Aktif' : 'Belum Diatur'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={qrBusy}
                  onClick={() => void handleGenerateQrLogin()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-60"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {qrBusy ? 'Membuat...' : pinQrUser.hasQrLogin ? 'Reset / Buat QR Baru' : 'Buat QR Login'}
                </button>
                {pinQrUser.hasQrLogin && (
                  <button
                    type="button"
                    disabled={qrBusy}
                    onClick={() => void handleRevokeQrLogin()}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Cabut QR
                  </button>
                )}
              </div>

              {generatedQrInfo ? (
                <div className="rounded-xl border border-sky-200 bg-white p-4 space-y-3 dark:border-sky-800 dark:bg-slate-900">
                  <div className="flex flex-col items-center text-center space-y-2">
                    <img
                      src={generatedQrInfo.dataUrl}
                      alt={`QR Login untuk ${pinQrUser.name}`}
                      className="h-48 w-48 rounded-lg border border-slate-200 p-1.5 bg-white"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{pinQrUser.name}</p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">@{pinQrUser.username}</p>
                    </div>
                  </div>
                  <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-center text-[11px] font-medium text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
                    Token hanya tampil sekali. Unduh atau cetak sekarang — membuat QR baru akan menonaktifkan QR lama.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadQrCard()}
                      className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh PNG Kartu
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePrintQrCard()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Cetak Kartu
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          generatedQrInfo.payload,
                          `qr-${pinQrUser.id}`,
                          'Kode QR Login berhasil disalin.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {copiedKey === `qr-${pinQrUser.id}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      Salin Kode
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Demi keamanan, server hanya menyimpan sidik acak token QR (bukan kode aslinya). Klik <strong>{pinQrUser.hasQrLogin ? 'Reset / Buat QR Baru' : 'Buat QR Login'}</strong> untuk menerbitkan kartu QR baru.
                </p>
              )}
            </section>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={closePinQrModal}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Quick QR Login Preview Modal */}
      {previewQrUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`QR Login ${previewQrUser.username}`}
        >
          <div className="w-full max-w-xs rounded-2xl border border-slate-200 bg-white p-5 text-center space-y-3 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900 dark:text-white">QR Login Langsung</span>
              <button type="button" onClick={() => setPreviewQrUser(null)} aria-label="Tutup QR">
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            {previewQrDataUrl ? (
              <img
                src={previewQrDataUrl}
                alt={`QR Login ${previewQrUser.name}`}
                className="mx-auto h-52 w-52 rounded-xl border border-slate-200 p-2 bg-white"
              />
            ) : (
              <div className="mx-auto h-52 w-52 rounded-xl border border-slate-200 flex items-center justify-center text-xs text-slate-400">
                Memuat QR...
              </div>
            )}
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{previewQrUser.name}</p>
              <p className="font-mono text-xs text-slate-500">@{previewQrUser.username}</p>
            </div>
            <div className="flex gap-2 justify-center">
              {previewQrUser.qrLoginPayloadPreview && (
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      previewQrUser.qrLoginPayloadPreview!,
                      `qrp-${previewQrUser.id}`,
                      `Kode QR ${previewQrUser.username} disalin.`
                    )
                  }
                  className="accent-bg inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Kode
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewQrUser(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={bulkDeleteOpen}
        title="Hapus Banyak Akun Sekaligus?"
        message={`Hapus ${selectedIds.size} akun pengguna yang dipilih secara permanen? Akun Anda sendiri tidak ikut terhapus.`}
        confirmLabel={`Hapus ${selectedIds.size} Akun`}
        onConfirm={() => void handleBulkDeleteUsers()}
        onCancel={() => setBulkDeleteOpen(false)}
      />

      <ConfirmDialog
        open={confirmSyncTeachers}
        title="Buat Akun Otomatis untuk Semua Guru?"
        message={`Sistem akan membuatkan akun login singkat (username & kata sandi maksimal 6 karakter) untuk seluruh guru aktif (${teacherCount} guru) yang belum punya akun. Guru biasa masuk ke Portal Petugas / Guru Mapel, sedangkan Wali Kelas, KTU, dan Kepala Madrasah otomatis masuk ke Portal Wali Kelas. Akun lama tetap aman tidak diubah.`}
        confirmLabel="Ya, Buat Sekarang"
        danger={false}
        onConfirm={() => void handleSyncTeachers()}
        onCancel={() => setConfirmSyncTeachers(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Akun Pengguna"
        message={`Hapus akun "${deleteTarget?.username}" (${deleteTarget?.name}) secara permanen?`}
        confirmLabel="Hapus Akun"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
