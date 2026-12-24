import { submitReport } from '@/src/lib/reports';
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Send, Mic, Flag, ThumbsUp, ThumbsDown, Smile, Heart } from 'lucide-react';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import {
  sortByCreatedAtAsc,
  sortByCreatedAtDesc,
  subscribeWithIndexFallback,
} from '@/src/lib/firestoreQuery';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { BanaComment, BanaReel, BanaVoiceComment } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { CommentSkeleton, ErrorNotice } from '@/src/components/common/Skeletons';
import { ReactionPickerButton, getReactionMeta } from '@/src/components/feed/ReactionBar';
import { fetchLiveCommentCount, notifyCommentsChanged, topReactionTypes, useCommentReactionStats } from '@/src/lib/commentLive';
import { useMyCommentReactions, writeCommentReaction } from '@/src/lib/commentReactions';
import type { ReactionType } from '@/src/types/bana';
import { VoicePlayer, VoiceRecorder } from '@/src/components/voice/VoiceRecorderAndPlayer';
import { formatRelativeTime } from '@/src/lib/mediaUtils';
import {
  createHardenedComment,
  formatVisibleCommentText,
  softDeleteComment,
} from '@/src/lib/comments';

interface ReelCommentsPanelProps {
  /** Only `id` is needed, so a feed video post can use the same sheet: `{ id: post.id }`. */
  reel: Pick<BanaReel, 'id'> | null;
  onClose: () => void;
  /** 'reel' (default) or 'post' for comments on a normal feed video. */
  targetType?: 'reel' | 'post';
  /** Always render as a centered bottom sheet over the page (feed video / fullscreen video). Reels keeps its side panel on desktop. */
  overlay?: boolean;
}

