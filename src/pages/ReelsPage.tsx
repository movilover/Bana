import { useReelViews } from '@/src/lib/useReelViews';
import { purgeMedia } from '@/src/lib/purgeMedia';
import { useLiveReactions } from '@/src/lib/useLiveReactions';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildShareUrl } from '@/src/lib/shareUrl';
import { useFeedHides } from '@/src/lib/feedHides';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Music2,
  Plus,
  RotateCcw,
  Loader2,
  Play,
  Pause,
  Film,
  Flag,
  Search,
  X,
  MoreHorizontal,
  EyeOff,
  UserX,
  SlidersHorizontal,
  Subtitles,
  Link2,
  RefreshCw,
  Bell,
  Users,
  Flame,
} from 'lucide-react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import { FIREBASE_PLAN_MODE } from '@/src/lib/firebasePlan';
import { useAuth } from '@/src/contexts/AuthContext';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';
import { useToast } from '@/src/contexts/ToastContext';
import type { AdCampaign, BanaReel, DiscoveryCategory, ReactionType } from '@/src/types/bana';
import { AppShell } from '@/src/components/layout/AppShell';
import { Avatar } from '@/src/components/common/Avatar';
import { BanaLogo } from '@/src/components/common/BanaLogo';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { ReelUploadModal } from '@/src/components/reels/ReelUploadModal';
import { ReelCommentsPanel } from '@/src/components/reels/ReelCommentsPanel';
import { useLiveCommentCount } from '@/src/lib/commentLive';
import { ReportDialog } from '@/src/components/common/ReportDialog';
import { useVideoWatchTracker } from '@/src/lib/useVideoWatchTracker';
import { getSeenKeys, rankReelsWithDistribution, recordVideoFeedback, type ReelDistribution } from '@/src/lib/videoDistribution';
import { ReactionPickerButton } from '@/src/components/feed/ReactionBar';
import { ShareToMessengerModal } from '@/src/components/feed/ShareToMessengerModal';
import { SponsoredAdCard } from '@/src/components/ads/SponsoredAdCard';
import { fetchEligibleAdsForPlacement } from '@/src/lib/ads';
import { recordQualifiedView } from '@/src/lib/monetization';
import { formatCompactNumber } from '@/src/lib/mediaUtils';
import {
  detectNetworkSavingMode,
  formatDurationClock,
  rankReelsForDiscovery,
  type ReelFeedTab,
} from '@/src/lib/videoUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { pickReelFit } from '@/src/lib/reelFit';

const FEED_TABS: { id: ReelFeedTab; label: string }[] = [
  { id: 'recommended', label: 'For You' },
  { id: 'following', label: 'Following' },
  { id: 'trending', label: 'Trending' },
  { id: 'new', label: 'New' },
  { id: 'Entertainment', label: 'Entertainment' },
  { id: 'Technology', label: 'Technology' },
  { id: 'Education', label: 'Education' },
  { id: 'Gaming', label: 'Gaming' },
  { id: 'Lifestyle', label: 'Lifestyle' },
];

