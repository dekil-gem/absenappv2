import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  GraduationCap,
  QrCode,
  UserCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatClockTime, getTimeZoneShortLabel } from '../shared/rules';
import { usePortal } from './PortalContext';
import { PWAInstallButton } from './PWAInstallButton';

interface StaffPortalDef {
  path: string;
  label: string;
  shortDesc: string;
  accessSummary: string;
  icon: typeof QrCode;
  primary?: boolean;
}

const STAFF_PORTALS: StaffPortalDef[] = [
  {
    path: '/petugas',
    label: 'Petugas, Guru & Absen Mandiri',
    shortDesc: 'Satu portal lengkap: scan QR per sesi jam pelajaran, menu Absen Mandiri (PIN / ID Guru & Staf), izin/sakit, dan cetak Kartu QR.',
    accessSummary: 'Login petugas · Absen Mandiri PIN/ID',
    icon: QrCode,
    primary: true,
  },
  {
    path: '/guru',
    label: 'Pintasan Absen Mandiri (PIN / ID)',
    shortDesc: 'Halaman langsung Absen Mandiri Guru & Staf yang dilindungi PIN/ID pribadi (daftar nama disembunyikan).',
    accessSummary: 'Wajib PIN / ID pribadi',
    icon: UserCheck,
  },
  {
    path: '/wali-kelas',
    label: 'Wali Kelas / KTU & Kepsek',
    shortDesc: 'Login untuk pantau rekap kehadiran kelas binaan atau kontrol kehadiran Dewan Guru & Staf TU (termasuk menu Absen Mandiri).',
    accessSummary: 'Login per kelas / unit',
    icon: GraduationCap,
  },
];

export function TeacherHub({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { publicSettings, toast } = usePortal();
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() => formatClockTime(new Date(), publicSettings.timeZone));

  useEffect(() => {
    setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    const timer = window.setInterval(() => {
      setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [publicSettings.timeZone]);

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

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Header isolated to Guru & Staf (no link back to Admin/main portal selector) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/88 backdrop-blur-md dark:bg-slate-900/88">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {publicSettings.assets.logoUrl ? (
              <img
                src={publicSettings.assets.logoUrl}
                alt={`Logo ${publicSettings.schoolName}`}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-lg object-contain p-0.5 border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
            ) : (
              <div className="h-9 w-9 rounded-lg accent-bg flex items-center justify-center font-bold text-xs shrink-0">
                MB
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold leading-tight truncate">
                Portal Guru &amp; Staf — {publicSettings.schoolName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Pilih salah satu pintu kerja: Petugas, Guru, atau Wali Kelas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums shrink-0">
              <Clock className="h-3.5 w-3.5 accent-text shrink-0" />
              {clockText}
            </span>
            <PWAInstallButton variant="outline" onToast={toast} />
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-5xl w-full px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <section className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Portal Guru &amp; Staf
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            Seluruh layanan pendidik dan tenaga kependidikan dibagi ke dalam 3 portal terpisah sesuai tugas.
            Absensi harian guru &amp; staf cukup <strong className="text-slate-900 dark:text-white">1× kedatangan</strong> (batas tepat waktu{' '}
            <strong className="font-mono text-slate-900 dark:text-white">
              {publicSettings.checkInLate} {getTimeZoneShortLabel(publicSettings.timeZone)}
            </strong>
            ).
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STAFF_PORTALS.map((portal) => {
            const Icon = portal.icon;
            const isCopied = copiedPath === portal.path;
            return (
              <article
                key={portal.path}
                className="rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-sm p-6 flex flex-col justify-between gap-5 dark:border-slate-800/90 dark:bg-slate-900/92 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-xl accent-soft-bg flex items-center justify-center accent-text shrink-0">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {portal.label}
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono">{portal.path}</span> · {portal.accessSummary}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {portal.shortDesc}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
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
                    title={`Salin tautan ${portal.path}`}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {isCopied ? 'Tersalin' : 'Salin'}
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      </main>

      <footer className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/85 backdrop-blur-md dark:bg-slate-900/85">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>{publicSettings.foundationName} · {publicSettings.schoolName}</span>
          <span>Tahun Ajaran {publicSettings.academicYear}</span>
        </div>
      </footer>
    </div>
  );
}
