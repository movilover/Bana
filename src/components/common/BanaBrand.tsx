import React, { useId } from 'react';

/**
 * BANA brand pieces used by the loading screen and Messenger.
 * Both are pure SVG (no font files), so they look the same on every phone and cost almost nothing to load.
 * - BanaMark: black "B" inside a small white rounded box.
 * - BanaWordmark: "BANA" in a spray-paint graffiti style (rough edges, overspray dots, a few drips).
 *   It is drawn with currentColor, so it is black on light screens and white on dark screens.
 */

// stem runs the full height (7.25 → 41.75) so the corners are clean; bowls are centre-lines of a 7.5 stroke
const B_PATH = 'M16 7.25 V41.75 M16 11 H27 A7 7 0 0 1 27 25 H16 M16 25 H29 A6.5 6.5 0 0 1 29 38 H16';

export function BanaMark({ className = 'h-10 w-10', title = 'BANA' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} role="img" aria-label={title} focusable="false">
      <rect x="1" y="1" width="46" height="46" rx="12" fill="#fff" stroke="#0a0a0a" strokeOpacity="0.12" strokeWidth="1.5" />
      <path d={B_PATH} fill="none" stroke="#0a0a0a" strokeWidth="7.5" strokeLinejoin="round" />
    </svg>
  );
}

// Every stroke is drawn taller than the letters and then clipped to the same top/bottom line (y 4 → 114),
// so B, A, N, A all have flat, equal-height tops and feet like block graffiti.
const LETTERS =
  // B
  'M13 -10 V130 M13 14 H40 A23 23 0 0 1 40 60 H13 M13 60 H44 A22 22 0 0 1 44 104 H13 ' +
  // A
  'M90.75 130 L132 14 L173.25 130 M114 78 H150 ' +
  // N
  'M196 -10 V130 M246 -10 V130 M196 14 L246 104 ' +
  // A
  'M260.75 130 L302 14 L343.25 130 M284 78 H320';

export function BanaWordmark({ className = 'h-7 w-auto', title = 'BANA' }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, '');
  const spray = `bana-spray-${id}`;
  return (
    <svg
      viewBox="-6 -6 372 160"
      className={className}
      role="img"
      aria-label={title}
      focusable="false"
      style={{ color: 'inherit', overflow: 'visible' }}
    >
      <defs>
        <clipPath id={`${spray}-clip`}>
          <rect x="-40" y="4" width="440" height="110" />
        </clipPath>
        <filter id={spray} filterUnits="userSpaceOnUse" x="-30" y="-30" width="430" height="210" colorInterpolationFilters="sRGB">
          {/* rough, sprayed edges */}
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="edge" />
          <feDisplacementMap in="SourceGraphic" in2="edge" scale="5" xChannelSelector="R" yChannelSelector="G" result="rough" />
          {/* overspray: fine dots in a halo around the letters */}
          <feMorphology in="SourceAlpha" operator="dilate" radius="8" result="halo" />
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="1" seed="11" result="grain" />
          <feColorMatrix
            in="grain"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  14 0 0 0 -8.4"
            result="dots"
          />
          <feComposite in="dots" in2="halo" operator="in" result="haloDots" />
          <feFlood floodColor="currentColor" result="ink" />
          <feComposite in="ink" in2="haloDots" operator="in" result="speckle" />
          <feMerge>
            <feMergeNode in="speckle" />
            <feMergeNode in="rough" />
          </feMerge>
        </filter>
      </defs>
      <g filter={`url(#${spray})`} fill="none" stroke="currentColor">
        <g clipPath={`url(#${spray}-clip)`}>
          <path d={LETTERS} strokeWidth="21" strokeLinejoin="miter" strokeMiterlimit="3" />
        </g>
        {/* paint drips */}
        <g strokeLinecap="round">
          <path d="M30 108 V132" strokeWidth="7" />
          <path d="M160 108 V126" strokeWidth="6" />
          <path d="M198 108 V138" strokeWidth="7" />
          <path d="M330 108 V148" strokeWidth="7" />
        </g>
        <g fill="currentColor" stroke="none">
          <circle cx="30" cy="134" r="4.6" />
          <circle cx="160" cy="128" r="4" />
          <circle cx="198" cy="140" r="4.6" />
          <circle cx="330" cy="150" r="4.6" />
        </g>
      </g>
    </svg>
  );
}

/** Mark + wordmark side by side, as used in the Messenger header. */
export function BanaBrandLockup({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <BanaMark className="h-10 w-10 shrink-0" />
      <BanaWordmark className="h-[26px] w-auto text-neutral-950 dark:text-white" />
    </span>
  );
}
