import { Camera, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { CardSizePreset } from '../lib/cardPresets';
import { isCustomPhotoUrl } from '../lib/photoUtils';
import { getTimeZoneShortLabel, resolveCardDesign } from '../shared/rules';
import type { CardRoleDesign, CardTheme, PersonRecord, PublicSettings } from '../shared/types';
import { GenderAvatar } from './GenderAvatar';

interface CardFaceProps {
  person: PersonRecord;
  settings: PublicSettings;
  preset: CardSizePreset;
  cardBg?: string;
  qrDataUrl?: string;
  overrideDesign?: CardRoleDesign;
  showCutGuide: boolean;
  showSlotGuide: boolean;
  canEditPhoto?: boolean;
  uploadingPhoto?: boolean;
  onUploadPhoto?: (file: File) => void;
  onResetPhoto?: () => void;
}

interface CardPalette {
  headerGradient: string;
  accentLine: string;
  roleBadgeBg: string;
  roleBadgeText: string;
  primaryText: string;
  footerBg: string;
  footerText: string;
  softBorder: string;
  panelTint: string;
  photoBorder: string;
  qrFrameBorder: string;
  roleBarBg: string;
}

function resolveCardPalette(theme: CardTheme, personType: PersonRecord['type']): CardPalette {
  const defaultRoleBar =
    personType === 'guru' ? '#0f766e' : personType === 'tendik' ? '#1d4ed8' : '#b45309';

  if (theme === 'navy_gold') {
    return {
      headerGradient: 'linear-gradient(135deg, #0b1f33 0%, #0f2942 58%, #0d5c6b 100%)',
      accentLine: '#d4af37',
      roleBadgeBg: 'rgba(212, 175, 55, 0.24)',
      roleBadgeText: '#fef3c7',
      primaryText: '#0f2942',
      footerBg: '#0f2942',
      footerText: '#e2e8f0',
      softBorder: '#cbd5e1',
      panelTint: 'rgba(255, 255, 255, 0.90)',
      photoBorder: '#0f2942',
      qrFrameBorder: '#94a3b8',
      roleBarBg: personType === 'tendik' ? '#1d4ed8' : '#0f2942',
    };
  }
  if (theme === 'classic_accent') {
    return {
      headerGradient: 'linear-gradient(135deg, var(--accent-color) 0%, #0f172a 140%)',
      accentLine: '#e2e8f0',
      roleBadgeBg: 'rgba(255, 255, 255, 0.22)',
      roleBadgeText: '#ffffff',
      primaryText: 'var(--accent-color)',
      footerBg: '#1e293b',
      footerText: '#f1f5f9',
      softBorder: '#cbd5e1',
      panelTint: 'rgba(255, 255, 255, 0.90)',
      photoBorder: 'var(--accent-color)',
      qrFrameBorder: '#94a3b8',
      roleBarBg: 'var(--accent-color)',
    };
  }
  return {
    headerGradient: 'linear-gradient(135deg, #053e30 0%, #065f46 62%, #0f766e 100%)',
    accentLine: '#c8a24a',
    roleBadgeBg: 'rgba(200, 162, 74, 0.26)',
    roleBadgeText: '#fef3c7',
    primaryText: '#064e3b',
    footerBg: '#064e3b',
    footerText: '#ecfdf5',
    softBorder: '#b7d4c9',
    panelTint: 'rgba(255, 255, 255, 0.90)',
    photoBorder: '#065f46',
    qrFrameBorder: '#94a3b8',
    roleBarBg: defaultRoleBar,
  };
}

function getCodeLabel(type: PersonRecord['type']): string {
  if (type === 'guru') return 'NIP';
  if (type === 'tendik') return 'ID Staf';
  return 'NISN';
}

function CardPhotoSlot({
  person,
  widthPx,
  heightPx,
  borderColor,
  barColor,
  barLabel,
  canEditPhoto,
  uploadingPhoto,
  onUploadPhoto,
  onResetPhoto,
}: {
  person: PersonRecord;
  widthPx: number;
  heightPx: number;
  borderColor: string;
  barColor?: string;
  barLabel?: string;
  canEditPhoto?: boolean;
  uploadingPhoto?: boolean;
  onUploadPhoto?: (file: File) => void;
  onResetPhoto?: () => void;
}) {
  const hasPhoto = isCustomPhotoUrl(person.photoUrl);

  return (
    <div
      className="group relative rounded-[5px] bg-slate-100 overflow-hidden shrink-0 shadow-xs"
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        border: `1.5px solid ${borderColor}`,
      }}
    >
      {hasPhoto ? (
        <img
          src={person.photoUrl}
          alt={person.name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-top block"
        />
      ) : (
        <GenderAvatar
          gender={person.gender}
          name={person.name}
          seed={person.id}
          className="w-full h-full"
        />
      )}

      {barLabel && (
        <div
          className="absolute bottom-0 inset-x-0 py-[1.5px] text-center text-[4.8px] font-bold tracking-[0.12em] uppercase text-white leading-none"
          style={{ backgroundColor: barColor || borderColor }}
        >
          {barLabel}
        </div>
      )}

      {canEditPhoto && (
        <div
          className={`no-print absolute inset-0 flex flex-col items-center justify-end p-1 transition-colors ${
            uploadingPhoto
              ? 'bg-slate-900/45 opacity-100'
              : 'opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 sm:group-hover:bg-slate-900/35'
          }`}
        >
          {hasPhoto && onResetPhoto && !uploadingPhoto && (
            <button
              type="button"
              onClick={onResetPhoto}
              title="Hapus foto & pakai avatar gender"
              className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white shadow hover:bg-rose-700"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          )}
          <label
            title={hasPhoto ? 'Ganti foto kartu' : 'Upload foto kartu'}
            className="w-full inline-flex items-center justify-center gap-0.5 rounded bg-white/95 px-1 py-0.5 text-[7px] font-semibold text-slate-900 shadow cursor-pointer hover:bg-white"
          >
            <Camera className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{uploadingPhoto ? '...' : hasPhoto ? 'Ganti' : 'Foto'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploadingPhoto}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f && onUploadPhoto) onUploadPhoto(f);
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}

function LanyardSlotGuide() {
  return (
    <div className="flex justify-center pt-[3px] pb-[1px] shrink-0" aria-hidden="true">
      <div className="h-[5px] w-[24px] rounded-full border border-dashed border-white/75 bg-white/25" />
    </div>
  );
}

function buildCardShellStyle(preset: CardSizePreset): CSSProperties {
  return {
    width: `${preset.widthMm}mm`,
    height: `${preset.heightMm}mm`,
  };
}

function CardBackgroundLayer({
  bgUrl,
  bgOpacity,
  isBack = false,
}: {
  bgUrl: string;
  bgOpacity: number;
  isBack?: boolean;
}) {
  const safeOpacity = Math.min(1, Math.max(0.1, bgOpacity / 100));
  return (
    <>
      {bgUrl && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center pointer-events-none"
          style={{
            backgroundImage: `url(${bgUrl})`,
            opacity: safeOpacity,
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isBack
            ? 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.78) 0%, rgba(255,255,255,0.50) 70%, rgba(255,255,255,0.22) 100%)'
            : 'radial-gradient(circle at 50% 52%, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0.40) 68%, rgba(255,255,255,0.14) 100%)',
        }}
      />
    </>
  );
}

function CardFooterBar({
  leftText,
  rightText,
  palette,
  className = 'px-2.5 py-[2.5px] text-[5px]',
}: {
  leftText: string;
  rightText: string;
  palette: CardPalette;
  className?: string;
}) {
  return (
    <div
      className={`${className} flex items-center justify-between gap-2 leading-none shrink-0`}
      style={{
        backgroundColor: palette.footerBg,
        color: palette.footerText,
        borderTop: `1.5px solid ${palette.accentLine}`,
      }}
    >
      <span className="truncate font-mono">{leftText}</span>
      {rightText && <span className="truncate opacity-95 shrink-0">{rightText}</span>}
    </div>
  );
}

function QrBox({
  qrDataUrl,
  code,
  sizePx,
  borderColor,
  qrValue,
  fontSizeClass = 'text-[5px]',
}: {
  qrDataUrl?: string;
  code: string;
  sizePx: number;
  borderColor: string;
  qrValue: string;
  fontSizeClass?: string;
}) {
  return (
    <div className="shrink-0 flex flex-col items-center">
      <div
        className="bg-white rounded-[5px] p-[3px] shadow-xs"
        style={{ border: `1px solid ${borderColor}` }}
      >
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`QR ${code}`}
            className="object-contain block"
            style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
          />
        ) : (
          <div
            className="bg-slate-100"
            style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
          />
        )}
      </div>
      <span
        className={`font-mono font-semibold ${fontSizeClass} text-slate-700 mt-[2px] leading-none truncate max-w-[96px]`}
      >
        {qrValue}
      </span>
    </div>
  );
}

