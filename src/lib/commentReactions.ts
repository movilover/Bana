import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import type { ReactionType } from '@/src/types/bana';

/**
 * Comment reactions reuse the existing `commentLikes/{commentId}_{uid}` document (one per user per comment,
 * so a user can never hold two reactions). The chosen type is stored in an additive `reactionType` field;
 * older documents without it are treated as "like". The existing `likesCount` total on the comment is
 * maintained exactly as before (+1 on add, -1 on remove, unchanged when switching type).
 */
function warnCounter(err: unknown) {
  // The reaction document itself is the source of truth; the stored total is a convenience counter.
  console.warn('[commentReactions] stored likesCount not updated (check Firestore rules)', err);
}

export async function writeCommentReaction(params: {
  commentId: string;
  uid: string;
  previous: ReactionType | null;
  next: ReactionType | null;
}): Promise<void> {
  const { commentId, uid, previous, next } = params;
  const ref = doc(db, 'commentLikes', `${commentId}_${uid}`);
  const commentRef = doc(db, 'comments', commentId);

  if (!previous && next) {
    await setDoc(ref, { userId: uid, commentId, reactionType: next, createdAt: serverTimestamp() });
    await updateDoc(commentRef, { likesCount: increment(1) }).catch(warnCounter);
    return;
  }
  if (previous && !next) {
    await deleteDoc(ref);
    await updateDoc(commentRef, { likesCount: increment(-1) }).catch(warnCounter);
    return;
  }
  if (previous && next && previous !== next) {
    const data = { userId: uid, commentId, reactionType: next, createdAt: serverTimestamp() };
    try {
      await setDoc(ref, data);
    } catch {
      // Some rule sets only allow create/delete: replace the document instead.
      await deleteDoc(ref);
      await setDoc(ref, data);
    }
  }
}

/** Loads (once per id) and tracks the signed-in user's reaction for a list of comments. */
export function useMyCommentReactions(uid: string | undefined, commentIds: string[]) {
  const [mine, setMine] = useState<Record<string, ReactionType | null>>({});
  const requested = useRef<Set<string>>(new Set());

  useEffect(() => {
    requested.current = new Set();
    setMine({});
  }, [uid]);

  const key = commentIds.join('|');
  useEffect(() => {
    if (!uid) return;
    const missing = commentIds.filter((id) => !requested.current.has(id)).slice(0, 40);
    if (missing.length === 0) return;
    missing.forEach((id) => requested.current.add(id));
    let cancelled = false;
    Promise.all(
      missing.map(async (id) => {
        let failed = false;
        const snap = await getDoc(doc(db, 'commentLikes', `${id}_${uid}`)).catch(() => {
          failed = true;
          return null;
        });
        // A failed read is not "no reaction": forget it so a later render retries instead of caching null.
        if (failed) requested.current.delete(id);
        const t = snap?.exists() ? ((snap.data().reactionType as ReactionType) || 'like') : null;
        return [id, t, failed] as const;
      })
    ).then((pairs) => {
      if (cancelled) return;
      setMine((prev) => {
        const next = { ...prev };
        pairs.forEach(([id, t, failed]) => {
          if (!failed && !(id in next)) next[id] = t;
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, key]);

  const set = useCallback((id: string, value: ReactionType | null) => {
    setMine((prev) => ({ ...prev, [id]: value }));
  }, []);

  return { mine, set };
}

/**
 * Real reaction totals for a list of comments, counted from the `commentLikes` documents (the source of truth,
 * one per user per comment) with Firestore's count aggregation. This keeps the number correct after a refresh
 * even when the stored `likesCount` counter could not be updated by a non-author. Falls back silently to the
 * stored value on any error. Capped to 40 comments per page to keep reads small.
 */
export function useCommentReactionTotals(commentIds: string[], refreshKey = 0) {
  const [totals, setTotals] = useState<Record<string, number>>({});
  const key = commentIds.join('|');
  useEffect(() => {
    const ids = commentIds.slice(0, 40);
    if (ids.length === 0) return;
    let cancelled = false;
    Promise.all(
      ids.map(async (id) => {
        try {
          const snap = await getCountFromServer(query(collection(db, 'commentLikes'), where('commentId', '==', id)));
          return [id, snap.data().count] as const;
        } catch {
          return null;
        }
      })
    ).then((pairs) => {
      if (cancelled) return;
      setTotals((prev) => {
        const next = { ...prev };
        pairs.forEach((p) => {
          if (p) next[p[0]] = p[1];
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshKey]);
  const adjust = useCallback((id: string, delta: number, fallback: number) => {
    setTotals((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? fallback) + delta) }));
  }, []);
  return { totals, adjust };
}
