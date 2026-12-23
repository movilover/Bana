import { useWithViews } from '@/src/lib/useWithViews';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Eye, Flame, Loader2, PlayCircle, Search, Sparkles, Video as VideoIcon, X } from 'lucide-react';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { Avatar } from '@/src/components/common/Avatar';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { useFeedHides } from '@/src/lib/feedHides';
import { getDocsWithIndexFallback, sortByCreatedAtDesc } from '@/src/lib/firestoreQuery';
import { formatCompactNumber } from '@/src/lib/mediaUtils';
import { formatDurationClock, rankReelsForDiscovery, type ReelFeedTab } from '@/src/lib/videoUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { DISCOVERY_CATEGORIES, type BanaReel, type DiscoveryCategory } from '@/src/types/bana';

const PAGE_SIZE = 60;
type Chip = 'all' | DiscoveryCategory;

function VideoCard({ video }: { video: BanaReel }) {
  return (
    <Link
      to={`/reels?reel=${video.id}`}
      className="group block rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-sm hover:shadow-md transition-shadow"
    >
      <div className="relative aspect-[4/5] bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
        {video.thumbnailUrl ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title || video.caption || 'Video thumbnail'}
            loading="lazy"
            className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <video
            src={`${video.videoUrl}#t=0.1`}
            preload="metadata"
            muted
            playsInline
            className="h-full w-full object-cover"
          />
        )}
        <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/20">
          <PlayCircle className="w-10 h-10 text-white drop-shadow" aria-hidden="true" />
        </span>
        {Number(video.durationSeconds) > 0 && (
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/70 text-white text-[11px] font-mono tabular-nums font-semibold">
            {formatDurationClock(video.durationSeconds)}
          </span>
        )}
      </div>
      <div className="p-2.5 space-y-1.5">
        <p className="text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 leading-snug line-clamp-2 min-h-[2.4em]">
          {video.title || video.caption || 'Untitled video'}
        </p>
        <div className="flex items-center gap-1.5 min-w-0">
          <Avatar src={video.authorAvatar} name={video.authorName} size="xs" />
          <span className="text-[11px] text-neutral-500 truncate">{video.authorName}</span>
          <LiveVerifiedBadge uid={video.authorId} size={12} />
        </div>
        <div className="flex items-center gap-1 text-[11px] text-neutral-500">
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="font-mono tabular-nums">{formatCompactNumber(video.viewsCount || 0)}</span>
        </div>
      </div>
    </Link>
  );
}

