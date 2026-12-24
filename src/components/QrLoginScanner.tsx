import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, ImageUp, Keyboard, Loader2, QrCode } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from 'react';

interface QrLoginScannerProps {
  onDetected: (decodedText: string) => void;
  busy?: boolean;
  hint?: string;
  manualLabel?: string;
  manualPlaceholder?: string;
  manualButtonLabel?: string;
}

export function QrLoginScanner({
  onDetected,
  busy = false,
  hint = 'Arahkan Kartu Login QR ke kamera, unggah foto QR, atau tempel kode QR secara manual.',
  manualLabel = 'Atau tempel kode QR / scan dengan alat scanner',
  manualPlaceholder = 'Contoh: ABQRLOGIN:...',
  manualButtonLabel = 'Gunakan Kode',
}: QrLoginScannerProps) {
  const reactId = useId();
  const containerId = `qr-login-cam-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fileContainerId = `qr-login-file-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastEmitRef = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const busyRef = useRef(busy);
  const onDetectedRef = useRef(onDetected);

  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [scanningFile, setScanningFile] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
    } catch {
      // Ignore stop errors if camera stream already closed
    }
    try {
      instance.clear();
    } catch {
      // Ignore clear errors
    }
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  const emitDecoded = useCallback((decodedText: string) => {
    const cleaned = decodedText.trim();
    if (!cleaned || busyRef.current) return;
    const now = Date.now();
    if (lastEmitRef.current.value === cleaned && now - lastEmitRef.current.at < 2000) {
      return;
    }
    lastEmitRef.current = { value: cleaned, at: now };
    onDetectedRef.current(cleaned);
  }, []);

  const startCamera = async () => {
    setScannerError('');
    if (cameraActive || startingCamera) return;
    setStartingCamera(true);
    try {
      await stopCamera();
      const scanner = new Html5Qrcode(containerId, { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          emitDecoded(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch (err) {
      scannerRef.current = null;
      setCameraActive(false);
      const msg = (err as Error)?.message ?? String(err);
      if (/permission|denied|notallowed/i.test(msg)) {
        setScannerError(
          'Izin kamera ditolak oleh browser. Izinkan akses kamera atau gunakan tombol Unggah Foto QR.'
        );
      } else if (/notfound|no camera|requested device/i.test(msg)) {
        setScannerError(
          'Kamera tidak ditemukan pada perangkat ini. Silakan gunakan tombol Unggah Foto QR atau tempel kode.'
        );
      } else {
        setScannerError('Kamera tidak dapat dibuka saat ini. Gunakan Unggah Foto QR atau tempel kode manual.');
      }
    } finally {
      setStartingCamera(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScannerError('');
    setScanningFile(true);
    try {
      await stopCamera();
      const fileScanner = new Html5Qrcode(fileContainerId, { verbose: false });
      try {
        const decoded = await fileScanner.scanFile(file, false);
        emitDecoded(decoded);
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // Ignore cleanup errors
        }
      }
    } catch {
      setScannerError('Kode QR tidak terbaca dari gambar tersebut. Pastikan gambar jelas, terang, dan tidak terpotong.');
    } finally {
      setScanningFile(false);
    }
  };

  const handleManualSubmit = () => {
    const trimmed = manualCode.trim();
    if (!trimmed) {
      setScannerError('Masukkan atau tempel kode QR terlebih dahulu.');
      return;
    }
    setScannerError('');
    onDetectedRef.current(trimmed);
  };

  return (
    <div className="space-y-3.5">
      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{hint}</p>

      {/* Camera preview frame */}
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-950/95 dark:border-slate-700 min-h-[210px] flex items-center justify-center">
        <div
          id={containerId}
          className={`w-full ${cameraActive ? 'block' : 'hidden'}`}
        />
        {/* Hidden element solely for static image decoding */}
        <div id={fileContainerId} className="hidden" aria-hidden="true" />

        {!cameraActive && (
          <div className="flex flex-col items-center justify-center text-center px-6 py-8 space-y-2">
            <div className="h-12 w-12 rounded-2xl bg-teal-500/15 border border-teal-400/30 flex items-center justify-center text-teal-300">
              {startingCamera || scanningFile || busy ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <QrCode className="h-6 w-6" />
              )}
            </div>
            <p className="text-xs font-medium text-slate-200">
              {busy
                ? 'Memverifikasi kode QR...'
                : scanningFile
                  ? 'Membaca kode QR dari gambar...'
                  : startingCamera
                    ? 'Membuka kamera...'
                    : 'Kamera pemindai belum aktif'}
            </p>
            <p className="text-[11px] text-slate-400">
              Tekan <strong>Buka Kamera</strong> atau <strong>Unggah Foto QR</strong> di bawah.
            </p>
          </div>
        )}
      </div>

      {/* Action buttons */}
      <div className="grid grid-cols-2 gap-2">
        {cameraActive ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void stopCamera()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
          >
            <CameraOff className="h-4 w-4 shrink-0" />
            Tutup Kamera
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || startingCamera || scanningFile}
            onClick={() => void startCamera()}
            className="accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-semibold disabled:opacity-60"
          >
            <Camera className="h-4 w-4 shrink-0" />
            {startingCamera ? 'Membuka...' : 'Buka Kamera'}
          </button>
        )}

        <button
          type="button"
          disabled={busy || scanningFile || startingCamera}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ImageUp className="h-4 w-4 shrink-0" />
          {scanningFile ? 'Membaca...' : 'Unggah Foto QR'}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />
      </div>

      {scannerError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
        >
          {scannerError}
        </div>
      )}

      {/* Manual paste / USB scanner fallback */}
      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <label
          htmlFor={`manual-${containerId}`}
          className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400"
        >
          <Keyboard className="h-3.5 w-3.5 shrink-0" />
          {manualLabel}
        </label>
        <div className="flex gap-2">
          <input
            id={`manual-${containerId}`}
            type="text"
            value={manualCode}
            disabled={busy}
            onChange={(e) => setManualCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleManualSubmit();
              }
            }}
            placeholder={manualPlaceholder}
            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            disabled={busy || !manualCode.trim()}
            onClick={handleManualSubmit}
            className="shrink-0 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200"
          >
            {manualButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
