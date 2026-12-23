import { Coins, Crown, Star } from 'lucide-react';
import React from 'react';
import { BadgeCheck, BadgeDollarSign, ShieldCheck, Sparkles } from 'lucide-react';
import { BanaBrandLockup, BanaMark } from '@/src/components/common/BanaBrand';

export function BanaLogo({ compact = false }: { compact?: boolean }) {
  // One logo for the whole site: the supplied B icon + spray "BANA" wordmark (see BanaBrand.tsx).
  return compact ? <BanaMark className="h-9 w-9" /> : <BanaBrandLockup />;
}

const BADGE_ICONS: Record<string, typeof BadgeCheck> = { check: BadgeCheck, star: Star, gold: Coins, crown: Crown };

export function VerifiedBadge({ size = 15, icon = 'check', color }: { size?: number; icon?: string; color?: string }) {
  const Icon = BADGE_ICONS[icon] || BadgeCheck;
  return (
    <span title="Verified BANA Account" role="img" aria-label="Verified account" style={{ color }}
      className="inline-flex items-center text-brand dark:text-blue-400 shrink-0">
      <Icon style={{ width: size, height: size }} />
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
