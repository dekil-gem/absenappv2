import { Check, Copy, Download, Monitor, Smartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  buildInstallShareUrl,
  INSTALL_GUIDE_TABS,
  type InstallPlatform,
} from '../lib/pwa';

interface PWAInstallButtonProps {
  variant?: 'outline' | 'primary' | 'sidebar' | 'drawer';
  collapsed?: boolean;
  label?: string;
  compactOnMobile?: boolean;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export function PWAInstallButton({
  variant = 'outline',
  collapsed = false,
  label = 'Instal Aplikasi',
  compactOnMobile = true,
  onToast,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, platform, isEmbedded, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<InstallPlatform>(platform);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setActiveTab(platform);
  }, [platform]);

  useEffect(() => {
    if (!guideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGuideOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guideOpen]);

  // Hide install UI when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onToast?.('Aplikasi berhasil dipasang di perangkat Anda.', 'success');
      }
      return;
    }
    setGuideOpen(true);
  };

  const handleCopyUrl = async () => {
    const url = buildInstallShareUrl(window.location.origin, window.location.pathname);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onToast?.('Tautan aplikasi disalin. Buka di Chrome/Safari untuk memasang.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast?.(`Salin manual: ${url}`, 'info');
    }
  };

  const currentTab =
    INSTALL_GUIDE_TABS.find((tab) => tab.id === activeTab) ?? INSTALL_GUIDE_TABS[0];

  const buttonClass =
    variant === 'primary'
      ? 'accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0'
      : variant === 'sidebar'
        ? `w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-2 px-3'
          } rounded-lg py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50 transition-colors`
        : variant === 'drawer'
          ? 'w-full flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/50 transition-colors'
          : 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0';

  const shortLabel = label === 'Instal Aplikasi' ? 'Instal' : label;

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Instal aplikasi ke HP atau Komputer"
        aria-label={label}
        className={buttonClass}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        {variant === 'sidebar' && collapsed ? null : compactOnMobile && (variant === 'outline' || variant === 'primary') ? (
          <>
            <span className="sm:hidden">{shortLabel}</span>
            <span className="hidden sm:inline">{label}</span>
          </>
        ) : (
          <span>{label}</span>
        )}
      </button>

      {guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4 no-print"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-modal-title"
            onClick={() => setGuideOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src="/pwa-192x192.png"
                    alt="Ikon AbsensiQR"
                    className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-contain p-0.5 shrink-0 dark:border-slate-700"
                  />
                  <div className="min-w-0">
                    <h2
                      id="pwa-install-modal-title"
                      className="text-base font-bold text-slate-900 dark:text-white leading-tight"
                    >
                      Instal AbsensiQR
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pasang ke layar utama HP atau Desktop
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  aria-label="Tutup panduan instalasi"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Aplikasi dapat dibuka seperti aplikasi asli tanpa bilah browser, memuat lebih cepat, dan tetap nyaman saat sinyal lemah.
              </p>

              {isEmbedded && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200 leading-relaxed">
                  Halaman ini sedang dibuka di dalam pratinjau. Salin tautan di bawah lalu buka langsung di Chrome atau Safari agar tombol instalasi perangkat aktif.
                </div>
              )}

              <div
                role="tablist"
                aria-label="Pilih perangkat"
                className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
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
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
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

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Browser disarankan: {currentTab.browserHint}
                </p>
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
                  {currentTab.steps.map((step, index) => (
                    <li key={step} className="flex items-start gap-2.5 leading-relaxed">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full accent-bg text-[10px] font-bold">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'Tautan Tersalin' : 'Salin Tautan Aplikasi'}
                </button>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="accent-bg rounded-lg px-4 py-2 text-xs font-semibold transition-colors"
                >
                  Mengerti
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
