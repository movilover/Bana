import React from 'react';
import {
  AtSign,
  Bell,
  FileText,
  Heart,
  MessageCircle,
  MessageSquare,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { BanaNotification } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { formatRelativeTime } from '@/src/lib/mediaUtils';
import { toMillis } from '@/src/lib/firestoreQuery';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Alerts with an `expiresAt` (new-post alerts, 24 h) disappear once it has passed. Everything else stays. */
export function isNotificationLive(n: BanaNotification, now = Date.now()): boolean {
  if (!n.expiresAt) return true;
  const ms = toMillis(n.expiresAt);
  return !ms || ms > now;
}

/** "New" = the last 24 hours, "Earlier" = older. */
export function groupNotifications(items: BanaNotification[], now = Date.now()) {
  const fresh: BanaNotification[] = [];
  const earlier: BanaNotification[] = [];
  items.forEach((n) => {
    const ms = toMillis(n.createdAt) || now;
    (now - ms < DAY_MS ? fresh : earlier).push(n);
  });
  return { fresh, earlier };
}

const BADGES: Record<string, { Icon: React.ComponentType<{ className?: string }>; bg: string }> = {
  like: { Icon: Heart, bg: 'bg-danger' },
  comment: { Icon: MessageCircle, bg: 'bg-brand-solid' },
  reply: { Icon: MessageCircle, bg: 'bg-brand-solid' },
  follow: { Icon: UserPlus, bg: 'bg-success' },
  follow_request: { Icon: UserPlus, bg: 'bg-success' },
  friend_request: { Icon: UserPlus, bg: 'bg-success' },
  follow_accepted: { Icon: UserCheck, bg: 'bg-brand-solid' },
  friend_accepted: { Icon: UserCheck, bg: 'bg-brand-solid' },
  verification: { Icon: ShieldCheck, bg: 'bg-brand-solid' },
  message: { Icon: MessageSquare, bg: 'bg-brand-solid' },
  call: { Icon: Phone, bg: 'bg-success' },
  mention: { Icon: AtSign, bg: 'bg-amber-500' },
  community: { Icon: Users, bg: 'bg-violet-500' },
  marketplace: { Icon: ShoppingBag, bg: 'bg-success' },
  monetization: { Icon: Sparkles, bg: 'bg-amber-500' },
  ad: { Icon: Sparkles, bg: 'bg-amber-500' },
  post: { Icon: FileText, bg: 'bg-brand-solid' },
};

export function NotificationRow({
  n,
  onActivate,
  size = 'md',
}: {
  n: BanaNotification;
  onActivate: (n: BanaNotification) => void;
  size?: 'sm' | 'md';
}) {
  const badge = BADGES[n.type] || { Icon: Bell, bg: 'bg-neutral-500' };
  const text = n.body || n.title || '';
  const actor = (n.actorName || '').trim();
  const startsWithActor = actor && text.startsWith(actor);
  return (
    <button
      type="button"
      onClick={() => onActivate(n)}
      className={`w-full text-left px-3 sm:px-4 py-2.5 flex items-center gap-3 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors ${
        !n.isRead ? 'bg-brand/[0.06]' : ''
      }`}
    >
      <div className="relative shrink-0">
        <Avatar src={n.actorAvatar} name={n.actorName || 'BANA'} size={size === 'sm' ? 'md' : 'lg'} />
        <span
          className={`absolute -bottom-1 -right-1 h-6 w-6 rounded-full ${badge.bg} text-white ring-2 ring-white dark:ring-neutral-950 flex items-center justify-center`}
        >
          <badge.Icon className="w-3.5 h-3.5" />
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-[14px] leading-snug break-words ${n.isRead ? 'text-neutral-700 dark:text-neutral-300' : 'text-neutral-950 dark:text-white'}`}>
          {startsWithActor ? (
            <>
              <strong className="font-semibold">{actor}</strong>
              {text.slice(actor.length)}
            </>
          ) : (
            text
          )}
        </p>
        <p className={`text-xs mt-0.5 ${n.isRead ? 'text-neutral-500' : 'text-brand font-semibold'}`}>{formatRelativeTime(n.createdAt)}</p>
      </div>
      {!n.isRead && <span aria-label="Unread" className="h-3 w-3 rounded-full bg-brand-solid shrink-0" />}
    </button>
  );
}

export function NotificationSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h4 className="px-4 pt-3 pb-1 text-[15px] font-bold text-neutral-950 dark:text-white">{title}</h4>
      <div className="px-1.5 space-y-0.5">{children}</div>
    </section>
  );
}
