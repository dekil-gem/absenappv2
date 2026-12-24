import { ExternalLink, History, MessageSquare, MessageSquareText, Send, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { usePortal } from './PortalContext';
import { WaAutomationPreviewPanel } from './WaAutomationPreviewPanel';

type WaSubTab = 'preview' | 'send' | 'recap' | 'logs';

export function WhatsAppView({ initialSubTab }: { initialSubTab?: string }) {
  const { staffSettings, waLogs, toast, refreshBootstrap } = usePortal();
  const [subTab, setSubTab] = useState<WaSubTab>(
    initialSubTab === 'send' || initialSubTab === 'recap' || initialSubTab === 'logs'
      ? initialSubTab
      : 'preview'
  );
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [message, setMessage] = useState(
    'Assalamualaikum, ini adalah pesan uji dari sistem AbsensiQR MA BAITULHIKMAH.'
  );
  const [lastWaUrl, setLastWaUrl] = useState('');
  const [recapResults, setRecapResults] = useState<
    Array<{ className: string; teacher: string; waMeUrl: string; status: string }>
  >([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (
      initialSubTab === 'preview' ||
      initialSubTab === 'send' ||
      initialSubTab === 'recap' ||
      initialSubTab === 'logs'
    ) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch<{ entry: { status: string; detail: string }; waMeUrl: string }>('/api/wa/send', {
        method: 'POST',
        body: JSON.stringify({
          recipientName: recipientName || 'Penerima',
          recipientPhone,
          category: 'uji',
          message,
        }),
      });
      setLastWaUrl(res.waMeUrl);
      toast(`Status: ${res.entry.status} — ${res.entry.detail}`, res.entry.status === 'Gagal' ? 'error' : 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDailyRecap = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        date: string;
        results: Array<{ className: string; teacher: string; waMeUrl: string; status: string }>;
      }>('/api/wa/daily-recap', { method: 'POST', body: JSON.stringify({}) });
      setRecapResults(res.results);
      setSubTab('recap');
      toast(`Rekap harian untuk ${res.results.length} kelas telah disiapkan.`, 'success');
      await refreshBootstrap();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Otomasi &amp; Log WhatsApp
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Provider aktif: <strong className="uppercase">{staffSettings?.waProvider ?? 'fonnte'}</strong> · Token disimpan khusus di server dan tidak pernah dikirim ke browser.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleDailyRecap()}
          className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <MessageSquare className="h-4 w-4" />
          Rekap Harian ke Wali Kelas
        </button>
      </div>

      {/* Sub-Menu Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
        {([
          { id: 'preview', label: 'Pratinjau Otomatis', icon: MessageSquareText },
          { id: 'send', label: 'Kirim Pesan / Uji', icon: Send },
          { id: 'recap', label: `Rekap Wali Kelas (${recapResults.length})`, icon: Users },
          { id: 'logs', label: `Riwayat Log (${waLogs.length})`, icon: History },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Token Safety Info Bar */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4 accent-text shrink-0" />
          <span>
            Status Token Gateway:{' '}
            <strong>
              {staffSettings?.waTokenConfigured ? `Terpasang di server (${staffSettings.waTokenMask})` : 'Belum diisi (mode tautan cadangan wa.me)'}
            </strong>
          </span>
        </div>
        <span className="text-slate-500 dark:text-slate-400">
          Ubah token hanya melalui menu Pengaturan Admin.
        </span>
      </div>

      {subTab === 'preview' && <WaAutomationPreviewPanel />}

      {subTab === 'send' && (
        <section className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Kirim Pesan / Uji Gateway
          </h3>
          <form onSubmit={handleSend} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nama Penerima</label>
                <input
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Contoh: Wali Ahmad"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nomor WhatsApp</label>
                <input
                  required
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Isi Pesan</label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy}
                className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Kirim Pesan
              </button>
              {lastWaUrl && (
                <a
                  href={lastWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                >
                  Buka wa.me
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </form>
        </section>
      )}

      {subTab === 'recap' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Rekap Harian ke Wali Kelas
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tekan tombol <strong>Rekap Harian ke Wali Kelas</strong> di kanan atas untuk menyiapkan tautan pengiriman tiap kelas.
              </p>
            </div>
          </div>
          {recapResults.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada rekap yang disiapkan hari ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {recapResults.map((r) => (
                <div key={r.className} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white">{r.className}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {r.teacher} · {r.status}
                    </p>
                  </div>
                  {r.waMeUrl && (
                    <a
                      href={r.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0"
                    >
                      Buka wa.me
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'logs' && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Riwayat Pengiriman ({waLogs.length})
            </h3>
          </div>
          {waLogs.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Belum ada log pengiriman WhatsApp.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
              {waLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {log.recipientName} <span className="font-mono font-normal text-slate-500">({log.recipientPhone})</span>
                    </span>
                    <span
                      className={`font-semibold ${
                        log.status === 'Terkirim'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : log.status === 'Gagal'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    {log.message}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleString('id-ID')} · {log.provider} · {log.detail}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
