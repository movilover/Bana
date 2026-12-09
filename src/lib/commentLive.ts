import { useEffect, useState } from 'react';
import { collection, getCountFromServer, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { CLOUD_FUNCTIONS_ENABLED, readSessionCache, writeSessionCache } from '@/src/lib/firebasePlan';
import type { ReactionType } from '@/src/types/bana';

/**
 * Why this file exists
 * --------------------
 * `posts/{id}.commentsCount`, `reels/{id}.commentsCount` and `comments/{id}.likesCount` are only maintained by
 * Cloud Functions (Blaze) or by the owner's client. On the default Spark plan nothing increments them for other
 * people's content, so after a refresh the numbers fell back to the stale stored value even though the comment and
 * reaction documents themselves were saved correctly.
 *
 * These helpers read the real documents (`comments`, `commentLikes`) so the UI always shows what is actually saved.
 * Nothing here writes data and no schema or rule changes are needed.
 */

export interface CommentReactionStat {
  total: number;
  byType: Partial<Record<ReactionType, number>>;
}

const COUNT_TTL_MS = 45 * 1000;

/** Real number of visible (not soft-deleted) comments on a post/reel, or null if it could not be counted. */
export async function fetchLiveCommentCount(targetId: string): Promise<number | null> {
  if (!targetId) return null;
  try {
    const [all, deleted] = await Promise.all([
      getCountFromServer(query(collection(db, 'comments'), where('targetId', '==', targetId))),
      getCountFromServer(
        query(collection(db, 'comments'), where('targetId', '==', targetId), where('deletionStatus', '==', 'soft_deleted'))
      ).catch(() => null),
    ]);
    return Math.max(0, all.data().count - (deleted ? deleted.data().count : 0));
  } catch {
    return null;
  }
}

/**
 * Reaction totals (and per-type breakdown) for a set of comments, read from `commentLikes`.
 * Older documents without `reactionType` count as "like". Returns null if the collection cannot be listed.
 */
export async function fetchCommentReactionStats(
  commentIds: string[]
): Promise<Record<string, CommentReactionStat> | null> {
  const ids = Array.from(new Set(commentIds.filter(Boolean)));
  if (ids.length === 0) return {};
  const out: Record<string, CommentReactionStat> = {};
  ids.forEach((id) => (out[id] = { total: 0, byType: {} }));
  try {
    for (let i = 0; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      const snap = await getDocs(query(collection(db, 'commentLikes'), where('commentId', 'in', chunk)));
      snap.forEach((d) => {
        const x = d.data() as { commentId?: string; reactionType?: ReactionType };
        const cid = String(x.commentId || '');
        if (!out[cid]) return;
        const t = (x.reactionType || 'like') as ReactionType;
        out[cid].total += 1;
        out[cid].byType[t] = (out[cid].byType[t] || 0) + 1;
      });
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Comment count for a feed card. Uses the stored number on first paint, then replaces it with the real count
 * (Spark plan only; with Cloud Functions enabled the stored counter is authoritative).
 */
export function useLiveCommentCount(targetId: string, stored: number, refreshKey: unknown = 0): number {
  const [live, setLive] = useState<number | null>(() =>
    CLOUD_FUNCTIONS_ENABLED ? null : readSessionCache<number>(`bana_ccount_${targetId}`, COUNT_TTL_MS)
  );

  useEffect(() => {
    if (CLOUD_FUNCTIONS_ENABLED || !targetId) return;
    let cancelled = false;
    fetchLiveCommentCount(targetId).then((n) => {
      if (cancelled || n === null) return;
      setLive(n);
      writeSessionCache(`bana_ccount_${targetId}`, n);
    });
    return () => {
      cancelled = true;
    };
  }, [targetId, refreshKey]);

  return live ?? stored;
}
