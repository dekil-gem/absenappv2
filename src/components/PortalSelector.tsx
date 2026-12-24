import {
  ArrowRight,
  Check,
  Copy,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { getTimeZoneShortLabel } from '../shared/rules';
import { usePortal } from './PortalContext';
import { PWAInstallButton } from './PWAInstallButton';
import { PWAOfflineGuideModule } from './PWAOfflineGuideModule';

interface PortalCardDef {
  path: string;
  label: string;
  navLabel: string;
  shortDesc: string;
  accessSummary: string;
  subPortals?: string[];
  icon: typeof ShieldCheck;
  primary?: boolean;
}

const PORTALS: PortalCardDef[] = [
  {
    path: '/admin',
    label: 'Admin Madrasah',
    navLabel: 'Admin',
    shortDesc: 'Portal tunggal khusus Admin untuk kontrol penuh dashboard, direktori, kartu QR, integrasi, pengguna, dan pengaturan permanen.',
    accessSummary: 'Khusus Admin saja',
    icon: ShieldCheck,
    primary: true,
  },
  {
    path: '/portal-guru',
    label: 'Portal Guru & Staf',
    navLabel: 'Guru & Staf',
    shortDesc: 'Pintu khusus pendidik & staf TU yang berisi 3 portal terpisah sesuai tugas harian.',
    accessSummary: '3 portal di dalamnya',
    subPortals: ['Petugas / Guru Mapel', 'Absensi Mandiri Guru', 'Wali Kelas / KTU & Kepsek'],
    icon: UserCheck,
  },
  {
    path: '/orang-tua',
    label: 'Orang Tua / Wali',
    navLabel: 'Orang Tua',
    shortDesc: 'Cek kehadiran anak memakai NISN & nomor WhatsApp terdaftar serta kirim surat izin atau sakit.',
    accessSummary: 'Mandiri & privat',
    icon: Users,
  },
];

export function PortalSelector({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { publicSettings, sseConnected, lastSyncedAt, pendingQueueCount, flushOfflineQueue, toast } = usePortal();
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const handleCopy = async (path: string) => {
    const fullUrl = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedPath(path);
      toast(`Tautan ${path} disalin ke papan klip.`, 'success');
      window.setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      toast(`Salin manual: ${fullUrl}`, 'info');
    }
  };

  const heroPhotoUrl = publicSettings.assets.homeHeroUrl;

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="border-b border-slate-200/80 dark:border-slate-800/80 bg-white/88 backdrop-blur-md dark:bg-slate-900/88 sticky top-0 z-30">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate min-w-0"
          >
            {publicSettings.schoolName}
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {PORTALS.map((p) => (
              <a
                key={p.path}
                href={p.path}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(p.path);
                }}
                className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {p.navLabel}
              </a>
            ))}
            <a
              href="#panduan-pwa"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('panduan-pwa')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Panduan Offline
            </a>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="outline" onToast={toast} />
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="accent-bg rounded-lg px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Admin</span>
              <span className="hidden sm:inline">Masuk Admin</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-6xl w-full px-6 py-10 space-y-10">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
            <div className="flex items-center gap-3.5">
              {publicSettings.assets.logoUrl ? (
                <img
                  src={publicSettings.assets.logoUrl}
                  alt={`Logo ${publicSettings.schoolName}`}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 rounded-xl object-contain p-0.5 border border-slate-200 dark:border-slate-800 bg-white shrink-0"
                />
              ) : (
                <div className="h-14 w-14 rounded-xl accent-bg flex items-center justify-center font-bold text-lg shrink-0">
                  MB
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 leading-snug">
                  {publicSettings.foundationName}
                </p>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  NPSN <span className="font-mono">{publicSettings.npsn}</span> · NSM <span className="font-mono">{publicSettings.nsm}</span> · TA {publicSettings.academicYear}
                </p>
              </div>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Portal Kehadiran Digital {publicSettings.schoolName}
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              {publicSettings.schoolAddress}. Seluruh pengaturan, tema, jadwal masuk, dan catatan kehadiran tersinkronisasi otomatis antar perangkat secara waktu nyata.
            </p>

            <div className="pt-1 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Masuk: <strong className="font-mono text-slate-900 dark:text-slate-200">{publicSettings.checkInStart}–{publicSettings.checkInLate}</strong> {getTimeZoneShortLabel(publicSettings.timeZone)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Pulang: <strong className="font-mono text-slate-900 dark:text-slate-200">{publicSettings.checkOutStart}</strong> {getTimeZoneShortLabel(publicSettings.timeZone)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {sseConnected ? 'Sinkron langsung aktif' : 'Menyambungkan ulang'}
                {lastSyncedAt ? ` (${lastSyncedAt})` : ''}
              </span>
            </div>
          </div>

          {heroPhotoUrl ? (
            <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-sky-50 via-white to-teal-50 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/60 min-h-[260px] flex items-center justify-center p-4 sm:p-5 shadow-sm">
              <img
                src={heroPhotoUrl}
                alt={`Identitas ${publicSettings.schoolName}`}
                referrerPolicy="no-referrer"
                className="max-h-[300px] w-full object-contain rounded-xl drop-shadow-md"
              />
            </div>
          ) : (
            <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-emerald-800/30 bg-gradient-to-br from-emerald-900 via-teal-800 to-slate-900 min-h-[260px] flex flex-col items-center justify-center p-8 text-center text-white">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-15"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 20% 20%, #ffffff 0%, transparent 45%), radial-gradient(circle at 80% 80%, #5eead4 0%, transparent 45%)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center space-y-3 max-w-sm">
                {publicSettings.assets.logoUrl ? (
                  <div className="h-24 w-24 rounded-2xl bg-white p-2 shadow-lg flex items-center justify-center">
                    <img
                      src={publicSettings.assets.logoUrl}
                      alt={`Logo ${publicSettings.schoolName}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="h-20 w-20 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center text-2xl font-bold">
                    MB
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-teal-200">
                    {publicSettings.foundationName}
                  </p>
                  <p className="text-2xl font-bold tracking-tight">
                    {publicSettings.schoolName}
                  </p>
                  <p className="text-xs text-white/80 font-mono">
                    NPSN {publicSettings.npsn} · NSM {publicSettings.nsm}
                  </p>
                </div>
                <p className="text-[11px] text-white/70 pt-2">
                  Terintegrasi Excel (.xlsx), Google Spreadsheet, Kartu QR &amp; WhatsApp · Foto gedung dapat diunggah di menu Pengaturan Admin.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Role Entry Cards */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Pilih Pintu Masuk Portal
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Setiap peran memiliki alamat terpisah dan hak akses yang dilindungi di sisi server.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PORTALS.map((portal) => {
              const Icon = portal.icon;
              const isCopied = copiedPath === portal.path;
              return (
                <article
                  key={portal.path}
                  className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-6 flex flex-col justify-between gap-5 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/92"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-lg accent-soft-bg flex items-center justify-center accent-text shrink-0">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                            {portal.label}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{portal.path}</span> · {portal.accessSummary}
                          </p>
                        </div>
                      </div>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {portal.shortDesc}
                    </p>
                    {portal.subPortals && (
                      <ul className="pt-1 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {portal.subPortals.map((sub) => (
                          <li key={sub} className="flex items-center gap-2">
                            <span className="h-1.5 w-1.5 rounded-full accent-bg shrink-0" />
                            <span>{sub}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onNavigate(portal.path)}
                      className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        portal.primary
                          ? 'accent-bg'
                          : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'
                      }`}
                    >
                      Buka
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(portal.path)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {isCopied ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* PWA Installation & Offline Storage Guide Module */}
        <PWAOfflineGuideModule
          id="panduan-pwa"
          variant="portal"
          offlineQueueCount={pendingQueueCount}
          onFlushQueue={() => void flushOfflineQueue(true)}
          onToast={toast}
        />
      </main>

      <footer className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/85 backdrop-blur-md dark:bg-slate-900/85">
        <div className="mx-auto max-w-6xl px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>{publicSettings.foundationName} · {publicSettings.schoolName}</span>
          <span>Tahun Ajaran {publicSettings.academicYear}</span>
        </div>
      </footer>
    </div>
  );
}
