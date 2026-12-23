import { useEffect, useMemo, useState } from 'react';
import { fetchStatsMap } from '@/src/lib/videoDistribution';
import { contentKeyFor } from '@/src/lib/videoDistributionCore';

/** Overlays public view stats on a list of reels. Batched 30 per query and cached 5 minutes by fetchStatsMap. */
export function useWithViews<T extends { id: string; viewsCount?: number }>(items: T[], type: 'reel' | 'post' = 'reel'): T[] {
  const [views, setViews] = useState<Record<string, number>>({});
  const ids = items.slice(0, 300).map((i) => i.id).join(',');
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    fetchStatsMap(ids.split(',').map((id) => contentKeyFor(type, id)))
      .then((m) => alive && setViews(Object.fromEntries([...m].map(([k, v]) => [k, v.validViews]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ids, type]);
  return useMemo(() => items.map((i) => ({ ...i, viewsCount: Math.max(Number(i.viewsCount) || 0, views[contentKeyFor(type, i.id)] || 0) })), [items, views]);
}
