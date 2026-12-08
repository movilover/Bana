import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Flag,
  Loader2,
  MessageCircle,
  Mic,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react';
import { addDoc, collection, deleteDoc, doc, getDoc, limit, orderBy, query, serverTimestamp, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { BanaComment, BanaVoiceComment, ReactionType } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { CommentSkeleton, ErrorNotice } from '@/src/components/common/Skeletons';
import { ReactionPickerButton, getReactionMeta } from '@/src/components/feed/ReactionBar';
import { VoicePlayer, VoiceRecorder } from '@/src/components/voice/VoiceRecorderAndPlayer';
import { sortByCreatedAtAsc, sortByCreatedAtDesc, subscribeWithIndexFallback, toMillis } from '@/src/lib/firestoreQuery';
import { useCommentReactionTotals, useMyCommentReactions, writeCommentReaction } from '@/src/lib/commentReactions';
import {
  bumpTargetCommentCount,
  createHardenedComment,
  formatVisibleCommentText,
  softDeleteComment,
} from '@/src/lib/comments';
import { submitReport } from '@/src/lib/reports';
import { formatCompactNumber, formatRelativeTime } from '@/src/lib/mediaUtils';
import { formatFirebaseErrorMessage, logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';

type SortMode = 'relevant' | 'newest' | 'oldest';
const SORT_LABEL: Record<SortMode, string> = {
  relevant: 'Most relevant',
  newest: 'Newest',
  oldest: 'Oldest',
};
const EMOJIS = ['😀', '😂', '🥰', '😍', '😊', '😎', '🤩', '😮', '😢', '😡', '👍', '👏', '🙏', '🔥', '❤️', '💯'];

interface TargetInfo {
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  text: string;
  thumb?: string;
  createdAt?: any;
  likes: number;
  shares: number;
}

/**
 * Full-screen Comments page: /comments/:targetType/:targetId  (targetType = post | reel).
 * Uses the same `comments`, `commentLikes` and `voiceComments` collections as before, so every existing comment
 * and reaction shows up here. Comments are read live (onSnapshot) so they persist across refresh / re-login.
 */
export function CommentsPage() {
  const { targetType: rawType, targetId } = useParams();
  const targetType: 'post' | 'reel' = rawType === 'reel' ? 'reel' : 'post';
  const navigate = useNavigate();
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();

  const [target, setTarget] = useState<TargetInfo | null>(null);
  const [targetMissing, setTargetMissing] = useState(false);
  const [comments, setComments] = useState<BanaComment[]>([]);
  const [voiceComments, setVoiceComments] = useState<BanaVoiceComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [commentLimit, setCommentLimit] = useState(40);
  const [sort, setSort] = useState<SortMode>('relevant');
  const [sortOpen, setSortOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<BanaComment | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reactBusy = useRef<Set<string>>(new Set());

  const ids = useMemo(() => comments.map((c) => c.id), [comments]);
  const { mine: myReactions, set: setMyReaction } = useMyCommentReactions(firebaseUser?.uid, ids);
  const { totals, adjust } = useCommentReactionTotals(ids);

  // Header information about the post / reel being discussed.
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    setTargetMissing(false);
    getDoc(doc(db, targetType === 'reel' ? 'reels' : 'posts', targetId))
      .then((snap) => {
        if (cancelled) return;
        if (!snap.exists()) {
          setTargetMissing(true);
          return;
        }
        const d = snap.data() as any;
        setTarget({
          authorId: d.authorId || '',
          authorName: d.authorName || d.authorUsername || 'BANA user',
          authorUsername: d.authorUsername || '',
          authorAvatar: d.authorAvatar,
          text: String(d.content || d.caption || d.title || '').slice(0, 400),
          thumb: d.thumbnailUrl || (Array.isArray(d.mediaUrls) ? d.mediaUrls[0] : undefined),
          createdAt: d.createdAt,
          likes: Number(d.likesCount || 0),
          shares: Number(d.sharesCount || 0),
        });
      })
      .catch(() => {
        if (!cancelled) setTargetMissing(true);
      });
    return () => {
      cancelled = true;
    };
  }, [targetId, targetType]);

  // Live comments + voice comments.
  useEffect(() => {
    if (!targetId) return;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      setLoading(false);
      setError('Comments are taking too long to load. Check your connection and retry.');
    }, 15000);
    const unsubC = subscribeWithIndexFallback<BanaComment>({
      // newest first so "Load more" reaches older comments; every sort mode is applied on the client
      primaryQuery: query(collection(db, 'comments'), where('targetId', '==', targetId), orderBy('createdAt', 'desc'), limit(commentLimit)),
      fallbackQuery: query(collection(db, 'comments'), where('targetId', '==', targetId), limit(commentLimit)),
      comparator: sortByCreatedAtDesc,
      onData: (list) => {
        window.clearTimeout(timer);
        setComments(list.filter((c) => c.targetType === targetType || !c.targetType));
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
    const unsubV = subscribeWithIndexFallback<BanaVoiceComment>({
      primaryQuery: query(collection(db, 'voiceComments'), where('targetId', '==', targetId), orderBy('createdAt', 'desc'), limit(15)),
      fallbackQuery: query(collection(db, 'voiceComments'), where('targetId', '==', targetId), limit(15)),
      comparator: sortByCreatedAtDesc,
      onData: (list) => setVoiceComments(list),
      onError: () => {},
    });
    return () => {
      window.clearTimeout(timer);
      unsubC();
      unsubV();
    };
  }, [targetId, targetType, commentLimit, reloadKey]);

  const reactionTotal = (c: BanaComment) => totals[c.id] ?? c.likesCount ?? 0;

  const { topLevel, repliesByParent } = useMemo(() => {
    const replies: Record<string, BanaComment[]> = {};
    const tops: BanaComment[] = [];
    comments.forEach((c) => {
      if (c.parentCommentId) (replies[c.parentCommentId] = replies[c.parentCommentId] || []).push(c);
      else tops.push(c);
    });
    Object.values(replies).forEach((list) => list.sort(sortByCreatedAtAsc));
    const score = (c: BanaComment) => (totals[c.id] ?? c.likesCount ?? 0) * 2 + (replies[c.id]?.length || 0) * 3;
    const sorted = [...tops].sort((a, b) => {
      if (sort === 'newest') return toMillis(b.createdAt) - toMillis(a.createdAt);
      if (sort === 'oldest') return toMillis(a.createdAt) - toMillis(b.createdAt);
      return score(b) - score(a) || toMillis(b.createdAt) - toMillis(a.createdAt);
    });
    return { topLevel: sorted, repliesByParent: replies };
  }, [comments, sort, totals]);

  const visibleTextCount = comments.filter((c) => c.deletionStatus !== 'soft_deleted').length + voiceComments.length;

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(targetType === 'reel' ? '/reels' : '/discover');
  };

  const startReply = (c: BanaComment) => {
    setReplyTo(c);
    inputRef.current?.focus();
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return openAuthModal('Sign in to comment.');
    const body = text.trim();
    if (!body || sending || !targetId) return;
    const parent = replyTo;
    // replies to replies are attached to the top-level comment so threads stay one level deep
    const parentId = parent ? parent.parentCommentId || parent.id : undefined;
    setSending(true);
    setText('');
    setReplyTo(null);
    setEmojiOpen(false);
    try {
      await createHardenedComment({
        targetType,
        targetId,
        authorId: firebaseUser.uid,
        authorUsername: profile.username,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl || '',
        content: body,
        parentCommentId: parentId,
        replyToUsername: parent?.authorUsername,
      });
      if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
    } catch (err: any) {
      if (err?.message !== 'Duplicate submission ignored.') {
        logFirestoreError(err, OperationType.CREATE, 'comments');
        // give the text back so nothing the person typed is lost
        setText(body);
        setReplyTo(parent);
        toast.error(formatFirebaseErrorMessage(err) || 'Comment could not be posted. Please try again.');
      }
    } finally {
      setSending(false);
    }
  };

  const react = async (c: BanaComment, reaction: ReactionType) => {
    if (!firebaseUser) return openAuthModal('Sign in to react to comments.');
    if (reactBusy.current.has(c.id)) return;
    reactBusy.current.add(c.id);
    const previous = myReactions[c.id] ?? null;
    const next = previous === reaction ? null : reaction;
    const delta = !previous && next ? 1 : previous && !next ? -1 : 0;
    const fallback = c.likesCount ?? 0;
    setMyReaction(c.id, next);
    if (delta) adjust(c.id, delta, fallback);
    try {
      await writeCommentReaction({ commentId: c.id, uid: firebaseUser.uid, previous, next });
    } catch (err) {
      setMyReaction(c.id, previous);
      if (delta) adjust(c.id, -delta, fallback);
      logFirestoreError(err, OperationType.WRITE, `commentLikes/${c.id}_${firebaseUser.uid}`);
      toast.error('Could not save your reaction. Please try again.');
    } finally {
      reactBusy.current.delete(c.id);
    }
  };

  const remove = async (c: BanaComment) => {
    if (!firebaseUser) return;
    try {
      await softDeleteComment(c, firebaseUser.uid, comments.some((r) => r.parentCommentId === c.id));
      toast.info('Comment removed (recoverable by moderators).');
    } catch {
      toast.error('Could not delete comment.');
    }
  };

  const report = async (targetKind: 'comment' | 'voice_comment', id: string) => {
    if (!firebaseUser) return openAuthModal('Sign in to report comments.');
    await submitReport({
      reporterId: firebaseUser.uid,
      targetType: targetKind,
      targetId: id,
      reason: 'Comment moderation review',
      details: `Reported on ${targetType} ${targetId}`,
    })
      .then((o) => toast.info(o === 'duplicate' ? 'You already reported this comment.' : 'Comment reported for moderation review.'))
      .catch(() => toast.error('Could not submit report.'));
  };

  const renderRow = (c: BanaComment, isReply: boolean) => {
    const mine = firebaseUser?.uid === c.authorId;
    const removed = c.deletionStatus === 'soft_deleted';
    const total = reactionTotal(c);
    const myType = myReactions[c.id] ?? null;
    const meta = getReactionMeta(myType);
    return (
      <div key={c.id} className="flex items-start gap-2.5">
        <Link to={`/profile/${c.authorUsername}`} className="shrink-0 mt-0.5">
          <Avatar src={c.authorAvatar} name={c.authorName} size={isReply ? 'sm' : 'md'} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1">
            <div className="min-w-0 max-w-full rounded-2xl bg-neutral-100 dark:bg-neutral-900 px-3.5 py-2">
              <div className="flex items-center gap-1.5 min-w-0 text-[13px]">
                <Link to={`/profile/${c.authorUsername}`} className="font-bold truncate hover:underline">
                  {c.authorName}
                </Link>
                <LiveVerifiedBadge uid={c.authorId} size={12} />
                {target && c.authorId === target.authorId && (
                  <span className="shrink-0 rounded-full bg-brand/10 text-brand px-1.5 py-px text-[10px] font-semibold">Author</span>
                )}
              </div>
              <p
                className={`text-[14px] leading-snug break-words whitespace-pre-wrap ${
                  removed || c.moderationStatus === 'removed' ? 'italic text-neutral-400' : 'text-neutral-900 dark:text-neutral-100'
                }`}
              >
                {c.replyToUsername && !removed && isReply && (
                  <span className="text-brand font-semibold mr-1">@{c.replyToUsername}</span>
                )}
                {formatVisibleCommentText(c)}
              </p>
            </div>
            {mine && !removed ? (
              <button type="button" onClick={() => remove(c)} aria-label="Delete your comment" className="p-2 text-neutral-400 hover:text-rose-600">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ) : (
              !mine && (
                <button type="button" onClick={() => report('comment', c.id)} aria-label="Report comment" className="p-2 text-neutral-300 hover:text-amber-600">
                  <Flag className="w-3 h-3" />
                </button>
              )
            )}
          </div>
          <div className="flex items-center gap-4 mt-0.5 pl-3 text-[12px] font-semibold text-neutral-500">
            <span className="font-normal">{formatRelativeTime(c.createdAt)}</span>
            {!removed && (
              <>
                <span className={myType ? meta.textColor : ''}>
                  <ReactionPickerButton variant="inline" currentReaction={myType} totalCount={0} onSelect={(r) => void react(c, r)} />
                </span>
                <button type="button" onClick={() => startReply(c)} className="min-h-[32px] hover:text-neutral-900 dark:hover:text-white">
                  Reply
                </button>
              </>
            )}
            {total > 0 && (
              <span className="ml-auto inline-flex items-center gap-1 text-neutral-600 dark:text-neutral-300" aria-label={`${total} reactions`}>
                <span className="h-[18px] w-[18px] rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-[11px] leading-none">
                  {meta.emoji}
                </span>
                <span className="tabular-nums">{formatCompactNumber(total)}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-[100dvh] bg-neutral-100 dark:bg-neutral-950 flex justify-center">
      <div className="w-full max-w-2xl h-full flex flex-col bg-white dark:bg-neutral-950 sm:border-x border-neutral-200 dark:border-neutral-800">
        {/* Top bar */}
        <header className="shrink-0 flex items-center gap-2 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))] border-b border-neutral-200 dark:border-neutral-800">
          <button type="button" onClick={goBack} aria-label="Back" className="h-10 w-10 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="flex-1 text-center font-display font-bold text-[17px]">Comments</h1>
          <span className="w-10" />
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* What is being discussed */}
          {target && (
            <section className="px-4 pt-4 pb-3 border-b border-neutral-100 dark:border-neutral-900">
              <div className="flex items-center gap-3">
                <Link to={`/profile/${target.authorUsername}`}>
                  <Avatar src={target.authorAvatar} name={target.authorName} size="md" />
                </Link>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold truncate flex items-center gap-1">
                    <span className="truncate">{target.authorName}</span>
                    <LiveVerifiedBadge uid={target.authorId} size={13} />
                  </p>
                  <p className="text-xs text-neutral-500">{formatRelativeTime(target.createdAt)} · {targetType === 'reel' ? 'Reel' : 'Post'}</p>
                </div>
                {target.thumb && <img src={target.thumb} alt="" loading="lazy" className="h-12 w-12 rounded-lg object-cover bg-neutral-100 dark:bg-neutral-900" />}
              </div>
              {target.text && <p className="mt-2.5 text-[15px] leading-snug break-words line-clamp-4">{target.text}</p>}
              <div className="mt-3 flex items-center justify-between text-[13px] text-neutral-500">
                <span>{formatCompactNumber(target.likes)} reactions</span>
                <span className="flex items-center gap-3">
                  <span>{formatCompactNumber(visibleTextCount)} comments</span>
                  {target.shares > 0 && <span>{formatCompactNumber(target.shares)} shares</span>}
                </span>
              </div>
            </section>
          )}
          {targetMissing && !target && (
            <p className="px-4 py-3 text-xs text-neutral-500 border-b border-neutral-100 dark:border-neutral-900">
              The original {targetType} may have been removed, but you can still read its comments.
            </p>
          )}

          {/* Sort */}
          <div className="px-4 pt-3 pb-1 relative">
            <button
              type="button"
              onClick={() => setSortOpen((o) => !o)}
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-neutral-800 dark:text-neutral-200"
            >
              {SORT_LABEL[sort]} <ChevronDown className={`w-4 h-4 transition-transform ${sortOpen ? 'rotate-180' : ''}`} />
            </button>
            {sortOpen && (
              <div role="listbox" className="animate-dropdown-in absolute z-10 left-4 mt-1 w-44 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-lg overflow-hidden">
                {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="option"
                    aria-selected={sort === m}
                    onClick={() => {
                      setSort(m);
                      setSortOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    {SORT_LABEL[m]} {sort === m && <Check className="w-4 h-4 text-brand" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="px-4 py-3 space-y-4">
            {voiceComments.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold text-neutral-500">Voice comments ({voiceComments.length})</p>
                {voiceComments.map((vc) => (
                  <div key={vc.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <Link to={`/profile/${vc.authorUsername}`} className="font-semibold hover:underline">{vc.authorName}</Link>
                      <span className="text-[11px] text-neutral-400">{formatRelativeTime(vc.createdAt)}</span>
                    </div>
                    <VoicePlayer
                      audioUrl={vc.audioUrl}
                      durationSeconds={vc.durationSeconds}
                      waveform={vc.waveform}
                      canDelete={firebaseUser?.uid === vc.authorId}
                      onDelete={() =>
                        deleteDoc(doc(db, 'voiceComments', vc.id))
                          .then(() => {
                            if (targetId) void bumpTargetCommentCount(targetType, targetId, -1);
                            toast.info('Voice comment deleted.');
                          })
                          .catch(() => toast.error('Could not delete voice comment.'))
                      }
                      onReport={() => report('voice_comment', vc.id)}
                    />
                  </div>
                ))}
              </div>
            )}

            {loading && comments.length === 0 && <CommentSkeleton rows={4} />}
            {error && comments.length === 0 && <ErrorNotice message={error} onRetry={() => setReloadKey((n) => n + 1)} />}

            {topLevel.map((c) => {
              const replies = repliesByParent[c.id] || [];
              const open = expanded.has(c.id);
              return (
                <div key={c.id}>
                  {renderRow(c, false)}
                  {replies.length > 0 &&
                    (open ? (
                      <div className="mt-2 ml-5 pl-3 border-l-2 border-neutral-200 dark:border-neutral-800 space-y-3">
                        {replies.map((r) => renderRow(r, true))}
                        <button
                          type="button"
                          onClick={() => setExpanded((prev) => { const n = new Set(prev); n.delete(c.id); return n; })}
                          className="text-[12px] font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
                        >
                          Hide replies
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setExpanded((prev) => new Set(prev).add(c.id))}
                        className="mt-1 ml-[52px] min-h-[32px] text-[12px] font-semibold text-neutral-600 dark:text-neutral-300 hover:underline"
                      >
                        View more replies ({replies.length})
                      </button>
                    ))}
                </div>
              );
            })}

            {comments.length >= commentLimit && (
              <button
                type="button"
                onClick={() => setCommentLimit((l) => l + 40)}
                className="w-full py-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-brand hover:bg-neutral-50 dark:hover:bg-neutral-900"
              >
                Load more comments
              </button>
            )}

            {!loading && !error && comments.length === 0 && voiceComments.length === 0 && (
              <div className="py-14 text-center text-neutral-500 space-y-2">
                <MessageCircle className="w-8 h-8 mx-auto text-neutral-300" />
                <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">No comments yet</p>
                <p className="text-xs">Be the first to share what you think.</p>
              </div>
            )}
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 px-3 pt-2 pb-safe space-y-2">
          {replyTo && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-brand/10 text-brand text-[12px] font-medium">
              <span className="truncate">Replying to @{replyTo.authorUsername}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply"><X className="w-3.5 h-3.5" /></button>
            </div>
          )}
          {firebaseUser && profile && voiceOpen && targetId && (
            <VoiceRecorder
              uid={firebaseUser.uid}
              storagePrefix="voice"
              submitLabel="Post Voice"
              onCancel={() => setVoiceOpen(false)}
              onUploaded={async (payload) => {
                await addDoc(collection(db, 'voiceComments'), {
                  targetType,
                  targetId,
                  authorId: firebaseUser.uid,
                  authorUsername: profile.username,
                  authorName: profile.displayName,
                  authorAvatar: profile.avatarUrl || '',
                  ...payload,
                  createdAt: serverTimestamp(),
                });
                void bumpTargetCommentCount(targetType, targetId, 1);
                toast.success('Voice comment posted.');
                setVoiceOpen(false);
              }}
            />
          )}
          {emojiOpen && (
            <div role="group" aria-label="Emoji" className="grid grid-cols-8 gap-1 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-2">
              {EMOJIS.map((em) => (
                <button key={em} type="button" onClick={() => { setText((v) => v + em); inputRef.current?.focus(); }} aria-label={`Add ${em}`} className="h-9 rounded-lg text-xl hover:bg-white dark:hover:bg-neutral-800">
                  {em}
                </button>
              ))}
            </div>
          )}
          <form onSubmit={send} className="flex items-center gap-2 pb-2">
            <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'You'} size="md" />
            <div className="flex-1 min-w-0 flex items-center rounded-full bg-neutral-100 dark:bg-neutral-900 pl-4 pr-1">
              <input
                ref={inputRef}
                type="text"
                value={text}
                onFocus={() => { if (!firebaseUser) openAuthModal('Sign in to comment.'); }}
                onChange={(e) => setText(e.target.value)}
                placeholder={replyTo ? `Reply to @${replyTo.authorUsername}…` : 'Write a comment…'}
                maxLength={1500}
                className="flex-1 min-w-0 h-11 bg-transparent text-[15px] outline-none"
              />
              <button type="button" onClick={() => setEmojiOpen((v) => !v)} aria-label="Emoji" aria-pressed={emojiOpen} className={`h-9 w-9 rounded-full flex items-center justify-center ${emojiOpen ? 'text-brand' : 'text-neutral-500'}`}>
                <Smile className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!firebaseUser) return openAuthModal('Sign in to record a voice comment.');
                  setVoiceOpen((v) => !v);
                }}
                aria-label="Record voice comment"
                aria-pressed={voiceOpen}
                className={`h-9 w-9 rounded-full flex items-center justify-center ${voiceOpen ? 'text-brand' : 'text-neutral-500'}`}
              >
                <Mic className="w-[18px] h-[18px]" />
              </button>
            </div>
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Post comment"
              className="h-11 w-11 shrink-0 rounded-full bg-brand hover:bg-brand-hover text-white flex items-center justify-center transition-colors disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Send className="w-[18px] h-[18px]" />}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
