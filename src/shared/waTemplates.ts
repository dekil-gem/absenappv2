import { formatIndoDate } from './calendar';
import {
  buildWaMeUrl,
  getLessonSessionLabel,
  getLessonSessionMetaList,
  normalizePhoneWA,
  parseLessonSession,
  resolveDailyAttendance,
} from './rules';
import { DAY_OF_WEEK_LABELS, getDayOfWeekFromIsoDate } from './schedules';
import type {
  AttendanceRecord,
  LessonSessionId,
  LessonSessionSchedule,
  PersonRecord,
  TeacherScheduleEntry,
} from './types';

export interface WaPreviewDraft {
  id: string;
  kind: 'teacher_schedule' | 'homeroom_recap' | 'principal_recap';
  recipientName: string;
  recipientPhone: string;
  normalizedPhone: string;
  hasPhone: boolean;
  subtitle: string;
  badgeText: string;
  message: string;
  waMeUrl: string;
}

export interface WaTextToken {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/** Parses WhatsApp *bold* and _italic_ inline markers into safe tokens (never HTML). */
export function tokenizeWaInline(line: string): WaTextToken[] {
  const tokens: WaTextToken[] = [];
  const regex = /(\*[^*\n]+\*|_[^_\n]+_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('*') && raw.endsWith('*') && raw.length > 2) {
      tokens.push({ text: raw.slice(1, -1), bold: true });
    } else if (raw.startsWith('_') && raw.endsWith('_') && raw.length > 2) {
      tokens.push({ text: raw.slice(1, -1), italic: true });
    } else {
      tokens.push({ text: raw });
    }
    lastIndex = match.index + raw.length;
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex) });
  }
  return tokens;
}

