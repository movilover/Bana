import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Globe, Loader2, Send, Trash2, X } from 'lucide-react';
import { collection, doc, getDoc, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { BanaComment, ReactionType } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { CommentSkeleton, ErrorNotice } from '@/src/components/common/Skeletons';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { ReactionPickerButton, getReactionMeta } from '@/src/components/feed/ReactionBar';
import { createHardenedComment, formatVisibleCommentText, softDeleteComment } from '@/src/lib/comments';
import { useMyCommentReactions, writeCommentReaction } from '@/src/lib/commentReactions';
import { fetchCommentReactionStats, fetchLiveCommentCount, type CommentReactionStat } from '@/src/lib/commentLive';
import { sortByCreatedAtAsc, subscribeWithIndexFallback, toMillis } from '@/src/lib/firestoreQuery';
import { formatCompactNumber, formatRelativeTime } from '@/src/lib/mediaUtils';
import { formatFirebaseErrorMessage, logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';

type SortMode = 'relevant' | 'newest' | 'oldest';
const SORT_LABEL: Record<SortMode, string> = {
  relevant: 'Most relevant',
  newest: 'Newest',
  oldest: 'Oldest',
};

interface TargetSummary {
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  createdAt?: any;
  text: string;
  likes: number;
  shares: number;
}

/**
 * Full-screen Comments page: /comments/:targetType/:targetId  (targetType = post | reel).
 * Uses the existing `comments` / `commentLikes` collections and the existing hardened create/delete helpers,
 * so every comment and reaction made here is the same data the feed and Reels already read.
 */
export function CommentsPage() {
  const { targetType: rawType, targetId = '' } = useParams();
  const targetType: 'post' | 'reel' = rawType === 'reel' ? 'reel' : 'post';
  const navigate = useNavigate();
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();

  const [target, setTarget] = useState<TargetSummary | null>(null);
  const [comments, setComments] = useState<BanaComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [commentLimit, setCommentLimit] = useState(60);
  const [sort, setSort] = useState<SortMode>('relevant');
  const [sortOpen, setSortOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<BanaComment | null>(null);
  const [sending, setSending] = useState(false);
  const [liveCount, setLiveCount] = useState<number | null>(null);
  const [stats, setStats] = useState<Record<string, CommentReactionStat>>({});
  const [statsLoaded, setStatsLoaded] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busyReact = useRef<Set<string>>(new Set());
  const sendBusy = useRef(false);

  const { mine, set: setMine } = useMyCommentReactions(firebaseUser?.uid, comments.map((c) => c.id));

  // Header summary of the post / reel being discussed.
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    getDoc(doc(db, targetType === 'reel' ? 'reels' : 'posts', targetId))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const d = snap.data() as any;
        setTarget({
          authorName: d.authorName || d.authorUsername || 'BANA user',
          authorUsername: d.authorUsername || '',
          authorAvatar: d.authorAvatar,
          createdAt: d.createdAt,
          text: String(d.content || d.caption || d.title || ''),
          likes: Number(d.likesCount || 0),
          shares: Number(d.sharesCount || 0),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [targetId, targetType]);

  // Live comments (real-time, so a new comment appears instantly and survives refresh / re-login).
  useEffect(() => {
    if (!targetId) return;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      setLoading(false);
      setError('Comments are taking too long to load. Check your connection and retry.');
    }, 15000);
    const unsub = subscribeWithIndexFallback<BanaComment>({
      primaryQuery: query(
        collection(db, 'comments'),
        where('targetId', '==', targetId),
        orderBy('createdAt', 'asc'),
        limit(commentLimit)
      ),
      fallbackQuery: query(collection(db, 'comments'), where('targetId', '==', targetId), limit(commentLimit)),
      comparator: sortByCreatedAtAsc,
      onData: (list) => {
        window.clearTimeout(timer);
        setComments(list);
        setLoading(false);
        setError(null);
      },
      onError: (err) => {
        window.clearTimeout(timer);
        logFirestoreError(err, OperationType.LIST, 'comments');
        setLoading(false);
        setError('Comments could not be loaded right now.');
      },
    });
    return () => {
      window.clearTimeout(timer);
      unsub();
    };
  }, [targetId, commentLimit, reloadKey]);

  // Real totals: reactions per comment and the true comment count.
  const idsKey = comments.map((c) => c.id).join('|');
  const refreshStats = useCallback(async () => {
    const ids = idsKey ? idsKey.split('|') : [];
    const res = await fetchCommentReactionStats(ids);
    if (res) {
      setStats(res);
      setStatsLoaded(true);
    }
  }, [idsKey]);
  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);
  useEffect(() => {
    let cancelled = false;
    fetchLiveCommentCount(targetId).then((n) => {
      if (!cancelled && n !== null) setLiveCount(n);
    });
    return () => {
      cancelled = true;
    };
  }, [targetId, comments.length]);

  const visible = useMemo(() => comments.filter((c) => c.deletionStatus !== 'soft_deleted' || comments.some((r) => r.parentCommentId === c.id)), [comments]);
  const repliesByParent = useMemo(() => {
    const m = new Map<string, BanaComment[]>();
    visible.forEach((c) => {
      if (!c.parentCommentId) return;
      const arr = m.get(c.parentCommentId) || [];
      arr.push(c);
      m.set(c.parentCommentId, arr);
    });
    return m;
  }, [visible]);

  const reactionTotal = (c: BanaComment) => (statsLoaded && stats[c.id] ? stats[c.id].total : c.likesCount || 0);

  const topLevel = useMemo(() => {
    const tops = visible.filter((c) => !c.parentCommentId);
    const score = (c: BanaComment) => reactionTotal(c) * 2 + (repliesByParent.get(c.id)?.length || 0) * 3;
    return [...tops].sort((a, b) => {
      if (sort === 'newest') return toMillis(b.createdAt) - toMillis(a.createdAt);
      if (sort === 'oldest') return toMillis(a.createdAt) - toMillis(b.createdAt);
      return score(b) - score(a) || toMillis(b.createdAt) - toMillis(a.createdAt);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, repliesByParent, sort, stats, statsLoaded]);

  const totalComments = liveCount ?? visible.filter((c) => c.deletionStatus !== 'soft_deleted').length;

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(targetType === 'reel' ? '/reels' : '/discover');
  };

  const startReply = (c: BanaComment) => {
    if (!firebaseUser) return openAuthModal('Sign in to reply to comments.');
    setReplyTo(c);
    window.setTimeout(() => inputRef.current?.focus(), 30);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return openAuthModal('Sign in to comment.');
    const clean = text.trim();
    if (!clean || sendBusy.current) return;
    sendBusy.current = true;
    setSending(true);
    const parent = replyTo;
    // Replies are one level deep: replying to a reply attaches to the same top-level comment so it is never orphaned.
    const rootId = parent ? parent.parentCommentId || parent.id : undefined;
    setText('');
    setReplyTo(null);
    try {
      await createHardenedComment({
        targetType,
        targetId,
        authorId: firebaseUser.uid,
        authorUsername: profile.username,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl || '',
        content: clean,
        parentCommentId: rootId,
        replyToUsername: parent?.authorUsername,
      });
      if (rootId) setExpanded((prev) => new Set(prev).add(rootId));
    } catch (err: any) {
      if (err?.message !== 'Duplicate submission ignored.') {
        logFirestoreError(err, OperationType.CREATE, 'comments');
        setText(clean);
        setReplyTo(parent);
        toast.error(formatFirebaseErrorMessage(err) || 'Comment could not be posted. Please try again.');
      }
    } finally {
      sendBusy.current = false;
      setSending(false);
    }
  };

  const react = async (c: BanaComment, reaction: ReactionType) => {
    if (!firebaseUser) return openAuthModal('Sign in to react to comments.');
    if (busyReact.current.has(c.id)) return;
    busyReact.current.add(c.id);
    const previous = mine[c.id] ?? null;
    const next = previous === reaction ? null : reaction;
    const before = stats;
    // Optimistic update of the per-type breakdown.
    setMine(c.id, next);
    setStats((prev) => {
      const cur = prev[c.id] || { total: c.likesCount || 0, byType: {} };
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
      return { ...prev, [c.id]: { total, byType } };
    });
    try {
      await writeCommentReaction({ commentId: c.id, uid: firebaseUser.uid, previous, next });
      void refreshStats(); // confirm against what was really saved
    } catch (err) {
      setMine(c.id, previous);
      setStats(before);
      logFirestoreError(err, OperationType.WRITE, `commentLikes/${c.id}_${firebaseUser.uid}`);
      toast.error('Could not save your reaction. Please try again.');
    } finally {
      busyReact.current.delete(c.id);
    }
  };

  const remove = async (c: BanaComment) => {
    if (!firebaseUser) return;
    try {
      await softDeleteComment(c, firebaseUser.uid, (repliesByParent.get(c.id)?.length || 0) > 0);
      toast.info('Comment removed.');
    } catch {
      toast.error('Could not delete comment.');
    }
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const renderComment = (c: BanaComment, isReply: boolean) => {
    const mineReaction = mine[c.id] ?? null;
    const stat = statsLoaded ? stats[c.id] : undefined;
    const total = reactionTotal(c);
    const topTypes = stat
      ? (Object.entries(stat.byType) as [ReactionType, number][])
          .filter(([, n]) => n > 0)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([t]) => t)
      : [];
    const deleted = c.deletionStatus === 'soft_deleted';
    const isOwner = firebaseUser?.uid === c.authorId;
    return (
      <div key={c.id} className="flex gap-2.5" data-testid="comment-row">
        <Link to={`/profile/${c.authorUsername}`} className="shrink-0 mt-0.5">
          <Avatar src={c.authorAvatar} name={c.authorName} size={isReply ? 'sm' : 'md'} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="relative inline-block max-w-full">
            <div className="rounded-2xl bg-neutral-100 dark:bg-neutral-800 px-3.5 py-2">
              <p className="text-[13px] font-bold text-neutral-950 dark:text-white flex items-center gap-1 flex-wrap">
                <Link to={`/profile/${c.authorUsername}`} className="hover:underline">
                  {c.authorName}
                </Link>
                <LiveVerifiedBadge uid={c.authorId} size={12} />
                <span className="text-[11px] font-normal text-neutral-500">{formatRelativeTime(c.createdAt)}</span>
              </p>
              <p
                className={`text-sm leading-snug break-words whitespace-pre-wrap ${
                  deleted ? 'italic text-neutral-500' : 'text-neutral-900 dark:text-neutral-100'
                }`}
              >
                {c.replyToUsername && !deleted && <span className="text-brand font-semibold">@{c.replyToUsername} </span>}
                {formatVisibleCommentText(c)}
              </p>
            </div>
            {total > 0 && !deleted && (
              <span className="absolute -bottom-2.5 right-1 inline-flex items-center gap-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-sm px-1.5 py-0.5 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200">
                {(topTypes.length ? topTypes : (['like'] as ReactionType[])).map((t) => (
                  <span key={t} className="text-xs leading-none">
                    {getReactionMeta(t).emoji}
                  </span>
                ))}
                <span className="tabular-nums">{formatCompactNumber(total)}</span>
              </span>
            )}
          </div>

          {!deleted && (
            <div className="mt-1.5 flex items-center gap-4 pl-2 text-[12px] font-semibold text-neutral-500">
              <ReactionPickerButton
                variant="inline"
                currentReaction={mineReaction}
                totalCount={0}
                onSelect={(r) => react(c, r)}
              />
              <button type="button" onClick={() => startReply(c)} className="min-h-[32px] hover:text-neutral-950 dark:hover:text-white">
                Reply
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={() => remove(c)}
                  aria-label="Delete comment"
                  className="min-h-[32px] inline-flex items-center gap-1 hover:text-rose-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {!isReply && (repliesByParent.get(c.id)?.length || 0) > 0 && (
            <div className="mt-2">
              {(() => {
                const replies = repliesByParent.get(c.id) || [];
                const open = expanded.has(c.id);
                const shown = open ? replies : replies.slice(0, 1);
                return (
                  <div className="space-y-3 border-l-2 border-neutral-200 dark:border-neutral-800 pl-3 ml-1">
                    {shown.map((r) => renderComment(r, true))}
                    {replies.length > 1 && (
                      <button
                        type="button"
                        onClick={() => toggleExpanded(c.id)}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-neutral-700 dark:text-neutral-300 hover:underline"
                      >
                        {open ? (
                          <>
                            Hide replies <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            View more replies ({replies.length - 1}) <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white">
      {/* Header */}
      <header className="shrink-0 h-14 px-2 flex items-center border-b border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-950/95 backdrop-blur pt-[env(safe-area-inset-top)] box-content">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back"
          className="h-11 w-11 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="flex-1 text-center font-display font-bold text-base">Comments</h1>
        <span className="w-11" aria-hidden="true" />
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-2xl mx-auto px-4 pb-6">
          {/* Target summary */}
          {target && (
            <section className="py-4 border-b border-neutral-100 dark:border-neutral-800">
              <div className="flex items-center gap-3">
                <Avatar src={target.authorAvatar} name={target.authorName} size="lg" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-[15px] truncate">{target.authorName}</p>
                  <p className="text-xs text-neutral-500 flex items-center gap-1">
                    {formatRelativeTime(target.createdAt)} · <Globe className="w-3 h-3" />
                  </p>
                </div>
              </div>
              {target.text && <p className="mt-3 text-[15px] leading-snug break-words line-clamp-4">{target.text}</p>}
              <p className="mt-3 flex items-center justify-between text-xs text-neutral-500">
                <span>{formatCompactNumber(target.likes)} reactions</span>
                <span>
                  {formatCompactNumber(totalComments)} comments
                  {target.shares > 0 && <> · {formatCompactNumber(target.shares)} shares</>}
                </span>
              </p>
            </section>
          )}

          {/* Sort */}
          <div className="relative py-3">
            <button
              type="button"
              onClick={() => setSortOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              className="inline-flex items-center gap-1 text-sm font-semibold"
            >
              {SORT_LABEL[sort]} <ChevronDown className="w-4 h-4" />
            </button>
            {sortOpen && (
              <>
                <button type="button" aria-label="Close sort menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setSortOpen(false)} />
                <ul
                  role="listbox"
                  className="absolute left-0 top-10 z-20 w-48 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg py-1"
                >
                  {(Object.keys(SORT_LABEL) as SortMode[]).map((k) => (
                    <li key={k}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={sort === k}
                        onClick={() => {
                          setSort(k);
                          setSortOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        {SORT_LABEL[k]}
                        {sort === k && <Check className="w-4 h-4 text-brand" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {/* List */}
          {loading && comments.length === 0 && <CommentSkeleton rows={4} />}
          {error && comments.length === 0 && <ErrorNotice message={error} onRetry={() => setReloadKey((n) => n + 1)} />}
          {!loading && !error && topLevel.length === 0 && (
            <div className="py-14 text-center text-sm text-neutral-500">
              <p className="font-semibold text-neutral-800 dark:text-neutral-200">No comments yet</p>
              <p className="mt-1">Be the first to share your thoughts.</p>
            </div>
          )}
          <div className="space-y-5 pb-2">{topLevel.map((c) => renderComment(c, false))}</div>

          {comments.length >= commentLimit && (
            <button
              type="button"
              onClick={() => setCommentLimit((l) => l + 60)}
              className="mt-5 w-full h-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-sm font-semibold hover:bg-neutral-200 dark:hover:bg-neutral-700"
            >
              Load more comments
            </button>
          )}
        </div>
      </div>

      {/* Composer */}
      <form
        onSubmit={submit}
        className="shrink-0 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="max-w-2xl mx-auto px-3 py-2.5">
          {replyTo && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-neutral-100 dark:bg-neutral-800 px-3 py-1.5 text-xs">
              <span className="truncate">
                Replying to <strong>{replyTo.authorName}</strong>
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="h-6 w-6 flex items-center justify-center">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'Guest'} size="sm" />
            <input
              ref={inputRef}
              type="text"
              value={text}
              maxLength={1500}
              onFocus={() => {
                if (!firebaseUser) openAuthModal('Sign in to write a comment on BANA.');
              }}
              onChange={(e) => setText(e.target.value)}
              placeholder={replyTo ? `Reply to ${replyTo.authorName}...` : 'Write a comment...'}
              aria-label="Write a comment"
              className="flex-1 h-11 rounded-full bg-neutral-100 dark:bg-neutral-800 px-4 text-sm outline-none focus:ring-2 focus:ring-brand/40 placeholder:text-neutral-500"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send comment"
              className="h-11 w-11 rounded-full bg-brand-solid hover:bg-brand-solid-hover text-white flex items-center justify-center disabled:opacity-40 transition-colors"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
