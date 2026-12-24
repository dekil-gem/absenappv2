import {
  CheckCircle2,
  ExternalLink,
  MessageSquarePlus,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { buildWaMeUrl, formatDateTimeInTimeZone } from '../shared/rules';
import type {
  FeedbackEntry,
  FeedbackStatus,
} from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';

function roleLabel(role: FeedbackEntry['senderRole']): string {
  if (role === 'orang_tua') return 'Orang Tua / Wali';
  if (role === 'admin') return 'Admin';
  if (role === 'petugas') return 'Petugas / Guru';
  return 'Wali Kelas / KTU';
}

function statusBadgeClass(status: FeedbackStatus): string {
  if (status === 'Diterapkan') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900';
  }
  if (status === 'Ditinjau') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900';
  }
  return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-900';
}

export function FeedbackView() {
  const { session, publicSettings, feedback, refreshBootstrap, toast } = usePortal();
  const isAdmin = session?.role === 'admin';

  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'orang_tua' | 'staff'>('all');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftStatus, setDraftStatus] = useState<FeedbackStatus>('Ditinjau');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeedbackEntry | null>(null);

  const stats = useMemo(() => {
    const total = feedback.length;
    const avg =
      total > 0
        ? (feedback.reduce((sum, f) => sum + (f.rating || 0), 0) / total).toFixed(1)
        : '—';
    const baru = feedback.filter((f) => f.status === 'Baru').length;
    const diterapkan = feedback.filter((f) => f.status === 'Diterapkan').length;
    return { total, avg, baru, diterapkan };
  }, [feedback]);

  const filtered = useMemo(() => {
    return feedback.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (sourceFilter === 'orang_tua' && item.senderRole !== 'orang_tua') return false;
      if (sourceFilter === 'staff' && item.senderRole === 'orang_tua') return false;
      return true;
    });
  }, [feedback, statusFilter, sourceFilter]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 5) {
      toast('Tuliskan saran minimal 5 karakter.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          rating,
          category: 'fitur',
          message: message.trim(),
        }),
      });
      setMessage('');
      setRating(5);
      toast('Terima kasih! Saran & masukan Anda berhasil dikirim.', 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveReview = async (entry: FeedbackEntry, nextStatus: FeedbackStatus, nextNote: string) => {
    setSavingId(entry.id);
    try {
      await apiFetch(`/api/feedback/${entry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, adminNote: nextNote.trim() }),
      });
      setEditingNoteId(null);
      toast('Status & tanggapan saran diperbarui.', 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await apiFetch(`/api/feedback/${id}`, { method: 'DELETE' });
      toast('Saran dihapus.', 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-5 max-w-5xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <MessageSquarePlus className="h-5 w-5 accent-text shrink-0" />
          Saran Perubahan &amp; Kemajuan Aplikasi
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Kirim usulan perubahan atau pengembangan fitur agar aplikasi semakin baik dan bermanfaat bagi seluruh warga madrasah.
        </p>
      </div>

      {/* Submission Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Kirim Usulan Perubahan atau Kemajuan Aplikasi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Masukan Anda langsung tercatat untuk pengembangan aplikasi berikutnya.
            </p>
          </div>
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Penilaian bintang">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`Nilai ${star} dari 5 bintang`}
                onClick={() => setRating(star)}
                className="p-1 rounded hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
              >
                <Star
                  className={`h-5 w-5 ${
                    star <= rating
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-300 dark:text-slate-600'
                  }`}
                />
              </button>
            ))}
            <span className="ml-1.5 text-xs font-semibold font-mono text-slate-600 dark:text-slate-300">
              {rating}/5
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="fb-message" className="block text-xs font-medium mb-1">
              Usulan Perubahan atau Kemajuan Aplikasi
            </label>
            <textarea
              id="fb-message"
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tuliskan usulan perubahan atau peningkatan yang diharapkan pada aplikasi..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Mengirim...' : 'Kirim Saran'}
            </button>
          </div>
        </form>
      </section>

      {/* Admin Stats & Filters */}
      {isAdmin && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total Masukan</p>
              <p className="text-xl font-bold font-mono mt-0.5">{stats.total}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Rata-rata Nilai</p>
              <p className="text-xl font-bold font-mono mt-0.5 flex items-center gap-1">
                <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                {stats.avg}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Menunggu Tinjauan</p>
              <p className="text-xl font-bold font-mono text-sky-700 dark:text-sky-400 mt-0.5">{stats.baru}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Sudah Diterapkan</p>
              <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                {stats.diterapkan}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'Baru', 'Ditinjau', 'Diterapkan'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium border transition-colors ${
                    statusFilter === s
                      ? 'accent-soft-bg accent-text accent-border font-semibold'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {s === 'all' ? 'Semua Status' : s}
                </button>
              ))}
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {([
                { id: 'all', label: 'Semua' },
                { id: 'orang_tua', label: 'Orang Tua' },
                { id: 'staff', label: 'Pengguna/Staf' },
              ] as const).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSourceFilter(src.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    sourceFilter === src.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Feedback List */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          {isAdmin ? `Daftar Masukan (${filtered.length})` : `Riwayat Saran Anda (${filtered.length})`}
        </h3>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Belum ada saran atau masukan pada filter ini.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => {
              const isEditing = editingNoteId === item.id;
              const waFollowUp =
                isAdmin && item.senderPhone
                  ? buildWaMeUrl(
                      item.senderPhone,
                      `Assalamualaikum ${item.senderName}, terima kasih atas saran Anda untuk aplikasi ${publicSettings.schoolName}: "${item.message.slice(0, 120)}". Tanggapan kami: ${item.adminNote || 'Sudah kami catat untuk ditinjau.'}`
                    )
                  : '';

              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {item.senderName}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {roleLabel(item.senderRole)}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(
                            item.status
                          )}`}
                        >
                          {item.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.senderDetail} · {formatDateTimeInTimeZone(item.createdAt, publicSettings.timeZone)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0" aria-label={`Rating ${item.rating} dari 5`}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`h-3.5 w-3.5 ${
                            s <= item.rating
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-slate-200 dark:text-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {item.message}
                  </p>

                  {item.adminNote && !isEditing && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-200 flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <div>
                        <p className="font-semibold">Tanggapan Admin</p>
                        <p className="mt-0.5">{item.adminNote}</p>
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label="Ubah status saran"
                              value={draftStatus}
                              onChange={(e) => setDraftStatus(e.target.value as FeedbackStatus)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                            >
                              <option value="Baru">Baru</option>
                              <option value="Ditinjau">Ditinjau</option>
                              <option value="Diterapkan">Diterapkan</option>
                            </select>
                            <input
                              type="text"
                              value={draftNote}
                              onChange={(e) => setDraftNote(e.target.value)}
                              placeholder="Tulis tanggapan atau tindak lanjut untuk pengirim..."
                              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                            />
                          </div>
                          <div className="flex items-center gap-2 justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingNoteId(null)}
                              className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium dark:border-slate-700"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={savingId === item.id}
                              onClick={() => void handleSaveReview(item, draftStatus, draftNote)}
                              className="accent-bg rounded-lg px-3 py-1 text-xs font-semibold disabled:opacity-60"
                            >
                              {savingId === item.id ? 'Menyimpan...' : 'Simpan Tanggapan'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(item.id);
                                setDraftStatus(item.status);
                                setDraftNote(item.adminNote);
                              }}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              {item.adminNote ? 'Ubah Tanggapan' : 'Beri Tanggapan / Status'}
                            </button>
                            {waFollowUp && (
                              <a
                                href={waFollowUp}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                              >
                                Balas via WA
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-label="Hapus saran"
                            onClick={() => setDeleteTarget(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3 w-3" />
                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Saran & Masukan?"
        message="Saran yang dipilih akan dihapus permanen dari daftar."
        confirmLabel="Hapus"
        danger
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
