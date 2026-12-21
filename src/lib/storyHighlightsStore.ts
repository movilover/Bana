/**
 * Firestore access for Story Highlights (collection `storyHighlights`, NEW and additive).
 * Feature-flagged OFF by default (`platformSettings.enableStoryHighlights`).
 *
 * AUTHORIZATION IS NOT ENFORCED HERE. Production rules for this collection do not exist in this package. Before
 * enabling the flag, add rules so that only the owner can create/update/delete and reads follow `canViewHighlight`
 * (see proposed_server/firestore.rules.monetization.proposed, "Highlights" section) and test them in the emulator.
 */
import { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { parseHighlight, sortHighlights, type Highlight, type StoryLike } from '@/src/lib/storyHighlights';

export const HIGHLIGHTS_COLLECTION = 'storyHighlights';

export function newHighlightId(): string {
  const c: any = (globalThis as any).crypto;
  return `hl_${c?.randomUUID ? c.randomUUID().replace(/-/g, '').slice(0, 20) : Date.now().toString(36) + Math.random().toString(36).slice(2, 10)}`;
}

/** Firestore rejects `undefined` anywhere in a document (including inside arrays): strip it. */
function clean<T>(v: T): T { return JSON.parse(JSON.stringify(v)); }

export type HighlightAudienceScope = 'public' | 'followers' | 'friends';

/**
 * Owner: one query by ownerId. Other viewers: one query PER audience level they may qualify for, each constrained by
 * `visibility == X` so Firestore rules can prove the read is allowed (rules are not filters).
 */
export async function fetchHighlightsForOwner(ownerId: string, viewerScopes: HighlightAudienceScope[] | 'owner' = 'owner'): Promise<Highlight[]> {
  const queries = viewerScopes === 'owner'
    ? [query(collection(db, HIGHLIGHTS_COLLECTION), where('ownerId', '==', ownerId), limit(50))]
    : viewerScopes.map((v) => query(collection(db, HIGHLIGHTS_COLLECTION), where('ownerId', '==', ownerId), where('visibility', '==', v), limit(50)));
  const snaps = await Promise.all(queries.map((q) => getDocs(q)));
  const rows = new Map<string, Highlight>();
  snaps.forEach((snap) => snap.docs.forEach((d) => { const h = parseHighlight(d.id, d.data()); if (h) rows.set(d.id, h); }));
  return sortHighlights([...rows.values()]);
}

/**
 * Saves content. The audience is ALWAYS written as 'only_me' (required by the rules): the onHighlightWritten Cloud Function
 * recomputes the real audience from the source Stories. Until that function runs, others cannot see the highlight.
 */
export async function saveHighlight(h: Highlight): Promise<void> {
  const payload = clean({ ownerId: h.ownerId, title: h.title, coverStoryId: h.coverStoryId, items: h.items, order: h.order, visibility: 'only_me' });
  await setDoc(doc(db, HIGHLIGHTS_COLLECTION, h.id), { ...payload, updatedAt: serverTimestamp() }, { merge: true });
}

/** Writes the new order of every highlight in ONE atomic batch. */
export async function saveHighlightOrder(list: Highlight[]): Promise<void> {
  const batch = writeBatch(db);
  list.forEach((h) => batch.update(doc(db, HIGHLIGHTS_COLLECTION, h.id), { order: h.order, updatedAt: serverTimestamp() }));
  await batch.commit();
}

export async function removeHighlight(id: string): Promise<void> {
  await deleteDoc(doc(db, HIGHLIGHTS_COLLECTION, id));
}

/** The owner's own stories (including expired ones) that can be added to a Highlight, newest first. */
export async function fetchOwnStoriesForHighlights(ownerId: string): Promise<Array<StoryLike & { createdMs: number }>> {
  const snap = await getDocs(query(collection(db, 'stories'), where('authorId', '==', ownerId), limit(200)));
  const rows = snap.docs.map((d) => {
    const x = d.data() as any;
    const ms = typeof x.createdAt?.toMillis === 'function' ? x.createdAt.toMillis() : 0;
    return { id: d.id, authorId: x.authorId, mediaType: x.mediaType, mediaUrl: x.mediaUrl, backupMediaUrl: x.backupMediaUrl, caption: x.caption, bgGradient: x.bgGradient, visibility: x.visibility, status: x.status, createdMs: ms };
  });
  return rows.filter((r) => r.status !== 'deleted').sort((a, b) => b.createdMs - a.createdMs);
}
