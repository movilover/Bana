import { auth } from '@/src/firebase';

/** Asks the Worker to delete a doc's Cloudinary files. Call before deleting the doc; never blocks the delete. */
export async function purgeMedia(collection: 'posts' | 'reels' | 'stories', id: string): Promise<void> {
  const url = (import.meta as any).env.VITE_MEDIA_WORKER_URL;
  if (!url || !auth.currentUser) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await auth.currentUser.getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ collection, id }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.warn('Media cleanup skipped', e);
  }
}
