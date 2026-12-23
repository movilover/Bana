import React, { useEffect, useState } from 'react';
import { MonetizationBadge, OfficialBadge, PaidVerifiedBadge, VerifiedBadge } from '@/src/components/common/BanaLogo';
import { useLiveBadges } from '@/src/lib/verifiedStatus';
import { DEFAULT_BADGE_CONFIG, getBadgeConfig, type BadgeConfig } from '@/src/lib/badgeConfig';

/**
 * Badges for one user, driven by server-side fields on users/{uid} (live):
 *  - Paid Profile Verification: isVerified + verificationType 'paid'
 *  - Official / Professional:   isVerified + verificationType 'identity' | 'organization' (or legacy, no type)
 *  - Monetization:              isCreator (set by admin when monetization is approved)
 * A user shows only the badges they hold (one, two or three). Admins can switch each type off in
 * adminSettings/badges. Nothing renders until the server confirms; a stale or forged
 * `authorVerified` field on a post/comment/reel is intentionally ignored.
 */
export function LiveVerifiedBadge({ uid, size = 14 }: { uid?: string | null; size?: number }) {
  const info = useLiveBadges(uid);
  const [cfg, setCfg] = useState<BadgeConfig>(DEFAULT_BADGE_CONFIG);
  useEffect(() => {
    let cancelled = false;
    void getBadgeConfig().then((c) => {
      if (!cancelled) setCfg(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!info) return null;
  const paid = info.verified && info.verificationType === 'paid';
  const official = info.verified && info.verificationType !== 'paid';
  const show = {
    paid: paid && cfg.paid,
    official: official && cfg.official,
    monetization: info.creator && cfg.monetization,
  };
  if (!show.paid && !show.official && !show.monetization) return null;
  return (
    <span className="inline-flex items-center gap-0.5 shrink-0">
      {show.official && <OfficialBadge size={size} />}
      {show.paid && (info.badgeIcon ? <VerifiedBadge size={size} icon={info.badgeIcon} color={info.badgeColor} /> : <PaidVerifiedBadge size={size} />)}
      {show.monetization && <MonetizationBadge size={size} />}
    </span>
  );
}
