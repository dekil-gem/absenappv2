import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  FIREBASE_RUNTIME_ADMIN_EMAIL,
  fetchCloudSummary,
  formatFriendlyFirestoreError,
  pullSchoolSettingsFromFirestore,
  signInWithGoogle,
  signOutFirebase,
  subscribeFirebaseAuth,
  syncAttendanceSnapshotsToFirestore,
  syncSchoolSettingsToFirestore,
  testConnection,
  writeCloudAuditLog,
  type CloudSummary,
} from '../lib/firebase';
import type { ClientSettings } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { usePortal } from './PortalContext';

function GoogleGIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function CloudSyncCard() {
  const { staffSettings, attendance, setStaffSettingsLocal, toast } = usePortal();
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState<'' | 'login' | 'push' | 'pull' | 'status' | 'logout'>('');
  const [summary, setSummary] = useState<CloudSummary | null>(null);
  const [cloudError, setCloudError] = useState('');
  const [confirmPull, setConfirmPull] = useState(false);

  const loadSummary = useCallback(async (user: User) => {
    setBusy('status');
    setCloudError('');
    try {
      const next = await fetchCloudSummary(user);
      setSummary(next);
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setBusy('');
    }
  }, []);

  useEffect(() => {
    void testConnection();
    const unsub = subscribeFirebaseAuth((user) => {
      setFbUser(user);
      setAuthReady(true);
      setCloudError('');
      if (user) {
        void loadSummary(user);
      } else {
        setSummary(null);
      }
    });
    return unsub;
  }, [loadSummary]);

  const handleGoogleSignIn = async () => {
    setBusy('login');
    setCloudError('');
    try {
      await signInWithGoogle();
      toast('Berhasil masuk ke akun Google untuk sinkron Firestore.', 'success');
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setBusy('');
    }
  };

  const handleGoogleSignOut = async () => {
    setBusy('logout');
    setCloudError('');
    try {
      await signOutFirebase();
      toast('Keluar dari akun Google cloud sync.', 'info');
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setBusy('');
    }
  };

  const handlePushToCloud = async () => {
    if (!staffSettings || !fbUser) return;
    setBusy('push');
    setCloudError('');
    try {
      await syncSchoolSettingsToFirestore(staffSettings);
      const count = await syncAttendanceSnapshotsToFirestore(attendance);
      await writeCloudAuditLog(
        'backup_cloud',
        `Pengaturan sekolah & ${count} ringkasan absensi dicadangkan.`
      );
      toast(
        `Berhasil mencadangkan pengaturan & ${count} ringkasan absensi ke Firestore (tanpa token WA/no. HP).`,
        'success'
      );
      await loadSummary(fbUser);
    } catch (err) {
      const msg = formatFriendlyFirestoreError(err);
      setCloudError(msg);
      toast(msg, 'error');
    } finally {
      setBusy('');
    }
  };

  const handlePullFromCloud = async () => {
    setConfirmPull(false);
    if (!fbUser) return;
    setBusy('pull');
    setCloudError('');
    try {
      const cloud = await pullSchoolSettingsFromFirestore();
      if (!cloud) {
        toast('Belum ada pengaturan sekolah tersimpan di Firestore.', 'info');
        return;
      }
      const res = await apiFetch<{ settings: ClientSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          foundationName: cloud.foundationName,
          schoolName: cloud.schoolName,
          schoolAddress: cloud.schoolAddress,
          npsn: cloud.npsn,
          nsm: cloud.nsm,
          schoolEmail: cloud.schoolEmail,
          academicYear: cloud.academicYear,
          principalName: cloud.principalName,
          principalNip: cloud.principalNip,
          counselorName: cloud.counselorName,
          checkInStart: cloud.checkInStart,
          checkInLate: cloud.checkInLate,
          checkOutStart: cloud.checkOutStart,
          themeMode: cloud.themeMode,
          uiStyle: cloud.uiStyle,
          accentColor: cloud.accentColor,
          tableDensity: cloud.tableDensity,
          uiScale: cloud.uiScale,
          qrSoundEnabled: cloud.qrSoundEnabled,
          qrVoiceEnabled: cloud.qrVoiceEnabled,
          qrVoiceGender: cloud.qrVoiceGender,
          qrVoiceLanguage: cloud.qrVoiceLanguage,
          qrVoiceName: cloud.qrVoiceName,
          qrVoicePitch: cloud.qrVoicePitch,
          syncIntervalSec: cloud.syncIntervalSec,
        }),
      });
      setStaffSettingsLocal(res.settings);
      toast(
        'Pengaturan dari Firestore diterapkan ke server lokal. Token WA & aset lokal tetap terjaga.',
        'success'
      );
    } catch (err) {
      const msg = formatFriendlyFirestoreError(err);
      setCloudError(msg);
      toast(msg, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Cloud className="h-5 w-5 accent-text shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Cadangan Cloud Firestore (Opsional)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sinkronkan identitas sekolah, jadwal, tema, dan ringkasan absensi (maks. 20 catatan terbaru) ke Firestore. Token WA, kata sandi, dan nomor telepon orang tua tidak pernah dikirim ke cloud.
            </p>
          </div>
        </div>
      </div>

      {cloudError && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{cloudError}</span>
        </div>
      )}

      {!authReady ? (
        <p className="text-xs text-slate-500">Memeriksa status autentikasi cloud...</p>
      ) : !fbUser ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Masuk dengan akun Google admin terverifikasi (<span className="font-semibold">{FIREBASE_RUNTIME_ADMIN_EMAIL}</span>) untuk mencadangkan atau memulihkan pengaturan cloud. Penyimpanan lokal atomik tetap berjalan otomatis.
          </p>
          <button
            type="button"
            disabled={busy === 'login'}
            onClick={() => void handleGoogleSignIn()}
            className="inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <GoogleGIcon />
            {busy === 'login' ? 'Membuka Google...' : 'Sign in with Google'}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                  {fbUser.email || fbUser.displayName}
                </p>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {summary
                  ? `Peran cloud: ${summary.isCloudAdmin ? 'Admin Cloud' : 'Anggota (baca saja)'} · Ringkasan tersimpan: ${summary.snapshotCount} · ${
                      summary.settingsUpdatedAt
                        ? `Terakhir sinkron: ${new Date(summary.settingsUpdatedAt).toLocaleString('id-ID')}`
                        : 'Belum ada pengaturan cloud'
                    }`
                  : 'Memuat ringkasan cloud...'}
              </p>
              {summary?.lastAuditText && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Log terakhir: {summary.lastAuditText}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => void loadSummary(fbUser)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy === 'status' ? 'animate-spin' : ''}`} />
                Segarkan
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => void handleGoogleSignOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar Akun Google
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busy !== '' || !staffSettings}
              onClick={() => void handlePushToCloud()}
              className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <CloudUpload className="h-4 w-4" />
              {busy === 'push' ? 'Mencadangkan...' : 'Cadangkan ke Firestore'}
            </button>
            <button
              type="button"
              disabled={busy !== '' || !summary?.hasSettings}
              onClick={() => setConfirmPull(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 disabled:opacity-60"
            >
              <CloudDownload className="h-4 w-4" />
              {busy === 'pull' ? 'Memuat...' : 'Muat dari Firestore'}
            </button>
          </div>
          {summary && !summary.isCloudAdmin && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Akun Google ini bukan admin cloud utama (<span className="font-semibold">{FIREBASE_RUNTIME_ADMIN_EMAIL}</span>). Anda hanya dapat membaca data sesuai aturan keamanan Firestore. Silakan keluar dan masuk menggunakan akun admin untuk mencadangkan perubahan.
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmPull}
        title="Muat Pengaturan dari Firestore?"
        message="Identitas sekolah, jadwal absensi, mode tema, warna aksen, skala tampilan, kepadatan tabel, dan pengaturan suara QR akan diperbarui dari cadangan Firestore. Token WhatsApp server, no. HP BK, dan aset gambar lokal tetap terjaga."
        confirmLabel="Ya, Terapkan"
        danger={false}
        onConfirm={() => void handlePullFromCloud()}
        onCancel={() => setConfirmPull(false)}
      />
    </section>
  );
}
