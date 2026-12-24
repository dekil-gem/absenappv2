import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  HardDriveDownload,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import {
  buildInstallShareUrl,
  INSTALL_GUIDE_TABS,
  type InstallPlatform,
} from '../lib/pwa';

interface PWAOfflineGuideModuleProps {
  id?: string;
  variant?: 'portal' | 'page';
  offlineQueueCount?: number;
  onFlushQueue?: () => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export function PWAOfflineGuideModule({
  id = 'panduan-pwa',
  variant = 'portal',
  offlineQueueCount = 0,
  onFlushQueue,
  onToast,
}: PWAOfflineGuideModuleProps) {
  const { isInstallable, isInstalled, platform, isEmbedded, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<InstallPlatform>(platform);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveTab(platform);
  }, [platform]);

  const currentTab =
    INSTALL_GUIDE_TABS.find((tab) => tab.id === activeTab) ?? INSTALL_GUIDE_TABS[0];

  const handleInstallNow = async () => {
    if (!isInstallable) return;
    const accepted = await install();
    if (accepted) {
      onToast?.('Aplikasi berhasil dipasang di perangkat Anda.', 'success');
    }
  };

  const handleCopyUrl = async () => {
    const url = buildInstallShareUrl(window.location.origin, '/');
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onToast?.('Tautan aplikasi disalin. Buka di Chrome atau Safari untuk memasang.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast?.(`Salin manual: ${url}`, 'info');
    }
  };

  const wrapperClass =
    variant === 'portal'
      ? 'scroll-mt-24 rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-5 sm:p-7 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92 space-y-6'
      : 'scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900 space-y-6';

  return (
    <section id={id} className={wrapperClass} aria-labelledby={`${id}-title`}>
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl accent-soft-bg flex items-center justify-center accent-text shrink-0 mt-0.5">
            <HardDriveDownload className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2
              id={`${id}-title`}
              className="text-lg font-bold text-slate-900 dark:text-white leading-tight"
            >
              Panduan Instalasi &amp; Mode Offline
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Pasang aplikasi ke layar utama HP atau desktop, dan pahami cara data tetap aman saat internet terputus.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
              isOnline
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? 'Internet Terhubung' : 'Mode Offline'}
          </span>

          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Sudah Terinstal
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void handleInstallNow()}
              className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Instal Sekarang
            </button>
          ) : null}
        </div>
      </div>

      {/* Pending offline queue callout when applicable */}
      {offlineQueueCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100">
          <div className="flex items-start gap-2.5">
            <RefreshCw className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Ada <strong>{offlineQueueCount} data antrian offline</strong> tersimpan di perangkat ini yang menunggu dikirim ke server. Jangan hapus data browser sebelum seluruh antrian terkirim.
            </p>
          </div>
          {onFlushQueue && isOnline && (
            <button
              type="button"
              onClick={onFlushQueue}
              className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              Kirim Sekarang
            </button>
          )}
        </div>
      )}

      {/* Main 2-column content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: PWA Installation Steps */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950/50 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Download className="h-4 w-4 accent-text shrink-0" />
                Cara Instal Aplikasi (PWA)
              </h3>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Gratis &amp; ringan
              </span>
            </div>

            {isEmbedded && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200 leading-relaxed">
                Sedang dibuka dalam pratinjau. Salin tautan lalu buka langsung di Chrome atau Safari agar menu instalasi perangkat muncul.
              </div>
            )}

            <div
              role="tablist"
              aria-label="Pilih panduan instalasi perangkat"
              className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/75 p-1 dark:bg-slate-800"
            >
              {INSTALL_GUIDE_TABS.map((tab) => {
                const active = tab.id === activeTab;
                const Icon = tab.id === 'desktop' ? Monitor : Smartphone;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'accent-text' : ''}`} />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Browser disarankan: {currentTab.browserHint}
              </p>
              <ol className="space-y-2.5 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200">
                {currentTab.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full accent-bg text-[10px] font-bold mt-0.5">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border border-teal-200/70 bg-white/90 p-3.5 dark:border-teal-900/60 dark:bg-slate-900/80 flex items-start gap-3">
              <img
                src="/pwa-192x192.png"
                alt="Ikon AbsensiQR"
                className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shrink-0 dark:border-slate-700"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Kenapa sebaiknya diinstal?
                </p>
                <ul className="space-y-0.5 text-[11.5px] text-slate-600 dark:text-slate-300 leading-snug">
                  <li>• Terbuka layar penuh tanpa bilah alamat browser</li>
                  <li>• Ikon langsung di beranda HP, Start Menu, atau Desktop</li>
                  <li>• Tetap cepat dibuka &amp; tidak menggandakan data server</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isInstallable && !isInstalled && (
              <button
                type="button"
                onClick={() => void handleInstallNow()}
                className="accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                Instal ke Perangkat
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Tautan Tersalin' : 'Salin Tautan untuk Instal'}
            </button>
          </div>
        </div>

        {/* Right: Offline Data Storage Explanation */}
        <div className="lg:col-span-6 space-y-3.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="h-4 w-4 accent-text shrink-0" />
            Bagaimana Data Disimpan Saat Offline?
          </h3>

          <div className="space-y-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50 flex items-start gap-3">
              <div className="h-8 w-8 rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                <Database className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                  1. Cache Lokal di Perangkat
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                  Daftar siswa/guru, riwayat kehadiran terakhir, izin, dan tampilan disimpan sementara di penyimpanan browser perangkat (<strong>IndexedDB</strong>) agar aplikasi tetap bisa dibuka ketika sinyal lemah.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50 flex items-start gap-3">
              <div className="h-8 w-8 rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                <RefreshCw className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                  2. Antrian Otomatis Saat Tanpa Internet
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                  Jika petugas melakukan <strong>scan QR</strong>, input absensi manual, atau pengajuan izin saat internet mati, data ditampung di antrian lokal dan <strong>dikirim otomatis ke server</strong> begitu koneksi kembali aktif.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50 flex items-start gap-3">
              <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                  3. Data Resmi Tetap Aman di Server
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-0.5">
                  Menginstal aplikasi tidak mengubah atau menghapus data. Seluruh data utama, kata sandi, PIN/QR Login, dan token WhatsApp tersimpan aman di server (tidak disimpan di cache perangkat).
                </p>
              </div>
            </div>
          </div>

          {/* Offline vs Online compact comparison */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30 space-y-1.5">
              <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                Tetap Bisa Tanpa Internet
              </p>
              <ul className="space-y-1 text-[11.5px] text-slate-700 dark:text-slate-300 leading-snug">
                <li>• Buka aplikasi yang sudah terinstal</li>
                <li>• Lihat data terakhir tersimpan</li>
                <li>• Scan QR &amp; absensi masuk antrian</li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50 space-y-1.5">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Wifi className="h-3.5 w-3.5 shrink-0" />
                Membutuhkan Internet
              </p>
              <ul className="space-y-1 text-[11.5px] text-slate-600 dark:text-slate-300 leading-snug">
                <li>• Login pertama kali / ganti akun</li>
                <li>• Kirim WhatsApp &amp; Google Sheets</li>
                <li>• Sinkron langsung antar perangkat</li>
              </ul>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 flex items-start gap-2.5 text-[11.5px] text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Tips penting:</strong> Saat bekerja tanpa sinyal, pastikan Anda tetap login terlebih dahulu saat ada internet, dan <strong>jangan hapus cache/data browser</strong> sebelum antrian offline selesai dikirim.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
