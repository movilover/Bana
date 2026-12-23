import { useEffect, useState } from 'react';
import { collection, getCountFromServer, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { CLOUD_FUNCTIONS_ENABLED } from '@/src/lib/firebasePlan';

const MAX = 300;

/**
 * Without Cloud Functions nothing maintains likesCount on posts/reels, so count the postLikes documents
 * themselves: every user sees the same number and users cannot forge a counter.
 */
export function useLiveReactions(targetId: string, active = true) {
  const [live, setLive] = useState<{ total: number; summary: Record<string, number> } | null>(null);
  useEffect(() => {
    setLive(null);
    if (CLOUD_FUNCTIONS_ENABLED || !active || !targetId) return;
    const all = query(collection(db, 'postLikes'), where('targetId', '==', targetId));
    let alive = true;
    const stop = onSnapshot(
      query(all, limit(MAX)),
      async (snap) => {
        const summary: Record<string, number> = {};
        snap.forEach((d) => {
          const type = d.data().reactionType || 'like';
          summary[type] = (summary[type] || 0) + 1;
        });
        let total = snap.size;
        if (total === MAX) total = await getCountFromServer(all).then((c) => c.data().count).catch(() => MAX);
        if (alive) setLive({ total, summary });
      },
      () => {}
    );
    return () => {
      alive = false;
      stop();
    };
  }, [targetId, active]);
  return live;
}
