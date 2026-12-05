/**
 * Reel video fit strategy (pure, no imports so it can be unit-tested in plain Node).
 *
 * Choose how a video fills the reel box without ever stretching it.
 * - Shape close to the box (within roughly -25% / +34% of its aspect ratio): `cover`
 *   (edge-to-edge, small crop only — the normal 9:16 phone video).
 * - Anything else (landscape 16:9, square 1:1, 4:5 on a tall phone): `contain`
 *   (whole frame visible; the page paints a blurred backdrop so there are no dead black bars).
 * Falls back to the stored `aspectRatio` hint until the real video dimensions are known.
 */
export type ReelFit = 'cover' | 'contain';

export const REEL_COVER_MIN_REL = 0.75;
export const REEL_COVER_MAX_REL = 1.34;

export function pickReelFit(
  natural: { w: number; h: number } | null,
  box: { w: number; h: number } | null,
  hint?: '9:16' | '16:9' | '1:1' | '4:5'
): ReelFit {
  if (natural && box && natural.w > 0 && natural.h > 0 && box.w > 0 && box.h > 0) {
    const rel = natural.w / natural.h / (box.w / box.h);
    return rel >= REEL_COVER_MIN_REL && rel <= REEL_COVER_MAX_REL ? 'cover' : 'contain';
  }
  return hint && hint !== '9:16' ? 'contain' : 'cover';
}
