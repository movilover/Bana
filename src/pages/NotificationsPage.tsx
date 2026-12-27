import { canAskForAlerts, enableAlerts } from '@/src/lib/alerts';
import { isExpired, purgeNotifications } from '@/src/lib/notificationExpiry';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Settings } from 'lucide-react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import type { BanaNotification } from '@/src/types/bana';
import { AppShell } from '@/src/components/layout/AppShell';
import { groupNotifications, isNotificationLive, NotificationRow, NotificationSection } from '@/src/components/layout/notificationUi';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { sortByCreatedAtDesc, subscribeWithIndexFallback } from '@/src/lib/firestoreQuery';

export function NotificationsPage() {
  const { firebaseUser } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<BanaNotification[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread' | 'social' | 'business'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firebaseUser) {
      setLoading(false);
      return;
    }
    const primaryQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', firebaseUser.uid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const fallbackQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', firebaseUser.uid),
      limit(80)
    );
    const unsub = subscribeWithIndexFallback<BanaNotification>({
      primaryQuery: primaryQ,
      fallbackQuery: fallbackQ,
      comparator: sortByCreatedAtDesc,
      onData: (list) => {
        setItems(list.filter((n) => !isExpired(n)));
        setLoading(false);
      },
      onError: (err) => {
        logFirestoreError(err, OperationType.LIST, 'notifications');
        setLoading(false);
      },
    });
    return () => unsub();
  }, [firebaseUser]);

  useEffect(() => {
    const t = window.setInterval(() => setItems((prev) => prev.filter((n) => !isExpired(n))), 60_000);
    return () => window.clearInterval(t);
  }, []);

  if (!firebaseUser) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="font-display font-bold text-xl">Notifications</h1>
          <p className="text-sm text-neutral-500">Sign in to view your real-time BANA activity.</p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-5 py-2.5 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-xs font-semibold"
          >
            Sign In
          </button>
        </div>
      </AppShell>
    );
  }

  const markAllRead = async () => {
    const unread = items.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), { isRead: true }));
    await batch.commit().catch(() => {});
  };

  const filtered = items.filter(isNotificationLive).filter((n) => {
    if (filter === 'unread') return !n.isRead;
    if (filter === 'social') {
      return [
        'like',
        'comment',
        'reply',
        'follow',
        'follow_request',
        'follow_accepted',
        'friend_request',
        'friend_accepted',
        'verification',
        'mention',
        'message',
        'call',
        'post',
      ].includes(n.type);
    }
    if (filter === 'business') return ['community', 'marketplace', 'monetization', 'ad'].includes(n.type);
    return true;
  });

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl">Notifications</h1>
            <p className="text-xs text-neutral-500">Real-time updates across posts, Messenger, communities, and Creator Studio.</p>
          </div>
          <div className="flex items-center gap-2">
            {canAskForAlerts() && (
              <button type="button" className="text-xs font-semibold text-brand" onClick={(e) => { const el = e.currentTarget; void enableAlerts().then(() => el.remove()); }}>
                Turn on alerts
              </button>
            )}
            <button
              type="button"
              className="text-xs font-semibold text-neutral-500"
              onClick={() => {
                if (!window.confirm('Delete read and older notifications?')) return;
                purgeNotifications(firebaseUser.uid, true).catch((e) => logFirestoreError(e, OperationType.DELETE, 'notifications'));
              }}
            >
              Clear old
            </button>
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium hover:bg-neutral-100 dark:hover:bg-neutral-900"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </button>
            <Link
              to="/settings"
              className="h-9 w-9 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-center"
              title="Notification preferences"
            >
              <Settings className="w-4 h-4" />
            </Link>
          </div>
        </div>

        <div className="inline-flex gap-1 flex-wrap">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
              { id: 'social', label: 'Social' },
              { id: 'business', label: 'Studio & Market' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`h-9 px-4 rounded-full text-[13px] font-semibold transition-colors ${
                filter === t.id ? 'bg-brand/10 text-brand' : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((k) => (
              <div key={k} className="h-16 rounded-2xl bg-neutral-100 dark:bg-neutral-900 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-12 text-center space-y-2">
            <Bell className="w-8 h-8 mx-auto text-neutral-400" />
            <h3 className="font-display font-bold text-base">You are all caught up</h3>
            <p className="text-xs text-neutral-500">New interactions, follower alerts, and studio updates appear here in real time.</p>
          </div>
        ) : (
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 pb-2 overflow-hidden">
            {(() => {
              const open = (n: (typeof items)[number]) => {
                if (!n.isRead) updateDoc(doc(db, 'notifications', n.id), { isRead: true }).catch(() => {});
                navigate(n.linkUrl && n.linkUrl.startsWith('/') && !n.linkUrl.startsWith('//') ? n.linkUrl : '/discover');
              };
              const { fresh, earlier } = groupNotifications(filtered);
              return (
                <>
                  {fresh.length > 0 && (
                    <NotificationSection title="New">
                      {fresh.map((n) => (
                        <NotificationRow key={n.id} n={n} onActivate={open} />
                      ))}
                    </NotificationSection>
                  )}
                  {earlier.length > 0 && (
                    <NotificationSection title="Earlier">
                      {earlier.map((n) => (
                        <NotificationRow key={n.id} n={n} onActivate={open} />
                      ))}
                    </NotificationSection>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </AppShell>
  );
}
