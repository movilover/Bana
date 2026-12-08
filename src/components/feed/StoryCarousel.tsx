import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { ReactionPickerButton } from '@/src/components/feed/ReactionBar';
import { formatRelativeTime } from '@/src/lib/mediaUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';
import { readSessionCache, writeSessionCache } from '@/src/lib/firebasePlan';

const STORY_DURATION_MS = 5500;

export function StoryCarousel({
  onAddStory,
  variant = 'cards',
  dark = false,
}: {
  onAddStory: () => void;
  /** 'cards' = tall previews. 'circles' = Messenger (round avatars with a ring). 'avatars' = Home Smart Discovery row. Stories of one person are always grouped into one item. */
  variant?: 'cards' | 'circles' | 'avatars';
  /** circles only: force the Messenger light/dark palette (it can differ from the site theme) */
  dark?: boolean;
}) {
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const toast = useToast();

  const [stories, setStories] = useState<BanaStory[]>([]);
  const [viewedIds, setViewedIds] = useState<Record<string, boolean>>({});
  // Viewer position: `queue` is the order of people frozen when the viewer opened, qi = person, si = story of that person.
  const [viewer, setViewer] = useState<{ queue: string[]; qi: number; si: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [userReaction, setUserReaction] = useState<ReactionType | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [useBackupMedia, setUseBackupMedia] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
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
        limit(300)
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

  // One group per person (oldest story first inside a group). Your own group first, then unseen, then seen.
  const groups = useMemo(() => {
    const byAuthor = new Map<string, BanaStory[]>();
    stories.forEach((st) => {
      const key = st.authorId || st.authorUsername;
      byAuthor.set(key, [...(byAuthor.get(key) || []), st]);
    });
    const ms = (st: BanaStory) =>
      st.createdAt?.toMillis ? st.createdAt.toMillis() : st.createdAt?.seconds ? Number(st.createdAt.seconds) * 1000 : 0;
    const list = [...byAuthor.entries()].map(([authorId, items]) => {
      const sorted = [...items].sort((a, b) => ms(a) - ms(b));
      const latest = sorted[sorted.length - 1];
      return {
        authorId,
        stories: sorted,
        latest,
        mine: !!firebaseUser && authorId === firebaseUser.uid,
        allSeen: sorted.every((st) => viewedIds[st.id]),
      };
    });
    return list.sort((a, b) => {
      if (a.mine !== b.mine) return a.mine ? -1 : 1;
      if (a.allSeen !== b.allSeen) return a.allSeen ? 1 : -1;
      return ms(b.latest) - ms(a.latest);
    });
  }, [stories, viewedIds, firebaseUser]);

  const activeGroup = viewer ? groups.find((g) => g.authorId === viewer.queue[viewer.qi]) || null : null;
  const activeStory = activeGroup ? activeGroup.stories[Math.min(viewer!.si, activeGroup.stories.length - 1)] || null : null;
  const activeIndex = viewer && activeStory ? viewer.si : null;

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

  // Whatever story is on screen becomes "seen" (persisted per viewer in storyViews).
  useEffect(() => {
    if (activeStory) void markStoryViewed(activeStory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStory?.id]);

  // Open a person's group: start at their first unseen story (or the beginning if all were seen).
  const openGroup = useCallback(
    (authorId: string) => {
      const qi = groups.findIndex((g) => g.authorId === authorId);
      if (qi < 0) return;
      const firstUnseen = groups[qi].stories.findIndex((st) => !viewedIds[st.id]);
      setViewer({ queue: groups.map((g) => g.authorId), qi, si: firstUnseen > 0 ? firstUnseen : 0 });
      setPaused(false);
      setProgress(0);
    },
    [groups, viewedIds]
  );

  const closeViewer = useCallback(() => setViewer(null), []);

  const goNext = useCallback(() => {
    if (!viewer || !activeGroup) return;
    setProgress(0);
    if (viewer.si < activeGroup.stories.length - 1) {
      setViewer({ ...viewer, si: viewer.si + 1 });
      return;
    }
    for (let q = viewer.qi + 1; q < viewer.queue.length; q++) {
      if (groups.some((g) => g.authorId === viewer.queue[q])) {
        setViewer({ ...viewer, qi: q, si: 0 });
        return;
      }
    }
    setViewer(null);
  }, [viewer, activeGroup, groups]);

  const goPrev = useCallback(() => {
    if (!viewer || !activeGroup) return;
    setProgress(0);
    if (viewer.si > 0) {
      setViewer({ ...viewer, si: viewer.si - 1 });
      return;
    }
    for (let q = viewer.qi - 1; q >= 0; q--) {
      const g = groups.find((x) => x.authorId === viewer.queue[q]);
      if (g) {
        setViewer({ ...viewer, qi: q, si: g.stories.length - 1 });
        return;
      }
    }
  }, [viewer, activeGroup, groups]);

  // The person's group disappeared (all stories deleted/expired): move on instead of showing nothing.
  useEffect(() => {
    if (!viewer || activeGroup) return;
    for (let q = viewer.qi + 1; q < viewer.queue.length; q++) {
      if (groups.some((g) => g.authorId === viewer.queue[q])) {
        setViewer({ ...viewer, qi: q, si: 0 });
        return;
      }
    }
    setViewer(null);
  }, [viewer, activeGroup, groups]);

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
  }, [activeStory?.id, paused, confirmDeleteOpen, replyText.length, goNext]);

  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (confirmDeleteOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') closeViewer();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, confirmDeleteOpen, goNext, goPrev, closeViewer]);

  const reactToStory = async (reaction: ReactionType) => {
    if (!firebaseUser) {
      openAuthModal('Sign in to react to stories.');
      return;
    }
    if (!activeStory) return;
    const isRemoving = userReaction === reaction;
    const nextReaction = isRemoving ? null : reaction;
    setUserReaction(nextReaction);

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
      setUserReaction(userReaction);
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
      await deleteDoc(doc(db, 'stories', activeStory.id));
      await updateDoc(doc(db, 'storyBackups', activeStory.id), {
        expiredFromFeed: true,
        deletedByOwnerAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});

      const remaining = (activeGroup?.stories.length || 1) - 1;
      setStories((prev) => prev.filter((s) => s.id !== activeStory.id));
      if (remaining > 0) setViewer((v) => (v ? { ...v, si: Math.min(v.si, remaining - 1) } : v));
      try {
        sessionStorage.removeItem('bana_stories_cache_auth');
        sessionStorage.removeItem('bana_stories_cache_guest');
      } catch {
        // ignore cache error
      }
      toast.success('Story removed from active feed (archival backup retained under retention policy).');
      setConfirmDeleteOpen(false);
      if (remaining <= 0) closeViewer();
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
      {variant === 'avatars' ? (
        /* Home "Smart Discovery" row: Add Story + one ringed avatar per person (all of their stories play in order) */
        <div className="flex items-start gap-3.5 overflow-x-auto overscroll-x-contain no-scrollbar -mx-4 px-4 pb-1">
          <button type="button" onClick={onAddStory} aria-label="Add story" className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group">
            <span className="relative h-[60px] w-[60px] rounded-full group-active:scale-95 transition-transform">
              {storyTask && storyTask.status !== 'failed' && (
                <svg className="absolute -inset-1 h-[68px] w-[68px] -rotate-90 pointer-events-none" viewBox="0 0 72 72" aria-hidden="true">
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
              <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'You'} size="lg" className="h-full! w-full! border border-neutral-200 dark:border-neutral-800" />
              <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-full bg-brand text-white border-2 border-white dark:border-neutral-900 flex items-center justify-center">
                {storyTask?.status === 'success' ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : <Plus className="w-3.5 h-3.5" strokeWidth={3} />}
              </span>
            </span>
            <span className="text-[11px] font-medium leading-tight text-center text-neutral-700 dark:text-neutral-300 max-w-[68px] truncate">
              {storyTask?.status === 'uploading' || storyTask?.status === 'processing'
                ? `Uploading ${storyTask.pct}%`
                : storyTask?.status === 'success'
                ? 'Posted!'
                : storyTask?.status === 'failed'
                ? 'Failed'
                : 'Add Story'}
            </span>
          </button>
          {groups.map((g) => {
            const story = g.latest;
            return (
              <button
                key={g.authorId}
                type="button"
                onClick={() => openGroup(g.authorId)}
                aria-label={`Open ${g.mine ? 'your' : `${story.authorName || story.authorUsername}'s`} stories${g.stories.length > 1 ? ` (${g.stories.length})` : ''}`}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px] group"
              >
                <span className="relative">
                  <span
                    className={`block h-[64px] w-[64px] rounded-full p-[2.5px] transition-transform group-active:scale-95 ${
                      g.allSeen ? 'bg-neutral-300 dark:bg-neutral-700' : 'bg-gradient-to-tr from-brand via-violet-500 to-sky-400'
                    }`}
                  >
                    <span className="block h-full w-full rounded-full p-[2px] bg-white dark:bg-neutral-900">
                      <Avatar src={story.authorAvatar} name={story.authorName} size="lg" className="h-full! w-full!" />
                    </span>
                  </span>
                  {g.stories.length > 1 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand text-white text-[10px] font-bold border-2 border-white dark:border-neutral-900 flex items-center justify-center">
                      {g.stories.length}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-medium leading-tight max-w-[68px] truncate text-neutral-700 dark:text-neutral-300">
                  {g.mine ? 'Your Story' : (story.authorName || story.authorUsername || '').split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      ) : variant === 'circles' ? (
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
                ? `Uploading ${storyTask.pct}%`
                : storyTask?.status === 'success'
                ? 'Posted!'
                : storyTask?.status === 'failed'
                ? 'Failed'
                : 'Create Story'}
            </span>
          </button>

          {groups.map((g) => {
            const story = g.latest;
            const isViewed = g.allSeen;
            const mine = g.mine;
            return (
              <button
                key={g.authorId}
                type="button"
                onClick={() => openGroup(g.authorId)}
                aria-label={`Open ${mine ? 'your' : `${story.authorName || story.authorUsername}'s`} stories${g.stories.length > 1 ? ` (${g.stories.length})` : ''}`}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[60px] group"
              >
                <span
                  className={`h-14 w-14 rounded-full p-[2.5px] transition-transform group-active:scale-95 ${
                    isViewed ? (dark ? 'bg-neutral-700' : 'bg-neutral-300') : 'bg-gradient-to-tr from-brand via-sky-400 to-blue-700'
                  }`}
                >
                  <span className={`block h-full w-full rounded-full p-[2px] ${dark ? 'bg-neutral-950' : 'bg-white'}`}>
                    <Avatar src={story.authorAvatar} name={story.authorName} size="lg" className="h-full! w-full!" />
                  </span>
                </span>
                <span className={`text-[11px] font-medium leading-tight max-w-[60px] truncate ${dark ? 'text-neutral-300' : 'text-neutral-700'}`}>
                  {mine ? 'Your Story' : (story.authorName || story.authorUsername || '').split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
      /* Home feed: Facebook-style story cards (tall previews in one swipeable row; tap opens the full-screen viewer below) */
      <div className="flex items-stretch gap-2.5 overflow-x-auto snap-x overscroll-x-contain no-scrollbar -mx-4 px-4 pb-1">
        {/* Your Story / create card */}
        <button
          type="button"
          onClick={onAddStory}
          className="relative shrink-0 snap-start w-[112px] h-[190px] rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex flex-col text-left group"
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
                <span className="relative h-10 w-10 rounded-full bg-brand text-white border-[3px] border-white dark:border-neutral-900 flex items-center justify-center">
                  <Plus className="w-5 h-5" />
                </span>
              )}
            </div>
            <span className="text-[12px] font-semibold text-neutral-900 dark:text-neutral-100 max-w-[100px] truncate">
              {storyTask?.status === 'uploading' || storyTask?.status === 'processing'
                ? `Uploading ${storyTask.pct}%`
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
          const isViewed = g.allSeen;
          return (
            <button
              key={g.authorId}
              type="button"
              onClick={() => openGroup(g.authorId)}
              aria-label={`Open ${story.authorName || story.authorUsername}'s stories${g.stories.length > 1 ? ` (${g.stories.length})` : ''}`}
              className="relative shrink-0 snap-start w-[112px] h-[190px] rounded-xl overflow-hidden bg-neutral-900 text-left group"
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
              <div className={`absolute top-2 left-2 h-9 w-9 rounded-full p-[2px] ${isViewed ? 'bg-neutral-400' : 'bg-brand'}`}>
                <div className="h-full w-full rounded-full p-[1.5px] bg-white dark:bg-neutral-900 overflow-hidden">
                  <Avatar src={story.authorAvatar} name={story.authorName} size="sm" className="h-full! w-full!" />
                </div>
              </div>
              {g.stories.length > 1 && (
                <span className="absolute top-2 right-2 min-w-[20px] h-5 px-1.5 rounded-full bg-black/55 text-white text-[10px] font-bold flex items-center justify-center">
                  {g.stories.length}
                </span>
              )}
              <span className="absolute inset-x-2 bottom-2 text-[12px] font-semibold text-white leading-tight line-clamp-2 drop-shadow">
                {g.mine ? 'Your story' : story.authorName || story.authorUsername}
              </span>
            </button>
          );
        })}
      </div>

      )}
      {/* Fullscreen Story Viewer */}
      {activeStory && activeIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center">
          <div className="animate-modal-in relative w-full max-w-md h-full sm:h-[90vh] sm:rounded-2xl overflow-hidden bg-neutral-950 flex flex-col">
            {/* Multi-segment Progress Bars + Meta */}
            <div className="absolute inset-x-0 top-0 z-20 p-4 bg-gradient-to-b from-black/80 to-transparent space-y-3">
              <div className="flex items-center gap-1">
                {(activeGroup?.stories || []).map((s, idx) => (
                  <div key={s.id} className="h-1 flex-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full bg-white transition-[width] duration-75"
                      style={{
                        width:
                          idx < activeIndex
                            ? '100%'
                            : idx === activeIndex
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
                  <Avatar src={activeStory.authorAvatar} name={activeStory.authorName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate flex items-center gap-1">
                      <span className="truncate">{activeStory.authorName}</span>
                      <LiveVerifiedBadge uid={activeStory.authorId} size={12} />
                    </p>
                    <p className="text-[11px] text-white/70 truncate">
                      {formatRelativeTime(activeStory.createdAt)} · {activeStory.visibility}{activeGroup && activeGroup.stories.length > 1 ? ` · ${(activeIndex ?? 0) + 1}/${activeGroup.stories.length}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeStory.mediaType !== 'video' && (
                    <button
                      type="button"
                      onClick={() => setPaused((p) => !p)}
                      aria-label={paused ? 'Resume story' : 'Pause story'}
                      className="h-9 w-9 rounded-full bg-black/40 hover:bg-black/60 flex items-center justify-center"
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
                      className="h-9 w-9 rounded-full bg-black/40 hover:bg-rose-600/80 flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => closeViewer()}
                    aria-label="Close story viewer"
                    className="h-9 w-9 rounded-full bg-black/40 hover:bg-black/60 flex items-center justify-center"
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
                  <button type="button" onClick={goPrev} aria-label="Tap left for previous story" tabIndex={-1} className="absolute left-0 top-24 bottom-40 w-1/3 z-10 cursor-w-resize" />
                  <button type="button" onClick={goNext} aria-label="Tap right for next story" tabIndex={-1} className="absolute right-0 top-24 bottom-40 w-1/3 z-10 cursor-e-resize" />
                </>
              )}
              {viewer && (viewer.si > 0 || viewer.qi > 0) && (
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
            <div className="absolute inset-x-0 bottom-0 z-20 p-4 bg-gradient-to-t from-black/90 via-black/65 to-transparent space-y-2.5 text-white">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  {activeStory.mediaType !== 'text' && activeStory.caption && (
                    <p className="text-sm mb-1 line-clamp-2">{activeStory.caption}</p>
                  )}
                  <p className="inline-flex items-center gap-1 text-xs text-white/75 font-mono tabular-nums">
                    <Eye className="w-3.5 h-3.5" /> {activeStory.viewsCount || 0} views
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <ReactionPickerButton
                    variant="overlay"
                    currentReaction={userReaction}
                    totalCount={0}
                    onSelect={reactToStory}
                  />
                  <button
                    type="button"
                    onClick={() => reactToStory('love')}
                    className={`h-9 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                      userReaction
                        ? 'bg-rose-600 text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${userReaction ? 'fill-current' : ''}`} />
                    {userReaction ? 'Reacted' : 'Love'}
                  </button>
                </div>
              </div>

              <form onSubmit={handleSendStoryReply} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${activeStory.authorName}...`}
                  className="flex-1 h-9 rounded-full border border-white/25 bg-white/10 backdrop-blur-sm px-3.5 text-xs text-white placeholder:text-white/60 focus:outline-none focus:border-white/50"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  aria-label="Send story reply"
                  className="h-9 w-9 rounded-full bg-brand hover:bg-brand-hover text-white flex items-center justify-center disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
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
