import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  Clock,
  Cloud,
  CloudOff,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { AcademicCalendarView } from './AcademicCalendarView';
import { AuditLogView } from './AuditLogView';
import { CardsReportsView } from './CardsReportsView';
import { DashboardView } from './DashboardView';
import { DirectoryView } from './DirectoryView';
import { ExcelSheetsView } from './ExcelSheetsView';
import { FeedbackView } from './FeedbackView';
import { FinanceInquiriesView } from './FinanceInquiriesView';
import { GuideView } from './GuideView';
import { LeavesView } from './LeavesView';
import { hasEffectivePermission } from '../shared/permissions';
import { formatClockTime, isStaffSupervisionScope, sanitizeUiScale, UI_SCALE_OPTIONS } from '../shared/rules';
import { usePortal } from './PortalContext';
import { PWAInstallButton } from './PWAInstallButton';
import { ScanView } from './ScanView';
import { SettingsView } from './SettingsView';
import { STAFF_PORTAL_LINKS, type StaffPortalPath } from './StaffPortalSwitcher';
import { TeacherPortal } from './TeacherPortal';
import { TeacherScheduleView } from './TeacherScheduleView';
import { UsersView } from './UsersView';
import { WhatsAppView } from './WhatsAppView';

interface NavItem {
  id: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: Array<'admin' | 'petugas' | 'wali_kelas'>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dasbor', icon: LayoutDashboard, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'scan', label: 'Scan QR', icon: QrCode, roles: ['admin', 'petugas'] },
  { id: 'self', label: 'Absen Mandiri', icon: UserCheck, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'directory', label: 'Siswa, Guru & Tendik', icon: Users, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'leaves', label: 'Izin & Sakit', icon: FileCheck2, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'cards', label: 'Kartu & PDF', icon: CreditCard, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'calendar', label: 'Kalender Pendidikan', icon: CalendarDays, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'schedules', label: 'Jadwal Guru', icon: CalendarClock, roles: ['admin'] },
  { id: 'excel', label: 'Excel & Sheets', icon: FileSpreadsheet, roles: ['admin'] },
  { id: 'wa', label: 'WhatsApp', icon: MessageSquare, roles: ['admin'] },
  { id: 'users', label: 'Pengguna', icon: UserCog, roles: ['admin'] },
  { id: 'permissions', label: 'Hak Akses', icon: ShieldCheck, roles: ['admin'] },
  { id: 'audit', label: 'Log Audit', icon: ScrollText, roles: ['admin'] },
  { id: 'finance', label: 'Pesan Bendahara', icon: Wallet, roles: ['admin', 'wali_kelas'] },
  { id: 'guide', label: 'Panduan Awal', icon: BookOpen, roles: ['admin'] },
  { id: 'feedback', label: 'Saran & Masukan', icon: MessageSquarePlus, roles: ['admin', 'petugas', 'wali_kelas'] },
  { id: 'settings', label: 'Pengaturan', icon: Settings, roles: ['admin'] },
];