export function QrCardFront({
  person,
  settings,
  preset,
  cardBg,
  qrDataUrl,
  overrideDesign,
  showCutGuide,
  showSlotGuide,
  canEditPhoto,
  uploadingPhoto,
  onUploadPhoto,
  onResetPhoto,
}: CardFaceProps) {
  const isB3 = preset.id === 'lanyard_b3';
  const isKtp = preset.id === 'ktp';
  const isIdVert = preset.id === 'id_vertical';

  const design = overrideDesign ?? resolveCardDesign(settings, person.type);
  const effectiveBg = cardBg || design.bgUrl;
  const palette = resolveCardPalette(design.theme, person.type);
  const codeLabel = getCodeLabel(person.type);

  const borderClass = showCutGuide
    ? 'border border-dashed border-slate-400 print:border-slate-500'
    : 'border border-slate-300/90 print:border-slate-300';

  const shortAddress =
    settings.schoolAddress.split('Desa')[0]?.trim() || settings.schoolAddress.slice(0, 48);
  const footerLeft = design.footerText.trim() || `NPSN ${settings.npsn} · NSM ${settings.nsm}`;
  const footerRight = design.footerText.trim() ? '' : settings.schoolEmail;

  const infoRows: Array<{ label: string; value: string; mono?: boolean; accent?: boolean }> = [];
  if (design.showCode) {
    infoRows.push({ label: codeLabel, value: person.code, mono: true });
  }
  if (design.showClass) {
    infoRows.push({
      label: person.type === 'siswa' ? 'Kelas' : 'Unit',
      value: person.className,
      accent: true,
    });
  }
  if (design.showSubject && person.subject) {
    infoRows.push({ label: 'Mapel', value: person.subject });
  }
  if (design.showGender) {
    infoRows.push({ label: 'Kelamin', value: person.gender === 'P' ? 'Perempuan' : 'Laki-laki' });
  }

  // MINI QR TAG
  if (preset.layoutVariant === 'mini') {
    return (
      <div
        className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
        style={buildCardShellStyle(preset)}
      >
        <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} />
        <div className="relative z-10 h-full flex flex-col justify-between">
          <div
            className="px-2 pb-1.5 pt-1 text-white shrink-0"
            style={{
              background: palette.headerGradient,
              borderBottom: `2px solid ${palette.accentLine}`,
            }}
          >
            {showSlotGuide && <LanyardSlotGuide />}
            <div className="flex items-center justify-center gap-1 mt-0.5">
              {settings.assets.logoUrl && (
                <div className="h-4.5 w-4.5 rounded-full bg-white p-[1px] shrink-0 flex items-center justify-center">
                  <img
                    src={settings.assets.logoUrl}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0 text-left">
                <p className="text-[7px] font-bold uppercase tracking-wide leading-tight truncate">
                  {settings.schoolName}
                </p>
                <p className="text-[5px] text-white/85 leading-none truncate">
                  {design.badgeLabel}
                  {design.showAcademicYear ? ` · TA ${settings.academicYear}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center px-2 py-1 min-h-0">
            <QrBox
              qrDataUrl={qrDataUrl}
              code={person.code}
              sizePx={preset.qrSizePx}
              borderColor={palette.qrFrameBorder}
              qrValue={person.qrValue}
              fontSizeClass="text-[5.8px]"
            />
          </div>

          <div className="shrink-0">
            <div className="px-2 pb-1.5 text-center">
              <p className="text-[8.5px] font-extrabold text-slate-950 leading-tight line-clamp-2">
                {person.name}
              </p>
              <p className="text-[6.2px] font-semibold text-slate-700 leading-tight mt-0.5 truncate">
                {design.showClass ? person.className : ''}
                {design.showClass && design.showCode ? ' · ' : ''}
                {design.showCode ? <span className="font-mono">{person.code}</span> : ''}
              </p>
            </div>
            {design.showFooter && (
              <CardFooterBar
                leftText={footerLeft}
                rightText=""
                palette={palette}
                className="px-2 py-[2.5px] text-[4.8px] justify-center"
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  // PORTRAIT (ID Vertikal, Lanyard B2, Lanyard B3)
  if (preset.layoutVariant === 'portrait') {
    const isLeft = design.portraitAlign === 'left';
    const headerPad = isIdVert ? 'px-2 pb-1.5 pt-0.5' : isB3 ? 'px-3.5 pb-2 pt-1' : 'px-2.5 pb-1.5 pt-1';
    const bodyPad = isIdVert ? 'px-2 py-1.5' : isB3 ? 'px-3.5 py-2.5' : 'px-2.5 py-2';
    const photoW = design.showPhoto ? (isIdVert ? 54 : isB3 ? 78 : 66) : 0;
    const photoH = design.showPhoto ? (isIdVert ? 68 : isB3 ? 98 : 82) : 0;
    const qrPx = isIdVert
      ? design.showPhoto ? 90 : 118
      : isB3
        ? design.showPhoto ? 126 : 162
        : design.showPhoto ? 108 : 138;

    return (
      <div
        className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
        style={buildCardShellStyle(preset)}
      >
        <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} />
        <div className="relative z-10 h-full flex flex-col">
          {/* Header */}
          <div
            className={`${headerPad} text-white shrink-0`}
            style={{
              background: palette.headerGradient,
              borderBottom: `2px solid ${palette.accentLine}`,
            }}
          >
            {showSlotGuide && <LanyardSlotGuide />}
            <div className="flex items-center gap-1.5 mt-0.5">
              {settings.assets.logoUrl && (
                <div
                  className={`${
                    isIdVert ? 'h-5.5 w-5.5' : isB3 ? 'h-9 w-9' : 'h-7.5 w-7.5'
                  } rounded-full bg-white p-[1.5px] shrink-0 shadow-xs flex items-center justify-center`}
                >
                  <img
                    src={settings.assets.logoUrl}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`${
                    isIdVert ? 'text-[4.6px]' : isB3 ? 'text-[6.2px]' : 'text-[5.2px]'
                  } uppercase tracking-wider text-white/80 leading-none truncate`}
                >
                  {settings.foundationName}
                </p>
                <p
                  className={`${
                    isIdVert ? 'text-[7.5px]' : isB3 ? 'text-[11px]' : 'text-[9.5px]'
                  } font-extrabold uppercase tracking-tight leading-tight truncate mt-[1px]`}
                >
                  {settings.schoolName}
                </p>
                <p
                  className={`${
                    isIdVert ? 'text-[4.8px]' : isB3 ? 'text-[6.4px]' : 'text-[5.5px]'
                  } font-semibold tracking-wider text-amber-200 leading-none mt-[1px] truncate`}
                >
                  {design.cardTitle}
                </p>
              </div>
            </div>
          </div>

          {/* Body */}
          <div className={`flex-1 min-h-0 flex flex-col justify-between gap-1 ${bodyPad}`}>
            {isLeft && design.showPhoto ? (
              <div className="flex items-center gap-2 w-full">
                <CardPhotoSlot
                  person={person}
                  widthPx={photoW}
                  heightPx={photoH}
                  borderColor={palette.photoBorder}
                  barColor={palette.roleBarBg}
                  barLabel={design.badgeLabel}
                  canEditPhoto={canEditPhoto}
                  uploadingPhoto={uploadingPhoto}
                  onUploadPhoto={onUploadPhoto}
                  onResetPhoto={onResetPhoto}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p
                    className={`${
                      isIdVert ? 'text-[8.2px]' : isB3 ? 'text-[12px]' : 'text-[10px]'
                    } font-extrabold text-slate-950 leading-[1.12] line-clamp-3 uppercase`}
                  >
                    {person.name}
                  </p>
                  {infoRows.length > 0 && (
                    <div className="space-y-0.5 pt-0.5">
                      {infoRows.slice(0, 3).map((row) => (
                        <p
                          key={row.label}
                          className={`${
                            isIdVert ? 'text-[5.6px]' : isB3 ? 'text-[7.8px]' : 'text-[6.6px]'
                          } leading-tight truncate`}
                        >
                          <span className="text-slate-500">{row.label}: </span>
                          <span
                            className={`${row.mono ? 'font-mono' : ''} font-bold`}
                            style={row.accent ? { color: palette.primaryText } : undefined}
                          >
                            {row.value}
                          </span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-1.5 w-full">
                {design.showPhoto && (
                  <CardPhotoSlot
                    person={person}
                    widthPx={photoW}
                    heightPx={photoH}
                    borderColor={palette.photoBorder}
                    barColor={palette.roleBarBg}
                    barLabel={design.badgeLabel}
                    canEditPhoto={canEditPhoto}
                    uploadingPhoto={uploadingPhoto}
                    onUploadPhoto={onUploadPhoto}
                    onResetPhoto={onResetPhoto}
                  />
                )}
                <div
                  className={`w-full rounded-[4px] border text-center ${
                    isIdVert ? 'px-1.5 py-1' : isB3 ? 'px-2.5 py-1.5' : 'px-2 py-1'
                  }`}
                  style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
                >
                  <p
                    className={`${
                      isIdVert ? 'text-[8.2px]' : isB3 ? 'text-[12px]' : 'text-[10px]'
                    } font-extrabold text-slate-950 leading-[1.12] line-clamp-2 uppercase`}
                  >
                    {person.name}
                  </p>
                  {design.motto && (
                    <p className={`${isIdVert ? 'text-[4.6px]' : 'text-[5.8px]'} text-slate-500 italic truncate mt-[1px]`}>
                      {design.motto}
                    </p>
                  )}
                  {infoRows.length > 0 && (
                    <div
                      className={`mt-1 pt-1 border-t grid grid-cols-2 gap-x-1.5 gap-y-0.5 text-left ${
                        isIdVert ? 'text-[5.5px]' : isB3 ? 'text-[7.5px]' : 'text-[6.5px]'
                      }`}
                      style={{ borderColor: palette.softBorder }}
                    >
                      {infoRows.map((row, idx) => (
                        <div
                          key={row.label}
                          className={`truncate ${
                            infoRows.length % 2 === 1 && idx === infoRows.length - 1
                              ? 'col-span-2 text-center'
                              : idx % 2 === 1
                                ? 'text-right'
                                : ''
                          }`}
                        >
                          <span className="text-slate-500">{row.label}: </span>
                          <span
                            className={`${row.mono ? 'font-mono' : ''} font-bold text-slate-900`}
                            style={row.accent ? { color: palette.primaryText } : undefined}
                          >
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-col items-center">
              <QrBox
                qrDataUrl={qrDataUrl}
                code={person.code}
                sizePx={qrPx}
                borderColor={palette.qrFrameBorder}
                qrValue={person.qrValue}
                fontSizeClass={isIdVert ? 'text-[5px]' : isB3 ? 'text-[6.6px]' : 'text-[5.8px]'}
              />
            </div>
          </div>

          {design.showFooter && (
            <CardFooterBar
              leftText={footerLeft}
              rightText={design.showAcademicYear ? `TA ${settings.academicYear}` : ''}
              palette={palette}
              className={
                isIdVert
                  ? 'px-2 py-[3px] text-[5px]'
                  : isB3
                    ? 'px-3.5 py-1 text-[6.4px]'
                    : 'px-2.5 py-[3.5px] text-[5.6px]'
              }
            />
          )}
        </div>
      </div>
    );
  }

  // LANDSCAPE (KTP CR80 85.6×54mm & Name Tag Saku 90×60mm)
  return (
    <div
      className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
      style={buildCardShellStyle(preset)}
    >
      <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} />
      <div className="relative z-10 h-full flex flex-col">
        {/* Executive Header Band */}
        <div
          className={`${isKtp ? 'px-2.5 py-[4.5px]' : 'px-3 pb-[5px] pt-[3px]'} text-white shrink-0`}
          style={{
            background: palette.headerGradient,
            borderBottom: `2px solid ${palette.accentLine}`,
          }}
        >
          {showSlotGuide && <LanyardSlotGuide />}
          <div className="flex items-center gap-2">
            {settings.assets.logoUrl && (
              <div
                className={`${
                  isKtp ? 'h-7 w-7' : 'h-8 w-8'
                } rounded-full bg-white p-[1.5px] shrink-0 shadow-xs flex items-center justify-center`}
              >
                <img
                  src={settings.assets.logoUrl}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[4.8px] uppercase tracking-[0.06em] text-white/80 truncate leading-none">
                {settings.foundationName}
              </p>
              <p
                className={`${
                  isKtp ? 'text-[10.2px]' : 'text-[11.2px]'
                } font-extrabold tracking-tight leading-[1.1] truncate mt-[1px]`}
              >
                {settings.schoolName}
              </p>
              <p className="text-[5px] text-amber-200 font-semibold tracking-wider leading-none mt-[1px] truncate">
                {design.cardTitle}
              </p>
            </div>
            <div
              className="shrink-0 rounded-[4px] px-1.5 py-[3px] text-center border border-white/25"
              style={{ backgroundColor: palette.roleBadgeBg }}
            >
              <p
                className="text-[6.2px] font-extrabold tracking-[0.12em] leading-none"
                style={{ color: palette.roleBadgeText }}
              >
                {design.badgeLabel}
              </p>
              {design.showAcademicYear && (
                <p className="font-mono text-[4.6px] text-white/85 leading-none mt-[2px]">
                  {settings.academicYear}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* LANDSCAPE BODY — 3 selectable clean layouts */}
        {design.layout === 'stacked_wide' ? (
          /* Layout 1: Rapi Lebar — Nama penuh di pita lebar bawah agar tidak terpotong */
          <div className={`flex-1 min-h-0 flex flex-col justify-between gap-1.5 ${isKtp ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}>
            <div className="flex items-center gap-2 min-h-0 flex-1">
              {design.showPhoto && (
                <CardPhotoSlot
                  person={person}
                  widthPx={isKtp ? 54 : 60}
                  heightPx={isKtp ? 68 : 76}
                  borderColor={palette.photoBorder}
                  barColor={palette.roleBarBg}
                  canEditPhoto={canEditPhoto}
                  uploadingPhoto={uploadingPhoto}
                  onUploadPhoto={onUploadPhoto}
                  onResetPhoto={onResetPhoto}
                />
              )}

              <div
                className="flex-1 min-w-0 rounded-[5px] border px-2 py-1.5 space-y-[3px] self-center"
                style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
              >
                {infoRows.length > 0 ? (
                  infoRows.map((row, idx) => (
                    <div
                      key={row.label}
                      className={`flex items-baseline justify-between gap-1.5 text-[6.6px] leading-tight ${
                        idx > 0 ? 'border-t border-slate-200/80 pt-[2.5px]' : ''
                      }`}
                    >
                      <span className="text-slate-500 shrink-0 font-medium">{row.label}</span>
                      <span
                        className={`${row.mono ? 'font-mono' : ''} font-extrabold truncate text-slate-900`}
                        style={row.accent ? { color: palette.primaryText } : undefined}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-[6.2px] text-slate-500 text-center">{shortAddress}</p>
                )}
              </div>

              <QrBox
                qrDataUrl={qrDataUrl}
                code={person.code}
                sizePx={isKtp ? 68 : 76}
                borderColor={palette.qrFrameBorder}
                qrValue={person.qrValue}
                fontSizeClass="text-[4.6px]"
              />
            </div>

            {/* Wide crisp Name Plate */}
            <div
              className="rounded-[4px] border px-2.5 py-1 flex items-center justify-between gap-2 shrink-0"
              style={{
                borderColor: palette.softBorder,
                backgroundColor: palette.panelTint,
                borderLeft: `3px solid ${palette.accentLine}`,
              }}
            >
              <div className="min-w-0">
                <p
                  className={`${
                    isKtp ? 'text-[9.5px]' : 'text-[10.5px]'
                  } font-extrabold text-slate-950 uppercase leading-tight truncate`}
                >
                  {person.name}
                </p>
                {design.motto && (
                  <p className="text-[5px] text-slate-500 italic leading-none mt-[1.5px] truncate">
                    {design.motto}
                  </p>
                )}
              </div>
              {design.showAcademicYear && (
                <span
                  className="shrink-0 font-mono text-[5.4px] font-bold px-1.5 py-[2px] rounded-[3px]"
                  style={{ backgroundColor: 'rgba(15, 23, 42, 0.06)', color: palette.primaryText }}
                >
                  {settings.academicYear}
                </span>
              )}
            </div>
          </div>
        ) : design.layout === 'qr_focus' ? (
          /* Layout 2: Fokus Scan Cepat — QR lebih besar di kanan */
          <div className={`flex-1 min-h-0 flex items-center gap-2.5 ${isKtp ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}>
            <div className="flex-1 min-w-0 h-full flex flex-col justify-between">
              <div className="flex items-center gap-2">
                {design.showPhoto && (
                  <CardPhotoSlot
                    person={person}
                    widthPx={isKtp ? 46 : 52}
                    heightPx={isKtp ? 58 : 66}
                    borderColor={palette.photoBorder}
                    canEditPhoto={canEditPhoto}
                    uploadingPhoto={uploadingPhoto}
                    onUploadPhoto={onUploadPhoto}
                    onResetPhoto={onResetPhoto}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={`${
                      isKtp ? 'text-[9.2px]' : 'text-[10.4px]'
                    } font-extrabold text-slate-950 leading-[1.12] line-clamp-3 uppercase`}
                  >
                    {person.name}
                  </p>
                  {design.motto && (
                    <p className="text-[5px] text-slate-500 italic truncate mt-[2px]">
                      {design.motto}
                    </p>
                  )}
                </div>
              </div>

              {infoRows.length > 0 && (
                <div
                  className="rounded-[4px] border px-2 py-1 grid grid-cols-2 gap-x-2 gap-y-[2.5px]"
                  style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
                >
                  {infoRows.map((row) => (
                    <div key={row.label} className="truncate text-[6px] leading-tight">
                      <span className="text-slate-500">{row.label}: </span>
                      <span
                        className={`${row.mono ? 'font-mono' : ''} font-extrabold text-slate-900`}
                        style={row.accent ? { color: palette.primaryText } : undefined}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <QrBox
              qrDataUrl={qrDataUrl}
              code={person.code}
              sizePx={isKtp ? 94 : 106}
              borderColor={palette.qrFrameBorder}
              qrValue={person.qrValue}
              fontSizeClass="text-[5px]"
            />
          </div>
        ) : (
          /* Layout 3: Klasik Seimbang — Foto kiri · Identitas lega tengah · QR kanan */
          <div className={`flex-1 min-h-0 flex items-center gap-2 ${isKtp ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}>
            {design.showPhoto && (
              <CardPhotoSlot
                person={person}
                widthPx={isKtp ? 56 : 62}
                heightPx={isKtp ? 74 : 82}
                borderColor={palette.photoBorder}
                barColor={palette.roleBarBg}
                barLabel={design.badgeLabel}
                canEditPhoto={canEditPhoto}
                uploadingPhoto={uploadingPhoto}
                onUploadPhoto={onUploadPhoto}
                onResetPhoto={onResetPhoto}
              />
            )}

            <div className="flex-1 min-w-0 h-full flex flex-col justify-between py-[2px]">
              <div>
                <p
                  className={`${
                    isKtp ? 'text-[9.5px]' : 'text-[10.8px]'
                  } font-extrabold text-slate-950 leading-[1.12] line-clamp-2 uppercase`}
                >
                  {person.name}
                </p>
                {design.motto && (
                  <p className="text-[5px] text-slate-500 italic truncate mt-[1.5px]">
                    {design.motto}
                  </p>
                )}
              </div>

              {infoRows.length > 0 && (
                <div
                  className="rounded-[4px] border px-2 py-1 space-y-[2.5px]"
                  style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
                >
                  {infoRows.map((row, idx) => (
                    <div
                      key={row.label}
                      className={`flex items-baseline justify-between gap-1 text-[6.3px] leading-tight ${
                        idx > 0 ? 'border-t border-slate-200/80 pt-[2px]' : ''
                      }`}
                    >
                      <span className="text-slate-500 shrink-0">{row.label}</span>
                      <span
                        className={`${row.mono ? 'font-mono' : ''} font-bold text-slate-900 truncate`}
                        style={row.accent ? { color: palette.primaryText } : undefined}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <QrBox
              qrDataUrl={qrDataUrl}
              code={person.code}
              sizePx={isKtp ? 78 : 88}
              borderColor={palette.qrFrameBorder}
              qrValue={person.qrValue}
              fontSizeClass="text-[4.8px]"
            />
          </div>
        )}

        {design.showFooter && (
          <CardFooterBar
            leftText={footerLeft}
            rightText={footerRight}
            palette={palette}
          />
        )}
      </div>
    </div>
  );
}

export function QrCardBack({
  person,
  settings,
  preset,
  cardBg,
  overrideDesign,
  showCutGuide,
  showSlotGuide,
}: Omit<CardFaceProps, 'qrDataUrl'>) {
  const isB3 = preset.id === 'lanyard_b3';
  const isKtp = preset.id === 'ktp';
  const isIdVert = preset.id === 'id_vertical';

  const design = overrideDesign ?? resolveCardDesign(settings, person.type);
  const effectiveBg = cardBg || design.bgUrl;
  const palette = resolveCardPalette(design.theme, person.type);
  const codeLabel = getCodeLabel(person.type);

  const borderClass = showCutGuide
    ? 'border border-dashed border-slate-400 print:border-slate-500'
    : 'border border-slate-300/90 print:border-slate-300';

  const nipDisplay = settings.principalNip && settings.principalNip.trim() !== '-'
    ? `NIP. ${settings.principalNip}`
    : 'NIP. -';

  if (preset.layoutVariant === 'mini') {
    return (
      <div
        className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
        style={buildCardShellStyle(preset)}
      >
        <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} isBack />
        <div className="relative z-10 h-full flex flex-col justify-between text-center">
          <div
            className="px-2 py-1.5 text-white shrink-0"
            style={{
              background: palette.headerGradient,
              borderBottom: `2px solid ${palette.accentLine}`,
            }}
          >
            {showSlotGuide && <LanyardSlotGuide />}
            <p className="text-[6.2px] font-bold uppercase tracking-wider truncate">
              {design.backTitle}
            </p>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center gap-1.5 px-2 py-1">
            {settings.assets.logoUrl && (
              <div className="h-9 w-9 rounded-full bg-white p-1 border border-slate-200 shadow-xs flex items-center justify-center">
                <img
                  src={settings.assets.logoUrl}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <p className="text-[8px] font-extrabold text-slate-900 leading-tight">
              {settings.schoolName}
            </p>
            {design.returnNote && (
              <p className="text-[5.8px] text-slate-700 leading-snug">{design.returnNote}</p>
            )}
            {design.showSchedule && (
              <div
                className="w-full rounded-[4px] border px-1.5 py-1 text-[5.6px] text-slate-800 leading-snug"
                style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
              >
                <p className="font-mono font-semibold">
                  Masuk: {settings.checkInStart}–{settings.checkInLate}
                </p>
                {person.type === 'guru' || person.type === 'tendik' ? (
                  <p className="font-mono font-semibold">
                    1× Kedatangan ({getTimeZoneShortLabel(settings.timeZone)})
                  </p>
                ) : (
                  <p className="font-mono font-semibold">
                    Pulang: {settings.checkOutStart} {getTimeZoneShortLabel(settings.timeZone)}
                  </p>
                )}
              </div>
            )}
          </div>

          {design.showFooter && (
            <CardFooterBar
              leftText={person.qrValue}
              rightText={design.showAcademicYear ? `TA ${settings.academicYear}` : ''}
              palette={palette}
              className="px-2 py-[3px] text-[4.8px]"
            />
          )}
        </div>
      </div>
    );
  }

  if (preset.layoutVariant === 'portrait') {
    const headerPad = isIdVert ? 'px-2 py-1.5' : isB3 ? 'px-3.5 py-2' : 'px-2.5 py-1.5';
    const bodyPad = isIdVert ? 'px-2 py-1.5' : isB3 ? 'px-3.5 py-2.5' : 'px-2.5 py-2';

    return (
      <div
        className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
        style={buildCardShellStyle(preset)}
      >
        <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} isBack />
        <div className="relative z-10 h-full flex flex-col">
          <div
            className={`${headerPad} text-center text-white shrink-0`}
            style={{
              background: palette.headerGradient,
              borderBottom: `2px solid ${palette.accentLine}`,
            }}
          >
            {showSlotGuide && <LanyardSlotGuide />}
            <p
              className={`${
                isIdVert ? 'text-[6.2px]' : isB3 ? 'text-[9px]' : 'text-[7.5px]'
              } font-extrabold uppercase tracking-wider leading-tight truncate`}
            >
              {design.backTitle}
            </p>
          </div>

          <div className={`flex-1 min-h-0 flex flex-col justify-between gap-1.5 ${bodyPad}`}>
            <div
              className={`rounded-[4px] border ${
                isIdVert ? 'p-1.5 text-[5.8px]' : isB3 ? 'p-2.5 text-[8.5px]' : 'p-2 text-[7.2px]'
              }`}
              style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
            >
              <ol className="list-decimal list-inside space-y-1 text-slate-700 leading-snug">
                {design.rules.map((rule, i) => (
                  <li key={i}>{rule}</li>
                ))}
              </ol>
            </div>

            {(design.showAddress || design.showSchedule || (design.showHomeroom && person.homeroomTeacher)) && (
              <div
                className={`rounded-[4px] border ${
                  isIdVert ? 'p-1.5 text-[5.6px]' : isB3 ? 'p-2.5 text-[8px]' : 'p-2 text-[6.8px]'
                } space-y-0.5 text-slate-700`}
                style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
              >
                <p className="font-extrabold text-slate-900">{settings.schoolName}</p>
                {design.showAddress && <p className="leading-snug line-clamp-2">{settings.schoolAddress}</p>}
                {design.showSchedule && (
                  <p className="font-mono font-semibold text-slate-800 pt-0.5">
                    {person.type === 'guru' || person.type === 'tendik'
                      ? `Masuk ${settings.checkInStart}–${settings.checkInLate} ${getTimeZoneShortLabel(settings.timeZone)} (1× Kedatangan)`
                      : `Masuk ${settings.checkInStart}–${settings.checkInLate} · Pulang ${settings.checkOutStart} ${getTimeZoneShortLabel(settings.timeZone)}`}
                  </p>
                )}
                {design.showHomeroom && person.homeroomTeacher && (
                  <p className="truncate">Wali: {person.homeroomTeacher}</p>
                )}
                {design.returnNote && <p className="italic text-slate-500 pt-0.5">{design.returnNote}</p>}
              </div>
            )}

            <div className="text-center pt-0.5">
              <p className={`${isIdVert ? 'text-[5.2px]' : 'text-[6.6px]'} text-slate-600`}>
                {design.signatureTitle}
              </p>
              {design.showSignature && settings.assets.signatureUrl ? (
                <div
                  className={`relative flex items-center justify-center mx-auto my-0.5 ${
                    isIdVert ? 'h-9' : isB3 ? 'h-14' : 'h-11'
                  }`}
                >
                  <img
                    src={settings.assets.signatureUrl}
                    alt="TTD & Stempel Kepala Madrasah"
                    referrerPolicy="no-referrer"
                    className="h-full object-contain mix-blend-multiply"
                  />
                </div>
              ) : (
                <div className={isIdVert ? 'h-5' : 'h-7'} />
              )}
              <p
                className={`${
                  isIdVert ? 'text-[6px]' : isB3 ? 'text-[8.6px]' : 'text-[7px]'
                } font-extrabold text-slate-950 truncate underline underline-offset-2`}
              >
                {settings.principalName}
              </p>
              {design.showPrincipalNip && (
                <p className={`font-mono ${isIdVert ? 'text-[5px]' : 'text-[6px]'} text-slate-600 truncate mt-[1px]`}>
                  {nipDisplay}
                </p>
              )}
            </div>
          </div>

          {design.showFooter && (
            <CardFooterBar
              leftText={`Ref: ${person.qrValue}`}
              rightText={design.showAcademicYear ? `TA ${settings.academicYear}` : ''}
              palette={palette}
              className={
                isIdVert
                  ? 'px-2 py-[3px] text-[4.8px]'
                  : isB3
                    ? 'px-3.5 py-1 text-[6.4px]'
                    : 'px-2.5 py-[3.5px] text-[5.6px]'
              }
            />
          )}
        </div>
      </div>
    );
  }

  // LANDSCAPE BACK (KTP CR80 & Name Tag Saku)
  return (
    <div
      className={`qr-card-surface relative overflow-hidden rounded-[6px] bg-white text-slate-900 shadow-sm print-shadow-none print-break-inside-avoid shrink-0 ${borderClass}`}
      style={buildCardShellStyle(preset)}
    >
      <CardBackgroundLayer bgUrl={effectiveBg} bgOpacity={design.bgOpacity} isBack />
      <div className="relative z-10 h-full flex flex-col">
        <div
          className={`${isKtp ? 'px-2.5 py-[4px]' : 'px-3 py-[5px]'} text-white flex items-center justify-between gap-2 shrink-0`}
          style={{
            background: palette.headerGradient,
            borderBottom: `2px solid ${palette.accentLine}`,
          }}
        >
          {showSlotGuide && <LanyardSlotGuide />}
          <p className="text-[6.8px] font-extrabold uppercase tracking-[0.08em] truncate">
            {design.backTitle}
          </p>
          {design.showAcademicYear && (
            <p className="font-mono text-[5.8px] font-semibold text-amber-200 shrink-0">
              TA {settings.academicYear}
            </p>
          )}
        </div>

        <div
          className={`flex-1 min-h-0 grid grid-cols-12 gap-2 ${
            isKtp ? 'px-2.5 py-1.5' : 'px-3 py-2'
          }`}
        >
          {/* Left: Editable Rules & Official Info */}
          <div className="col-span-7 flex flex-col justify-between gap-1.5 min-h-0">
            <div
              className="rounded-[4px] border px-2 py-1 flex-1 flex flex-col justify-center"
              style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
            >
              <ol
                className={`list-decimal list-inside space-y-[2px] text-slate-800 leading-snug ${
                  isKtp ? 'text-[6px]' : 'text-[6.6px]'
                }`}
              >
                {design.rules.map((rule, i) => (
                  <li key={i} className="leading-[1.28]">
                    {rule}
                  </li>
                ))}
              </ol>
            </div>

            {(design.showAddress || design.showSchedule || design.returnNote) && (
              <div
                className="rounded-[4px] border px-2 py-1 text-[5.6px] text-slate-700 leading-snug shrink-0"
                style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
              >
                {design.showAddress && (
                  <>
                    <p className="font-extrabold text-slate-900 truncate">{settings.schoolName}</p>
                    <p className="line-clamp-1">{settings.schoolAddress}</p>
                  </>
                )}
                {design.showSchedule && (
                  <p className="font-mono font-semibold text-slate-800 mt-[1px]">
                    {person.type === 'guru' || person.type === 'tendik'
                      ? `Masuk ${settings.checkInStart}–${settings.checkInLate} ${getTimeZoneShortLabel(settings.timeZone)} (1× Kedatangan)`
                      : `Masuk ${settings.checkInStart}–${settings.checkInLate} · Pulang ${settings.checkOutStart} ${getTimeZoneShortLabel(settings.timeZone)}`}
                  </p>
                )}
                {design.returnNote && !design.showAddress && (
                  <p className="italic text-slate-600 line-clamp-2">{design.returnNote}</p>
                )}
              </div>
            )}
          </div>

          {/* Right: Owner & Official Stamp-Signature */}
          <div
            className="col-span-5 flex flex-col justify-between rounded-[4px] border px-1.5 py-1 text-center min-h-0"
            style={{ borderColor: palette.softBorder, backgroundColor: palette.panelTint }}
          >
            <div>
              <p className="text-[5px] uppercase tracking-wider text-slate-500 leading-none">
                Pemilik ({design.badgeLabel})
              </p>
              <p className="text-[6.6px] font-extrabold text-slate-950 leading-tight line-clamp-1 mt-[2px]">
                {person.name}
              </p>
              <p className="font-mono text-[5.2px] text-slate-600 leading-none mt-[1.5px] truncate">
                {codeLabel}: {person.code}
              </p>
              {design.showHomeroom && person.homeroomTeacher && (
                <p className="text-[4.8px] text-slate-500 truncate mt-[1.5px]">
                  Wali: {person.homeroomTeacher}
                </p>
              )}
            </div>

            <div className="border-t border-slate-200/90 pt-1">
              <p className="text-[5.2px] text-slate-600 leading-none">{design.signatureTitle}</p>
              <div className={`relative flex items-center justify-center ${isKtp ? 'h-9' : 'h-10'} my-[1px]`}>
                {design.showSignature && settings.assets.signatureUrl ? (
                  <img
                    src={settings.assets.signatureUrl}
                    alt="TTD & Stempel Kepala Madrasah"
                    referrerPolicy="no-referrer"
                    className="h-full object-contain mix-blend-multiply"
                  />
                ) : (
                  <div className="h-6" />
                )}
              </div>
              <p className="text-[5.8px] font-extrabold text-slate-950 leading-tight truncate underline underline-offset-1">
                {settings.principalName}
              </p>
              {design.showPrincipalNip && (
                <p className="font-mono text-[4.8px] text-slate-600 leading-none mt-[1.5px] truncate">
                  {nipDisplay}
                </p>
              )}
            </div>
          </div>
        </div>

        {design.showFooter && (
          <CardFooterBar
            leftText={`NPSN ${settings.npsn} · NSM ${settings.nsm}`}
            rightText={person.qrValue}
            palette={palette}
          />
        )}
      </div>
    </div>
  );
}
