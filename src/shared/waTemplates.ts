import { formatIndoDate } from './calendar';
import {
  buildWaMeUrl,
  getLessonSessionLabel,
  getLessonSessionMetaList,
  normalizePhoneWA,
  parseLessonSession,
  resolveDailyAttendance,
} from './rules';
import type {
  AttendanceRecord,
  LessonSessionId,
  LessonSessionSchedule,
  PersonRecord,
} from './types';

export interface WaPreviewDraft {
  id: string;
  kind: 'teacher_schedule' | 'homeroom_recap';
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

    const lines = [
      `Assalamu'alaikum Wr. Wb.`,
      `*Pengingat Jadwal Mengajar — ${params.schoolName}*`,
      ``,
      `Yth. *${teacher.name}*`,
      `Hari/Tanggal: ${dateLabel}`,
      `Mata Pelajaran: ${subjectLine}`,
      `Unit: ${unitLine}`,
      `Status Kehadiran Hari Ini: *${attStatus}*`,
      ``,
      `*Jadwal Sesi Aktif:*`,
      ...scheduleSummaryLines,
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
      subtitle: teacher.subject?.trim() || unitLine,
      badgeText: attStatus,
      message,
      waMeUrl: cleanPhone ? buildWaMeUrl(cleanPhone, message) : '',
    };
  });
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
