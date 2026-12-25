import { AlertTriangle, Check, CheckCheck, FileImage, Plus, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiFetch, readFileAsDataUrl } from '../lib/api';
import { analyzeLeaveConflicts } from '../shared/approvals';
import { hasEffectivePermission } from '../shared/permissions';
import { getTodayDateString } from '../shared/rules';
import type { LeaveRequest, LeaveStatus, LeaveType } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { PaginationBar } from './PaginationBar';
import { usePortal } from './PortalContext';

const LEAVE_PAGE_SIZES = [10, 15, 25, 50, 0] as const;

export function LeavesView({ initialSubTab }: { initialSubTab?: string }) {
  const { leaves, attendance, people, session, staffSettings, toast, refreshBootstrap } = usePortal();
  const canReview =
    session?.role === 'admin' ||
    hasEffectivePermission(session, 'reviewLeaves', staffSettings?.rolePermissions);
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus | 'conflict' | 'summary'>(
    initialSubTab === 'Menunggu' || initialSubTab === 'Disetujui' || initialSubTab === 'Ditolak' || initialSubTab === 'summary'
      ? initialSubTab
      : 'all'
  );
  useEffect(() => {
    if (
      initialSubTab === 'all' ||
      initialSubTab === 'Menunggu' ||
      initialSubTab === 'Disetujui' ||
      initialSubTab === 'Ditolak' ||
      initialSubTab === 'summary'
    ) {
      setStatusFilter(initialSubTab);
      setPage(1);
    }
  }, [initialSubTab]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [modalOpen, setModalOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [approvingAll, setApprovingAll] = useState(false);
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);

  const [form, setForm] = useState({
    personId: '',
    type: 'Izin' as LeaveType,
    startDate: getTodayDateString(),
    endDate: getTodayDateString(),
    reason: '',
    attachmentUrl: '',
  });

  const conflictMap = useMemo(() => analyzeLeaveConflicts(leaves, attendance), [leaves, attendance]);

  const counts = useMemo(() => {
    const pendingLeaves = leaves.filter((l) => l.status === 'Menunggu');
    const conflictCount = pendingLeaves.filter((l) => conflictMap.get(l.id)?.hasConflict).length;
    const safePendingCount = pendingLeaves.length - conflictCount;
    return {
      all: leaves.length,
      Menunggu: pendingLeaves.length,
      Disetujui: leaves.filter((l) => l.status === 'Disetujui').length,
      Ditolak: leaves.filter((l) => l.status === 'Ditolak').length,
      conflict: conflictCount,
      safePending: safePendingCount,
      izin: leaves.filter((l) => l.type === 'Izin').length,
      sakit: leaves.filter((l) => l.type === 'Sakit').length,
    };
  }, [leaves, conflictMap]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all' || statusFilter === 'summary') return leaves;
    if (statusFilter === 'conflict') {
      return leaves.filter((l) => l.status === 'Menunggu' && conflictMap.get(l.id)?.hasConflict);
    }
    return leaves.filter((l) => l.status === statusFilter);
  }, [leaves, statusFilter, conflictMap]);

  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(filtered.length / pageSize)) : 1;
  const safePage = Math.min(page, totalPages);
  const visibleLeaves = useMemo(() => {
    if (pageSize <= 0) return filtered;
    const start = (safePage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, pageSize, safePage]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.personId) {
      toast('Pilih siswa atau guru terlebih dahulu.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      toast('Pengajuan izin/sakit berhasil dikirim.', 'success');
      setModalOpen(false);
      setForm({
        personId: '',
        type: 'Izin',
        startDate: getTodayDateString(),
        endDate: getTodayDateString(),
        reason: '',
        attachmentUrl: '',
      });
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (leave: LeaveRequest, status: 'Disetujui' | 'Ditolak') => {
    try {
      const res = await apiFetch<{ leave: LeaveRequest; autoRejectedCount?: number }>(
        `/api/leaves/${leave.id}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status,
            reviewNote: status === 'Disetujui' ? 'Disetujui dan tercatat pada rekap absensi.' : 'Ditolak oleh petugas.',
          }),
        }
      );
      const autoRej = res.autoRejectedCount ?? 0;
      toast(
        status === 'Disetujui' && autoRej > 0
          ? `Pengajuan ${leave.type} ${leave.name} disetujui. ${autoRej} pengajuan duplikat lainnya otomatis ditolak.`
          : `Pengajuan ${leave.name} ${status.toLowerCase()}.`,
        'success'
      );
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleApproveAllSafe = async () => {
    setConfirmApproveAll(false);
    setApprovingAll(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        approvedCount: number;
        skippedConflictCount: number;
        message: string;
      }>('/api/leaves/approve-all-safe', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast(res.message || 'Persetujuan massal selesai.', res.approvedCount > 0 ? 'success' : 'info');
      await refreshBootstrap();
      if (res.skippedConflictCount > 0) {
        setStatusFilter('conflict');
        setPage(1);
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setApprovingAll(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Pengajuan Izin &amp; Sakit
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Persetujuan otomatis memperbarui rekap absensi dan menolak pengajuan duplikat pada tanggal yang sama.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canReview && counts.Menunggu > 0 && (
            <button
              type="button"
              disabled={approvingAll || counts.safePending === 0}
              onClick={() => setConfirmApproveAll(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCheck className="h-4 w-4" />
              {approvingAll
                ? 'Menyetujui...'
                : `Setujui Semua Aman (${counts.safePending})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setForm((prev) => ({ ...prev, personId: people[0]?.id ?? '' }));
              setModalOpen(true);
            }}
            className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Ajukan Izin / Sakit
          </button>
        </div>
      </div>

      {/* Warning banner when conflicts exist */}
      {canReview && counts.conflict > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100 flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <p className="leading-relaxed">
              <strong>{counts.conflict} pengajuan perlu ditinjau manual</strong> karena terdapat duplikat (misalnya <em>Izin</em> &amp; <em>Sakit</em> pada siswa yang sama) atau siswa sudah tercatat <em>Hadir / Terlambat</em>. Pengajuan tersebut <strong>tidak akan ikut</strong> saat klik <em>Setujui Semua Aman</em> — pilih salah satu untuk disetujui dan sisanya akan <strong>otomatis ditolak</strong>.
            </p>
          </div>
          {statusFilter !== 'conflict' && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('conflict');
                setPage(1);
              }}
              className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-200 shrink-0"
            >
              Lihat Konflik ({counts.conflict})
            </button>
          )}
        </div>
      )}

      {/* Sub-Menu Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
        {([
          { id: 'all', label: `Semua (${counts.all})` },
          { id: 'Menunggu', label: `Menunggu (${counts.Menunggu})` },
          ...(counts.conflict > 0
            ? [{ id: 'conflict' as const, label: `Perlu Ditinjau (${counts.conflict})` }]
            : []),
          { id: 'Disetujui', label: `Disetujui (${counts.Disetujui})` },
          { id: 'Ditolak', label: `Ditolak (${counts.Ditolak})` },
          { id: 'summary', label: 'Ringkasan' },
        ] as Array<{ id: 'all' | LeaveStatus | 'conflict' | 'summary'; label: string }>).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setStatusFilter(tab.id);
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              statusFilter === tab.id
                ? tab.id === 'conflict'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : tab.id === 'conflict'
                  ? 'text-amber-800 hover:text-amber-950 dark:text-amber-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Summary View */}
      {statusFilter === 'summary' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5">
          {[
            { label: 'Total Pengajuan', value: counts.all, color: 'text-slate-900 dark:text-white' },
            { label: 'Menunggu Persetujuan', value: counts.Menunggu, color: 'text-amber-700 dark:text-amber-400' },
            { label: 'Disetujui', value: counts.Disetujui, color: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Ditolak', value: counts.Ditolak, color: 'text-rose-700 dark:text-rose-400' },
            { label: 'Jenis Izin', value: counts.izin, color: 'text-blue-700 dark:text-blue-400' },
            { label: 'Jenis Sakit', value: counts.sakit, color: 'text-sky-700 dark:text-sky-400' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className={`text-2xl font-bold font-mono tabular-nums mt-1 ${stat.color}`}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      ) : (
      <>
      {/* Leave List */}
      <div className="space-y-3 max-h-[65vh] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Belum ada pengajuan izin atau sakit pada kategori ini.
          </div>
        ) : (
          visibleLeaves.map((lv) => {
            const conflict = lv.status === 'Menunggu' ? conflictMap.get(lv.id) : undefined;
            return (
            <article
              key={lv.id}
              className={`rounded-xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                conflict?.hasConflict
                  ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800/80 dark:bg-amber-950/20'
                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-white text-sm">{lv.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>{lv.className}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-blue-700 dark:text-blue-400">{lv.type}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {lv.startDate}{lv.endDate !== lv.startDate ? ` s.d. ${lv.endDate}` : ''}
                  </span>
                </div>
                {conflict?.hasConflict && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {conflict.reasons.map((reason) => (
                      <span
                        key={reason}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100/80 px-2 py-0.5 text-[10.5px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {reason}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {lv.reason}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Diajukan oleh {lv.submittedByName} · Status:{' '}
                  <strong
                    className={
                      lv.status === 'Disetujui'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : lv.status === 'Ditolak'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {lv.status}
                  </strong>
                  {lv.reviewedBy ? ` (${lv.reviewedBy})` : ''}
                  {lv.status === 'Ditolak' && lv.reviewNote ? ` — ${lv.reviewNote}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {lv.attachmentUrl && (
                  <button
                    type="button"
                    onClick={() => setPreviewUrl(lv.attachmentUrl)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <FileImage className="h-3.5 w-3.5" />
                    Lihat Surat
                  </button>
                )}
                {canReview && lv.status === 'Menunggu' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReview(lv, 'Disetujui')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Setujui
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReview(lv, 'Ditolak')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/50 whitespace-nowrap shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                      Tolak
                    </button>
                  </>
                )}
              </div>
            </article>
            );
          })
        )}
      </div>

      {filtered.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <PaginationBar
            totalItems={filtered.length}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={LEAVE_PAGE_SIZES}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
            unitLabel="pengajuan"
          />
        </div>
      )}
      </>
      )}

      {/* Submission Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Ajukan Surat Izin / Sakit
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
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Siswa / Guru
                </label>
                <select
                  required
                  value={form.personId}
                  onChange={(e) => setForm({ ...form, personId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Pilih nama...</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.className} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Jenis</label>
                  <select
                    value={form.type}
                    onChange={(e) => setForm({ ...form, type: e.target.value as LeaveType })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Izin">Izin</option>
                    <option value="Sakit">Sakit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mulai</label>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Selesai</label>
                  <input
                    type="date"
                    required
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan / Alasan
                </label>
                <textarea
                  required
                  rows={3}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="Tuliskan alasan izin atau kondisi sakit..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Lampiran Surat Dokter / Izin (Opsional)
                </label>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5" />
                  {form.attachmentUrl ? 'Ganti Lampiran' : 'Pilih Gambar Surat'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const url = await readFileAsDataUrl(file, 3 * 1024 * 1024);
                        setForm((prev) => ({ ...prev, attachmentUrl: url }));
                      } catch (err) {
                        toast((err as Error).message, 'error');
                      }
                    }}
                  />
                </label>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="accent-bg rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {submitting ? 'Mengirim...' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attachment Preview Modal */}
      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-lg w-full rounded-xl bg-white p-4 dark:bg-slate-900 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Lampiran Surat Izin / Dokter</span>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                aria-label="Tutup pratinjau"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={previewUrl}
              alt="Lampiran surat izin"
              referrerPolicy="no-referrer"
              className="w-full max-h-[70vh] object-contain rounded-lg border border-slate-200 dark:border-slate-800"
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmApproveAll}
        title="Setujui Semua Pengajuan Tanpa Konflik?"
        message={
          counts.conflict > 0
            ? `${counts.safePending} pengajuan bersih akan langsung disetujui. ${counts.conflict} pengajuan duplikat atau bentrok dengan kehadiran akan dilewati agar Anda tinjau manual terlebih dahulu.`
            : `${counts.safePending} pengajuan izin/sakit yang menunggu akan disetujui dan langsung tercatat pada rekap absensi.`
        }
        confirmLabel={`Setujui ${counts.safePending} Pengajuan`}
        onConfirm={() => void handleApproveAllSafe()}
        onCancel={() => setConfirmApproveAll(false)}
      />
    </div>
  );
}
