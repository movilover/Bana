import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Heart,
  MessageCircle,
  UserPlus,
  Users,
  ShoppingBag,
  Sparkles,
  CheckCheck,
  Settings,
  AtSign,
  UserCheck,
  ShieldCheck,
} from 'lucide-react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { BanaNotification } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { formatRelativeTime } from '@/src/lib/mediaUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { sortByCreatedAtDesc, subscribeWithIndexFallback } from '@/src/lib/firestoreQuery';
import { groupNotifications, isNotificationLive, NotificationRow, NotificationSection } from '@/src/components/layout/notificationUi';

export function NotificationPopup({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { firebaseUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<BanaNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'unread'>('all');

  useEffect(() => {
    if (!isOpen || !firebaseUser) return;
    setLoading(true);
    const primaryQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', firebaseUser.uid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const fallbackQ = query(
      collection(db, 'notifications'),
      where('recipientId', '==', firebaseUser.uid),
      limit(50)
    );
    const unsub = subscribeWithIndexFallback<BanaNotification>({
      primaryQuery: primaryQ,
      fallbackQuery: fallbackQ,
      comparator: sortByCreatedAtDesc,
      onData: (list) => {
        setItems(list.slice(0, 20));
        setLoading(false);
      },
      onError: (err) => {
        logFirestoreError(err, OperationType.LIST, 'notifications');
        setLoading(false);
      },
    });
    return () => unsub();
  }, [isOpen, firebaseUser]);

  if (!isOpen) return null;

  const markAsRead = async (n: BanaNotification) => {
    if (!n.isRead) {
      await updateDoc(doc(db, 'notifications', n.id), { isRead: true }).catch(() => {});
    }
    onClose();
    // Only follow in-app paths; ignore empty, external, or protocol-relative links.
    const target = n.linkUrl && n.linkUrl.startsWith('/') && !n.linkUrl.startsWith('//') ? n.linkUrl : '/discover';
    navigate(target);
  };

  const markAllRead = async () => {
    const unread = items.filter((i) => !i.isRead);
    if (unread.length === 0) return;
    const results = await Promise.all(
      unread.map((n) =>
        updateDoc(doc(db, 'notifications', n.id), { isRead: true }).then(
          () => true,
          () => false
        )
      )
    );
    const failed = results.filter((ok) => !ok).length;
    if (failed === 0) toast.success('All notifications marked as read.');
    else toast.error(`${failed} notification${failed === 1 ? '' : 's'} could not be updated. Please try again.`);
  };

  const live = items.filter((n) => isNotificationLive(n));
  const unreadCount = live.filter((i) => !i.isRead).length;
  const shown = tab === 'unread' ? live.filter((n) => !n.isRead) : live;
  const { fresh, earlier } = groupNotifications(shown);

  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className="animate-dropdown-in fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 w-auto sm:w-[390px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-2xl z-40 overflow-hidden"
    >
      <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-2">
        <h3 className="font-display font-extrabold text-xl text-neutral-950 dark:text-white">Notifications</h3>
        <div className="flex items-center gap-1">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg text-[13px] font-semibold text-brand hover:bg-brand/10 transition-colors"
            >
              <CheckCheck className="w-4 h-4" /> Mark all
            </button>
          )}
          <Link
            to="/settings"
            onClick={onClose}
            aria-label="Notification settings"
            className="h-9 w-9 rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center"
          >
            <Settings className="w-[18px] h-[18px]" />
          </Link>
        </div>
      </div>

      <div className="px-4 pb-2 flex items-center gap-2">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'unread', label: unreadCount > 0 ? `Unread · ${unreadCount}` : 'Unread' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`h-8 px-3.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === t.id ? 'bg-brand/10 text-brand' : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="max-h-[62vh] overflow-y-auto overscroll-contain pb-2">
        {loading ? (
          <div className="p-4 space-y-4">
            {[1, 2, 3].map((k) => (
              <div key={k} className="flex items-center gap-3 animate-pulse">
                <div className="h-12 w-12 rounded-full bg-neutral-200 dark:bg-neutral-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-3/4 rounded bg-neutral-200 dark:bg-neutral-800" />
                  <div className="h-2.5 w-1/3 rounded bg-neutral-100 dark:bg-neutral-900" />
                </div>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <span className="mx-auto h-14 w-14 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
              <Bell className="w-7 h-7 text-neutral-400" />
            </span>
            <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
              {tab === 'unread' ? 'No unread notifications' : 'You\'re all caught up'}
            </p>
            <p className="text-xs text-neutral-500">Reactions, comments, follows, calls and new posts appear here.</p>
          </div>
        ) : (
          <>
            {fresh.length > 0 && (
              <NotificationSection title="New">
                {fresh.map((n) => (
                  <NotificationRow key={n.id} n={n} onActivate={markAsRead} size="sm" />
                ))}
              </NotificationSection>
            )}
            {earlier.length > 0 && (
              <NotificationSection title="Earlier">
                {earlier.map((n) => (
                  <NotificationRow key={n.id} n={n} onActivate={markAsRead} size="sm" />
                ))}
              </NotificationSection>
            )}
          </>
        )}
      </div>

      <div className="px-4 py-2.5 border-t border-neutral-200 dark:border-neutral-800 text-center">
        <Link to="/notifications" onClick={onClose} className="text-sm font-semibold text-brand hover:underline">
          View all notifications
        </Link>
      </div>
    </div>
  );
}
