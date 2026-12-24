import {
  CheckCircle2,
  FolderOpen,
  ImagePlus,
  Layers,
  Search,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  compressCardPhotoFile,
  expandPhotoInputFiles,
  isCustomPhotoUrl,
  matchPhotoEntriesToPeople,
  type PhotoFileEntry,
  type PhotoMatchReason,
  type PhotoMatchRule,
} from '../lib/photoUtils';
import type { PersonRecord } from '../shared/types';

type UploadScopeMode = 'single' | 'group' | 'all';
type GroupRuleMode = PhotoMatchRule | 'same_photo';

interface MatchRow {
  key: string;
  file: File;
  relativePath: string;
  previewUrl: string;
  personId: string;
  reason: PhotoMatchReason;
}

const BATCH_SIZE = 25;

export function BulkPhotoModal({
  open,
  people,
  classes,
  initialClass = 'all',
  onClose,
  onUploaded,
  toast,
}: {
  open: boolean;
  people: PersonRecord[];
  classes: string[];
  initialClass?: string;
  onClose: () => void;
  onUploaded: () => Promise<void>;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const activePeople = useMemo(() => people.filter((p) => p.active), [people]);

  const [scopeMode, setScopeMode] = useState<UploadScopeMode>('group');
  const [groupTarget, setGroupTarget] = useState<string>(
    initialClass !== 'all' ? initialClass : classes[0] ?? 'all_siswa'
  );
  const [onlyMissingPhoto, setOnlyMissingPhoto] = useState(false);
  const [groupRule, setGroupRule] = useState<GroupRuleMode>('auto');
  const [allRule, setAllRule] = useState<PhotoMatchRule>('auto');

  // Single-person state
  const [singleSearch, setSingleSearch] = useState('');
  const [singlePersonId, setSinglePersonId] = useState('');
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singlePreviewUrl, setSinglePreviewUrl] = useState('');

  // Same-photo-for-group state
  const [sharedFile, setSharedFile] = useState<File | null>(null);
  const [sharedPreviewUrl, setSharedPreviewUrl] = useState('');

  // Bulk matched rows
  const [rawEntries, setRawEntries] = useState<PhotoFileEntry[]>([]);
  const [rows, setRows] = useState<MatchRow[]>([]);
  const [expanding, setExpanding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);

  useEffect(() => {
    if (open) {
      setGroupTarget(initialClass !== 'all' ? initialClass : classes[0] ?? 'all_siswa');
    }
  }, [open, initialClass, classes]);

  // Target people pool depending on scopeMode
  const targetPeople = useMemo(() => {
    let base = activePeople;
    if (scopeMode === 'group') {
      if (groupTarget === 'all_siswa') {
        base = base.filter((p) => p.type === 'siswa');
      } else if (groupTarget === 'all_guru') {
        base = base.filter((p) => p.type === 'guru');
      } else if (groupTarget === 'all_tendik') {
        base = base.filter((p) => p.type === 'tendik');
      } else if (groupTarget && groupTarget !== 'all') {
        base = base.filter((p) => p.className === groupTarget);
      }
    }
    if (scopeMode !== 'single' && onlyMissingPhoto) {
      base = base.filter((p) => !isCustomPhotoUrl(p.photoUrl));
    }
    return base;
  }, [activePeople, scopeMode, groupTarget, onlyMissingPhoto]);

  const targetWithPhotoCount = useMemo(() => {
    let pool = activePeople;
    if (scopeMode === 'group') {
      if (groupTarget === 'all_siswa') pool = pool.filter((p) => p.type === 'siswa');
      else if (groupTarget === 'all_guru') pool = pool.filter((p) => p.type === 'guru');
      else if (groupTarget === 'all_tendik') pool = pool.filter((p) => p.type === 'tendik');
      else if (groupTarget && groupTarget !== 'all') pool = pool.filter((p) => p.className === groupTarget);
    }
    return {
      done: pool.filter((p) => isCustomPhotoUrl(p.photoUrl)).length,
      total: pool.length,
    };
  }, [activePeople, scopeMode, groupTarget]);

  const filteredSinglePeople = useMemo(() => {
    const q = singleSearch.trim().toLowerCase();
    const list = q
      ? activePeople.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.code.toLowerCase().includes(q) ||
            p.className.toLowerCase().includes(q)
        )
      : activePeople;
    return list.slice(0, 80);
  }, [activePeople, singleSearch]);

  const selectedSinglePerson = useMemo(
    () => activePeople.find((p) => p.id === singlePersonId) ?? null,
    [activePeople, singlePersonId]
  );

  const revokeRows = (list: MatchRow[]) => {
    for (const r of list) {
      URL.revokeObjectURL(r.previewUrl);
    }
  };

  const resetBulkState = () => {
    revokeRows(rows);
    setRows([]);
    setRawEntries([]);
    if (sharedPreviewUrl) URL.revokeObjectURL(sharedPreviewUrl);
    setSharedFile(null);
    setSharedPreviewUrl('');
    setProgressText('');
    setProgressPct(0);
  };

  const handleClose = () => {
    revokeRows(rows);
    if (singlePreviewUrl) URL.revokeObjectURL(singlePreviewUrl);
    if (sharedPreviewUrl) URL.revokeObjectURL(sharedPreviewUrl);
    setRows([]);
    setRawEntries([]);
    setSingleFile(null);
    setSinglePreviewUrl('');
    setSharedFile(null);
    setSharedPreviewUrl('');
    setProgressText('');
    setProgressPct(0);
    onClose();
  };

  const rematchEntries = (entries: PhotoFileEntry[], pool: PersonRecord[], rule: PhotoMatchRule) => {
    revokeRows(rows);
    const { matched, unmatched } = matchPhotoEntriesToPeople(entries, pool, rule);
    const nextRows: MatchRow[] = [
      ...matched.map((m, idx) => ({
        key: `m-${idx}-${m.relativePath}-${Date.now()}`,
        file: m.file,
        relativePath: m.relativePath,
        previewUrl: URL.createObjectURL(m.file),
        personId: m.person.id,
        reason: m.reason,
      })),
      ...unmatched.map((u, idx) => ({
        key: `u-${idx}-${u.relativePath}-${Date.now()}`,
        file: u.file,
        relativePath: u.relativePath,
        previewUrl: URL.createObjectURL(u.file),
        personId: '',
        reason: 'Belum Cocok' as const,
      })),
    ];
    setRows(nextRows);
  };

  const handlePickFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setExpanding(true);
    try {
      const added = await expandPhotoInputFiles(fileList);
      if (added.length === 0) {
        toast('Tidak ditemukan berkas gambar (JPG/PNG/WebP) pada pilihan tersebut.', 'error');
        return;
      }
      const combined = [...rawEntries, ...added];
      setRawEntries(combined);
      const activeRule: PhotoMatchRule =
        scopeMode === 'all'
          ? allRule
          : groupRule === 'same_photo'
            ? 'auto'
            : groupRule;
      rematchEntries(combined, targetPeople, activeRule);
      toast(`${added.length} foto berhasil dibaca dan dicocokkan otomatis.`, 'info');
    } catch (err) {
      toast((err as Error).message || 'Gagal membaca berkas foto / ZIP.', 'error');
    } finally {
      setExpanding(false);
    }
  };

  // Re-run matching immediately when user switches rule, target group, or missing-only toggle
  useEffect(() => {
    if (!open || rawEntries.length === 0) return;
    if (scopeMode === 'single') return;
    if (scopeMode === 'group' && groupRule === 'same_photo') return;
    const rule: PhotoMatchRule = scopeMode === 'all' ? allRule : (groupRule as PhotoMatchRule);
    rematchEntries(rawEntries, targetPeople, rule);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupRule, allRule, groupTarget, onlyMissingPhoto, scopeMode]);

  const sendInBatches = async (items: Array<{ id: string; photoUrl: string }>) => {
    let totalUpdated = 0;
    const total = items.length;
    for (let i = 0; i < total; i += BATCH_SIZE) {
      const chunk = items.slice(i, i + BATCH_SIZE);
      setProgressText(`Mengirim ${Math.min(i + chunk.length, total)} / ${total} foto...`);
      setProgressPct(Math.round(((i + chunk.length) / total) * 100));
      const res = await apiFetch<{ ok: boolean; updatedCount: number }>('/api/people/bulk-photos', {
        method: 'POST',
        body: JSON.stringify({ items: chunk }),
      });
      totalUpdated += res.updatedCount;
    }
    return totalUpdated;
  };

  const handleSubmit = async () => {
    // 1. Single person
    if (scopeMode === 'single') {
      if (!selectedSinglePerson) {
        toast('Pilih satu nama siswa, guru, atau tendik terlebih dahulu.', 'error');
        return;
      }
      if (!singleFile) {
        toast('Pilih berkas foto untuk diunggah.', 'error');
        return;
      }
      setUploading(true);
      setProgressText('Memproses foto...');
      setProgressPct(45);
      try {
        const photoUrl = await compressCardPhotoFile(singleFile);
        await apiFetch(`/api/people/${selectedSinglePerson.id}`, {
          method: 'PUT',
          body: JSON.stringify({ photoUrl }),
        });
        setProgressPct(100);
        await onUploaded();
        toast(`Foto kartu ${selectedSinglePerson.name} berhasil disimpan.`, 'success');
        if (singlePreviewUrl) URL.revokeObjectURL(singlePreviewUrl);
        setSingleFile(null);
        setSinglePreviewUrl('');
        setProgressText('');
        setProgressPct(0);
      } catch (err) {
        toast((err as Error).message || 'Gagal mengunggah foto.', 'error');
      } finally {
        setUploading(false);
      }
      return;
    }

    // 2. Same photo for entire group
    if (scopeMode === 'group' && groupRule === 'same_photo') {
      if (!sharedFile) {
        toast('Pilih 1 berkas foto yang akan dipasang ke seluruh kelompok ini.', 'error');
        return;
      }
      if (targetPeople.length === 0) {
        toast('Tidak ada anggota dalam kelompok yang dipilih.', 'error');
        return;
      }
      setUploading(true);
      try {
        setProgressText('Mengoptimalkan ukuran foto...');
        const photoUrl = await compressCardPhotoFile(sharedFile);
        const items = targetPeople.map((p) => ({ id: p.id, photoUrl }));
        const updated = await sendInBatches(items);
        await onUploaded();
        toast(`1 foto berhasil diterapkan ke ${updated} kartu dalam kelompok.`, 'success');
        handleClose();
      } catch (err) {
        toast((err as Error).message || 'Gagal menerapkan foto kelompok.', 'error');
      } finally {
        setUploading(false);
        setProgressText('');
        setProgressPct(0);
      }
      return;
    }

    // 3. Matched rows (group or entire school)
    const ready = rows.filter((r) => r.personId);
    if (ready.length === 0) {
      toast('Belum ada foto yang dipasangkan ke nama siswa, guru, atau tendik.', 'error');
      return;
    }
    setUploading(true);
    try {
      const items: Array<{ id: string; photoUrl: string }> = [];
      for (let i = 0; i < ready.length; i++) {
        const row = ready[i];
        setProgressText(`Menyiapkan foto ${i + 1} / ${ready.length}...`);
        setProgressPct(Math.round(((i + 1) / ready.length) * 50));
        const photoUrl = await compressCardPhotoFile(row.file);
        items.push({ id: row.personId, photoUrl });
      }
      let updated = 0;
      const total = items.length;
      for (let i = 0; i < total; i += BATCH_SIZE) {
        const chunk = items.slice(i, i + BATCH_SIZE);
        setProgressText(`Menyimpan ${Math.min(i + chunk.length, total)} / ${total} foto...`);
        setProgressPct(50 + Math.round(((i + chunk.length) / total) * 50));
        const res = await apiFetch<{ ok: boolean; updatedCount: number }>('/api/people/bulk-photos', {
          method: 'POST',
          body: JSON.stringify({ items: chunk }),
        });
        updated += res.updatedCount;
      }
      await onUploaded();
      toast(`${updated} foto kartu berhasil disimpan.`, 'success');
      handleClose();
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan foto kartu massal.', 'error');
    } finally {
      setUploading(false);
      setProgressText('');
      setProgressPct(0);
    }
  };

  if (!open) return null;

  const readyCount = rows.filter((r) => r.personId).length;
  const canSubmit =
    scopeMode === 'single'
      ? Boolean(selectedSinglePerson && singleFile)
      : scopeMode === 'group' && groupRule === 'same_photo'
        ? Boolean(sharedFile && targetPeople.length > 0)
        : readyCount > 0;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Upload Foto Kartu QR (Per Orang, Per Kelompok, atau Semua)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Mendukung banyak foto JPG/PNG/WebP, pilih 1 folder penuh, atau langsung file <strong>.ZIP</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup modal upload foto"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Selector Tabs */}
        <div className="px-5 pt-3.5 border-b border-slate-100 dark:border-slate-800 pb-3 bg-slate-50/70 dark:bg-slate-950/50">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { id: 'single', label: 'Per Orang', desc: '1 siswa / guru / staf', icon: User },
              { id: 'group', label: 'Per Kelompok / Kelas', desc: 'Per kelas, semua siswa, guru, atau tendik', icon: Users },
              { id: 'all', label: 'Semua Sekaligus', desc: 'Seluruh madrasah + folder kelas / ZIP', icon: Layers },
            ] as const).map((tab) => {
              const Icon = tab.icon;
              const active = scopeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setScopeMode(tab.id);
                    if (tab.id === 'single') setProgressText('');
                  }}
                  className={`text-left rounded-lg border px-3 py-2.5 transition-colors flex items-start gap-2.5 ${
                    active
                      ? 'accent-border accent-soft-bg'
                      : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${active ? 'accent-text' : 'text-slate-400'}`} />
                  <div className="min-w-0">
                    <p className={`text-xs font-bold leading-tight ${active ? 'accent-text' : 'text-slate-900 dark:text-slate-100'}`}>
                      {tab.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {tab.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* MODE 1: PER ORANG */}
          {scopeMode === 'single' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    1. Cari &amp; Pilih Anggota
                  </label>
                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={singleSearch}
                      onChange={(e) => setSingleSearch(e.target.value)}
                      placeholder="Ketik nama, NISN/NIP, atau kelas..."
                      className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredSinglePeople.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">Tidak ada nama yang cocok.</p>
                    ) : (
                      filteredSinglePeople.map((p) => {
                        const selected = p.id === singlePersonId;
                        const hasPhoto = isCustomPhotoUrl(p.photoUrl);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSinglePersonId(p.id)}
                            className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                              selected
                                ? 'accent-soft-bg'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className={`font-semibold truncate ${selected ? 'accent-text' : 'text-slate-900 dark:text-white'}`}>
                                {p.name}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {p.className} · {p.code}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                hasPhoto
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {hasPhoto ? 'Ada Foto' : 'Kosong'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    2. Pilih Foto Kartu
                  </label>
                  <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-col items-center justify-center text-center gap-3 min-h-[220px]">
                    {singlePreviewUrl ? (
                      <img
                        src={singlePreviewUrl}
                        alt="Pratinjau foto"
                        className="h-36 w-28 rounded-lg object-cover border border-slate-300 shadow-sm"
                      />
                    ) : selectedSinglePerson && isCustomPhotoUrl(selectedSinglePerson.photoUrl) ? (
                      <img
                        src={selectedSinglePerson.photoUrl}
                        alt={selectedSinglePerson.name}
                        className="h-36 w-28 rounded-lg object-cover border border-slate-300 shadow-sm"
                      />
                    ) : (
                      <ImagePlus className="h-10 w-10 text-slate-400" />
                    )}
                    {selectedSinglePerson && (
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {selectedSinglePerson.name} ({selectedSinglePerson.className})
                      </p>
                    )}
                    <label className="inline-flex items-center gap-2 rounded-lg accent-bg px-4 py-2 text-xs font-semibold cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      {singleFile ? 'Ganti Foto' : 'Pilih Foto'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (singlePreviewUrl) URL.revokeObjectURL(singlePreviewUrl);
                          setSingleFile(f);
                          setSinglePreviewUrl(URL.createObjectURL(f));
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* MODE 2 & MODE 3: PER KELOMPOK / SEMUA SEKALIGUS */}
          {scopeMode !== 'single' && (
            <div className="space-y-4">
              {/* Target Group & Rule Config */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5">
                {scopeMode === 'group' ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Pilih Kelompok / Kelas
                    </label>
                    <select
                      value={groupTarget}
                      onChange={(e) => setGroupTarget(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <optgroup label="Per Kelompok Besar">
                        <option value="all_siswa">Semua Siswa</option>
                        <option value="all_guru">Semua Guru</option>
                        <option value="all_tendik">Semua Staf TU / Tendik</option>
                      </optgroup>
                      <optgroup label="Per Kelas / Unit">
                        {classes.map((c) => (
                          <option key={c} value={c}>Kelas {c}</option>
                        ))}
                        <option value="Dewan Guru">Dewan Guru</option>
                        <option value="Staf TU / Tendik">Staf TU / Tendik</option>
                      </optgroup>
                    </select>
                  </div>
                ) : (
                  <div>
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Cakupan Sasaran
                    </p>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                      Seluruh Madrasah ({targetPeople.length} orang)
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Aturan Pencocokan Foto
                  </label>
                  {scopeMode === 'group' ? (
                    <select
                      value={groupRule}
                      onChange={(e) => {
                        setGroupRule(e.target.value as GroupRuleMode);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="auto">Otomatis (NISN / NIP / Nama di nama file)</option>
                      <option value="sequence_name">Urut Abjad Nama (1.jpg → A, 2.jpg → B...)</option>
                      <option value="sequence_code">Urut NISN / NIP (1.jpg → terkecil...)</option>
                      <option value="same_photo">Satu Foto untuk Semua di Kelompok Ini</option>
                    </select>
                  ) : (
                    <select
                      value={allRule}
                      onChange={(e) => setAllRule(e.target.value as PhotoMatchRule)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="auto">Otomatis (NISN / NIP / Nama / Folder Kelas)</option>
                      <option value="sequence_name">Urut Abjad Nama (A–Z)</option>
                      <option value="sequence_code">Urut NISN / NIP</option>
                    </select>
                  )}
                </div>

                <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyMissingPhoto}
                      onChange={(e) => setOnlyMissingPhoto(e.target.checked)}
                    />
                    Hanya cocokkan ke anggota yang <strong>belum punya foto</strong>
                  </label>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Progress foto: <strong>{targetWithPhotoCount.done}</strong> / {targetWithPhotoCount.total} · Target aktif: <strong>{targetPeople.length}</strong>
                  </span>
                </div>
              </div>

              {/* Same-photo-for-group picker */}
              {scopeMode === 'group' && groupRule === 'same_photo' ? (
                <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-5 text-center space-y-3">
                  {sharedPreviewUrl ? (
                    <img
                      src={sharedPreviewUrl}
                      alt="Foto kelompok"
                      className="h-32 w-24 mx-auto rounded-lg object-cover border border-slate-300 shadow-sm"
                    />
                  ) : (
                    <ImagePlus className="h-9 w-9 mx-auto text-teal-600 dark:text-teal-400" />
                  )}
                  <p className="text-xs text-slate-700 dark:text-slate-200">
                    Pilih <strong>1 foto</strong> untuk dipasang ke seluruh <strong>{targetPeople.length}</strong> kartu pada kelompok ini (mis. foto seragam/placeholder sementara).
                  </p>
                  <label className="inline-flex items-center gap-2 rounded-lg accent-bg px-4 py-2 text-xs font-semibold cursor-pointer">
                    <Upload className="h-4 w-4" />
                    {sharedFile ? 'Ganti Foto Kelompok' : 'Pilih 1 Foto'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        if (sharedPreviewUrl) URL.revokeObjectURL(sharedPreviewUrl);
                        setSharedFile(f);
                        setSharedPreviewUrl(URL.createObjectURL(f));
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              ) : (
                <>
                  {/* Multi / Folder / ZIP Upload Zone */}
                  <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-5 text-center space-y-3">
                    <Upload className="h-7 w-7 mx-auto text-teal-600 dark:text-teal-400" />
                    <p className="text-xs text-slate-700 dark:text-slate-200 max-w-xl mx-auto">
                      {((scopeMode === 'group' && (groupRule === 'sequence_name' || groupRule === 'sequence_code')) ||
                        (scopeMode === 'all' && allRule !== 'auto')) ? (
                        <>
                          Mode urut aktif: beri nama berurutan (mis. <span className="font-mono">01.jpg, 02.jpg...</span> atau <span className="font-mono">IMG_001.jpg...</span>). Foto otomatis dipasangkan ke {targetPeople.length} anggota secara berurutan.
                        </>
                      ) : (
                        <>
                          Beri nama file sesuai <strong>NISN/NIP</strong> atau <strong>Nama Lengkap</strong> (contoh: <span className="font-mono">0081234567.jpg</span>, <span className="font-mono">Ahmad_Fauzi.png</span>, atau folder <span className="font-mono">X IPA 1/Ahmad.jpg</span>).
                        </>
                      )}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <label className="inline-flex items-center gap-2 rounded-lg accent-bg px-3.5 py-2 text-xs font-semibold cursor-pointer">
                        <ImagePlus className="h-4 w-4" />
                        {expanding ? 'Membaca...' : 'Pilih Foto / ZIP'}
                        <input
                          type="file"
                          accept="image/*,.zip"
                          multiple
                          className="hidden"
                          disabled={expanding}
                          onChange={(e) => {
                            void handlePickFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                        <FolderOpen className="h-4 w-4" />
                        Pilih Folder
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          disabled={expanding}
                          webkitdirectory=""
                          onChange={(e) => {
                            void handlePickFiles(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Preview Table */}
                  {rows.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          {readyCount} cocok &amp; siap disimpan dari {rows.length} foto
                        </span>
                        <button
                          type="button"
                          onClick={resetBulkState}
                          className="text-rose-600 hover:underline font-medium"
                        >
                          Bersihkan daftar
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 max-h-64 overflow-y-auto">
                        {rows.slice(0, 200).map((row) => (
                          <div key={row.key} className="flex items-center gap-3 p-2.5 text-xs">
                            <img
                              src={row.previewUrl}
                              alt={row.file.name}
                              className="h-11 w-9 rounded object-cover border border-slate-300 shrink-0"
                            />
                            <div className="flex-1 min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate" title={row.relativePath}>
                                  {row.relativePath}
                                </p>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    row.personId
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                  }`}
                                >
                                  {row.reason}
                                </span>
                              </div>
                              <select
                                value={row.personId}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.key === row.key
                                        ? { ...r, personId: nextId, reason: nextId ? 'Manual' : 'Belum Cocok' }
                                        : r
                                    )
                                  );
                                }}
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                              >
                                <option value="">-- Pilih Siswa / Guru / Tendik --</option>
                                {activePeople.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.code} · {p.className})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                URL.revokeObjectURL(row.previewUrl);
                                setRows((prev) => prev.filter((r) => r.key !== row.key));
                              }}
                              aria-label="Hapus file ini"
                              className="p-1 text-slate-400 hover:text-rose-600"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                        {rows.length > 200 && (
                          <div className="p-3 text-center text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-950">
                            Menampilkan 200 pratinjau pertama; seluruh <strong>{readyCount}</strong> foto yang cocok tetap akan disimpan otomatis.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Progress Bar */}
          {uploading && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 dark:border-teal-900 dark:bg-teal-950/40">
              <div className="flex items-center justify-between text-xs font-medium text-teal-900 dark:text-teal-200">
                <span>{progressText || 'Menyimpan foto...'}</span>
                <span className="font-mono tabular-nums">{progressPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-teal-200/70 dark:bg-teal-900 overflow-hidden">
                <div
                  className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2.5 border-t border-slate-200 dark:border-slate-800 px-5 py-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
            Foto otomatis diperkecil agar tajam saat cetak kartu &amp; ringan disimpan.
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={uploading}
              onClick={handleClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={uploading || !canSubmit}
              onClick={() => void handleSubmit()}
              className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading
                ? 'Menyimpan...'
                : scopeMode === 'single'
                  ? 'Simpan Foto Orang Ini'
                  : scopeMode === 'group' && groupRule === 'same_photo'
                    ? `Pasang ke ${targetPeople.length} Kartu`
                    : `Simpan ${readyCount} Foto`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
