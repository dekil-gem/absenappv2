import { useCallback, useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PageBackdrop } from './components/PageBackdrop';
import { ParentPortal } from './components/ParentPortal';
import { PortalProvider, usePortal } from './components/PortalContext';
import { PortalSelector } from './components/PortalSelector';
import { TeacherHub } from './components/TeacherHub';
import { TeacherPortal } from './components/TeacherPortal';

function normalizePath(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (
    clean === '/admin' ||
    clean === '/petugas' ||
    clean === '/wali-kelas' ||
    clean === '/orang-tua' ||
    clean === '/guru' ||
    clean === '/portal-guru'
  ) {
    return clean;
  }
  return '/';
}

function RouterContent() {
  const { loadingAuth, session } = usePortal();
  const [path, setPath] = useState<string>(() => normalizePath(window.location.pathname));

  useEffect(() => {
    const onPop = () => setPath(normalizePath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((target: string) => {
    const next = normalizePath(target);
    if (window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
    setPath(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (loadingAuth) {
    return (
      <div className="relative min-h-screen flex items-center justify-center text-sm text-slate-600 dark:text-slate-300">
        <PageBackdrop />
        <span className="relative z-10 rounded-xl border border-slate-200/80 bg-white/90 px-5 py-3 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90">
          Memuat portal MA BAITULHIKMAH...
        </span>
      </div>
    );
  }

  let view: React.ReactNode;
  if (path === '/') {
    view = <PortalSelector onNavigate={navigate} />;
  } else if (path === '/portal-guru') {
    view = <TeacherHub onNavigate={navigate} />;
  } else if (path === '/guru') {
    view = <TeacherPortal onNavigate={navigate} />;
  } else if (path === '/orang-tua') {
    view = <ParentPortal onNavigate={navigate} />;
  } else {
    const portalRole: 'admin' | 'petugas' | 'wali_kelas' =
      path === '/admin' ? 'admin' : path === '/petugas' ? 'petugas' : 'wali_kelas';

    const hasAccess =
      session &&
      ((portalRole === 'admin' && session.role === 'admin') ||
        (portalRole === 'petugas' && (session.role === 'admin' || session.role === 'petugas')) ||
        (portalRole === 'wali_kelas' && (session.role === 'admin' || session.role === 'wali_kelas')));

    view = !hasAccess ? (
      <AuthGate portalRole={portalRole} onNavigate={navigate} />
    ) : (
      <AppShell portalRole={portalRole} onNavigate={navigate} />
    );
  }

  return (
    <>
      <PageBackdrop />
      <div className="relative z-10 min-h-screen">{view}</div>
      <OfflineIndicator />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalProvider>
        <RouterContent />
      </PortalProvider>
    </ErrorBoundary>
  );
}
