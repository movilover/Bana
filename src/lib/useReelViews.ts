import { useEffect, useState } from 'react';
import { fetchStatsMap } from '@/src/lib/videoDistribution';
import { contentKeyFor } from '@/src/lib/videoDistributionCore';

/** reels.viewsCount is not maintained without Cloud Functions, so read the public view stats (cached 5 minutes). */
export function useReelViews(reelId: string, stored = 0, active = true): number {
  const [live, setLive] = useState(0);
  useEffect(() => {
    setLive(0);
    if (!active || !reelId) return;
    let alive = true;
    const key = contentKeyFor('reel', reelId);
    fetchStatsMap([key])
      .then((m) => alive && setLive(m.get(key)?.validViews || 0))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [reelId, active]);
  return Math.max(Number(stored) || 0, live);
}