export function buildTeacherScheduleReminderDrafts(params: {
  schoolName: string;
  date: string;
  sessionSlot?: 'all' | Exclude<LessonSessionId, 'harian'>;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  lessonSessions?: LessonSessionSchedule[];
  teacherSchedules?: TeacherScheduleEntry[];
  customNote?: string;
}): WaPreviewDraft[] {
  const sessions = getLessonSessionMetaList(params.lessonSessions).filter(
    (s) => s.id !== 'harian'
  );
  const selectedSession =
    params.sessionSlot && params.sessionSlot !== 'all'
      ? sessions.find((s) => s.id === params.sessionSlot) ?? null
      : null;

  const scheduleSummaryLines = selectedSession
    ? [`• *${selectedSession.shortLabel}*: ${selectedSession.timeHint} WIB`]
    : sessions.map((s) => `• *${s.shortLabel}*: ${s.timeHint} WIB`);

  const dateLabel = formatIndoDate(params.date);
  const dayOfWeek = getDayOfWeekFromIsoDate(params.date);
  const dayLabel = DAY_OF_WEEK_LABELS[dayOfWeek] ?? '';
  const allSchedules = params.teacherSchedules ?? [];

  const dayAttByPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of params.attendance) {
    if (rec.date !== params.date) continue;
    const list = dayAttByPerson.get(rec.personId);
    if (list) list.push(rec);
    else dayAttByPerson.set(rec.personId, [rec]);
  }

  const teachers = params.people
    .filter((p) => p.active && p.type === 'guru')
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  return teachers.map((teacher) => {
    const recs = dayAttByPerson.get(teacher.id);
    const resolved = recs ? resolveDailyAttendance(recs, params.lessonSessions) : null;
    const attStatus = resolved ? resolved.status : 'Belum Check-In';
    const subjectLine = teacher.subject?.trim() ? teacher.subject.trim() : 'Sesuai Jadwal Mengajar';
    const unitLine = teacher.className?.trim() || 'Dewan Guru';
    const cleanPhone = normalizePhoneWA(teacher.phone ?? '');

    // Match teacher's actual daily schedule if configured
    const todayEntries = allSchedules
      .filter(
        (s) =>
          s.active &&
          s.dayOfWeek === dayOfWeek &&
          (s.personId === teacher.id ||
            s.teacherName.trim().toLowerCase() === teacher.name.trim().toLowerCase())
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const effectiveScheduleLines =
      todayEntries.length > 0
        ? todayEntries.map(
            (e) =>
              `• *${e.startTime}–${e.endTime} WIB* · ${e.className}${e.subject ? ` (${e.subject})` : ''}`
          )
        : scheduleSummaryLines;

    const badgeText =
      todayEntries.length > 0
        ? `${todayEntries.length} kelas ${dayLabel}`
        : attStatus;

    const lines = [
      `Assalamu'alaikum Wr. Wb.`,
      `*Pengingat Jadwal Mengajar Pagi — ${params.schoolName}*`,
      ``,
      `Yth. *${teacher.name}*`,
      `Hari/Tanggal: ${dateLabel}`,
      `Mata Pelajaran: ${subjectLine}`,
      `Unit: ${unitLine}`,
      `Status Kehadiran Hari Ini: *${attStatus}*`,
      ``,
      todayEntries.length > 0
        ? `*Jadwal Mengajar Anda (${dayLabel}, ${todayEntries.length} sesi):*`
        : `*Jadwal Sesi Aktif:*`,
      ...effectiveScheduleLines,
      ``,
      `Mohon lakukan *Scan QR / Absen Mandiri* tepat waktu sebelum jam mengajar dimulai dan catat kehadiran siswa pada sesi kelas terkait.`,
    ];
    if (params.customNote?.trim()) {
      lines.push(``, `_Catatan: ${params.customNote.trim()}_`);
    }
    lines.push(``, `Terima kasih. Wassalamu'alaikum Wr. Wb.`);

    const message = lines.join('\n');
    return {
      id: `teacher_${teacher.id}`,
      kind: 'teacher_schedule',
      recipientName: teacher.name,
      recipientPhone: teacher.phone || '',
      normalizedPhone: cleanPhone,
      hasPhone: Boolean(cleanPhone),
      subtitle:
        todayEntries.length > 0
          ? `${todayEntries.length} kelas hari ini · ${teacher.subject?.trim() || unitLine}`
          : teacher.subject?.trim() || unitLine,
      badgeText,
      message,
      waMeUrl: cleanPhone ? buildWaMeUrl(cleanPhone, message) : '',
    };
  });
}

/**
 * Generates an executive daily recap message for the Principal (Kepala Madrasah),
 * strictly separating Siswa, Dewan Guru, and Staf TU / Tendik metrics.
 */
