import React from 'react';
import { BadgeCheck, BadgeDollarSign, ShieldCheck, Sparkles } from 'lucide-react';

export function BanaLogo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <span className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#2F86FF] via-[#0866FF] to-[#0553D6] shadow-[0_4px_12px_rgba(8,102,255,0.35)]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6 4.5H13.5C16.2614 4.5 18.5 6.41776 18.5 8.83333C18.5 10.42 17.55 11.81 16.12 12.56C17.85 13.28 19 14.88 19 16.75C19 19.3734 16.5376 21.5 13.5 21.5H6V4.5Z"
            className="stroke-white"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M6 12.5H13.5" className="stroke-white" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-neutral-950" />
      </span>
      {!compact && (
        <span className="font-display font-extrabold text-xl tracking-tight text-[#172033] dark:text-white">
          BANA
        </span>
      )}
    </span>
  );
}

export function VerifiedBadge({ size = 15 }: { size?: number }) {
  return (
    <span
      title="Verified BANA Account"
      role="img"
      aria-label="Verified account"
      className="inline-flex items-center text-brand dark:text-blue-400 shrink-0"
    >
      <BadgeCheck style={{ width: size, height: size }} />
    </span>
  );
}

export function CreatorBadge({ size = 14 }: { size?: number }) {
  return (
    <span title="Approved BANA Creator" className="inline-flex items-center text-amber-600 dark:text-amber-400 shrink-0">
      <Sparkles style={{ width: size, height: size }} />
    </span>
  );
}

/** Badge 1: Paid Profile Verification (blue seal with check). Same look as the original single badge. */
export function PaidVerifiedBadge({ size = 15 }: { size?: number }) {
  return (
    <span
      title="Verified profile (paid verification)"
      role="img"
      aria-label="Paid verified profile"
      className="inline-flex items-center text-brand dark:text-blue-400 shrink-0"
    >
      <BadgeCheck style={{ width: size, height: size }} />
    </span>
  );
}

/** Badge 2: Official / Professional account verified by BANA administrators (solid black shield). */
export function OfficialBadge({ size = 15 }: { size?: number }) {
  return (
    <span
      title="Official / professional account verified by BANA"
      role="img"
      aria-label="Official verified account"
      className="inline-flex items-center text-neutral-950 dark:text-white shrink-0"
    >
      <ShieldCheck style={{ width: size, height: size }} strokeWidth={2.4} />
    </span>
  );
}

/** Badge 3: Monetization-approved creator (amber coin seal). */
export function MonetizationBadge({ size = 15 }: { size?: number }) {
  return (
    <span
      title="Monetization-approved BANA creator"
      role="img"
      aria-label="Monetization approved creator"
      className="inline-flex items-center text-amber-600 dark:text-amber-400 shrink-0"
    >
      <BadgeDollarSign style={{ width: size, height: size }} />
    </span>
  );
}
