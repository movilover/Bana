import { useCallback, useEffect, useState } from 'react';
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
export function useLiveCommentCount(targetId: string, stored: number, refreshKey: unknown = 0, enabled = true): number {
  const [live, setLive] = useState<number | null>(() =>
    CLOUD_FUNCTIONS_ENABLED ? null : readSessionCache<number>(`bana_ccount_${targetId}`, COUNT_TTL_MS)
  );
  const [tick, setTick] = useState(0);

  // A comment was added / removed somewhere else on the page (e.g. the comments sheet): recount.
  useEffect(() => {
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<{ targetId?: string }>).detail?.targetId === targetId) setTick((n) => n + 1);
    };
    window.addEventListener(COMMENTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(COMMENTS_CHANGED_EVENT, onChanged);
  }, [targetId]);

  useEffect(() => {
    if (CLOUD_FUNCTIONS_ENABLED || !targetId || !enabled) return;
    let cancelled = false;
    fetchLiveCommentCount(targetId).then((n) => {
      if (cancelled || n === null) return;
      setLive(n);
      writeSessionCache(`bana_ccount_${targetId}`, n);
    });
    return () => {
      cancelled = true;
    };
  }, [targetId, refreshKey, enabled, tick]);

  return live ?? stored;
}

const COMMENTS_CHANGED_EVENT = 'bana:comments-changed';
/** Tell visible counters that the comments of `targetId` changed. */
export function notifyCommentsChanged(targetId: string) {
  try {
    window.sessionStorage.removeItem(`bana_ccount_${targetId}`);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(COMMENTS_CHANGED_EVENT, { detail: { targetId } }));
}

/**
 * Real per-comment reaction totals for a list of comment ids (see fetchCommentReactionStats), with an optimistic
 * `adjust` so a tap is reflected instantly and `refresh` to confirm against what was really saved.
 */
export function useCommentReactionStats(ids: string[]) {
  const key = ids.join('|');
  const [stats, setStats] = useState<Record<string, CommentReactionStat>>({});
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const list = key ? key.split('|') : [];
    const res = await fetchCommentReactionStats(list);
    if (res) {
      setStats(res);
      setLoaded(true);
    }
  }, [key]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const adjust = useCallback(
    (commentId: string, previous: ReactionType | null, next: ReactionType | null, fallbackTotal = 0) => {
      setStats((prev) => {
        const cur = prev[commentId] || { total: fallbackTotal, byType: {} };
        const byType = { ...cur.byType };
        let total = cur.total;
        if (previous) {
          byType[previous] = Math.max(0, (byType[previous] || 0) - 1);
          total = Math.max(0, total - 1);
        }
        if (next) {
          byType[next] = (byType[next] || 0) + 1;
          total += 1;
        }
        return { ...prev, [commentId]: { total, byType } };
      });
    },
    []
  );

  return { stats, loaded, refresh, adjust };
}

/** The most-used reaction types on a comment (highest first). */
export function topReactionTypes(stat: CommentReactionStat | undefined, max = 3): ReactionType[] {
  if (!stat) return [];
  return (Object.entries(stat.byType) as [ReactionType, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([t]) => t);
}