export function buildPrincipalDailyRecapDraft(params: {
  schoolName: string;
  principalName: string;
  principalPhone?: string;
  date: string;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  lessonSessions?: LessonSessionSchedule[];
  customNote?: string;
}): WaPreviewDraft {
  const dateLabel = formatIndoDate(params.date);
  const dayAttByPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of params.attendance) {
    if (rec.date !== params.date) continue;
    const list = dayAttByPerson.get(rec.personId);
    if (list) list.push(rec);
    else dayAttByPerson.set(rec.personId, [rec]);
  }

  const computeGroup = (type: PersonRecord['type']) => {
    const group = params.people.filter((p) => p.active && p.type === type);
    let present = 0;
    let late = 0;
    let leave = 0;
    let alpha = 0;
    let pending = 0;
    for (const p of group) {
      const recs = dayAttByPerson.get(p.id);
      const resolved = recs ? resolveDailyAttendance(recs, params.lessonSessions) : null;
      const st = resolved?.status ?? '';
      if (st === 'Hadir' || st === 'Pulang') present += 1;
      else if (st === 'Terlambat') late += 1;
      else if (st === 'Izin' || st === 'Sakit') leave += 1;
      else if (st === 'Alpha') alpha += 1;
      else pending += 1;
    }
    const rate =
      group.length > 0 ? Math.round(((present + late) / group.length) * 1000) / 10 : 0;
    return { total: group.length, present, late, leave, alpha, pending, rate };
  };

  const siswa = computeGroup('siswa');
  const guru = computeGroup('guru');
  const tendik = computeGroup('tendik');
  const cleanPhone = normalizePhoneWA(params.principalPhone ?? '');
  const recipName = params.principalName?.trim() || 'Kepala Madrasah';

  const lines = [
    `Assalamu'alaikum Wr. Wb.`,
    `*Laporan Harian Eksekutif — ${params.schoolName}*`,
    ``,
    `Yth. *${recipName}* (Kepala Madrasah)`,
    `Hari/Tanggal: ${dateLabel}`,
    ``,
    `*1. Kehadiran Siswa (${siswa.total} orang)*`,
    `• Hadir/Pulang: ${siswa.present} · Terlambat: ${siswa.late} · Izin/Sakit: ${siswa.leave} · Alpha: ${siswa.alpha} · Belum: ${siswa.pending}`,
    `• Persentase Hadir: *${siswa.rate}%*`,
    ``,
    `*2. Kehadiran Dewan Guru (${guru.total} orang)*`,
    `• Hadir/Pulang: ${guru.present} · Terlambat: ${guru.late} · Izin/Sakit: ${guru.leave} · Alpha: ${guru.alpha} · Belum: ${guru.pending}`,
    `• Persentase Hadir: *${guru.rate}%*`,
    ``,
    `*3. Kehadiran Staf TU / Tendik (${tendik.total} orang)*`,
    `• Hadir/Pulang: ${tendik.present} · Terlambat: ${tendik.late} · Izin/Sakit: ${tendik.leave} · Alpha: ${tendik.alpha} · Belum: ${tendik.pending}`,
    `• Persentase Hadir: *${tendik.rate}%*`,
  ];
  if (params.customNote?.trim()) {
    lines.push(``, `_Catatan: ${params.customNote.trim()}_`);
  }
  lines.push(``, `Demikian ringkasan resmi harian. Wassalamu'alaikum Wr. Wb.`);

  const message = lines.join('\n');
  return {
    id: `principal_${params.date}`,
    kind: 'principal_recap',
    recipientName: recipName,
    recipientPhone: params.principalPhone || '',
    normalizedPhone: cleanPhone,
    hasPhone: Boolean(cleanPhone),
    subtitle: `Ringkasan Siswa (${siswa.rate}%) · Guru (${guru.rate}%) · Tendik (${tendik.rate}%)`,
    badgeText: `Kepala Madrasah`,
    message,
    waMeUrl: cleanPhone ? buildWaMeUrl(cleanPhone, message) : '',
  };
}


