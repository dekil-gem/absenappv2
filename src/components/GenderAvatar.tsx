import type { CSSProperties } from 'react';

interface GenderAvatarProps {
  gender: 'L' | 'P';
  name?: string;
  seed?: string;
  animate?: boolean;
  className?: string;
  style?: CSSProperties;
}

function getDelayFromSeed(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 3600;
  }
  return `-${(hash / 1000).toFixed(2)}s`;
}

/**
 * Friendly illustrated Muslim madrasah avatar shown on QR cards when no custom photo
 * has been uploaded yet. Gently animates on screen and freezes cleanly when printing.
 */
export function GenderAvatar({
  gender,
  name,
  seed = '',
  animate = true,
  className = '',
  style,
}: GenderAvatarProps) {
  const delay = getDelayFromSeed(seed || name || gender);
  const animStyle: CSSProperties | undefined = animate ? { animationDelay: delay } : undefined;
  const gradId = `ga-bg-${gender}-${(seed || 'x').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`;

  if (gender === 'P') {
    return (
      <div
        className={`relative overflow-hidden select-none bg-gradient-to-b from-emerald-50 via-teal-50 to-sky-100 ${className}`}
        style={style}
        role="img"
        aria-label={name ? `Avatar ${name} (Perempuan)` : 'Avatar Perempuan'}
      >
        <svg viewBox="0 0 100 128" className="w-full h-full block" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ecfdf5" />
              <stop offset="100%" stopColor="#bae6fd" />
            </linearGradient>
          </defs>
          <rect width="100" height="128" fill={`url(#${gradId})`} />
          {/* Soft decorative rings */}
          <circle cx="84" cy="18" r="14" fill="#0f766e" fillOpacity="0.08" />
          <circle cx="14" cy="96" r="18" fill="#0284c7" fillOpacity="0.07" />

          <g className={animate ? 'card-avatar-float' : undefined} style={animStyle}>
            {/* Shoulders / Uniform */}
            <path
              d="M12 128 C12 96, 28 84, 50 84 C72 84, 88 96, 88 128 Z"
              fill="#0f766e"
            />
            <path
              d="M20 128 C21 102, 33 90, 50 90 C67 90, 79 102, 80 128 Z"
              fill="#115e59"
              fillOpacity="0.22"
            />

            {/* Draped Hijab (outer) */}
            <path
              d="M21 56 C21 26, 33 17, 50 17 C67 17, 79 26, 79 56 L84 89 C85 95, 76 105, 50 109 C24 105, 15 95, 16 89 Z"
              fill="#ffffff"
              stroke="#cbd5e1"
              strokeWidth="1.4"
            />
            {/* Soft inner hijab shadow */}
            <path
              d="M27 56 C27 32, 36 24, 50 24 C64 24, 73 32, 73 56 C73 72, 65 82, 50 84 C35 82, 27 72, 27 56 Z"
              fill="#e2e8f0"
              fillOpacity="0.55"
            />
            {/* Accent trim stripe along hijab edge */}
            <path
              d="M22 87 C32 97, 42 101, 50 102 C58 101, 68 97, 78 87"
              fill="none"
              stroke="#0f766e"
              strokeOpacity="0.45"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            {/* Hijab pin */}
            <circle cx="50" cy="83.5" r="2.1" fill="#0f766e" />

            {/* Face */}
            <ellipse cx="50" cy="54" rx="18" ry="21" fill="#fbd7bd" />
            {/* Soft cheek blush */}
            <ellipse cx="38" cy="60" rx="3.8" ry="2.1" fill="#f472b6" fillOpacity="0.22" />
            <ellipse cx="62" cy="60" rx="3.8" ry="2.1" fill="#f472b6" fillOpacity="0.22" />

            {/* Eyes (with gentle blink) */}
            <g className={animate ? 'card-avatar-blink' : undefined} style={animStyle}>
              <ellipse cx="42.5" cy="52.5" rx="2.4" ry="2.7" fill="#1e293b" />
              <circle cx="43.3" cy="51.4" r="0.85" fill="#ffffff" />
              <ellipse cx="57.5" cy="52.5" rx="2.4" ry="2.7" fill="#1e293b" />
              <circle cx="58.3" cy="51.4" r="0.85" fill="#ffffff" />
            </g>

            {/* Brows */}
            <path
              d="M38.5 47.2 Q42.5 45.2 46.2 47"
              fill="none"
              stroke="#475569"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
            <path
              d="M53.8 47 Q57.5 45.2 61.5 47.2"
              fill="none"
              stroke="#475569"
              strokeWidth="1.35"
              strokeLinecap="round"
            />

            {/* Gentle smile */}
            <path
              d="M44.5 62.5 Q50 67.2 55.5 62.5"
              fill="none"
              stroke="#9a3412"
              strokeOpacity="0.65"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden select-none bg-gradient-to-b from-slate-100 via-sky-50 to-emerald-100 ${className}`}
      style={style}
      role="img"
      aria-label={name ? `Avatar ${name} (Laki-laki)` : 'Avatar Laki-laki'}
    >
      <svg viewBox="0 0 100 128" className="w-full h-full block" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="100%" stopColor="#a7f3d0" />
          </linearGradient>
        </defs>
        <rect width="100" height="128" fill={`url(#${gradId})`} />
        {/* Soft decorative circles */}
        <circle cx="16" cy="20" r="14" fill="#0f766e" fillOpacity="0.08" />
        <circle cx="86" cy="96" r="18" fill="#0369a1" fillOpacity="0.07" />

        <g className={animate ? 'card-avatar-float' : undefined} style={animStyle}>
          {/* White madrasah shirt & emerald accent tie/collar */}
          <path
            d="M12 128 C12 96, 27 83, 50 83 C73 83, 88 96, 88 128 Z"
            fill="#ffffff"
            stroke="#cbd5e1"
            strokeWidth="1.4"
          />
          {/* Vest / jacket shoulders */}
          <path
            d="M12 128 C12 96, 25 85, 38 85 L44 128 Z"
            fill="#0f766e"
          />
          <path
            d="M88 128 C88 96, 75 85, 62 85 L56 128 Z"
            fill="#0f766e"
          />
          {/* Collar */}
          <path d="M40 83 L50 96 L60 83 Z" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1" />
          <path d="M47 93 L53 93 L54 114 L50 119 L46 114 Z" fill="#0f766e" fillOpacity="0.88" />

          {/* Neck */}
          <rect x="43" y="72" width="14" height="16" rx="6" fill="#f3c6a5" />
          {/* Ears */}
          <ellipse cx="30" cy="54" rx="3.4" ry="5" fill="#f3c6a5" />
          <ellipse cx="70" cy="54" rx="3.4" ry="5" fill="#f3c6a5" />

          {/* Face */}
          <ellipse cx="50" cy="53" rx="19.5" ry="22" fill="#fbd4b6" />

          {/* Hair side peek */}
          <path
            d="M31 46 C31 38, 34 34, 38 35 L33 49 Z"
            fill="#1e293b"
          />
          <path
            d="M69 46 C69 38, 66 34, 62 35 L67 49 Z"
            fill="#1e293b"
          />

          {/* Neat Black Peci (Songkok) */}
          <path
            d="M27 36 C27 23, 33 17, 50 17 C67 17, 73 23, 73 36 L71 42 C58 38, 42 38, 29 42 Z"
            fill="#0f172a"
          />
          <path
            d="M29.5 39.2 C42 35.8, 58 35.8, 70.5 39.2"
            fill="none"
            stroke="#fbbf24"
            strokeOpacity="0.65"
            strokeWidth="1.2"
          />

          {/* Eyes (with gentle blink) */}
          <g className={animate ? 'card-avatar-blink' : undefined} style={animStyle}>
            <ellipse cx="42" cy="52" rx="2.4" ry="2.7" fill="#1e293b" />
            <circle cx="42.8" cy="50.9" r="0.85" fill="#ffffff" />
            <ellipse cx="58" cy="52" rx="2.4" ry="2.7" fill="#1e293b" />
            <circle cx="58.8" cy="50.9" r="0.85" fill="#ffffff" />
          </g>

          {/* Brows */}
          <path
            d="M37.8 46.8 Q42 44.5 46 46.5"
            fill="none"
            stroke="#334155"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M54 46.5 Q58 44.5 62.2 46.8"
            fill="none"
            stroke="#334155"
            strokeWidth="1.5"
            strokeLinecap="round"
          />

          {/* Friendly smile */}
          <path
            d="M44 62.5 Q50 67.5 56 62.5"
            fill="none"
            stroke="#9a3412"
            strokeOpacity="0.68"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </div>
  );
}
