import { AlertTriangle, CheckCheck, CheckCircle2, Clock, Trash2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import { analyzeChangeRequestDuplicates } from '../shared/approvals';
import { formatDateTimeInTimeZone } from '../shared/rules';
import type { DataChangeRequest } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';

function actionMeta(action: DataChangeRequest['action']): { label: string; cls: string } {
  if (action === 'add') {
    return {
      label: 'Tambah Baru',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900',
    };
  }
  if (action === 'delete') {
    return {
      label: 'Hapus Data',
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900',
    };
  }
  return {
    label: 'Ubah Data',
    cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900',
  };
}

function statusMeta(status: DataChangeRequest['status']): string {
  if (status === 'Disetujui') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900';
  }
  if (status === 'Ditolak') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900';
  }
  return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900';
}

const DIFF_FIELDS: Array<{ key: 'name' | 'code' | 'gender' | 'phone' | 'parentName' | 'className'; label: string }> = [
  { key: 'name', label: 'Nama' },
  { key: 'code', label: 'NISN / NIP' },
  { key: 'gender', label: 'JK' },
  { key: 'className', label: 'Kelas / Unit' },
  { key: 'phone', label: 'No. WA' },
  { key: 'parentName', label: 'Nama Wali' },
];

export function ChangeRequestsPanel() {
  const { session, people, changeRequests, refreshBootstrap, toast } = usePortal();
  const isAdmin = session?.role === 'admin';
  const [filter, setFilter] = useState<'all' | 'conflict' | DataChangeRequest['status']>('Menunggu');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [confirmApproveAll, setConfirmApproveAll] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<DataChangeRequest | null>(null);

  const duplicateMap = useMemo(
    () => analyzeChangeRequestDuplicates(changeRequests, people),
    [changeRequests, people]
  );

  const visible = useMemo(() => {
    if (filter === 'all') return changeRequests;
    if (filter === 'conflict') {
      return changeRequests.filter((r) => r.status === 'Menunggu' && duplicateMap.get(r.id)?.hasConflict);
    }
    return changeRequests.filter((r) => r.status === filter);
  }, [changeRequests, filter, duplicateMap]);

  const counts = useMemo(() => {
    const pending = changeRequests.filter((r) => r.status === 'Menunggu');
    const conflict = pending.filter((r) => duplicateMap.get(r.id)?.hasConflict).length;
    return {
      all: changeRequests.length,
      Menunggu: pending.length,
      conflict,
      safePending: pending.length - conflict,
      Disetujui: changeRequests.filter((r) => r.status === 'Disetujui').length,
      Ditolak: changeRequests.filter((r) => r.status === 'Ditolak').length,
    };
  }, [changeRequests, duplicateMap]);

  const handleReview = async (reqItem: DataChangeRequest, decision: 'Disetujui' | 'Ditolak') => {
    setBusyId(reqItem.id);
    try {
      const res = await apiFetch<{ autoRejectedCount?: number }>(
        `/api/change-requests/${reqItem.id}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            decision,
            reviewNote: (noteById[reqItem.id] ?? '').trim(),
          }),
        }
      );
      const autoRej = res.autoRejectedCount ?? 0;
      toast(
        decision === 'Disetujui'
          ? autoRej > 0
            ? `Pengajuan ${reqItem.targetName} disetujui. ${autoRej} pengajuan duplikat lainnya otomatis ditolak.`
            : `Pengajuan ${reqItem.targetName} disetujui, data diperbarui & otomatis tersinkronisasi.`
          : `Pengajuan ${reqItem.targetName} ditolak.`,
        'success'
      );
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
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
      }>('/api/change-requests/approve-all-safe', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      toast(res.message || 'Persetujuan massal selesai.', res.approvedCount > 0 ? 'success' : 'info');
      await refreshBootstrap();
      if (res.skippedConflictCount > 0) setFilter('conflict');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setApprovingAll(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    const id = cancelTarget.id;
    setCancelTarget(null);
    try {
      await apiFetch(`/api/change-requests/${id}`, { method: 'DELETE' });
      toast('Pengajuan dibatalkan.', 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            'Menunggu',
            ...(counts.conflict > 0 ? (['conflict'] as const) : []),
            'Disetujui',
            'Ditolak',
            'all',
          ] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                filter === status
                  ? status === 'conflict'
                    ? 'border-amber-500 bg-amber-500 text-white'
                    : 'accent-border accent-soft-bg accent-text'
                  : status === 'conflict'
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <span>{status === 'all' ? 'Semua' : status === 'conflict' ? 'Perlu Ditinjau' : status}</span>
              <span className="font-mono text-[11px] opacity-80">{counts[status]}</span>
            </button>
          ))}
        </div>
        {isAdmin && counts.Menunggu > 0 && (
          <button
            type="button"
            disabled={approvingAll || counts.safePending === 0}
            onClick={() => setConfirmApproveAll(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            {approvingAll ? 'Menyetujui...' : `Setujui Semua Aman (${counts.safePending})`}
          </button>
        )}
      </div>

      {isAdmin && counts.conflict > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <p className="leading-relaxed">
            <strong>{counts.conflict} pengajuan memiliki duplikat data orang</strong> (atau NISN/NIP sudah terdaftar). Baris tersebut <strong>tidak ikut</strong> saat klik <em>Setujui Semua Aman</em> — silakan tinjau dan setujui salah satunya; duplikat lainnya akan <strong>otomatis ditolak</strong>.
          </p>
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          {filter === 'Menunggu'
            ? 'Tidak ada pengajuan perubahan data yang menunggu persetujuan.'
            : 'Belum ada riwayat pengajuan pada filter ini.'}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((reqItem) => {
            const act = actionMeta(reqItem.action);
            const before = reqItem.beforeSnapshot ?? {};
            const after = reqItem.proposedData ?? {};
            const conflict = reqItem.status === 'Menunggu' ? duplicateMap.get(reqItem.id) : undefined;
            return (
              <article
                key={reqItem.id}
                className={`rounded-xl border p-4 space-y-3 ${
                  conflict?.hasConflict
                    ? 'border-amber-300 bg-amber-50/40 dark:border-amber-800/80 dark:bg-amber-950/20'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${act.cls}`}>
                        {act.label}
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {reqItem.targetName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {reqItem.targetCode} · {reqItem.targetClass}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Diajukan oleh <strong className="text-slate-700 dark:text-slate-200">{reqItem.requestedByName}</strong> ({reqItem.assignedClass}) · {formatDateTimeInTimeZone(reqItem.createdAt)}
                    </p>
                  </div>
                  <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${statusMeta(reqItem.status)}`}>
                    {reqItem.status}
                  </span>
                </div>

                {conflict?.hasConflict && (
                  <div className="flex flex-wrap items-center gap-1.5">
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

                {reqItem.reason && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2">
                    <strong>Alasan:</strong> {reqItem.reason}
                  </p>
                )}

                {/* Detail Comparison */}
                {reqItem.action === 'add' && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {DIFF_FIELDS.map((f) => {
                      const val = after[f.key];
                      if (!val) return null;
                      return (
                        <div key={f.key} className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-2.5 py-1.5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                          <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">{f.label}</span>
                          <span className="font-semibold text-slate-900 dark:text-white break-words">{String(val)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {reqItem.action === 'update' && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-1.5 text-left font-semibold">Kolom</th>
                          <th className="px-3 py-1.5 text-left font-semibold">Sebelum</th>
                          <th className="px-3 py-1.5 text-left font-semibold">Sesudah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {DIFF_FIELDS.map((f) => {
                          const prevVal = String(before[f.key] ?? '');
                          const nextVal = String(after[f.key] ?? prevVal);
                          if (prevVal === nextVal) return null;
                          return (
                            <tr key={f.key}>
                              <td className="px-3 py-1.5 font-medium text-slate-600 dark:text-slate-400">{f.label}</td>
                              <td className="px-3 py-1.5 text-slate-500 line-through break-words">{prevVal || '—'}</td>
                              <td className="px-3 py-1.5 font-semibold text-emerald-700 dark:text-emerald-400 break-words">{nextVal || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {reqItem.action === 'delete' && (
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    Data siswa/guru <strong>{reqItem.targetName}</strong> ({reqItem.targetCode}) di <strong>{reqItem.targetClass}</strong> akan dihapus dari direktori aktif jika disetujui.
                  </p>
                )}

                {/* Reviewed note */}
                {reqItem.status !== 'Menunggu' && (
                  <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
                    <span>
                      Ditinjau oleh <strong>{reqItem.reviewedBy || 'Admin'}</strong> · {formatDateTimeInTimeZone(reqItem.updatedAt)}
                      {reqItem.reviewNote ? ` — "${reqItem.reviewNote}"` : ''}
                    </span>
                  </div>
                )}

                {/* Actions */}
                {isAdmin && reqItem.status === 'Menunggu' && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2 sm:items-center">
                    <input
                      type="text"
                      value={noteById[reqItem.id] ?? ''}
                      onChange={(e) => setNoteById((prev) => ({ ...prev, [reqItem.id]: e.target.value }))}
                      placeholder="Catatan persetujuan / alasan penolakan (opsional)..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={() => void handleReview(reqItem, 'Ditolak')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300 disabled:opacity-60"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Tolak
                      </button>
                      <button
                        type="button"
                        disabled={busyId === reqItem.id}
                        onClick={() => void handleReview(reqItem, 'Disetujui')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busyId === reqItem.id ? 'Memproses...' : 'Setujui & Sinkronkan'}
                      </button>
                    </div>
                  </div>
                )}

                {!isAdmin && reqItem.status === 'Menunggu' && reqItem.requestedByUserId === session?.userId && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setCancelTarget(reqItem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                      Batalkan Pengajuan
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirmApproveAll}
        title="Setujui Semua Pengajuan Tanpa Duplikat?"
        message={
          counts.conflict > 0
            ? `${counts.safePending} pengajuan bersih akan langsung disetujui & diterapkan ke direktori. ${counts.conflict} pengajuan duplikat dilewati agar Anda tinjau manual terlebih dahulu.`
            : `${counts.safePending} pengajuan perubahan data akan disetujui dan langsung diterapkan ke direktori.`
        }
        confirmLabel={`Setujui ${counts.safePending} Pengajuan`}
        onConfirm={() => void handleApproveAllSafe()}
        onCancel={() => setConfirmApproveAll(false)}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Batalkan Pengajuan?"
        message={`Pengajuan untuk ${cancelTarget?.targetName ?? ''} akan dibatalkan dan dihapus.`}
        confirmLabel="Batalkan"
        danger
        onConfirm={() => void handleCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
