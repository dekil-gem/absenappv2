import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Filter,
  Layers,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiDownloadFile, apiFetch, readFileAsDataUrl } from '../lib/api';
import { getTodayDateString } from '../shared/rules';
import {
  buildMadrasahDailyGroups,
  buildSubjectSummaryRows,
  DAY_OF_WEEK_LABELS,
  filterTeacherSchedules,
  formatActiveDaysSummary,
  SCHEDULE_OVERRIDE_TYPE_LABELS,
  SCHEDULE_WEEK_DAY_ORDER,
} from '../shared/schedules';
import type {
  PersonRecord,
  ScheduleOverrideEvent,
  ScheduleOverrideType,
  TeacherScheduleEntry,
} from '../shared/types';
import { usePortal } from './PortalContext';
import { SpreadsheetConnectionTester } from './SpreadsheetConnectionTester';

interface ImportSummary {
  mode: 'merge' | 'replace';
  sheetRead: string;
  added: number;
  updated: number;
  skipped: number;
  errors: string[];
  totalSchedules: number;
}

type PrintMode = 'daily_grouped' | 'by_day' | 'mapel_summary';
type WeeklyLayout = 'daily_summary' | 'grouped' | 'table';
type PrintOrientation = 'portrait' | 'landscape';

export function TeacherScheduleView() {
  const { users, classes, publicSettings, staffSettings, session, toast } = usePortal();
  const isAdmin = session?.role === 'admin';
  const [subTab, setSubTab] = useState<'weekly' | 'subjects' | 'overrides'>('weekly');
  const [weeklyLayout, setWeeklyLayout] = useState<WeeklyLayout>('daily_summary');
  const [schedules, setSchedules] = useState<TeacherScheduleEntry[]>([]);
  const [overrides, setOverrides] = useState<ScheduleOverrideEvent[]>([]);
  const [teachers, setTeachers] = useState<PersonRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [hideEmptyDays, setHideEmptyDays] = useState(false);

  // Print & Preview
  const [printMode, setPrintMode] = useState<PrintMode>('daily_grouped');
  const [printOrientation, setPrintOrientation] = useState<PrintOrientation>('landscape');
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Form mode
  const [formMode, setFormMode] = useState<'single' | 'bulk'>('single');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [excelBusy, setExcelBusy] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    base64: string;
    mode: 'merge' | 'replace';
    sheetRead: string;
    isSubjectSummarySheet: boolean;
    totalParsed: number;
    skipped: number;
    errors: string[];
    conflicts: {
      newCount: number;
      updateCount: number;
      duplicates: Array<{ message: string }>;
      teacherOverlaps: Array<{ message: string }>;
      classOverlaps: Array<{ message: string }>;
      holidayWarnings: Array<{ message: string }>;
      totalIssues: number;
    };
  } | null>(null);
  const [sheetResult, setSheetResult] = useState<{
    ok: boolean;
    blockedByReadOnly?: boolean;
    message: string;
    hint?: string;
    spreadsheetUrl?: string;
  } | null>(null);

  const effectiveDays = useMemo(
    () =>
      Array.isArray(publicSettings.effectiveDays) && publicSettings.effectiveDays.length > 0
        ? publicSettings.effectiveDays
        : [6, 0, 1, 2, 3, 4],
    [publicSettings.effectiveDays]
  );

  const defaultBulkDays = useMemo(
    () => SCHEDULE_WEEK_DAY_ORDER.filter((d) => effectiveDays.includes(d)),
    [effectiveDays]
  );

  const [schForm, setSchForm] = useState({
    teacherName: '',
    userId: '',
    personId: '',
    dayOfWeek: 1,
    startTime: '13:00',
    endTime: '14:30',
    className: '',
    subject: '',
  });

  const [bulkForm, setBulkForm] = useState<{
    teacherName: string;
    personId: string;
    subject: string;
    startTime: string;
    endTime: string;
    classNames: string[];
    daysOfWeek: number[];
    saving: boolean;
  }>({
    teacherName: '',
    personId: '',
    subject: '',
    startTime: '13:00',
    endTime: '14:30',
    classNames: [],
    daysOfWeek: [1, 2, 3, 4, 6, 0],
    saving: false,
  });

  useEffect(() => {
    setBulkForm((prev) => ({
      ...prev,
      daysOfWeek: prev.daysOfWeek.length > 0 ? prev.daysOfWeek : defaultBulkDays,
    }));
  }, [defaultBulkDays]);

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

  // Dynamic filter dropdown options
  const teacherOptions = useMemo(() => {
    const names = new Set<string>();
    schedules.forEach((s) => {
      if (s.teacherName?.trim()) names.add(s.teacherName.trim());
    });
    teachers.forEach((t) => {
      if (t.name?.trim()) names.add(t.name.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'id'));
  }, [schedules, teachers]);

  const subjectOptions = useMemo(() => {
    const subs = new Set<string>();
    schedules.forEach((s) => {
      const label = (s.subject || '').trim() || 'Umum / Tanpa Mapel';
      subs.add(label);
    });
    teachers.forEach((t) => {
      if (t.subject?.trim()) subs.add(t.subject.trim());
    });
    return Array.from(subs).sort((a, b) => a.localeCompare(b, 'id'));
  }, [schedules, teachers]);

  const classOptions = useMemo(() => {
    const cls = new Set<string>();
    schedules.forEach((s) => {
      if (s.className?.trim()) cls.add(s.className.trim());
    });
    classes.forEach((c) => {
      if (c?.trim()) cls.add(c.trim());
    });
    return Array.from(cls).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [schedules, classes]);

  const filteredSchedules = useMemo(
    () =>
      filterTeacherSchedules(schedules, {
        dayOfWeek: dayFilter,
        teacher: teacherFilter,
        subject: subjectFilter,
        className: classFilter,
        search: searchQuery,
      }),
    [schedules, dayFilter, teacherFilter, subjectFilter, classFilter, searchQuery]
  );

  const filteredSubjectSummaries = useMemo(
    () => buildSubjectSummaryRows(filteredSchedules, effectiveDays),
    [filteredSchedules, effectiveDays]
  );

  const allSubjectSummaries = useMemo(
    () => buildSubjectSummaryRows(schedules, effectiveDays),
    [schedules, effectiveDays]
  );

  const dayGroups = useMemo(() => {
    const allGroups = buildMadrasahDailyGroups(filteredSchedules, effectiveDays);
    let list = dayFilter === 'all' ? allGroups : allGroups.filter((g) => g.dayOfWeek === dayFilter);
    if (hideEmptyDays && dayFilter === 'all') {
      const nonEmpty = list.filter((g) => g.entries.length > 0);
      if (nonEmpty.length > 0) list = nonEmpty;
    }
    return list;
  }, [filteredSchedules, effectiveDays, dayFilter, hideEmptyDays]);

  const filterStats = useMemo(() => {
    const teacherSet = new Set<string>();
    const classSet = new Set<string>();
    const activeDaySet = new Set<number>();
    filteredSchedules.forEach((s) => {
      if (s.teacherName.trim()) teacherSet.add(s.teacherName.trim().toLowerCase());
      if (s.className.trim()) classSet.add(s.className.trim().toLowerCase());
      activeDaySet.add(s.dayOfWeek);
    });
    return {
      sessions: filteredSchedules.length,
      subjects: filteredSubjectSummaries.length,
      teachers: teacherSet.size,
      classes: classSet.size,
      daysSummary: formatActiveDaysSummary(Array.from(activeDaySet), effectiveDays),
    };
  }, [filteredSchedules, filteredSubjectSummaries, effectiveDays]);

  const hasActiveFilters =
    dayFilter !== 'all' ||
    teacherFilter !== '' ||
    subjectFilter !== '' ||
    classFilter !== '' ||
    searchQuery.trim() !== '' ||
    hideEmptyDays;

  const resetFilters = () => {
    setDayFilter('all');
    setTeacherFilter('');
    setSubjectFilter('');
    setClassFilter('');
    setSearchQuery('');
    setHideEmptyDays(false);
  };

  const activeFilterParams = useMemo(() => {
    const p = new URLSearchParams();
    if (dayFilter !== 'all') p.set('day', String(dayFilter));
    if (teacherFilter) p.set('teacher', teacherFilter);
    if (subjectFilter) p.set('subject', subjectFilter);
    if (classFilter) p.set('className', classFilter);
    if (searchQuery.trim()) p.set('q', searchQuery.trim());
    return p;
  }, [dayFilter, teacherFilter, subjectFilter, classFilter, searchQuery]);

  const activeFilterDescription = useMemo(() => {
    const parts: string[] = [];
    if (subjectFilter) parts.push(`Mata Pelajaran: ${subjectFilter}`);
    if (teacherFilter) parts.push(`Guru: ${teacherFilter}`);
    if (classFilter) parts.push(`Kelas: ${classFilter}`);
    if (dayFilter !== 'all') parts.push(`Hari: ${DAY_OF_WEEK_LABELS[dayFilter]}`);
    if (searchQuery.trim()) parts.push(`Kata kunci: "${searchQuery.trim()}"`);
    return parts.join(' · ');
  }, [subjectFilter, teacherFilter, classFilter, dayFilter, searchQuery]);

  const holidayLabelsText = useMemo(() => {
    const off = SCHEDULE_WEEK_DAY_ORDER.filter((d) => !effectiveDays.includes(d)).map(
      (d) => DAY_OF_WEEK_LABELS[d]
    );
    return off.length > 0 ? `${off.join(', ')} libur` : 'Semua hari efektif';
  }, [effectiveDays]);

  const handleSelectTeacher = (personId: string) => {
    const t = teachers.find((x) => x.id === personId);
    if (!t) return;
    const linkedUser = users.find(
      (u) => u.personId === t.id || u.name.toLowerCase() === t.name.toLowerCase()
    );
    setSchForm((prev) => ({
      ...prev,
      personId: t.id,
      userId: linkedUser?.id ?? '',
      teacherName: t.name,
      subject: prev.subject || t.subject || linkedUser?.subject || '',
    }));
  };

  const handleSelectBulkTeacher = (personId: string) => {
    const t = teachers.find((x) => x.id === personId);
    if (!t) {
      setBulkForm((prev) => ({ ...prev, personId: '', teacherName: '' }));
      return;
    }
    setBulkForm((prev) => ({
      ...prev,
      personId: t.id,
      teacherName: t.name,
      subject: prev.subject || t.subject || '',
    }));
  };

  const toggleBulkClass = (cls: string) => {
    setBulkForm((prev) => ({
      ...prev,
      classNames: prev.classNames.includes(cls)
        ? prev.classNames.filter((c) => c !== cls)
        : [...prev.classNames, cls],
    }));
  };

  const selectBulkClassesByGrade = (grades: string[]) => {
    const picked = classOptions.filter((c) =>
      grades.some((g) => c.trim().startsWith(`${g} `) || c.trim() === g)
    );
    setBulkForm((prev) => ({ ...prev, classNames: picked }));
  };

  const toggleBulkDay = (day: number) => {
    setBulkForm((prev) => ({
      ...prev,
      daysOfWeek: prev.daysOfWeek.includes(day)
        ? prev.daysOfWeek.filter((d) => d !== day)
        : SCHEDULE_WEEK_DAY_ORDER.filter((d) => d === day || prev.daysOfWeek.includes(d)),
    }));
  };

  const resetScheduleForm = () => {
    setEditingId(null);
    setSchForm({
      teacherName: '',
      userId: '',
      personId: '',
      dayOfWeek: 1,
      startTime: '13:00',
      endTime: '14:30',
      className: '',
      subject: '',
    });
  };

  const handleStartEdit = (s: TeacherScheduleEntry) => {
    setFormMode('single');
    setEditingId(s.id);
    setSchForm({
      teacherName: s.teacherName,
      userId: s.userId ?? '',
      personId: s.personId ?? '',
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      className: s.className,
      subject: s.subject ?? '',
    });
  };

  const handleSaveSchedule = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingId) {
        await apiFetch(`/api/schedules/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(schForm),
        });
        toast('Jadwal mengajar guru diperbarui & tersimpan permanen ke Excel lokal.', 'success');
      } else {
        await apiFetch('/api/schedules', {
          method: 'POST',
          body: JSON.stringify(schForm),
        });
        toast('Jadwal mengajar guru ditambahkan & tersimpan permanen ke Excel lokal.', 'success');
      }
      resetScheduleForm();
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan jadwal guru.', 'error');
    }
  };

  const handleSaveBulkSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!bulkForm.personId && !bulkForm.teacherName) {
      toast('Pilih guru pengampu terlebih dahulu.', 'error');
      return;
    }
    if (bulkForm.classNames.length === 0) {
      toast('Pilih minimal satu kelas.', 'error');
      return;
    }
    if (bulkForm.daysOfWeek.length === 0) {
      toast('Pilih minimal satu hari mengajar.', 'error');
      return;
    }
    setBulkForm((prev) => ({ ...prev, saving: true }));
    try {
      const res = await apiFetch<{ ok: boolean; added: number; updated: number; message: string }>(
        '/api/schedules/bulk',
        {
          method: 'POST',
          body: JSON.stringify({
            personId: bulkForm.personId,
            teacherName: bulkForm.teacherName,
            subject: bulkForm.subject,
            startTime: bulkForm.startTime,
            endTime: bulkForm.endTime,
            classNames: bulkForm.classNames,
            daysOfWeek: bulkForm.daysOfWeek,
          }),
        }
      );
      toast(res.message || 'Jadwal massal berhasil disimpan.', 'success');
      setBulkForm((prev) => ({
        ...prev,
        classNames: [],
        saving: false,
      }));
      await loadData();
    } catch (err) {
      setBulkForm((prev) => ({ ...prev, saving: false }));
      toast((err as Error).message || 'Gagal menyimpan jadwal massal.', 'error');
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      await apiFetch(`/api/schedules/${id}`, { method: 'DELETE' });
      if (editingId === id) resetScheduleForm();
      toast('Jadwal mengajar dihapus & Excel lokal diperbarui.', 'info');
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menghapus jadwal.', 'error');
    }
  };

  const handleDownloadTemplate = async (scope?: 'mapel') => {
    setExcelBusy(scope === 'mapel' ? 'template-mapel' : 'template');
    try {
      if (scope === 'mapel') {
        await apiDownloadFile('/api/schedules/template?scope=mapel', 'template_mata_pelajaran.xlsx');
        toast('Template Excel Mata Pelajaran (format 5 kolom) berhasil diunduh.', 'success');
      } else {
        await apiDownloadFile('/api/schedules/template', 'template_jadwal_guru.xlsx');
        toast('Template Excel jadwal guru berhasil diunduh.', 'success');
      }
    } catch (err) {
      toast((err as Error).message || 'Gagal mengunduh template jadwal.', 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handleExportSchedules = async () => {
    setExcelBusy('export');
    try {
      const qs = activeFilterParams.toString();
      const url = qs ? `/api/schedules/export?${qs}` : '/api/schedules/export';
      await apiDownloadFile(url, 'jadwal_guru_dan_mapel.xlsx');
      toast(
        hasActiveFilters
          ? 'Hasil filter jadwal & mata pelajaran berhasil diekspor ke Excel (.xlsx).'
          : 'Jadwal guru, mata pelajaran & acara khusus berhasil diekspor ke Excel (.xlsx).',
        'success'
      );
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor jadwal guru.', 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handleExportCsv = async (scope: 'jadwal' | 'mapel') => {
    setExcelBusy(scope === 'mapel' ? 'export-csv-mapel' : 'export-csv');
    try {
      const p = new URLSearchParams(activeFilterParams);
      p.set('format', 'csv');
      if (scope === 'mapel') p.set('scope', 'mapel');
      const filename =
        scope === 'mapel' ? 'ringkasan_mata_pelajaran.csv' : 'jadwal_guru_dan_mapel.csv';
      await apiDownloadFile(`/api/schedules/export?${p.toString()}`, filename);
      toast(
        scope === 'mapel'
          ? 'Ringkasan 5 kolom Mata Pelajaran berhasil diekspor ke CSV.'
          : 'Jadwal guru berhasil diekspor ke CSV.',
        'success'
      );
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor jadwal ke CSV.', 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handleTriggerPrint = (mode: PrintMode) => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 90);
  };

  const handlePushToSpreadsheet = async () => {
    setExcelBusy('push-sheet');
    setSheetResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        blockedByReadOnly?: boolean;
        message: string;
        hint?: string;
        spreadsheetUrl?: string;
      }>('/api/sheets/push-schedules', { method: 'POST' });
      setSheetResult(res);
      toast(res.message, res.ok ? 'success' : res.blockedByReadOnly ? 'info' : 'error');
    } catch (err) {
      const msg = (err as Error).message || 'Gagal mengirim jadwal ke Google Spreadsheet.';
      setSheetResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handlePullFromSpreadsheet = async () => {
    setExcelBusy('pull-sheet');
    setSheetResult(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        hint?: string;
        added?: number;
        updated?: number;
        skipped?: number;
      }>('/api/sheets/pull-schedules', { method: 'POST' });
      setSheetResult({ ok: res.ok, message: res.message, hint: res.hint });
      toast(res.message, res.ok ? 'success' : 'error');
      if (res.ok && ((res.added ?? 0) > 0 || (res.updated ?? 0) > 0)) {
        await loadData();
      }
    } catch (err) {
      const msg = (err as Error).message || 'Gagal menarik jadwal dari Google Spreadsheet.';
      setSheetResult({ ok: false, message: msg });
      toast(msg, 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handleImportSchedules = async (file: File) => {
    setExcelBusy('import-preview');
    setImportSummary(null);
    setImportPreview(null);
    try {
      const base64 = await readFileAsDataUrl(file, 10 * 1024 * 1024);
      const preview = await apiFetch<{
        ok: boolean;
        mode: 'merge' | 'replace';
        sheetRead: string;
        isSubjectSummarySheet: boolean;
        totalParsed: number;
        skipped: number;
        errors: string[];
        conflicts: {
          newCount: number;
          updateCount: number;
          duplicates: Array<{ message: string }>;
          teacherOverlaps: Array<{ message: string }>;
          classOverlaps: Array<{ message: string }>;
          holidayWarnings: Array<{ message: string }>;
          totalIssues: number;
        };
      }>('/api/schedules/import-preview', {
        method: 'POST',
        body: JSON.stringify({ base64, mode: importMode }),
      });
      setImportPreview({
        fileName: file.name,
        base64,
        mode: preview.mode,
        sheetRead: preview.sheetRead,
        isSubjectSummarySheet: preview.isSubjectSummarySheet,
        totalParsed: preview.totalParsed,
        skipped: preview.skipped,
        errors: preview.errors,
        conflicts: preview.conflicts,
      });
      toast(
        preview.conflicts.totalIssues > 0
          ? `Pratinjau selesai: terdeteksi ${preview.conflicts.totalIssues} catatan duplikat/bentrok. Periksa sebelum menyimpan.`
          : `Pratinjau bersih: ${preview.totalParsed} jadwal siap diimpor tanpa bentrok.`,
        preview.conflicts.teacherOverlaps.length > 0 || preview.conflicts.classOverlaps.length > 0
          ? 'info'
          : 'success'
      );
    } catch (err) {
      toast((err as Error).message || 'Gagal menganalisis file jadwal guru.', 'error');
    } finally {
      setExcelBusy(null);
    }
  };

  const handleConfirmImportPreview = async () => {
    if (!importPreview) return;
    setExcelBusy('import');
    try {
      const res = await apiFetch<ImportSummary & { ok: boolean }>('/api/schedules/import', {
        method: 'POST',
        body: JSON.stringify({ base64: importPreview.base64, mode: importPreview.mode }),
      });
      setImportSummary(res);
      setImportPreview(null);
      toast(
        `Impor jadwal selesai: +${res.added} baru, ${res.updated} diperbarui${res.skipped > 0 ? `, ${res.skipped} dilewati` : ''}. Tersimpan permanen ke Excel lokal.`,
        res.skipped > 0 ? 'info' : 'success'
      );
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal mengimpor file jadwal guru.', 'error');
    } finally {
      setExcelBusy(null);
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
      toast('Acara khusus diterapkan & tersimpan permanen ke Excel lokal!', 'success');
      setOvForm((prev) => ({
        ...prev,
        title: '',
        startTime: '',
        endTime: '',
        classNamesText: '',
        note: '',
      }));
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menyimpan acara khusus.', 'error');
    }
  };

  const handleDeleteOverride = async (id: string) => {
    try {
      await apiFetch(`/api/schedule-overrides/${id}`, { method: 'DELETE' });
      toast('Acara khusus dihapus & Excel lokal diperbarui.', 'info');
      await loadData();
    } catch (err) {
      toast((err as Error).message || 'Gagal menghapus acara khusus.', 'error');
    }
  };

  const isReadOnlySheets = (staffSettings?.sheetsSyncMode ?? 'read_only') === 'read_only';

  const formattedPrintDate = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: publicSettings.timeZone || 'Asia/Jakarta',
      }).format(new Date());
    } catch {
      return new Date().toLocaleDateString('id-ID');
    }
  }, [publicSettings.timeZone]);

  const totalFilteredSessions = filteredSubjectSummaries.reduce(
    (sum, row) => sum + row.Jumlah_Sesi,
    0
  );

  const renderPrintableDocument = () => {
    const useFullKop = Boolean(publicSettings.headerUseFullImage && publicSettings.assets.headerBgUrl);
    return (
      <div className="bg-white text-slate-900 p-4 sm:p-6 print:p-0 text-[11px] leading-snug">
        {/* Official Kop Surat Madrasah */}
        {useFullKop ? (
          <div className="mb-3 border-b-[3px] border-double border-slate-900 pb-2">
            <img
              src={publicSettings.assets.headerBgUrl}
              alt="Kop Surat Madrasah"
              className="w-full max-h-28 object-contain mx-auto"
            />
          </div>
        ) : (
          <div className="flex items-center gap-3 border-b-[3px] border-double border-slate-900 pb-2.5 mb-3">
            {publicSettings.assets.logoUrl ? (
              <img
                src={publicSettings.assets.logoUrl}
                alt="Logo Madrasah"
                className="h-16 w-16 object-contain shrink-0"
              />
            ) : (
              <div className="h-14 w-14 rounded-lg border border-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-500 shrink-0">
                LOGO
              </div>
            )}
            <div className="flex-1 text-center">
              {publicSettings.foundationName && (
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-700">
                  {publicSettings.foundationName}
                </p>
              )}
              <h1 className="text-base font-extrabold uppercase tracking-wide text-slate-900">
                {publicSettings.schoolName || 'MA BAITULHIKMAH'}
              </h1>
              {publicSettings.schoolAddress && (
                <p className="text-[9.5px] text-slate-600 mt-0.5">{publicSettings.schoolAddress}</p>
              )}
              <p className="text-[9px] text-slate-500 mt-0.5">
                {[
                  publicSettings.npsn ? `NPSN: ${publicSettings.npsn}` : '',
                  publicSettings.nsm ? `NSM: ${publicSettings.nsm}` : '',
                  publicSettings.schoolEmail || '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="w-16 shrink-0" aria-hidden="true" />
          </div>
        )}

        {/* Document Title */}
        <div className="text-center mb-3">
          <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-900 underline underline-offset-4">
            {printMode === 'mapel_summary'
              ? 'RINGKASAN MATA PELAJARAN & BEBAN MENGAJAR'
              : printMode === 'daily_grouped'
                ? 'JADWAL MENGAJAR HARIAN (STANDAR MADRASAH)'
                : 'JADWAL MENGAJAR GURU PER HARI (RINCI)'}
          </h2>
          <p className="text-[10px] text-slate-600 mt-1">
            Tahun Pelajaran {publicSettings.academicYear || '—'} · Ketentuan Hari: {holidayLabelsText}
          </p>
          {activeFilterDescription && (
            <p className="text-[10px] font-semibold text-slate-800 mt-1 bg-slate-100 inline-block px-2.5 py-0.5 rounded border border-slate-200">
              Filter Aktif: {activeFilterDescription}
            </p>
          )}
        </div>

        {/* Compact Madrasah Metadata Summary Strip */}
        <div className="grid grid-cols-5 border border-slate-800 mb-3 text-center bg-slate-50/80 text-[9.5px]">
          <div className="border-r border-slate-400 px-2 py-1">
            <span className="block uppercase tracking-wide text-slate-500 font-semibold">Total Sesi</span>
            <span className="font-mono font-bold text-slate-900 text-[11px]">{filterStats.sessions}</span>
          </div>
          <div className="border-r border-slate-400 px-2 py-1">
            <span className="block uppercase tracking-wide text-slate-500 font-semibold">Mata Pelajaran</span>
            <span className="font-mono font-bold text-slate-900 text-[11px]">{filterStats.subjects}</span>
          </div>
          <div className="border-r border-slate-400 px-2 py-1">
            <span className="block uppercase tracking-wide text-slate-500 font-semibold">Guru Pengampu</span>
            <span className="font-mono font-bold text-slate-900 text-[11px]">{filterStats.teachers}</span>
          </div>
          <div className="border-r border-slate-400 px-2 py-1">
            <span className="block uppercase tracking-wide text-slate-500 font-semibold">Kelas Terjadwal</span>
            <span className="font-mono font-bold text-slate-900 text-[11px]">{filterStats.classes}</span>
          </div>
          <div className="px-2 py-1">
            <span className="block uppercase tracking-wide text-slate-500 font-semibold">Hari Mengajar</span>
            <span className="font-semibold text-slate-900 leading-tight block">{filterStats.daysSummary}</span>
          </div>
        </div>

        {/* Body Content */}
        {printMode === 'mapel_summary' ? (
          <table className="w-full border-collapse border border-slate-800 text-[10.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-800 px-2.5 py-2 text-left font-bold w-[18%]">
                  Mata_Pelajaran
                </th>
                <th className="border border-slate-800 px-2 py-2 text-center font-bold w-[10%]">
                  Jumlah_Sesi
                </th>
                <th className="border border-slate-800 px-2.5 py-2 text-left font-bold w-[19%]">
                  Guru_Pengampu
                </th>
                <th className="border border-slate-800 px-2.5 py-2 text-left font-bold w-[31%]">
                  Kelas
                </th>
                <th className="border border-slate-800 px-2.5 py-2 text-left font-bold w-[22%]">
                  Hari
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredSubjectSummaries.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="border border-slate-800 px-3 py-5 text-center italic text-slate-500"
                  >
                    Tidak ada data mata pelajaran yang sesuai dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredSubjectSummaries.map((row) => (
                  <tr key={row.Mata_Pelajaran} className="print-break-inside-avoid">
                    <td className="border border-slate-800 px-2.5 py-2 font-semibold align-top">
                      {row.Mata_Pelajaran}
                    </td>
                    <td className="border border-slate-800 px-2 py-2 text-center font-mono font-bold align-top">
                      {row.Jumlah_Sesi}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 align-top">
                      {row.Guru_Pengampu || '—'}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 align-top leading-relaxed">
                      {row.Kelas || '—'}
                    </td>
                    <td className="border border-slate-800 px-2.5 py-2 align-top leading-relaxed">
                      {row.Hari || '—'}
                    </td>
                  </tr>
                ))
              )}
              {filteredSubjectSummaries.length > 0 && (
                <tr className="bg-slate-50 font-bold">
                  <td className="border border-slate-800 px-2.5 py-1.5 text-left">
                    Total ({filteredSubjectSummaries.length} mapel)
                  </td>
                  <td className="border border-slate-800 px-2 py-1.5 text-center font-mono">
                    {totalFilteredSessions}
                  </td>
                  <td colSpan={3} className="border border-slate-800 px-2.5 py-1.5 text-[9.5px] font-normal text-slate-600">
                    Jumlah sesi dihitung dari jadwal mengajar aktif yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : printMode === 'daily_grouped' ? (
          <div className="space-y-3">
            {dayGroups.map((group) => (
              <div key={group.dayOfWeek} className="print-break-inside-avoid">
                <div
                  className={`px-2.5 py-1 border border-slate-800 font-bold text-[10.5px] flex items-center justify-between ${
                    group.isHoliday
                      ? 'bg-amber-50 text-amber-900'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <span className="uppercase tracking-wide">
                    {group.label}
                    {group.isHoliday ? ' — LIBUR MADRASAH' : ''}
                  </span>
                  <span className="font-mono text-[9.5px] font-semibold">
                    {group.totalSessions > 0
                      ? `${group.uniqueSubjects} mapel · ${group.totalSessions} sesi · ${group.uniqueClasses} kelas`
                      : group.isHoliday
                        ? 'Libur'
                        : '0 sesi'}
                  </span>
                </div>
                {group.groupedRows.length === 0 ? (
                  <div className="border-x border-b border-slate-800 px-2.5 py-1.5 text-[10px] italic text-slate-500">
                    {group.isHoliday
                      ? 'Hari libur resmi madrasah (tidak ada kegiatan mengajar).'
                      : 'Tidak ada jadwal mengajar.'}
                  </div>
                ) : (
                  <table className="w-full border-collapse border-x border-b border-slate-800 text-[10px]">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700">
                        <th className="border border-slate-400 px-2 py-1 text-center w-[5%]">No</th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[20%]">
                          Mata Pelajaran
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-center w-[16%]">
                          Sesi &amp; Jam
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-center w-[8%]">
                          Jml Sesi
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[22%]">
                          Guru Pengampu
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[29%]">
                          Kelas yang Diajar
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.groupedRows.map((row, idx) => (
                        <tr key={row.key} className={idx % 2 === 1 ? 'bg-slate-50/40' : ''}>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono align-top">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 font-semibold align-top">
                            {row.subject}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono align-top leading-snug">
                            {row.sessionLabels.length > 0 && (
                              <span className="block font-sans font-semibold text-[9px] text-slate-600">
                                {row.sessionLabels.join(', ')}
                              </span>
                            )}
                            {row.timeRanges.map((tr) => (
                              <span key={tr} className="block whitespace-nowrap">
                                {tr} WIB
                              </span>
                            ))}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono font-bold align-top">
                            {row.sessionCount}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 font-medium align-top">
                            {row.teacherName}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 align-top leading-relaxed">
                            {row.classesText || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {dayGroups.map((group) => (
              <div key={group.dayOfWeek} className="print-break-inside-avoid">
                <div
                  className={`px-2.5 py-1 border border-slate-800 font-bold text-[10.5px] flex items-center justify-between ${
                    group.isHoliday
                      ? 'bg-amber-50 text-amber-900'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  <span className="uppercase tracking-wide">
                    {group.label}
                    {group.isHoliday ? ' — LIBUR MADRASAH' : ''}
                  </span>
                  <span className="font-mono text-[9.5px] font-semibold">
                    {group.entries.length > 0 ? `${group.entries.length} sesi` : group.isHoliday ? 'Libur' : '0 sesi'}
                  </span>
                </div>
                {group.entries.length === 0 ? (
                  <div className="border-x border-b border-slate-800 px-2.5 py-1.5 text-[10px] italic text-slate-500">
                    {group.isHoliday
                      ? 'Hari libur resmi madrasah (tidak ada kegiatan mengajar).'
                      : 'Tidak ada jadwal mengajar.'}
                  </div>
                ) : (
                  <table className="w-full border-collapse border-x border-b border-slate-800 text-[10px]">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700">
                        <th className="border border-slate-400 px-2 py-1 text-center w-[6%]">No</th>
                        <th className="border border-slate-400 px-2 py-1 text-center w-[18%]">
                          Jam Mengajar
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[18%]">Kelas</th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[28%]">
                          Mata Pelajaran
                        </th>
                        <th className="border border-slate-400 px-2 py-1 text-left w-[30%]">
                          Guru Pengampu
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.entries.map((entry, idx) => (
                        <tr key={entry.id}>
                          <td className="border border-slate-400 px-2 py-1 text-center font-mono">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-400 px-2 py-1 text-center font-mono whitespace-nowrap">
                            {entry.startTime} – {entry.endTime} WIB
                          </td>
                          <td className="border border-slate-400 px-2 py-1 font-semibold">
                            {entry.className}
                          </td>
                          <td className="border border-slate-400 px-2 py-1">
                            {entry.subject || 'Umum / Tanpa Mapel'}
                          </td>
                          <td className="border border-slate-400 px-2 py-1 font-medium">
                            {entry.teacherName}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Official Signature Footer */}
        <div className="print-break-inside-avoid mt-6 flex items-end justify-between gap-4 text-[10.5px]">
          <div className="text-[9.5px] text-slate-600 max-w-xs space-y-0.5">
            <p className="font-semibold text-slate-800">Catatan Resmi:</p>
            <p>Total jadwal ditampilkan: {filteredSchedules.length} sesi ({filteredSubjectSummaries.length} mata pelajaran).</p>
            <p>Dicetak otomatis dari sistem AbsensiQR {publicSettings.schoolName}.</p>
          </div>
          <div className="text-center min-w-[200px]">
            <p>{formattedPrintDate}</p>
            <p className="font-semibold">Kepala Madrasah,</p>
            <div className="h-16 flex items-center justify-center my-1">
              {publicSettings.assets.signatureUrl ? (
                <img
                  src={publicSettings.assets.signatureUrl}
                  alt="Tanda Tangan Kepala Madrasah"
                  className="max-h-14 max-w-[160px] object-contain"
                />
              ) : (
                <span className="h-12" />
              )}
            </div>
            <p className="font-bold underline underline-offset-2 text-slate-900">
              {publicSettings.principalName || 'Kepala Madrasah'}
            </p>
            {publicSettings.principalNip && (
              <p className="text-[9.5px] text-slate-600">NIP. {publicSettings.principalNip}</p>
            )}
          </div>
        </div>
      </div>
    );
  };

  const bulkDayPreview = useMemo(
    () => formatActiveDaysSummary(bulkForm.daysOfWeek, effectiveDays),
    [bulkForm.daysOfWeek, effectiveDays]
  );

  return (
    <>
      <div className="no-print space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              Jadwal Masuk Guru, Mata Pelajaran &amp; Acara Khusus
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              Atur hari &amp; jam wajib hadir masing-masing guru serta kelas yang boleh diabsen. Seluruh perubahan otomatis tersimpan permanen di Excel lokal (<span className="font-mono">Jadwal_Guru</span>, <span className="font-mono">Mata_Pelajaran</span> &amp; <span className="font-mono">Acara_Khusus</span>).
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 shrink-0 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSubTab('weekly')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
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
              onClick={() => setSubTab('subjects')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                subTab === 'subjects'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Mata Pelajaran ({allSubjectSummaries.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('overrides')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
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

        {/* Excel, CSV, Print & Google Sheets Toolbar */}
        <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Import, Export (.xlsx / .csv) &amp; Cetak Jadwal Guru dan Mata Pelajaran
                </p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Impor mendukung format <span className="font-mono">Jadwal_Guru</span> maupun ringkasan 5 kolom <span className="font-mono">Mata_Pelajaran</span> (deteksi otomatis).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAdmin && (
                <>
                  <select
                    aria-label="Mode impor jadwal"
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="merge">Mode: Gabung &amp; Perbarui</option>
                    <option value="replace">Mode: Ganti Semua Jadwal</option>
                  </select>
                  <button
                    type="button"
                    disabled={excelBusy !== null}
                    onClick={() => void handleDownloadTemplate(subTab === 'subjects' ? 'mapel' : undefined)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {subTab === 'subjects' ? 'Template Mapel' : 'Template Excel'}
                  </button>
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200">
                    <Upload className="h-3.5 w-3.5" />
                    {excelBusy === 'import' ? 'Mengimpor...' : 'Import .xlsx / .csv'}
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      disabled={excelBusy !== null}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleImportSchedules(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </>
              )}
              <button
                type="button"
                disabled={excelBusy !== null}
                onClick={() => void handleExportCsv('jadwal')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                {excelBusy === 'export-csv' ? '...' : 'CSV Jadwal'}
              </button>
              <button
                type="button"
                disabled={excelBusy !== null}
                onClick={() => void handleExportCsv('mapel')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                {excelBusy === 'export-csv-mapel' ? '...' : 'CSV Mapel'}
              </button>
              <button
                type="button"
                disabled={excelBusy !== null}
                onClick={() => void handleExportSchedules()}
                className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {excelBusy === 'export' ? 'Menyiapkan...' : 'Export Excel (.xlsx)'}
              </button>
            </div>
          </div>

          {/* Print Action Row */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                <strong>Cetak Standar Madrasah:</strong> Kop resmi &amp; tanda tangan kepala madrasah.
              </span>
              <select
                aria-label="Orientasi kertas cetak"
                value={printOrientation}
                onChange={(e) => setPrintOrientation(e.target.value as PrintOrientation)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="landscape">A4 Landscape</option>
                <option value="portrait">A4 Portrait</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPrintMode(
                    subTab === 'subjects'
                      ? 'mapel_summary'
                      : weeklyLayout === 'daily_summary'
                        ? 'daily_grouped'
                        : 'by_day'
                  );
                  setShowPrintPreview((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  showPrintPreview
                    ? 'accent-border accent-soft-bg accent-text'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                {showPrintPreview ? 'Tutup Pratinjau' : 'Pratinjau'}
              </button>
              <button
                type="button"
                onClick={() => handleTriggerPrint('daily_grouped')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200"
              >
                <Printer className="h-3.5 w-3.5" />
                Harian Ringkas
              </button>
              <button
                type="button"
                onClick={() => handleTriggerPrint('by_day')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-600 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200"
              >
                <Printer className="h-3.5 w-3.5" />
                Harian Rinci
              </button>
              <button
                type="button"
                onClick={() => handleTriggerPrint('mapel_summary')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
              >
                <Printer className="h-3.5 w-3.5" />
                Tabel Mapel
              </button>
            </div>
          </div>

          {isAdmin && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                <strong>Google Spreadsheet:</strong> Kirim tab <span className="font-mono">Jadwal_Guru</span>, <span className="font-mono">Mata_Pelajaran</span> &amp; <span className="font-mono">Acara_Khusus</span> secara <strong>Append-Only</strong> (data lama tidak diubah).
                {isReadOnlySheets && (
                  <span className="text-amber-700 dark:text-amber-400 font-semibold"> Mode saat ini masih Read-Only — ubah ke Append-Only di menu Excel &amp; Sheets untuk mengirim.</span>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={excelBusy !== null}
                  onClick={() => void handlePullFromSpreadsheet()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${excelBusy === 'pull-sheet' ? 'animate-spin' : ''}`} />
                  {excelBusy === 'pull-sheet' ? 'Menarik...' : 'Tarik dari Spreadsheet'}
                </button>
                <button
                  type="button"
                  disabled={excelBusy !== null}
                  onClick={() => void handlePushToSpreadsheet()}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60 ${
                    isReadOnlySheets
                      ? 'border border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200'
                      : 'border border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-700 dark:bg-teal-950/50 dark:text-teal-200'
                  }`}
                >
                  <Send className={`h-3.5 w-3.5 ${excelBusy === 'push-sheet' ? 'animate-pulse' : ''}`} />
                  {excelBusy === 'push-sheet' ? 'Mengirim...' : 'Kirim Tabel Jadwal ke Spreadsheet'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* On-Screen Print Preview */}
        {showPrintPreview && (
          <section className="rounded-xl border-2 border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-950 p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-emerald-600" />
                  Pratinjau Hasil Cetak A4
                </span>
                <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setPrintMode('daily_grouped')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      printMode === 'daily_grouped'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Harian Ringkas
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintMode('by_day')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      printMode === 'by_day'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Harian Rinci
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintMode('mapel_summary')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      printMode === 'mapel_summary'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Tabel Mapel (5 Kolom)
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleTriggerPrint(printMode)}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak Sekarang
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                  Tutup
                </button>
              </div>
            </div>
            <div className="max-w-[900px] mx-auto rounded-lg overflow-hidden shadow-md border border-slate-300 bg-white">
              {renderPrintableDocument()}
            </div>
          </section>
        )}

        {sheetResult && (
          <div
            className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
              sheetResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                : sheetResult.blockedByReadOnly
                  ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 font-semibold">
                {sheetResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{sheetResult.message}</span>
              </div>
              {sheetResult.spreadsheetUrl && (
                <a
                  href={sheetResult.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline font-semibold shrink-0"
                >
                  Buka <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {sheetResult.hint && (
              <p className="text-[11px] opacity-90 pl-6">
                <strong>Langkah selanjutnya:</strong> {sheetResult.hint}
              </p>
            )}
          </div>
        )}

        {isAdmin && <SpreadsheetConnectionTester />}

        {importPreview && (
          <section className="rounded-xl border-2 border-sky-300 bg-sky-50/70 p-4 text-xs dark:border-sky-800 dark:bg-sky-950/40 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <FileSpreadsheet className="h-4 w-4 text-sky-600" />
                  Pratinjau Impor Pintar: {importPreview.fileName}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  Sheet terbaca: <strong className="font-mono">{importPreview.sheetRead}</strong> (
                  {importPreview.isSubjectSummarySheet ? 'Format Ringkasan Mata Pelajaran 5 Kolom' : 'Format Jadwal Guru'}) · Mode:{' '}
                  <strong>{importPreview.mode === 'replace' ? 'Ganti Semua' : 'Gabung & Perbarui'}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={excelBusy !== null}
                  onClick={() => setImportPreview(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={excelBusy !== null || importPreview.totalParsed === 0}
                  onClick={() => void handleConfirmImportPreview()}
                  className="accent-bg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {excelBusy === 'import'
                    ? 'Menyimpan...'
                    : `Konfirmasi & Impor (${importPreview.totalParsed} sesi)`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block">Baru Ditambah</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  +{importPreview.conflicts.newCount}
                </span>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-900 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block">Duplikat (Diperbarui)</span>
                <span className="font-mono font-bold text-sky-700 dark:text-sky-400">
                  {importPreview.conflicts.duplicates.length}
                </span>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block">Bentrok Jam Guru</span>
                <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                  {importPreview.conflicts.teacherOverlaps.length}
                </span>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block">Bentrok Jam Kelas</span>
                <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                  {importPreview.conflicts.classOverlaps.length}
                </span>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block">Hari Libur / Dilewati</span>
                <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                  {importPreview.conflicts.holidayWarnings.length} / {importPreview.skipped}
                </span>
              </div>
            </div>

            {importPreview.conflicts.totalIssues > 0 && (
              <div className="rounded-lg border border-amber-200 bg-white dark:border-amber-900/60 dark:bg-slate-900 p-2.5 space-y-1 max-h-40 overflow-y-auto text-[11px]">
                {[
                  ...importPreview.conflicts.teacherOverlaps,
                  ...importPreview.conflicts.classOverlaps,
                  ...importPreview.conflicts.holidayWarnings,
                  ...importPreview.conflicts.duplicates,
                ]
                  .slice(0, 12)
                  .map((issue, idx) => (
                    <p
                      key={idx}
                      className={
                        issue.kind === 'teacher_overlap'
                          ? 'text-rose-700 dark:text-rose-300 font-medium'
                          : issue.kind === 'class_overlap' || issue.kind === 'holiday'
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-slate-600 dark:text-slate-400'
                      }
                    >
                      • {issue.message}
                    </p>
                  ))}
              </div>
            )}

            {importPreview.errors.length > 0 && (
              <ul className="list-disc list-inside text-[11px] text-rose-700 dark:text-rose-300 space-y-0.5">
                {importPreview.errors.slice(0, 6).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </section>
        )}

        {importSummary && (
          <div
            className={`rounded-xl border p-3.5 text-xs space-y-1 ${
              importSummary.skipped > 0
                ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
            }`}
          >
            <p className="font-semibold">
              Hasil Import Excel (sheet: {importSummary.sheetRead}): +{importSummary.added} baru, {importSummary.updated} diperbarui, {importSummary.skipped} dilewati (total aktif: {importSummary.totalSchedules} jadwal).
            </p>
            {importSummary.errors.length > 0 && (
              <ul className="list-disc list-inside text-[11px] space-y-0.5 pt-1">
                {importSummary.errors.slice(0, 6).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Info Banner */}
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 flex items-start gap-2.5">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
          <p>
            <strong>Aturan Scan Otomatis:</strong> Guru mapel hanya bisa memindai QR siswa di <strong>kelas &amp; jam sesuai jadwal</strong> di bawah ini (tidak bisa mengabsen kelas lain di luar jadwal). Akun yang ditandai <strong>Petugas Khusus</strong> di menu Pengguna serta <strong>Admin</strong> tetap dapat mengabsen semua kelas kapan saja.
          </p>
        </div>

        {/* Shared Filter Panel for Weekly & Subjects tabs */}
        {(subTab === 'weekly' || subTab === 'subjects') && (
          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Filter className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Filter Jadwal &amp; Mata Pelajaran
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  · Menampilkan <strong>{filteredSchedules.length}</strong> dari {schedules.length} sesi ({filteredSubjectSummaries.length} mapel)
                </span>
              </div>
              <div className="flex items-center gap-2">
                {subTab === 'weekly' && (
                  <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setWeeklyLayout('daily_summary')}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        weeklyLayout === 'daily_summary'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Ringkas Harian
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeeklyLayout('grouped')}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        weeklyLayout === 'grouped'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Rincian
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeeklyLayout('table')}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        weeklyLayout === 'table'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Tabel Datar
                    </button>
                  </div>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Filter
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari guru, mapel, kelas, hari..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <select
                aria-label="Filter Mata Pelajaran"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Semua Mata Pelajaran</option>
                {subjectOptions.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter Guru Pengampu"
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Semua Guru Pengampu</option>
                {teacherOptions.map((tName) => (
                  <option key={tName} value={tName}>
                    {tName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter Kelas"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Semua Kelas</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDayFilter('all')}
                  className={`rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                    dayFilter === 'all'
                      ? 'accent-border accent-soft-bg accent-text'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  Semua Hari
                </button>
                {SCHEDULE_WEEK_DAY_ORDER.map((d) => {
                  const isHoliday = !effectiveDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDayFilter(d)}
                      className={`rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                        dayFilter === d
                          ? 'accent-border accent-soft-bg accent-text'
                          : isHoliday
                            ? 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      {DAY_OF_WEEK_LABELS[d]}
                      {isHoliday ? ' (Libur)' : ''}
                    </button>
                  );
                })}
              </div>
              {subTab === 'weekly' && (
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideEmptyDays}
                    onChange={(e) => setHideEmptyDays(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-emerald-600"
                  />
                  Sembunyikan hari kosong
                </label>
              )}
            </div>

            {/* Live Compact Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">Total Sesi</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{filterStats.sessions}</span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">Mata Pelajaran</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">{filterStats.subjects}</span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">Guru Pengampu</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{filterStats.teachers}</span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">Kelas Terjadwal</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{filterStats.classes}</span>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-lg bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400 block">Hari Mengajar</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate block" title={filterStats.daysSummary}>
                  {filterStats.daysSummary}
                </span>
              </div>
            </div>
          </section>
        )}

        {subTab === 'subjects' ? (
          <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Ringkasan Mata Pelajaran ({filteredSubjectSummaries.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Format 5 kolom standar (<span className="font-mono">Mata_Pelajaran · Jumlah_Sesi · Guru_Pengampu · Kelas · Hari</span>) — siap cetak atau ekspor CSV/Excel.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    disabled={excelBusy !== null}
                    onClick={() => void handleDownloadTemplate('mapel')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <Download className="h-3 w-3" />
                    Template Mapel
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleTriggerPrint('mapel_summary')}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  <Printer className="h-3 w-3" />
                  Cetak Tabel Ini
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 font-semibold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5">Mata_Pelajaran</th>
                    <th className="px-4 py-2.5 text-center">Jumlah_Sesi</th>
                    <th className="px-4 py-2.5">Guru_Pengampu</th>
                    <th className="px-4 py-2.5">Kelas</th>
                    <th className="px-4 py-2.5">Hari</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSubjectSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        {hasActiveFilters
                          ? 'Tidak ada mata pelajaran yang sesuai dengan filter.'
                          : 'Belum ada data mata pelajaran. Tambahkan via Tambah Massal atau klik Import .xlsx / .csv (Template Mapel).'}
                      </td>
                    </tr>
                  ) : (
                    filteredSubjectSummaries.map((row) => (
                      <tr key={row.Mata_Pelajaran} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white align-top">
                          {row.Mata_Pelajaran}
                        </td>
                        <td className="px-4 py-2.5 text-center font-mono font-semibold text-emerald-700 dark:text-emerald-400 align-top">
                          {row.Jumlah_Sesi}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 align-top">
                          {row.Guru_Pengampu || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 align-top leading-relaxed">
                          {row.Kelas || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 align-top leading-relaxed">
                          {row.Hari || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : subTab === 'weekly' ? (
          <div className="space-y-4">
            {isAdmin && (
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {editingId
                      ? 'Edit Jadwal Mengajar Guru'
                      : formMode === 'bulk'
                        ? 'Tambah Jadwal Massal (1 Guru, Banyak Kelas & Hari)'
                        : 'Tambah Jadwal Mengajar Satuan'}
                  </p>
                  {!editingId && (
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setFormMode('single')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          formMode === 'single'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Plus className="h-3 w-3" />
                        Satuan
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormMode('bulk')}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          formMode === 'bulk'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Layers className="h-3 w-3" />
                        Tambah Massal / Multi Kelas
                      </button>
                    </div>
                  )}
                </div>

                {formMode === 'single' ? (
                  <form
                    onSubmit={handleSaveSchedule}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                  >
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Pilih Guru
                      </label>
                      <select
                        value={schForm.personId}
                        onChange={(e) => handleSelectTeacher(e.target.value)}
                        required={!editingId}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">-- Pilih Guru --</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      {editingId && !schForm.personId && (
                        <p className="text-[10px] text-slate-500 mt-0.5">Guru saat ini: {schForm.teacherName}</p>
                      )}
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
                        {SCHEDULE_WEEK_DAY_ORDER.map((d) => (
                          <option key={d} value={d}>
                            {DAY_OF_WEEK_LABELS[d]}
                            {!effectiveDays.includes(d) ? ' (Libur)' : ''}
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
                        {classOptions.map((c) => (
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
                        placeholder="Mis. Informatika"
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
                    <div className="sm:col-span-2 flex items-end gap-2">
                      <button
                        type="submit"
                        className="accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold w-full sm:w-auto"
                      >
                        {editingId ? <CheckCircle2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                        {editingId ? 'Simpan Perubahan' : 'Simpan Jadwal Guru'}
                      </button>
                      {editingId && (
                        <button
                          type="button"
                          onClick={resetScheduleForm}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                          Batal
                        </button>
                      )}
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleSaveBulkSchedule} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Guru Pengampu
                        </label>
                        <select
                          value={bulkForm.personId}
                          onChange={(e) => handleSelectBulkTeacher(e.target.value)}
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
                          Mata Pelajaran
                        </label>
                        <input
                          value={bulkForm.subject}
                          onChange={(e) => setBulkForm((p) => ({ ...p, subject: e.target.value }))}
                          placeholder="Mis. Informatika"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Jam Mulai
                        </label>
                        <input
                          type="time"
                          value={bulkForm.startTime}
                          onChange={(e) => setBulkForm((p) => ({ ...p, startTime: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Jam Selesai
                        </label>
                        <input
                          type="time"
                          value={bulkForm.endTime}
                          onChange={(e) => setBulkForm((p) => ({ ...p, endTime: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    </div>

                    {/* Multi-class picker */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Pilih Kelas ({bulkForm.classNames.length} dipilih)
                        </label>
                        <div className="flex flex-wrap items-center gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={() => selectBulkClassesByGrade(['10', 'X'])}
                            className="rounded border border-slate-300 px-2 py-0.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                          >
                            Semua Kelas 10
                          </button>
                          <button
                            type="button"
                            onClick={() => selectBulkClassesByGrade(['11', 'XI'])}
                            className="rounded border border-slate-300 px-2 py-0.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                          >
                            Semua Kelas 11
                          </button>
                          <button
                            type="button"
                            onClick={() => selectBulkClassesByGrade(['12', 'XII'])}
                            className="rounded border border-slate-300 px-2 py-0.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                          >
                            Semua Kelas 12
                          </button>
                          <button
                            type="button"
                            onClick={() => selectBulkClassesByGrade(['11', '12', 'XI', 'XII'])}
                            className="rounded border border-emerald-400 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            Kelas 11 &amp; 12
                          </button>
                          <button
                            type="button"
                            onClick={() => setBulkForm((p) => ({ ...p, classNames: classOptions }))}
                            className="rounded border border-slate-300 px-2 py-0.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
                          >
                            Pilih Semua
                          </button>
                          <button
                            type="button"
                            onClick={() => setBulkForm((p) => ({ ...p, classNames: [] }))}
                            className="rounded border border-rose-200 px-2 py-0.5 font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                          >
                            Kosongkan
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-200 p-2.5 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60">
                        {classOptions.length === 0 ? (
                          <span className="text-[11px] text-slate-500">Belum ada data kelas.</span>
                        ) : (
                          classOptions.map((cls) => {
                            const checked = bulkForm.classNames.includes(cls);
                            return (
                              <label
                                key={cls}
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer select-none transition-colors ${
                                  checked
                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-200'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleBulkClass(cls)}
                                  className="h-3.5 w-3.5 rounded accent-emerald-600"
                                />
                                {cls}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Multi-day picker */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Hari Mengajar (kelas akan didistribusikan merata ke hari yang dicentang)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {SCHEDULE_WEEK_DAY_ORDER.map((d) => {
                          const checked = bulkForm.daysOfWeek.includes(d);
                          const isHoliday = !effectiveDays.includes(d);
                          return (
                            <label
                              key={d}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer select-none transition-colors ${
                                checked
                                  ? 'border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-600 dark:bg-sky-950/70 dark:text-sky-200'
                                  : isHoliday
                                    ? 'border-amber-200 bg-amber-50/60 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300'
                                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBulkDay(d)}
                                className="h-3.5 w-3.5 rounded accent-sky-600"
                              />
                              {DAY_OF_WEEK_LABELS[d]}
                              {isHoliday ? ' (Libur)' : ''}
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ringkasan: <strong>{bulkForm.classNames.length} sesi</strong> akan dibuat pada hari: <strong>{bulkDayPreview}</strong>.
                      </p>
                      <button
                        type="submit"
                        disabled={bulkForm.saving}
                        className="accent-bg inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
                      >
                        <Layers className="h-4 w-4" />
                        {bulkForm.saving
                          ? 'Menyimpan...'
                          : `Simpan ${bulkForm.classNames.length} Jadwal Massal`}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            {/* Weekly View: Grouped by Day vs Flat Table */}
            {loading ? (
              <section className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Memuat jadwal mengajar...
              </section>
            ) : weeklyLayout === 'daily_summary' ? (
              <div className="space-y-3">
                {dayGroups.map((group) => (
                  <section
                    key={group.dayOfWeek}
                    className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
                  >
                    <div
                      className={`px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 ${
                        group.isHoliday
                          ? 'bg-amber-50/80 dark:bg-amber-950/40'
                          : 'bg-slate-50 dark:bg-slate-800/60'
                      }`}
                    >
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                        {group.label}
                        {group.isHoliday && (
                          <span className="ml-2 font-semibold normal-case text-amber-700 dark:text-amber-300">
                            (Libur Madrasah)
                          </span>
                        )}
                      </h3>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                          {group.totalSessions > 0
                            ? `${group.uniqueSubjects} mapel · ${group.totalSessions} sesi · ${group.uniqueClasses} kelas`
                            : group.isHoliday
                              ? 'Libur'
                              : '0 sesi'}
                        </span>
                        {group.entries.length > 0 && isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setDayFilter(group.dayOfWeek);
                              setWeeklyLayout('grouped');
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                          >
                            <Pencil className="h-2.5 w-2.5" />
                            Kelola Rincian
                          </button>
                        )}
                      </div>
                    </div>
                    {group.groupedRows.length === 0 ? (
                      <p className="px-4 py-3 text-xs italic text-slate-500 dark:text-slate-400">
                        {group.isHoliday
                          ? 'Hari libur resmi madrasah (tidak ada kegiatan mengajar).'
                          : hasActiveFilters
                            ? 'Tidak ada jadwal yang sesuai filter pada hari ini.'
                            : 'Belum ada jadwal mengajar pada hari ini.'}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50/60 dark:bg-slate-800/30 font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                            <tr>
                              <th className="px-4 py-2">Mata Pelajaran</th>
                              <th className="px-4 py-2 text-center w-36">Sesi &amp; Jam</th>
                              <th className="px-4 py-2 text-center w-20">Jml Sesi</th>
                              <th className="px-4 py-2">Guru Pengampu</th>
                              <th className="px-4 py-2">Kelas yang Diajar</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {group.groupedRows.map((row) => (
                              <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white align-top">
                                  {row.subject}
                                </td>
                                <td className="px-4 py-2.5 text-center font-mono text-[11px] align-top">
                                  {row.sessionLabels.length > 0 && (
                                    <span className="block font-sans font-semibold text-[10px] text-sky-700 dark:text-sky-400 mb-0.5">
                                      {row.sessionLabels.join(', ')}
                                    </span>
                                  )}
                                  {row.timeRanges.map((tr) => (
                                    <span key={tr} className="block whitespace-nowrap">
                                      {tr} WIB
                                    </span>
                                  ))}
                                </td>
                                <td className="px-4 py-2.5 text-center font-mono font-bold text-emerald-700 dark:text-emerald-400 align-top">
                                  {row.sessionCount}
                                </td>
                                <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200 align-top">
                                  {row.teacherName}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 align-top leading-relaxed">
                                  {row.classesText || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            ) : weeklyLayout === 'grouped' ? (
              <div className="space-y-3">
                {dayGroups.map((group) => (
                  <section
                    key={group.dayOfWeek}
                    className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
                  >
                    <div
                      className={`px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 ${
                        group.isHoliday
                          ? 'bg-amber-50/80 dark:bg-amber-950/40'
                          : 'bg-slate-50 dark:bg-slate-800/60'
                      }`}
                    >
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">
                        {group.label}
                        {group.isHoliday && (
                          <span className="ml-2 font-semibold normal-case text-amber-700 dark:text-amber-300">
                            (Libur Madrasah)
                          </span>
                        )}
                      </h3>
                      <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                        {group.entries.length} sesi
                      </span>
                    </div>
                    {group.entries.length === 0 ? (
                      <p className="px-4 py-3 text-xs italic text-slate-500 dark:text-slate-400">
                        {group.isHoliday
                          ? 'Hari libur resmi madrasah (tidak ada kegiatan mengajar).'
                          : hasActiveFilters
                            ? 'Tidak ada jadwal yang sesuai filter pada hari ini.'
                            : 'Belum ada jadwal mengajar pada hari ini.'}
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50/60 dark:bg-slate-800/30 font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                            <tr>
                              <th className="px-4 py-2 w-28">Jam</th>
                              <th className="px-4 py-2">Kelas</th>
                              <th className="px-4 py-2">Mata Pelajaran</th>
                              <th className="px-4 py-2">Guru Pengampu</th>
                              {isAdmin && <th className="px-4 py-2 text-right">Aksi</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {group.entries.map((s) => (
                              <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                <td className="px-4 py-2 font-mono text-[11px] whitespace-nowrap">
                                  {s.startTime} – {s.endTime} WIB
                                </td>
                                <td className="px-4 py-2 font-semibold text-emerald-700 dark:text-emerald-400">
                                  {s.className}
                                </td>
                                <td className="px-4 py-2 text-slate-700 dark:text-slate-200">
                                  {s.subject || '—'}
                                </td>
                                <td className="px-4 py-2 font-semibold text-slate-900 dark:text-white">
                                  {s.teacherName}
                                </td>
                                {isAdmin && (
                                  <td className="px-4 py-2 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleStartEdit(s)}
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                                      >
                                        <Pencil className="h-3 w-3" />
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSchedule(s.id)}
                                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Hapus
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                ))}
              </div>
            ) : (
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
                        {isAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredSchedules.length === 0 ? (
                        <tr>
                          <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                            {hasActiveFilters
                              ? 'Tidak ada jadwal yang sesuai filter saat ini.'
                              : 'Belum ada jadwal mengajar guru yang terdaftar. Tambahkan manual, Tambah Massal, atau klik Import Excel.'}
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
                            {isAdmin && (
                              <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit(s)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteSchedule(s.id)}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Hapus
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {isAdmin && (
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
                    onChange={(e) =>
                      setOvForm((p) => ({ ...p, type: e.target.value as ScheduleOverrideType }))
                    }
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
            )}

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
                      {isAdmin && <th className="px-4 py-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overrides.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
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
                            {o.note && (
                              <span className="block text-[10px] font-normal text-slate-500">{o.note}</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px]">
                            {o.startTime && o.endTime ? `${o.startTime}–${o.endTime}` : 'Seharian'}
                          </td>
                          <td className="px-4 py-2.5">
                            {o.classNames.length > 0 ? o.classNames.join(', ') : 'Semua Kelas'}
                          </td>
                          {isAdmin && (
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
                          )}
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

      {/* Dedicated A4 Print Container */}
      <div className="schedule-print-only">
        <style>{`@media print { @page { size: A4 ${printOrientation}; margin: 8mm; } }`}</style>
        {renderPrintableDocument()}
      </div>
    </>
  );
}
