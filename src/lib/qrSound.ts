/**
 * Synthesized Web Audio chime + multilingual (Indonesia, English, Arab, Sunda)
 * male/female SpeechSynthesis announcements for QR attendance scans.
 *
 * Arabic audio hardening:
 * - Preloads voices on `voiceschanged` so Chrome/Edge Arabic voices are ready.
 * - Uses properly vocalized Fusha Arabic (with tashkeel) and maps Indonesian status
 *   labels to Arabic when speaking on a native `ar-*` voice.
 * - Avoids aggressive pitch shifting on Arabic voices (which makes them robotic).
 * - Never sends raw Arabic script to a non-Arabic voice; falls back cleanly to
 *   natural phonetic transliteration on the Indonesian voice when no `ar-*` voice exists.
 */
import { ARABIC_PHONETIC_TEMPLATES, DEFAULT_QR_VOICE_TEMPLATES } from '../shared/rules';
import type { QrVoiceGender, QrVoiceLanguage } from '../shared/types';

export type QrSoundKind = 'success' | 'checkout' | 'info' | 'error';

export interface QrSoundConfig {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  voiceGender?: QrVoiceGender;
  voiceLanguage?: QrVoiceLanguage;
  voiceName?: string;
  voicePitch?: number;
  successTemplate: string;
  checkOutTemplate: string;
  duplicateTemplate: string;
  errorTemplate: string;
}

export interface QrTemplateVars {
  nama?: string;
  kelas?: string;
  status?: string;
  sesi?: string;
  jam?: string;
  pesan?: string;
}

export interface VoiceStatusInfo {
  nativeAvailable: boolean;
  matchedGender: boolean;
  voiceName: string;
  modeLabel: string;
  effectivePitch: number;
}

export interface AvailableVoiceOption {
  name: string;
  lang: string;
  inferredGender: 'male' | 'female' | 'neutral';
  isNativeForLang: boolean;
  localService: boolean;
}

let audioCtx: AudioContext | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesListenerAttached = false;

function refreshVoiceCache(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    if (!voicesListenerAttached) {
      voicesListenerAttached = true;
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        cachedVoices = window.speechSynthesis.getVoices();
      });
    }
    const live = window.speechSynthesis.getVoices();
    if (live.length > 0) cachedVoices = live;
    return cachedVoices;
  } catch {
    return [];
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  refreshVoiceCache();
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType = 'sine',
  peakGain = 0.22
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffsetSec);

  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startOffsetSec);
  gain.gain.exponentialRampToValueAtTime(peakGain, ctx.currentTime + startOffsetSec + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startOffsetSec + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + startOffsetSec);
  osc.stop(ctx.currentTime + startOffsetSec + durationSec + 0.02);
}

/** Play crisp chime depending on scan outcome */
export function playQrChime(kind: QrSoundKind): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (kind === 'success') {
    playTone(ctx, 523.25, 0, 0.14, 'triangle', 0.2);
    playTone(ctx, 659.25, 0.09, 0.16, 'triangle', 0.2);
    playTone(ctx, 783.99, 0.18, 0.28, 'sine', 0.24);
    return;
  }

  if (kind === 'checkout') {
    playTone(ctx, 783.99, 0, 0.13, 'triangle', 0.18);
    playTone(ctx, 659.25, 0.1, 0.14, 'triangle', 0.18);
    playTone(ctx, 523.25, 0.2, 0.28, 'sine', 0.22);
    return;
  }

  if (kind === 'info') {
    playTone(ctx, 440, 0, 0.11, 'sine', 0.16);
    playTone(ctx, 440, 0.15, 0.13, 'sine', 0.16);
    return;
  }

  playTone(ctx, 290, 0, 0.17, 'sawtooth', 0.12);
  playTone(ctx, 210, 0.19, 0.28, 'sawtooth', 0.14);
}

function translateStatusForArabic(status?: string): string {
  const s = (status ?? '').trim().toLowerCase();
  if (s === 'hadir') return 'حَاضِر';
  if (s === 'terlambat') return 'مُتَأَخِّر';
  if (s === 'pulang') return 'مُنْصَرِف';
  if (s === 'izin') return 'بِإِذْن';
  if (s === 'sakit') return 'مَرِيض';
  return status ?? '';
}

export function formatQrVoiceMessage(template: string, vars: QrTemplateVars): string {
  const cleaned = (template || '').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\{nama\}/gi, vars.nama || 'Peserta')
    .replace(/\{kelas\}/gi, vars.kelas || '')
    .replace(/\{status\}/gi, vars.status || '')
    .replace(/\{sesi\}/gi, vars.sesi || 'Harian')
    .replace(/\{jam\}/gi, vars.jam || '')
    .replace(/\{pesan\}/gi, vars.pesan || '')
    .replace(/\s+/g, ' ')
    .trim();
}

