import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { usePortal } from './PortalContext';
import { PWAOfflineGuideModule } from './PWAOfflineGuideModule';

export function GuideView() {
  const { publicSettings, pendingQueueCount, flushOfflineQueue, toast } = usePortal();
  const [copied, setCopied] = useState<string | null>(null);

  const routes = [
    { path: '/', role: 'Portal Pemilih (3 Pintu Utama)', access: 'Khusus Admin untuk membagikan tautan: Admin Madrasah (tunggal), Portal Guru & Staf (3 portal), dan Orang Tua / Wali' },
    { path: '/admin', role: '1. Admin Madrasah (Tunggal)', access: 'Akses penuh: dashboard, scan QR, CRUD siswa/guru/tendik, izin, kartu/PDF, Excel/WA, pengguna, pengaturan' },
    { path: '/portal-guru', role: '2. Portal Guru & Staf (Hub 3 Portal)', access: 'Tautan khusus guru & staf tanpa akses ke portal Admin/Orang Tua. Berisi 3 pintu: Petugas, Absensi Mandiri Guru, dan Wali Kelas' },
    { path: '/petugas', role: '2a. Petugas / Guru Mapel', access: 'Scan QR ruang kelas (sesi Jam 1–2, 3–4, 5–6, 7–8), direktori siswa/guru/tendik, izin/sakit, cetak Kartu QR & Laporan PDF' },
    { path: '/guru', role: '2b. Absensi Mandiri Guru & Staf', access: 'Cukup buka link & pilih nama: absen 1× kedatangan saja (tanpa pulang), plus ajukan alasan terlambat, izin, atau sakit' },
    { path: '/wali-kelas', role: '2c. Wali Kelas / KTU & Kepsek', access: 'Rekap khusus kelas binaan (atau Guru & Staf TU untuk KTU/Kepsek), serta pengajuan tambah/ubah/hapus data yang disetujui Admin' },
    { path: '/orang-tua', role: '3. Orang Tua / Wali', access: 'Cek kehadiran anak dengan NISN + No. WA, ajukan izin/sakit, konseling BP-BK (X/XI/XII), dan kirim saran aplikasi' },
  ];

  const copyLink = async (p: string) => {
    const url = `${window.location.origin}${p}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(p);
      toast(`Tautan ${p} disalin.`, 'success');
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      toast(url, 'info');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Panduan Awal &amp; Alamat Portal
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Alur penggunaan resmi AbsensiQR Terpusat {publicSettings.schoolName}.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          1. Langkah Penyiapan Cepat
        </h3>
        <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <li>Buka menu <strong>Pengaturan</strong> untuk menyesuaikan identitas yayasan/madrasah, jam masuk/pulang, tema gelap/terang, warna aksen, dan unggah aset gambar (logo, kop surat, foto halaman awal, latar dasbor, latar kartu, tanda tangan kepala madrasah).</li>
          <li>Setiap unggahan gambar dan perubahan tema langsung tersimpan permanen secara atomik ke <span className="font-mono">data/settings.json</span> dan disiarkan otomatis ke seluruh perangkat yang terhubung melalui SSE.</li>
          <li>Gunakan menu <strong>Kalender Pendidikan</strong> untuk mengatur hari masuk efektif (standar MA Baitulhikmah: <strong>Sabtu–Kamis</strong>, Jumat libur) serta hari libur nasional/madrasah.</li>
          <li>Gunakan menu <strong>Kartu &amp; PDF</strong> untuk unggah foto kartu (langsung atau massal), mengunduh paket foto <strong>.zip</strong> rapi per kelas, serta mencetak laporan <strong>Harian, Mingguan, Bulanan, dan Per Orang</strong> (PDF &amp; Excel).</li>
          <li>Atur efek nada, jenis suara (Pria/Wanita), &amp; bahasa (Indonesia, English, Arab, Sunda) di <strong>Pengaturan → Suara QR</strong>, serta gaya tampilan di <strong>Pengaturan → Tampilan &amp; Gaya</strong>.</li>
          <li>Isi 3 nomor <strong>Guru BP-BK per Tingkat (X, XI, XII)</strong> di <strong>Pengaturan → Identitas &amp; Aset</strong> agar laporan orang tua otomatis menuju guru BP-BK yang tepat.</li>
          <li>Di menu <strong>Pengguna</strong>, username selalu tampil dan tombol <strong>Reset &amp; Lihat Sandi</strong> siap dipakai kapan saja jika petugas/wali kelas lupa sandi.</li>
          <li>Gunakan menu <strong>Excel &amp; Sheets</strong> untuk mengunduh workbook <strong>.xlsx</strong> (11 tab lengkap) atau mengimpor berkas <strong>.xlsx / .xls / .csv</strong>. Sinkronisasi Google Spreadsheet berjalan dalam mode <strong>baca &amp; tambah baris baru (append-only)</strong> sehingga isi lama dan pengaturan di Spreadsheet tidak pernah berubah atau tertimpa.</li>
          <li>Bagikan tautan portal sesuai peran masing-masing; token gateway WhatsApp dan token rahasia Apps Script disimpan aman di server dan tidak pernah disertakan dalam berkas ekspor JSON.</li>
          <li>Seluruh jam scan, penyimpanan Excel, laporan, pesan WA, dan sinkronisasi Google Spreadsheet dikunci otomatis ke <strong>WIB (Asia/Jakarta, UTC+7)</strong> agar waktu selalu seragam.</li>
          <li><strong>Wali Kelas</strong> hanya melihat data kelas binaannya sendiri dan dapat mengajukan <strong>tambah, ubah, atau hapus</strong> siswa melalui tab <strong>Persetujuan Data</strong>; setelah disetujui Admin, data utama dan Spreadsheet otomatis tersinkronisasi.</li>
          <li>Gunakan menu <strong>Saran &amp; Masukan</strong> (serta tab <strong>Saran App</strong> di Portal Orang Tua) untuk menampung penilaian bintang dan usulan perbaikan dari pengguna maupun orang tua.</li>
          <li>Gunakan tombol <strong>Cadangkan JSON</strong> secara berkala untuk menyimpan salinan konfigurasi sekolah ke perangkat Anda.</li>
        </ol>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            2. Alamat Portal Terpisah per Peran
          </h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {routes.map((r) => (
            <div key={r.path} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {r.role} · <span className="font-mono text-xs accent-text">{r.path}</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{r.access}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyLink(r.path)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {copied === r.path ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === r.path ? 'Tersalin' : 'Salin'}
              </button>
            </div>
          ))}
        </div>
      </section>

      <PWAOfflineGuideModule
        id="panduan-pwa-staff"
        variant="page"
        offlineQueueCount={pendingQueueCount}
        onFlushQueue={() => void flushOfflineQueue(true)}
        onToast={toast}
      />
    </div>
  );
}
