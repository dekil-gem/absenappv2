import { ArrowLeft, Eye, EyeOff, Hash, KeyRound, Lock, QrCode, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { isValidPinFormat, normalizePinInput } from '../shared/authCredentials';
import type { SessionInfo } from '../shared/types';
import { PinNumpad } from './PinNumpad';
import { usePortal } from './PortalContext';
import { QrLoginScanner } from './QrLoginScanner';
import { StaffPortalSwitcher } from './StaffPortalSwitcher';

const ROLE_META = {
  admin: {
    title: 'Masuk Portal Admin',
    subtitle: 'Kelola seluruh sistem absensi, pengguna, integrasi, dan pengaturan permanen.',
    defaultUser: 'admin',
  },
  petugas: {
    title: 'Masuk Portal Petugas / Guru Mapel',
    subtitle: 'Pemindaian QR kamera/manual, direktori siswa & guru, izin/sakit, serta laporan.',
    defaultUser: 'petugas',
  },
  wali_kelas: {
    title: 'Masuk Portal Wali Kelas / KTU & Kepsek',
    subtitle: 'Pantau rekap siswa kelas binaan atau kontrol kehadiran & izin Dewan Guru serta Staf TU.',
    defaultUser: 'walikelas',
  },
} as const;

type LoginMode = 'password' | 'pin' | 'qr';

export function AuthGate({
  portalRole,
  onNavigate,
}: {
  portalRole: 'admin' | 'petugas' | 'wali_kelas';
  onNavigate: (path: string) => void;
}) {
  const { publicSettings, needsAdminSetup, hasEnvAdminPasscode, applySession, toast } = usePortal();
  const meta = ROLE_META[portalRole];

  const [loginMode, setLoginMode] = useState<LoginMode>('password');
  const [username, setUsername] = useState<string>(meta.defaultUser);
  const [pinUsername, setPinUsername] = useState<string>(meta.defaultUser);
  const [pinValue, setPinValue] = useState('');
  const [name, setName] = useState('Administrator Utama');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupPin, setSetupPin] = useState('');
  const [createDemoStaff, setCreateDemoStaff] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const autoQrTriedRef = useRef(false);

  const isSetupMode = portalRole === 'admin' && needsAdminSetup;

  useEffect(() => {
    setUsername(meta.defaultUser);
    setPinUsername(meta.defaultUser);
    setError('');
  }, [meta.defaultUser]);

  const handleQrLogin = useCallback(
    async (rawQrPayload: string) => {
      const cleaned = rawQrPayload.trim();
      if (!cleaned) {
        setError('Kode QR login tidak boleh kosong.');
        return;
      }
      setError('');
      setSubmitting(true);
      try {
        const res = await apiFetch<{ session: SessionInfo; token: string }>('/api/auth/qr-login', {
          method: 'POST',
          body: JSON.stringify({ token: cleaned, role: portalRole }),
        });
        await applySession(res.session, res.token);
        toast(`Selamat datang, ${res.session.name}.`, 'success');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSubmitting(false);
      }
    },
    [applySession, portalRole, toast]
  );

  // Support optional ?qr=<token> direct login link (cleans URL bar immediately)
  useEffect(() => {
    if (isSetupMode || autoQrTriedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const qrParam = params.get('qr') ?? params.get('qrToken');
    if (!qrParam) return;
    autoQrTriedRef.current = true;
    params.delete('qr');
    params.delete('qrToken');
    const cleanQuery = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    setLoginMode('qr');
    void handleQrLogin(qrParam);
  }, [handleQrLogin, isSetupMode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (isSetupMode) {
      if (password.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
      const trimmedSetupPin = setupPin.trim();
      if (trimmedSetupPin && !isValidPinFormat(trimmedSetupPin)) {
        setError('PIN awal harus berupa 4–8 digit angka (atau kosongkan).');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch<{ session: SessionInfo; token: string }>('/api/auth/setup-admin', {
          method: 'POST',
          body: JSON.stringify({
            username,
            name,
            password,
            ...(trimmedSetupPin ? { pin: trimmedSetupPin } : {}),
            createDemoStaff,
          }),
        });
        await applySession(res.session, res.token);
        toast('Akun Admin utama berhasil dibuat dan dikunci aman di server.', 'success');
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!username.trim() || !password) {
      setError('Username dan kata sandi wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ session: SessionInfo; token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password, role: portalRole }),
      });
      await applySession(res.session, res.token);
      toast(`Selamat datang, ${res.session.name}.`, 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePinSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    const cleanPin = normalizePinInput(pinValue);
    if (!isValidPinFormat(cleanPin)) {
      setError('PIN harus berupa 4–8 digit angka.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ session: SessionInfo; token: string }>('/api/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({
          username: pinUsername.trim(),
          pin: cleanPin,
          role: portalRole,
        }),
      });
      setPinValue('');
      await applySession(res.session, res.token);
      toast(`Selamat datang, ${res.session.name}.`, 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        {portalRole === 'admin' ? (
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Portal Pemilih
          </button>
        ) : (
          <StaffPortalSwitcher
            currentPath={portalRole === 'petugas' ? '/petugas' : '/wali-kelas'}
            onNavigate={onNavigate}
            variant="compact"
          />
        )}

        <div className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-6 sm:p-7 shadow-lg dark:border-slate-800/90 dark:bg-slate-900/92 space-y-5">
          <div className="flex items-center gap-3.5">
            {publicSettings.assets.logoUrl ? (
              <img
                src={publicSettings.assets.logoUrl}
                alt={`Logo ${publicSettings.schoolName}`}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-xl object-contain p-0.5 border border-slate-200 dark:border-slate-700 bg-white shrink-0"
              />
            ) : (
              <div className="h-12 w-12 rounded-xl accent-bg flex items-center justify-center shrink-0">
                <ShieldCheck className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                {publicSettings.schoolName}
              </p>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white leading-tight">
                {isSetupMode ? 'Penyiapan Admin Pertama' : meta.title}
              </h1>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {isSetupMode
              ? 'Buat kata sandi Admin utama untuk mengaktifkan sistem. Kata sandi & PIN di-hash aman di server dan penyiapan ini otomatis terkunci setelah selesai.'
              : meta.subtitle}
          </p>

          {!isSetupMode && needsAdminSetup && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              Akun Admin belum disiapkan. Silakan hubungi Administrator Madrasah terlebih dahulu.
            </div>
          )}

          {portalRole === 'admin' && hasEnvAdminPasscode && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300 flex items-center gap-2">
              <Lock className="h-4 w-4 shrink-0 accent-text" />
              <span>Kata sandi Admin dikelola melalui konfigurasi lingkungan server.</span>
            </div>
          )}

          {!isSetupMode && (
            <div
              className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"
              role="tablist"
              aria-label="Pilih metode masuk"
            >
              {(
                [
                  { id: 'password', label: 'Kata Sandi', Icon: KeyRound },
                  { id: 'pin', label: 'PIN', Icon: Hash },
                  { id: 'qr', label: 'Scan QR', Icon: QrCode },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = loginMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setLoginMode(id);
                      setError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-all whitespace-nowrap ${
                      active
                        ? 'bg-white text-teal-800 shadow-sm dark:bg-slate-900 dark:text-teal-300'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isSetupMode || loginMode === 'password' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="auth-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="Masukkan username"
                />
              </div>

              {isSetupMode && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Nama Lengkap Admin
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {isSetupMode ? 'Buat Kata Sandi (min. 6 karakter)' : 'Kata Sandi'}
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {isSetupMode && (
                <>
                  <div>
                    <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Konfirmasi Kata Sandi
                    </label>
                    <input
                      id="auth-confirm"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      placeholder="Ulangi kata sandi"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-setup-pin" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      PIN Login Cepat (4–8 digit angka, opsional)
                    </label>
                    <input
                      id="auth-setup-pin"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={8}
                      value={setupPin}
                      onChange={(e) => setSetupPin(normalizePinInput(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      placeholder="Contoh: 246810 (bisa diatur nanti)"
                    />
                  </div>
                  <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={createDemoStaff}
                      onChange={(e) => setCreateDemoStaff(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      Sekaligus buat akun awal <strong className="font-mono">petugas</strong> dan <strong className="font-mono">walikelas</strong> (X IPA 1) dengan kata sandi yang sama. Dapat ditambah atau diubah kapan saja di menu Pengguna.
                    </span>
                  </label>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full accent-bg rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {submitting
                  ? 'Memproses...'
                  : isSetupMode
                    ? 'Aktifkan Admin & Masuk'
                    : 'Masuk ke Portal'}
              </button>
            </form>
          ) : loginMode === 'pin' ? (
            <form onSubmit={handlePinSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-pin-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Username (opsional jika PIN unik)
                  </label>
                  {pinUsername && (
                    <button
                      type="button"
                      onClick={() => setPinUsername('')}
                      className="text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
                <input
                  id="auth-pin-username"
                  type="text"
                  autoComplete="username"
                  value={pinUsername}
                  onChange={(e) => setPinUsername(e.target.value)}
                  placeholder="Biarkan kosong jika memakai PIN unik"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <PinNumpad
                id="auth-pin"
                value={pinValue}
                onChange={setPinValue}
                disabled={submitting}
                onSubmit={() => void handlePinSubmit()}
              />

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || pinValue.length < 4}
                className="w-full accent-bg rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {submitting ? 'Memverifikasi PIN...' : 'Masuk dengan PIN'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <QrLoginScanner
                busy={submitting}
                onDetected={(decoded) => void handleQrLogin(decoded)}
                hint="Pindai Kartu Login QR yang diberikan oleh Admin. Kartu absensi siswa/guru tidak dapat digunakan untuk masuk."
                manualLabel="Atau tempel kode QR Login / scan dengan alat scanner"
                manualPlaceholder="ABQRLOGIN:..."
                manualButtonLabel="Masuk"
              />

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-200"
                >
                  {error}
                </div>
              )}
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          {publicSettings.schoolName} · Sesi terenkripsi HttpOnly di server
        </p>
      </div>
    </div>
  );
}
