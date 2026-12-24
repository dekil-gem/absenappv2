import {
  FileText,
  GraduationCap,
  ImagePlus,
  LayoutTemplate,
  RotateCcw,
  Save,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getCardPreset } from '../lib/cardPresets';
import { generateQrDataUrl } from '../lib/qr';
import { readFileAsDataUrl } from '../lib/api';
import {
  DEFAULT_CARD_BG_CLASSIC_URL,
  DEFAULT_CARD_BG_NAVY_URL,
  DEFAULT_CARD_BG_URL,
  createDefaultCardDesigns,
  sanitizeCardDesigns,
} from '../shared/rules';
import type {
  CardDesigns,
  CardLayoutVariant,
  CardRoleDesign,
  CardTheme,
  ClientSettings,
  PersonRecord,
} from '../shared/types';
import { QrCardBack, QrCardFront } from './QrCardFace';

type CardRoleTab = 'siswa' | 'guru';
type StudioSubTab = 'layout' | 'front' | 'back';

const CARD_BG_PRESETS: Array<{
  id: string;
  label: string;
  url: string;
  recommendedTheme: CardTheme;
}> = [
  { id: 'emerald_gold', label: 'Zamrud Emas', url: DEFAULT_CARD_BG_URL, recommendedTheme: 'emerald_gold' },
  { id: 'navy_gold', label: 'Navy Emas', url: DEFAULT_CARD_BG_NAVY_URL, recommendedTheme: 'navy_gold' },
  { id: 'classic', label: 'Klasik', url: DEFAULT_CARD_BG_CLASSIC_URL, recommendedTheme: 'classic_accent' },
];

const CARD_THEME_OPTIONS: Array<{ id: CardTheme; label: string; swatch: string }> = [
  { id: 'emerald_gold', label: 'Zamrud Emas', swatch: 'linear-gradient(135deg, #053e30 0%, #0f766e 100%)' },
  { id: 'navy_gold', label: 'Navy Emas', swatch: 'linear-gradient(135deg, #0b1f33 0%, #0d5c6b 100%)' },
  { id: 'classic_accent', label: 'Ikuti Aksen', swatch: 'linear-gradient(135deg, var(--accent-color) 0%, #0f172a 120%)' },
];

const LAYOUT_OPTIONS: Array<{ id: CardLayoutVariant; label: string; desc: string }> = [
  {
    id: 'stacked_wide',
    label: 'Rapi Lebar',
    desc: 'Nama lengkap membentang lebar di bawah (tidak terpotong)',
  },
  {
    id: 'side_by_side',
    label: 'Klasik Seimbang',
    desc: 'Foto kiri · Identitas rapi tengah · QR kanan',
  },
  {
    id: 'qr_focus',
    label: 'Fokus Scan QR',
    desc: 'Kode QR ekstra besar di kanan untuk scan cepat',
  },
];

const PREVIEW_SISWA: PersonRecord = {
  id: 'preview-siswa',
  type: 'siswa',
  code: '0098765432',
  name: 'Muhammad Fajar Sidik Pratama',
  gender: 'L',
  className: 'XI IPA 1',
  phone: '081234567890',
  parentName: 'H. Ahmad Sidik',
  homeroomTeacher: 'Ust. Cecep Maulana, S.Pd.',
  photoUrl: '',
  qrValue: 'MABH-S-0098765432',
  active: true,
  createdAt: '',
  updatedAt: '',
};

const PREVIEW_GURU: PersonRecord = {
  id: 'preview-guru',
  type: 'guru',
  code: '198605122011011003',
  name: 'Dr. Hj. Siti Rahmawati, M.Pd.',
  gender: 'P',
  className: 'Dewan Guru',
  subject: 'Matematika',
  phone: '081395001101',
  photoUrl: '',
  qrValue: 'MABH-G-198605122011011003',
  active: true,
  createdAt: '',
  updatedAt: '',
};

