import { Archive, FileSpreadsheet, FileText, ImagePlus, Printer, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiDownloadFile, apiFetch } from '../lib/api';
import { exportCardsToZip } from '../lib/cardZipExport';
import { exportOfficialDailySummaryPdf } from '../lib/dailyPdfExport';
import {
  compressCardPhotoFile,
  isCustomPhotoUrl,
} from '../lib/photoUtils';
import { BulkPhotoModal } from './BulkPhotoModal';
import {
  CARD_GAP_OPTIONS,
  CARD_PAPER_PRESETS,
  CARD_SIZE_PRESETS,
  PRINT_SIDE_OPTIONS,
  buildBatchPrintSheets,
  buildDuplexBackPages,
  extractGradeLevel,
  getBatchGridLayout,
  getCardPreset,
  paginateCards,
  type CardPaperPresetId,
  type CardPrintSide,
  type CardSizePresetId,
} from '../lib/cardPresets';
import { generateQrDataUrl } from '../lib/qr';
import {
  exportDailyReportExcel,
  exportIndividualReportExcel,
  exportMonthlyReportExcel,
  exportWeeklyReportExcel,
  type IndividualDayRow,
} from '../lib/reportExcel';
import {
  addDaysIso,
  buildPeriodRecap,
  formatEffectiveDaysSummary,
  formatIndoDate,
  formatIndoMonth,
  getDayCalendarStatus,
  getIndoDayShort,
  getMonthDateList,
  getWeekDatesForAnchor,
  isValidIsoDate,
  sanitizeCalendarEvents,
  sanitizeEffectiveDays,
  type RecapCellCode,
} from '../shared/calendar';
import { hasEffectivePermission } from '../shared/permissions';
import {
  DEFAULT_CARD_BG_URL,
  getLessonSessionLabel,
  getLessonSessionMetaList,
  getLessonSessionShortLabel,
  getPersonCodeLabel,
  getPersonTypeLabel,
  getPersonTypeShortLabel,
  getTodayDateString,
  isStaffSupervisionScope,
  parseLessonSession,
  resolveCardDesign,
  resolveDailyAttendance,
  TENDIK_UNIT_NAME,
} from '../shared/rules';
import type { LessonSessionId, PersonRecord, PersonType, ReportScope } from '../shared/types';
import { GenderAvatar } from './GenderAvatar';
import { PaginationBar } from './PaginationBar';
import { usePortal } from './PortalContext';
import { QrCardBack, QrCardFront } from './QrCardFace';

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'individual';
const REPORT_PAGE_SIZE_OPTIONS = [25, 50, 100, 250, 0] as const;

function cellBadgeClass(code: RecapCellCode): string {
  if (code === 'H' || code === 'P') return 'text-emerald-800 bg-emerald-50 font-bold';
  if (code === 'T') return 'text-amber-800 bg-amber-50 font-bold';
  if (code === 'I') return 'text-blue-800 bg-blue-50 font-bold';
  if (code === 'S') return 'text-sky-800 bg-sky-50 font-bold';
  if (code === 'A') return 'text-rose-800 bg-rose-50 font-bold';
  if (code === 'L') return 'text-rose-600 bg-slate-200/80 font-semibold';
  return 'text-slate-400';
}

