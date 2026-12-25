import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiFetch, setMemoryToken } from '../lib/api';
import {
  enqueueOfflineAction,
  isNetworkOrServerUnavailable,
  loadOfflineSnapshot,
  readLocalUiScale,
  readOfflineQueue,
  removeOfflineQueueItem,
  requestPersistentBrowserStorage,
  saveOfflineSnapshot,
  writeLocalUiScale,
} from '../lib/offlineCache';
import {
  createDefaultSettings,
  formatClockTime,
  sanitizeSettingsForPublic,
  sanitizeUiScale,
  setActiveTimeZone,
} from '../shared/rules';
import { resolveEffectiveThemeMode, sanitizeHHmm, sanitizeThemeScheduleMode } from '../shared/schedules';
import {
  ACCENT_PRESETS,
  type AttendanceRecord,
  type AuthStatusResponse,
  type ClientSettings,
  type ClientUser,
  type DataChangeRequest,
  type FeedbackEntry,
  type FinanceInquiry,
  type LeaveRequest,
  type PersonRecord,
  type PublicSettings,
  type SessionInfo,
  type SseEventMessage,
  type WaLogEntry,
} from '../shared/types';
import { ToastContainer, type ToastItem } from './Toast';

interface PortalContextValue {
  loadingAuth: boolean;
  session: SessionInfo | null;
  needsAdminSetup: boolean;
  hasEnvAdminPasscode: boolean;
  publicSettings: PublicSettings;
  staffSettings: ClientSettings | null;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  waLogs: WaLogEntry[];
  users: ClientUser[];
  feedback: FeedbackEntry[];
  financeInquiries: FinanceInquiry[];
  changeRequests: DataChangeRequest[];
  classes: string[];
  lastExcelSyncAt: string;
  sseConnected: boolean;
  syncing: boolean;
  lastSyncedAt: string;
  uiScale: number;
  setUiScale: (next: number) => void;
  isOfflineFallback: boolean;
  pendingQueueCount: number;
  queueOfflineScan: (payload: {
    code: string;
    method: 'QR Kamera' | 'Input Manual' | 'Simulasi';
    sessionSlot: string;
    subject: string;
    label: string;
  }) => Promise<number>;
  flushOfflineQueue: (showToast?: boolean) => Promise<number>;
  toast: (message: string, type?: ToastItem['type']) => void;
  refreshAuth: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  manualSync: (showToast?: boolean) => Promise<void>;
  applySession: (session: SessionInfo, token?: string) => Promise<void>;
  logout: () => Promise<void>;
  setStaffSettingsLocal: (settings: ClientSettings) => void;
  setPublicSettingsLocal: (settings: PublicSettings) => void;
  dataRevision: number;
}

const PortalContext = createContext<PortalContextValue | null>(null);

function readSystemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function applyThemeToDocument(
  settings: Pick<
    PublicSettings,
    'themeMode' | 'themeScheduleMode' | 'themeDayStart' | 'themeNightStart' | 'timeZone' | 'accentColor' | 'uiStyle'
  >,
  uiScale: number,
  systemPrefersDark = readSystemPrefersDark()
) {
  const root = document.documentElement;
  const effectiveMode = resolveEffectiveThemeMode({
    themeMode: settings.themeMode,
    themeScheduleMode: settings.themeScheduleMode,
    themeDayStart: settings.themeDayStart,
    themeNightStart: settings.themeNightStart,
    timeZone: settings.timeZone,
    systemPrefersDark,
  });
  if (effectiveMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.dataset.uiStyle = settings.uiStyle ?? 'modern';
  const preset = ACCENT_PRESETS[settings.accentColor] ?? ACCENT_PRESETS.emerald;
  root.style.setProperty('--accent-color', preset.hex);
  root.style.setProperty('--accent-hover', preset.hover);
  root.style.setProperty('--accent-soft', preset.soft);
  root.style.setProperty('--accent-soft-dark', preset.softDark);
  root.style.setProperty('--ui-scale', String(sanitizeUiScale(uiScale)));
}

const APPEARANCE_CACHE_KEY = 'absensiqr_appearance_cache_v1';

function readCachedAppearance(): Partial<
  Pick<
    PublicSettings,
    'themeMode' | 'themeScheduleMode' | 'themeDayStart' | 'themeNightStart' | 'accentColor' | 'uiStyle' | 'tableDensity' | 'uiScale'
  >
> {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<
      Pick<
        PublicSettings,
        'themeMode' | 'themeScheduleMode' | 'themeDayStart' | 'themeNightStart' | 'accentColor' | 'uiStyle' | 'tableDensity' | 'uiScale'
      >
    > = {};
    if (parsed.themeMode === 'light' || parsed.themeMode === 'dark') out.themeMode = parsed.themeMode;
    if (parsed.themeScheduleMode === 'manual' || parsed.themeScheduleMode === 'system' || parsed.themeScheduleMode === 'schedule') {
      out.themeScheduleMode = sanitizeThemeScheduleMode(parsed.themeScheduleMode);
    }
    if (typeof parsed.themeDayStart === 'string') out.themeDayStart = sanitizeHHmm(parsed.themeDayStart, '06:00');
    if (typeof parsed.themeNightStart === 'string') out.themeNightStart = sanitizeHHmm(parsed.themeNightStart, '18:00');
    if (
      parsed.uiStyle === 'classic' ||
      parsed.uiStyle === 'modern' ||
      parsed.uiStyle === 'soft' ||
      parsed.uiStyle === 'ultra'
    ) {
      out.uiStyle = parsed.uiStyle;
    }
    if (typeof parsed.accentColor === 'string' && parsed.accentColor in ACCENT_PRESETS) {
      out.accentColor = parsed.accentColor as PublicSettings['accentColor'];
    }
    if (
      parsed.tableDensity === 'compact' ||
      parsed.tableDensity === 'normal' ||
      parsed.tableDensity === 'comfortable'
    ) {
      out.tableDensity = parsed.tableDensity;
    }
    if (parsed.uiScale !== undefined) {
      out.uiScale = sanitizeUiScale(parsed.uiScale);
    }
    return out;
  } catch {
    return {};
  }
}

