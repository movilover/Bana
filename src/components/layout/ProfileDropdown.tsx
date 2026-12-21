import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  User,
  Bookmark,
  PlayCircle,
  BarChart3,
  Settings,
  LogOut,
  Moon,
  Monitor,
  ShieldCheck,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useToast } from '@/src/contexts/ToastContext';
import type { ThemeMode } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';

// Separate admin site (own GitHub repo). Set VITE_ADMIN_URL to show the link to admins.
const ADMIN_URL: string = (import.meta.env.VITE_ADMIN_URL || '').trim();

export function ProfileDropdown({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { profile, adminRole, updateLocalSettings, logout } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const toast = useToast();
  const navigate = useNavigate();

  if (!isOpen || !profile) return null;

  const isDark =
    themeMode === 'dark' || (themeMode === 'system' && document.documentElement.classList.contains('dark'));

  const handleThemeChange = async (mode: ThemeMode) => {
    setThemeMode(mode);
    await updateLocalSettings({ themeMode: mode }).catch(() => {});
    toast.info(`Theme switched to ${mode}.`);
  };

  const handleLogout = async () => {
    onClose();
    await logout();
    toast.info('Signed out of BANA.');
    navigate('/discover');
  };

  return (
    <div
      role="menu"
      aria-label="Account menu"
      className="animate-dropdown-in absolute right-0 top-12 w-72 max-h-[75dvh] overflow-y-auto rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-2xl z-40"
    >
      {/* Profile header summary */}
      <Link
        to={`/profile/${profile.username}`}
        onClick={onClose}
        className="flex items-center gap-3 p-3.5 border-b border-neutral-100 dark:border-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors"
      >
        <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <p className="text-xs font-bold text-neutral-950 dark:text-white truncate">
              {profile.displayName}
            </p>
            <LiveVerifiedBadge uid={profile.uid} size={13} />
          </div>
          <p className="text-[11px] text-neutral-500 truncate">@{profile.username}</p>
        </div>
      </Link>

      <div>
        <Link to={`/profile/${profile.username}`} onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
          <User className="w-5 h-5" />
          My Profile
          <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
        </Link>
        <Link to="/settings" onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
          <Settings className="w-5 h-5" />
          Settings & Privacy
          <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
        </Link>
        <Link to="/saved" onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
          <Bookmark className="w-5 h-5" />
          Saved Posts & Videos
          <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
        </Link>
        <Link to="/videos" onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
          <PlayCircle className="w-5 h-5" />
          Videos
          <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
        </Link>
        <Link to="/creator-studio" onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
          <BarChart3 className="w-5 h-5" />
          Creator Studio
          <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
        </Link>
        {adminRole && ADMIN_URL && (
          <a href={ADMIN_URL} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center gap-3.5 px-4 h-12 border-b border-neutral-100 dark:border-neutral-800 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-900 active:bg-neutral-100">
            <ShieldCheck className="w-5 h-5" />
            Admin Console
            <ChevronRight className="w-4 h-4 ml-auto opacity-60" />
          </a>
        )}
      </div>

      <div className="px-4 py-2 border-b border-neutral-100 dark:border-neutral-800">
        <div className="flex items-center gap-3.5 h-9 text-[13px] font-semibold text-[#0b1b4d] dark:text-neutral-100">
          <Moon className="w-5 h-5" />
          Dark Mode
          <button
            type="button"
            role="switch"
            aria-label="Dark Mode"
            aria-checked={isDark}
            onClick={() => handleThemeChange(isDark ? 'light' : 'dark')}
            className={`ml-auto h-6 w-11 rounded-full p-0.5 transition-colors ${isDark ? 'bg-brand-solid' : 'bg-neutral-300'}`}
          >
            <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${isDark ? 'translate-x-5' : ''}`} />
          </button>
        </div>
        <button type="button" onClick={() => handleThemeChange('system')} className="ml-[34px] text-[11px] text-neutral-500 inline-flex items-center gap-1">
          <Monitor className="w-3 h-3" /> {themeMode === 'system' ? 'Auto is on' : 'Use Auto'}
        </button>
      </div>

      {/* Sign out */}
      <div className="p-1.5 border-t border-neutral-100 dark:border-neutral-900">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Log out
        </button>
      </div>
    </div>
  );
}
