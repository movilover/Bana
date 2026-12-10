import { describe, it, expect, vi } from 'vitest';
vi.mock('@/src/firebase', () => ({ db: {}, storage: {}, auth: {} }));
vi.mock('firebase/firestore');
import { groupNotifications, isNotificationLive } from '@/src/components/layout/notificationUi';

const n = (id: string, ageHours: number, extra: any = {}) =>
  ({ id, createdAt: { seconds: (Date.now() - ageHours * 3600_000) / 1000 }, isRead: false, ...extra }) as any;

describe('notification list helpers', () => {
  it('hides a new-post alert after its 24 h expiry but keeps everything else', () => {
    const now = Date.now();
    expect(isNotificationLive(n('a', 1), now)).toBe(true);
    expect(isNotificationLive(n('b', 30), now)).toBe(true); // no expiry -> stays (follows, reactions, calls...)
    expect(isNotificationLive(n('c', 25, { expiresAt: { seconds: (now - 3600_000) / 1000 } }), now)).toBe(false);
    expect(isNotificationLive(n('d', 1, { expiresAt: { seconds: (now + 3600_000) / 1000 } }), now)).toBe(true);
  });

  it('groups into New (last 24 h) and Earlier', () => {
    const { fresh, earlier } = groupNotifications([n('a', 2), n('b', 23), n('c', 26), n('d', 100)]);
    expect(fresh.map((x) => x.id)).toEqual(['a', 'b']);
    expect(earlier.map((x) => x.id)).toEqual(['c', 'd']);
  });
});
