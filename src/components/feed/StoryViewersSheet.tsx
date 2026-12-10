import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import type { BanaUser, ReactionType } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { ReactionIcon } from '@/src/components/feed/ReactionIcons';
import { fetchUsersByIds } from '@/src/lib/socialGraph';

interface Row {
  user: BanaUser;
  reaction?: ReactionType;
}

/** "Story viewers" list (only offered to the story's owner): who saw it and who reacted. */
export function StoryViewersSheet({ storyId, onClose }: { storyId: string; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [views, likes] = await Promise.all([
          getDocs(query(collection(db, 'storyViews'), where('storyId', '==', storyId), limit(100))),
          getDocs(query(collection(db, 'postLikes'), where('targetId', '==', storyId), limit(200))).catch(() => null),
        ]);
        const reactions = new Map<string, ReactionType>();
        likes?.forEach((d) => {
          const x = d.data() as { userId?: string; reactionType?: ReactionType };
          if (x.userId) reactions.set(x.userId, (x.reactionType || 'love') as ReactionType);
        });
        const ids = new Set<string>(reactions.keys());
        views.forEach((d) => {
          const v = (d.data() as { viewerId?: string }).viewerId;
          if (v) ids.add(v);
        });
        const users = await fetchUsersByIds(Array.from(ids));
        if (cancelled) return;
        const list = users
          .map((user) => ({ user, reaction: reactions.get(user.uid) }))
          .sort((a, b) => Number(Boolean(b.reaction)) - Number(Boolean(a.reaction)));
        setRows(list);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storyId]);

  return (
    <div className="absolute inset-0 z-40 flex items-end bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Story viewers"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[70%] rounded-t-3xl bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white flex flex-col overflow-hidden animate-[bana-sheet-up_220ms_ease-out]"
      >
        <div className="pt-2.5 pb-1">
          <div className="w-11 h-1.5 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto" />
        </div>
        <div className="flex items-center justify-between px-5 pb-2 border-b border-neutral-100 dark:border-neutral-800">
          <h3 className="font-display font-bold text-lg">Viewers{rows ? ` (${rows.length})` : ''}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="h-10 w-10 -mr-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-3 py-2">
          {failed ? (
            <p className="py-10 text-center text-sm text-neutral-500">Viewers could not be loaded right now.</p>
          ) : !rows ? (
            <div className="space-y-3 p-2">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-12 rounded-xl bg-neutral-100 dark:bg-neutral-900 animate-pulse" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-neutral-500">No viewers yet.</p>
          ) : (
            rows.map(({ user, reaction }) => (
              <div key={user.uid} className="flex items-center gap-3 px-2 py-2 rounded-xl">
                <Avatar src={user.avatarUrl} name={user.displayName} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold truncate">{user.displayName}</p>
                  <p className="text-xs text-neutral-500 truncate">@{user.username}</p>
                </div>
                {reaction && <ReactionIcon type={reaction} size={26} />}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
