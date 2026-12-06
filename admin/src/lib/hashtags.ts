/**
 * Hashtag helpers. Pure functions only (no imports) so they can be unit-tested in plain Node and
 * kept byte-identical in the user site (src/lib) and the admin package (admin/src/lib).
 *
 * Letters, combining marks and digits are all allowed in a tag, so Bangla tags such as #ঢাকা work
 * (Bangla vowel signs are combining marks, not letters).
 */

export const MAX_HASHTAGS_PER_POST = 10;
export const HASHTAG_MAX_LENGTH = 40;

const TAG_CHARS = '\\p{L}\\p{M}\\p{N}_';

/** lower-case, no "#", only allowed characters, limited length. Returns '' if nothing valid is left. */
export function normalizeHashtag(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(new RegExp(`[^${TAG_CHARS}]`, 'gu'), '')
    .slice(0, HASHTAG_MAX_LENGTH);
}

/** Unique, normalised hashtags written inside a piece of text (in order of first appearance). */
export function extractHashtags(text: string, max = MAX_HASHTAGS_PER_POST): string[] {
  const out: string[] = [];
  if (!text) return out;
  // "#" must start a word: "a#b" and "&#39;" are not hashtags.
  const re = new RegExp(`(^|[^${TAG_CHARS}&])#([${TAG_CHARS}]{1,${HASHTAG_MAX_LENGTH}})`, 'gu');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const tag = normalizeHashtag(m[2]);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

/** Merge several tag sources into one clean, unique, capped list. */
export function mergeHashtags(...sources: Array<ReadonlyArray<string> | undefined>): string[] {
  const out: string[] = [];
  for (const list of sources) {
    for (const raw of list || []) {
      const tag = normalizeHashtag(raw);
      if (tag && !out.includes(tag)) out.push(tag);
      if (out.length >= MAX_HASHTAGS_PER_POST) return out;
    }
  }
  return out;
}

export interface ActiveHashtagQuery {
  /** what the user typed after "#", lower-cased ('' right after typing just "#") */
  query: string;
  /** index of the "#" character */
  start: number;
  /** caret position (end of the token) */
  end: number;
}

/** If the caret is inside a "#word" being typed, describe it; otherwise null. */
export function getActiveHashtagQuery(text: string, caret: number): ActiveHashtagQuery | null {
  const pos = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, pos);
  const m = new RegExp(`(^|[^${TAG_CHARS}&])#([${TAG_CHARS}]*)$`, 'u').exec(before);
  if (!m) return null;
  const typed = m[2];
  if (typed.length > HASHTAG_MAX_LENGTH) return null;
  return { query: typed.normalize('NFC').toLowerCase(), start: pos - typed.length - 1, end: pos };
}

/** Replace the "#typed" token with the chosen tag (plus one trailing space). */
export function applyHashtagSuggestion(
  text: string,
  range: Pick<ActiveHashtagQuery, 'start' | 'end'>,
  tag: string
): { text: string; caret: number } {
  const insert = `#${normalizeHashtag(tag)} `;
  const rest = text.slice(range.end);
  const next = text.slice(0, range.start) + insert + (rest.startsWith(' ') ? rest.slice(1) : rest);
  return { text: next, caret: range.start + insert.length };
}

// ───────────────────────────── aggregation (admin + suggestions) ─────────────────────────────

export interface HashtagSourceItem {
  source: 'post' | 'reel';
  hashtags?: unknown;
  /** free text that may contain inline #tags (post content, reel caption/description) */
  text?: string;
  authorId?: string;
  authorUsername?: string;
  authorName?: string;
  createdAtMs?: number;
}

export interface HashtagUserUsage {
  uid: string;
  username: string;
  name: string;
  count: number;
}

export interface HashtagStat {
  tag: string;
  /** number of posts + reels that use this tag (each item counted once) */
  total: number;
  posts: number;
  reels: number;
  users: HashtagUserUsage[];
  firstUsedMs: number;
  lastUsedMs: number;
}

export function aggregateHashtags(items: ReadonlyArray<HashtagSourceItem>): HashtagStat[] {
  const map = new Map<string, HashtagStat & { userMap: Map<string, HashtagUserUsage> }>();
  for (const item of items) {
    const tags = new Set<string>();
    if (Array.isArray(item.hashtags)) {
      for (const raw of item.hashtags) {
        const t = normalizeHashtag(String(raw ?? ''));
        if (t) tags.add(t);
      }
    }
    for (const t of extractHashtags(item.text || '', 50)) tags.add(t);
    if (tags.size === 0) continue;

    const uid = item.authorId || 'unknown';
    const when = Number(item.createdAtMs || 0);
    for (const tag of tags) {
      let stat = map.get(tag);
      if (!stat) {
        stat = { tag, total: 0, posts: 0, reels: 0, users: [], firstUsedMs: 0, lastUsedMs: 0, userMap: new Map() };
        map.set(tag, stat);
      }
      stat.total += 1;
      if (item.source === 'reel') stat.reels += 1;
      else stat.posts += 1;
      if (when > 0) {
        stat.lastUsedMs = Math.max(stat.lastUsedMs, when);
        stat.firstUsedMs = stat.firstUsedMs === 0 ? when : Math.min(stat.firstUsedMs, when);
      }
      const u = stat.userMap.get(uid) || {
        uid,
        username: item.authorUsername || '',
        name: item.authorName || '',
        count: 0,
      };
      u.count += 1;
      if (!u.username && item.authorUsername) u.username = item.authorUsername;
      if (!u.name && item.authorName) u.name = item.authorName;
      stat.userMap.set(uid, u);
    }
  }
  return Array.from(map.values())
    .map(({ userMap, ...stat }) => ({
      ...stat,
      users: Array.from(userMap.values()).sort((a, b) => b.count - a.count || a.username.localeCompare(b.username)),
    }))
    .sort((a, b) => b.total - a.total || b.lastUsedMs - a.lastUsedMs || a.tag.localeCompare(b.tag));
}

/**
 * Suggestions for what the user is typing: tags that START with the text first (most used first),
 * then tags that merely contain it. An empty query returns the most used tags.
 */
export function searchHashtagStats<T extends { tag: string; total: number }>(
  stats: ReadonlyArray<T>,
  query: string,
  limit = 8
): T[] {
  const q = normalizeHashtag(query);
  const byUse = (a: T, b: T) => b.total - a.total || a.tag.localeCompare(b.tag);
  if (!q) return [...stats].sort(byUse).slice(0, limit);
  const starts = stats.filter((s) => s.tag.startsWith(q)).sort(byUse);
  if (starts.length >= limit) return starts.slice(0, limit);
  const contains = stats.filter((s) => !s.tag.startsWith(q) && s.tag.includes(q)).sort(byUse);
  return [...starts, ...contains].slice(0, limit);
}