export function CardsReportsView({ initialSubTab }: { initialSubTab?: string }) {
  const { people, attendance, leaves, staffSettings, publicSettings, classes, session, toast, refreshBootstrap } = usePortal();
  const settings = staffSettings ?? publicSettings;
  const isAdmin = session?.role === 'admin';
  const isStaffSupervision = session?.role === 'wali_kelas' && isStaffSupervisionScope(session.assignedClass);
  const canViewStaffReports = isAdmin || isStaffSupervision;
  const canPrintCards = isAdmin || hasEffectivePermission(session, 'printQrCards', settings.rolePermissions);
  const canExportReports = isAdmin || hasEffectivePermission(session, 'exportReports', settings.rolePermissions);
  const canEditPhotos =
    isAdmin ||
    hasEffectivePermission(session, 'bulkPhotos', settings.rolePermissions) ||
    hasEffectivePermission(session, 'manageStudents', settings.rolePermissions);
  const today = getTodayDateString();
  const [mode, setMode] = useState<'cards' | 'report'>(
    initialSubTab === 'report' ? 'report' : canPrintCards ? 'cards' : 'report'
  );
  const [reportScope, setReportScope] = useState<ReportScope>(() => {
    if (isStaffSupervision) {
      return session?.assignedClass === TENDIK_UNIT_NAME ? 'tendik' : 'guru';
    }
    return 'siswa';
  });
  const [reportPeriod, setReportPeriod] = useState<ReportPeriod>('daily');
  const [monthlyLayout, setMonthlyLayout] = useState<'summary' | 'matrix'>('summary');
  const [selectedClass, setSelectedClass] = useState('all');
  const [selectedSession, setSelectedSession] = useState<'all' | LessonSessionId>('all');
  const [reportDate, setReportDate] = useState(today);
  const [reportMonth, setReportMonth] = useState(today.slice(0, 7));
  const [personSearch, setPersonSearch] = useState('');
  const [selectedPersonId, setSelectedPersonId] = useState('');
  const [rangeStart, setRangeStart] = useState(`${today.slice(0, 7)}-01`);
  const [rangeEnd, setRangeEnd] = useState(today);
  const [reportPageSize, setReportPageSize] = useState<number>(50);
  const [reportPage, setReportPage] = useState<number>(1);
  const [isPrinting, setIsPrinting] = useState(false);
  const [preparingPrint, setPreparingPrint] = useState('');
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingMonthlyBundle, setExportingMonthlyBundle] = useState(false);
  const [exportingDailyPdf, setExportingDailyPdf] = useState(false);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const qrMapRef = useRef<Record<string, string>>({});
  useEffect(() => {
    qrMapRef.current = qrMap;
  }, [qrMap]);

  useEffect(() => {
    if (!canViewStaffReports && reportScope !== 'siswa') {
      setReportScope('siswa');
    }
  }, [canViewStaffReports, reportScope]);

  useEffect(() => {
    const onBefore = () => setIsPrinting(true);
    const onAfter = () => {
      setIsPrinting(false);
      setPreparingPrint('');
    };
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', onAfter);
    return () => {
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', onAfter);
    };
  }, []);

  useEffect(() => {
    setReportPage(1);
  }, [selectedClass, selectedSession, reportScope, reportPeriod, reportDate, reportMonth, monthlyLayout, reportPageSize]);

  const sessionOptions = useMemo(
    () => getLessonSessionMetaList(settings.lessonSessions),
    [settings.lessonSessions]
  );

  const effectiveDays = useMemo(
    () => sanitizeEffectiveDays(settings.effectiveDays),
    [settings.effectiveDays]
  );
  const calendarEvents = useMemo(
    () => sanitizeCalendarEvents(settings.calendarEvents),
    [settings.calendarEvents]
  );

  useEffect(() => {
    if (!canPrintCards && mode !== 'report') {
      setMode('report');
    }
  }, [canPrintCards, mode]);

  // QR Card print & multi-class batch settings
  const [printSide, setPrintSide] = useState<CardPrintSide>('front');
  const [sizeId, setSizeId] = useState<CardSizePresetId>('ktp');
  const [paperId, setPaperId] = useState<CardPaperPresetId>('a4');
  const [cardGapMm, setCardGapMm] = useState<number>(2.5);
  const [splitByClass, setSplitByClass] = useState<boolean>(true);
  const [printScope, setPrintScope] = useState<'all_filtered' | 'current_page'>('all_filtered');
  const [selectedCardClasses, setSelectedCardClasses] = useState<string[]>([]);
  const [showCutGuide, setShowCutGuide] = useState(true);
  const [showSlotGuide, setShowSlotGuide] = useState(false);
  const [cardSearch, setCardSearch] = useState('');
  const [cardTypeFilter, setCardTypeFilter] = useState<'all' | PersonType>('all');
  const [cardPageSize, setCardPageSize] = useState<number>(20);
  const [cardPage, setCardPage] = useState<number>(1);
  const [exportingZip, setExportingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState('');
  const [uploadingPhotoId, setUploadingPhotoId] = useState<string | null>(null);
  const [bulkPhotoOpen, setBulkPhotoOpen] = useState(initialSubTab === 'upload_photo' && canEditPhotos);

  useEffect(() => {
    if (!initialSubTab) return;
    if (initialSubTab === 'report') {
      setMode('report');
    } else if (initialSubTab === 'upload_photo' && canEditPhotos) {
      setMode('cards');
      setBulkPhotoOpen(true);
    } else if (initialSubTab === 'cards' && canPrintCards) {
      setMode('cards');
    }
  }, [initialSubTab, canPrintCards, canEditPhotos]);

  const preset = useMemo(() => getCardPreset(sizeId), [sizeId]);

  const handleSelectSize = (nextId: CardSizePresetId) => {
    setSizeId(nextId);
    setShowSlotGuide(getCardPreset(nextId).defaultHasSlot);
  };

  // Strict privacy-separated people list for Reports mode
  const filteredPeople = useMemo(() => {
    return people.filter((p) => {
      if (!p.active) return false;
      if (p.type !== reportScope) return false;
      if (reportScope === 'siswa' && selectedClass !== 'all' && p.className !== selectedClass) return false;
      return true;
    });
  }, [people, reportScope, selectedClass]);

  // All distinct class/unit options available for multi-select QR card batch printing
  const cardClassCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of people) {
      if (!p.active) continue;
      const cls = p.className || 'Lainnya';
      map.set(cls, (map.get(cls) ?? 0) + 1);
    }
    const keys = Array.from(map.keys()).sort((a, b) => a.localeCompare(b, 'id'));
    return keys.map((name) => ({ name, count: map.get(name) ?? 0, grade: extractGradeLevel(name) }));
  }, [people]);

  const toggleCardClass = (className: string) => {
    setSelectedCardClasses((prev) =>
      prev.includes(className) ? prev.filter((c) => c !== className) : [...prev, className]
    );
  };

  const applyGradeSelection = (grade: 'ALL' | 'X' | 'XI' | 'XII' | 'STAFF' | 'CLEAR') => {
    if (grade === 'ALL' || grade === 'CLEAR') {
      setSelectedCardClasses([]);
      return;
    }
    const matched = cardClassCounts.filter((c) => c.grade === grade).map((c) => c.name);
    setSelectedCardClasses(matched);
  };

  const cardFilteredPeople = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    const classSet = new Set(selectedCardClasses);
    return people.filter((p) => {
      if (!p.active) return false;
      if (classSet.size > 0 && !classSet.has(p.className)) return false;
      if (selectedClass !== 'all' && classSet.size === 0 && p.className !== selectedClass) return false;
      if (cardTypeFilter !== 'all' && p.type !== cardTypeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q)
      );
    });
  }, [people, selectedCardClasses, selectedClass, cardTypeFilter, cardSearch]);

  useEffect(() => {
    setCardPage(1);
  }, [selectedClass, selectedCardClasses, cardSearch, cardTypeFilter, cardPageSize]);

  const totalCardPages =
    cardPageSize > 0 ? Math.max(1, Math.ceil(cardFilteredPeople.length / cardPageSize)) : 1;
  const safeCardPage = Math.min(cardPage, totalCardPages);

  const visibleCards = useMemo(() => {
    if (cardPageSize <= 0) return cardFilteredPeople;
    const start = (safeCardPage - 1) * cardPageSize;
    return cardFilteredPeople.slice(start, start + cardPageSize);
  }, [cardFilteredPeople, cardPageSize, safeCardPage]);

  const batchPrintPeople = useMemo(
    () => (printScope === 'current_page' ? visibleCards : cardFilteredPeople),
    [printScope, visibleCards, cardFilteredPeople]
  );

  const visibleCardStart =
    cardFilteredPeople.length === 0
      ? 0
      : cardPageSize <= 0
        ? 1
        : (safeCardPage - 1) * cardPageSize + 1;
  const visibleCardEnd =
    cardPageSize <= 0
      ? cardFilteredPeople.length
      : Math.min(cardFilteredPeople.length, safeCardPage * cardPageSize);

  const handlePrint = async () => {
    if (mode === 'cards' && batchPrintPeople.length > 0) {
      const missing = batchPrintPeople.filter((p) => !qrMapRef.current[p.id]);
      if (missing.length > 0) {
        setPreparingPrint(`Menyiapkan QR 0/${missing.length}...`);
        try {
          const updates: Record<string, string> = {};
          for (let i = 0; i < missing.length; i++) {
            const p = missing[i];
            updates[p.id] = await generateQrDataUrl(p.qrValue, 320);
            if ((i + 1) % 10 === 0 || i + 1 === missing.length) {
              setPreparingPrint(`Menyiapkan QR ${i + 1}/${missing.length}...`);
            }
          }
          setQrMap((prev) => ({ ...prev, ...updates }));
        } catch (err) {
          setPreparingPrint('');
          toast((err as Error).message || 'Gagal menyiapkan kode QR cetak massal.', 'error');
          return;
        }
      }
      setPreparingPrint('Membuka dialog cetak...');
    }
    setIsPrinting(true);
    window.setTimeout(() => {
      setPreparingPrint('');
      window.print();
    }, 120);
  };

  const dailyDayStatus = useMemo(
    () => getDayCalendarStatus(reportDate, effectiveDays, calendarEvents),
    [reportDate, effectiveDays, calendarEvents]
  );

  const reportRows = useMemo(() => {
    const dayRecords = attendance.filter(
      (a) =>
        a.date === reportDate &&
        (selectedSession === 'all' ? true : parseLessonSession(a.sessionSlot) === selectedSession)
    );
    const byPerson = new Map<string, typeof dayRecords>();
    for (const rec of dayRecords) {
      const list = byPerson.get(rec.personId);
      if (list) list.push(rec);
      else byPerson.set(rec.personId, [rec]);
    }
    return filteredPeople.map((p, idx) => {
      const list = byPerson.get(p.id);
      const resolved = list ? resolveDailyAttendance(list, settings.lessonSessions) : null;
      const primary = resolved?.primaryRecord;
      const statusText = resolved
        ? `${resolved.status}${resolved.partialBadge ? ` (${resolved.partialBadge})` : ''}`
        : dailyDayStatus.isEffective
          ? 'Belum Absen'
          : 'Libur';
      const noteParts = [
        primary?.note || '',
        resolved?.partialDetail || '',
      ].filter(Boolean);
      return {
        no: idx + 1,
        person: p,
        sessionLabel: resolved
          ? resolved.records
              .map(
                (r) =>
                  `${getLessonSessionShortLabel(r.sessionSlot, settings.lessonSessions)}${r.subject ? ` · ${r.subject}` : ''}`
              )
              .join(', ')
          : selectedSession === 'all'
            ? '—'
            : getLessonSessionShortLabel(selectedSession, settings.lessonSessions),
        checkIn: resolved?.checkInTime || '—',
        checkOut: resolved?.checkOutTime || '—',
        status: statusText,
        note: noteParts.join(' · '),
      };
    });
  }, [filteredPeople, attendance, reportDate, selectedSession, dailyDayStatus.isEffective, settings.lessonSessions]);

  const weeklyDates = useMemo(
    () => getWeekDatesForAnchor(reportDate, effectiveDays),
    [reportDate, effectiveDays]
  );

  const monthlyDates = useMemo(
    () => getMonthDateList(reportMonth),
    [reportMonth]
  );

  const periodRecap = useMemo(() => {
    if (reportPeriod === 'daily' || reportPeriod === 'individual') return null;
    const dates = reportPeriod === 'weekly' ? weeklyDates : monthlyDates;
    return buildPeriodRecap({
      people: filteredPeople,
      attendance,
      leaves,
      dates,
      effectiveDays,
      events: calendarEvents,
      sessionFilter: selectedSession,
      todayStr: today,
    });
  }, [
    reportPeriod,
    weeklyDates,
    monthlyDates,
    filteredPeople,
    attendance,
    leaves,
    effectiveDays,
    calendarEvents,
    selectedSession,
    today,
  ]);

  const searchablePeople = useMemo(() => {
    const q = personSearch.trim().toLowerCase();
    if (!q) return filteredPeople;
    return filteredPeople.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q)
    );
  }, [filteredPeople, personSearch]);

  const activePerson = useMemo(() => {
    if (filteredPeople.length === 0) return null;
    const exact = filteredPeople.find((p) => p.id === selectedPersonId);
    if (exact) return exact;
    return searchablePeople[0] ?? filteredPeople[0];
  }, [filteredPeople, searchablePeople, selectedPersonId]);

  useEffect(() => {
    if (reportPeriod !== 'individual') return;
    if (activePerson && activePerson.id !== selectedPersonId && !filteredPeople.some((p) => p.id === selectedPersonId)) {
      setSelectedPersonId(activePerson.id);
    }
  }, [reportPeriod, activePerson, selectedPersonId, filteredPeople]);

  const individualReport = useMemo(() => {
    if (reportPeriod !== 'individual' || !activePerson) return null;
    const start = isValidIsoDate(rangeStart) ? rangeStart : `${today.slice(0, 7)}-01`;
    const rawEnd = isValidIsoDate(rangeEnd) ? rangeEnd : today;
    const end = rawEnd >= start ? rawEnd : start;

    const dates: string[] = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= end && guard < 185) {
      dates.push(cursor);
      cursor = addDaysIso(cursor, 1);
      guard++;
    }

    const personAtt = attendance.filter(
      (a) =>
        a.personId === activePerson.id &&
        a.date >= start &&
        a.date <= end &&
        (selectedSession === 'all' ? true : parseLessonSession(a.sessionSlot) === selectedSession)
    );
    const attByDate = new Map<string, typeof personAtt>();
    for (const rec of personAtt) {
      const list = attByDate.get(rec.date) ?? [];
      list.push(rec);
      attByDate.set(rec.date, list);
    }

    const personLeaves = leaves.filter(
      (l) => l.personId === activePerson.id && l.status === 'Disetujui'
    );

    let effectiveDaysCount = 0;
    let elapsedEffectiveCount = 0;
    let holidayCount = 0;
    let hadirPulang = 0;
    let terlambat = 0;
    let izin = 0;
    let sakit = 0;
    let alpha = 0;

    const rows: IndividualDayRow[] = dates.map((d, idx) => {
      const ds = getDayCalendarStatus(d, effectiveDays, calendarEvents);
      const dayRecords = attByDate.get(d) ?? [];
      const approvedLeave = personLeaves.find((l) => d >= l.startDate && d <= l.endDate);

      if (ds.isEffective) {
        effectiveDaysCount++;
        if (d <= today) elapsedEffectiveCount++;
      } else {
        holidayCount++;
      }

      if (dayRecords.length > 0) {
        const resolved = resolveDailyAttendance(dayRecords, settings.lessonSessions)!;
        const primary = resolved.primaryRecord;
        if (resolved.status === 'Hadir' || resolved.status === 'Pulang') hadirPulang++;
        else if (resolved.status === 'Terlambat') terlambat++;
        else if (resolved.status === 'Izin') izin++;
        else if (resolved.status === 'Sakit') sakit++;

        const sessionSummary = resolved.records
          .map(
            (r) =>
              `${getLessonSessionShortLabel(r.sessionSlot, settings.lessonSessions)}${r.subject ? ` · ${r.subject}` : ''} (${r.status})`
          )
          .join(', ');
        const noteCombined = [
          primary.note || (resolved.records.length > 1 ? `${resolved.records.length} sesi tercatat` : ''),
          resolved.partialDetail ? `Catatan sesi: ${resolved.partialDetail}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        return {
          no: idx + 1,
          date: d,
          dayShort: getIndoDayShort(d),
          calendarStatus: ds.statusLabel,
          isEffective: ds.isEffective,
          sessionLabel: sessionSummary || '—',
          checkIn: resolved.checkInTime || '—',
          checkOut: resolved.checkOutTime || '—',
          status: `${resolved.status}${resolved.partialBadge ? ` (${resolved.partialBadge})` : ''}`,
          note: noteCombined,
        };
      }

      if (approvedLeave) {
        if (approvedLeave.type === 'Sakit') sakit++;
        else izin++;
        return {
          no: idx + 1,
          date: d,
          dayShort: getIndoDayShort(d),
          calendarStatus: ds.statusLabel,
          isEffective: ds.isEffective,
          sessionLabel: '—',
          checkIn: '—',
          checkOut: '—',
          status: approvedLeave.type,
          note: approvedLeave.reason || 'Disetujui',
        };
      }

      let fallbackStatus = '—';
      if (!ds.isEffective) {
        fallbackStatus = 'Libur';
      } else if (d < today) {
        fallbackStatus = 'Alpha';
        alpha++;
      } else if (d === today) {
        fallbackStatus = 'Belum Absen';
      }

      return {
        no: idx + 1,
        date: d,
        dayShort: getIndoDayShort(d),
        calendarStatus: ds.statusLabel,
        isEffective: ds.isEffective,
        sessionLabel: '—',
        checkIn: '—',
        checkOut: '—',
        status: fallbackStatus,
        note: ds.events?.map((ev) => ev.title).join(', ') ?? '',
      };
    });

    const attended = hadirPulang + terlambat;
    const rate =
      elapsedEffectiveCount > 0 ? Math.round((attended / elapsedEffectiveCount) * 100) : 0;

    return {
      start,
      end,
      rows,
      summary: {
        effectiveDaysCount,
        elapsedEffectiveCount,
        holidayCount,
        hadirPulang,
        terlambat,
        izin,
        sakit,
        alpha,
        rate,
      },
    };
  }, [
    reportPeriod,
    activePerson,
    rangeStart,
    rangeEnd,
    today,
    attendance,
    leaves,
    effectiveDays,
    calendarEvents,
    selectedSession,
    settings.lessonSessions,
  ]);

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const meta = {
        schoolName: settings.schoolName,
        academicYear: settings.academicYear,
        selectedClass,
        selectedSession,
        effectiveDays,
      };
      let filename = '';
      if (reportPeriod === 'daily') {
        filename = await exportDailyReportExcel({
          meta,
          reportDate,
          dayStatusLabel: dailyDayStatus.statusLabel,
          rows: reportRows,
        });
      } else if (reportPeriod === 'weekly' && periodRecap) {
        filename = await exportWeeklyReportExcel({
          meta,
          weeklyDates,
          recap: periodRecap,
        });
      } else if (reportPeriod === 'monthly' && periodRecap) {
        filename = await exportMonthlyReportExcel({
          meta,
          reportMonth,
          recap: periodRecap,
        });
      } else if (reportPeriod === 'individual' && activePerson && individualReport) {
        filename = await exportIndividualReportExcel({
          meta,
          person: activePerson,
          startDate: individualReport.start,
          endDate: individualReport.end,
          summary: individualReport.summary,
          rows: individualReport.rows,
        });
      }
      if (filename) {
        toast(`Laporan Excel berhasil diunduh: ${filename}`, 'success');
      }
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor laporan ke Excel.', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportMonthlyMultiTab = async () => {
    setExportingMonthlyBundle(true);
    try {
      const sessionSlug = selectedSession !== 'all' ? `_${selectedSession}` : '';
      const filename = `rekap_bulanan_${reportScope}_${reportMonth}${sessionSlug}.xlsx`;
      await apiDownloadFile(
        `/api/excel/monthly-recap?month=${encodeURIComponent(reportMonth)}&session=${encodeURIComponent(selectedSession)}&scope=${encodeURIComponent(reportScope)}`,
        filename
      );
      toast(`Rekapitulasi bulanan ${reportScope} (${filename}) berhasil diunduh.`, 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor rekapitulasi bulanan bertab.', 'error');
    } finally {
      setExportingMonthlyBundle(false);
    }
  };

  const handleExportZip = async () => {
    if (cardFilteredPeople.length === 0) {
      toast('Tidak ada kartu pada filter aktif untuk diunduh.', 'error');
      return;
    }
    setExportingZip(true);
    setZipProgress(`Menyiapkan 0/${cardFilteredPeople.length}...`);
    try {
      const result = await exportCardsToZip({
        people: cardFilteredPeople,
        settings,
        preset,
        cardBgUrl: settings.assets.cardBgUrl || DEFAULT_CARD_BG_URL,
        includeBack: printSide !== 'front',
        onProgress: (done, total) => {
          setZipProgress(`ZIP ${done}/${total}...`);
        },
      });
      toast(`Foto kartu berhasil diunduh: ${result.filename} (${result.count} orang)`, 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal mengekspor foto kartu ke ZIP.', 'error');
    } finally {
      setExportingZip(false);
      setZipProgress('');
    }
  };

  useEffect(() => {
    if (mode !== 'cards') return;
    let active = true;
    const loadVisible = async () => {
      const missing = visibleCards.filter((p) => !qrMapRef.current[p.id]);
      if (missing.length === 0) return;
      const updates: Record<string, string> = {};
      for (const p of missing) {
        updates[p.id] = await generateQrDataUrl(p.qrValue, 320);
      }
      if (active) {
        setQrMap((prev) => ({ ...prev, ...updates }));
      }
    };
    void loadVisible();
    return () => {
      active = false;
    };
  }, [visibleCards, mode]);

  const cardBg = settings.assets.cardBgUrl || DEFAULT_CARD_BG_URL;
  const sideOption = PRINT_SIDE_OPTIONS.find((opt) => opt.id === printSide) ?? PRINT_SIDE_OPTIONS[0];

  const reserveHeaderMm = splitByClass && paperId !== 'pvc_single' ? 9 : 0;
  const batchLayout = useMemo(
    () => getBatchGridLayout(preset, paperId, cardGapMm, reserveHeaderMm),
    [preset, paperId, cardGapMm, reserveHeaderMm]
  );
  const rowsPerPage = batchLayout.rows;
  const cardsPerA4Sheet = batchLayout.perPage;
  const pairsPerRow = preset.widthMm * 2 + 2 <= (batchLayout.paper.widthMm - batchLayout.paper.marginXMm * 2) ? 2 : 1;
  const pairsPerA4Sheet = pairsPerRow * rowsPerPage;

  const frontSheetPages = useMemo(
    () => paginateCards(visibleCards, batchLayout.cols, rowsPerPage),
    [visibleCards, batchLayout.cols, rowsPerPage]
  );
  const duplexFrontPages = frontSheetPages;
  const duplexBackPages = useMemo(
    () => buildDuplexBackPages(visibleCards, batchLayout.cols, rowsPerPage),
    [visibleCards, batchLayout.cols, rowsPerPage]
  );

  // Pure print batch sheets (supports multi-class page break & full filtered batch)
  const batchSheets = useMemo(
    () =>
      buildBatchPrintSheets(
        batchPrintPeople,
        printSide === 'both_paired' ? pairsPerRow : batchLayout.cols,
        rowsPerPage,
        splitByClass && batchLayout.paper.id !== 'pvc_single',
        printSide === 'both_duplex'
      ),
    [batchPrintPeople, printSide, pairsPerRow, batchLayout.cols, batchLayout.paper.id, rowsPerPage, splitByClass]
  );

  const activeSheetCount =
    printSide === 'both_duplex' ? batchSheets.length * 2 : batchSheets.length;

  const handleSinglePhotoUpload = async (person: PersonRecord, file: File) => {
    setUploadingPhotoId(person.id);
    try {
      const dataUrl = await compressCardPhotoFile(file);
      await apiFetch(`/api/people/${person.id}`, {
        method: 'PUT',
        body: JSON.stringify({ photoUrl: dataUrl }),
      });
      await refreshBootstrap();
      toast(`Foto kartu ${person.name} berhasil diunggah.`, 'success');
    } catch (err) {
      toast((err as Error).message || 'Gagal mengunggah foto kartu.', 'error');
    } finally {
      setUploadingPhotoId(null);
    }
  };

  const handleResetPhoto = async (person: PersonRecord) => {
    setUploadingPhotoId(person.id);
    try {
      await apiFetch(`/api/people/${person.id}`, {
        method: 'PUT',
        body: JSON.stringify({ photoUrl: '' }),
      });
      await refreshBootstrap();
      toast(`Foto ${person.name} dikembalikan ke avatar animasi gender.`, 'info');
    } catch (err) {
      toast((err as Error).message || 'Gagal menghapus foto kartu.', 'error');
    } finally {
      setUploadingPhotoId(null);
    }
  };

  const gridColsStyle = {
    gridTemplateColumns: `repeat(${batchLayout.cols}, ${preset.widthMm}mm)`,
    gap: `${batchLayout.gapMm}mm`,
  };

  return (
    <div className="cards-view-root space-y-5">
      {mode === 'cards' && (
        <style>{`@media print { @page { size: ${batchLayout.paper.widthMm}mm ${batchLayout.paper.heightMm}mm; margin: ${batchLayout.paper.marginYMm}mm ${batchLayout.paper.marginXMm}mm; } }`}</style>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {canPrintCards
              ? 'Kartu Identitas QR & Laporan PDF A4'
              : isStaffSupervision
                ? `Laporan Rekap ${session?.assignedClass} (KTU / Kepsek)`
                : 'Laporan PDF Kehadiran A4'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {canPrintCards
              ? 'Cetak kartu QR, unggah foto kartu langsung/massal, unduh ZIP, serta cetak laporan resmi per sesi jam pelajaran.'
              : isStaffSupervision
                ? 'Pantau & unduh laporan resmi kehadiran Dewan Guru dan Staf TU / Tendik dalam format PDF maupun Excel.'
                : 'Cetak laporan resmi kehadiran kelas binaan lengkap dengan filter sesi jam pelajaran.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'cards' && canPrintCards && (
            <>
              {canEditPhotos && (
                <button
                  type="button"
                  onClick={() => setBulkPhotoOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2 text-sm font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-950 transition-colors whitespace-nowrap shrink-0"
                  title="Unggah banyak foto kartu sekaligus (cocokkan otomatis berdasarkan NISN/NIP atau Nama)"
                >
                  <ImagePlus className="h-4 w-4" />
                  Upload Foto
                </button>
              )}
              <button
                type="button"
                disabled={exportingZip || cardFilteredPeople.length === 0}
                onClick={() => void handleExportZip()}
                className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950 transition-colors whitespace-nowrap shrink-0"
                title="Unduh semua kartu sesuai filter aktif dalam format ZIP rapi per kelas"
              >
                <Archive className="h-4 w-4" />
                {exportingZip ? zipProgress || 'Menyiapkan ZIP...' : 'Unduh Foto ZIP'}
              </button>
            </>
          )}
          {mode === 'report' && canExportReports && (
            <>
              <button
                type="button"
                disabled={exportingExcel}
                onClick={() => void handleExportExcel()}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950 transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4" />
                {exportingExcel ? 'Menyiapkan...' : 'Unduh Excel'}
              </button>
              {reportPeriod === 'daily' && (
                <button
                  type="button"
                  disabled={exportingDailyPdf}
                  onClick={() => {
                    setExportingDailyPdf(true);
                    void exportOfficialDailySummaryPdf({
                      settings,
                      date: reportDate,
                      sessionFilter: selectedSession,
                      classFilter: reportScope === 'siswa' ? selectedClass : 'all',
                      people: filteredPeople,
                      attendance,
                    })
                      .then(({ filename, documentId }) =>
                        toast(`Ringkasan PDF resmi ${reportScope} berhasil diunduh: ${filename} (ID: ${documentId})`, 'success')
                      )
                      .catch((err: unknown) =>
                        toast(err instanceof Error ? err.message : 'Gagal membuat PDF harian resmi.', 'error')
                      )
                      .finally(() => setExportingDailyPdf(false));
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-950 transition-colors whitespace-nowrap shrink-0"
                  title="Unduh ringkasan harian resmi PDF lengkap dengan kop madrasah dan tanda tangan digital Kepala Madrasah"
                >
                  <FileText className="h-4 w-4" />
                  {exportingDailyPdf ? 'Menyusun PDF...' : 'Ringkasan PDF Resmi'}
                </button>
              )}
              {reportPeriod === 'monthly' && (
                <button
                  type="button"
                  disabled={exportingMonthlyBundle}
                  onClick={() => void handleExportMonthlyMultiTab()}
                  className="inline-flex items-center gap-2 rounded-lg border border-teal-400 bg-teal-50 px-3.5 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-950 transition-colors whitespace-nowrap shrink-0"
                  title="Unduh Excel bertab terpisah khusus kategori aktif (Siswa / Guru / Tendik)"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  {exportingMonthlyBundle ? 'Menyusun...' : `Rekap ${reportScope === 'siswa' ? 'Siswa' : reportScope === 'guru' ? 'Guru' : 'Tendik'} (.xlsx)`}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            disabled={Boolean(preparingPrint)}
            onClick={() => void handlePrint()}
            className="accent-bg inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {preparingPrint || 'Cetak / Simpan PDF'}
          </button>
        </div>
      </div>

      {/* Mode Switch + Shared Filter */}
      <div className="no-print flex flex-wrap items-center gap-2.5">
        {canPrintCards && (
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('cards')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'cards'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Kartu QR
            </button>
            <button
              type="button"
              onClick={() => setMode('report')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'report'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Laporan Resmi A4
            </button>
          </div>
        )}

        {/* Strict Report Scope Switcher — Guru & Tendik hidden from regular petugas & wali kelas */}
        {mode === 'report' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
            {([
              ...(!isStaffSupervision ? [{ id: 'siswa' as ReportScope, label: 'Laporan Siswa' }] : []),
              ...(canViewStaffReports
                ? [
                    { id: 'guru' as ReportScope, label: 'Dewan Guru' },
                    { id: 'tendik' as ReportScope, label: 'Staf TU / Tendik' },
                  ]
                : []),
            ]).map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  setReportScope(sc.id);
                  if (sc.id !== 'siswa') setSelectedClass('all');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  reportScope === sc.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        )}

        {mode === 'report' && reportScope === 'siswa' && (
          session?.role === 'wali_kelas' && !isStaffSupervision ? (
            <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Kelas: {session.assignedClass}
            </span>
          ) : (
            <select
              aria-label="Filter kelas laporan"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Kelas Siswa</option>
              {classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )
        )}

        {mode === 'report' && (
          <>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
              {([
                { id: 'daily', label: 'Harian' },
                { id: 'weekly', label: 'Mingguan' },
                { id: 'monthly', label: 'Bulanan' },
                { id: 'individual', label: 'Per Orang' },
              ] as Array<{ id: ReportPeriod; label: string }>).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setReportPeriod(p.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    reportPeriod === p.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter sesi jam pelajaran"
              value={selectedSession}
              onChange={(e) => setSelectedSession(e.target.value as 'all' | LessonSessionId)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="all">Semua Sesi Jam</option>
              {sessionOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.shortLabel} ({opt.timeHint})
                </option>
              ))}
            </select>

            {reportPeriod === 'monthly' ? (
              <>
                <input
                  type="month"
                  aria-label="Bulan laporan"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setMonthlyLayout('summary')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      monthlyLayout === 'summary'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Ringkasan
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonthlyLayout('matrix')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      monthlyLayout === 'matrix'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Matriks Tanggal
                  </button>
                </div>
              </>
            ) : reportPeriod === 'individual' ? (
              <div className="flex flex-wrap items-center gap-2 w-full pt-1">
                <input
                  type="text"
                  aria-label="Cari nama siswa atau guru"
                  placeholder="Cari nama / NISN / NIP..."
                  value={personSearch}
                  onChange={(e) => setPersonSearch(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm w-48 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  aria-label="Pilih orang"
                  value={activePerson?.id ?? ''}
                  onChange={(e) => setSelectedPersonId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm max-w-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {searchablePeople.length === 0 ? (
                    <option value="">Tidak ada data cocok</option>
                  ) : (
                    searchablePeople.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({getPersonTypeShortLabel(p.type)} · {p.className})
                      </option>
                    ))
                  )}
                </select>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="Tanggal mulai"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                  <span className="text-xs text-slate-500">s.d.</span>
                  <input
                    type="date"
                    aria-label="Tanggal selesai"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRangeStart(addDaysIso(today, -6));
                      setRangeEnd(today);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    7 Hari
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRangeStart(`${today.slice(0, 7)}-01`);
                      setRangeEnd(today);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Bulan Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRangeStart(addDaysIso(today, -179));
                      setRangeEnd(today);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Semester
                  </button>
                </div>
              </div>
            ) : (
              <input
                type="date"
                aria-label={reportPeriod === 'weekly' ? 'Pilih tanggal acuan minggu' : 'Tanggal laporan'}
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            )}
          </>
        )}
      </div>

      {/* Mode 1: QR Cards Print Settings + Preview */}
      {mode === 'cards' ? (
        <div className="space-y-5">
          {/* Print Side & Card Size Panel */}
          <section className="no-print rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            {/* 1. Sisi Cetak */}
            <div className="space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Mode Sisi Cetak
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {sideOption.hint}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {PRINT_SIDE_OPTIONS.map((opt) => {
                  const active = printSide === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPrintSide(opt.id)}
                      className={`text-left rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg accent-text font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Ukuran Kartu */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Ukuran &amp; Jenis Kartu
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {preset.description}
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
                {CARD_SIZE_PRESETS.map((item) => {
                  const active = sizeId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectSize(item.id)}
                      className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg'
                          : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p
                        className={`text-xs font-semibold leading-tight ${
                          active ? 'accent-text' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {item.shortLabel}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.dimensionLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Multi-Select Kelas Spesifik & Tingkat */}
            <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Saringan Kelas Spesifik (Multi-Pilih)
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { id: 'ALL', label: 'Semua' },
                    { id: 'X', label: 'Kelas X' },
                    { id: 'XI', label: 'Kelas XI' },
                    { id: 'XII', label: 'Kelas XII' },
                    ...(canViewStaffReports ? [{ id: 'STAFF' as const, label: 'Guru & Tendik' }] : []),
                    { id: 'CLEAR', label: 'Bersihkan' },
                  ] as const).map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => applyGradeSelection(btn.id)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                {cardClassCounts.map((cls) => {
                  const active = selectedCardClasses.includes(cls.name);
                  return (
                    <button
                      key={cls.name}
                      type="button"
                      onClick={() => toggleCardClass(cls.name)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'accent-border accent-soft-bg accent-text font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <span>{cls.name}</span>
                      <span className="font-mono text-[10px] opacity-75">{cls.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Tata Letak Kertas Batch KTP / ID Card */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-slate-100 dark:border-slate-800 pt-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Ukuran Kertas Cetak Massal
                </label>
                <select
                  aria-label="Ukuran kertas cetak massal"
                  value={paperId}
                  onChange={(e) => setPaperId(e.target.value as CardPaperPresetId)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {CARD_PAPER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">{batchLayout.paper.description}</p>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Jarak Antar Kartu
                </label>
                <select
                  aria-label="Jarak antar kartu"
                  value={cardGapMm}
                  disabled={paperId === 'pvc_single'}
                  onChange={(e) => setCardGapMm(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                >
                  {CARD_GAP_OPTIONS.map((g) => (
                    <option key={g.value} value={g.value}>{g.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Cakupan Cetak
                </label>
                <select
                  aria-label="Cakupan cetak"
                  value={printScope}
                  onChange={(e) => setPrintScope(e.target.value as 'all_filtered' | 'current_page')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="all_filtered">Seluruh Hasil Filter ({cardFilteredPeople.length} kartu)</option>
                  <option value="current_page">Halaman Pratinjau Ini ({visibleCards.length} kartu)</option>
                </select>
              </div>
            </div>

            {/* 5. Filter Cepat & Paginasi Ringan */}
            <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-3.5">
              <input
                type="text"
                aria-label="Cari nama, NISN, atau NIP kartu"
                placeholder="Cari nama / NISN / NIP..."
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm w-full sm:w-56 dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                aria-label="Filter tipe anggota kartu"
                value={cardTypeFilter}
                onChange={(e) => setCardTypeFilter(e.target.value as 'all' | PersonType)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="all">Semua Tipe</option>
                <option value="siswa">Siswa</option>
                {canViewStaffReports && <option value="guru">Guru</option>}
                {canViewStaffReports && <option value="tendik">Staf TU / Tendik</option>}
              </select>
              <select
                aria-label="Jumlah kartu per halaman pratinjau"
                value={cardPageSize}
                onChange={(e) => setCardPageSize(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value={10}>10 kartu (1 lembar KTP)</option>
                <option value={20}>20 kartu (Ringan)</option>
                <option value={40}>40 kartu</option>
                <option value={0}>Tampilkan semua</option>
              </select>
              {(cardSearch || cardTypeFilter !== 'all' || selectedClass !== 'all' || selectedCardClasses.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setCardSearch('');
                    setCardTypeFilter('all');
                    setSelectedClass('all');
                    setSelectedCardClasses([]);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 underline"
                >
                  Reset filter
                </button>
              )}
              <span className="ml-auto font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Batch: {batchPrintPeople.length} kartu · {activeSheetCount} hal. ({batchLayout.paper.shortLabel})
              </span>
            </div>

            {/* 6. Opsi Panduan & Ringkasan */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCutGuide}
                    onChange={(e) => setShowCutGuide(e.target.checked)}
                  />
                  Garis potong &amp; lipat
                </label>
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSlotGuide}
                    onChange={(e) => setShowSlotGuide(e.target.checked)}
                  />
                  Panduan lubang tali / gantungan
                </label>
                {paperId !== 'pvc_single' && (
                  <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={splitByClass}
                      onChange={(e) => setSplitByClass(e.target.checked)}
                    />
                    Pisah halaman per kelas
                  </label>
                )}
              </div>
              <p className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Pratinjau {visibleCardStart}–{visibleCardEnd}/{cardFilteredPeople.length} ·{' '}
                {printSide === 'both_paired'
                  ? `${pairsPerA4Sheet} pasang/hal`
                  : `${cardsPerA4Sheet} kartu/hal`}{' '}
                ({activeSheetCount} hal. cetak)
              </p>
            </div>
          </section>

          {/* Pagination Bar (Top) */}
          {cardFilteredPeople.length > 0 && cardPageSize > 0 && totalCardPages > 1 && (
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-500 dark:text-slate-400">
                Pratinjau dibuat bertahap agar ringan dibuka. Tombol <strong>Unduh Foto ZIP</strong> tetap mengekspor seluruh <strong>{cardFilteredPeople.length}</strong> kartu sesuai filter.
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={safeCardPage <= 1}
                  onClick={() => setCardPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Sebelumnya
                </button>
                <span className="font-mono px-2 text-slate-600 dark:text-slate-300">
                  {safeCardPage} / {totalCardPages}
                </span>
                <button
                  type="button"
                  disabled={safeCardPage >= totalCardPages}
                  onClick={() => setCardPage((p) => Math.min(totalCardPages, p + 1))}
                  className="rounded-md border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}

          {/* Screen Preview Only (hidden when printing so only clean multi-card A4 sheets print) */}
          <div className="no-print">
          {cardFilteredPeople.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              Tidak ada data siswa, guru, atau tendik aktif yang cocok dengan filter kartu ini.
            </div>
          ) : printSide === 'front' ? (
            <div className="flex flex-wrap gap-4">
              {visibleCards.map((p) => (
                <QrCardFront
                  key={p.id}
                  person={p}
                  settings={settings}
                  preset={preset}
                  cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                  qrDataUrl={qrMap[p.id]}
                  showCutGuide={showCutGuide}
                  showSlotGuide={showSlotGuide}
                  canEditPhoto={canPrintCards}
                  uploadingPhoto={uploadingPhotoId === p.id}
                  onUploadPhoto={(f) => void handleSinglePhotoUpload(p, f)}
                  onResetPhoto={() => void handleResetPhoto(p)}
                />
              ))}
            </div>
          ) : printSide === 'both_paired' ? (
            <div className="flex flex-col gap-5 print:gap-3">
              {visibleCards.map((p) => (
                <div
                  key={p.id}
                  className="print-break-inside-avoid flex flex-wrap items-start gap-2 sm:gap-0 print:flex-nowrap print:gap-0"
                >
                  <div className="flex flex-col items-center">
                    <span className="no-print text-[10px] font-medium text-slate-400 mb-1">
                      Depan
                    </span>
                    <QrCardFront
                      person={p}
                      settings={settings}
                      preset={preset}
                      cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                      qrDataUrl={qrMap[p.id]}
                      showCutGuide={showCutGuide}
                      showSlotGuide={showSlotGuide}
                      canEditPhoto={canPrintCards}
                      uploadingPhoto={uploadingPhotoId === p.id}
                      onUploadPhoto={(f) => void handleSinglePhotoUpload(p, f)}
                      onResetPhoto={() => void handleResetPhoto(p)}
                    />
                  </div>
                  {/* Vertical fold guide between paired faces */}
                  <div
                    className={`hidden sm:flex print:flex self-stretch justify-center pt-5 print:pt-0 ${
                      showCutGuide ? 'w-3' : 'w-2'
                    }`}
                    aria-hidden="true"
                  >
                    {showCutGuide && (
                      <div className="h-full border-l border-dotted border-slate-400" />
                    )}
                  </div>
                  <div className="flex flex-col items-center">
                    <span className="no-print text-[10px] font-medium text-slate-400 mb-1">
                      Belakang
                    </span>
                    <QrCardBack
                      person={p}
                      settings={settings}
                      preset={preset}
                      cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                      showCutGuide={showCutGuide}
                      showSlotGuide={showSlotGuide}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* both_duplex: alternating A4 Front page & Horizontally Mirrored Back page */
            <div className="space-y-8 print:space-y-0">
              {duplexFrontPages.map((pagePeople, pageIdx) => {
                const backRows = duplexBackPages[pageIdx] ?? [];
                return (
                  <div key={`duplex-sheet-${pageIdx}`} className="space-y-6 print:space-y-0">
                    {/* Front Page */}
                    <section className={pageIdx > 0 ? 'print-page-break' : ''}>
                      <div className="no-print flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 mb-3">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Lembar {pageIdx + 1} — Sisi Depan (Halaman ganjil)
                        </p>
                        <span className="font-mono text-[11px] text-slate-500">
                          {pagePeople.length} kartu · {preset.duplexCols} kolom
                        </span>
                      </div>
                      <div
                        className="overflow-x-auto pb-2 print:overflow-visible print:pb-0"
                      >
                        <div className="grid gap-3 w-fit" style={gridColsStyle}>
                          {pagePeople.map((p) => (
                            <QrCardFront
                              key={`f-${p.id}`}
                              person={p}
                              settings={settings}
                              preset={preset}
                              cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                              qrDataUrl={qrMap[p.id]}
                              showCutGuide={showCutGuide}
                              showSlotGuide={showSlotGuide}
                              canEditPhoto={canPrintCards}
                              uploadingPhoto={uploadingPhotoId === p.id}
                              onUploadPhoto={(f) => void handleSinglePhotoUpload(p, f)}
                              onResetPhoto={() => void handleResetPhoto(p)}
                            />
                          ))}
                        </div>
                      </div>
                    </section>

                    {/* Mirrored Back Page */}
                    <section className="print-page-break">
                      <div className="no-print flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 mb-3">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Lembar {pageIdx + 1} — Sisi Belakang (Halaman genap, dibalik otomatis per baris)
                        </p>
                        <span className="text-[11px] text-slate-500">
                          Cetak bolak-balik: balik sisi panjang
                        </span>
                      </div>
                      <div
                        className="overflow-x-auto pb-2 print:overflow-visible print:pb-0"
                      >
                        <div className="grid gap-3 w-fit" style={gridColsStyle}>
                          {backRows.flat().map((p, slotIdx) =>
                            p ? (
                              <QrCardBack
                                key={`b-${p.id}`}
                                person={p}
                                settings={settings}
                                preset={preset}
                                cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                                showCutGuide={showCutGuide}
                                showSlotGuide={showSlotGuide}
                              />
                            ) : (
                              <div
                                key={`empty-${pageIdx}-${slotIdx}`}
                                aria-hidden="true"
                                style={{
                                  width: `${preset.widthMm}mm`,
                                  height: `${preset.heightMm}mm`,
                                }}
                              />
                            )
                          )}
                        </div>
                      </div>
                    </section>
                  </div>
                );
              })}
            </div>
          )}
          </div>

          {/* Dedicated Pure Print Output — Batch KTP/ID sheets with optional per-class separation */}
          {batchPrintPeople.length > 0 && (
            <div className="card-print-only" aria-hidden="true">
              {printSide === 'front' &&
                batchSheets.map((sheet, sheetIdx) => (
                  <div key={`print-front-${sheetIdx}`} className="card-print-page">
                    {sheet.label && paperId !== 'pvc_single' && (
                      <div className="w-full text-[9px] font-semibold text-slate-600 flex justify-between px-1 pb-1.5 border-b border-slate-300 mb-2">
                        <span>{settings.schoolName} — {sheet.label}</span>
                        <span>Hal. {sheet.pageIndexInGroup}/{sheet.totalPagesInGroup} · {sheet.items.length} kartu</span>
                      </div>
                    )}
                    <div className="card-print-grid" style={gridColsStyle}>
                      {sheet.items.map((p) => (
                        <QrCardFront
                          key={`pf-${p.id}`}
                          person={p}
                          settings={settings}
                          preset={preset}
                          cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                          qrDataUrl={qrMap[p.id]}
                          showCutGuide={showCutGuide}
                          showSlotGuide={showSlotGuide}
                        />
                      ))}
                    </div>
                  </div>
                ))}

              {printSide === 'both_paired' &&
                batchSheets.map((sheet, sheetIdx) => (
                  <div key={`print-paired-${sheetIdx}`} className="card-print-page">
                    {sheet.label && paperId !== 'pvc_single' && (
                      <div className="w-full text-[9px] font-semibold text-slate-600 flex justify-between px-1 pb-1.5 border-b border-slate-300 mb-2">
                        <span>{settings.schoolName} — {sheet.label}</span>
                        <span>Hal. {sheet.pageIndexInGroup}/{sheet.totalPagesInGroup} · {sheet.items.length} pasang</span>
                      </div>
                    )}
                    <div className="card-print-paired-grid">
                      {sheet.items.map((p) => (
                        <div
                          key={`pp-${p.id}`}
                          className="print-break-inside-avoid flex flex-nowrap items-start shrink-0"
                        >
                          <QrCardFront
                            person={p}
                            settings={settings}
                            preset={preset}
                            cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                            qrDataUrl={qrMap[p.id]}
                            showCutGuide={showCutGuide}
                            showSlotGuide={showSlotGuide}
                          />
                          <div
                            className={`flex self-stretch justify-center ${
                              showCutGuide ? 'w-[2mm]' : 'w-[1mm]'
                            }`}
                          >
                            {showCutGuide && (
                              <div className="h-full border-l border-dotted border-slate-500" />
                            )}
                          </div>
                          <QrCardBack
                            person={p}
                            settings={settings}
                            preset={preset}
                            cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                            showCutGuide={showCutGuide}
                            showSlotGuide={showSlotGuide}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

              {printSide === 'both_duplex' &&
                batchSheets.flatMap((sheet, sheetIdx) => {
                  const backRows = sheet.backRows ?? [];
                  return [
                    <div key={`print-df-${sheetIdx}`} className="card-print-page">
                      {sheet.label && paperId !== 'pvc_single' && (
                        <div className="w-full text-[9px] font-semibold text-slate-600 flex justify-between px-1 pb-1.5 border-b border-slate-300 mb-2">
                          <span>{settings.schoolName} — {sheet.label} (DEPAN)</span>
                          <span>Hal. {sheet.pageIndexInGroup}/{sheet.totalPagesInGroup}</span>
                        </div>
                      )}
                      <div className="card-print-grid" style={gridColsStyle}>
                        {sheet.items.map((p) => (
                          <QrCardFront
                            key={`pdf-${p.id}`}
                            person={p}
                            settings={settings}
                            preset={preset}
                            cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                            qrDataUrl={qrMap[p.id]}
                            showCutGuide={showCutGuide}
                            showSlotGuide={showSlotGuide}
                          />
                        ))}
                      </div>
                    </div>,
                    <div key={`print-db-${sheetIdx}`} className="card-print-page">
                      {sheet.label && paperId !== 'pvc_single' && (
                        <div className="w-full text-[9px] font-semibold text-slate-600 flex justify-between px-1 pb-1.5 border-b border-slate-300 mb-2">
                          <span>{settings.schoolName} — {sheet.label} (BELAKANG)</span>
                          <span>Hal. {sheet.pageIndexInGroup}/{sheet.totalPagesInGroup}</span>
                        </div>
                      )}
                      <div className="card-print-grid" style={gridColsStyle}>
                        {backRows.flat().map((p, slotIdx) =>
                          p ? (
                            <QrCardBack
                              key={`pdb-${p.id}`}
                              person={p}
                              settings={settings}
                              preset={preset}
                              cardBg={resolveCardDesign(settings, p.type).bgUrl || cardBg}
                              showCutGuide={showCutGuide}
                              showSlotGuide={showSlotGuide}
                            />
                          ) : (
                            <div
                              key={`pempty-${sheetIdx}-${slotIdx}`}
                              style={{
                                width: `${preset.widthMm}mm`,
                                height: `${preset.heightMm}mm`,
                              }}
                            />
                          )
                        )}
                      </div>
                    </div>,
                  ];
                })}
            </div>
          )}

          {/* Pagination Bar (Bottom) */}
          {cardFilteredPeople.length > 0 && cardPageSize > 0 && totalCardPages > 1 && (
            <div className="no-print flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="font-mono text-slate-500 dark:text-slate-400">
                {visibleCardStart}–{visibleCardEnd} dari {cardFilteredPeople.length} kartu
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeCardPage <= 1}
                  onClick={() => setCardPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Sebelumnya
                </button>
                <span className="font-mono px-2 text-slate-600 dark:text-slate-300">
                  {safeCardPage} / {totalCardPages}
                </span>
                <button
                  type="button"
                  disabled={safeCardPage >= totalCardPages}
                  onClick={() => setCardPage((p) => Math.min(totalCardPages, p + 1))}
                  className="rounded-md border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Mode 2: Official A4 Report */
        <div className="rounded-xl border border-slate-300 bg-white text-slate-900 p-8 print:border-0 print:px-[4mm] print:py-[3mm]">
          {/* Official Letterhead (Full Uploaded Kop Surat OR Dynamic Text Letterhead) */}
          {settings.headerUseFullImage && settings.assets.headerBgUrl ? (
            <div className="mb-5">
              <img
                src={settings.assets.headerBgUrl}
                alt={`Kop Surat ${settings.schoolName}`}
                referrerPolicy="no-referrer"
                className="w-full h-auto max-h-60 object-contain block mx-auto"
              />
            </div>
          ) : (
            <div
              className="flex items-center gap-4 border-b-2 border-slate-900 pb-4 mb-5 rounded-t-lg px-2 pt-2"
              style={
                settings.assets.headerBgUrl
                  ? {
                      backgroundImage: `linear-gradient(rgba(255,255,255,0.88), rgba(255,255,255,0.92)), url(${settings.assets.headerBgUrl})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }
                  : undefined
              }
            >
              {settings.assets.logoUrl && (
                <img
                  src={settings.assets.logoUrl}
                  alt="Logo Sekolah"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 object-contain shrink-0"
                />
              )}
              <div className="flex-1 text-center">
                {settings.foundationName && (
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    {settings.foundationName}
                  </p>
                )}
                <h3 className="text-xl font-bold text-slate-900 tracking-tight uppercase">
                  {settings.schoolName}
                </h3>
                <p className="text-xs text-slate-600">{settings.schoolAddress}</p>
                <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                  NPSN: {settings.npsn}
                  {settings.nsm ? ` · NSM: ${settings.nsm}` : ''}
                  {settings.schoolEmail ? ` · Email: ${settings.schoolEmail}` : ''}
                </p>
              </div>
              <div className="w-16 shrink-0" />
            </div>
          )}

          <div className="text-center mb-5">
            <h4 className="text-base font-bold underline">
              {reportPeriod === 'daily'
                ? 'LAPORAN REKAPITULASI KEHADIRAN HARIAN'
                : reportPeriod === 'weekly'
                  ? 'LAPORAN REKAPITULASI KEHADIRAN MINGGUAN'
                  : reportPeriod === 'individual'
                    ? 'LAPORAN KEHADIRAN INDIVIDUAL (PER ORANG)'
                    : 'LAPORAN REKAPITULASI KEHADIRAN BULANAN'}
            </h4>
            <p className="text-xs text-slate-600 mt-1">
              {reportPeriod === 'daily' ? (
                <>
                  Tanggal: <span className="font-mono font-semibold">{formatIndoDate(reportDate)}</span> ({dailyDayStatus.statusLabel})
                </>
              ) : reportPeriod === 'weekly' ? (
                <>
                  Periode: <span className="font-mono font-semibold">{weeklyDates[0]} s.d. {weeklyDates[6]}</span> ·{' '}
                  <strong>{periodRecap?.effectiveDates.length ?? 0} Hari Efektif</strong>
                </>
              ) : reportPeriod === 'individual' && individualReport ? (
                <>
                  Periode: <span className="font-mono font-semibold">{formatIndoDate(individualReport.start, false)} s.d. {formatIndoDate(individualReport.end, false)}</span> ·{' '}
                  <strong>{individualReport.summary.effectiveDaysCount} Hari Efektif</strong>
                </>
              ) : (
                <>
                  Bulan: <strong>{formatIndoMonth(reportMonth)}</strong> ·{' '}
                  <strong>{periodRecap?.effectiveDates.length ?? 0} Hari Efektif</strong> (dari {periodRecap?.dates.length ?? 0} hari)
                </>
              )}{' '}
              · Sesi: <strong>{selectedSession === 'all' ? 'Semua Sesi' : getLessonSessionLabel(selectedSession, settings.lessonSessions)}</strong>
              {reportPeriod !== 'individual' && (
                <>
                  {' '}· Kategori: <strong>{reportScope === 'siswa' ? 'Siswa' : reportScope === 'guru' ? 'Dewan Guru' : 'Staf TU / Tendik'}</strong>
                  {reportScope === 'siswa' && (
                    <> · Kelas: <strong>{selectedClass === 'all' ? 'Semua Kelas' : selectedClass}</strong></>
                  )}
                </>
              )}{' '}
              · TA {settings.academicYear}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Hari Masuk Efektif: <strong>{formatEffectiveDaysSummary(effectiveDays)}</strong>
              {periodRecap && periodRecap.holidayDates.length > 0 && (
                <> · Libur Kalender: <strong>{periodRecap.holidayDates.length} hari</strong></>
              )}
              {reportPeriod === 'individual' && individualReport && individualReport.summary.holidayCount > 0 && (
                <> · Libur dalam Periode: <strong>{individualReport.summary.holidayCount} hari</strong></>
              )}
            </p>
          </div>

          {reportPeriod === 'daily' ? (() => {
            const totalDaily = reportRows.length;
            const dailyTotalPages = reportPageSize > 0 ? Math.max(1, Math.ceil(totalDaily / reportPageSize)) : 1;
            const safeDailyPage = Math.min(reportPage, dailyTotalPages);
            const shownDailyRows =
              isPrinting || reportPageSize <= 0
                ? reportRows
                : reportRows.slice((safeDailyPage - 1) * reportPageSize, safeDailyPage * reportPageSize);
            return (
              <div className="rounded-lg border border-slate-300 overflow-hidden print:border-0 print:rounded-none">
                <div className="max-h-[62vh] overflow-auto print:max-h-none print:overflow-visible">
                  <table className="w-full border-collapse border border-slate-400 text-xs">
                    <thead className="sticky top-0 z-10 print:static">
                      <tr className="bg-slate-100">
                        <th className="border border-slate-400 px-2 py-2 text-center w-10">No</th>
                        <th className="border border-slate-400 px-2.5 py-2 text-left">NISN / NIP</th>
                        <th className="border border-slate-400 px-2.5 py-2 text-left">Nama Lengkap</th>
                        <th className="border border-slate-400 px-2.5 py-2 text-left">Tipe / Unit</th>
                        <th className="border border-slate-400 px-2 py-2 text-center">Sesi</th>
                        <th className="border border-slate-400 px-2 py-2 text-center">Masuk</th>
                        <th className="border border-slate-400 px-2 py-2 text-center">Pulang</th>
                        <th className="border border-slate-400 px-2.5 py-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownDailyRows.map((row) => (
                        <tr key={row.person.id}>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{row.no}</td>
                          <td className="border border-slate-400 px-2.5 py-1.5 font-mono">{row.person.code}</td>
                          <td className="border border-slate-400 px-2.5 py-1.5 font-medium">{row.person.name}</td>
                          <td className="border border-slate-400 px-2.5 py-1.5">
                            {getPersonTypeShortLabel(row.person.type)} · {row.person.className}
                          </td>
                          <td className="border border-slate-400 px-2 py-1.5 text-center">{row.sessionLabel}</td>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{row.checkIn}</td>
                          <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{row.checkOut}</td>
                          <td className="border border-slate-400 px-2.5 py-1.5 text-center font-semibold">{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  totalItems={totalDaily}
                  page={safeDailyPage}
                  pageSize={reportPageSize}
                  pageSizeOptions={REPORT_PAGE_SIZE_OPTIONS}
                  onPageChange={setReportPage}
                  onPageSizeChange={(next) => {
                    setReportPageSize(next);
                    setReportPage(1);
                  }}
                  unitLabel="baris"
                />
              </div>
            );
          })() : reportPeriod === 'weekly' && periodRecap ? (() => {
            const totalWeekly = periodRecap.rows.length;
            const weeklyTotalPages = reportPageSize > 0 ? Math.max(1, Math.ceil(totalWeekly / reportPageSize)) : 1;
            const safeWeeklyPage = Math.min(reportPage, weeklyTotalPages);
            const shownWeeklyRows =
              isPrinting || reportPageSize <= 0
                ? periodRecap.rows
                : periodRecap.rows.slice((safeWeeklyPage - 1) * reportPageSize, safeWeeklyPage * reportPageSize);
            return (
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-300 overflow-hidden print:border-0 print:rounded-none">
                  <div className="max-h-[62vh] overflow-auto print:max-h-none print:overflow-visible">
                    <table className="w-full border-collapse border border-slate-400 text-[11px]">
                      <thead className="sticky top-0 z-10 print:static">
                        <tr className="bg-slate-100">
                          <th className="border border-slate-400 px-1.5 py-2 text-center w-8">No</th>
                          <th className="border border-slate-400 px-2 py-2 text-left">Nama Lengkap</th>
                          <th className="border border-slate-400 px-2 py-2 text-left">Unit</th>
                          {periodRecap.dayStatuses.map((ds) => (
                            <th
                              key={ds.date}
                              title={ds.statusLabel}
                              className={`border border-slate-400 px-1 py-1.5 text-center w-12 ${
                                ds.isEffective ? '' : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              <span className="block font-bold">{ds.shortDay}</span>
                              <span className="block font-mono text-[10px] font-normal">{ds.date.slice(8)}</span>
                            </th>
                          ))}
                          <th className="border border-slate-400 px-1.5 py-2 text-center">H/P</th>
                          <th className="border border-slate-400 px-1.5 py-2 text-center">T</th>
                          <th className="border border-slate-400 px-1.5 py-2 text-center">I</th>
                          <th className="border border-slate-400 px-1.5 py-2 text-center">S</th>
                          <th className="border border-slate-400 px-1.5 py-2 text-center">A</th>
                          <th className="border border-slate-400 px-1.5 py-2 text-center">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shownWeeklyRows.map((row) => (
                          <tr key={row.person.id}>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">{row.no}</td>
                            <td className="border border-slate-400 px-2 py-1.5 font-medium whitespace-nowrap">{row.person.name}</td>
                            <td className="border border-slate-400 px-2 py-1.5 whitespace-nowrap">
                              {getPersonTypeShortLabel(row.person.type)} · {row.person.className}
                            </td>
                            {periodRecap.dayStatuses.map((ds) => {
                              const code = row.cells[ds.date] ?? '·';
                              const pBadge = row.partialBadges[ds.date] ?? '';
                              const pNote = row.partialNotes[ds.date] ?? '';
                              return (
                                <td
                                  key={ds.date}
                                  title={pNote || ds.statusLabel}
                                  className={`border border-slate-400 px-1 py-1.5 text-center font-mono ${cellBadgeClass(code)}`}
                                >
                                  <span>{code}</span>
                                  {pBadge && (
                                    <span className="block text-[8px] font-bold text-amber-700 leading-tight">
                                      {pBadge}
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono font-semibold">{row.hadir + row.pulang}</td>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">{row.terlambat}</td>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">{row.izin}</td>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">{row.sakit}</td>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono text-rose-700">{row.alpha}</td>
                            <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono font-bold">{row.rate}%</td>
                          </tr>
                        ))}
                        <tr className="bg-slate-100 font-bold">
                          <td colSpan={10} className="border border-slate-400 px-2 py-1.5 text-right">
                            TOTAL / RATA-RATA MINGGUAN
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">
                            {periodRecap.totals.hadir + periodRecap.totals.pulang}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">
                            {periodRecap.totals.terlambat}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">
                            {periodRecap.totals.izin}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">
                            {periodRecap.totals.sakit}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono text-rose-700">
                            {periodRecap.totals.alpha}
                          </td>
                          <td className="border border-slate-400 px-1.5 py-1.5 text-center font-mono">
                            {periodRecap.totals.avgRate}%
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    totalItems={totalWeekly}
                    page={safeWeeklyPage}
                    pageSize={reportPageSize}
                    pageSizeOptions={REPORT_PAGE_SIZE_OPTIONS}
                    onPageChange={setReportPage}
                    onPageSizeChange={(next) => {
                      setReportPageSize(next);
                      setReportPage(1);
                    }}
                    unitLabel="baris"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  Aturan hitung: <strong>Dianggap Hadir</strong> bila tercatat <strong>H</strong> (Hadir), <strong>P</strong> (Pulang), atau <strong>T</strong> (Terlambat) — termasuk bila terdapat <strong>Izin (+I)</strong> atau <strong>Sakit (+S)</strong> di awal, tengah, atau akhir sesi (dicatat terpisah sebagai keterangan sesi). <strong>I</strong>=Izin Penuh, <strong>S</strong>=Sakit Penuh, <strong>A</strong>=Alpha (hari efektif s.d. hari ini), <strong>L</strong>=Libur, <strong>·</strong>=Belum berlangsung.
                  {(periodRecap.totals.izinSesi > 0 || periodRecap.totals.sakitSesi > 0)
                    ? ` · Total parsial minggu ini: ${periodRecap.totals.izinSesi} sesi Izin, ${periodRecap.totals.sakitSesi} sesi Sakit.`
                    : ''}
                </p>
              </div>
            );
          })() : periodRecap ? (() => {
            const totalMonthly = periodRecap.rows.length;
            const monthlyTotalPages = reportPageSize > 0 ? Math.max(1, Math.ceil(totalMonthly / reportPageSize)) : 1;
            const safeMonthlyPage = Math.min(reportPage, monthlyTotalPages);
            const shownMonthlyRows =
              isPrinting || reportPageSize <= 0
                ? periodRecap.rows
                : periodRecap.rows.slice((safeMonthlyPage - 1) * reportPageSize, safeMonthlyPage * reportPageSize);
            return (
              <div className="space-y-3">
                <div className="rounded-lg border border-slate-300 overflow-hidden print:border-0 print:rounded-none">
                  <div className="max-h-[62vh] overflow-auto print:max-h-none print:overflow-visible">
                    {monthlyLayout === 'summary' ? (
                      <table className="w-full border-collapse border border-slate-400 text-xs">
                        <thead className="sticky top-0 z-10 print:static">
                          <tr className="bg-slate-100">
                            <th className="border border-slate-400 px-2 py-2 text-center w-9">No</th>
                            <th className="border border-slate-400 px-2 py-2 text-left">NISN / NIP</th>
                            <th className="border border-slate-400 px-2 py-2 text-left">Nama Lengkap</th>
                            <th className="border border-slate-400 px-2 py-2 text-left">Tipe / Unit</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Hadir/P</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Terlambat</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Izin</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Sakit</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Alpha</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">Efektif</th>
                            <th className="border border-slate-400 px-2 py-2 text-center">%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shownMonthlyRows.map((row) => (
                            <tr key={row.person.id}>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{row.no}</td>
                              <td className="border border-slate-400 px-2 py-1.5 font-mono">{row.person.code}</td>
                              <td className="border border-slate-400 px-2 py-1.5 font-medium">{row.person.name}</td>
                              <td className="border border-slate-400 px-2 py-1.5">
                                {getPersonTypeShortLabel(row.person.type)} · {row.person.className}
                              </td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-emerald-800 font-semibold">
                                {row.hadir + row.pulang}
                              </td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-amber-800">{row.terlambat}</td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-blue-800">{row.izin}</td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-sky-800">{row.sakit}</td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-rose-700 font-semibold">{row.alpha}</td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{row.effectiveTotal}</td>
                              <td className="border border-slate-400 px-2 py-1.5 text-center font-mono font-bold">{row.rate}%</td>
                            </tr>
                          ))}
                          <tr className="bg-slate-100 font-bold">
                            <td colSpan={4} className="border border-slate-400 px-2 py-1.5 text-right">
                              TOTAL / RATA-RATA BULANAN
                            </td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">
                              {periodRecap.totals.hadir + periodRecap.totals.pulang}
                            </td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{periodRecap.totals.terlambat}</td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{periodRecap.totals.izin}</td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{periodRecap.totals.sakit}</td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono text-rose-700">{periodRecap.totals.alpha}</td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{periodRecap.elapsedEffectiveDates.length}</td>
                            <td className="border border-slate-400 px-2 py-1.5 text-center font-mono">{periodRecap.totals.avgRate}%</td>
                          </tr>
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full border-collapse border border-slate-400 text-[9px]">
                        <thead className="sticky top-0 z-10 print:static">
                          <tr className="bg-slate-100">
                            <th className="border border-slate-400 px-1 py-1 text-center w-6">No</th>
                            <th className="border border-slate-400 px-1.5 py-1 text-left min-w-[120px]">Nama</th>
                            {periodRecap.dayStatuses.map((ds) => (
                              <th
                                key={ds.date}
                                title={ds.statusLabel}
                                className={`border border-slate-400 px-0.5 py-1 text-center font-mono ${
                                  ds.isEffective ? '' : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {Number(ds.date.slice(8))}
                              </th>
                            ))}
                            <th className="border border-slate-400 px-1 py-1 text-center">H</th>
                            <th className="border border-slate-400 px-1 py-1 text-center">I/S</th>
                            <th className="border border-slate-400 px-1 py-1 text-center">A</th>
                            <th className="border border-slate-400 px-1 py-1 text-center">%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {shownMonthlyRows.map((row) => (
                            <tr key={row.person.id}>
                              <td className="border border-slate-400 px-1 py-1 text-center font-mono">{row.no}</td>
                              <td className="border border-slate-400 px-1.5 py-1 font-medium truncate max-w-[140px]">{row.person.name}</td>
                              {periodRecap.dayStatuses.map((ds) => {
                                const code = row.cells[ds.date] ?? '·';
                                const pBadge = row.partialBadges[ds.date] ?? '';
                                const pNote = row.partialNotes[ds.date] ?? '';
                                return (
                                  <td
                                    key={ds.date}
                                    title={pNote || ds.statusLabel}
                                    className={`border border-slate-400 px-0.5 py-1 text-center font-mono ${cellBadgeClass(code)}`}
                                  >
                                    {code}
                                    {pBadge && (
                                      <span className="block text-[7px] font-bold text-amber-700 leading-none">
                                        {pBadge}
                                      </span>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="border border-slate-400 px-1 py-1 text-center font-mono font-semibold">
                                {row.totalPresent}
                              </td>
                              <td className="border border-slate-400 px-1 py-1 text-center font-mono">{row.izin + row.sakit}</td>
                              <td className="border border-slate-400 px-1 py-1 text-center font-mono text-rose-700">{row.alpha}</td>
                              <td className="border border-slate-400 px-1 py-1 text-center font-mono font-bold">{row.rate}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <PaginationBar
                    totalItems={totalMonthly}
                    page={safeMonthlyPage}
                    pageSize={reportPageSize}
                    pageSizeOptions={REPORT_PAGE_SIZE_OPTIONS}
                    onPageChange={setReportPage}
                    onPageSizeChange={(next) => {
                      setReportPageSize(next);
                      setReportPage(1);
                    }}
                    unitLabel="baris"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  Aturan hitung: <strong>Dianggap Hadir</strong> bila tercatat <strong>H</strong>/<strong>P</strong>/<strong>T</strong> (Hadir, Pulang, atau Terlambat) — termasuk bila terdapat <strong>Izin (+I)</strong> atau <strong>Sakit (+S)</strong> di awal, tengah, atau akhir sesi. <strong>I</strong>=Izin Penuh, <strong>S</strong>=Sakit Penuh, <strong>A</strong>=Alpha (hari efektif s.d. hari ini), <strong>L</strong>=Libur, <strong>·</strong>=Belum berlangsung.
                  {(periodRecap.totals.izinSesi > 0 || periodRecap.totals.sakitSesi > 0)
                    ? ` · Parsial bulan ini: ${periodRecap.totals.izinSesi} sesi Izin, ${periodRecap.totals.sakitSesi} sesi Sakit.`
                    : ''}
                </p>
              </div>
            );
          })() : reportPeriod === 'individual' && activePerson && individualReport ? (
            <div className="space-y-4">
              {/* Biodata & Summary Card */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-lg border border-slate-300 bg-slate-50/70 p-4">
                <div className="md:col-span-6 flex items-start gap-3">
                  {isCustomPhotoUrl(activePerson.photoUrl) ? (
                    <img
                      src={activePerson.photoUrl}
                      alt={activePerson.name}
                      referrerPolicy="no-referrer"
                      className="h-16 w-14 rounded-md object-cover border border-slate-300 shrink-0"
                    />
                  ) : (
                    <GenderAvatar
                      gender={activePerson.gender}
                      name={activePerson.name}
                      seed={activePerson.id}
                      animate={false}
                      className="h-16 w-14 rounded-md border border-slate-300 shrink-0"
                    />
                  )}
                  <div className="text-xs space-y-0.5 min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{activePerson.name}</p>
                    <p className="font-mono text-slate-700">
                      {getPersonCodeLabel(activePerson.type)}: {activePerson.code}
                    </p>
                    <p className="text-slate-700">
                      {getPersonTypeLabel(activePerson.type)} · <strong>{activePerson.className}</strong>
                    </p>
                    <p className="text-slate-600 font-mono">
                      WA: {activePerson.phone || '—'}
                      {activePerson.type === 'siswa' && activePerson.parentName
                        ? ` · Wali: ${activePerson.parentName}`
                        : ''}
                    </p>
                    {activePerson.type === 'siswa' && activePerson.homeroomTeacher && (
                      <p className="text-slate-600">Wali Kelas: {activePerson.homeroomTeacher}</p>
                    )}
                  </div>
                </div>
                <div className="md:col-span-6 grid grid-cols-3 sm:grid-cols-6 gap-2 items-center">
                  <div className="rounded border border-slate-300 bg-white px-2 py-2 text-center">
                    <p className="text-[10px] text-slate-500">Efektif</p>
                    <p className="font-mono text-sm font-bold">{individualReport.summary.elapsedEffectiveCount}</p>
                  </div>
                  <div className="rounded border border-emerald-200 bg-emerald-50 px-2 py-2 text-center">
                    <p className="text-[10px] text-emerald-700">Hadir/P</p>
                    <p className="font-mono text-sm font-bold text-emerald-800">{individualReport.summary.hadirPulang}</p>
                  </div>
                  <div className="rounded border border-amber-200 bg-amber-50 px-2 py-2 text-center">
                    <p className="text-[10px] text-amber-700">Telat</p>
                    <p className="font-mono text-sm font-bold text-amber-800">{individualReport.summary.terlambat}</p>
                  </div>
                  <div className="rounded border border-blue-200 bg-blue-50 px-2 py-2 text-center">
                    <p className="text-[10px] text-blue-700">Izin/S</p>
                    <p className="font-mono text-sm font-bold text-blue-800">
                      {individualReport.summary.izin + individualReport.summary.sakit}
                    </p>
                  </div>
                  <div className="rounded border border-rose-200 bg-rose-50 px-2 py-2 text-center">
                    <p className="text-[10px] text-rose-700">Alpha</p>
                    <p className="font-mono text-sm font-bold text-rose-800">{individualReport.summary.alpha}</p>
                  </div>
                  <div className="rounded border border-slate-300 bg-white px-2 py-2 text-center">
                    <p className="text-[10px] text-slate-500">Rate</p>
                    <p className="font-mono text-sm font-bold text-slate-900">{individualReport.summary.rate}%</p>
                  </div>
                </div>
              </div>

              <div className="max-h-[60vh] overflow-auto print:max-h-none print:overflow-visible">
                <table className="w-full border-collapse border border-slate-400 text-xs">
                  <thead className="sticky top-0 z-10 print:static">
                    <tr className="bg-slate-100">
                      <th className="border border-slate-400 px-2 py-2 text-center w-9">No</th>
                      <th className="border border-slate-400 px-2 py-2 text-center">Tanggal</th>
                      <th className="border border-slate-400 px-2 py-2 text-center">Hari</th>
                      <th className="border border-slate-400 px-2.5 py-2 text-left">Sesi / Mapel</th>
                      <th className="border border-slate-400 px-2 py-2 text-center">Masuk</th>
                      <th className="border border-slate-400 px-2 py-2 text-center">Pulang</th>
                      <th className="border border-slate-400 px-2.5 py-2 text-center">Status</th>
                      <th className="border border-slate-400 px-2.5 py-2 text-left">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {individualReport.rows.map((row) => (
                      <tr key={row.date} className={row.isEffective ? '' : 'bg-slate-100/80 text-slate-500'}>
                        <td className="border border-slate-400 px-2 py-1 text-center font-mono">{row.no}</td>
                        <td className="border border-slate-400 px-2 py-1 text-center font-mono whitespace-nowrap">{row.date}</td>
                        <td className="border border-slate-400 px-2 py-1 text-center">{row.dayShort}</td>
                        <td className="border border-slate-400 px-2.5 py-1">{row.sessionLabel}</td>
                        <td className="border border-slate-400 px-2 py-1 text-center font-mono">{row.checkIn}</td>
                        <td className="border border-slate-400 px-2 py-1 text-center font-mono">{row.checkOut}</td>
                        <td
                          className={`border border-slate-400 px-2.5 py-1 text-center font-semibold ${
                            row.status === 'Hadir' || row.status === 'Pulang'
                              ? 'text-emerald-800'
                              : row.status === 'Terlambat'
                                ? 'text-amber-800'
                                : row.status === 'Alpha'
                                  ? 'text-rose-700'
                                  : row.status === 'Izin' || row.status === 'Sakit'
                                    ? 'text-blue-800'
                                    : 'text-slate-500'
                          }`}
                        >
                          {row.status}
                        </td>
                        <td className="border border-slate-400 px-2.5 py-1 text-[11px]">{row.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : reportPeriod === 'individual' ? (
            <div className="rounded-lg border border-slate-200 p-8 text-center text-sm text-slate-500">
              Pilih siswa, guru, atau staf TU / tendik untuk menampilkan laporan individual.
            </div>
          ) : null}

          <div className="mt-8 flex justify-end">
            <div className="w-64 text-center text-xs">
              <p>Salopa, {reportPeriod === 'monthly' ? formatIndoMonth(reportMonth) : reportDate}</p>
              <p className="font-medium mt-0.5">Kepala {settings.schoolName},</p>
              <div className="h-16 flex items-center justify-center">
                {settings.assets.signatureUrl && (
                  <img
                    src={settings.assets.signatureUrl}
                    alt="Tanda tangan Kepala Sekolah"
                    referrerPolicy="no-referrer"
                    className="h-14 object-contain"
                  />
                )}
              </div>
              <p className="font-bold underline">{settings.principalName}</p>
              <p className="font-mono text-[11px] text-slate-600">NIP. {settings.principalNip}</p>
            </div>
          </div>
        </div>
      )}

      {/* Flexible Card Photo Upload Modal (Per Orang / Per Kelompok / Semua) */}
      <BulkPhotoModal
        open={bulkPhotoOpen}
        people={people}
        classes={classes}
        initialClass={selectedClass}
        onClose={() => setBulkPhotoOpen(false)}
        onUploaded={refreshBootstrap}
        toast={toast}
      />
    </div>
  );
}
