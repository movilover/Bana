/** Pure helpers for admin "Load more" cursor pagination (audit ADM-01). No imports. */

export const ADMIN_PAGE_SIZE = 50;

/** Appends `more` to `existing`, skipping ids already present. Order of `existing` is preserved. */
export function appendUniqueById<T extends { id: string }>(existing: T[], more: T[]): { merged: T[]; added: number } {
  const seen = new Set(existing.map((x) => x.id));
  const fresh = more.filter((x) => x && x.id && !seen.has(x.id));
  return { merged: [...existing, ...fresh], added: fresh.length };
}

/**
 * The cursor for the next page: the smallest (oldest) value of `field` among loaded rows, because lists are
 * ordered newest-first. Returns null when no row has the field (cannot page safely => caller must stop).
 */
export function oldestCursor<T extends Record<string, any>>(rows: T[], field = 'createdAt'): any | null {
  let best: any = null;
  let bestMs = Infinity;
  for (const r of rows) {
    const v = r?.[field];
    if (v === undefined || v === null) continue;
    const ms = typeof v?.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : typeof v?.seconds === 'number' ? v.seconds * 1000 : NaN;
    if (Number.isFinite(ms) && ms < bestMs) { bestMs = ms; best = v; }
  }
  return best;
}

/** A page is the last one when it returned fewer rows than requested, or added nothing new. */
export function isExhausted(returned: number, requested: number, added: number): boolean {
  return returned < requested || added === 0;
}
