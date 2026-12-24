import { GraduationCap, QrCode, UserCheck } from 'lucide-react';

export type StaffPortalPath = '/guru' | '/petugas' | '/wali-kelas';

export const STAFF_PORTAL_LINKS: Array<{
  path: StaffPortalPath;
  label: string;
  shortLabel: string;
  desc: string;
  icon: typeof QrCode;
}> = [
  {
    path: '/guru',
    label: 'Absensi Mandiri Guru & Staf',
    shortLabel: 'Absen Mandiri',
    desc: '1× kedatangan, telat, izin & sakit',
    icon: UserCheck,
  },
  {
    path: '/petugas',
    label: 'Petugas / Guru Mapel',
    shortLabel: 'Petugas',
    desc: 'Scan QR kelas, izin & cetak kartu',
    icon: QrCode,
  },
  {
    path: '/wali-kelas',
    label: 'Wali Kelas / KTU & Kepsek',
    shortLabel: 'Wali Kelas',
    desc: 'Rekap kelas binaan / unit staf',
    icon: GraduationCap,
  },
];

/**
 * Compact switcher that connects ONLY the 3 Guru & Staf portals (/guru, /petugas, /wali-kelas).
 * Never links to /, /admin, or /orang-tua.
 */
export function StaffPortalSwitcher({
  currentPath,
  onNavigate,
  variant = 'bar',
}: {
  currentPath: StaffPortalPath;
  onNavigate: (path: string) => void;
  variant?: 'bar' | 'compact';
}) {
  if (variant === 'compact') {
    return (
      <nav
        aria-label="Pindah portal guru dan staf"
        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/90"
      >
        {STAFF_PORTAL_LINKS.map((item) => {
          const Icon = item.icon;
          const active = item.path === currentPath;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                if (!active) onNavigate(item.path);
              }}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700/60'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'accent-text' : ''}`} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Menu pindah portal guru dan staf"
      className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900 shadow-xs"
    >
      {STAFF_PORTAL_LINKS.map((item) => {
        const Icon = item.icon;
        const active = item.path === currentPath;
        return (
          <button
            key={item.path}
            type="button"
            onClick={() => {
              if (!active) onNavigate(item.path);
            }}
            aria-current={active ? 'page' : undefined}
            className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-lg px-2 sm:px-3 py-2 text-center sm:text-left transition-colors ${
              active
                ? 'accent-soft-bg accent-text border border-current/15 font-semibold'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white border border-transparent'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0 leading-tight">
              <span className="block text-[11px] sm:text-xs font-semibold truncate">
                {item.shortLabel}
              </span>
              <span className="hidden sm:block text-[10px] opacity-75 truncate">
                {item.desc}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}