const FEMALE_HINTS =
  /female|woman|girl|wanita|perempuan|gadis|siti|putri|ayu|zira|aria|jenny|samantha|victoria|karen|tessa|hoda|laila|salma|zariyah|fatima|amira|damayanti|google bahasa indonesia|dewi|ratna|lestari|melissa|linda|susan|hazel|catherine|martha/i;
const MALE_HINTS =
  /male|man|boy|pria|laki|budi|ardi|ardhi|andika|rizky|raka|agust|bagus|david|mark|daniel|alex|george|maged|tarik|hamed|shakir|naayf|bassel|omar|fahad|taha|reed|eddy|rocko|guy|andrew|brian|christopher|eric|roger|steffan|william|ryan|liam|thomas|james|john|paul|peter|ravi|prabhat|jamal|ali|hassan|karim|majed|fred|ralph/i;
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;
const ARABIC_QUALITY_RANK = [
  /google.*arab|google.*العربية/i,
  /natural|neural|online/i,
  /zariyah|salma|hamed|shakir|laila|maged|tarik|hoda/i,
];

function getLangCode(lang: QrVoiceLanguage): string {
  if (lang === 'en') return 'en-US';
  if (lang === 'ar') return 'ar-SA';
  if (lang === 'su') return 'su-ID';
  return 'id-ID';
}

function findVoicesForPrefix(voices: SpeechSynthesisVoice[], prefixes: string[]): SpeechSynthesisVoice[] {
  for (const prefix of prefixes) {
    const exact = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    if (exact.length > 0) return exact;
    const loose = voices.filter((v) => v.lang.toLowerCase().includes(prefix));
    if (loose.length > 0) return loose;
  }
  return [];
}

function scoreVoiceQuality(v: SpeechSynthesisVoice, language: QrVoiceLanguage): number {
  let score = 0;
  if (language === 'ar') {
    for (let i = 0; i < ARABIC_QUALITY_RANK.length; i++) {
      if (ARABIC_QUALITY_RANK[i].test(v.name)) score += (ARABIC_QUALITY_RANK.length - i) * 3;
    }
    if (v.lang.toLowerCase().startsWith('ar-sa')) score += 4;
    else if (v.lang.toLowerCase().startsWith('ar-eg') || v.lang.toLowerCase().startsWith('ar-ae')) score += 3;
  }
  if (!v.localService) score += 2; // browser neural cloud voices usually sound much more natural
  return score;
}

function inferVoiceGender(v: SpeechSynthesisVoice): 'male' | 'female' | 'neutral' {
  const isMale = MALE_HINTS.test(v.name);
  const isFemale = FEMALE_HINTS.test(v.name);
  if (isMale && !isFemale) return 'male';
  if (isFemale && !isMale) return 'female';
  return 'neutral';
}

