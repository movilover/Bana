/**
 * Story Highlights — pure data model (no imports). A Highlight is a curated, titled set of Story SNAPSHOTS
 * that stays on the profile after the 24-hour Story expires.
 *
 * Privacy: a Highlight's audience is the STRICTEST audience of the stories it contains, so adding a
 * friends-only Story can never make a Highlight more public than that Story was. This is a client UX rule;
 * enforcement must also exist in Firestore rules (not in this package) before the feature is activated.
 */
export type HighlightVisibility = 'public' | 'followers' | 'friends' | 'only_me';
export type HighlightMediaType = 'image' | 'video' | 'text';

export interface HighlightItem {
  storyId: string;
  mediaType: HighlightMediaType;
  mediaUrl?: string;
  backupMediaUrl?: string;
  caption?: string;
  bgGradient?: string;
  /** The audience the source Story had when it was added. */
  visibility: Exclude<HighlightVisibility, 'only_me'>;
  addedAt: number;
}

export interface Highlight {
  id: string;
  ownerId: string;
  title: string;
  coverStoryId: string | null;
  items: HighlightItem[];
  order: number;
  visibility: HighlightVisibility;
}

export const MAX_HIGHLIGHTS = 20;
export const MAX_ITEMS_PER_HIGHLIGHT = 100;
export const MAX_TITLE_LENGTH = 30;

const RANK: Record<HighlightVisibility, number> = { only_me: 0, friends: 1, followers: 2, public: 3 };

/** Strictest audience among the items; an empty Highlight is visible to the owner only. */
export function computeVisibility(items: HighlightItem[]): HighlightVisibility {
  if (!items.length) return 'only_me';
  let best: HighlightVisibility = 'public';
  for (const it of items) {
    const v = (it.visibility in RANK ? it.visibility : 'friends') as HighlightVisibility;
    if (RANK[v] < RANK[best]) best = v;
  }
  return best;
}

export function normalizeTitle(raw: string): { ok: true; title: string } | { ok: false; error: string } {
  const title = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return { ok: false, error: 'Give the highlight a name.' };
  if (Array.from(title).length > MAX_TITLE_LENGTH) return { ok: false, error: `Use ${MAX_TITLE_LENGTH} characters or fewer.` };
  return { ok: true, title };
}

export interface StoryLike {
  id: string;
  authorId: string;
  mediaType: HighlightMediaType;
  mediaUrl?: string;
  backupMediaUrl?: string;
  caption?: string;
  bgGradient?: string;
  visibility?: string;
  status?: string;
}

/** Only the owner's own, non-deleted stories that actually have something to show may be added. */
export function canAddStory(story: StoryLike | null | undefined, ownerId: string): { ok: true } | { ok: false; error: string } {
  if (!story || !story.id) return { ok: false, error: 'Story not found.' };
  if (story.authorId !== ownerId) return { ok: false, error: 'You can only add your own stories.' };
  if (story.status === 'deleted') return { ok: false, error: 'This story was deleted.' };
  if (story.mediaType !== 'text' && !story.mediaUrl && !story.backupMediaUrl) return { ok: false, error: 'This story has no media to keep.' };
  return { ok: true };
}

export function itemFromStory(story: StoryLike, nowMs: number): HighlightItem {
  const v = story.visibility === 'public' || story.visibility === 'followers' || story.visibility === 'friends' ? story.visibility : 'friends';
  return {
    storyId: story.id, mediaType: story.mediaType, mediaUrl: story.mediaUrl, backupMediaUrl: story.backupMediaUrl,
    caption: story.caption, bgGradient: story.bgGradient, visibility: v, addedAt: nowMs,
  };
}

const withVisibility = (h: Highlight): Highlight => ({ ...h, visibility: computeVisibility(h.items) });

export interface Fail { ok: false; error: string }
export interface Ok<T> { ok: true; value: T }
export type Result<T> = Ok<T> | Fail;
/** Type-predicate guard: narrows in BOTH strict and non-strict TypeScript projects (this repo is non-strict). */
export function isFail(r: { ok: boolean }): r is Fail { return r.ok === false; }

export function createHighlight(p: { id: string; ownerId: string; title: string; first: StoryLike; existingCount: number; nowMs: number }): Result<Highlight> {
  if (p.existingCount >= MAX_HIGHLIGHTS) return { ok: false, error: `You can have up to ${MAX_HIGHLIGHTS} highlights.` };
  const t = normalizeTitle(p.title); if (isFail(t)) return t;
  const can = canAddStory(p.first, p.ownerId); if (isFail(can)) return can;
  const item = itemFromStory(p.first, p.nowMs);
  return { ok: true, value: withVisibility({ id: p.id, ownerId: p.ownerId, title: t.title, coverStoryId: item.storyId, items: [item], order: p.existingCount, visibility: 'only_me' }) };
}