function ReelSlide({
  reel,
  index,
  activeIndex,
  isActive,
  muted,
  preloadMode,
  isFollowingCreator,
  onToggleMute,
  onToggleFollow,
  onOpenComments,
  onOpenShare,
  onNotInterested,
  onHideCreator,
  onResetRecommendations,
  onTagClick,
  onBoostCategory,
  onModeChange,
}: {
  reel: BanaReel;
  index: number;
  activeIndex: number;
  isActive: boolean;
  muted: boolean;
  preloadMode: 'auto' | 'saver';
  isFollowingCreator: boolean;
  onToggleMute: () => void;
  onToggleFollow: (authorId: string, currentlyFollowing: boolean) => Promise<void>;
  onOpenComments: (reel: BanaReel) => void;
  onOpenShare: (reel: BanaReel) => void;
  onNotInterested: (reel: BanaReel) => void;
  onHideCreator: (authorId: string, authorUsername: string) => void;
  onResetRecommendations: () => void;
  onTagClick: (tag: string) => void;
  onBoostCategory: (cat?: DiscoveryCategory, delta?: number) => void;
  onModeChange: (mode: 'auto' | 'saver') => void;
}) {
  const { firebaseUser, openAuthModal, profile: viewerProfile } = useAuth();
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [userReaction, setUserReaction] = useState<ReactionType | null>(null);
  const [saved, setSaved] = useState(false);
  const [storedLikes, setLikesCount] = useState(reel.likesCount || 0);
  const [buffering, setBuffering] = useState(true);
  const [slowNetworkHint, setSlowNetworkHint] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(reel.durationSeconds || 0);
  const [heartPop, setHeartPop] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const likeBusyRef = useRef(false);
  const saveBusyRef = useRef(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!menuOpen) setConfirmDelete(false);
  }, [menuOpen]);
  const [captionsEnabled, setCaptionsEnabled] = useState(Boolean(reel.captionsVttUrl));
  // Fit strategy: automatic from real video size vs. the reel box, with a manual Fill/Fit override.
  const [fitOverride, setFitOverride] = useState<'cover' | 'contain' | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number } | null>(null);
  const [selectedSrcUrl, setSelectedSrcUrl] = useState(reel.videoUrl);

  const lastTapRef = useRef(0);
  const viewedRef = useRef(false);
  const singleTapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedSrcUrl(reel.videoUrl);
    setFitOverride(null);
    setNaturalSize(null);
    setCaptionsEnabled(Boolean(reel.captionsVttUrl));
  }, [reel.id, reel.videoUrl, reel.aspectRatio, reel.captionsVttUrl]);

  useEffect(() => {
    setLikesCount(reel.likesCount || 0);
  }, [reel.likesCount]);

  // Real-time counters: while a reel is on screen, follow its document so likes / comments / shares / saves
  // change live without refreshing. (No fake numbers: these are the values stored on the reel.)
  const [liveCounts, setLiveCounts] = useState<{ comments: number; shares: number; saves: number } | null>(null);
  const lastLikeAtRef = useRef(0);
  // Real comment count (the stored counter is not maintained on the Spark plan).
  const shownComments = useLiveCommentCount(reel.id, liveCounts?.comments ?? reel.commentsCount, liveCounts?.comments, isActive);
  const liveReactions = useLiveReactions(reel.id, isActive);
  const viewsShown = useReelViews(reel.id, reel.viewsCount, isActive);
  const likesCount = liveReactions?.total ?? storedLikes;
  useEffect(() => {
    setLiveCounts(null);
    if (!isActive) return;
    const unsub = onSnapshot(
      doc(db, 'reels', reel.id),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        setLiveCounts({
          comments: Math.max(0, Number(d.commentsCount) || 0),
          shares: Math.max(0, Number(d.sharesCount) || 0),
          saves: Math.max(0, Number(d.savesCount) || 0),
        });
        // Don't let a slightly older server number undo the viewer's own just-tapped like.
        if (!likeBusyRef.current && Date.now() - lastLikeAtRef.current > 4000) {
          setLikesCount(Math.max(0, Number(d.likesCount) || 0));
        }
      },
      () => {
        /* offline / denied: keep the numbers we already have */
      }
    );
    return unsub;
  }, [reel.id, isActive]);

  // "Use this audio": a reel made with someone else's audio plays that audio (the reel's own sound is muted),
  // kept in step with the video: play / pause / seek / loop.
  const sharedAudioRef = useRef<HTMLAudioElement | null>(null);
  const usesSharedAudio = Boolean(reel.audioSourceUrl);
  useEffect(() => {
    if (!usesSharedAudio) return;
    const v = videoRef.current;
    const a = sharedAudioRef.current;
    if (!v || !a) return;
    const sync = () => {
      if (Math.abs(a.currentTime - v.currentTime) > 0.3) {
        try {
          a.currentTime = v.currentTime;
        } catch {
          /* not seekable yet */
        }
      }
    };
    const play = () => {
      sync();
      a.play().catch(() => {});
    };
    const pause = () => a.pause();
    v.addEventListener('playing', play);
    v.addEventListener('play', play);
    v.addEventListener('pause', pause);
    v.addEventListener('waiting', pause);
    v.addEventListener('seeked', sync);
    v.addEventListener('timeupdate', sync);
    if (!v.paused) play();
    return () => {
      v.removeEventListener('playing', play);
      v.removeEventListener('play', play);
      v.removeEventListener('pause', pause);
      v.removeEventListener('waiting', pause);
      v.removeEventListener('seeked', sync);
      v.removeEventListener('timeupdate', sync);
      a.pause();
    };
  }, [usesSharedAudio, reel.audioSourceUrl, selectedSrcUrl]);
  useEffect(() => {
    if (sharedAudioRef.current) sharedAudioRef.current.muted = muted;
  }, [muted, usesSharedAudio]);

  // Trim chosen in the Reel editor: play only that range and loop inside it.
  const trimStart = Number(reel.trimStartSeconds ?? 0);
  const trimEnd = Number(reel.trimEndSeconds ?? 0);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !(trimEnd > trimStart)) return;
    const onMeta = () => {
      if (v.currentTime < trimStart) v.currentTime = trimStart;
    };
    const onTime = () => {
      if (v.currentTime >= trimEnd - 0.05 || v.currentTime < trimStart - 0.2) v.currentTime = trimStart;
    };
    v.addEventListener('loadedmetadata', onMeta);
    v.addEventListener('timeupdate', onTime);
    onMeta();
    return () => {
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('timeupdate', onTime);
    };
  }, [trimStart, trimEnd, selectedSrcUrl]);

  // Track the reel box size so the fit strategy adapts to any phone, rotation, fullscreen or desktop column.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      setBoxSize((prev) =>
        prev && Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1 ? prev : { w: r.width, h: r.height }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Apply the chosen playback speed (also after the source changes) and reset it per reel.
  useEffect(() => {
    setPlaybackRate(1);
  }, [reel.id]);
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, selectedSrcUrl]);

  useEffect(() => {
    if (!firebaseUser) {
      setUserReaction(null);
      setSaved(false);
      return;
    }
    getDoc(doc(db, 'postLikes', `${reel.id}_${firebaseUser.uid}`))
      .then((s) => setUserReaction(s.exists() ? ((s.data().reactionType as ReactionType) || 'like') : null))
      .catch(() => {});
    getDoc(doc(db, 'savedPosts', `${reel.id}_${firebaseUser.uid}`))
      .then((s) => setSaved(s.exists()))
      .catch(() => {});
  }, [reel.id, firebaseUser]);

  // Preload strategy: release buffers on distant slides and conserve Spark bandwidth
  const distance = Math.abs(index - activeIndex);
  const computedPreload: 'auto' | 'metadata' | 'none' =
    distance > 1
      ? 'none'
      : preloadMode === 'saver'
      ? index === activeIndex
        ? 'metadata'
        : 'none'
      : FIREBASE_PLAN_MODE === 'spark'
      ? index === activeIndex
        ? 'auto'
        : 'metadata'
      : index === activeIndex || index === activeIndex + 1
      ? 'auto'
      : 'metadata';

  // Active playback lifecycle
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (isActive) {
      setIsPaused(false);
      video.play().catch(() => {
        if (video.muted) return setIsPaused(true);
        video.muted = true;
        onToggleMute();
        video.play().catch(() => setIsPaused(true));
      });
      if (!viewedRef.current && firebaseUser) {
        viewedRef.current = true;
        onBoostCategory(reel.category, 1);
      }
    } else {
      video.pause();
      setMenuOpen(false);
    }
  }, [isActive, reel.id, reel.category, firebaseUser, onBoostCategory]);

  // Qualified creator view tracking (>= 5s continuous active playback)
  useEffect(() => {
    if (!isActive || isPaused) return;
    const timer = window.setTimeout(() => {
      recordQualifiedView('reel', reel.id, 5).catch(() => {});
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [isActive, isPaused, reel.id]);

  // Smart distribution analytics: real playback time → one rule-validated event per viewer/day (see videoDistribution.ts)
  useVideoWatchTracker({
    video: { type: 'reel', id: reel.id, authorId: reel.authorId, createdAt: reel.createdAt },
    videoRef,
    isActive,
    fallbackDurationSec: reel.durationSeconds,
  });

  // Pause when browser tab goes to background
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && videoRef.current) {
        videoRef.current.pause();
      } else if (!document.hidden && isActive && !isPaused && videoRef.current) {
        videoRef.current.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [isActive, isPaused]);

  // Detect slow buffering (> 4 seconds on active slide)
  useEffect(() => {
    if (!isActive || !buffering || videoError || isPaused) {
      setSlowNetworkHint(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowNetworkHint(true), 4000);
    return () => window.clearTimeout(timer);
  }, [isActive, buffering, videoError, isPaused]);

  const handleReaction = async (reaction: ReactionType, forceSet = false) => {
    if (!firebaseUser) return openAuthModal('Sign in to react to this Reel.');
    if (forceSet && userReaction) return;
    // Prevent duplicate writes / double counting from rapid taps while a write is in flight.
    if (likeBusyRef.current) return;
    likeBusyRef.current = true;
    lastLikeAtRef.current = Date.now();
    const isRemoving = !forceSet && userReaction === reaction;
    const nextReaction = isRemoving ? null : reaction;
    const prevReaction = userReaction;
    const prevCount = likesCount;

    setUserReaction(nextReaction);
    setLikesCount((c) => {
      if (!prevReaction && nextReaction) return c + 1;
      if (prevReaction && !nextReaction) return Math.max(0, c - 1);
      return c;
    });

    const likeRef = doc(db, 'postLikes', `${reel.id}_${firebaseUser.uid}`);
    try {
      if (nextReaction) {
        await setDoc(likeRef, {
          userId: firebaseUser.uid,
          targetType: 'reel',
          targetId: reel.id,
          reactionType: nextReaction,
          createdAt: serverTimestamp(),
        });
        if (!prevReaction) onBoostCategory(reel.category, 2);
      } else {
        await deleteDoc(likeRef);
      }
    } catch {
      // Roll back optimistic UI so counters never show a state the backend rejected.
      setUserReaction(prevReaction);
      setLikesCount(prevCount);
      toast.error('Could not update your reaction. Please try again.');
    } finally {
      likeBusyRef.current = false;
    }
  };

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setIsPaused(false);
      setTapFeedback('play');
    } else {
      v.pause();
      setIsPaused(true);
      setTapFeedback('pause');
    }
    window.setTimeout(() => setTapFeedback(null), 550);
  };

  const handleVideoTap = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      setHeartPop(true);
      window.setTimeout(() => setHeartPop(false), 650);
      handleReaction('love', true);
    } else {
      singleTapTimerRef.current = window.setTimeout(() => {
        togglePlayPause();
        singleTapTimerRef.current = null;
      }, 220);
    }
    lastTapRef.current = now;
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    const v = videoRef.current;
    if (!v || !duration) return;
    const nextTime = (val / 100) * duration;
    v.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const switchQualitySource = (url: string, label: string) => {
    const v = videoRef.current;
    const resumeAt = v?.currentTime || 0;
    const wasPlaying = v ? !v.paused : true;
    setSelectedSrcUrl(url);
    setMenuOpen(false);
    toast.info(`Switched video source to ${label}`);
    window.setTimeout(() => {
      const nextEl = videoRef.current;
      if (!nextEl) return;
      nextEl.currentTime = resumeAt;
      if (wasPlaying) nextEl.play().catch(() => {});
    }, 120);
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const retryPlayback = () => {
    setVideoError(false);
    setSlowNetworkHint(false);
    setBuffering(true);
    if (videoRef.current) {
      videoRef.current.load();
      videoRef.current.play().catch(() => {});
    }
  };

  const autoFit = pickReelFit(naturalSize, boxSize, reel.aspectRatio);
  const fitMode = fitOverride ?? autoFit;
  const fullCaption = [reel.caption, reel.description].filter(Boolean).join(' — ');
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const availableVariants = reel.qualityVariants || [];

  return (
    <div
      ref={containerRef}
      data-reel-id={reel.id}
      className="relative h-full w-full snap-start snap-always overflow-hidden bg-black shrink-0 select-none"
    >
      {/* Blurred thumbnail backdrop so letter-boxed (contain) videos never show dead black bars */}
      {fitMode === 'contain' && reel.thumbnailUrl && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-cover bg-center scale-125 blur-2xl opacity-45"
          style={{ backgroundImage: `url(${reel.thumbnailUrl})` }}
        />
      )}
      {usesSharedAudio && <audio ref={sharedAudioRef} src={reel.audioSourceUrl} preload="auto" className="hidden" />}
      <video
        ref={videoRef}
        src={selectedSrcUrl}
        poster={reel.thumbnailUrl || undefined}
        loop
        muted={muted || usesSharedAudio}
        playsInline
        preload={computedPreload}
        crossOrigin="anonymous"
        onClick={handleVideoTap}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          const { videoWidth: vw, videoHeight: vh } = e.currentTarget;
          if (vw > 0 && vh > 0) setNaturalSize({ w: vw, h: vh });
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => {
          setBuffering(false);
          setSlowNetworkHint(false);
          setVideoError(false);
          setIsPaused(false);
        }}
        onCanPlay={() => setBuffering(false)}
        onError={() => {
          if (reel.backupVideoUrl && selectedSrcUrl !== reel.backupVideoUrl) {
            setSelectedSrcUrl(reel.backupVideoUrl);
            toast.info('Switched to verified Secondary Backup stream.');
            return;
          }
          setBuffering(false);
          setVideoError(true);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime || 0);
          if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
        }}
        className={`relative block w-full h-full cursor-pointer ${
          fitMode === 'contain' ? 'object-contain' : 'object-cover'
        }`}
      >
        {reel.captionsVttUrl && captionsEnabled && (
          <track kind="captions" src={reel.captionsVttUrl} srcLang="en" label="English" default />
        )}
      </video>

      {/* Buffering & Slow Network Indicator */}
      {buffering && !videoError && !isPaused && isActive && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Loader2 className="w-9 h-9 text-white/85 animate-spin" />
          {slowNetworkHint && (
            <span className="px-3 py-1 rounded-full bg-black/65 text-[11px] text-white/90">
              Slow connection · Buffering video...
            </span>
          )}
        </div>
      )}

      {/* Tap Play/Pause Indicator */}
      {(tapFeedback || (isPaused && isActive && !videoError)) && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="h-14 w-14 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center">
            {tapFeedback === 'pause' || isPaused ? (
              <Play className="w-7 h-7 fill-current ml-0.5" />
            ) : (
              <Pause className="w-7 h-7 fill-current" />
            )}
          </div>
        </div>
      )}

      {/* Playback Error + Retry */}
      {videoError && (
        <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-3 text-white p-6 text-center z-20">
          <p className="text-sm font-medium">Video playback stalled or failed to load.</p>
          <p className="text-xs text-white/70">Check your connection and retry loading this stream.</p>
          <button
            type="button"
            onClick={retryPlayback}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black text-xs font-semibold min-h-[44px]"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry Playback
          </button>
        </div>
      )}

      {/* Double-tap heart burst */}
      {heartPop && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
          <Heart className="w-20 h-20 text-rose-500 fill-rose-500 animate-ping" />
        </div>
      )}

      {/* Quick controls: sit just below the BANA header + tabs so they never collide with them */}
      <div
        className="absolute right-3 z-20 flex items-center gap-2"
        style={{ top: 'calc(6.5rem + env(safe-area-inset-top, 0px))' }}
      >
        {reel.captionsVttUrl && (
          <button
            type="button"
            onClick={() => setCaptionsEnabled((v) => !v)}
            aria-label={captionsEnabled ? 'Disable captions' : 'Enable captions'}
            title={captionsEnabled ? 'Captions On' : 'Captions Off'}
            className={`h-10 w-10 rounded-full backdrop-blur-sm flex items-center justify-center transition-colors ${
              captionsEnabled ? 'bg-brand-solid text-white' : 'bg-black/40 text-white'
            }`}
          >
            <Subtitles className="w-4 h-4" />
          </button>
        )}
        {(autoFit === 'contain' || fitOverride) && (
          <button
            type="button"
            onClick={() => setFitOverride(fitMode === 'contain' ? 'cover' : 'contain')}
            aria-label="Toggle video fit"
            title={fitMode === 'contain' ? 'Fill screen' : 'Fit video'}
            className="h-10 px-3 rounded-full bg-black/40 backdrop-blur-sm text-white text-[11px] font-semibold"
          >
            {fitMode === 'contain' ? 'Fill' : 'Fit'}
          </button>
        )}
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute' : 'Mute'}
          className="h-10 w-10 rounded-full bg-black/40 backdrop-blur-sm text-white flex items-center justify-center"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label="Toggle fullscreen"
          className="h-10 w-10 rounded-full bg-black/40 backdrop-blur-sm text-white flex items-center justify-center"
        >
          {document.fullscreenElement ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Right Action Toolbar — order: Creator → Like → Comment → Share → Save → More (44px+ touch targets) */}
      <div className="absolute right-2 bottom-8 z-20 flex flex-col items-center gap-2.5 text-white">
        {/* 1. Creator profile picture + quick follow */}
        <div className="relative mb-2">
          <Link
            to={`/profile/${reel.authorUsername}`}
            aria-label={`Open ${reel.authorUsername} profile`}
            className="block rounded-full ring-2 ring-white shadow-lg"
          >
            <Avatar src={reel.authorAvatar} name={reel.authorName} size="md" />
          </Link>
          {firebaseUser?.uid !== reel.authorId && !isFollowingCreator && (
            <button
              type="button"
              onClick={() => onToggleFollow(reel.authorId, false)}
              aria-label={`Follow ${reel.authorUsername}`}
              className="absolute -bottom-2 left-1/2 -translate-x-1/2 h-6 w-6 rounded-full bg-brand-solid text-white flex items-center justify-center shadow ring-2 ring-black/60"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 2. Like — a heart: tap to like, tap again to unlike (double-tap on the video also likes) */}
        <button
          type="button"
          onClick={() => handleReaction(userReaction ?? 'love')}
          aria-label={userReaction ? 'Unlike' : 'Like'}
          aria-pressed={Boolean(userReaction)}
          className="flex flex-col items-center gap-0.5 min-w-[48px]"
        >
          <span className="h-11 w-11 flex items-center justify-center active:scale-90 transition drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
            <Heart
              key={userReaction ? 'liked' : 'idle'}
              className={`w-7 h-7 ${userReaction ? 'fill-danger-fg text-danger-fg bana-react-bounce' : 'text-white'}`}
            />
          </span>
          <span className="text-[12px] font-semibold tabular-nums drop-shadow">{formatCompactNumber(likesCount)}</span>
        </button>

        {/* 3. Comment — opens the existing full comments panel */}
        <button
          type="button"
          onClick={() => onOpenComments(reel)}
          aria-label="Open comments"
          className="flex flex-col items-center gap-0.5 min-w-[48px]"
        >
          <span className="h-11 w-11 flex items-center justify-center active:scale-90 transition drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
            <MessageCircle className="w-7 h-7" />
          </span>
          <span className="text-[12px] font-semibold tabular-nums drop-shadow">
            {formatCompactNumber(shownComments)}
          </span>
        </button>

        {/* 4. Share — existing Share-to-Messenger flow */}
        <button
          type="button"
          onClick={() => onOpenShare(reel)}
          aria-label="Share reel"
          className="flex flex-col items-center gap-0.5 min-w-[48px]"
        >
          <span className="h-11 w-11 flex items-center justify-center active:scale-90 transition drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
            <Share2 className="w-7 h-7" />
          </span>
          <span className="text-[12px] font-semibold tabular-nums drop-shadow">
            {formatCompactNumber(liveCounts?.shares ?? reel.sharesCount ?? 0)}
          </span>
        </button>

        {/* 5. Save + More — existing save logic and options menu */}
        <button
          type="button"
          onClick={async () => {
            if (!firebaseUser) return openAuthModal('Sign in to save Reels.');
            if (saveBusyRef.current) return;
            saveBusyRef.current = true;
            const prev = saved;
            const next = !prev;
            setSaved(next);
            const saveId = `${reel.id}_${firebaseUser.uid}`;
            const postSaveRef = doc(db, 'savedPosts', saveId);
            const vidSaveRef = doc(db, 'savedVideos', saveId);
            try {
              if (next) {
                const payload = {
                  userId: firebaseUser.uid,
                  postId: reel.id,
                  targetType: 'reel',
                  createdAt: serverTimestamp(),
                };
                await Promise.all([setDoc(postSaveRef, payload), setDoc(vidSaveRef, payload)]);
                onBoostCategory(reel.category, 2);
                toast.success('Reel saved to your library.');
              } else {
                await Promise.all([deleteDoc(postSaveRef), deleteDoc(vidSaveRef)]);
                toast.info('Removed Reel from Saved.');
              }
            } catch {
              setSaved(prev);
              toast.error('Could not update Saved. Please try again.');
            } finally {
              saveBusyRef.current = false;
            }
          }}
          aria-label={saved ? 'Remove from saved' : 'Save reel'}
          className="flex flex-col items-center gap-0.5 min-w-[48px]"
        >
          <span
            className={`h-11 w-11 flex items-center justify-center active:scale-90 transition drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)] ${
              saved ? 'text-brand' : 'text-white'
            }`}
          >
            <Bookmark className={`w-7 h-7 ${saved ? 'fill-current' : ''}`} />
          </span>
          <span className="text-[12px] font-semibold tabular-nums drop-shadow">{formatCompactNumber(liveCounts?.saves ?? reel.savesCount ?? 0)}</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="More options"
            className="h-11 w-11 flex items-center justify-center active:scale-90 transition drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]"
          >
            <MoreHorizontal className="w-7 h-7" />
          </button>

          {menuOpen && (
            <div className="absolute right-12 bottom-0 w-64 max-h-[60dvh] overflow-y-auto rounded-2xl border border-neutral-800 bg-neutral-950/95 backdrop-blur-md text-white shadow-2xl p-2 space-y-1 text-xs z-30">
              {/* Quality / Source Selector */}
              <div className="px-2.5 py-1.5 border-b border-white/10 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-white/60">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <SlidersHorizontal className="w-3 h-3" /> Video Source
                  </span>
                  <button
                    type="button"
                    onClick={() => onModeChange(preloadMode === 'auto' ? 'saver' : 'auto')}
                    className="text-[10px] text-brand font-semibold hover:underline"
                  >
                    Preload: {preloadMode === 'saver' ? 'Data Saver' : 'Auto'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => switchQualitySource(reel.videoUrl, 'Primary')}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                      selectedSrcUrl === reel.videoUrl
                        ? 'bg-brand-solid text-white'
                        : 'bg-white/10 text-white/80 hover:bg-white/15'
                    }`}
                  >
                    Primary ({reel.storageProvider || 'R2'})
                  </button>
                  {reel.backupVideoUrl && (
                    <button
                      type="button"
                      onClick={() => switchQualitySource(reel.backupVideoUrl!, 'Backup Mirror')}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                        selectedSrcUrl === reel.backupVideoUrl
                          ? 'bg-brand-solid text-white'
                          : 'bg-white/10 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      Backup ({reel.backupProvider || 'B2'})
                    </button>
                  )}
                  {availableVariants.map((v) => (
                    <button
                      key={v.label}
                      type="button"
                      onClick={() => switchQualitySource(v.url, v.label)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                        selectedSrcUrl === v.url
                          ? 'bg-brand-solid text-white'
                          : 'bg-white/10 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                {availableVariants.length === 0 && !reel.hlsManifestUrl && (
                  <p className="text-[10px] text-white/45 leading-snug">
                    Progressive MP4/WebM streaming with HTTP Range support. Multi-bitrate HLS presets appear only when optional external transcoding is enabled.
                  </p>
                )}
              </div>

              <div className="px-2.5 py-1.5 border-b border-white/10 space-y-1.5">
                <span className="text-[11px] font-semibold text-white/60">Playback speed</span>
                <div className="flex flex-wrap gap-1">
                  {[0.5, 1, 1.25, 1.5, 2].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setPlaybackRate(r)}
                      aria-pressed={playbackRate === r}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium ${
                        playbackRate === r ? 'bg-brand-solid text-white' : 'bg-white/10 text-white/80 hover:bg-white/15'
                      }`}
                    >
                      {r === 1 ? 'Normal' : `${r}x`}
                    </button>
                  ))}
                </div>
              </div>

              {firebaseUser?.uid === reel.authorId && (
                <>
                  <a href={`${import.meta.env.BASE_URL}profile/${viewerProfile?.username || reel.authorUsername}?editReel=${reel.id}`} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left">
                    Edit Reel
                  </a>
                  <button
                    type="button"
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-rose-400"
                    onClick={async () => {
                      if (!confirmDelete) return setConfirmDelete(true);
                      try {
                        await purgeMedia('reels', reel.id);
      await deleteDoc(doc(db, 'reels', reel.id));
                        window.location.assign(`${import.meta.env.BASE_URL}profile/${reel.authorUsername}`);
                      } catch {
                        setConfirmDelete(false);
                        toast.error('Could not delete this Reel. Please try again.');
                      }
                    }}
                  >
                    {confirmDelete ? 'Tap again to delete permanently' : 'Delete Reel'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  const link = buildShareUrl(window.location.origin, import.meta.env.BASE_URL, `/reels?reel=${encodeURIComponent(reel.id)}`);
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard
                      .writeText(link)
                      .then(() => toast.success('Reel link copied.'))
                      .catch(() => toast.error('Could not copy the link. Copy it from the address bar.'));
                  } else {
                    toast.error('Copying is not supported in this browser.');
                  }
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left"
              >
                <Link2 className="w-3.5 h-3.5 text-white/70" /> Copy Reel Link
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNotInterested(reel);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left"
              >
                <EyeOff className="w-3.5 h-3.5 text-white/70" /> Not interested in this video
              </button>

              {firebaseUser?.uid !== reel.authorId && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onHideCreator(reel.authorId, reel.authorUsername);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left"
                >
                  <UserX className="w-3.5 h-3.5 text-white/70" /> Hide @{reel.authorUsername}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (!firebaseUser) return openAuthModal('Sign in to report this Reel.');
                  setReportOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-amber-300"
              >
                <Flag className="w-3.5 h-3.5" /> Report video
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onResetRecommendations();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/10 text-left text-white/70 border-t border-white/10 mt-1 pt-2"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Reset Reel preferences
              </button>
            </div>
          )}
        </div>
      </div>

      <ReportDialog
        open={reportOpen}
        targetType="reel"
        targetId={reel.id}
        title="Report Reel"
        context={{ reelAuthorId: reel.authorId }}
        onClose={() => setReportOpen(false)}
        video={{ type: 'reel', id: reel.id, authorId: reel.authorId, createdAt: reel.createdAt }}
      />

      {/* Bottom-left creator info: avatar · name · badge · Follow → caption → hashtags → audio. Seek bar sits on the very bottom edge. */}
      <div className="absolute inset-x-0 bottom-0 z-10 pointer-events-none pt-28 pb-7 pl-3.5 pr-[68px] bg-gradient-to-t from-black/85 via-black/40 to-transparent text-white space-y-2">
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          <Link to={`/profile/${reel.authorUsername}`} className="shrink-0 rounded-full ring-1 ring-white/70" aria-label={`Open ${reel.authorUsername} profile`}>
            <Avatar src={reel.authorAvatar} name={reel.authorName} size="sm" />
          </Link>
          <Link to={`/profile/${reel.authorUsername}`} className="flex items-center gap-1 min-w-0 font-semibold text-sm drop-shadow">
            <span className="truncate">{reel.authorName}</span>
            <span className="text-xs text-white/75 font-normal truncate hidden min-[400px]:inline">@{reel.authorUsername}</span>
            <LiveVerifiedBadge uid={reel.authorId} size={14} />
          </Link>
          {firebaseUser?.uid !== reel.authorId && (
            <button
              type="button"
              onClick={() => onToggleFollow(reel.authorId, isFollowingCreator)}
              className={`shrink-0 h-8 px-3.5 rounded-full text-xs font-semibold transition-colors ${
                isFollowingCreator
                  ? 'border border-white/60 bg-white/10 text-white'
                  : 'bg-brand-solid hover:bg-brand-solid-hover text-white'
              }`}
            >
              {isFollowingCreator ? 'Following' : 'Follow'}
            </button>
          )}
        </div>

        {reel.title && <h3 className="text-sm font-bold leading-snug drop-shadow">{reel.title}</h3>}

        {fullCaption && (
          <div className={`pointer-events-auto text-[13px] leading-snug text-white/95 drop-shadow ${captionExpanded ? 'max-h-[30dvh] overflow-y-auto' : ''}`}>
            <p className={captionExpanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2 break-words'}>{fullCaption}</p>
            {fullCaption.length > 85 && (
              <button
                type="button"
                onClick={() => setCaptionExpanded((v) => !v)}
                className="text-xs font-semibold text-white/80 hover:text-white mt-0.5"
              >
                {captionExpanded ? 'Show less' : 'More'}
              </button>
            )}
          </div>
        )}

        {((reel.hashtags && reel.hashtags.length > 0) || reel.category) && (
          <div className="pointer-events-auto flex flex-wrap gap-x-2 gap-y-0.5">
            {(captionExpanded ? reel.hashtags || [] : (reel.hashtags || []).slice(0, 4)).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onTagClick(h)}
                className="text-[13px] text-blue-300 hover:underline font-semibold drop-shadow"
              >
                #{h}
              </button>
            ))}
            {reel.category && <span className="text-[11px] font-medium text-white/70 self-center">· {reel.category}</span>}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-[11px] text-white/85">
          <div className="flex items-center gap-1.5 min-w-0">
            <Link
              to={`/audio/${reel.audioId || reel.id}`}
              aria-label="Open this audio"
              className="pointer-events-auto flex items-center gap-1.5 min-w-0 hover:underline"
            >
              <Music2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {reel.soundName && reel.soundName !== 'Original Audio'
                  ? reel.soundName
                  : `Original Audio · ${reel.authorName}`}
              </span>
            </Link>
            <span className="shrink-0">·</span>
            <span className="font-mono tabular-nums shrink-0">{formatCompactNumber(viewsShown)} views</span>
          </div>
          <span className="font-mono tabular-nums shrink-0 text-[10px] text-white/75">
            {formatDurationClock(currentTime)} / {formatDurationClock(duration)}
          </span>
        </div>
      </div>

      {/* Scrubbable progress: thin visible track, 24px invisible touch area */}
      <div className="absolute inset-x-0 bottom-0 z-20 h-6">
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 pointer-events-none">
          <div className="h-full bg-brand-solid" style={{ width: `${progressPct}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={progressPct}
          onChange={handleSeek}
          aria-label="Seek video progress"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}

export function ReelsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedReelId = searchParams.get('reel');

  const { firebaseUser, profile, adminRole, settings, platformSettings, blockedUids, updateLocalSettings, openAuthModal, unreadNotifications } = useAuth();
  const toast = useToast();

  const [rawReels, setRawReels] = useState<BanaReel[]>([]);
  const [reelLimit, setReelLimit] = useState(15);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [preloadMode, setPreloadMode] = useState<'auto' | 'saver'>(() =>
    detectNetworkSavingMode() ? 'saver' : 'auto'
  );

  const [feedTab, setFeedTab] = useState<ReelFeedTab>('recommended');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Guest / local fallback discovery signals
  const [guestHiddenCreators, setGuestHiddenCreators] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('bana_hidden_creators') || '[]');
    } catch {
      return [];
    }
  });
  const [guestDismissed, setGuestDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('bana_dismissed_reels') || '[]');
    } catch {
      return [];
    }
  });
  const [guestWeights, setGuestWeights] = useState<Record<string, number>>({});

  const [uploadOpen, setUploadOpen] = useState(false);
  const [commentReel, setCommentReel] = useState<BanaReel | null>(null);
  const [shareReel, setShareReel] = useState<BanaReel | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);

  const feedHides = useFeedHides();
  const hiddenCreatorIds = firebaseUser ? feedHides.hiddenCreatorIds : guestHiddenCreators;
  const dismissedReelIds = firebaseUser ? feedHides.dismissedPostIds : guestDismissed;
  const interestWeights = settings?.interestWeights ?? guestWeights;
  const userInterests = settings?.interests ?? [];

  const fetchReels = useCallback(async () => {
    setLoading(true);
    try {
      const primaryQ = query(
        collection(db, 'reels'),
        where('status', '==', 'active'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(reelLimit)
      );
      const fallbackQ = query(
        collection(db, 'reels'),
        where('status', '==', 'active'),
        where('visibility', '==', 'public'),
        limit(reelLimit + 10)
      );
      let { items: loaded } = await getDocsWithIndexFallback<BanaReel>(
        primaryQ,
        fallbackQ,
        sortByCreatedAtDesc
      );
      loaded = loaded.slice(0, reelLimit);

      // If user opened a deep-linked ?reel=<id> not in the current window, fetch it directly
      if (requestedReelId && !loaded.some((r) => r.id === requestedReelId)) {
        const directSnap = await getDoc(doc(db, 'reels', requestedReelId)).catch(() => null);
        if (directSnap?.exists()) {
          loaded = [{ id: directSnap.id, ...(directSnap.data() as Omit<BanaReel, 'id'>) }, ...loaded];
        }
      }
      setRawReels(loaded);
    } catch (err) {
      logFirestoreError(err, OperationType.LIST, 'reels');
    } finally {
      setLoading(false);
    }
  }, [requestedReelId, reelLimit]);

  useEffect(() => {
    fetchReels();
  }, [fetchReels]);

  useEffect(() => {
    if (!firebaseUser) {
      setFollowingIds([]);
      return;
    }
    getDocs(query(collection(db, 'userFollows'), where('followerId', '==', firebaseUser.uid), limit(100)))
      .then((snap) => setFollowingIds(snap.docs.map((d) => String(d.data().followingId || ''))))
      .catch(() => {});
  }, [firebaseUser]);

  // Smart Video Distribution (null → legacy ranking: disabled by admin, signed out, or an error)
  const [distribution, setDistribution] = useState<ReelDistribution | null>(null);
  useEffect(() => {
    if (!firebaseUser || feedTab !== 'recommended' || rawReels.length === 0) {
      setDistribution(null);
      return;
    }
    let cancelled = false;
    rankReelsWithDistribution({
      reels: rawReels,
      viewer: {
        uid: firebaseUser.uid,
        following: new Set(followingIds),
        interests: userInterests,
        interestWeights,
        blockedAuthors: new Set(blockedUids),
        hiddenAuthors: new Set(hiddenCreatorIds),
        dismissed: new Set(dismissedReelIds),
        seen: getSeenKeys(),
      },
    })
      .then((d) => { if (!cancelled) setDistribution(d); })
      .catch(() => { if (!cancelled) setDistribution(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser?.uid, feedTab, rawReels, followingIds.length, blockedUids.length, hiddenCreatorIds.length, dismissedReelIds.length]);

  const rankedReels = useMemo(() => {
    if (distribution && feedTab === 'recommended' && !searchQuery) {
      const byId = new Map([...rawReels, ...distribution.extra].map((r) => [r.id, r]));
      const list = distribution.order.map((id) => byId.get(id)).filter((r): r is BanaReel => Boolean(r));
      if (requestedReelId && byId.has(requestedReelId) && !list.some((r) => r.id === requestedReelId)) list.unshift(byId.get(requestedReelId)!);
      if (list.length > 0) return list;
    }
    const filteredForBlocks = rawReels.filter((r) => !blockedUids.includes(r.authorId));
    const ordered = rankReelsForDiscovery(filteredForBlocks, {
      tab: feedTab,
      searchQuery,
      followingIds,
      hiddenCreatorIds,
      dismissedReelIds,
      interests: userInterests,
      interestWeights,
    });

    if (requestedReelId) {
      const idx = ordered.findIndex((r) => r.id === requestedReelId);
      if (idx > 0) {
        const copy = [...ordered];
        const [picked] = copy.splice(idx, 1);
        return [picked, ...copy];
      }
    }
    return ordered;
  }, [rawReels, distribution, blockedUids, feedTab, searchQuery, followingIds, hiddenCreatorIds, dismissedReelIds, userInterests, interestWeights, requestedReelId]);

  // Restore last active slide or jump to top when tab/search changes
  useEffect(() => {
    const container = feedRef.current;
    if (!container || rankedReels.length === 0) return;

    if (!requestedReelId && feedTab === 'recommended' && !searchQuery) {
      const savedId = localStorage.getItem('bana_last_reel_id');
      const foundIdx = savedId ? rankedReels.findIndex((r) => r.id === savedId) : 0;
      if (foundIdx > 0) {
        const el = container.querySelector(`[data-reel-id="${savedId}"]`);
        el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
        setActiveIndex(foundIdx);
        return;
      }
    }
    setActiveIndex(0);
    container.scrollTo({ top: 0 });
  }, [feedTab, searchQuery, requestedReelId, rankedReels.length]);

  // Track active slide via IntersectionObserver
  useEffect(() => {
    const container = feedRef.current;
    if (!container || rankedReels.length === 0) return;

    const slides = container.querySelectorAll('[data-reel-id]');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const id = entry.target.getAttribute('data-reel-id');
            const idx = rankedReels.findIndex((r) => r.id === id);
            if (idx >= 0) {
              setActiveIndex(idx);
              if (id) localStorage.setItem('bana_last_reel_id', id);
            }
          }
        });
      },
      { root: container, threshold: 0.65 }
    );

    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [rankedReels]);

  // Keyboard navigation on desktop (ArrowDown / ArrowUp / M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (uploadOpen) return;

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        const nextIdx = Math.min(rankedReels.length - 1, activeIndex + 1);
        const nextId = rankedReels[nextIdx]?.id;
        if (nextId) {
          feedRef.current?.querySelector(`[data-reel-id="${nextId}"]`)?.scrollIntoView({ behavior: 'smooth' });
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        const prevIdx = Math.max(0, activeIndex - 1);
        const prevId = rankedReels[prevIdx]?.id;
        if (prevId) {
          feedRef.current?.querySelector(`[data-reel-id="${prevId}"]`)?.scrollIntoView({ behavior: 'smooth' });
        }
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, rankedReels, uploadOpen]);

  const followBusyRef = useRef<Set<string>>(new Set());
  const handleToggleFollow = async (authorId: string, currentlyFollowing: boolean) => {
    if (!firebaseUser) return openAuthModal('Sign in to follow creators on BANA.');
    if (authorId === firebaseUser.uid) return;
    if (followBusyRef.current.has(authorId)) return;
    followBusyRef.current.add(authorId);
    const nextFollowing = !currentlyFollowing;
    setFollowingIds((prev) => (nextFollowing ? Array.from(new Set([...prev, authorId])) : prev.filter((id) => id !== authorId)));
    // Deterministic id => a user can never follow the same creator twice.
    const followRef = doc(db, 'userFollows', `${firebaseUser.uid}_${authorId}`);
    try {
      if (nextFollowing) {
        await setDoc(followRef, {
          followerId: firebaseUser.uid,
          followingId: authorId,
          createdAt: serverTimestamp(),
        });
        toast.success('Following creator.');
      } else {
        await deleteDoc(followRef);
        toast.info('Unfollowed creator.');
      }
    } catch {
      setFollowingIds((prev) => (currentlyFollowing ? Array.from(new Set([...prev, authorId])) : prev.filter((id) => id !== authorId)));
      toast.error('Could not update follow status. Please try again.');
    } finally {
      followBusyRef.current.delete(authorId);
    }
  };

  const handleBoostCategory = useCallback(
    (cat?: DiscoveryCategory, delta = 1) => {
      if (!cat) return;
      const next = {
        ...interestWeights,
        [cat]: Math.max(-10, Math.min(20, (interestWeights[cat] || 0) + delta)),
      };
      if (firebaseUser) {
        updateLocalSettings({ interestWeights: next }).catch(() => {});
      } else {
        setGuestWeights(next);
      }
    },
    [interestWeights, firebaseUser, updateLocalSettings]
  );

  const handleNotInterested = (reel: BanaReel) => {
    const next = Array.from(new Set([...dismissedReelIds, reel.id]));
    if (firebaseUser) {
      void feedHides.dismissPost(reel.id);
    } else {
      setGuestDismissed(next);
      localStorage.setItem('bana_dismissed_reels', JSON.stringify(next));
    }
    if (reel.category) handleBoostCategory(reel.category, -2);
    if (firebaseUser) void recordVideoFeedback(firebaseUser.uid, { type: 'reel', id: reel.id, authorId: reel.authorId, createdAt: reel.createdAt }, 'not_interested');
    toast.info('We will show fewer Reels like this.');
  };

  const handleHideCreator = (authorId: string, authorUsername: string) => {
    const next = Array.from(new Set([...hiddenCreatorIds, authorId]));
    if (firebaseUser) {
      void feedHides.hideCreator(authorId);
    } else {
      setGuestHiddenCreators(next);
      localStorage.setItem('bana_hidden_creators', JSON.stringify(next));
    }
    toast.info(`Hid Reels from @${authorUsername}.`);
  };

  const handleResetRecommendations = () => {
    if (firebaseUser) {
      updateLocalSettings({ interestWeights: {} }).catch(() => {});
      void feedHides.resetHides();
    } else {
      setGuestDismissed([]);
      setGuestHiddenCreators([]);
      setGuestWeights({});
      localStorage.removeItem('bana_dismissed_reels');
      localStorage.removeItem('bana_hidden_creators');
    }
    toast.success('Reels recommendations reset.');
  };

  const [reelsAd, setReelsAd] = useState<AdCampaign | null>(null);

  useEffect(() => {
    const isAdult = !profile?.isMinor && (!settings?.birthYear || new Date().getFullYear() - settings.birthYear >= 18);
    fetchEligibleAdsForPlacement('reels_feed', {
      isAdult,
      interests: userInterests,
      viewerUid: firebaseUser?.uid,
    })
      .then((ads) => setReelsAd(ads[0] || null))
      .catch(() => {});
  }, [firebaseUser?.uid, profile?.isMinor, settings?.birthYear, userInterests]);

  return (
    <AppShell fullBleed>
      <div className="relative h-[calc(100dvh-4rem)] lg:h-dvh bg-neutral-950 flex overflow-hidden">
        {/* Main Video Stage: mobile = full stage, desktop = centred 9:16 column (max 480px wide) */}
        <div className="relative flex-1 min-w-0 h-full flex items-center justify-center">
          <div className="bana-reel-column bg-black">
          {reelsAd && activeIndex > 0 && activeIndex % 4 === 3 && (
            <div className="absolute bottom-28 left-4 z-30 pointer-events-auto">
              <SponsoredAdCard
                campaign={reelsAd}
                placement="reels_feed"
                variant="reels"
                onDismiss={() => setReelsAd(null)}
              />
            </div>
          )}
          {/* BANA header (transparent overlay) + For You / Following / Trending tabs */}
          <div
            className="absolute inset-x-0 top-0 z-30 pointer-events-none bg-gradient-to-b from-black/70 via-black/30 to-transparent pb-6"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
          >
            <div className="pointer-events-auto flex items-center justify-between gap-2 px-3 h-12">
              <Link to="/discover" aria-label="BANA home" className="flex items-center gap-2 min-w-0">
                <BanaLogo compact />
                <span className="font-display font-extrabold text-xl tracking-tight text-white drop-shadow">BANA</span>
              </Link>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSearchOpen((s) => !s)}
                  aria-label="Search reels"
                  className="h-10 w-10 rounded-full bg-black/40 backdrop-blur-sm text-white flex items-center justify-center border border-white/15"
                >
                  {searchOpen ? <X className="w-[18px] h-[18px]" /> : <Search className="w-[18px] h-[18px]" />}
                </button>

                {firebaseUser ? (
                  <Link to="/notifications" aria-label="Notifications" className="relative h-10 w-10 rounded-full bg-black/40 backdrop-blur-sm text-white flex items-center justify-center border border-white/15">
                    <Bell className="w-[18px] h-[18px]" />
                    {unreadNotifications > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAuthModal('Sign in to view your notifications.')}
                    aria-label="Notifications"
                    className="h-10 w-10 rounded-full bg-black/40 backdrop-blur-sm text-white flex items-center justify-center border border-white/15"
                  >
                    <Bell className="w-[18px] h-[18px]" />
                  </button>
                )}

                {profile ? (
                  <Link to={`/profile/${profile.username}`} aria-label="My profile" className="rounded-full ring-2 ring-white/70 shrink-0">
                    <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" />
                  </Link>
                ) : (
                  <Link
                    to="/login"
                    className="h-9 px-3.5 rounded-full bg-brand-solid text-white text-xs font-semibold inline-flex items-center"
                  >
                    Sign in
                  </Link>
                )}

                {/* Mobile creates from the centre (+) of the bottom navigation; the upload pill is for tablet/desktop */}
                <button
                  type="button"
                  onClick={() => {
                    if (!firebaseUser) return openAuthModal('Sign in to upload a Reel to BANA.');
                    if (profile && profile.accountStatus !== 'active') {
                      toast.error(
                        profile.accountRestrictionNote ||
                          `Your account is currently ${profile.accountStatus}. Uploading Reels is disabled.`
                      );
                      return;
                    }
                    if (platformSettings.maintenanceMode && !adminRole) {
                      toast.error(platformSettings.maintenanceMessage || 'BANA is currently in maintenance mode.');
                      return;
                    }
                    setUploadOpen(true);
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-brand-solid hover:bg-brand-solid-hover text-white text-xs font-semibold shadow transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Upload
                </button>
              </div>
            </div>

            {searchOpen && (
              <div className="pointer-events-auto mx-3 mb-2 flex items-center gap-2 rounded-xl bg-black/75 backdrop-blur-md border border-white/20 px-3 py-1.5">
                <Search className="w-3.5 h-3.5 text-white/60 shrink-0" />
                <input
                  type="search"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search videos, #hashtags, sounds, creators..."
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-white/55 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      if (requestedReelId) setSearchParams({});
                    }}
                    className="text-[11px] text-white/70 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* Feed tabs: each id drives its own ranking in rankReelsForDiscovery (recommended / following / trending) */}
            <div
              role="tablist"
              aria-label="Reels feed"
              className="pointer-events-auto mx-3 grid grid-cols-3 gap-1 rounded-full bg-black/35 backdrop-blur-md p-1"
            >
              {FEED_TABS.slice(0, 3).map((t) => {
                const active = feedTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setFeedTab(t.id);
                      if (requestedReelId) setSearchParams({});
                    }}
                    className={`h-8 rounded-full text-[13px] font-semibold whitespace-nowrap transition-all duration-200 ${
                      active ? 'bg-brand-solid text-white shadow-md' : 'text-white/85 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      {t.id === 'recommended' ? (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      ) : t.id === 'following' ? (
                        <Users className="w-3.5 h-3.5" />
                      ) : (
                        <Flame className="w-3.5 h-3.5" />
                      )}
                      {t.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
            </div>
          ) : rankedReels.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-white space-y-3 p-6 pt-28">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-white/10 flex items-center justify-center">
                <Film className="w-7 h-7" />
              </div>
              <h2 className="font-display font-bold text-lg">
                {searchQuery || feedTab !== 'recommended'
                  ? 'No matching Reels found'
                  : 'No Reels published yet'}
              </h2>
              <p className="text-xs text-white/70">
                {feedTab === 'following'
                  ? 'Follow creators to populate your Following Reels feed, or switch back to For You.'
                  : searchQuery
                  ? `No active Reels matched "${searchQuery}".`
                  : 'Upload a vertical video (MP4/WebM) to Firebase Storage to start the BANA Reels stream.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {(searchQuery || feedTab !== 'recommended') && (
                  <button
                    type="button"
                    onClick={() => {
                      setFeedTab('recommended');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 rounded-xl border border-white/25 text-white text-xs font-semibold hover:bg-white/10"
                  >
                    View For You
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (firebaseUser ? setUploadOpen(true) : openAuthModal('Sign in to upload a Reel.'))}
                  className="px-4 py-2 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-xs font-semibold transition-colors"
                >
                  Upload Reel
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={feedRef}
              className="w-full h-full overflow-y-scroll snap-y snap-mandatory overscroll-contain no-scrollbar"
            >
              {rankedReels.map((reel, idx) => (
                <ReelSlide
                  key={reel.id}
                  reel={reel}
                  index={idx}
                  activeIndex={activeIndex}
                  isActive={idx === activeIndex}
                  muted={muted}
                  preloadMode={preloadMode}
                  isFollowingCreator={followingIds.includes(reel.authorId)}
                  onToggleMute={() => setMuted((m) => !m)}
                  onToggleFollow={handleToggleFollow}
                  onOpenComments={(r) => setCommentReel(r)}
                  onOpenShare={(r) => setShareReel(r)}
                  onNotInterested={handleNotInterested}
                  onHideCreator={handleHideCreator}
                  onResetRecommendations={handleResetRecommendations}
                  onTagClick={(tag) => {
                    setSearchOpen(true);
                    setSearchQuery(tag);
                  }}
                  onBoostCategory={handleBoostCategory}
                  onModeChange={(m) => {
                    setPreloadMode(m);
                    toast.info(m === 'saver' ? 'Data Saver preloading enabled.' : 'Auto preloading enabled.');
                  }}
                />
              ))}
              {rawReels.length >= reelLimit && (
                <div className="snap-center py-8 flex flex-col items-center justify-center gap-2 text-white">
                  <p className="text-xs text-white/70">Loaded {rawReels.length} Reels</p>
                  <button
                    type="button"
                    onClick={() => setReelLimit((prev) => prev + 15)}
                    className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors"
                  >
                    Load More Reels
                  </button>
                </div>
              )}
            </div>
          )}
          </div>
        </div>

        {/* Desktop Side Panel / Mobile Bottom Sheet Comments */}
        <ReelCommentsPanel reel={commentReel} onClose={() => setCommentReel(null)} />
      </div>

      <ReelUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={fetchReels}
      />

      <ShareToMessengerModal
        isOpen={Boolean(shareReel)}
        payload={
          shareReel
            ? {
                targetType: 'reel',
                targetId: shareReel.id,
                authorId: shareReel.authorId,
                authorName: shareReel.authorName,
                authorUsername: shareReel.authorUsername,
                content: shareReel.title || shareReel.caption || 'Watch this Reel on BANA',
                mediaUrl: shareReel.thumbnailUrl || shareReel.videoUrl,
              }
            : null
        }
        onClose={() => setShareReel(null)}
      />
    </AppShell>
  );
}