/** Lists installed browser voices prioritizing the selected language so admins can pick explicitly. */
export function listAvailableVoices(language: QrVoiceLanguage): AvailableVoiceOption[] {
  const voices = refreshVoiceCache();
  if (voices.length === 0) return [];
  const prefixes =
    language === 'ar' ? ['ar'] : language === 'su' ? ['su', 'id'] : language === 'en' ? ['en'] : ['id'];

  const mapped = voices.map((v) => {
    const langLow = v.lang.toLowerCase();
    const isNativeForLang = prefixes.some((p) => langLow.startsWith(p) || langLow.includes(`-${p}`));
    return {
      name: v.name,
      lang: v.lang,
      inferredGender: inferVoiceGender(v),
      isNativeForLang,
      localService: v.localService,
    };
  });

  // Prioritize native voices for the chosen language, then Indonesian/English voices
  return mapped
    .sort((a, b) => {
      if (a.isNativeForLang !== b.isNativeForLang) return a.isNativeForLang ? -1 : 1;
      const aId = a.lang.toLowerCase().startsWith('id') ? 1 : 0;
      const bId = b.lang.toLowerCase().startsWith('id') ? 1 : 0;
      if (aId !== bId) return bId - aId;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 60);
}

function pickVoiceInfo(
  voices: SpeechSynthesisVoice[],
  language: QrVoiceLanguage,
  gender: QrVoiceGender,
  preferredVoiceName?: string
): { voice?: SpeechSynthesisVoice; hasNative: boolean; matchedGender: boolean; isManual: boolean } {
  if (voices.length === 0) return { hasNative: false, matchedGender: false, isManual: false };

  const prefixes =
    language === 'ar' ? ['ar'] : language === 'su' ? ['su'] : language === 'en' ? ['en'] : ['id'];
  const nativePool = findVoicesForPrefix(voices, prefixes);
  const hasNative = nativePool.length > 0;

  if (preferredVoiceName && preferredVoiceName.trim()) {
    const target = preferredVoiceName.trim().toLowerCase();
    const manualVoice = voices.find((v) => v.name.toLowerCase() === target);
    if (manualVoice) {
      const inferred = inferVoiceGender(manualVoice);
      const matchedGender = inferred === gender || (gender === 'male' && inferred === 'male');
      return { voice: manualVoice, hasNative, matchedGender, isManual: true };
    }
  }

  let pool = nativePool;
  if (!hasNative) {
    // Graceful fallback: Sundanese & Arabic without native OS voice use Indonesian voice cleanly
    if (language === 'su' || language === 'ar') {
      pool = findVoicesForPrefix(voices, ['id']);
    }
    if (pool.length === 0) pool = voices;
  }

  const matcher = gender === 'male' ? MALE_HINTS : FEMALE_HINTS;
  const opposite = gender === 'male' ? FEMALE_HINTS : MALE_HINTS;

  const sorted = [...pool].sort((a, b) => scoreVoiceQuality(b, language) - scoreVoiceQuality(a, language));
  const exactGender =
    sorted.find((v) => matcher.test(v.name) && !opposite.test(v.name)) ??
    sorted.find((v) => matcher.test(v.name));

  return {
    voice: exactGender ?? sorted[0],
    hasNative,
    matchedGender: Boolean(exactGender),
    isManual: false,
  };
}

function resolvePitch(
  gender: QrVoiceGender,
  language: QrVoiceLanguage,
  matchedGender: boolean,
  customPitch?: number
): number {
  if (typeof customPitch === 'number' && Number.isFinite(customPitch) && customPitch >= 0.5 && customPitch <= 1.4) {
    return Math.round(customPitch * 100) / 100;
  }
  if (matchedGender) {
    return gender === 'male' ? 0.96 : 1.02;
  }
  if (gender === 'male') {
    // Browser lacks a native male voice (e.g. Chrome only has Google Bahasa Indonesia female):
    // drop pitch decisively so it sounds clearly deep/male instead of slightly lowered female.
    return language === 'ar' ? 0.72 : 0.58;
  }
  return 1.06;
}

/** Reports whether the current browser has a native TTS voice for the chosen language and gender. */
export function getVoiceStatusInfo(
  language: QrVoiceLanguage,
  gender: QrVoiceGender,
  preferredVoiceName?: string,
  customPitch?: number
): VoiceStatusInfo {
  const voices = refreshVoiceCache();
  const info = pickVoiceInfo(voices, language, gender, preferredVoiceName);
  const name = info.voice?.name ?? 'Default perangkat';
  const effectivePitch = resolvePitch(gender, language, info.matchedGender, customPitch);

  if (language === 'ar' && !info.hasNative && !info.isManual) {
    return {
      nativeAvailable: false,
      matchedGender: info.matchedGender,
      voiceName: name,
      effectivePitch,
      modeLabel:
        gender === 'male' && !info.matchedGender
          ? `Suara Arab belum tersedia; memakai fonetik Arab lewat ${name} dengan nada pria dalam (${effectivePitch.toFixed(2)}).`
          : 'Perangkat belum punya suara Arab bawaan — otomatis memakai pelafalan fonetik Arab yang jernih.',
    };
  }

  if (gender === 'male' && !info.matchedGender) {
    return {
      nativeAvailable: info.hasNative,
      matchedGender: false,
      voiceName: name,
      effectivePitch,
      modeLabel: `Browser ini belum memiliki suara pria bawaan untuk bahasa ini (aktif: ${name}). Aplikasi otomatis menurunkan nada ke ${effectivePitch.toFixed(2)} agar terdengar lebih berat/pria. Untuk hasil pria asli terbaik, buka di Microsoft Edge (pilih Microsoft Ardi) atau pilih suara pria di daftar di bawah.`,
    };
  }

  if (language === 'su' && !info.hasNative) {
    return {
      nativeAvailable: false,
      matchedGender: info.matchedGender,
      voiceName: name,
      effectivePitch,
      modeLabel: `Menggunakan suara Indonesia (${name}, nada ${effectivePitch.toFixed(2)}) untuk membaca Basa Sunda.`,
    };
  }

  return {
    nativeAvailable: info.hasNative,
    matchedGender: info.matchedGender,
    voiceName: name,
    effectivePitch,
    modeLabel: info.isManual
      ? `Suara pilihan manual aktif: ${name} (nada ${effectivePitch.toFixed(2)})`
      : info.hasNative
        ? `Suara aktif: ${name} (nada ${effectivePitch.toFixed(2)})`
        : `Menggunakan suara cadangan: ${name} (nada ${effectivePitch.toFixed(2)})`,
  };
}

function cleanSpeechText(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '') // strip emojis
    .replace(/[/|_]+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function speakQrMessage(
  text: string,
  options?: {
    language?: QrVoiceLanguage;
    gender?: QrVoiceGender;
    voiceName?: string;
    pitch?: number;
    fallbackPhonetic?: string;
  }
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const language: QrVoiceLanguage = options?.language ?? 'id';
  const gender: QrVoiceGender = options?.gender ?? 'female';

  const voices = refreshVoiceCache();
  const { voice, hasNative, matchedGender } = pickVoiceInfo(
    voices,
    language,
    gender,
    options?.voiceName
  );

  // Critical Arabic fix: never feed raw Arabic script into a non-Arabic voice!
  const containsArabic = ARABIC_SCRIPT_RE.test(text);
  const usePhoneticFallback = language === 'ar' && !hasNative && containsArabic;
  const finalText = cleanSpeechText(
    usePhoneticFallback && options?.fallbackPhonetic ? options.fallbackPhonetic : text
  );
  if (!finalText) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(finalText);
    const pitch = resolvePitch(gender, language, matchedGender, options?.pitch);

    if (usePhoneticFallback) {
      utter.lang = voice?.lang || 'id-ID';
      utter.rate = gender === 'male' ? 0.9 : 0.95;
      utter.pitch = pitch;
    } else if (language === 'ar') {
      utter.lang = voice?.lang || getLangCode('ar');
      utter.rate = gender === 'male' ? 0.92 : 0.95;
      utter.pitch = pitch;
    } else {
      utter.lang = language === 'su' && !hasNative ? voice?.lang || 'id-ID' : getLangCode(language);
      utter.rate = gender === 'male' ? (matchedGender ? 0.96 : 0.91) : 1.0;
      utter.pitch = pitch;
    }

    if (voice) {
      utter.voice = voice;
    }
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser speech synthesis failures
  }
}

export function triggerQrFeedback(
  kind: QrSoundKind,
  config: Partial<QrSoundConfig> | undefined,
  vars: QrTemplateVars,
  forcePlay = false
): string {
  const soundEnabled = forcePlay ? true : (config?.soundEnabled ?? true);
  const voiceEnabled = forcePlay ? (config?.voiceEnabled ?? true) : (config?.voiceEnabled ?? true);
  const language: QrVoiceLanguage = config?.voiceLanguage ?? 'id';
  const gender: QrVoiceGender = config?.voiceGender ?? 'female';
  const langDefaults = DEFAULT_QR_VOICE_TEMPLATES[language] ?? DEFAULT_QR_VOICE_TEMPLATES.id;

  if (soundEnabled) {
    playQrChime(kind);
  }

  const normalizedVars: QrTemplateVars =
    language === 'ar'
      ? { ...vars, status: translateStatusForArabic(vars.status) }
      : vars;

  const template =
    kind === 'success'
      ? (config?.successTemplate?.trim() || langDefaults.success)
      : kind === 'checkout'
        ? (config?.checkOutTemplate?.trim() || langDefaults.checkOut)
        : kind === 'info'
          ? (config?.duplicateTemplate?.trim() || langDefaults.duplicate)
          : (config?.errorTemplate?.trim() || langDefaults.error);

  const message = formatQrVoiceMessage(template, normalizedVars);

  const phoneticTpl =
    kind === 'success'
      ? ARABIC_PHONETIC_TEMPLATES.success
      : kind === 'checkout'
        ? ARABIC_PHONETIC_TEMPLATES.checkOut
        : kind === 'info'
          ? ARABIC_PHONETIC_TEMPLATES.duplicate
          : ARABIC_PHONETIC_TEMPLATES.error;
  const fallbackPhonetic =
    language === 'ar' ? formatQrVoiceMessage(phoneticTpl, vars) : undefined;

  if (voiceEnabled && message) {
    window.setTimeout(() => {
      speakQrMessage(message, {
        language,
        gender,
        voiceName: config?.voiceName,
        pitch: config?.voicePitch,
        fallbackPhonetic,
      });
    }, soundEnabled ? 220 : 0);
  }
  return message;
}