export function AppShell({
  portalRole,
  onNavigate,
}: {
  portalRole: 'admin' | 'petugas' | 'wali_kelas';
  onNavigate: (path: string) => void;
}) {
  const {
    session,
    publicSettings,
    staffSettings,
    feedback,
    financeInquiries,
    changeRequests,
    sseConnected,
    syncing,
    lastSyncedAt,
    uiScale,
    setUiScale,
    isOfflineFallback,
    pendingQueueCount,
    flushOfflineQueue,
    manualSync,
    logout,
    toast,
  } = usePortal();
  const [activeTab, setActiveTab] = useState('dashboard');
  const [activeSubTab, setActiveSubTab] = useState<string>('');
  const [subTabNonce, setSubTabNonce] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [clockText, setClockText] = useState(() => formatClockTime(new Date(), publicSettings.timeZone));

  useEffect(() => {
    setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    const t = window.setInterval(() => {
      setClockText(formatClockTime(new Date(), publicSettings.timeZone));
    }, 1000);
    return () => window.clearInterval(t);
  }, [publicSettings.timeZone]);

  const stepUiScale = (delta: -1 | 1) => {
    const idx = UI_SCALE_OPTIONS.findIndex((v) => Math.abs(v - uiScale) < 0.02);
    const baseIdx = idx >= 0 ? idx : 2; // 100%
    const nextIdx = Math.min(UI_SCALE_OPTIONS.length - 1, Math.max(0, baseIdx + delta));
    setUiScale(sanitizeUiScale(UI_SCALE_OPTIONS[nextIdx]));
  };

  const jumpTo = (tabId: string, subId = '') => {
    setActiveTab(tabId);
    setActiveSubTab(subId);
    setSubTabNonce((n) => n + 1);
  };

  const newFeedbackCount = feedback.filter((f) => f.status === 'Baru').length;
  const newFinanceCount = financeInquiries.filter((f) => f.status === 'Baru').length;
  const pendingChangeCount = changeRequests.filter((r) => r.status === 'Menunggu').length;

  const effectiveRole = session?.role === 'admin' ? 'admin' : portalRole;
  const isStaffSupervision =
    effectiveRole === 'wali_kelas' && isStaffSupervisionScope(session?.assignedClass);
  const canAccessFinance = effectiveRole === 'admin' || isStaffSupervision;

  const roleMatrix = (staffSettings ?? publicSettings).rolePermissions;
  const canScanQr = effectiveRole === 'admin' || hasEffectivePermission(session, 'scanQr', roleMatrix);

  const visibleItems = NAV_ITEMS.filter(
    (item) =>
      item.roles.includes(effectiveRole) &&
      (item.id !== 'finance' || canAccessFinance) &&
      (item.id !== 'scan' || canScanQr)
  ).map((item) => {
    if (item.id === 'cards' && effectiveRole === 'wali_kelas') {
      return { ...item, label: 'Laporan PDF' };
    }
    if (item.id === 'directory' && effectiveRole === 'wali_kelas') {
      return {
        ...item,
        label: isStaffSupervision
          ? 'Guru & Tendik'
          : session?.assignedClass
            ? `Siswa ${session.assignedClass}`
            : 'Data Siswa',
      };
    }
    if (item.id === 'directory' && effectiveRole === 'petugas') {
      return { ...item, label: 'Data Siswa & Kelas' };
    }
    return item;
  });
  const currentTab = visibleItems.some((i) => i.id === activeTab) ? activeTab : 'dashboard';

  const quickNavIds =
    effectiveRole === 'wali_kelas'
      ? ['dashboard', 'directory', 'leaves', 'cards']
      : ['dashboard', 'scan', 'directory', 'cards'];
  const quickNavItems = visibleItems.filter((item) => quickNavIds.includes(item.id));

  const roleSubtitle =
    effectiveRole === 'admin'
      ? 'Admin Madrasah'
      : effectiveRole === 'petugas'
        ? 'Petugas / Guru Mapel'
        : isStaffSupervision
          ? 'KTU / Kepsek · Guru & Staf'
          : 'Wali Kelas';

  const currentStaffPath: StaffPortalPath | null =
    effectiveRole === 'petugas' ? '/petugas' : effectiveRole === 'wali_kelas' ? '/wali-kelas' : null;
  const otherStaffPortals = currentStaffPath
    ? STAFF_PORTAL_LINKS.filter((item) => item.path !== currentStaffPath)
    : [];

  const handleLogout = async () => {
    await logout();
    if (effectiveRole === 'admin') {
      onNavigate('/');
    }
  };

  const renderScaleControls = (compact = false) => (
    <div
      className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800 shrink-0"
      role="group"
      aria-label="Perkecil atau perbesar tampilan"
    >
      <button
        type="button"
        onClick={() => stepUiScale(-1)}
        disabled={uiScale <= UI_SCALE_OPTIONS[0]}
        title="Perkecil tampilan"
        aria-label="Perkecil tampilan"
        className="p-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 dark:text-slate-300 dark:hover:text-white"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => setUiScale(1)}
        title="Klik untuk kembalikan ke 100%"
        className={`${compact ? 'px-1.5' : 'px-1'} font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums`}
      >
        {Math.round(uiScale * 100)}%
      </button>
      <button
        type="button"
        onClick={() => stepUiScale(1)}
        disabled={uiScale >= UI_SCALE_OPTIONS[UI_SCALE_OPTIONS.length - 1]}
        title="Perbesar tampilan"
        aria-label="Perbesar tampilan"
        className="p-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 dark:text-slate-300 dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  return (
    <div className="app-shell-root min-h-screen text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 border-r border-slate-200/80 bg-white/88 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/88 no-print sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-60'
        }`}
      >
        <div
          className={`h-14 border-b border-slate-200 dark:border-slate-800 flex items-center ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3.5 gap-2'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              {publicSettings.assets.logoUrl ? (
                <img
                  src={publicSettings.assets.logoUrl}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-lg object-contain p-0.5 border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                />
              ) : (
                <div className="h-8 w-8 rounded-lg accent-bg flex items-center justify-center font-bold text-xs shrink-0">
                  MB
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">{publicSettings.schoolName}</p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {roleSubtitle}
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Perluas menu samping' : 'Rapatkan menu samping'}
            aria-label={sidebarCollapsed ? 'Perluas menu samping' : 'Rapatkan menu samping'}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white shrink-0"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto" aria-label="Menu utama">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = currentTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => jumpTo(item.id, '')}
                className={`w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2'
                } rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'accent-soft-bg accent-text font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate flex-1 text-left">{item.label}</span>}
                {!sidebarCollapsed && item.id === 'feedback' && effectiveRole === 'admin' && newFeedbackCount > 0 && (
                  <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums shrink-0">
                    {newFeedbackCount}
                  </span>
                )}
                {!sidebarCollapsed && item.id === 'finance' && canAccessFinance && newFinanceCount > 0 && (
                  <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums shrink-0">
                    {newFinanceCount}
                  </span>
                )}
                {!sidebarCollapsed && item.id === 'directory' && (effectiveRole === 'admin' || effectiveRole === 'wali_kelas') && pendingChangeCount > 0 && (
                  <span className="rounded-md bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums shrink-0">
                    {pendingChangeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <PWAInstallButton variant="sidebar" collapsed={sidebarCollapsed} onToast={toast} />
          {effectiveRole === 'admin' ? (
            <button
              type="button"
              title="Portal Pemilih"
              aria-label="Portal Pemilih"
              onClick={() => onNavigate('/')}
              className={`w-full flex items-center ${
                sidebarCollapsed ? 'justify-center px-2' : 'gap-2 px-3'
              } rounded-lg py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800`}
            >
              <Home className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && 'Portal Pemilih'}
            </button>
          ) : (
            otherStaffPortals.map((link) => {
              const LinkIcon = link.icon;
              return (
                <button
                  key={link.path}
                  type="button"
                  title={link.label}
                  aria-label={link.label}
                  onClick={() => onNavigate(link.path)}
                  className={`w-full flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2' : 'gap-2 px-3'
                  } rounded-lg py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white`}
                >
                  <LinkIcon className="h-4 w-4 shrink-0 accent-text" />
                  {!sidebarCollapsed && <span className="truncate">{link.shortLabel}</span>}
                </button>
              );
            })
          )}
          <button
            type="button"
            title="Keluar"
            aria-label="Keluar"
            onClick={() => void handleLogout()}
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'gap-2 px-3'
            } rounded-lg py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && 'Keluar'}
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[82vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800 pb-safe">
            <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm truncate">{publicSettings.schoolName}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{roleSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Ukuran Layar</span>
              {renderScaleControls(true)}
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      jumpTo(item.id, '');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active ? 'accent-soft-bg accent-text font-semibold' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {item.id === 'feedback' && effectiveRole === 'admin' && newFeedbackCount > 0 && (
                      <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {newFeedbackCount}
                      </span>
                    )}
                    {item.id === 'finance' && canAccessFinance && newFinanceCount > 0 && (
                      <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {newFinanceCount}
                      </span>
                    )}
                    {item.id === 'directory' && (effectiveRole === 'admin' || effectiveRole === 'wali_kelas') && pendingChangeCount > 0 && (
                      <span className="rounded-md bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {pendingChangeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <PWAInstallButton variant="drawer" onToast={toast} />
              {effectiveRole === 'admin' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/');
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium"
                >
                  <Home className="h-4 w-4" />
                  Portal Pemilih
                </button>
              ) : (
                <>
                  <p className="px-3 pt-0.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    Pindah Portal Guru &amp; Staf
                  </p>
                  {otherStaffPortals.map((link) => {
                    const LinkIcon = link.icon;
                    return (
                      <button
                        key={link.path}
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onNavigate(link.path);
                        }}
                        className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <LinkIcon className="h-4 w-4 shrink-0 accent-text" />
                        <span>{link.label}</span>
                      </button>
                    );
                  })}
                </>
              )}
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-400"
              >
                <LogOut className="h-4 w-4" />
                Keluar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sm:h-16 px-3 sm:px-6 border-b border-slate-200/80 bg-white/88 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/88 flex items-center justify-between gap-2 sm:gap-4 shrink-0 no-print sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 text-sm text-slate-600 dark:text-slate-300 truncate">
              <span className="font-semibold text-slate-900 dark:text-white">
                {visibleItems.find((i) => i.id === currentTab)?.label ?? 'Dasbor'}
              </span>
              {session?.assignedClass ? ` / ${session.assignedClass}` : ''}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0">
            <div className="hidden sm:flex">{renderScaleControls()}</div>
            <span
              title="Jam Indonesia aktif sesuai pengaturan zona waktu"
              className="hidden md:inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums"
            >
              <Clock className="h-3.5 w-3.5 accent-text shrink-0" />
              {clockText}
            </span>
            <button
              type="button"
              onClick={() => {
                if (effectiveRole === 'admin') jumpTo('settings', 'integration');
                else void manualSync(true);
              }}
              aria-label={
                sseConnected && !isOfflineFallback
                  ? 'Status sinkronisasi cloud real-time aktif'
                  : isOfflineFallback
                    ? 'Mode cache lokal aktif'
                    : 'Menyambungkan ke penyimpanan cloud'
              }
              title={
                sseConnected && !isOfflineFallback
                  ? `Penyimpanan permanen & sinkronisasi real-time aktif${lastSyncedAt ? ` (terakhir ${lastSyncedAt})` : ''}${
                      staffSettings?.autoBackupEnabled !== false
                        ? ' · Cadangan terjadwal aktif'
                        : ''
                    }${staffSettings?.sheetsSyncMode !== 'append_only' ? ' · Sheet Read-Only aman' : ''}${
                      effectiveRole === 'admin' ? ' — klik untuk kelola cadangan.' : ''
                    }`
                  : isOfflineFallback
                    ? 'Server belum merespons. Data tersimpan aman di cache lokal browser.'
                    : 'Sedang menyambungkan ulang ke server real-time…'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                sseConnected && !isOfflineFallback
                  ? 'border-emerald-300/90 bg-emerald-50/90 text-emerald-800 hover:bg-emerald-100/90 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950'
                  : isOfflineFallback
                    ? 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                    : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              }`}
            >
              <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
                {sseConnected && !isOfflineFallback && (
                  <span className="cloud-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    sseConnected && !isOfflineFallback
                      ? 'bg-emerald-500'
                      : isOfflineFallback
                        ? 'bg-sky-500'
                        : 'bg-amber-500'
                  }`}
                />
              </span>
              {isOfflineFallback ? (
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Cloud className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
              )}
              <span className="hidden sm:inline">
                {sseConnected && !isOfflineFallback
                  ? 'Cloud Permanen'
                  : isOfflineFallback
                    ? 'Cache Lokal'
                    : 'Menyambung…'}
              </span>
              {lastSyncedAt && (
                <span className="hidden 2xl:inline font-mono font-normal opacity-80">
                  · {lastSyncedAt}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void manualSync(true)}
              aria-label="Sinkronkan sekarang"
              title="Sinkronkan data & pengaturan sekarang"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{syncing ? 'Sinkron...' : 'Sinkronkan'}</span>
            </button>
            <span className="hidden sm:inline font-medium text-slate-700 dark:text-slate-200 truncate max-w-[110px]">
              {session?.name}
            </span>
            {effectiveRole === 'admin' ? (
              <button
                type="button"
                onClick={() => onNavigate('/')}
                title="Kembali ke Portal Pemilih"
                aria-label="Portal Pemilih"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 transition-colors"
              >
                <Home className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Portal</span>
              </button>
            ) : (
              <div className="hidden lg:inline-flex items-center gap-1">
                {otherStaffPortals.map((link) => {
                  const LinkIcon = link.icon;
                  return (
                    <button
                      key={link.path}
                      type="button"
                      onClick={() => onNavigate(link.path)}
                      title={`Buka ${link.label}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <LinkIcon className="h-3.5 w-3.5 accent-text shrink-0" />
                      <span>{link.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Keluar dari akun"
              aria-label="Keluar"
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950 whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </header>

        {pendingQueueCount > 0 && (
          <div className="no-print bg-sky-50 dark:bg-sky-950/60 border-b border-sky-200 dark:border-sky-900 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900 dark:text-sky-200">
            <span>
              <strong>{pendingQueueCount}</strong> aktivitas scan tersimpan aman di perangkat dan menunggu dikirim ke server.
            </span>
            <button
              type="button"
              onClick={() => void flushOfflineQueue(true)}
              className="rounded-md bg-sky-700 px-2.5 py-1 font-semibold text-white hover:bg-sky-800"
            >
              Kirim Antrian
            </button>
          </div>
        )}

        <main className="app-shell-main relative flex-1 p-3 sm:p-5 lg:p-6 pb-24 md:pb-6 lg:pb-8 overflow-y-auto">
          <div className="app-shell-content relative z-10">
            {currentTab === 'dashboard' && <DashboardView onJumpTab={(t) => jumpTo(t)} />}
            {currentTab === 'scan' && canScanQr && <ScanView />}
            {currentTab === 'self' && <TeacherPortal onNavigate={onNavigate} embedded />}
            {currentTab === 'directory' && <DirectoryView />}
            {currentTab === 'leaves' && <LeavesView key={`leaves-${subTabNonce}`} initialSubTab={activeSubTab} />}
            {currentTab === 'cards' && <CardsReportsView key={`cards-${subTabNonce}`} initialSubTab={activeSubTab} />}
            {currentTab === 'calendar' && <AcademicCalendarView />}
            {currentTab === 'schedules' && effectiveRole === 'admin' && <TeacherScheduleView />}
            {currentTab === 'excel' && effectiveRole === 'admin' && <ExcelSheetsView />}
            {currentTab === 'wa' && effectiveRole === 'admin' && <WhatsAppView key={`wa-${subTabNonce}`} initialSubTab={activeSubTab} />}
            {currentTab === 'users' && effectiveRole === 'admin' && <UsersView key={`users-${subTabNonce}`} initialSubTab={activeSubTab} />}
            {currentTab === 'permissions' && effectiveRole === 'admin' && (
              <UsersView key={`permissions-${subTabNonce}`} initialSubTab="roles" />
            )}
            {currentTab === 'audit' && effectiveRole === 'admin' && <AuditLogView />}
            {currentTab === 'finance' && canAccessFinance && (
              <FinanceInquiriesView onJumpSettings={effectiveRole === 'admin' ? () => jumpTo('settings', 'identity') : undefined} />
            )}
            {currentTab === 'guide' && effectiveRole === 'admin' && <GuideView />}
            {currentTab === 'feedback' && <FeedbackView />}
            {currentTab === 'settings' && effectiveRole === 'admin' && <SettingsView key={`settings-${subTabNonce}`} initialSubTab={activeSubTab} />}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Quick-Navigation Bar */}
      <nav
        aria-label="Navigasi cepat bawah"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-900/90 pb-safe no-print"
      >
        <div className="grid grid-cols-5 h-16">
          {quickNavItems.map((item) => {
            const Icon = item.icon;
            const active = currentTab === item.id;
            const shortLabel =
              item.id === 'directory'
                ? 'Direktori'
                : item.id === 'cards'
                  ? effectiveRole === 'wali_kelas'
                    ? 'Laporan'
                    : 'Kartu/PDF'
                  : item.id === 'leaves'
                    ? 'Izin'
                    : item.label;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => jumpTo(item.id, '')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active ? 'accent-text font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-full px-1">{shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu className="h-5 w-5" />
            <span>Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
