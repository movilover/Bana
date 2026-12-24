import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  Compass,
  Film,
  Home,
  PlayCircle,
  Users,
  ShoppingBag,
  MessageSquare,
  Bell,
  BarChart3,
  User,
  Plus,
  Search,
  Settings,
  Megaphone,
  ShieldCheck,
  AlertCircle,
  Bookmark,
  X,
  MoreVertical,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/contexts/ToastContext';
import { BanaLogo } from '@/src/components/common/BanaLogo';
import { Avatar } from '@/src/components/common/Avatar';
import { CreateModal, CreateMode } from '@/src/components/create/CreateModal';
import { SearchPopup } from '@/src/components/layout/SearchPopup';
import { NotificationPopup } from '@/src/components/layout/NotificationPopup';
import { ProfileDropdown } from '@/src/components/layout/ProfileDropdown';

// Separate admin site (own GitHub repo). Link shows only for admins and only if VITE_ADMIN_URL is set.
const ADMIN_URL: string = (import.meta.env.VITE_ADMIN_URL || '').trim();

interface AppShellProps {
  children: React.ReactNode;
  fullBleed?: boolean;
}

export function AppShell({ children, fullBleed = false }: AppShellProps) {
  const {
    firebaseUser,
    loading: authLoading,
    profile,
    adminRole,
    platformSettings,
    unreadMessages,
    unreadNotifications,
    firestoreWarning,
    resendVerification,
    refreshProfile,
    openAuthModal,
  } = useAuth();
  const toast = useToast();
  // While Firebase is still resolving the session (or the profile is loading), show a neutral placeholder
  // instead of a "Sign In" button that would flip into an avatar a moment later.
  const authPending = authLoading || (!!firebaseUser && !profile);
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<CreateMode>('text');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [dismissBanner, setDismissBanner] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);

  const location = useLocation();
  const headerActionsRef = useRef<HTMLDivElement | null>(null);

  // Close popups on route change or outside click
  useEffect(() => {
    setNotifOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (headerActionsRef.current && !headerActionsRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const navItems = [
    { to: '/discover', label: 'Discover', icon: Compass },
    ...(platformSettings.enableReels !== false ? [{ to: '/reels', label: 'Reels', icon: Film }] : []),
    ...(platformSettings.enableReels !== false ? [{ to: '/videos', label: 'Videos', icon: PlayCircle }] : []),
    ...(platformSettings.enableCommunities !== false ? [{ to: '/communities', label: 'Communities', icon: Users }] : []),
    ...(platformSettings.enableMarketplace !== false ? [{ to: '/market', label: 'BANA Market', icon: ShoppingBag }] : []),
    ...(platformSettings.enableMessaging !== false
      ? [{ to: '/messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages }]
      : []),
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadNotifications },
    { to: '/saved', label: 'Saved', icon: Bookmark },
    ...(platformSettings.enableMonetization !== false
      ? [{ to: '/creator-studio', label: 'Creator Studio', icon: BarChart3 }]
      : []),
    {
      to: profile ? `/profile/${profile.username}` : '/login',
      label: 'My Profile',
      icon: User,
    },
  ];

  const isReelsRoute = location.pathname === '/reels';
  // On Home only, Messenger leaves the header after scrolling and floats bottom-right.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 80);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [location.pathname]);
  const floatMessenger = location.pathname === '/' && scrolled;

  return (
    <div className="min-h-dvh bg-white dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50 flex flex-col lg:flex-row">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:w-[252px] lg:flex-col lg:fixed lg:inset-y-0 border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 z-30">
        <div className="h-16 px-5 flex items-center border-b border-neutral-100 dark:border-neutral-900">
          <Link to="/discover">
            <BanaLogo />
          </Link>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const requiresAuth =
              ['/messages', '/notifications', '/saved', '/creator-studio'].includes(item.to) ||
              item.label === 'My Profile';
            return (
              <NavLink
                key={item.label}
                to={item.to}
                onClick={(e) => {
                  if (requiresAuth && !firebaseUser) {
                    e.preventDefault();
                    openAuthModal(`Sign in to open ${item.label}.`);
                  }
                }}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-brand-solid text-white shadow-sm'
                      : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-rose-600 text-white tabular-nums">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}

          <div className="pt-3 mt-3 border-t border-neutral-100 dark:border-neutral-900 space-y-1">
            {platformSettings.enableAds !== false && (
              <NavLink
                to="/advertise"
                onClick={(e) => {
                  if (!firebaseUser) {
                    e.preventDefault();
                    openAuthModal('Sign in to access BANA Ads Manager.');
                  }
                }}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-solid text-white shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                  }`
                }
              >
                <Megaphone className="w-[18px] h-[18px]" />
                <span>Ads Manager</span>
              </NavLink>
            )}
            <NavLink
              to="/settings"
              onClick={(e) => {
                if (!firebaseUser) {
                  e.preventDefault();
                  openAuthModal('Sign in to manage your BANA account settings.');
                }
              }}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-solid text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900'
                }`
              }
            >
              <Settings className="w-[18px] h-[18px]" />
              <span>Settings</span>
            </NavLink>
            {adminRole && ADMIN_URL && (
              <a
                href={ADMIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors text-brand dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
              >
                <ShieldCheck className="w-[18px] h-[18px]" />
                <span>Admin Console</span>
              </a>
            )}
          </div>
        </nav>

        <div className="p-4 border-t border-neutral-100 dark:border-neutral-900 space-y-3">
          <button
            type="button"
            onClick={() => {
              if (!firebaseUser) return openAuthModal('Sign in to create posts, reels, stories, polls, or voice notes.');
              if (profile && profile.accountStatus !== 'active') {
                toast.error(
                  profile.accountRestrictionNote ||
                    `Your account is currently ${profile.accountStatus}. Publishing actions are disabled.`
                );
                return;
              }
              if (platformSettings.maintenanceMode && !adminRole) {
                toast.error(platformSettings.maintenanceMessage || 'BANA is currently in maintenance mode.');
                return;
              }
              setCreateMode('text');
              setCreateOpen(true);
            }}
            className="w-full h-11 rounded-xl bg-brand-solid text-white font-display font-semibold text-sm flex items-center justify-center gap-2 hover:bg-brand-solid-hover shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            Create
          </button>

          {profile ? (
            <Link
              to={`/profile/${profile.username}`}
              className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
            >
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{profile.displayName}</p>
                <p className="text-[11px] text-neutral-500 truncate">@{profile.username}</p>
              </div>
            </Link>
          ) : authPending ? (
            <div className="flex items-center gap-2.5 p-1.5 animate-pulse" aria-hidden="true">
              <div className="h-8 w-8 rounded-full bg-neutral-200 dark:bg-neutral-800" />
              <div className="space-y-1.5">
                <div className="h-2.5 w-24 rounded bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-2 w-16 rounded bg-neutral-200 dark:bg-neutral-800" />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('Sign in or create a BANA account to interact.')}
              className="block w-full text-center py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-semibold hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors"
            >
              Sign In / Sign Up
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 lg:pl-[252px] flex flex-col min-h-dvh bg-neutral-100 dark:bg-neutral-950">
        {/* Top Header (Hidden on immersive Reels mobile view) */}
        {!isReelsRoute && (
          <header className="sticky top-0 z-20 h-14 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 lg:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 lg:hidden">
              <Link to="/discover" aria-label="BANA home">
                <BanaLogo />
              </Link>
            </div>

            {/* Desktop Search Trigger Bar -> Opens SearchPopup */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden sm:flex items-center justify-between flex-1 max-w-md h-9 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-xs text-neutral-500 dark:text-neutral-400 hover:border-neutral-300 dark:hover:border-neutral-700 transition-colors"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                <span className="truncate">Search BANA posts, people, communities...</span>
              </span>
              <kbd className="hidden md:inline-block font-mono text-[10px] text-neutral-400 px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
                ⌘K
              </kbd>
            </button>

            <div ref={headerActionsRef} className="relative flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Open global search"
                className="sm:hidden h-9 w-9 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center hover:bg-neutral-200/80 dark:hover:bg-neutral-800 transition-colors"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>

              <Link to="/app" aria-label="Download the app" title="Download the app"
                className="h-9 w-9 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
                <Download className="w-[18px] h-[18px]" />
              </Link>

              {platformSettings.enableMessaging !== false && [false, true].map((floating) => {
                const shown = floating === floatMessenger;
                const link = (
                  <Link key={String(floating)} to="/messages" aria-label="Messenger" aria-hidden={!shown} tabIndex={shown ? 0 : -1}
                    onClick={(e) => {
                      if (!firebaseUser) {
                        e.preventDefault();
                        openAuthModal('Sign in to open BANA Messenger.');
                      }
                    }}
                    className={`rounded-full flex items-center justify-center transition-all duration-300 ${
                      floating
                        ? 'fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 h-14 w-14 bg-brand-solid text-white shadow-xl'
                        : 'relative h-9 bg-neutral-100 dark:bg-neutral-900'
                    } ${shown ? `opacity-100 scale-100 ${floating ? '' : 'w-9'}` : `opacity-0 scale-50 pointer-events-none ${floating ? 'translate-y-4' : 'w-0 -ml-1.5'}`}`}>
                    <svg viewBox="0 0 24 24" className={floating ? 'w-7 h-7' : 'w-5 h-5'} aria-hidden="true">
                      <path fill="currentColor" d="M12 2C6.4 2 2 6.1 2 11.6c0 2.9 1.2 5.4 3.2 7.1V22l3-1.7c1.2.4 2.4.6 3.8.6 5.6 0 10-4.100 10-9.300S17.600 2 12 2Zm1 12.4-2.6-2.700-4.900 2.700 5.4-5.700 2.600 2.7 4.900-2.700Z" fillRule="evenodd" />
                    </svg>
                    {shown && unreadMessages > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white ring-2 ring-white dark:ring-neutral-950 text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {unreadMessages > 99 ? '99+' : unreadMessages}
                      </span>
                    )}
                  </Link>
                );
                return floating ? <React.Fragment key="float">{createPortal(link, document.body)}</React.Fragment> : link;
              })}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (!firebaseUser) {
                      openAuthModal('Sign in to view your notifications.');
                      return;
                    }
                    setProfileMenuOpen(false);
                    setNotifOpen((o) => !o);
                  }}
                  aria-label="Notifications"
                  aria-expanded={notifOpen}
                  className={`relative h-9 w-9 rounded-full flex items-center justify-center transition-colors ${
                    notifOpen
                      ? 'bg-brand/15 text-brand'
                      : 'bg-neutral-100 dark:bg-neutral-900 hover:bg-neutral-200/80 dark:hover:bg-neutral-800'
                  }`}
                >
                  <Bell className="w-[18px] h-[18px]" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white ring-2 ring-white dark:ring-neutral-950 text-[10px] font-bold leading-none flex items-center justify-center tabular-nums">
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </span>
                  )}
                </button>
                <NotificationPopup isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
              </div>

              {profile ? (
                <>
                  <Link to={`/profile/${profile.username}`} aria-label="My profile" className="ml-0.5 rounded-full">
                    <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" />
                  </Link>
                  <div className="relative -mr-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        setProfileMenuOpen((o) => !o);
                      }}
                      aria-label="Open menu"
                      aria-expanded={profileMenuOpen}
                      className="h-9 w-7 rounded-lg flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900 active:scale-95 transition"
                    >
                      <MoreVertical className="w-[18px] h-[18px]" />
                    </button>
                    <ProfileDropdown isOpen={profileMenuOpen} onClose={() => setProfileMenuOpen(false)} />
                  </div>
                </>
              ) : authPending ? (
                <div className="ml-1 h-8 w-8 rounded-full bg-neutral-200 dark:bg-neutral-800 animate-pulse" aria-hidden="true" />
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('Sign in to view your profile and interact on BANA.')}
                  className="ml-1 px-3.5 py-1.5 rounded-xl bg-brand-solid text-white text-xs font-semibold hover:bg-brand-solid-hover transition-colors"
                >
                  Sign In
                </button>
              )}
            </div>
          </header>
        )}

        {/* Platform Announcement Banner */}
        {platformSettings.announcementEnabled && platformSettings.announcementMessage && (
          <div
            className={`border-b px-4 py-2 text-xs flex items-center gap-2 ${
              platformSettings.announcementSeverity === 'alert'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                : platformSettings.announcementSeverity === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
            }`}
          >
            <Megaphone className="w-4 h-4 shrink-0" />
            <span className="font-medium">{platformSettings.announcementMessage}</span>
          </div>
        )}

        {/* Maintenance mode banner for non-admins */}
        {platformSettings.maintenanceMode && !adminRole && (
          <div className="bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>
              <strong>{platformSettings.platformName} Maintenance Mode:</strong>{' '}
              {platformSettings.maintenanceMessage ||
                'Some posting and marketplace actions may be temporarily paused while updates run.'}
            </span>
          </div>
        )}

        {/* Account Standing / Restriction Banner */}
        {profile && (profile.accountStatus !== 'active' || profile.messagingRestricted) && (
          <div className="bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900 px-4 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>
              <strong>
                {profile.accountStatus !== 'active'
                  ? `Account ${profile.accountStatus === 'banned' ? 'Deactivated' : 'Suspended'}:`
                  : 'Messaging Restricted:'}
              </strong>{' '}
              {profile.accountRestrictionNote ||
                (profile.accountStatus !== 'active'
                  ? 'Posting, commenting, messaging, and marketplace actions are restricted.'
                  : 'Sending new messages is currently restricted on this account.')}
            </span>
          </div>
        )}

        {/* Verification or Firestore setup notice */}
        {!dismissBanner && (firestoreWarning || (firebaseUser && !firebaseUser.emailVerified && firebaseUser.providerData[0]?.providerId === 'password')) && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
              <span className="truncate">
                {firestoreWarning || 'Please verify your email address to unlock posting, comments, and marketplace listings.'}
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              {firebaseUser && !firebaseUser.emailVerified && firebaseUser.providerData[0]?.providerId === 'password' && (
                <>
                  {!verificationSent ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await resendVerification();
                        setVerificationSent(true);
                      }}
                      className="font-semibold underline whitespace-nowrap"
                    >
                      Resend Email
                    </button>
                  ) : (
                    <span className="font-medium">Sent</span>
                  )}
                  <button
                    type="button"
                    onClick={() => refreshProfile()}
                    className="font-semibold underline whitespace-nowrap"
                  >
                    Refresh Status
                  </button>
                </>
              )}
              <button type="button" onClick={() => setDismissBanner(true)} className="p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Page Viewport */}
        <main className={`flex-1 ${fullBleed ? '' : 'pb-20 lg:pb-8'}`}>
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation (<= 15% sticky height cap) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 pb-safe bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-t border-neutral-200/80 dark:border-neutral-800 shadow-[0_-4px_16px_rgba(0,0,0,0.04)] grid grid-cols-5 items-center px-1">
          <NavLink
            to="/discover"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <Home className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Home</span>
          </NavLink>

        {platformSettings.enableReels !== false ? (
          <NavLink
            to="/reels"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <Film className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Reels</span>
          </NavLink>
        ) : (
          <NavLink
            to="/saved"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <Bookmark className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Saved</span>
          </NavLink>
        )}

        <button
          type="button"
          onClick={() => {
            if (!firebaseUser) return openAuthModal('Sign in to create posts, reels, stories, polls, or voice notes.');
            if (profile && profile.accountStatus !== 'active') {
              toast.error(
                profile.accountRestrictionNote ||
                  `Your account is currently ${profile.accountStatus}. Publishing actions are disabled.`
              );
              return;
            }
            if (platformSettings.maintenanceMode && !adminRole) {
              toast.error(platformSettings.maintenanceMessage || 'BANA is currently in maintenance mode.');
              return;
            }
            setCreateMode('text');
            setCreateOpen(true);
          }}
          aria-label="Create post"
          className={`mx-auto -mt-3 h-12 w-12 rounded-full flex items-center justify-center shadow-lg ring-4 ring-white dark:ring-neutral-950 active:scale-95 transition-transform ${
            location.pathname.startsWith('/messages')
              ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 shadow-black/20'
              : 'bg-brand-solid text-white shadow-brand/30'
          }`}
        >
          <Plus className="w-5 h-5" />
        </button>

        {platformSettings.enableCommunities !== false ? (
          <NavLink
            to="/communities"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <Users className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Groups</span>
          </NavLink>
        ) : (
          <NavLink
            to="/notifications"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <Bell className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Alerts</span>
          </NavLink>
        )}

        {platformSettings.enableMarketplace !== false ? (
          <NavLink
            to="/market"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <ShoppingBag className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Marketplace</span>
          </NavLink>
        ) : (
          <NavLink
            to={profile ? `/profile/${profile.username}` : '/login'}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 h-14 transition-colors ${
                isActive ? 'text-brand dark:text-blue-400 [&_svg]:stroke-[2.4] [&_svg]:scale-110' : 'text-neutral-500 dark:text-neutral-400 [&_svg]:stroke-[1.8]'
              }`
            }
          >
            <User className="w-5 h-5 transition-transform" />
            <span className="text-[10px] font-medium">Profile</span>
          </NavLink>
        )}
      </nav>

      <CreateModal
        isOpen={createOpen}
        initialMode={createMode}
        startWithChooser
        onClose={() => setCreateOpen(false)}
      />

      <SearchPopup
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}
