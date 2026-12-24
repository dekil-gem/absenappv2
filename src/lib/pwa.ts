export type InstallPlatform = 'ios' | 'android' | 'desktop';

export interface InstallGuideTab {
  id: InstallPlatform;
  label: string;
  browserHint: string;
  steps: string[];
}

export function detectInstallPlatform(userAgent: string): InstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) {
    return 'ios';
  }
  if (/android/.test(ua)) {
    return 'android';
  }
  return 'desktop';
}

export function isStandaloneMode(options: {
  displayModeStandalone: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return Boolean(options.displayModeStandalone || options.navigatorStandalone === true);
}

export function isEmbeddedContext(win?: { self?: unknown; top?: unknown } | null): boolean {
  if (!win) return false;
  try {
    return win.self !== win.top;
  } catch {
    // Cross-origin iframe throws SecurityError when accessing window.top
    return true;
  }
}

export const INSTALL_GUIDE_TABS: InstallGuideTab[] = [
  {
    id: 'android',
    label: 'Android',
    browserHint: 'Chrome / Edge / Samsung Internet',
    steps: [
      'Buka tautan aplikasi ini di Google Chrome atau Microsoft Edge.',
      'Ketuk tombol titik tiga (⋮) di pojok kanan atas browser.',
      'Pilih "Instal aplikasi" atau "Tambahkan ke layar utama".',
      'Konfirmasi dengan menekan "Instal" — ikon AbsensiQR akan muncul di beranda HP Anda.',
    ],
  },
  {
    id: 'ios',
    label: 'iPhone',
    browserHint: 'Safari (iOS / iPadOS)',
    steps: [
      'Pastikan tautan aplikasi ini dibuka menggunakan browser Safari.',
      'Ketuk tombol Bagikan (ikon kotak dengan panah ke atas) di bagian bawah layar.',
      'Gulir ke bawah lalu pilih "Tambahkan ke Layar Utama" (Add to Home Screen).',
      'Ketuk "Tambah" di pojok kanan atas untuk menyimpan ikon aplikasi.',
    ],
  },
  {
    id: 'desktop',
    label: 'Desktop',
    browserHint: 'Chrome / Edge (Windows, macOS, Linux)',
    steps: [
      'Buka aplikasi ini di Google Chrome atau Microsoft Edge.',
      'Klik ikon Instal (layar dengan panah ke bawah) di sisi kanan bilah alamat browser.',
      'Alternatif: buka menu titik tiga (⋮) → "Simpan dan bagikan" → "Instal halaman sebagai aplikasi".',
      'Klik "Instal" agar AbsensiQR dapat dibuka langsung dari Desktop, Start Menu, atau Dock.',
    ],
  },
];

export function getInstallGuideForPlatform(platform: InstallPlatform): InstallGuideTab {
  return (
    INSTALL_GUIDE_TABS.find((tab) => tab.id === platform) ?? INSTALL_GUIDE_TABS[2]
  );
}

export function buildInstallShareUrl(origin: string, pathname: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cleanOrigin}${cleanPath || '/'}`;
}