export function buildHomeroomDailyRecapDrafts(params: {
  schoolName: string;
  date: string;
  sessionFilter?: 'all' | LessonSessionId;
  people: PersonRecord[];
  attendance: AttendanceRecord[];
  lessonSessions?: LessonSessionSchedule[];
  customNote?: string;
}): WaPreviewDraft[] {
  const sessionFilter = params.sessionFilter ?? 'all';
  const sessionLabel =
    sessionFilter === 'all'
      ? 'Semua Sesi'
      : getLessonSessionLabel(sessionFilter, params.lessonSessions);
  const dateLabel = formatIndoDate(params.date);

  const students = params.people.filter((p) => p.active && p.type === 'siswa');
  const classMap = new Map<string, PersonRecord[]>();
  for (const s of students) {
    const cls = s.className?.trim() || 'Umum';
    const list = classMap.get(cls);
    if (list) list.push(s);
    else classMap.set(cls, [s]);
  }

  const dayAttByPerson = new Map<string, AttendanceRecord[]>();
  for (const rec of params.attendance) {
    if (rec.date !== params.date) continue;
    if (sessionFilter !== 'all' && parseLessonSession(rec.sessionSlot) !== sessionFilter) continue;
    const list = dayAttByPerson.get(rec.personId);
    if (list) list.push(rec);
    else dayAttByPerson.set(rec.personId, [rec]);
  }

  const classes = Array.from(classMap.keys()).sort((a, b) => a.localeCompare(b, 'id'));
  return classes.map((cls) => {
    const classStudents = classMap.get(cls) ?? [];
    const teacherName =
      classStudents.find((s) => s.homeroomTeacher?.trim())?.homeroomTeacher?.trim() ||
      `Wali Kelas ${cls}`;
    const teacherPhone =
      classStudents.find((s) => s.homeroomPhone?.trim())?.homeroomPhone?.trim() || '';
    const cleanPhone = normalizePhoneWA(teacherPhone);

    let hadir = 0;
    let terlambat = 0;
    let pulang = 0;
    let izin = 0;
    let sakit = 0;
    let alpha = 0;
    let belum = 0;
    const notedNames: string[] = [];

    for (const s of classStudents) {
      const recs = dayAttByPerson.get(s.id);
      const resolved = recs ? resolveDailyAttendance(recs, params.lessonSessions) : null;
      const st = resolved?.status ?? '';
      if (st === 'Hadir') hadir += 1;
      else if (st === 'Terlambat') {
        terlambat += 1;
        notedNames.push(`• ${s.name} (Terlambat)`);
      } else if (st === 'Pulang') pulang += 1;
      else if (st === 'Izin') {
        izin += 1;
        notedNames.push(`• ${s.name} (Izin)`);
      } else if (st === 'Sakit') {
        sakit += 1;
        notedNames.push(`• ${s.name} (Sakit)`);
      } else if (st === 'Alpha') {
        alpha += 1;
        notedNames.push(`• ${s.name} (Alpha)`);
      } else {
        belum += 1;
      }
    }

    const effectivePresent = hadir + terlambat + pulang;
    const rate =
      classStudents.length > 0
        ? Math.round((effectivePresent / classStudents.length) * 1000) / 10
        : 0;

    const lines = [
      `Assalamu'alaikum Wr. Wb.`,
      `*Rekap Kehadiran Harian — ${params.schoolName}*`,
      ``,
      `Yth. *${teacherName}*`,
      `Kelas: *${cls}*`,
      `Tanggal: ${dateLabel}`,
      `Sesi: ${sessionLabel}`,
      ``,
      `Total Siswa: *${classStudents.length}*`,
      `• Hadir: ${hadir}`,
      `• Terlambat: ${terlambat}`,
      `• Pulang: ${pulang}`,
      `• Izin: ${izin}`,
      `• Sakit: ${sakit}`,
      `• Alpha: ${alpha}`,
      `• Belum Absen: ${belum}`,
      `Tingkat Kehadiran: *${rate}%*`,
    ];

    if (notedNames.length > 0) {
      lines.push(``, `*Perlu Perhatian (${notedNames.length}):*`);
      lines.push(...notedNames.slice(0, 8));
      if (notedNames.length > 8) {
        lines.push(`• ...dan ${notedNames.length - 8} siswa lainnya`);
      }
    }

    if (params.customNote?.trim()) {
      lines.push(``, `_Catatan: ${params.customNote.trim()}_`);
    }
    lines.push(``, `Terima kasih atas pendampingannya. Wassalamu'alaikum Wr. Wb.`);

    const message = lines.join('\n');
    return {
      id: `homeroom_${cls}`,
      kind: 'homeroom_recap',
      recipientName: teacherName,
      recipientPhone: teacherPhone,
      normalizedPhone: cleanPhone,
      hasPhone: Boolean(cleanPhone),
      subtitle: `Kelas ${cls} · ${classStudents.length} siswa`,
      badgeText: `${rate}% Hadir`,
      message,
      waMeUrl: cleanPhone ? buildWaMeUrl(cleanPhone, message) : '',
    };
  });
}
