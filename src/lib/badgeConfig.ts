import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';

/**
 * Admin switches for the three badge types (document `adminSettings/badges`, public read, admin write).
 * Missing document or unreadable settings = every type enabled (previous behaviour).
 */
export interface BadgeConfig {
  paid: boolean;
  official: boolean;
  monetization: boolean;
}

export const DEFAULT_BADGE_CONFIG: BadgeConfig = { paid: true, official: true, monetization: true };

let cached: BadgeConfig | null = null;
let inflight: Promise<BadgeConfig> | null = null;

export function getBadgeConfig(): Promise<BadgeConfig> {
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;
  const request: Promise<BadgeConfig> = getDoc(doc(db, 'adminSettings', 'badges'))
    .then((snap) => {
      const d = snap.exists() ? snap.data() : {};
      const value: BadgeConfig = {
        paid: d.paid !== false,
        official: d.official !== false,
        monetization: d.monetization !== false,
      };
      cached = value;
      return value;
    })
    .catch(() => {
      inflight = null; // allow a retry later; show every badge type for now
      return DEFAULT_BADGE_CONFIG;
    });
  inflight = request;
  return request;
}