function Section({
  icon,
  title,
  videos,
  seeAll,
  onSeeAll,
  expanded,
}: {
  icon: React.ReactNode;
  title: string;
  videos: BanaReel[];
  seeAll: boolean;
  onSeeAll: () => void;
  expanded: boolean;
}) {
  if (videos.length === 0) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-display font-bold text-base text-neutral-900 dark:text-neutral-100">
          {icon}
          {title}
        </h2>
        {seeAll && (
          <button type="button" onClick={onSeeAll} className="text-xs font-semibold text-brand hover:underline">
            {expanded ? 'Show less' : 'See All'}
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {videos.map((v) => (
          <VideoCard key={v.id} video={v} />
        ))}
      </div>
    </section>
  );
}

export function VideosPage() {
  const { firebaseUser, settings } = useAuth();
  const feedHides = useFeedHides();
  const [storedRaw, setRaw] = useState<BanaReel[]>([]);
  const raw = useWithViews(storedRaw);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [chip, setChip] = useState<Chip>('all');
  const [search, setSearch] = useState('');
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<{ trending: boolean; recommended: boolean }>({ trending: false, recommended: false });
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const primary = query(
        collection(db, 'reels'),
        where('status', '==', 'active'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(PAGE_SIZE)
      );
      const fallback = query(collection(db, 'reels'), where('status', '==', 'active'), where('visibility', '==', 'public'), limit(PAGE_SIZE + 10));
      const { items } = await getDocsWithIndexFallback<BanaReel>(primary, fallback, sortByCreatedAtDesc);
      if (mounted.current) setRaw(items.slice(0, PAGE_SIZE));
    } catch (err) {
      logFirestoreError(err, OperationType.LIST, 'reels');
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  useEffect(() => {
    if (!firebaseUser) {
      setFollowingIds([]);
      return;
    }
    getDocs(query(collection(db, 'userFollows'), where('followerId', '==', firebaseUser.uid), limit(100)))
      .then((snap) => setFollowingIds(snap.docs.map((d) => String(d.data().followingId || '')).filter(Boolean)))
      .catch(() => setFollowingIds([]));
  }, [firebaseUser?.uid]);

  const base = useMemo(
    () => ({
      searchQuery: search.trim(),
      followingIds,
      hiddenCreatorIds: firebaseUser ? feedHides.hiddenCreatorIds : [],
      dismissedReelIds: firebaseUser ? feedHides.dismissedPostIds : [],
      interests: (settings?.interests ?? []) as DiscoveryCategory[],
      interestWeights: settings?.interestWeights ?? {},
    }),
    [search, followingIds, firebaseUser, feedHides.hiddenCreatorIds, feedHides.dismissedPostIds, settings?.interests, settings?.interestWeights]
  );

  const rank = useCallback((tab: ReelFeedTab) => rankReelsForDiscovery(raw, { ...base, tab }), [raw, base]);

  const trending = useMemo(() => rank('trending'), [rank]);
  const recommended = useMemo(() => rank('recommended'), [rank]);
  const all = useMemo(() => rank('new'), [rank]);
  const byCategory = useMemo(() => (chip === 'all' ? [] : rank(chip as ReelFeedTab)), [rank, chip]);

  const trendingShown = expanded.trending ? trending : trending.slice(0, 4);
  const recommendedShown = expanded.recommended ? recommended : recommended.slice(0, 4);

  return (
    <div className="max-w-6xl mx-auto px-4 py-4 space-y-5 pb-24">
      <div className="relative">
        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search videos, creators, hashtags..."
          className="w-full h-11 pl-10 pr-10 rounded-full border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-sm focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full text-neutral-400 hover:text-neutral-700 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4" role="tablist" aria-label="Video categories">
        {(['all', ...DISCOVERY_CATEGORIES] as Chip[]).map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={chip === c}
            onClick={() => setChip(c)}
            className={`h-9 px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              chip === c
                ? 'bg-brand-solid text-white shadow-sm'
                : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
          >
            {c === 'all' ? 'All' : c}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3" aria-label="Loading videos" role="status">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden animate-pulse">
              <div className="aspect-[4/5] bg-neutral-200 dark:bg-neutral-800" />
              <div className="p-2.5 space-y-2">
                <div className="h-3 rounded bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-3 w-2/3 rounded bg-neutral-200 dark:bg-neutral-800" />
              </div>
            </div>
          ))}
        </div>
      ) : failed ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center space-y-3">
          <p className="text-sm font-semibold">Videos could not be loaded.</p>
          <p className="text-xs text-neutral-500">Check your connection and try again.</p>
          <button type="button" onClick={() => void load()} className="h-10 px-5 rounded-full bg-brand-solid text-white text-xs font-semibold hover:bg-brand-solid-hover">
            Retry
          </button>
        </div>
      ) : raw.length === 0 ? (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-10 text-center space-y-2">
          <VideoIcon className="w-8 h-8 mx-auto text-neutral-400" aria-hidden="true" />
          <p className="text-sm font-semibold">No videos have been published yet.</p>
        </div>
      ) : chip !== 'all' ? (
        byCategory.length === 0 ? (
          <p className="text-sm text-neutral-500 text-center py-10">No {chip} videos{search ? ` matching "${search}"` : ''} yet.</p>
        ) : (
          <Section
            icon={<VideoIcon className="w-4 h-4 text-brand" />}
            title={`${chip} Videos`}
            videos={byCategory}
            seeAll={false}
            onSeeAll={() => undefined}
            expanded={false}
          />
        )
      ) : (
        <div className="space-y-7">
          <Section
            icon={<Flame className="w-4 h-4 text-orange-500" />}
            title="Trending Videos"
            videos={trendingShown}
            seeAll={trending.length > 4}
            onSeeAll={() => setExpanded((e) => ({ ...e, trending: !e.trending }))}
            expanded={expanded.trending}
          />
          <Section
            icon={<Sparkles className="w-4 h-4 text-amber-500" />}
            title="Recommended For You"
            videos={recommendedShown}
            seeAll={recommended.length > 4}
            onSeeAll={() => setExpanded((e) => ({ ...e, recommended: !e.recommended }))}
            expanded={expanded.recommended}
          />
          <Section
            icon={<VideoIcon className="w-4 h-4 text-brand" />}
            title="All Videos"
            videos={all}
            seeAll={false}
            onSeeAll={() => undefined}
            expanded={false}
          />
          {trending.length === 0 && recommended.length === 0 && all.length === 0 && (
            <p className="text-sm text-neutral-500 text-center py-10">No videos match "{search}".</p>
          )}
          {loading && <Loader2 className="w-5 h-5 animate-spin mx-auto" />}
        </div>
      )}
    </div>
  );
}
