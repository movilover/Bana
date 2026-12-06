/**
 * Live hashtag suggestions for the post composer.
 *
 * The list is built from the public posts and reels the feed already reads (same queries and the same
 * security rules as the Search popup), cached for a few minutes, and topped up instantly with tags the
 * user publishes. No new database collection or rule is needed. Any failure just means "no suggestions":
 * it can never block publishing.
 */
import { collection, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { getDocsWithIndexFallback, sortByCreatedAtDesc, toMillis } from '@/src/lib/firestoreQuery';
import {
  aggregateHashtags,
  searchHashtagStats,
  type HashtagSourceItem,
  type HashtagStat,
} from '@/src/lib/hashtags';

const CACHE_MS = 5 * 60 * 1000;
const POST_SCAN = 300;
const REEL_SCAN = 150;

let cache: { at: number; stats: HashtagStat[] } | null = null;
let inflight: Promise<HashtagStat[]> | null = null;
let local: HashtagSourceItem[] = [];

async function scan(): Promise<HashtagStat[]> {
  const [posts, reels] = await Promise.all([
    getDocsWithIndexFallback<any>(
      query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(POST_SCAN)
      ),
      query(collection(db, 'posts'), where('status', '==', 'published'), where('visibility', '==', 'public'), limit(POST_SCAN)),
      sortByCreatedAtDesc
    ).catch(() => null),
    getDocsWithIndexFallback<any>(
      query(
        collection(db, 'reels'),
        where('status', '==', 'active'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(REEL_SCAN)
      ),
      query(collection(db, 'reels'), where('status', '==', 'active'), where('visibility', '==', 'public'), limit(REEL_SCAN)),
      sortByCreatedAtDesc
    ).catch(() => null),
  ]);

  const items: HashtagSourceItem[] = [];
  for (const p of posts?.items || []) {
    items.push({
      source: 'post',
      hashtags: p.hashtags,
      text: p.content,
      authorId: p.authorId,
      authorUsername: p.authorUsername,
      createdAtMs: toMillis(p.createdAt),
    });
  }
  for (const r of reels?.items || []) {
    items.push({
      source: 'reel',
      hashtags: r.hashtags,
      text: `${r.caption || ''} ${r.description || ''}`,
      authorId: r.authorId,
      authorUsername: r.authorUsername,
      createdAtMs: toMillis(r.createdAt),
    });
  }
  return aggregateHashtags([...items, ...local]);
}

async function getIndex(): Promise<HashtagStat[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.stats;
  if (!inflight) {
    inflight = scan()
      .then((stats) => {
        cache = { at: Date.now(), stats };
        return stats;
      })
      .catch(() => cache?.stats || [])
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Warm the cache as soon as the composer opens, so the first "#" feels instant. */
export function warmHashtagIndex(): void {
  void getIndex();
}

/** Tags starting with what the user typed (most used first); empty text = the most used tags. */
export async function suggestHashtags(prefix: string, max = 8): Promise<Array<{ tag: string; total: number }>> {
  try {
    const stats = await getIndex();
    return searchHashtagStats(stats, prefix, max).map((s) => ({ tag: s.tag, total: s.total }));
  } catch {
    return [];
  }
}

/** Make a freshly published post's tags show up in suggestions straight away. */
export function rememberPublishedHashtags(tags: string[], authorId?: string): void {
  if (!tags.length) return;
  local = [...local, { source: 'post' as const, hashtags: tags, authorId, createdAtMs: Date.now() }].slice(-50);
  cache = null;
}