export function ReelCommentsPanel({ reel, onClose, targetType = 'reel', overlay = false }: ReelCommentsPanelProps) {
  const noun = targetType === 'reel' ? 'Reel' : 'video';
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();

  const [comments, setComments] = useState<BanaComment[]>([]);
  const [commentLimit, setCommentLimit] = useState(30);
  const [voiceComments, setVoiceComments] = useState<BanaVoiceComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { mine: myReactions, set: setMyReaction } = useMyCommentReactions(
    firebaseUser?.uid,
    comments.map((c) => c.id)
  );
  const reactBusy = React.useRef<Set<string>>(new Set());
  // Real reaction totals + comment count (the stored counters are not maintained on the Spark plan).
  const { stats: reactionStats, loaded: statsLoaded, refresh: refreshStats, adjust: adjustStats } = useCommentReactionStats(
    comments.map((c) => c.id)
  );
  const [liveTotal, setLiveTotal] = useState<number | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<BanaComment | null>(null);
  const [showVoiceRec, setShowVoiceRec] = useState(false);
  const [dislikes, setDislikes] = useState<Record<string, { count: number; mine: boolean }>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [emojiOpen, setEmojiOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // swipe-down to close (phones)
  const dragRef = useRef({ startY: 0, active: false });
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!reel) return;
    setReplyTo(null);
    setShowVoiceRec(false);
    setCommentInput('');
    setCommentsLoading(true);
    setCommentsError(null);
    const loadTimer = window.setTimeout(() => {
      setCommentsLoading(false);
      setCommentsError('Comments are taking too long to load. Check your connection and retry.');
    }, 15000);

    const unsubC = subscribeWithIndexFallback<BanaComment>({
      primaryQuery: query(collection(db, 'comments'), where('targetId', '==', reel.id), orderBy('createdAt', 'asc'), limit(commentLimit)),
      fallbackQuery: query(collection(db, 'comments'), where('targetId', '==', reel.id), limit(commentLimit)),
      comparator: sortByCreatedAtAsc,
      onData: (list) => {
        window.clearTimeout(loadTimer);
        setComments(list);
        setCommentsLoading(false);
        setCommentsError(null);
      },
      onError: () => {
        window.clearTimeout(loadTimer);
        setCommentsLoading(false);
        setCommentsError('Comments could not be loaded right now.');
      },
    });

    const unsubVc = subscribeWithIndexFallback<BanaVoiceComment>({
      primaryQuery: query(collection(db, 'voiceComments'), where('targetId', '==', reel.id), orderBy('createdAt', 'desc'), limit(15)),
      fallbackQuery: query(collection(db, 'voiceComments'), where('targetId', '==', reel.id), limit(15)),
      comparator: sortByCreatedAtDesc,
      onData: (list) => setVoiceComments(list),
      onError: () => {},
    });

    return () => {
      window.clearTimeout(loadTimer);
      unsubC();
      unsubVc();
    };
  }, [reel, commentLimit, reloadKey]);

  // Dislikes for this reel's comments (one live listener; counts + "mine" are derived from it).
  useEffect(() => {
    if (!reel) return;
    setDislikes({});
    const unsub = onSnapshot(
      query(collection(db, 'commentDislikes'), where('targetId', '==', reel.id)),
      (snap) => {
        const next: Record<string, { count: number; mine: boolean }> = {};
        snap.forEach((d) => {
          const x = d.data() as { commentId?: string; userId?: string };
          const id = String(x.commentId || '');
          if (!id) return;
          const e = next[id] || { count: 0, mine: false };
          e.count += 1;
          if (firebaseUser && x.userId === firebaseUser.uid) e.mine = true;
          next[id] = e;
        });
        setDislikes(next);
      },
      () => setDislikes({})
    );
    return unsub;
  }, [reel?.id, firebaseUser?.uid]);

  useEffect(() => {
    if (!reel) return;
    let cancelled = false;
    fetchLiveCommentCount(reel.id).then((n) => {
      if (!cancelled && n !== null) setLiveTotal(n);
    });
    return () => {
      cancelled = true;
    };
  }, [reel?.id, comments.length]);

  if (!reel) return null;

  const topComments = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = comments.reduce<Record<string, BanaComment[]>>((acc, c) => {
    if (c.parentCommentId) {
      acc[c.parentCommentId] = acc[c.parentCommentId] || [];
      acc[c.parentCommentId].push(c);
    }
    return acc;
  }, {});

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) {
      openAuthModal(`Sign in to comment on this ${noun}.`);
      return;
    }
    if (!commentInput.trim()) return;
    const text = commentInput.trim();
    const parent = replyTo;
    setCommentInput('');
    setReplyTo(null);
    setEmojiOpen(false);
    if (parent) setExpanded((prev) => new Set(prev).add(parent.id));

    try {
      await createHardenedComment({
        targetType,
        targetId: reel.id,
        authorId: firebaseUser.uid,
        authorUsername: profile.username,
        authorName: profile.displayName,
        authorAvatar: profile.avatarUrl || '',
        content: text,
        parentCommentId: parent ? parent.parentCommentId || parent.id : undefined,
        replyToUsername: parent?.authorUsername,
      });
      notifyCommentsChanged(reel.id);
    } catch (err: any) {
      if (err?.message !== 'Duplicate submission ignored.') {
        toast.error('Failed to post comment. Ensure your email is verified.');
      }
    }
  };

  const handleCommentReaction = async (c: BanaComment, reaction: ReactionType) => {
    if (!firebaseUser) {
      openAuthModal('Sign in to react to comments.');
      return;
    }
    if (reactBusy.current.has(c.id)) return;
    reactBusy.current.add(c.id);
    const previous = myReactions[c.id] ?? null;
    const next = previous === reaction ? null : reaction;
    const delta = !previous && next ? 1 : previous && !next ? -1 : 0;
    setMyReaction(c.id, next);
    adjustStats(c.id, previous, next, c.likesCount || 0);
    setComments((prev) =>
      prev.map((item) => (item.id === c.id ? { ...item, likesCount: Math.max(0, (item.likesCount || 0) + delta) } : item))
    );
    try {
      await writeCommentReaction({ commentId: c.id, uid: firebaseUser.uid, previous, next });
      void refreshStats();
    } catch {
      setMyReaction(c.id, previous);
      void refreshStats();
      setComments((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, likesCount: Math.max(0, (item.likesCount || 0) - delta) } : item))
      );
      toast.error('Could not update your reaction. Please try again.');
    } finally {
      reactBusy.current.delete(c.id);
    }
  };

  const toggleDislike = async (c: BanaComment) => {
    if (!firebaseUser) {
      openAuthModal('Sign in to react to comments.');
      return;
    }
    const mine = Boolean(dislikes[c.id]?.mine);
    const flip = (on: boolean) =>
      setDislikes((p) => {
        const cur = p[c.id] || { count: 0, mine: false };
        return { ...p, [c.id]: { count: Math.max(0, cur.count + (on ? 1 : -1)), mine: on } };
      });
    flip(!mine);
    const ref = doc(db, 'commentDislikes', `${c.id}_${firebaseUser.uid}`);
    try {
      if (mine) {
        await deleteDoc(ref);
      } else {
        await setDoc(ref, {
          commentId: c.id,
          targetId: reel.id,
          targetType,
          userId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        // like and dislike exclude each other
        const liked = myReactions[c.id];
        if (liked) await handleCommentReaction(c, liked);
      }
    } catch {
      flip(mine);
      toast.error('Could not update your dislike. Please try again.');
    }
  };

  const handleReportComment = async (targetType: 'comment' | 'voice_comment', targetId: string) => {
    if (!firebaseUser) {
      openAuthModal('Sign in to report comments.');
      return;
    }
    await submitReport({
      reporterId: firebaseUser.uid, targetType, targetId, reason: 'Comment moderation review', details: `Reported on ${noun} ${reel.id}`,
    })
      .then((o) => (o === 'duplicate' ? toast.info('You already reported this comment.') : toast.info('Comment reported for moderation review.')))
      .catch(() => toast.error('Could not submit report.'));
  };

  const renderCommentRow = (c: BanaComment, isReply = false) => {
    const isOwner = firebaseUser?.uid === c.authorId;
    const removed = c.deletionStatus === 'soft_deleted';
    const dis = dislikes[c.id];
    const likeTotal = statsLoaded && reactionStats[c.id] ? reactionStats[c.id].total : c.likesCount || 0;
    const top = topReactionTypes(reactionStats[c.id], 1)[0] || 'like';
    return (
      <div key={c.id} className="flex items-start gap-3" data-testid="reel-comment-row">
        <Link to={`/profile/${c.authorUsername}`} className="shrink-0 mt-0.5">
          <Avatar src={c.authorAvatar} name={c.authorName} size={isReply ? 'xs' : 'md'} />
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 text-[14px] leading-tight">
            <Link to={`/profile/${c.authorUsername}`} className="font-bold truncate hover:underline">
              {c.authorName}
            </Link>
            <LiveVerifiedBadge uid={c.authorId} size={12} />
            <span className="text-[12.5px] font-normal text-neutral-400 shrink-0">{formatRelativeTime(c.createdAt)}</span>
            {!isOwner && !removed && (
              <button
                type="button"
                onClick={() => handleReportComment('comment', c.id)}
                aria-label="Report comment"
                className="ml-auto p-1.5 text-neutral-300 hover:text-amber-600"
              >
                <Flag className="w-3 h-3" />
              </button>
            )}
          </div>
          <p
            className={`mt-0.5 text-[15px] leading-snug break-words ${
              removed || c.moderationStatus === 'removed' ? 'italic text-neutral-400' : 'text-neutral-900 dark:text-neutral-100'
            }`}
          >
            {c.replyToUsername && !removed && <span className="text-brand font-semibold mr-1">@{c.replyToUsername}</span>}
            {formatVisibleCommentText(c)}
          </p>

          <div className="flex items-center gap-3 mt-1 text-[13.5px] font-semibold text-neutral-500">
            {!removed && (
              <>
                <ReactionPickerButton
                  variant="inline"
                  currentReaction={myReactions[c.id] ?? null}
                  totalCount={0}
                  onSelect={(r) => {
                    if (dis?.mine) void toggleDislike(c);
                    void handleCommentReaction(c, r);
                  }}
                />
                {!isReply && (
                  <>
                    <span className="h-3.5 w-px bg-neutral-300 dark:bg-neutral-700" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTo(c);
                        inputRef.current?.focus();
                      }}
                      className="min-h-[32px] text-brand hover:underline"
                    >
                      Reply
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void toggleDislike(c)}
                  aria-label={dis?.mine ? 'Remove dislike' : 'Dislike'}
                  aria-pressed={Boolean(dis?.mine)}
                  className={`inline-flex items-center gap-1 min-h-[32px] ${dis?.mine ? 'text-rose-600' : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-white'}`}
                >
                  <ThumbsDown className={`w-3.5 h-3.5 ${dis?.mine ? 'fill-current' : ''}`} />
                  {dis && dis.count > 0 && <span className="tabular-nums text-[12px]">{dis.count}</span>}
                </button>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() =>
                      softDeleteComment(c, firebaseUser!.uid, comments.some((r) => r.parentCommentId === c.id))
                        .then(() => {
                          toast.info('Comment removed (recoverable by moderators).');
                          notifyCommentsChanged(reel.id);
                        })
                        .catch(() => toast.error('Could not delete comment.'))
                    }
                    className="min-h-[32px] text-neutral-400 hover:text-rose-600"
                  >
                    Delete
                  </button>
                )}
              </>
            )}
            {likeTotal > 0 && !removed && (
              <span className="ml-auto inline-flex items-center gap-1.5 text-neutral-700 dark:text-neutral-200" aria-label={`${likeTotal} reactions`}>
                <span className="tabular-nums text-[14px] font-medium">{likeTotal}</span>
                {top === 'love' ? (
                  <span className="h-5 w-5 rounded-full bg-white dark:bg-neutral-900 ring-2 ring-danger flex items-center justify-center">
                    <Heart className="w-3 h-3 text-danger-fg fill-current" />
                  </span>
                ) : top === 'like' ? (
                  <span className="h-5 w-5 rounded-full bg-brand-solid text-white flex items-center justify-center">
                    <ThumbsUp className="w-3 h-3 fill-current" />
                  </span>
                ) : (
                  <span className="h-5 w-5 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-[13px] leading-none">
                    {getReactionMeta(top).emoji}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const EMOJIS = ['😀', '😂', '🥰', '😍', '😊', '😎', '🤩', '😮', '😢', '😡', '👍', '👏', '🙏', '🔥', '❤️', '💯'];
  const addEmoji = (e: string) => {
    setCommentInput((v) => v + e);
    inputRef.current?.focus();
  };
  const dragStart = (e: React.PointerEvent) => {
    dragRef.current = { startY: e.clientY, active: true };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const dragMove = (e: React.PointerEvent) => {
    if (dragRef.current.active) setDragY(Math.max(0, e.clientY - dragRef.current.startY));
  };
  const dragEnd = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    const shouldClose = dragY > 110;
    setDragY(0);
    if (shouldClose) onClose();
  };
  const totalComments =
    (liveTotal ?? comments.filter((c) => c.deletionStatus !== 'soft_deleted').length) + voiceComments.length;

  return (
    <div
      className={
        overlay
          ? 'fixed inset-0 z-[60] bg-black/45 flex items-end justify-center'
          : 'fixed inset-0 z-40 bg-black/40 flex items-end lg:static lg:inset-auto lg:z-auto lg:bg-transparent lg:flex lg:items-stretch shrink-0'
      }
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Comments"
        style={{ transform: dragY ? `translateY(${dragY}px)` : undefined, transition: dragging ? 'none' : 'transform 200ms ease' }}
        className={
          overlay
            ? 'w-full max-w-[460px] h-[72dvh] max-h-[85dvh] rounded-t-3xl bg-white dark:bg-neutral-950 flex flex-col overflow-hidden animate-[bana-sheet-up_220ms_ease-out]'
            : 'w-full h-[72dvh] max-h-[85dvh] rounded-t-3xl lg:rounded-2xl lg:w-[390px] lg:h-auto lg:max-h-[calc(100vh-2rem)] bg-white dark:bg-neutral-950 lg:border lg:border-neutral-200 dark:lg:border-neutral-800 flex flex-col overflow-hidden animate-[bana-sheet-up_220ms_ease-out] lg:animate-none'
        }
      >
        {/* Grab area: drag down to close on phones */}
        <div
          className={`${overlay ? '' : 'lg:hidden'} pt-2.5 pb-1 shrink-0 touch-none cursor-grab`}
          onPointerDown={dragStart}
          onPointerMove={dragMove}
          onPointerUp={dragEnd}
          onPointerCancel={dragEnd}
        >
          <div className="w-11 h-1.5 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-auto" />
        </div>

        <div className="flex items-center justify-between px-5 pb-2.5 pt-1 lg:pt-3 border-b border-neutral-100 dark:border-neutral-800 shrink-0">
          <h3 className="font-display font-bold text-[20px] truncate">Comments ({totalComments})</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments"
            className="h-10 w-10 -mr-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-2 space-y-4">
          {voiceComments.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold text-neutral-500">Voice Comments ({voiceComments.length})</p>
              {voiceComments.map((vc) => (
                <div key={vc.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <Link to={`/profile/${vc.authorUsername}`} className="font-semibold hover:underline">
                      {vc.authorName}
                    </Link>
                    <span className="text-[11px] text-neutral-400">{formatRelativeTime(vc.createdAt)}</span>
                  </div>
                  <VoicePlayer
                    audioUrl={vc.audioUrl}
                    durationSeconds={vc.durationSeconds}
                    waveform={vc.waveform}
                    canDelete={firebaseUser?.uid === vc.authorId}
                    onDelete={() =>
                      deleteDoc(doc(db, 'voiceComments', vc.id))
                        .then(() => toast.info('Voice comment deleted.'))
                        .catch(() => toast.error('Could not delete voice comment.'))
                    }
                    onReport={() => handleReportComment('voice_comment', vc.id)}
                  />
                </div>
              ))}
            </div>
          )}

          {topComments.length > 0 && (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {topComments.map((c) => {
                const replies = repliesByParent[c.id] || [];
                const open = expanded.has(c.id);
                return (
                  <div key={c.id} className="py-3.5 first:pt-2">
                    {renderCommentRow(c, false)}
                    {replies.length > 0 &&
                      (open ? (
                        <div className="mt-2 ml-4 pl-3 border-l-2 border-neutral-200 dark:border-neutral-800 space-y-3">
                          {replies.map((r) => renderCommentRow(r, true))}
                          <button
                            type="button"
                            onClick={() =>
                              setExpanded((prev) => {
                                const n = new Set(prev);
                                n.delete(c.id);
                                return n;
                              })
                            }
                            className="text-[12px] font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
                          >
                            Hide replies
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setExpanded((prev) => new Set(prev).add(c.id))}
                          className="mt-1 ml-[42px] inline-flex items-center gap-2 min-h-[32px] text-[12px] font-semibold text-neutral-600 dark:text-neutral-300 hover:underline"
                        >
                          <span className="w-6 h-px bg-neutral-300 dark:bg-neutral-700" />
                          View {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
                        </button>
                      ))}
                  </div>
                );
              })}
              {comments.length >= commentLimit && (
                <button
                  type="button"
                  onClick={() => setCommentLimit((l) => l + 30)}
                  className="w-full py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-brand hover:bg-neutral-50 dark:hover:bg-neutral-900"
                >
                  Load more comments
                </button>
              )}
            </div>
          )}

          {commentsLoading && comments.length === 0 && <CommentSkeleton rows={4} />}
          {commentsError && comments.length === 0 && (
            <ErrorNotice message={commentsError} onRetry={() => setReloadKey((n) => n + 1)} />
          )}

          {!commentsLoading && !commentsError && comments.length === 0 && voiceComments.length === 0 && (
            <p className="text-xs text-neutral-500 text-center py-10">
              No comments yet. Start the conversation with text or voice.
            </p>
          )}
        </div>

        <div className="px-4 pt-2.5 pb-safe border-t border-neutral-100 dark:border-neutral-800 space-y-2 bg-white dark:bg-neutral-950 shrink-0">
          {replyTo && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-brand/10 text-brand text-[11px] font-medium">
              <span>Replying to @{replyTo.authorUsername}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {firebaseUser && profile && showVoiceRec && (
            <VoiceRecorder
 autoStart
              uid={firebaseUser.uid}
              storagePrefix="voice"
              submitLabel="Post Voice"
              onCancel={() => setShowVoiceRec(false)}
              onUploaded={async (payload) => {
                await addDoc(collection(db, 'voiceComments'), {
                  targetType,
                  targetId: reel.id,
                  authorId: firebaseUser.uid,
                  authorUsername: profile.username,
                  authorName: profile.displayName,
                  authorAvatar: profile.avatarUrl || '',
                  ...payload,
                  createdAt: serverTimestamp(),
                });
                toast.success('Voice comment posted.');
                setShowVoiceRec(false);
              }}
            />
          )}

          {emojiOpen && (
            <div role="group" aria-label="Emoji" className="grid grid-cols-8 gap-1 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-2">
              {EMOJIS.map((e) => (
                <button key={e} type="button" onClick={() => addEmoji(e)} aria-label={`Add ${e}`} className="h-9 rounded-lg text-xl hover:bg-white dark:hover:bg-neutral-800">
                  {e}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSendComment} className="flex items-center gap-2 pb-2">
            <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'You'} size="md" />
            <div className="flex-1 min-w-0 flex items-center rounded-full bg-[#F2F6FC] dark:bg-neutral-900 border border-[#DCE6F5] dark:border-neutral-800 pl-4 pr-1">
              <input
                ref={inputRef}
                type="text"
                value={commentInput}
                onFocus={() => {
                  if (!firebaseUser) openAuthModal(`Sign in to comment on this ${noun}.`);
                }}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder={replyTo ? `Reply to @${replyTo.authorUsername}...` : 'Write a comment...'}
                className="flex-1 min-w-0 h-11 bg-transparent text-[15px] outline-none placeholder:text-neutral-400"
              />
              <button
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="Emoji"
                aria-pressed={emojiOpen}
                className={`h-9 w-9 rounded-full flex items-center justify-center ${emojiOpen ? 'text-brand' : 'text-neutral-500'}`}
              >
                <Smile className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!firebaseUser) return openAuthModal('Sign in to record a voice comment.');
                  setShowVoiceRec((v) => !v);
                }}
                aria-label="Record voice comment"
                aria-pressed={showVoiceRec}
                className={`h-9 w-9 rounded-full flex items-center justify-center ${showVoiceRec ? 'text-brand' : 'text-neutral-500'}`}
              >
                <Mic className="w-[18px] h-[18px]" />
              </button>
            </div>
            <button
              type="submit"
              aria-label="Post comment"
              className="h-11 w-11 shrink-0 rounded-full bg-brand-solid hover:bg-brand-solid-hover active:scale-95 text-white flex items-center justify-center transition"
            >
              <Send className="w-5 h-5 -ml-0.5" />
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
