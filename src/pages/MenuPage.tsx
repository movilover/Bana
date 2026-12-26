import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BadgeCheck, BarChart3, Bookmark, ChevronDown, Clock, Compass, Download, HelpCircle, LogOut, Settings, Shield, ShoppingBag, UserPlus, Users, Video, X } from 'lucide-react';
import { AppShell } from '@/src/components/layout/AppShell';
import { Avatar } from '@/src/components/common/Avatar';
import { useAuth } from '@/src/contexts/AuthContext';
import { useTheme } from '@/src/contexts/ThemeContext';
import type { ThemeMode } from '@/src/types/bana';

const ADMIN_URL: string = ((import.meta as any).env.VITE_ADMIN_URL || '').trim();
const card = 'rounded-2xl bg-white dark:bg-neutral-900 shadow-sm';
const row = 'flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left';

const Group = ({ icon: Icon, title, children }: any) => (
  <details className={`${card} group`}>
    <summary className="flex items-center gap-3 px-4 py-3 text-sm font-bold cursor-pointer list-none">
      <Icon className="w-5 h-5" /><span className="flex-1">{title}</span><ChevronDown className="w-4 h-4 group-open:rotate-180 transition-transform" />
    </summary>
    <div className="border-t border-neutral-100 dark:border-neutral-800">{children}</div>
  </details>
);

export function MenuPage() {
  const { profile, adminRole, updateLocalSettings, logout } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  const me = profile ? `/profile/${profile.username}` : '/discover';
  const actions = [
    ['Friends', `${me}?tab=friends`, UserPlus], ['Creator Dashboard', '/creator-studio', BarChart3],
    ['Saved', '/saved', Bookmark], ['Marketplace', '/marketplace', ShoppingBag],
    ['Groups', '/communities', Users], ['Verification / Plans', '/verification', BadgeCheck],
    ['Memories', me, Clock],
    ...(more ? [['Videos', '/videos', Video], ['Discover', '/discover', Compass], ['Get the app', '/app', Download]] : []),
  ] as [string, string, React.ComponentType<{ className?: string }>][];
  const theme = async (mode: ThemeMode) => {
    setThemeMode(mode);
    await updateLocalSettings({ themeMode: mode }).catch(() => {});
  };

  return (
    <AppShell>
      <div className="max-w-xl mx-auto p-3 space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-extrabold">Menu</h1>
          <button type="button" aria-label="Close menu" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/discover', { replace: true }))}
            className="h-10 w-10 rounded-full bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center active:scale-95">
            <X className="w-5 h-5" />
          </button>
        </div>
        {profile && (
          <div className={`${card} flex items-center gap-3 p-3`}>
            <Link to={me} className="flex flex-1 min-w-0 items-center gap-3">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" />
              <span className="min-w-0"><span className="flex items-center gap-1 font-bold"><span className="truncate">{profile.displayName}</span><LiveVerifiedBadge uid={profile.uid} size={16} /></span><span className="block text-xs text-neutral-500">View your profile</span></span>
            </Link>
            <Link to="/verification" aria-label="Verification badge" className="h-10 w-10 flex items-center justify-center text-brand"><BadgeCheck className="w-6 h-6" /></Link>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {actions.map(([label, to, Icon]) => (
            <Link key={label} to={to} className={`${card} p-3 space-y-2 active:scale-[0.98]`}>
              <Icon className="w-6 h-6 text-brand" /><span className="block text-sm font-semibold">{label}</span>
            </Link>
          ))}
        </div>
        <button type="button" onClick={() => setMore(!more)} className="w-full h-10 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-sm font-semibold">{more ? 'See less' : 'See more'}</button>
        <Group icon={HelpCircle} title="Help and support">
          <p className="px-4 py-3 text-sm text-neutral-500">To report a post or account, open its menu and choose Report. Privacy and blocking are under Settings & Privacy.</p>
        </Group>
        <Group icon={Settings} title="Settings & Privacy">
          <Link to="/settings" className={row}>All settings</Link>
          <div className="flex gap-2 px-4 pb-3" role="group" aria-label="Theme">
            {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
              <button key={m} type="button" aria-pressed={themeMode === m} onClick={() => theme(m)}
                className={`flex-1 h-9 rounded-lg text-xs font-semibold ${themeMode === m ? 'bg-brand-solid text-white' : 'bg-neutral-100 dark:bg-neutral-800'}`}>
                {m === 'system' ? 'Auto' : m === 'dark' ? 'Dark' : 'Light'}
              </button>
            ))}
          </div>
        </Group>
        {adminRole && ADMIN_URL && (
          <Group icon={Shield} title="Admin Console"><a href={ADMIN_URL} className={row}>Open Admin Console</a></Group>
        )}
        {profile && (
          <button type="button" onClick={async () => { await logout(); navigate('/discover'); }} className={`${card} ${row} text-red-600`}>
            <LogOut className="w-5 h-5" /> Log out
          </button>
        )}
      </div>
    </AppShell>
  );
}
