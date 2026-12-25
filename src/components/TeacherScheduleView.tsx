import {
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api';
import { getTodayDateString } from '../shared/rules';
import { DAY_OF_WEEK_LABELS, SCHEDULE_OVERRIDE_TYPE_LABELS } from '../shared/schedules';
import type {
  PersonRecord,
  ScheduleOverrideEvent,
  ScheduleOverrideType,
  TeacherScheduleEntry,
} from '../shared/types';
import { usePortal } from './PortalContext';

export function TeacherScheduleView() {
  const { users, classes, publicSettings, toast } = usePortal();
  const [subTab, setSubTab] = useState<'weekly' | 'overrides'>('weekly');
  const [schedules, setSchedules] = useState<TeacherScheduleEntry[]>([]);
  const [overrides, setOverrides] = useState<ScheduleOverrideEvent[]>([]);
  const [teachers, setTeachers] = useState<PersonRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');

  const [schForm, setSchForm] = useState({
    teacherName: '',
    userId: '',
    personId: '',
    dayOfWeek: 1,
    startTime: '07:00',
    endTime: '08:30',
    className: '',
    subject: '',
  });

  const [ovForm, setOvForm] = useState({
    date: getTodayDateString(new Date(), publicSettings.timeZone),
    type: 'acara_khusus' as ScheduleOverrideType,
    title: '',
    startTime: '',
    endTime: '',
    classNamesText: '',
    note: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        schedules: TeacherScheduleEntry[];
        overrides: ScheduleOverrideEvent[];
        teachers: PersonRecord[];
      }>('/api/schedules');
      setSchedules(res.schedules ?? []);
      setOverrides(res.overrides ?? []);
      setTeachers(res.teachers ?? []);
    } catch (err) {
      toast((err as Error).message || 'Gagal memuat jadwal guru.', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectTeacher = (personId: string) => {
    const t = teachers.find((x) => x.id === personId);
    if (!t) return;
    const linkedUser = users.find((u) => u.personId === t.id || u.name.toLowerCase() === t.name.toLowerCase());
    setSchForm((prev) => ({
      ...prev,
      personId: t.id,
      userId: linkedUser?.id ?? '',
      teacherName: t.name,
      subject: prev.subject || t.subject || linkedUser?.subject || '',
    }));
  };

  const handleAddSchedule = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/schedules', {
        method: 'POST',
        body: JSON.stringify(schForm),
      });
      toast('Jadwal mengajar guru berhasil ditambahkan.', 'success');
      setSchForm((prev) => ({ ...prev, className: '', subject: '' }));
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menambah jadwal guru.', 'error');
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
      toast('Jadwal mengajar dihapus.', 'info');
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menghapus jadwal.', 'error');
    }
  };

  const handleAddOverride = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const classNames = ovForm.classNamesText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      await apiFetch('/api/schedule-overrides', {
        method: 'POST',
        body: JSON.stringify({
          date: ovForm.date,
          type: ovForm.type,
          title: ovForm.title,
          startTime: ovForm.startTime,
          endTime: ovForm.endTime,
          classNames,
          teacherIds: [],
          note: ovForm.note,
        }),
      });
      toast('Acara khusus / perubahan jadwal berhasil diterapkan seketika!', 'success');
      setOvForm((prev) => ({ ...prev, title: '', startTime: '', endTime: '', classNamesText: '', note: '' }));
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan acara khusus.', 'error');
    }
  };

  const handleDeleteOverride = async (id: string) => {
    try {
      await apiFetch(`/api/schedule-overrides/${id}`, { method: 'DELETE' });
      toast('Acara khusus dihapus.', 'info');
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menghapus acara khusus.', 'error');
    }
  };

  const filteredSchedules = schedules.filter((s) =>
    dayFilter === 'all' ? true : s.dayOfWeek === dayFilter
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            Jadwal Masuk Guru &amp; Acara Khusus Sekolah
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Atur hari &amp; jam wajib hadir masing-masing guru serta kelas yang boleh diabsen. Admin dapat menambahkan acara khusus atau mengubah jadwal sewaktu-waktu.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('weekly')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              subTab === 'weekly'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            Jadwal Mingguan ({schedules.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('overrides')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              subTab === 'overrides'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Acara Khusus ({overrides.length})
          </button>
        </div>
      </div>

      {/* Info Banner */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 flex items-start gap-2.5">
        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
        <p>
          <strong>Aturan Scan Otomatis:</strong> Guru mapel hanya bisa memindai QR siswa di <strong>kelas &amp; jam sesuai jadwal</strong> di bawah ini (tidak bisa mengabsen kelas lain di luar jadwal). Akun yang ditandai <strong>Petugas Khusus</strong> di menu Pengguna serta <strong>Admin</strong> tetap dapat mengabsen semua kelas kapan saja.
        </p>
      </div>

      {subTab === 'weekly' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleAddSchedule}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Pilih Guru
              </label>
              <select
                value={schForm.personId}
                onChange={(e) => handleSelectTeacher(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">-- Pilih Guru --</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Hari
              </label>
              <select
                value={schForm.dayOfWeek}
                onChange={(e) => setSchForm((p) => ({ ...p, dayOfWeek: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <option key={d} value={d}>
                    {DAY_OF_WEEK_LABELS[d]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Kelas yang Diabsen
              </label>
              <select
                value={schForm.className}
                onChange={(e) => setSchForm((p) => ({ ...p, className: e.target.value }))}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">-- Pilih Kelas --</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Mata Pelajaran
              </label>
              <input
                value={schForm.subject}
                onChange={(e) => setSchForm((p) => ({ ...p, subject: e.target.value }))}
                placeholder="Mis. Matematika"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Jam Mulai
              </label>
              <input
                type="time"
                value={schForm.startTime}
                onChange={(e) => setSchForm((p) => ({ ...p, startTime: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Jam Selesai
              </label>
              <input
                type="time"
                value={schForm.endTime}
                onChange={(e) => setSchForm((p) => ({ ...p, endTime: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                className="accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold w-full sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                Simpan Jadwal Guru
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 1, 2, 3, 4, 5, 6, 0] as const).map((d) => (
              <button
                key={String(d)}
                type="button"
                onClick={() => setDayFilter(d)}
                className={`rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                  dayFilter === d
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {d === 'all' ? 'Semua Hari' : DAY_OF_WEEK_LABELS[d]}
              </button>
            ))}
          </div>

          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Guru</th>
                    <th className="px-4 py-2.5">Hari</th>
                    <th className="px-4 py-2.5">Jam Mengajar</th>
                    <th className="px-4 py-2.5">Kelas</th>
                    <th className="px-4 py-2.5">Mapel</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Memuat jadwal mengajar...
                      </td>
                    </tr>
                  ) : filteredSchedules.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Belum ada jadwal mengajar guru yang terdaftar. Tambahkan menggunakan formulir di atas.
                      </td>
                    </tr>
                  ) : (
                    filteredSchedules.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                          {s.teacherName}
                        </td>
                        <td className="px-4 py-2.5">{DAY_OF_WEEK_LABELS[s.dayOfWeek]}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {s.startTime} – {s.endTime} WIB
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-700 dark:text-emerald-400">
                          {s.className}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                          {s.subject || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteSchedule(s.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <form
            onSubmit={handleAddOverride}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Tanggal Berlaku
              </label>
              <input
                type="date"
                required
                value={ovForm.date}
                onChange={(e) => setOvForm((p) => ({ ...p, date: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Jenis Perubahan / Acara
              </label>
              <select
                value={ovForm.type}
                onChange={(e) => setOvForm((p) => ({ ...p, type: e.target.value as ScheduleOverrideType }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {Object.entries(SCHEDULE_OVERRIDE_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Judul Acara / Keterangan Singkat
              </label>
              <input
                required
                value={ovForm.title}
                onChange={(e) => setOvForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Mis. Rapat Evaluasi / PHBI / Classmeeting"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Jam Mulai (opsional, kosong = seharian)
              </label>
              <input
                type="time"
                value={ovForm.startTime}
                onChange={(e) => setOvForm((p) => ({ ...p, startTime: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Jam Selesai (opsional)
              </label>
              <input
                type="time"
                value={ovForm.endTime}
                onChange={(e) => setOvForm((p) => ({ ...p, endTime: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Kelas Khusus (pisahkan koma, kosong = semua kelas)
              </label>
              <input
                value={ovForm.classNamesText}
                onChange={(e) => setOvForm((p) => ({ ...p, classNamesText: e.target.value }))}
                placeholder="Kosongkan untuk seluruh kelas"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-2">
              <input
                value={ovForm.note}
                onChange={(e) => setOvForm((p) => ({ ...p, note: e.target.value }))}
                placeholder="Catatan tambahan untuk guru & petugas (opsional)..."
                className="flex-1 min-w-[220px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
              >
                <CalendarPlus className="h-4 w-4" />
                Terapkan Acara Khusus
              </button>
            </div>
          </form>

          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Tanggal</th>
                    <th className="px-4 py-2.5">Jenis</th>
                    <th className="px-4 py-2.5">Judul Acara</th>
                    <th className="px-4 py-2.5">Waktu</th>
                    <th className="px-4 py-2.5">Cakupan Kelas</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overrides.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Belum ada acara khusus atau perubahan jadwal sementara.
                      </td>
                    </tr>
                  ) : (
                    overrides.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">{o.date}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            {SCHEDULE_OVERRIDE_TYPE_LABELS[o.type]}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                          {o.title}
                          {o.note && <span className="block text-[10px] font-normal text-slate-500">{o.note}</span>}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {o.startTime && o.endTime ? `${o.startTime}–${o.endTime}` : 'Seharian'}
                        </td>
                        <td className="px-4 py-2.5">
                          {o.classNames.length > 0 ? o.classNames.join(', ') : 'Semua Kelas'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDeleteOverride(o.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