interface CardDesignStudioProps {
  form: ClientSettings;
  saving: boolean;
  onSaveDesigns: (nextDesigns: CardDesigns, label: string) => Promise<void>;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export function CardDesignStudio({
  form,
  saving,
  onSaveDesigns,
  onNotify,
}: CardDesignStudioProps) {
  const [roleTab, setRoleTab] = useState<CardRoleTab>('siswa');
  const [subTab, setSubTab] = useState<StudioSubTab>('layout');
  const [previewMode, setPreviewMode] = useState<'ktp' | 'id_vertical'>('ktp');
  const [draft, setDraft] = useState<CardDesigns>(() => sanitizeCardDesigns(form.cardDesigns));
  const [rulesText, setRulesText] = useState<Record<CardRoleTab, string>>(() => {
    const clean = sanitizeCardDesigns(form.cardDesigns);
    return {
      siswa: clean.siswa.rules.join('\n'),
      guru: clean.guru.rules.join('\n'),
    };
  });
  const [dirty, setDirty] = useState(false);
  const [previewQrSiswa, setPreviewQrSiswa] = useState('');
  const [previewQrGuru, setPreviewQrGuru] = useState('');

  useEffect(() => {
    if (!dirty) {
      const clean = sanitizeCardDesigns(form.cardDesigns);
      setDraft(clean);
      setRulesText({
        siswa: clean.siswa.rules.join('\n'),
        guru: clean.guru.rules.join('\n'),
      });
    }
  }, [form.cardDesigns, dirty]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      generateQrDataUrl(PREVIEW_SISWA.qrValue, 220),
      generateQrDataUrl(PREVIEW_GURU.qrValue, 220),
    ]).then(([sUrl, gUrl]) => {
      if (!active) return;
      setPreviewQrSiswa(sUrl);
      setPreviewQrGuru(gUrl);
    });
    return () => {
      active = false;
    };
  }, []);

  const currentDesign = draft[roleTab];
  const previewPerson = roleTab === 'siswa' ? PREVIEW_SISWA : PREVIEW_GURU;
  const previewQr = roleTab === 'siswa' ? previewQrSiswa : previewQrGuru;
  const previewPreset = getCardPreset(previewMode);

  const patchCurrent = (patch: Partial<CardRoleDesign>) => {
    setDirty(true);
    setDraft((prev) => ({
      ...prev,
      [roleTab]: { ...prev[roleTab], ...patch },
    }));
  };

  const handleSave = async () => {
    const cleanSiswaRules = rulesText.siswa
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    const cleanGuruRules = rulesText.guru
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);

    const payload: CardDesigns = {
      siswa: {
        ...draft.siswa,
        rules: cleanSiswaRules.length > 0 ? cleanSiswaRules : createDefaultCardDesigns().siswa.rules,
      },
      guru: {
        ...draft.guru,
        rules: cleanGuruRules.length > 0 ? cleanGuruRules : createDefaultCardDesigns().guru.rules,
      },
    };
    await onSaveDesigns(payload, `Desain Kartu ${roleTab === 'siswa' ? 'Siswa' : 'Guru & Tendik'}`);
    setDirty(false);
  };

  const handleResetRole = async () => {
    const defaults = createDefaultCardDesigns();
    const next: CardDesigns = {
      ...draft,
      [roleTab]: defaults[roleTab],
    };
    setDraft(next);
    setRulesText((prev) => ({
      ...prev,
      [roleTab]: defaults[roleTab].rules.join('\n'),
    }));
    setDirty(false);
    await onSaveDesigns(next, `Reset Desain Kartu ${roleTab === 'siswa' ? 'Siswa' : 'Guru & Tendik'}`);
  };

  const handleCustomBgUpload = async (file: File) => {
    if (file.size > 3 * 1024 * 1024) {
      onNotify('Ukuran file latar kartu maksimal 3 MB.', 'error');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const next: CardDesigns = {
        ...draft,
        [roleTab]: { ...draft[roleTab], bgUrl: dataUrl },
      };
      setDraft(next);
      await onSaveDesigns(next, `Latar Kartu ${roleTab === 'siswa' ? 'Siswa' : 'Guru & Tendik'}`);
      setDirty(false);
    } catch (err) {
      onNotify((err as Error).message || 'Gagal membaca file gambar.', 'error');
    }
  };

  const liveDesignForPreview: CardRoleDesign = {
    ...currentDesign,
    rules: rulesText[roleTab]
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6),
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 accent-text" />
            Studio Latar &amp; Desain Kartu QR (Siswa vs Guru Terpisah)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Atur tampilan, tata letak, dan isi depan–belakang secara terpisah untuk Siswa dan Guru / Tendik. Tersimpan permanen ke server &amp; Google Sheets.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetRole()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset {roleTab === 'siswa' ? 'Siswa' : 'Guru'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Menyimpan...' : dirty ? 'Simpan Perubahan Kartu*' : 'Simpan Desain Kartu'}
          </button>
        </div>
      </div>

      {/* Role Switcher: Siswa vs Guru/Tendik */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 gap-1">
          <button
            type="button"
            onClick={() => setRoleTab('siswa')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              roleTab === 'siswa'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5" />
            Kartu Siswa
          </button>
          <button
            type="button"
            onClick={() => setRoleTab('guru')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              roleTab === 'guru'
                ? 'bg-slate-900 text-white shadow-sm dark:bg-sky-700'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Kartu Guru &amp; Tendik
          </button>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] bg-slate-50 dark:bg-slate-950">
          {([
            { id: 'layout', label: 'Tampilan & Letak', icon: LayoutTemplate },
            { id: 'front', label: 'Isi Depan', icon: FileText },
            { id: 'back', label: 'Isi Belakang', icon: FileText },
          ] as Array<{ id: StudioSubTab; label: string; icon: typeof LayoutTemplate }>).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3 w-3" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Controls Column */}
        <div className="xl:col-span-5 space-y-4">
          {subTab === 'layout' && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    1. Latar Kartu ({roleTab === 'siswa' ? 'Siswa' : 'Guru & Tendik'})
                  </p>
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold accent-text cursor-pointer hover:underline">
                    <ImagePlus className="h-3 w-3" />
                    Unggah Sendiri
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleCustomBgUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {CARD_BG_PRESETS.map((preset) => {
                    const selected = currentDesign.bgUrl === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          patchCurrent({
                            bgUrl: preset.url,
                            theme: preset.recommendedTheme,
                          })
                        }
                        className={`rounded-lg border p-1.5 text-left transition-all ${
                          selected
                            ? 'accent-border ring-2 ring-emerald-600/25 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-800'
                        }`}
                      >
                        <div className="aspect-[16/10] w-full rounded overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 mb-1">
                          <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                        </div>
                        <p className="text-[10px] font-bold text-slate-900 dark:text-white leading-tight truncate">
                          {preset.label}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  2. Warna Header &amp; Bingkai
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {CARD_THEME_OPTIONS.map((opt) => {
                    const active = currentDesign.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchCurrent({ theme: opt.id })}
                        className={`flex flex-col items-center gap-1 rounded-lg border p-2 text-center transition-all ${
                          active
                            ? 'accent-border accent-soft-bg'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950'
                        }`}
                      >
                        <span
                          className="h-5 w-full rounded border border-white/40"
                          style={{ background: opt.swatch }}
                        />
                        <span className="text-[10px] font-bold leading-tight">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  3. Tata Letak Isi Kartu (Horizontal / KTP)
                </p>
                <div className="space-y-1.5">
                  {LAYOUT_OPTIONS.map((opt) => {
                    const active = currentDesign.layout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => patchCurrent({ layout: opt.id })}
                        className={`w-full text-left rounded-lg border px-3 py-2 transition-all ${
                          active
                            ? 'accent-border accent-soft-bg'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950'
                        }`}
                      >
                        <p className={`text-xs font-bold ${active ? 'accent-text' : 'text-slate-900 dark:text-white'}`}>
                          {opt.label}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Perataan Kartu Vertikal
                  </p>
                  <div className="inline-flex w-full rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                    {(['center', 'left'] as const).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => patchCurrent({ portraitAlign: a })}
                        className={`flex-1 py-1 rounded-md font-medium ${
                          currentDesign.portraitAlign === a
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-white'
                            : 'text-slate-500'
                        }`}
                      >
                        {a === 'center' ? 'Tengah' : 'Kiri'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Kepekatan Latar</span>
                    <span className="font-mono font-bold accent-text">{currentDesign.bgOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={currentDesign.bgOpacity}
                    onChange={(e) => patchCurrent({ bgOpacity: Number(e.target.value) })}
                    className="w-full accent-teal-700"
                  />
                </div>
              </div>
            </>
          )}

          {subTab === 'front' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-[11px] font-semibold mb-1">Judul Sisi Depan</label>
                  <input
                    value={currentDesign.cardTitle}
                    onChange={(e) => patchCurrent({ cardTitle: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Label Badge</label>
                  <input
                    value={currentDesign.badgeLabel}
                    onChange={(e) => patchCurrent({ badgeLabel: e.target.value.toUpperCase() })}
                    maxLength={16}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold uppercase dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">Motto / Keterangan Singkat (Opsional)</label>
                <input
                  value={currentDesign.motto}
                  onChange={(e) => patchCurrent({ motto: e.target.value })}
                  placeholder="Contoh: Disiplin · Cerdas · Berakhlakul Karimah"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Teks Footer Kustom (Kosongkan untuk NPSN · NSM · Email otomatis)
                </label>
                <input
                  value={currentDesign.footerText}
                  onChange={(e) => patchCurrent({ footerText: e.target.value })}
                  placeholder="Otomatis dari Identitas Madrasah"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Pilih Baris yang Ditampilkan di Sisi Depan:
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {([
                    ['showPhoto', 'Tampilkan Foto'],
                    ['showCode', roleTab === 'siswa' ? 'Tampilkan NISN' : 'Tampilkan NIP/ID'],
                    ['showClass', roleTab === 'siswa' ? 'Tampilkan Kelas' : 'Tampilkan Unit'],
                    ['showSubject', 'Tampilkan Mapel'],
                    ['showGender', 'Jenis Kelamin'],
                    ['showAcademicYear', 'Tahun Ajaran'],
                    ['showFooter', 'Pita Footer Bawah'],
                  ] as Array<[keyof CardRoleDesign, string]>).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={Boolean(currentDesign[key])}
                        onChange={(e) => patchCurrent({ [key]: e.target.checked } as Partial<CardRoleDesign>)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {subTab === 'back' && (
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Judul Header Belakang</label>
                <input
                  value={currentDesign.backTitle}
                  onChange={(e) => patchCurrent({ backTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">
                  Daftar Tata Tertib (1 baris = 1 poin, maks. 6 baris)
                </label>
                <textarea
                  rows={4}
                  value={rulesText[roleTab]}
                  onChange={(e) => {
                    setDirty(true);
                    setRulesText((prev) => ({ ...prev, [roleTab]: e.target.value }));
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">Keterangan Pengembalian Kartu</label>
                <input
                  value={currentDesign.returnNote}
                  onChange={(e) => patchCurrent({ returnNote: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">Label Jabatan Penandatangan</label>
                <input
                  value={currentDesign.signatureTitle}
                  onChange={(e) => patchCurrent({ signatureTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Bagian yang Ditampilkan di Sisi Belakang:
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {([
                    ['showAddress', 'Alamat Madrasah'],
                    ['showSchedule', 'Jam Masuk & Pulang'],
                    ['showHomeroom', 'Nama Wali Kelas'],
                    ['showSignature', 'TTD & Stempel'],
                    ['showPrincipalNip', 'Tampilkan NIP Kepsek'],
                  ] as Array<[keyof CardRoleDesign, string]>).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={Boolean(currentDesign[key])}
                        onChange={(e) => patchCurrent({ [key]: e.target.checked } as Partial<CardRoleDesign>)}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Side-by-Side Preview */}
        <div className="xl:col-span-7 rounded-xl border border-slate-200 bg-slate-100/80 dark:border-slate-800 dark:bg-slate-950/60 p-4 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Pratinjau Kartu {roleTab === 'siswa' ? 'Siswa' : 'Guru & Tendik'}
              </p>
              <p className="text-[10px] text-slate-500">
                Kepala Madrasah: <strong>{form.principalName}</strong>
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPreviewMode('ktp')}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  previewMode === 'ktp'
                    ? 'accent-soft-bg accent-text font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                KTP / Horizontal
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('id_vertical')}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  previewMode === 'id_vertical'
                    ? 'accent-soft-bg accent-text font-semibold'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ID Vertikal
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 overflow-x-auto py-3">
            <div className="flex flex-col items-center gap-1.5">
              <QrCardFront
                person={previewPerson}
                settings={form}
                preset={previewPreset}
                cardBg={liveDesignForPreview.bgUrl}
                overrideDesign={liveDesignForPreview}
                qrDataUrl={previewQr}
                showCutGuide={false}
                showSlotGuide={previewPreset.defaultHasSlot}
              />
              <span className="text-[10px] font-semibold text-slate-500">Sisi Depan</span>
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <QrCardBack
                person={previewPerson}
                settings={form}
                preset={previewPreset}
                cardBg={liveDesignForPreview.bgUrl}
                overrideDesign={liveDesignForPreview}
                showCutGuide={false}
                showSlotGuide={previewPreset.defaultHasSlot}
              />
              <span className="text-[10px] font-semibold text-slate-500">Sisi Belakang</span>
            </div>
          </div>

          <p className="text-[10px] text-slate-500 dark:text-slate-400 text-center">
            {dirty
              ? 'Perubahan sedang dipratinjau — klik "Simpan Perubahan Kartu*" agar tersimpan permanen.'
              : 'Seluruh perubahan kartu tersimpan permanen untuk cetak A4, portal petugas, dan Google Sheets.'}
          </p>
        </div>
      </div>
    </section>
  );
}
