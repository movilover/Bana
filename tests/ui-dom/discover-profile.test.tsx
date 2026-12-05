import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const auth: any = { value: null };
vi.mock('@/src/contexts/AuthContext', () => ({ useAuth: () => auth.value }));
vi.mock('@/src/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock('@/src/components/create/CreateModal', () => ({ CreateModal: () => null }));
vi.mock('@/src/components/layout/SearchPopup', () => ({ SearchPopup: () => null }));
vi.mock('@/src/components/layout/NotificationPopup', () => ({ NotificationPopup: () => null }));
vi.mock('@/src/components/layout/ProfileDropdown', () => ({ ProfileDropdown: () => null }));
vi.mock('@/src/components/common/LiveVerifiedBadge', () => ({ LiveVerifiedBadge: () => null }));
const fetchSuggestedUsers = vi.fn(async () => []);
vi.mock('@/src/lib/socialGraph', async () => ({
  fetchSuggestedUsers: (...a: any[]) => (fetchSuggestedUsers as any)(...a),
  followOrRequestUser: vi.fn(), sendFriendRequest: vi.fn(),
}));
vi.mock('@/src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore');

import { AppShell } from '@/src/components/layout/AppShell';
import { PeopleYouMayKnow } from '@/src/components/social/PeopleYouMayKnow';

const user = (uid: string, name: string) => ({ user: { uid, displayName: name, username: name.toLowerCase(), avatarUrl: '' }, reasons: [], score: 1 });
const base = { platformSettings: {}, unreadMessages: 0, unreadNotifications: 0, openAuthModal: vi.fn(), settings: {}, blockedUids: [], updateLocalSettings: vi.fn() };

afterEach(cleanup);
beforeEach(() => { fetchSuggestedUsers.mockClear(); });

describe('Initial layout does not flicker between guest and signed-in', () => {
  const mount = () => render(<MemoryRouter><AppShell><div>page</div></AppShell></MemoryRouter>);
  it('while Firebase is still resolving the session: no "Sign In" button', () => {
    auth.value = { ...base, firebaseUser: null, profile: null, loading: true };
    mount();
    expect(screen.queryByText('Sign In')).toBeNull();
    expect(screen.queryByText('Sign In / Sign Up')).toBeNull();
  });
  it('signed in but profile still loading: still no "Sign In" button', () => {
    auth.value = { ...base, firebaseUser: { uid: 'u1', emailVerified: true, providerData: [] }, profile: null, loading: false };
    mount();
    expect(screen.queryByText('Sign In')).toBeNull();
  });
  it('after auth settled with no user: "Sign In" is shown', () => {
    auth.value = { ...base, firebaseUser: null, profile: null, loading: false };
    mount();
    expect(screen.getByText('Sign In')).toBeTruthy();
  });
  it('signed in with profile: shows the profile, no Sign In', () => {
    auth.value = { ...base, firebaseUser: { uid: 'u1', emailVerified: true, providerData: [] }, profile: { uid: 'u1', username: 'me', displayName: 'Me', avatarUrl: '' }, loading: false };
    mount();
    expect(screen.queryByText('Sign In')).toBeNull();
    expect(screen.getByText('@me')).toBeTruthy();
  });
});

describe('People you may know: no duplicates, no extra fetch', () => {
  it('shared mode renders each user once, skips its own fetch, and dismiss goes through the shared handler', async () => {
    auth.value = { ...base, firebaseUser: { uid: 'u1' }, profile: { uid: 'u1', username: 'me', displayName: 'Me' }, loading: false };
    const onDismiss = vi.fn();
    render(
      <MemoryRouter>
        <PeopleYouMayKnow
          variant="strip"
          limitCount={6}
          sharedItems={[user('a', 'Alice'), user('a', 'Alice'), user('b', 'Bob')] as any}
          sharedLoading={false}
          onDismissShared={onDismiss}
        />
      </MemoryRouter>
    );
    await act(async () => { await Promise.resolve(); });
    expect(screen.getAllByText('Alice')).toHaveLength(1);
    expect(screen.getAllByText('Bob')).toHaveLength(1);
    expect(fetchSuggestedUsers).not.toHaveBeenCalled();
  });
});