function writeCachedAppearance(
  s: Pick<
    PublicSettings,
    'themeMode' | 'themeScheduleMode' | 'themeDayStart' | 'themeNightStart' | 'accentColor' | 'uiStyle' | 'tableDensity' | 'uiScale'
  >
): void {
  try {
    window.localStorage.setItem(
      APPEARANCE_CACHE_KEY,
      JSON.stringify({
        themeMode: s.themeMode,
        themeScheduleMode: sanitizeThemeScheduleMode(s.themeScheduleMode),
        themeDayStart: sanitizeHHmm(s.themeDayStart, '06:00'),
        themeNightStart: sanitizeHHmm(s.themeNightStart, '18:00'),
        accentColor: s.accentColor,
        uiStyle: s.uiStyle ?? 'modern',
        tableDensity: s.tableDensity,
        uiScale: sanitizeUiScale(s.uiScale),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function PortalProvider({ children }: { children: ReactNode }) {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [hasEnvAdminPasscode, setHasEnvAdminPasscode] = useState(false);
  const [publicSettings, setPublicSettings] = useState<PublicSettings>(() => ({
    ...sanitizeSettingsForPublic(createDefaultSettings()),
    ...readCachedAppearance(),
  }));
  const [staffSettings, setStaffSettings] = useState<ClientSettings | null>(null);
  const [people, setPeople] = useState<PersonRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [waLogs, setWaLogs] = useState<WaLogEntry[]>([]);
  const [users, setUsers] = useState<ClientUser[]>([]);
  const [feedback, setFeedback] = useState<FeedbackEntry[]>([]);
  const [financeInquiries, setFinanceInquiries] = useState<FinanceInquiry[]>([]);
  const [changeRequests, setChangeRequests] = useState<DataChangeRequest[]>([]);
  const [classes, setClasses] = useState<string[]>(['X IPA 1', 'XI IPS 1', 'XII IPA 1']);
  const [lastExcelSyncAt, setLastExcelSyncAt] = useState('');
  const [sseConnected, setSseConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [uiScaleState, setUiScaleState] = useState<number>(() => {
    const local = readLocalUiScale();
    if (local !== null) return local;
    const cached = readCachedAppearance();
    return sanitizeUiScale(cached.uiScale);
  });
  const [dataRevision, setDataRevision] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const sessionRef = useRef<SessionInfo | null>(null);
  sessionRef.current = session;
  const flushingRef = useRef(false);

  const toast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const setUiScale = useCallback((next: number) => {
    const safe = sanitizeUiScale(next);
    setUiScaleState(safe);
    writeLocalUiScale(safe);
    document.documentElement.style.setProperty('--ui-scale', String(safe));
  }, []);

  // Hydrate immediately from IndexedDB snapshot so saved data/settings appear even before server responds
  useEffect(() => {
    let active = true;
    void (async () => {
      void requestPersistentBrowserStorage();
      const [snapshot, queue] = await Promise.all([
        loadOfflineSnapshot(),
        readOfflineQueue(),
      ]);
      if (!active) return;
      setPendingQueueCount(queue.length);
      if (!snapshot) return;
      if (snapshot.publicSettings) {
        setPublicSettings((prev) =>
          snapshot.publicSettings!.version >= prev.version ? snapshot.publicSettings! : prev
        );
      }
      if (snapshot.people && snapshot.people.length > 0) {
        setPeople((prev) => (prev.length === 0 ? snapshot.people! : prev));
      }
      if (snapshot.attendance && snapshot.attendance.length > 0) {
        setAttendance((prev) => (prev.length === 0 ? snapshot.attendance! : prev));
      }
      if (snapshot.leaves && snapshot.leaves.length > 0) {
        setLeaves((prev) => (prev.length === 0 ? snapshot.leaves! : prev));
      }
      if (snapshot.financeInquiries && snapshot.financeInquiries.length > 0) {
        setFinanceInquiries((prev) => (prev.length === 0 ? snapshot.financeInquiries! : prev));
      }
      if (snapshot.changeRequests && snapshot.changeRequests.length > 0) {
        setChangeRequests((prev) => (prev.length === 0 ? snapshot.changeRequests! : prev));
      }
      if (snapshot.classes && snapshot.classes.length > 0) {
        setClasses((prev) => (prev.length <= 3 ? snapshot.classes! : prev));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const active = staffSettings ?? publicSettings;
    setActiveTimeZone(active.timeZone);
    const syncTheme = () => {
      applyThemeToDocument(active, uiScaleState, readSystemPrefersDark());
    };
    syncTheme();
    writeCachedAppearance(active);

    const scheduleMode = sanitizeThemeScheduleMode(active.themeScheduleMode);
    let media: MediaQueryList | null = null;
    const onMediaChange = () => syncTheme();
    if (scheduleMode === 'system' && typeof window.matchMedia === 'function') {
      media = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onMediaChange);
      } else {
        media.addListener(onMediaChange);
      }
    }

    const timer =
      scheduleMode === 'schedule' ? window.setInterval(syncTheme, 60_000) : undefined;

    return () => {
      if (media) {
        if (typeof media.removeEventListener === 'function') {
          media.removeEventListener('change', onMediaChange);
        } else {
          media.removeListener(onMediaChange);
        }
      }
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [publicSettings, staffSettings, uiScaleState]);

  const refreshBootstrap = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || current.role === 'orang_tua') return;
    try {
      const data = await apiFetch<{
        session: SessionInfo;
        settings: ClientSettings;
        people: PersonRecord[];
        attendance: AttendanceRecord[];
        leaves: LeaveRequest[];
        waLogs: WaLogEntry[];
        users: ClientUser[];
        feedback?: FeedbackEntry[];
        financeInquiries?: FinanceInquiry[];
        changeRequests?: DataChangeRequest[];
        classes: string[];
        lastExcelSyncAt: string;
      }>('/api/bootstrap');
      setIsOfflineFallback(false);
      setActiveTimeZone(data.settings.timeZone);
      setStaffSettings(data.settings);
      setPublicSettings(data.settings);
      if (readLocalUiScale() === null && data.settings.uiScale) {
        setUiScaleState(sanitizeUiScale(data.settings.uiScale));
      }
      setPeople(data.people);
      setAttendance(data.attendance);
      setLeaves(data.leaves);
      setWaLogs(data.waLogs);
      setUsers(data.users);
      setFeedback(Array.isArray(data.feedback) ? data.feedback : []);
      setFinanceInquiries(Array.isArray(data.financeInquiries) ? data.financeInquiries : []);
      setChangeRequests(Array.isArray(data.changeRequests) ? data.changeRequests : []);
      setClasses(data.classes);
      setLastExcelSyncAt(data.lastExcelSyncAt);
      setLastSyncedAt(formatClockTime(new Date(), data.settings.timeZone));
      setDataRevision((v) => v + 1);

      // Save non-secret operational snapshot for offline resilience
      void saveOfflineSnapshot({
        savedAt: new Date().toISOString(),
        publicSettings: sanitizeSettingsForPublic(data.settings as unknown as Parameters<typeof sanitizeSettingsForPublic>[0]),
        staffSettings: data.settings,
        people: data.people,
        attendance: data.attendance,
        leaves: data.leaves,
        waLogs: data.waLogs,
        users: data.users,
        feedback: Array.isArray(data.feedback) ? data.feedback : [],
        financeInquiries: Array.isArray(data.financeInquiries) ? data.financeInquiries : [],
        changeRequests: Array.isArray(data.changeRequests) ? data.changeRequests : [],
        classes: data.classes,
        lastExcelSyncAt: data.lastExcelSyncAt,
      });
    } catch (err) {
      const e = err as { status?: number };
      if (e.status === 401) {
        setSession(null);
        setMemoryToken(null);
      } else if (isNetworkOrServerUnavailable(err)) {
        setIsOfflineFallback(true);
      }
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setIsOfflineFallback(false);
      setSession(data.session);
      setNeedsAdminSetup(data.needsAdminSetup);
      setHasEnvAdminPasscode(data.hasEnvAdminPasscode);
      setActiveTimeZone(data.publicSettings.timeZone);
      setPublicSettings(data.publicSettings);
      if (readLocalUiScale() === null && data.publicSettings.uiScale) {
        setUiScaleState(sanitizeUiScale(data.publicSettings.uiScale));
      }
      setLastSyncedAt(formatClockTime(new Date(), data.publicSettings.timeZone));
      void saveOfflineSnapshot({
        savedAt: new Date().toISOString(),
        publicSettings: data.publicSettings,
      });
      if (data.session && data.session.role !== 'orang_tua') {
        sessionRef.current = data.session;
        await refreshBootstrap();
      }
    } catch (err) {
      if (isNetworkOrServerUnavailable(err)) {
        setIsOfflineFallback(true);
      }
    } finally {
      setLoadingAuth(false);
    }
  }, [refreshBootstrap]);

  const queueOfflineScan = useCallback(
    async (payload: {
      code: string;
      method: 'QR Kamera' | 'Input Manual' | 'Simulasi';
      sessionSlot: string;
      subject: string;
      label: string;
    }) => {
      const count = await enqueueOfflineAction({
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        kind: 'scan',
        createdAt: new Date().toISOString(),
        payload: {
          code: payload.code,
          method: payload.method,
          sessionSlot: payload.sessionSlot,
          subject: payload.subject,
        },
        label: payload.label,
      });
      setPendingQueueCount(count);
      setIsOfflineFallback(true);
      return count;
    },
    []
  );

  const flushOfflineQueue = useCallback(
    async (showToast = false) => {
      if (flushingRef.current) return 0;
      const current = sessionRef.current;
      if (!current || current.role === 'orang_tua') return 0;
      const queue = await readOfflineQueue();
      if (queue.length === 0) {
        setPendingQueueCount(0);
        return 0;
      }

      flushingRef.current = true;
      let sent = 0;
      try {
        for (const item of queue) {
          try {
            if (item.kind === 'scan') {
              await apiFetch('/api/attendance/scan', {
                method: 'POST',
                body: JSON.stringify({
                  ...item.payload,
                  clientTimestamp: item.createdAt,
                }),
              });
            } else if (item.kind === 'manual_attendance') {
              await apiFetch('/api/attendance/manual', {
                method: 'POST',
                body: JSON.stringify(item.payload),
              });
            } else if (item.kind === 'leave') {
              await apiFetch('/api/leaves', {
                method: 'POST',
                body: JSON.stringify(item.payload),
              });
            }
            const remaining = await removeOfflineQueueItem(item.id);
            setPendingQueueCount(remaining);
            sent++;
          } catch (err) {
            if (isNetworkOrServerUnavailable(err)) {
              setIsOfflineFallback(true);
              break; // stop flushing until server is back
            }
            // Drop permanently invalid item so queue doesn't stall
            const remaining = await removeOfflineQueueItem(item.id);
            setPendingQueueCount(remaining);
          }
        }
        if (sent > 0) {
          setIsOfflineFallback(false);
          await refreshBootstrap();
          if (showToast) {
            toast(`${sent} data antrian offline berhasil disinkronkan ke server.`, 'success');
          }
        }
      } finally {
        flushingRef.current = false;
      }
      return sent;
    },
    [refreshBootstrap, toast]
  );

  const lastAutoSyncMsRef = useRef<number>(0);

  const manualSync = useCallback(
    async (showToast = true) => {
      setSyncing(true);
      try {
        const pubRes = await apiFetch<{ settings: PublicSettings }>('/api/public/settings');
        setIsOfflineFallback(false);
        setActiveTimeZone(pubRes.settings.timeZone);
        setPublicSettings(pubRes.settings);
        if (sessionRef.current && sessionRef.current.role !== 'orang_tua') {
          await flushOfflineQueue(showToast);
          await refreshBootstrap();
        }
        const nowStr = formatClockTime(new Date(), pubRes.settings.timeZone);
        setLastSyncedAt(nowStr);
        lastAutoSyncMsRef.current = Date.now();
        if (showToast) {
          toast(`Sinkronisasi selesai pukul ${nowStr}.`, 'success');
        }
      } catch (err) {
        if (isNetworkOrServerUnavailable(err)) {
          setIsOfflineFallback(true);
        }
        if (showToast) {
          toast(
            isNetworkOrServerUnavailable(err)
              ? 'Server belum merespons — mode cadangan lokal aktif. Data scan tetap aman di antrian.'
              : (err as Error).message || 'Gagal menyinkronkan data.',
            isNetworkOrServerUnavailable(err) ? 'info' : 'error'
          );
        }
      } finally {
        setSyncing(false);
      }
    },
    [flushOfflineQueue, refreshBootstrap, toast]
  );

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  // Semi-automatic sync & offline queue flush when returning online or focusing window
  useEffect(() => {
    const onOnline = () => {
      void flushOfflineQueue(true);
      void manualSync(false);
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastAutoSyncMsRef.current < 4000) return;
      lastAutoSyncMsRef.current = now;
      void manualSync(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [flushOfflineQueue, manualSync]);

  const applySession = useCallback(
    async (nextSession: SessionInfo, token?: string) => {
      if (token) setMemoryToken(token);
      setSession(nextSession);
      setNeedsAdminSetup(false);
      sessionRef.current = nextSession;
      if (nextSession.role !== 'orang_tua') {
        await refreshBootstrap();
        await flushOfflineQueue(true);
      }
      setDataRevision((v) => v + 1);
    },
    [refreshBootstrap, flushOfflineQueue]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setMemoryToken(null);
    setSession(null);
    setStaffSettings(null);
    setPeople([]);
    setAttendance([]);
    setLeaves([]);
    setWaLogs([]);
    setUsers([]);
    setFeedback([]);
    setFinanceInquiries([]);
    setChangeRequests([]);
    await refreshAuth();
  }, [refreshAuth]);

  // Live SSE real-time sync stream (reconnects cleanly when session role changes)
  const sessionKey = session ? `${session.role}:${session.userId}` : 'guest';
  useEffect(() => {
    const es = new EventSource('/api/events', { withCredentials: true });

    es.onopen = () => {
      setSseConnected(true);
      setIsOfflineFallback(false);
      void flushOfflineQueue(false);
    };

    es.onerror = () => {
      setSseConnected(false);
    };

    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as SseEventMessage;
        setSseConnected(true);
        setIsOfflineFallback(false);
        setLastSyncedAt(formatClockTime(new Date()));

        if (msg.type === 'connected') {
          const payload = msg.payload as { publicSettings?: PublicSettings } | undefined;
          if (payload?.publicSettings) {
            setPublicSettings(payload.publicSettings);
          }
          return;
        }

        if (msg.type === 'sync_heartbeat') {
          const payload = msg.payload as { version?: number; publicSettings?: PublicSettings } | undefined;
          if (payload?.publicSettings) {
            setPublicSettings((prev) =>
              payload.publicSettings!.version >= prev.version ? payload.publicSettings! : prev
            );
            setStaffSettings((prev) => {
              if (!prev) return prev;
              if ((payload.version ?? 0) > prev.version) {
                void refreshBootstrap();
              }
              return prev;
            });
          }
          return;
        }

        if (msg.type === 'public_settings_updated') {
          const pub = msg.payload as PublicSettings;
          if (pub) setPublicSettings(pub);
          return;
        }

        if (msg.type === 'settings_updated') {
          const next = msg.payload as ClientSettings;
          if (next) {
            setStaffSettings(next);
            setPublicSettings(next);
          }
          return;
        }

        if (
          msg.type === 'attendance_updated' ||
          msg.type === 'people_updated' ||
          msg.type === 'leaves_updated' ||
          msg.type === 'wa_logged' ||
          msg.type === 'users_updated' ||
          msg.type === 'feedback_updated' ||
          msg.type === 'finance_updated' ||
          msg.type === 'change_requests_updated' ||
          msg.type === 'data_reset'
        ) {
          setDataRevision((v) => v + 1);
          if (sessionRef.current && sessionRef.current.role !== 'orang_tua') {
            void refreshBootstrap();
          }
        }
      } catch {
        // ignore malformed frame
      }
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [sessionKey, refreshBootstrap, flushOfflineQueue]);

  // Periodic master settings safety poll (keeps devices in sync even if proxy buffers SSE)
  useEffect(() => {
    const intervalMs = Math.max(10, publicSettings.syncIntervalSec || 15) * 1000;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch<{ settings: PublicSettings }>('/api/public/settings');
        setIsOfflineFallback(false);
        setPublicSettings((prev) => {
          if (res.settings.version > prev.version || res.settings.updatedAt !== prev.updatedAt) {
            if (sessionRef.current && sessionRef.current.role !== 'orang_tua') {
              void refreshBootstrap();
            }
            return res.settings;
          }
          return prev;
        });
        if (sessionRef.current && sessionRef.current.role !== 'orang_tua') {
          void flushOfflineQueue(false);
        }
      } catch (err) {
        if (isNetworkOrServerUnavailable(err)) {
          setIsOfflineFallback(true);
        }
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [publicSettings.syncIntervalSec, refreshBootstrap, flushOfflineQueue]);

  return (
    <PortalContext.Provider
      value={{
        loadingAuth,
        session,
        needsAdminSetup,
        hasEnvAdminPasscode,
        publicSettings,
        staffSettings,
        people,
        attendance,
        leaves,
        waLogs,
        users,
        feedback,
        financeInquiries,
        changeRequests,
        classes,
        lastExcelSyncAt,
        sseConnected,
        syncing,
        lastSyncedAt,
        uiScale: uiScaleState,
        setUiScale,
        isOfflineFallback,
        pendingQueueCount,
        queueOfflineScan,
        flushOfflineQueue,
        toast,
        refreshAuth,
        refreshBootstrap,
        manualSync,
        applySession,
        logout,
        setStaffSettingsLocal: (s) => {
          setStaffSettings(s);
          setPublicSettings(s);
        },
        setPublicSettingsLocal: setPublicSettings,
        dataRevision,
      }}
    >
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </PortalContext.Provider>
  );
}

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
