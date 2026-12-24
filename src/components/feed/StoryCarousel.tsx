import { purgeMedia } from '@/src/lib/purgeMedia';
import { sendStoryMessage } from '@/src/lib/storyMessage';
import { ShareToMessengerModal } from './ShareToMessengerModal';
import React, { useRef, useCallback, useEffect, useMemo, useState } from 'react';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import {
  Plus,
  Check,
  X,
  Heart,
  Eye,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Pause,
  Play,
  Send,
} from 'lucide-react';
import {
  addDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  getDoc,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
  updateDoc,
  increment,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { BanaStory, ReactionType } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { onUploadCompleted, useUploadTasks } from '@/src/lib/uploadTracker';
import { useOnReconnect } from '@/src/lib/connectivity';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { getReactionMeta } from '@/src/components/feed/ReactionBar';
import { StoryReactionBar } from '@/src/components/feed/StoryReactionBar';
import { ReactionIcon } from '@/src/components/feed/ReactionIcons';
import { StoryViewersSheet } from '@/src/components/feed/StoryViewersSheet';
import { formatRelativeTime } from '@/src/lib/mediaUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';
import { readSessionCache, writeSessionCache } from '@/src/lib/firebasePlan';
import { toMillis } from '@/src/lib/firestoreQuery';

export interface StoryGroup {
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  /** Oldest -> newest, so they play in the order they were posted. */
  stories: BanaStory[];
  latest: BanaStory;
}

/**
 * Groups the active stories by author. Group order: the signed-in user's own group first, then the group with the
 * newest story. The returned flat list keeps every group contiguous so the viewer can step through it sequentially.
 * Order never depends on seen-state, so it cannot shift while someone is watching.
 */
export function groupStoriesByAuthor(items: BanaStory[], myUid?: string | null): { groups: StoryGroup[]; flat: BanaStory[] } {
  const map = new Map<string, BanaStory[]>();
  items.forEach((st) => {
    const arr = map.get(st.authorId) || [];
    arr.push(st);
    map.set(st.authorId, arr);
  });
  const groups: StoryGroup[] = [];
  map.forEach((list, authorId) => {
    const sorted = [...list].sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
    const latest = sorted[sorted.length - 1];
    groups.push({
      authorId,
      authorName: latest.authorName,
      authorUsername: latest.authorUsername,
      authorAvatar: latest.authorAvatar,
      stories: sorted,
      latest,
    });
  });
  groups.sort((a, b) => {
    if (myUid) {
      if (a.authorId === myUid && b.authorId !== myUid) return -1;
      if (b.authorId === myUid && a.authorId !== myUid) return 1;
    }
    return toMillis(b.latest.createdAt) - toMillis(a.latest.createdAt);
  });
  return { groups, flat: groups.flatMap((g) => g.stories) };
}

const STORY_DURATION_MS = 5500;

export function StoryCarousel({
  onAddStory,
  variant = 'cards',
  dark = false,
}: {
  onAddStory: () => void;
  /** 'cards' = Home feed (tall previews). 'circles' = Messenger (round avatars with a ring). */
  variant?: 'cards' | 'circles';
  /** circles only: force the Messenger light/dark palette (it can differ from the site theme) */
  dark?: boolean;
}) {
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();

  const [rawStories, setStories] = useState<BanaStory[]>([]);
  const [viewedIds, setViewedIds] = useState<Record<string, boolean>>({});
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [userReaction, setUserReaction] = useState<ReactionType | null>(null);
  const [reactionCounts, setReactionCounts] = useState<Partial<Record<ReactionType, number>> | null>(null);
  const reactBusyRef = React.useRef(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [useBackupMedia, setUseBackupMedia] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const linkedStoryRef = useRef(false);
  const uploadTasks = useUploadTasks();
  const storyTask = [...uploadTasks].reverse().find((t) => t.kind === 'story') || null;

  // Refresh the story bar as soon as the server confirms a new story, and after the connection returns.
  useEffect(
    () =>
      onUploadCompleted(({ kind }) => {
        if (kind === 'story') setReloadKey((n) => n + 1);
      }),
    []
  );
  useOnReconnect(() => setReloadKey((n) => n + 1));

  // Load stories & strictly filter out >= 24h expired or removed stories from public feed
  useEffect(() => {
    const cacheKey = `bana_stories_cache_${firebaseUser ? 'auth' : 'guest'}`;
    const cached = readSessionCache<BanaStory[]>(cacheKey, 60 * 1000);
    if (cached) {
      const now = Date.now();
      setStories(
        cached.filter((s) => {
          const exp = s.expiresAt?.toDate
            ? s.expiresAt.toDate().getTime()
            : s.expiresAt?.seconds
            ? Number(s.expiresAt.seconds) * 1000
            : 0;
          return exp > now && (!s.status || s.status === 'active');
        })
      );
    }

    const primaryQ = firebaseUser
      ? query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(60))
      : query(
          collection(db, 'stories'),
          where('visibility', '==', 'public'),
          orderBy('createdAt', 'desc'),
          limit(60)
        );
    const fallbackQ = firebaseUser
      ? query(collection(db, 'stories'), limit(60))
      : query(collection(db, 'stories'), where('visibility', '==', 'public'), limit(60));

    getDocsWithIndexFallback<BanaStory>(primaryQ, fallbackQ, sortByCreatedAtDesc)
      .then(({ items }) => {
        const now = Date.now();
        const valid = items.filter((s) => {
          if (s.status && s.status !== 'active') return false;
          const exp = s.expiresAt?.toDate
            ? s.expiresAt.toDate().getTime()
            : s.expiresAt?.seconds
            ? Number(s.expiresAt.seconds) * 1000
            : s.createdAt?.toDate
            ? s.createdAt.toDate().getTime() + 24 * 60 * 60 * 1000
            : 0;
          return exp > now;
        });
        setStories(valid);
        writeSessionCache(cacheKey, valid);
      })
      .catch((err) => logFirestoreError(err, OperationType.LIST, 'stories'));
  }, [firebaseUser, reloadKey]);

  // Hydrate persisted viewed story state from Firestore
  useEffect(() => {
    if (!firebaseUser) {
      setViewedIds({});
      return;
    }
    getDocs(
      query(
        collection(db, 'storyViews'),
        where('viewerId', '==', firebaseUser.uid),
        limit(100)
      )
    )
      .then((snap) => {
        const map: Record<string, boolean> = {};
        snap.docs.forEach((d) => {
          const sid = d.data().storyId;
          if (sid) map[String(sid)] = true;
        });
        setViewedIds(map);
      })
      .catch(() => {});
  }, [firebaseUser]);

  // One card per person; `stories` is the flat, group-contiguous list the viewer walks through.
  const { groups, flat: stories } = useMemo(
    () => groupStoriesByAuthor(rawStories, firebaseUser?.uid),
    [rawStories, firebaseUser?.uid]
  );
  const flatIndexById = useMemo(() => {
    const m = new Map<string, number>();
    stories.forEach((st, i) => m.set(st.id, i));
    return m;
  }, [stories]);

  /** Opens a person's card: the first story they have not seen yet, otherwise the first one. */
  const openGroup = (g: StoryGroup) => {
    const target = g.stories.find((st) => !viewedIds[st.id]) || g.stories[0];
    const idx = flatIndexById.get(target.id);
    if (idx !== undefined) openStoryAt(idx);
  };

  const activeStory = activeIndex !== null ? stories[activeIndex] || null : null;
  const activeGroup = activeStory ? groups.find((g) => g.authorId === activeStory.authorId) || null : null;
  const activeIdxInGroup = activeGroup && activeStory ? activeGroup.stories.findIndex((st) => st.id === activeStory.id) : 0;
  useEffect(() => {
    setViewersOpen(false);
  }, [activeStory?.id]);

  useEffect(() => {
    setUseBackupMedia(false);
    setReplyText('');
  }, [activeStory?.id]);

  const markStoryViewed = useCallback(
    async (story: BanaStory) => {
      if (viewedIds[story.id]) return;
      setViewedIds((prev) => ({ ...prev, [story.id]: true }));
      if (firebaseUser) {
        await setDoc(doc(db, 'storyViews', `${story.id}_${firebaseUser.uid}`), {
          storyId: story.id,
          storyAuthorId: story.authorId,
          viewerId: firebaseUser.uid,
          createdAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'stories', story.id), { viewsCount: increment(1) }).catch(() => {});
      }
    },
    [firebaseUser, viewedIds]
  );

  const openStoryAt = useCallback(
    (idx: number) => {
      const target = stories[idx];
      if (!target) return;
      setActiveIndex(idx);
      setPaused(false);
      setProgress(0);
      markStoryViewed(target);
    },
    [stories, markStoryViewed]
  );

  useEffect(() => {
    if (linkedStoryRef.current) return;
    const id = new URLSearchParams(window.location.search).get('story');
    const idx = id ? stories.findIndex((st) => st.id === id) : -1;
    if (idx < 0) return;
    linkedStoryRef.current = true;
    openStoryAt(idx);
  }, [stories, openStoryAt]);

  const goNext = useCallback(() => {
    if (activeIndex === null) return;
    if (activeIndex < stories.length - 1) {
      openStoryAt(activeIndex + 1);
    } else {
      setActiveIndex(null);
    }
  }, [activeIndex, stories.length, openStoryAt]);

  const goPrev = useCallback(() => {
    if (activeIndex === null) return;
    if (activeIndex > 0) {
      openStoryAt(activeIndex - 1);
    } else {
      setProgress(0);
    }
  }, [activeIndex, openStoryAt]);

  // Real reaction totals for the story on screen (read from the saved reactions, not a stored counter).
  const activeStoryId = activeStory?.id;
  useEffect(() => {
    setReactionCounts(null);
    if (!activeStoryId) return;
    let cancelled = false;
    getDocs(query(collection(db, 'postLikes'), where('targetId', '==', activeStoryId), limit(500)))
      .then((snap) => {
        if (cancelled) return;
        const next: Partial<Record<ReactionType, number>> = {};
        snap.forEach((d) => {
          const t = ((d.data() as { reactionType?: ReactionType }).reactionType || 'love') as ReactionType;
          next[t] = (next[t] || 0) + 1;
        });
        setReactionCounts(next);
      })
      .catch(() => {
        if (!cancelled) setReactionCounts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeStoryId]);

  useEffect(() => {
    if (!activeStory || !firebaseUser) {
      setUserReaction(null);
      return;
    }
    getDoc(doc(db, 'postLikes', `${activeStory.id}_${firebaseUser.uid}`))
      .then((s) => {
        setUserReaction(s.exists() ? ((s.data().reactionType as ReactionType) || 'love') : null);
      })
      .catch(() => setUserReaction(null));
  }, [activeStory, firebaseUser]);

  useEffect(() => {
    if (!activeStory || paused || confirmDeleteOpen || replyText.length > 0) return;
    if (activeStory.mediaType === 'video') return;

    setProgress(0);
    const start = Date.now();
    const interval = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, (elapsed / STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(interval);
        goNext();
      }
    }, 60);
    return () => window.clearInterval(interval);
  }, [activeStory, paused, confirmDeleteOpen, replyText.length, goNext]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (confirmDeleteOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') setActiveIndex(null);
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, confirmDeleteOpen, goNext, goPrev]);

  /**
   * Saves the viewer's single reaction on the story (one document per user and story, so a user can never have two).
   * mode 'toggle' = a quick tap (tapping your current reaction removes it); 'set' = a hold (keeps / changes it).
   */
  const reactToStory = async (reaction: ReactionType, mode: 'toggle' | 'set' = 'toggle') => {
    if (!firebaseUser) {
      openAuthModal('Sign in to react to stories.');
      return;
    }
    if (!activeStory || reactBusyRef.current || activeStory.authorId === firebaseUser.uid) return;
    if (!userReaction && profile) {
      void sendStoryMessage(
        { uid: firebaseUser.uid, displayName: profile.displayName, username: profile.username, avatarUrl: profile.avatarUrl },
        { uid: activeStory.authorId, displayName: activeStory.authorName, username: activeStory.authorUsername, avatarUrl: activeStory.authorAvatar },
        activeStory,
        `Reacted (${reaction}) to your story`
      ).catch(() => {});
    }
    const previous = userReaction;
    const isRemoving = mode === 'toggle' && previous === reaction;
    if (!isRemoving && previous === reaction) return; // a hold on the reaction you already have changes nothing
    const nextReaction = isRemoving ? null : reaction;
    reactBusyRef.current = true;
    setUserReaction(nextReaction);
    const bump = (counts: Partial<Record<ReactionType, number>> | null) => {
      if (!counts) return counts;
      const n = { ...counts };
      if (previous) n[previous] = Math.max(0, (n[previous] || 0) - 1);
      if (nextReaction) n[nextReaction] = (n[nextReaction] || 0) + 1;
      return n;
    };
    setReactionCounts(bump);

    const ref = doc(db, 'postLikes', `${activeStory.id}_${firebaseUser.uid}`);
    try {
      if (nextReaction) {
        await setDoc(ref, {
          userId: firebaseUser.uid,
          targetType: 'story',
          targetId: activeStory.id,
          reactionType: nextReaction,
          createdAt: serverTimestamp(),
        });
      } else {
        await deleteDoc(ref);
      }
    } catch {
      setUserReaction(previous);
      setReactionCounts((c) => {
        if (!c) return c;
        const n = { ...c };
        if (nextReaction) n[nextReaction] = Math.max(0, (n[nextReaction] || 0) - 1);
        if (previous) n[previous] = (n[previous] || 0) + 1;
        return n;
      });
      toast.error('Could not save your reaction. Please try again.');
    } finally {
      reactBusyRef.current = false;
    }
  };

  const handleSendStoryReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) {
      openAuthModal('Sign in to reply to this Story.');
      return;
    }
    if (!activeStory || !replyText.trim() || sendingReply) return;
    const msg = replyText.trim().slice(0, 500);
    setSendingReply(true);
    try {
      await addDoc(collection(db, 'storyReplies'), {
        storyId: activeStory.id,
        storyAuthorId: activeStory.authorId,
        senderId: firebaseUser.uid,
        senderUsername: profile.username,
        senderName: profile.displayName,
        senderAvatar: profile.avatarUrl || '',
        message: msg,
        createdAt: serverTimestamp(),
      });
      if (activeStory.authorId !== firebaseUser.uid) {
        await sendStoryMessage(
          { uid: firebaseUser.uid, displayName: profile.displayName, username: profile.username, avatarUrl: profile.avatarUrl },
          { uid: activeStory.authorId, displayName: activeStory.authorName, username: activeStory.authorUsername, avatarUrl: activeStory.authorAvatar },
          activeStory,
          msg
        );
      }
      if (activeStory.authorId !== firebaseUser.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: activeStory.authorId,
          actorId: firebaseUser.uid,
          actorName: profile.displayName,
          actorAvatar: profile.avatarUrl || '',
          type: 'comment',
          title: 'Story Reply',
          body: `${profile.displayName} replied to your story: "${msg.slice(0, 70)}"`,
          linkUrl: `/profile/${activeStory.authorUsername}`,
          isRead: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      setReplyText('');
      toast.success('Reply sent to story author.');
    } catch {
      toast.error('Could not send story reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDeleteStory = async () => {
    if (!activeStory || !firebaseUser || activeStory.authorId !== firebaseUser.uid) return;
    setDeleting(true);
    try {
      // Remove from active 24h stories feed while keeping archival backup copy under retention policy
      await purgeMedia('stories', activeStory.id);
      await deleteDoc(doc(db, 'stories', activeStory.id));
      await updateDoc(doc(db, 'storyBackups', activeStory.id), {
        expiredFromFeed: true,
        deletedByOwnerAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      setStories((prev) => prev.filter((s) => s.id !== activeStory.id));
      try {
        sessionStorage.removeItem('bana_stories_cache_auth');
        sessionStorage.removeItem('bana_stories_cache_guest');
      } catch {
        // ignore cache error
      }
      toast.success('Story removed from active feed (archival backup retained under retention policy).');
      setConfirmDeleteOpen(false);
      setActiveIndex(null);
    } catch {
      toast.error('Could not remove story. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const activeMediaSrc =
    useBackupMedia && activeStory?.backupMediaUrl
      ? activeStory.backupMediaUrl
      : activeStory?.mediaUrl || '';

  return (
    <>
      {variant === 'circles' ? (
        /* Messenger stories: "Create Story" first, then everyone's stories as ringed circles (tap = full-screen viewer) */
        <div className="flex items-start gap-3 overflow-x-auto overscroll-x-contain no-scrollbar -mx-4 px-4 pb-1">
          <button type="button" onClick={onAddStory} className="flex flex-col items-center gap-1.5 shrink-0 w-[60px] group">
            <span
              className={`relative h-14 w-14 rounded-full flex items-center justify-center group-active:scale-95 transition-transform ${
                dark ? 'bg-neutral-800 text-white' : 'bg-neutral-100 text-neutral-950 border border-neutral-200'
              }`}
            >
              {storyTask && storyTask.status !== 'failed' && (
                <svg className="absolute -inset-1 h-[64px] w-[64px] -rotate-90 pointer-events-none" viewBox="0 0 72 72" aria-hidden="true">
                  <circle cx="36" cy="36" r="33" fill="none" strokeWidth="3" className={dark ? 'stroke-neutral-800' : 'stroke-neutral-200'} />
                  <circle
                    cx="36"
                    cy="36"
                    r="33"
                    fill="none"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className={storyTask.status === 'success' ? 'stroke-emerald-500' : 'stroke-brand'}
                    strokeDasharray={2 * Math.PI * 33}
                    strokeDashoffset={2 * Math.PI * 33 * (1 - storyTask.pct / 100)}
                    style={{ transition: 'stroke-dashoffset 200ms linear' }}
                  />
                </svg>
              )}
              {storyTask?.status === 'success' ? (
                <Check className="w-6 h-6 text-emerald-500" strokeWidth={3} />
              ) : (
                <Plus className="w-6 h-6" strokeWidth={2.4} />
              )}
            </span>
            <span className={`text-[11px] font-medium leading-tight text-center ${dark ? 'text-neutral-300' : 'text-neutral-700'}`}>
              {storyTask?.status === 'uploading' || storyTask?.status === 'processing'
                ? storyTask.pct === 99 ? 'Finishing…' : `Uploading ${storyTask.pct}%`
                : storyTask?.status === 'success'
                ? 'Posted!'
                : storyTask?.status === 'failed'
                ? 'Failed'
                : 'Create Story'}
            </span>
          </button>

          {groups.map((g) => {
            const isViewed = g.stories.every((st) => viewedIds[st.id]);
            const mine = !!firebaseUser && g.authorId === firebaseUser.uid;
            return (
              <button
                key={g.authorId}
                type="button"
                onClick={() => openGroup(g)}
                aria-label={`Open ${mine ? 'your' : `${g.authorName || g.authorUsername}'s`} story${g.stories.length > 1 ? ` (${g.stories.length} stories)` : ''}`}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[60px] group"
              >
                <span
                  className={`h-14 w-14 rounded-full p-[2.5px] transition-transform group-active:scale-95 ${
                    isViewed ? (dark ? 'bg-neutral-700' : 'bg-neutral-300') : 'bg-gradient-to-tr from-brand via-sky-400 to-blue-700'
                  }`}
                >
                  <span className={`block h-full w-full rounded-full p-[2px] ${dark ? 'bg-neutral-950' : 'bg-white'}`}>
                    <Avatar src={g.authorAvatar} name={g.authorName} size="lg" className="h-full! w-full!" />
                  </span>
                </span>
                <span className={`text-[11px] font-medium leading-tight max-w-[60px] truncate ${dark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                  {mine ? 'Your Story' : (g.authorName || g.authorUsername || '').split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
      /* Home feed: Facebook-style story cards (tall previews in one swipeable row; tap opens the full-screen viewer below) */
      <>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display font-extrabold text-lg text-neutral-950 dark:text-white">Stories</h2>
        {groups.length > 2 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-[13px] font-semibold text-brand hover:underline"
          >
            {showAll ? 'Show less' : 'See all →'}
          </button>
        )}
      </div>
      <div
        className={
          showAll
            ? 'grid grid-cols-3 sm:grid-cols-4 gap-2.5'
            : 'flex items-stretch gap-2.5 overflow-x-auto snap-x overscroll-x-contain no-scrollbar -mx-4 px-4 pb-1'
        }
      >
        {/* Your Story / create card */}
        <button
          type="button"
          onClick={onAddStory}
          className={`relative shrink-0 snap-start ${showAll ? 'w-full' : 'w-[112px]'} h-[190px] rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col text-left group`}
        >
          <div className="h-[72%] w-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center overflow-hidden">
            {profile?.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt=""
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Avatar src={undefined} name={profile?.displayName || 'You'} size="lg" />
            )}
          </div>
          <div className="relative flex-1 flex items-end justify-center pb-2">
            <div className="absolute -top-5 left-1/2 -translate-x-1/2 h-10 w-10">
              {storyTask && storyTask.status !== 'failed' && (
                <svg className="absolute -inset-1.5 h-[52px] w-[52px] -rotate-90 pointer-events-none" viewBox="0 0 72 72" aria-hidden="true">
                  <circle cx="36" cy="36" r="33" fill="none" strokeWidth="3" className="stroke-neutral-200 dark:stroke-neutral-800" />
                  <circle
                    cx="36"
                    cy="36"
                    r="33"
                    fill="none"
                    strokeWidth="3"
                    strokeLinecap="round"
                    className={storyTask.status === 'success' ? 'stroke-emerald-500' : 'stroke-brand'}
                    strokeDasharray={2 * Math.PI * 33}
                    strokeDashoffset={2 * Math.PI * 33 * (1 - storyTask.pct / 100)}
                    style={{ transition: 'stroke-dashoffset 200ms linear' }}
                  />
                </svg>
              )}
              {storyTask?.status === 'success' ? (
                <span className="animate-reaction-pop relative h-10 w-10 rounded-full bg-emerald-500 text-white border-[3px] border-white dark:border-neutral-900 flex items-center justify-center">
                  <Check className="w-5 h-5" />
                </span>
              ) : (
                <span className="relative h-10 w-10 rounded-full bg-brand-solid text-white border-[3px] border-white dark:border-neutral-900 flex items-center justify-center">
                  <Plus className="w-5 h-5" />
                </span>
              )}
            </div>
            <span className="text-[12px] font-semibold text-neutral-900 dark:text-neutral-100 max-w-[100px] truncate">
              {storyTask?.status === 'uploading' || storyTask?.status === 'processing'
                ? storyTask.pct === 99 ? 'Finishing…' : `Uploading ${storyTask.pct}%`
                : storyTask?.status === 'success'
                ? 'Posted!'
                : storyTask?.status === 'failed'
                ? 'Failed'
                : 'Your Story'}
            </span>
          </div>
        </button>

        {groups.map((g) => {
          const story = g.latest;
          const isViewed = g.stories.every((st) => viewedIds[st.id]);
          const mine = !!firebaseUser && g.authorId === firebaseUser.uid;
          return (
            <button
              key={g.authorId}
              type="button"
              onClick={() => openGroup(g)}
              aria-label={`Open ${mine ? 'your' : `${g.authorName || g.authorUsername}'s`} story${g.stories.length > 1 ? ` (${g.stories.length} stories)` : ''}`}
              data-testid="story-card"
              className={`relative shrink-0 snap-start ${showAll ? 'w-full' : 'w-[112px]'} h-[190px] rounded-2xl overflow-hidden bg-neutral-900 text-left group shadow-sm`}
            >
              {story.mediaType === 'image' && story.mediaUrl ? (
                <img
                  src={story.mediaUrl}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : story.mediaType === 'video' && story.mediaUrl ? (
                <video
                  src={`${story.mediaUrl}#t=0.001`}
                  muted
                  playsInline
                  preload="metadata"
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <div
                  className={`absolute inset-0 flex items-center justify-center p-2 ${
                    story.bgGradient || 'bg-gradient-to-br from-brand via-blue-600 to-indigo-700'
                  }`}
                >
                  <p className="text-white text-[11px] font-semibold text-center line-clamp-5 break-words">{story.caption}</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/70 pointer-events-none" />
              <div
                className={`absolute top-2 left-2 h-10 w-10 rounded-full p-[2.5px] ${
                  isViewed ? 'bg-neutral-400' : 'bg-brand-solid'
                }`}
              >
                <div className="h-full w-full rounded-full p-[1.5px] bg-white dark:bg-neutral-900 overflow-hidden">
                  <Avatar src={g.authorAvatar} name={g.authorName} size="sm" className="h-full! w-full!" />
                </div>
              </div>
              {g.stories.length > 1 && (
                <span className="absolute top-2 right-2 min-w-[20px] h-5 px-1.5 rounded-full bg-black/55 backdrop-blur-sm text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {g.stories.length}
                </span>
              )}
              <span className="absolute inset-x-2 bottom-2 text-[12px] font-semibold text-white leading-tight line-clamp-2 drop-shadow">
                {mine ? 'Your Story' : g.authorName || g.authorUsername}
              </span>
            </button>
          );
        })}
      </div>
      </>
      )}
      {/* Fullscreen Story Viewer */}
      {activeStory && activeIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center">
          <div className="animate-modal-in relative w-full max-w-[460px] h-full sm:h-[94vh] sm:rounded-3xl overflow-hidden bg-neutral-950 flex flex-col shadow-2xl">
            {/* Multi-segment Progress Bars + Meta */}
            <div className="absolute inset-x-0 top-0 z-20 p-4 bg-gradient-to-b from-black/80 to-transparent space-y-3">
              <div className="flex items-center gap-1">
                {(activeGroup?.stories || [activeStory]).map((s, idx) => (
                  <div key={s.id} className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full bg-white transition-[width] duration-75"
                      style={{
                        width:
                          idx < activeIdxInGroup
                            ? '100%'
                            : idx === activeIdxInGroup
                            ? activeStory.mediaType === 'video'
                              ? '100%'
                              : `${progress}%`
                            : '0%',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-white">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar src={activeStory.authorAvatar} name={activeStory.authorName} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate flex items-center gap-1">
                      <span className="truncate">{activeStory.authorName}</span>
                      <LiveVerifiedBadge uid={activeStory.authorId} size={12} />
                    </p>
                    <p className="text-xs text-white/75 truncate">
                      {formatRelativeTime(activeStory.createdAt)} · {activeStory.visibility}
                      {activeGroup && activeGroup.stories.length > 1 && ` · ${activeIdxInGroup + 1}/${activeGroup.stories.length}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeStory.mediaType !== 'video' && (
                    <button
                      type="button"
                      onClick={() => setPaused((p) => !p)}
                      aria-label={paused ? 'Resume story' : 'Pause story'}
                      className="h-10 w-10 rounded-full hover:bg-white/15 flex items-center justify-center"
                    >
                      {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    </button>
                  )}
                  {firebaseUser?.uid === activeStory.authorId && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaused(true);
                        setConfirmDeleteOpen(true);
                      }}
                      aria-label="Delete story"
                      className="h-10 w-10 rounded-full hover:bg-rose-600/70 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveIndex(null)}
                    aria-label="Close story viewer"
                    className="h-10 w-10 rounded-full hover:bg-white/15 flex items-center justify-center"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Story Canvas (Text, Video, or Image with auto backup fallback) */}
            <div className="relative flex-1 flex items-center justify-center bg-black">
              {activeStory.mediaType === 'text' ? (
                <div
                  className={`w-full h-full flex items-center justify-center p-8 text-center ${
                    activeStory.bgGradient || 'bg-gradient-to-br from-brand via-blue-600 to-blue-700'
                  }`}
                >
                  <p className="font-display font-bold text-2xl sm:text-3xl text-white leading-snug drop-shadow-sm whitespace-pre-wrap break-words">
                    {activeStory.caption || 'BANA Story'}
                  </p>
                </div>
              ) : activeStory.mediaType === 'video' ? (
                <video
                  src={activeMediaSrc}
                  autoPlay
                  playsInline
                  controls
                  onEnded={goNext}
                  onError={() => {
                    if (!useBackupMedia && activeStory.backupMediaUrl) {
                      setUseBackupMedia(true);
                    }
                  }}
                  className="w-full h-full object-contain"
                />
              ) : (
                <img loading="lazy"
                  src={activeMediaSrc}
                  alt={activeStory.caption || 'Story'}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (!useBackupMedia && activeStory.backupMediaUrl) {
                      setUseBackupMedia(true);
                    }
                  }}
                  className="w-full h-full object-contain"
                />
              )}

              {activeStory.mediaType !== 'video' && (
                <>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={goPrev} className="absolute left-0 top-16 bottom-28 w-1/3 z-10 cursor-w-resize" />
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={goNext} className="absolute right-0 top-16 bottom-28 w-1/3 z-10 cursor-e-resize" />
                </>
              )}

              {activeIndex > 0 && (
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous story"
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-20 h-9 w-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <button
                type="button"
                onClick={goNext}
                aria-label="Next story"
                className="absolute right-2 top-1/2 -translate-y-1/2 z-20 h-9 w-9 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Bottom Caption, Reply Input & Reaction Bar */}
            <div className="absolute inset-x-0 bottom-0 z-20 px-4 pt-10 pb-[max(1rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/90 via-black/60 to-transparent space-y-2.5 text-white">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  {activeStory.mediaType !== 'text' && activeStory.caption && (
                    <p className="text-sm mb-1 line-clamp-2">{activeStory.caption}</p>
                  )}
                  <p className="inline-flex items-center gap-2 text-sm text-white/90 font-semibold tabular-nums">
                    {firebaseUser?.uid === activeStory.authorId ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPaused(true);
                          setViewersOpen(true);
                        }}
                        className="inline-flex items-center gap-1 hover:underline"
                        aria-label="See who viewed your story"
                      >
                        <Eye className="w-4 h-4" /> {activeStory.viewsCount || 0} Views
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Eye className="w-4 h-4" /> {activeStory.viewsCount || 0} Views
                      </span>
                    )}
                  </p>
                </div>
                {reactionCounts && Object.values(reactionCounts).some((n) => (n || 0) > 0) && (
                  <div className="flex items-center shrink-0" aria-label="Story reactions">
                    {(() => {
                      const entries = (Object.entries(reactionCounts) as [ReactionType, number][])
                        .filter(([, n]) => n > 0)
                        .sort((x, y) => y[1] - x[1])
                        .slice(0, 4);
                      const total = Object.values(reactionCounts).reduce((x, y) => x + (y || 0), 0);
                      return (
                        <>
                          {entries.map(([t], i) => (
                            <span key={t} style={{ zIndex: 10 - i }} className="-ml-1.5 first:ml-0 rounded-full ring-2 ring-black/80 flex">
                              <ReactionIcon type={t} size={26} />
                            </span>
                          ))}
                          {total > entries.length && (
                            <span className="ml-1.5 text-xs font-semibold text-white/85 tabular-nums">+{total - entries.length}</span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              {firebaseUser?.uid === activeStory.authorId ? (
                <button
                  type="button"
                  onClick={() => {
                    setPaused(true);
                    setShareOpen(true);
                  }}
                  className="w-full h-11 rounded-full bg-white/15 text-white text-sm font-semibold"
                >
                  Share to Messenger
                </button>
              ) : (
                <>
              <StoryReactionBar
                current={userReaction}
                counts={reactionCounts}
                signedIn={Boolean(firebaseUser)}
                onNeedAuth={() => openAuthModal('Sign in to react to stories.')}
                onCommit={reactToStory}
                onHoldChange={(h) => setPaused(h)}
              />

              <form onSubmit={handleSendStoryReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply..."
                  className="flex-1 h-11 rounded-full bg-white/15 backdrop-blur-sm px-4 text-sm text-white placeholder:text-white/70 focus:outline-none focus:bg-white/20"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  aria-label="Send story reply"
                  className="h-11 w-11 rounded-full hover:bg-white/15 text-white flex items-center justify-center disabled:opacity-40"
                >
                  <Send className="w-5 h-5" />
                </button>
              </form>
                </>
              )}
              {shareOpen && (
                <div className="relative z-[120]">
                  <ShareToMessengerModal
                    isOpen
                    onClose={() => {
                      setShareOpen(false);
                      setPaused(false);
                    }}
                    payload={{
                      targetType: 'story',
                      targetId: activeStory.id,
                      authorId: activeStory.authorId,
                      authorName: activeStory.authorName,
                      authorUsername: activeStory.authorUsername,
                      content: activeStory.caption || 'Story',
                      mediaUrl: activeStory.mediaType === 'image' ? activeStory.mediaUrl : '',
                    }}
                  />
                </div>
              )}
            </div>
            {viewersOpen && activeStory && (
              <StoryViewersSheet
                storyId={activeStory.id}
                onClose={() => {
                  setViewersOpen(false);
                  setPaused(false);
                }}
              />
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        title="Remove this story from active feed?"
        description="This story will disappear immediately from BANA Stories, while its backup copy stays governed by platform retention policy."
        confirmLabel="Remove Story"
        loading={deleting}
        onConfirm={handleDeleteStory}
        onCancel={() => {
          setConfirmDeleteOpen(false);
          setPaused(false);
        }}
      />
    </>
  );
}