export function addStory(h: Highlight, story: StoryLike, nowMs: number): Result<Highlight> {
  const can = canAddStory(story, h.ownerId); if (isFail(can)) return can;
  if (h.items.some((i) => i.storyId === story.id)) return { ok: false, error: 'This story is already in the highlight.' };
  if (h.items.length >= MAX_ITEMS_PER_HIGHLIGHT) return { ok: false, error: `A highlight can hold up to ${MAX_ITEMS_PER_HIGHLIGHT} stories.` };
  const items = [...h.items, itemFromStory(story, nowMs)];
  return { ok: true, value: withVisibility({ ...h, items, coverStoryId: h.coverStoryId ?? story.id }) };
}

export function removeStory(h: Highlight, storyId: string): Result<Highlight> {
  if (!h.items.some((i) => i.storyId === storyId)) return { ok: false, error: 'That story is not in this highlight.' };
  const items = h.items.filter((i) => i.storyId !== storyId);
  const coverStoryId = h.coverStoryId === storyId ? (items[0]?.storyId ?? null) : h.coverStoryId;
  return { ok: true, value: withVisibility({ ...h, items, coverStoryId }) };
}

export function renameHighlight(h: Highlight, rawTitle: string): Result<Highlight> {
  const t = normalizeTitle(rawTitle); if (isFail(t)) return t;
  return { ok: true, value: { ...h, title: t.title } };
}

export function setCover(h: Highlight, storyId: string): Result<Highlight> {
  if (!h.items.some((i) => i.storyId === storyId)) return { ok: false, error: 'Choose a story that is in this highlight.' };
  return { ok: true, value: { ...h, coverStoryId: storyId } };
}

function move<T>(arr: T[], from: number, to: number): T[] | null {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return null;
  const copy = arr.slice(); const [x] = copy.splice(from, 1); copy.splice(to, 0, x); return copy;
}

/** Reorders the profile row and re-numbers `order` 0..n-1. */
export function reorderHighlights(list: Highlight[], from: number, to: number): Result<Highlight[]> {
  const sorted = sortHighlights(list);
  const moved = move(sorted, from, to); if (!moved) return { ok: false, error: 'Invalid position.' };
  return { ok: true, value: moved.map((h, i) => ({ ...h, order: i })) };
}

/** Reorders stories inside one highlight. */
export function moveItem(h: Highlight, from: number, to: number): Result<Highlight> {
  const moved = move(h.items, from, to); if (!moved) return { ok: false, error: 'Invalid position.' };
  return { ok: true, value: { ...h, items: moved } };
}

export function deleteHighlight(list: Highlight[], id: string): Highlight[] {
  return sortHighlights(list).filter((h) => h.id !== id).map((h, i) => ({ ...h, order: i }));
}

export function sortHighlights(list: Highlight[]): Highlight[] {
  return list.slice().sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id));
}

export function coverUrl(h: Highlight): string | null {
  const it = h.items.find((i) => i.storyId === h.coverStoryId) ?? h.items[0];
  return it ? (it.mediaUrl || it.backupMediaUrl || null) : null;
}

export interface HighlightViewer { isFollowing: boolean; isFriend: boolean; blockedEitherWay: boolean }

/** Fail-closed viewer decision. Empty highlights are owner-only. */
export function canViewHighlight(h: Highlight | null | undefined, viewerUid: string | null | undefined, rel: HighlightViewer | null | undefined, isAdmin = false): boolean {
  if (!h || !h.ownerId) return false;
  if ((viewerUid && viewerUid === h.ownerId) || isAdmin) return true;
  if (h.items.length === 0) return false;
  const vis = computeVisibility(h.items); // recompute: never trust a stored value
  if (vis === 'public') return !rel?.blockedEitherWay;
  if (!viewerUid || !rel || rel.blockedEitherWay) return false;
  if (vis === 'followers') return rel.isFollowing || rel.isFriend;
  if (vis === 'friends') return rel.isFriend;
  return false;
}

/** Defensive parse of a stored document. */
export function parseHighlight(id: string, raw: any): Highlight | null {
  if (!raw || typeof raw.ownerId !== 'string' || typeof raw.title !== 'string') return null;
  const items: HighlightItem[] = Array.isArray(raw.items)
    ? raw.items.filter((i: any) => i && typeof i.storyId === 'string' && ['image', 'video', 'text'].includes(i.mediaType)).map((i: any) => ({
        storyId: i.storyId, mediaType: i.mediaType, mediaUrl: typeof i.mediaUrl === 'string' ? i.mediaUrl : undefined,
        backupMediaUrl: typeof i.backupMediaUrl === 'string' ? i.backupMediaUrl : undefined,
        caption: typeof i.caption === 'string' ? i.caption : undefined, bgGradient: typeof i.bgGradient === 'string' ? i.bgGradient : undefined,
        visibility: i.visibility === 'public' || i.visibility === 'followers' ? i.visibility : 'friends',
        addedAt: Number.isFinite(i.addedAt) ? i.addedAt : 0,
      }))
    : [];
  return withVisibility({
    id, ownerId: raw.ownerId, title: raw.title, items, order: Number.isInteger(raw.order) ? raw.order : 0,
    coverStoryId: typeof raw.coverStoryId === 'string' ? raw.coverStoryId : (items[0]?.storyId ?? null), visibility: 'only_me',
  });
}
