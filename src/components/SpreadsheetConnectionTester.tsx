import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  PlugZap,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '../lib/api';
import type { ClientSettings, SheetsSyncMode } from '../shared/types';
import { usePortal } from './PortalContext';

interface ConnectionTestState {
  ok: boolean;
  latencyMs?: number;
  spreadsheetName?: string;
  spreadsheetUrl?: string;
  sheetNames?: string[];
  scriptVersion?: string;
  latestScriptVersion?: string;
  isLegacyScript?: boolean;
  readOnlyScript?: boolean;
  scheduleTabPresent?: boolean;
  message: string;
  hint?: string;
}

interface SpreadsheetConnectionTesterProps {
  defaultOpenGuide?: boolean;
}

export function SpreadsheetConnectionTester({
  defaultOpenGuide = false,
}: SpreadsheetConnectionTesterProps) {
  const { staffSettings, setStaffSettingsLocal, session, toast } = usePortal();
  const isAdmin = session?.role === 'admin';

  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionTestState | null>(null);
  const [guideOpen, setGuideOpen] = useState(defaultOpenGuide);
  const [scriptMode, setScriptMode] = useState<SheetsSyncMode>('append_only');
  const [loadingScript, setLoadingScript] = useState(false);
  const [scriptCode, setScriptCode] = useState('');
  const [manifestJson, setManifestJson] = useState('');
  const [scriptVersion, setScriptVersion] = useState('');
  const [copiedKey, setCopiedKey] = useState<'code' | 'manifest' | null>(null);

  if (!isAdmin) return null;

  const webhookConfigured = Boolean(staffSettings?.appsScriptWebhookUrl?.trim());
  const savedReadOnly = (staffSettings?.sheetsSyncMode ?? 'read_only') === 'read_only';

  const loadScriptBundle = async (mode: SheetsSyncMode) => {
    setLoadingScript(true);
    try {
      const res = await apiFetch<{
        code: string;
        manifestJson?: string;
        scriptVersion?: string;
      }>(`/api/sheets/apps-script-code?mode=${encodeURIComponent(mode)}&protectFormat=true`);
      setScriptCode(res.code);
      if (res.manifestJson) setManifestJson(res.manifestJson);
      if (res.scriptVersion) setScriptVersion(res.scriptVersion);
    } catch (err) {
      toast((err as Error).message || 'Gagal memuat kode Apps Script.', 'error');
    } finally {
      setLoadingScript(false);
    }
  };

  const handleToggleGuide = async () => {
    const next = !guideOpen;
    setGuideOpen(next);
    if (next && !scriptCode) {
      await loadScriptBundle(scriptMode);
    }
  };

  const handleChangeScriptMode = async (mode: SheetsSyncMode) => {
    setScriptMode(mode);
    await loadScriptBundle(mode);
  };

  const handleRunTest = async () => {
    const url = (staffSettings?.appsScriptWebhookUrl ?? '').trim();
    if (!url) {
      setResult({
        ok: false,
        message: 'URL Web App Google Apps Script belum diisi.',
        hint: 'Buka menu Excel & Sheets lalu tempel URL deployment berakhiran /exec terlebih dahulu.',
      });
      toast('URL Web App Apps Script belum diisi.', 'error');
      return;
    }
    setTesting(true);
    try {
      const res = await apiFetch<ConnectionTestState & { settings?: ClientSettings }>(
        '/api/sheets/test',
        {
          method: 'POST',
          body: JSON.stringify({ url, saveUrl: false }),
        }
      );
      setResult(res);
      if (res.settings) setStaffSettingsLocal(res.settings);
      if (res.isLegacyScript || !res.ok) {
        setGuideOpen(true);
        if (!scriptCode) void loadScriptBundle(scriptMode);
      }
      toast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      const msg = (err as Error).message || 'Gagal menguji koneksi Spreadsheet.';
      setResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleCopy = async (kind: 'code' | 'manifest', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(kind);
      toast(
        kind === 'code'
          ? 'Code.gs terbaru disalin ke papan klip.'
          : 'Manifest appsscript.json (izin Drive & Sheets) disalin.',
        'success'
      );
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast('Gagal menyalin otomatis. Silakan blok teks lalu tekan Ctrl+C.', 'error');
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <PlugZap className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <div className="text-xs">
            <h3 className="font-semibold text-slate-900 dark:text-white">
              Uji Koneksi Google Spreadsheet &amp; Panduan Izin Apps Script
            </h3>
            <p className="text-slate-500 dark:text-slate-400 mt-0.5">
              Periksa keaktifan deployment <span className="font-mono">/exec</span>, versi skrip, keberadaan tabel <span className="font-mono">Jadwal_Guru</span>, serta izin <span className="font-mono">DriveApp.createFolder</span>.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {staffSettings?.sheetsSpreadsheetUrl && (
            <a
              href={staffSettings.sheetsSpreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka Spreadsheet
            </a>
          )}
          <button
            type="button"
            disabled={testing || !webhookConfigured}
            onClick={() => void handleRunTest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200"
          >
            <PlugZap className={`h-3.5 w-3.5 ${testing ? 'animate-pulse' : ''}`} />
            {testing ? 'Menguji...' : 'Uji Koneksi & Cek Izin'}
          </button>
          <button
            type="button"
            onClick={() => void handleToggleGuide()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <Code2 className="h-3.5 w-3.5" />
            Panduan Izin
            {guideOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {result && (
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            <div
              className={`rounded-lg border p-2.5 flex items-start gap-2 ${
                result.ok
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              {result.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">1. Deployment /exec</p>
                <p className="text-[11px] opacity-90 truncate">
                  {result.ok
                    ? `Aktif · ${result.spreadsheetName ?? 'Spreadsheet'} (${result.latencyMs ?? 0} ms)`
                    : 'Gagal terhubung'}
                </p>
              </div>
            </div>

            <div
              className={`rounded-lg border p-2.5 flex items-start gap-2 ${
                result.ok && !result.isLegacyScript
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
              }`}
            >
              {result.ok && !result.isLegacyScript ? (
                <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">2. Versi Code.gs &amp; Izin Drive</p>
                <p className="text-[11px] opacity-90">
                  {result.ok
                    ? result.isLegacyScript
                      ? `Versi lama (${result.scriptVersion || 'lama'}) — perlu perbarui ke ${result.latestScriptVersion}`
                      : `Terbaru (${result.scriptVersion})`
                    : 'Belum dapat diperiksa'}
                </p>
              </div>
            </div>

            <div
              className={`rounded-lg border p-2.5 flex items-start gap-2 ${
                result.scheduleTabPresent
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200'
              }`}
            >
              {result.scheduleTabPresent ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-500" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">3. Tabel Jadwal_Guru</p>
                <p className="text-[11px] opacity-90">
                  {result.scheduleTabPresent
                    ? 'Sudah ada di Spreadsheet'
                    : savedReadOnly
                      ? 'Belum ada (mode aplikasi masih Read-Only)'
                      : 'Belum ada — klik "Kirim ke Spreadsheet"'}
                </p>
              </div>
            </div>
          </div>

          {result.hint && (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <strong>Saran:</strong> {result.hint}
            </p>
          )}
        </div>
      )}

      {guideOpen && (
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3 text-xs">
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200 space-y-1.5">
            <p className="font-semibold">
              Langkah Mengatasi Error Izin &ldquo;DriveApp.createFolder&rdquo; &amp; Menambah Tab Jadwal Guru:
            </p>
            <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed">
              <li>
                Buka Google Spreadsheet → menu <strong>Ekstensi → Apps Script</strong>.
              </li>
              <li>
                Di pengaturan proyek, aktifkan <strong>Tampilkan file manifes &ldquo;appsscript.json&rdquo;</strong>, lalu ganti isinya dengan JSON manifes di bawah agar izin <strong>Google Sheets</strong> dan <strong>Google Drive</strong> aktif.
              </li>
              <li>
                Pilih mode <strong>Append-Only</strong> di bawah (aman, hanya menambah tab baru &amp; baris baru tanpa menimpa data lama), lalu tempel <strong>Code.gs</strong> terbaru.
              </li>
              <li>
                Pilih fungsi <span className="font-mono font-semibold">otorisasiIzinDriveDanSheets</span> di bilah atas editor lalu klik <strong>Jalankan (Run)</strong> satu kali dan setujui semua izin Google.
              </li>
              <li>
                Klik <strong>Deploy → Kelola deployment → ikon pensil (Edit) → Versi baru → Deploy</strong>.
              </li>
              <li>
                Jika ingin aplikasi mengirim tab <span className="font-mono">Jadwal_Guru</span>, <span className="font-mono">Mata_Pelajaran</span>, dan <span className="font-mono">Acara_Khusus</span>, ubah mode koneksi di menu <strong>Excel &amp; Sheets</strong> menjadi <strong>Append-Only</strong> lalu klik <strong>Kirim ke Spreadsheet</strong>.
              </li>
            </ol>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => void handleChangeScriptMode('append_only')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  scriptMode === 'append_only'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Code.gs Append-Only (Bisa Tambah Jadwal)
              </button>
              <button
                type="button"
                onClick={() => void handleChangeScriptMode('read_only')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                  scriptMode === 'read_only'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Code.gs Read-Only (Hanya Baca)
              </button>
            </div>
            {scriptVersion && (
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Versi: {scriptVersion}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingScript || !manifestJson}
              onClick={() => void handleCopy('manifest', manifestJson)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {copiedKey === 'manifest' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Salin appsscript.json (Izin Drive &amp; Sheets)
            </button>
            <button
              type="button"
              disabled={loadingScript || !scriptCode}
              onClick={() => void handleCopy('code', scriptCode)}
              className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              {copiedKey === 'code' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {loadingScript
                ? 'Memuat skrip...'
                : `Salin Code.gs (${scriptMode === 'read_only' ? 'Read-Only' : 'Append-Only'})`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
