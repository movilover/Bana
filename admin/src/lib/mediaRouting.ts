import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { DEFAULT_MEDIA_ROUTING, normalizeMediaRouting, type MediaRoutingConfig } from '@/src/lib/mediaRoutingCore';

export * from '@/src/lib/mediaRoutingCore';

export const MEDIA_ROUTING_DOC = { collection: 'adminSettings', id: 'mediaRouting' } as const;

let cache: { at: number; value: MediaRoutingConfig } | null = null;
const TTL_MS = 60 * 1000;

export function invalidateMediaRoutingCache() {
  cache = null;
}

/**
 * Reads the admin's routing table. ANY problem (missing document, offline, permission) resolves to the default
 * (all routes off), so the existing upload system keeps working and an upload can never be blocked by this read.
 */
export async function fetchMediaRouting(): Promise<MediaRoutingConfig> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = DEFAULT_MEDIA_ROUTING;
  try {
    const snap = await getDoc(doc(db, MEDIA_ROUTING_DOC.collection, MEDIA_ROUTING_DOC.id));
    if (snap.exists()) value = normalizeMediaRouting(snap.data());
  } catch {
    value = DEFAULT_MEDIA_ROUTING;
  }
  cache = { at: Date.now(), value };
  return value;
}
