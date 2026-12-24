import { CheckCircle2, Clock, ExternalLink, Search, Send, Trash2, Wallet } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { buildWaMeUrl, formatDateTimeInTimeZone } from '../shared/rules';
import type { FinanceInquiry, FinanceInquiryStatus } from '../shared/types';
import { usePortal } from './PortalContext';

function statusBadgeClass(status: FinanceInquiryStatus): string {
  if (status === 'Baru') {
    return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800';
  }
  if (status === 'Diproses') {
    return 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800';
  }
  return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800';
}

export function FinanceInquiriesView({ onJumpSettings }: { onJumpSettings?: () => void }) {
  const { financeInquiries, staffSettings, publicSettings, session, toast, refreshBootstrap } = usePortal();
  const settings = staffSettings ?? publicSettings;
  const isAdmin = session?.role === 'admin';

  const [statusFilter, setStatusFilter] = useState<'all' | FinanceInquiryStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [replyText, setReplyText] = useState('');
  const [replyStatus, setReplyStatus] = useState<FinanceInquiryStatus>('Diproses');
  const [sending, setSending] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return financeInquiries.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.studentName.toLowerCase().includes(q) ||
        item.studentCode.toLowerCase().includes(q) ||
        item.className.toLowerCase().includes(q) ||
        item.parentName.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q)
      );
    });
  }, [financeInquiries, statusFilter, search]);

  const activeInquiry: FinanceInquiry | null = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((i) => i.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const counts = useMemo(() => {
    let baru = 0;
    let diproses = 0;
    let selesai = 0;
    for (const item of financeInquiries) {
      if (item.status === 'Baru') baru++;
      else if (item.status === 'Diproses') diproses++;
      else selesai++;
    }
    return { baru, diproses, selesai, total: financeInquiries.length };
  }, [financeInquiries]);

  const handleReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeInquiry) return;
    if (replyText.trim().length < 2) {
      toast('Tuliskan balasan terlebih dahulu.', 'error');
      return;
    }
    setSending(true);
    try {
      await apiFetch(`/api/finance-inquiries/${activeInquiry.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          message: replyText.trim(),
          status: replyStatus,
        }),
      });
      setReplyText('');
      toast('Balasan bendahara berhasil dikirim ke Portal Orang Tua.', 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: FinanceInquiryStatus) => {
    try {
      await apiFetch(`/api/finance-inquiries/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(`Status diperbarui menjadi ${nextStatus}.`, 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/finance-inquiries/${id}`, { method: 'DELETE' });
      if (selectedId === id) setSelectedId('');
      toast('Percakapan keuangan dihapus.', 'info');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const hasAnyTreasurerPhone = Boolean(
    (settings.treasurerPhone ?? '').trim() ||
      (settings.treasurerContacts ?? []).some((t) => (t.phone ?? '').trim().length > 0)
  );

  const parentWaUrl =
    activeInquiry && activeInquiry.parentPhone
      ? buildWaMeUrl(
          activeInquiry.parentPhone,
          `Assalamualaikum ${activeInquiry.parentName}, saya ${activeInquiry.treasurerName || settings.treasurerName || 'Bendahara'} ${settings.schoolName}. Menanggapi pesan perihal *${activeInquiry.topic}* untuk ananda *${activeInquiry.studentName}* (${activeInquiry.className}).`
        )
      : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="h-5 w-5 accent-text" />
            Pesan Keuangan / Bendahara
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Balas pertanyaan SPP, konfirmasi pembayaran, atau pengajuan keringanan dari orang tua secara langsung di aplikasi atau via WhatsApp.
          </p>
        </div>
        {isAdmin && onJumpSettings && (
          <button
            type="button"
            onClick={onJumpSettings}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
          >
            Atur Kontak Bendahara
          </button>
        )}
      </div>

      {!hasAnyTreasurerPhone && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Nomor WhatsApp <strong>Bendahara</strong> belum diisi. Orang tua tetap bisa mengirim pesan di dalam aplikasi, namun tombol WhatsApp Bendahara belum muncul sampai nomornya diatur.
          </span>
          {isAdmin && onJumpSettings && (
            <button
              type="button"
              onClick={onJumpSettings}
              className="rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
            >
              Isi No. WA Sekarang
            </button>
          )}
        </div>
      )}

      {/* Summary & Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 gap-1">
          {([
            { id: 'all', label: `Semua (${counts.total})` },
            { id: 'Baru', label: `Baru (${counts.baru})` },
            { id: 'Diproses', label: `Diproses (${counts.diproses})` },
            { id: 'Selesai', label: `Selesai (${counts.selesai})` },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                statusFilter === opt.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari siswa, NISN, kelas, atau topik..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
      </div>

      {/* Master-Detail Chat Inbox */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
            Daftar Percakapan ({filtered.length})
          </div>
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada pesan keuangan dari orang tua.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {filtered.map((item) => {
                const isActive = activeInquiry?.id === item.id;
                const lastMsg = item.messages[item.messages.length - 1];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setReplyStatus(item.status === 'Selesai' ? 'Selesai' : 'Diproses');
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors space-y-1 ${
                      isActive
                        ? 'accent-soft-bg'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {item.studentName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.className} · Wali: {item.parentName}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(item.status)}`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                      {item.topic}
                    </p>
                    {item.treasurerName && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        Tujuan: {item.treasurerName}
                        {item.treasurerLevel ? ` (${item.treasurerLevel})` : ''}
                      </p>
                    )}
                    {lastMsg && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">
                        {lastMsg.senderRole === 'bendahara' ? 'Bendahara: ' : ''}
                        {lastMsg.text}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-400 font-mono">
                      {formatDateTimeInTimeZone(item.updatedAt, settings.timeZone)} · {item.messages.length} pesan
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 flex flex-col min-h-[420px]">
          {!activeInquiry ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-slate-500">
              <Wallet className="h-8 w-8 text-slate-300 mb-2" />
              Pilih salah satu percakapan untuk melihat dan membalas pesan keuangan orang tua.
            </div>
          ) : (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {activeInquiry.studentName}
                    </h3>
                    <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(activeInquiry.status)}`}>
                      {activeInquiry.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    NISN <span className="font-mono">{activeInquiry.studentCode}</span> · Kelas {activeInquiry.className} · Wali: {activeInquiry.parentName}
                  </p>
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5">
                    Perihal: {activeInquiry.topic}
                  </p>
                  {activeInquiry.treasurerName && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Bendahara Tujuan: <span className="font-semibold">{activeInquiry.treasurerName}</span>
                      {activeInquiry.treasurerLevelLabel ? ` · ${activeInquiry.treasurerLevelLabel}` : ''}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <select
                    aria-label="Ubah status percakapan"
                    value={activeInquiry.status}
                    onChange={(e) => void handleStatusChange(activeInquiry.id, e.target.value as FinanceInquiryStatus)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Baru">Baru</option>
                    <option value="Diproses">Diproses</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                  {parentWaUrl && (
                    <a
                      href={parentWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 whitespace-nowrap"
                    >
                      WA Wali
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(activeInquiry.id)}
                      title="Hapus percakapan"
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[360px]">
                {activeInquiry.messages.map((msg) => {
                  const fromBendahara = msg.senderRole === 'bendahara';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${fromBendahara ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 ${
                          fromBendahara
                            ? 'bg-emerald-700 text-white rounded-br-sm'
                            : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100 rounded-bl-sm'
                        }`}
                      >
                        <p className={`text-[10px] font-semibold ${fromBendahara ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'}`}>
                          {msg.senderName}
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        <p className={`text-[10px] flex items-center gap-1 ${fromBendahara ? 'text-emerald-100/80 justify-end' : 'text-slate-400'}`}>
                          {fromBendahara ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                          {formatDateTimeInTimeZone(msg.createdAt, settings.timeZone)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleReply} className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <textarea
                  rows={2}
                  required
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Tulis balasan bendahara untuk orang tua (otomatis tampil di Portal Orang Tua)..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="Status setelah membalas"
                    value={replyStatus}
                    onChange={(e) => setReplyStatus(e.target.value as FinanceInquiryStatus)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Diproses">Tandai Diproses</option>
                    <option value="Selesai">Tandai Selesai</option>
                  </select>
                  <button
                    type="submit"
                    disabled={sending}
                    className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sending ? 'Mengirim...' : 'Kirim Balasan'}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
