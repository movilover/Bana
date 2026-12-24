import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Bell, Ban, ChevronRight, Database, Lock, Palette, Search } from 'lucide-react';

export const SETTINGS_CATEGORIES = [
  { id: 'account', icon: BadgeCheck, title: 'Account & Verification', subtitle: 'Profile, badge and plans', keywords: 'edit profile username bio links verify payment' },
  { id: 'appearance', icon: Palette, title: 'Appearance & Messenger Theme', subtitle: 'Dark mode, chat theme, bubbles, sounds', keywords: 'light auto color wallpaper reaction upload sound volume' },
  { id: 'privacy', icon: Lock, title: 'Privacy & Calling', subtitle: 'Who can see, message or call you', keywords: 'visibility friends followers calls video audio active status website' },
  { id: 'notifications', icon: Bell, title: 'Notifications', subtitle: 'What BANA tells you about', keywords: 'alerts likes comments follows messages' },
  { id: 'blocked', icon: Ban, title: 'Blocked & Restricted', subtitle: 'Manage limited accounts', keywords: 'block unblock restrict' },
  { id: 'data', icon: Database, title: 'Data & Account Actions', subtitle: 'Export, sign out, delete account', keywords: 'download logout log out remove password' },
];

export function SettingsHub({ search, onSearch }: { search: string; onSearch: (v: string) => void }) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = SETTINGS_CATEGORIES.filter((c) => words.every((w) => `${c.title} ${c.subtitle} ${c.keywords}`.toLowerCase().includes(w)));
  return (
    <div className="space-y-3">
      <label className="mx-4 sm:mx-0 flex items-center gap-2 h-11 rounded-full bg-neutral-100 dark:bg-neutral-800 px-4">
        <Search className="w-4 h-4 text-neutral-500" />
        <input type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="flex-1 min-w-0 bg-transparent text-sm outline-none" />
      </label>
      <nav className="divide-y divide-neutral-200 dark:divide-neutral-800 bg-white dark:bg-neutral-900">
        {rows.map(({ id, icon: Icon, title, subtitle }) => (
          <Link key={id} to={`/settings/${id}`} className="flex items-center gap-3 px-4 py-3 active:bg-neutral-100 dark:active:bg-neutral-800">
            <span className="h-10 w-10 shrink-0 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center"><Icon className="w-5 h-5" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">{title}</span>
              <span className="block text-xs text-neutral-500 truncate">{subtitle}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-neutral-400" />
          </Link>
        ))}
        {!rows.length && <p className="p-4 text-sm text-neutral-500">No settings match your search.</p>}
      </nav>
    </div>
  );
}
