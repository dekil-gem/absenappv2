import { usePortal } from './PortalContext';

/**
 * Full-viewport atmospheric backdrop shared across the home page,
 * Admin, Guru & Staf, and Orang Tua portals. Never prints.
 */
export function PageBackdrop() {
  const { publicSettings } = usePortal();
  const bgUrl = publicSettings.assets.dashboardBgUrl;
  const rawOpacity = Number(publicSettings.dashboardBgOpacity ?? 14);
  const clampedPct = Number.isFinite(rawOpacity) ? Math.min(45, Math.max(0, rawOpacity)) : 14;
  const imgOpacity = clampedPct / 100;

  return (
    <div
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden no-print"
      aria-hidden="true"
    >
      {/* Subtle base wash so pages never feel flat or sterile */}
      <div
        className="absolute inset-0 bg-slate-50 dark:bg-slate-950"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 10%, color-mix(in srgb, var(--accent-color) 11%, transparent) 0%, transparent 48%), radial-gradient(circle at 88% 92%, color-mix(in srgb, var(--accent-color) 9%, transparent) 0%, transparent 52%)',
        }}
      />

      {/* Full-bleed school background image driven by Settings */}
      {bgUrl && imgOpacity > 0 && (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-200"
          style={{
            backgroundImage: `url(${bgUrl})`,
            opacity: imgOpacity,
          }}
        />
      )}

      {/* Gentle vertical edge vignette to keep headers, footers, and cards crisp */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/25 via-transparent to-white/30 dark:from-slate-950/35 dark:via-transparent dark:to-slate-950/40" />
    </div>
  );
}
