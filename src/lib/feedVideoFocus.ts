/**
 * Decides which feed video is allowed to play, so only ONE plays at a time (like Facebook).
 * Pure module (no imports): every feed video reports how much of it is visible; the most visible one
 * (>= MIN_RATIO) becomes the active video, with a little hysteresis so it doesn't flip-flop while scrolling.
 * If the viewer manually starts another video, that one is "claimed" and the rest stay paused until the
 * active video changes again.
 */
export const MIN_RATIO = 0.5;
const HYSTERESIS = 0.15;

const ratios = new Map<string, number>();
let owner: string | null = null;
let claim: string | null = null;
const listeners = new Set<() => void>();
let snapshot = '|';

function publish() {
  const next = `${owner ?? ''}|${claim ?? ''}`;
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach((l) => l());
}

function recompute() {
  let best: string | null = null;
  let bestRatio = -1;
  for (const [id, r] of ratios) {
    if (r >= bestRatio) {
      best = id;
      bestRatio = r;
    }
  }
  const keep = owner !== null && ratios.has(owner) && (ratios.get(owner) as number) >= bestRatio - HYSTERESIS;
  const next = keep ? owner : best;
  if (next !== owner) {
    owner = next;
    claim = null; // a new active video: forget any earlier manual choice
  }
  publish();
}

/** Report how much of a feed video is visible (0..1). Below MIN_RATIO it stops being a candidate. */
export function reportFeedVideoVisibility(id: string, ratio: number) {
  if (ratio >= MIN_RATIO) {
    ratios.delete(id); // re-insert so ties go to the most recently reported one
    ratios.set(id, ratio);
  } else {
    ratios.delete(id);
  }
  recompute();
}

export function removeFeedVideo(id: string) {
  ratios.delete(id);
  if (claim === id) claim = null;
  recompute();
}

/** The viewer (or the player) started this video: it wins over other visible videos. */
export function claimFeedPlayback(id: string) {
  if (claim === id) return;
  claim = id;
  publish();
}

export function subscribeFeedVideoFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** "ownerId|claimId" (either may be empty). A string so useSyncExternalStore compares it cheaply. */
export function getFeedVideoFocusSnapshot(): string {
  return snapshot;
}

export function shouldFeedVideoPlay(id: string, snap: string): boolean {
  const [o, c] = snap.split('|');
  if (c) return c === id;
  return o === id;
}

/** test helper */
export function resetFeedVideoFocus() {
  ratios.clear();
  owner = null;
  claim = null;
  snapshot = '|';
}
