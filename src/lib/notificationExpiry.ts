import { collection, getDocs, limit, query, where, writeBatch } from 'firebase/firestore';
import { db } from '@/src/firebase';

export const NOTIFICATION_TTL_MS = 48 * 60 * 60 * 1000;

export function isExpired(n: { createdAt?: any; expiresAt?: any }, now = Date.now()): boolean {
  const created = n.createdAt?.toMillis?.();
  const expires = n.expiresAt?.toMillis?.();
  return (!!created && now - created > NOTIFICATION_TTL_MS) || (!!expires && expires <= now);
}

/** Deletes the signed-in user's own expired notifications (and read ones too when asked). Returns how many. */
export async function purgeNotifications(uid: string, includeRead = false): Promise<number> {
  const snap = await getDocs(query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(300)));
  const old = snap.docs.filter((d) => isExpired(d.data()) || (includeRead && d.data().isRead));
  if (old.length) {
    const batch = writeBatch(db);
    old.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  return old.length;
}
