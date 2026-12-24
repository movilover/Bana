import { ReactionIcon } from '@/src/components/feed/ReactionIcons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, X } from 'lucide-react';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { Avatar } from '@/src/components/common/Avatar';
import { REACTIONS } from '@/src/components/feed/ReactionBar';
import { formatCompactNumber, formatRelativeTime } from '@/src/lib/mediaUtils';
import { toMillis } from '@/src/lib/firestoreQuery';
import type { ReactionType } from '@/src/types/bana';

const FETCH_LIMIT = 300;
const PAGE = 30;

interface Row {
  uid: string;
  type: ReactionType;
  createdMs: number;
}
interface Person {
  name: string;
  username: string;
  avatar?: string;
}

/**
 * "People who reacted": everyone who reacted to a photo / video / text post, with a filter tab per reaction.
 * Reads the same `postLikes` documents the reaction button writes, then looks up each person's public profile.
 */
export function ReactionDetailsSheet({
  isOpen,
  onClose,
  targetId,
  totalCount,
  summary,
}: {
  isOpen: boolean;
  onClose: () => void;
  targetId: string;
  totalCount: number;
  summary?: Record<string, number>;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [people, setPeople] = useState<Record<string, Person | null>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState<'all' | ReactionType>('all');
  const [shown, setShown] = useState(PAGE);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setActive('all');
    setShown(PAGE);
    getDocs(query(collection(db, 'postLikes'), where('targetId', '==', targetId), limit(FETCH_LIMIT)))
      .then((snap) => {
        if (cancelled) return;
        const list: Row[] = [];
        snap.forEach((d) => {
          const x = d.data() as { userId?: string; reactionType?: string; createdAt?: unknown };
          const type = REACTIONS.find((r) => r.type === x.reactionType)?.type ?? 'like';
          if (x.userId) list.push({ uid: x.userId, type, createdMs: toMillis(x.createdAt) });
        });
        list.sort((a, b) => b.createdMs - a.createdMs);
        setRows(list);
      })
      .catch(() => {
        if (!cancelled) setError('The list of reactions could not be loaded right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, targetId, reloadKey]);

  const counts = useMemo(() => {
    const local: Record<string, number> = {};
    rows.forEach((r) => (local[r.type] = (local[r.type] || 0) + 1));
    return local;
  }, [rows]);

  const filtered = useMemo(() => (active === 'all' ? rows : rows.filter((r) => r.type === active)), [rows, active]);
  const visible = filtered.slice(0, shown);

  // Look up the profiles of the people currently on screen (only the ones we don't have yet).
  const loadPeople = useCallback(async (uids: string[]) => {
    const missing = uids.filter((u) => !(u in people));
    if (!missing.length) return;
    const entries = await Promise.all(
      missing.map(async (uid) => {
        try {
          const s = await getDoc(doc(db, 'users', uid));
          if (!s.exists()) return [uid, null] as const;
          const d = s.data() as { displayName?: string; username?: string; avatarUrl?: string };
          return [uid, { name: d.displayName || d.username || 'BANA user', username: d.username || '', avatar: d.avatarUrl }] as const;
        } catch {
          return [uid, null] as const;
        }
      })
    );
    setPeople((p) => ({ ...p, ...Object.fromEntries(entries) }));
  }, [people]);

  useEffect(() => {
    if (isOpen && visible.length) void loadPeople(visible.map((v) => v.uid));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, visible.map((v) => v.uid).join(',')]);

  if (!isOpen) return null;

  const tabCount = (t: ReactionType) => Math.max(counts[t] || 0, summary?.[t] || 0);
  const tabs = REACTIONS.filter((r) => tabCount(r.type) > 0);

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label="People who reacted"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md h-[80dvh] sm:h-[600px] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-2 shrink-0">
          <h2 className="flex-1 text-center font-display font-bold text-[17px]">People who reacted ({formatCompactNumber(totalCount)})</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="h-9 w-9 -mr-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center absolute right-3">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div role="tablist" aria-label="Filter by reaction" className="flex items-end gap-1 px-3 border-b border-neutral-200 dark:border-neutral-800 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            role="tab"
            aria-selected={active === 'all'}
            onClick={() => {
              setActive('all');
              setShown(PAGE);
            }}
            className={`shrink-0 px-3 pb-2 pt-1 text-sm font-semibold border-b-2 ${active === 'all' ? 'border-brand text-brand' : 'border-transparent text-neutral-500'}`}
          >
            All {formatCompactNumber(totalCount)}
          </button>
          {tabs.map((r) => (
            <button
              key={r.type}
              type="button"
              role="tab"
              aria-selected={active === r.type}
              aria-label={`${r.label} ${tabCount(r.type)}`}
              onClick={() => {
                setActive(r.type);
                setShown(PAGE);
              }}
              className={`shrink-0 px-2.5 pb-2 pt-1 flex flex-col items-center gap-0.5 border-b-2 ${active === r.type ? 'border-brand' : 'border-transparent'}`}
            >
              <span className="text-[10px] font-semibold tabular-nums text-neutral-600 dark:text-neutral-300 leading-none">{formatCompactNumber(tabCount(r.type))}</span>
              <span className="text-[22px] leading-none"><ReactionIcon type={r.type} size={22} /></span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          {loading && (
            <div className="py-16 flex justify-center text-neutral-400">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          )}
          {!loading && error && (
            <div className="py-12 text-center space-y-2 px-6">
              <p className="text-sm text-neutral-500">{error}</p>
              <button type="button" onClick={() => setReloadKey((n) => n + 1)} className="text-sm font-semibold text-brand">
                Try again
              </button>
            </div>
          )}
          {!loading && !error && filtered.length === 0 && (
            <p className="py-16 text-center text-sm text-neutral-500">No reactions to show.</p>
          )}
          {!loading &&
            visible.map((row) => {
              const person = people[row.uid];
              const meta = REACTIONS.find((r) => r.type === row.type)!;
              return (
                <Link
                  key={`${row.uid}-${row.type}`}
                  to={person?.username ? `/profile/${person.username}` : '#'}
                  onClick={onClose}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-900"
                >
                  <span className="relative shrink-0">
                    <Avatar src={person?.avatar} name={person?.name || '…'} size="md" />
                    <span className="absolute -bottom-1 -right-1 h-[20px] w-[20px] rounded-full bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center text-[12px] leading-none" title={meta.label}>
                      <ReactionIcon type={meta.type} size={18} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold truncate">{person === undefined ? 'Loading…' : person?.name || 'BANA user'}</span>
                    <span className="block text-xs text-neutral-500 truncate">
                      {person?.username ? `@${person.username} · ` : ''}
                      {row.createdMs ? formatRelativeTime(row.createdMs) : ''}
                    </span>
                  </span>
                </Link>
              );
            })}
          {!loading && filtered.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + PAGE)} className="w-full py-3 text-sm font-semibold text-brand hover:bg-neutral-50 dark:hover:bg-neutral-900">
              Show more
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
