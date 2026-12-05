import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const authVal = { firebaseUser: { uid: 'me' }, profile: { uid: 'me' }, settings: {}, blockedUids: ['blocked1'] };
vi.mock('@/src/contexts/AuthContext', () => ({ useAuth: () => authVal }));
const u = (uid: string) => ({ user: { uid, displayName: uid, username: uid }, reasons: [], score: 1 });
const getFriendSuggestions = vi.fn(async () => ({
  config: { cardsPerSlot: 2 },
  items: [u('a'), u('me'), u('a'), u('blocked1'), u('b')],
  fromCache: false,
}));
vi.mock('@/src/lib/friendSuggestions', () => ({
  getFriendSuggestions: (...a: any[]) => (getFriendSuggestions as any)(...a),
  getSuggestionConfig: vi.fn(async () => ({ cardsPerSlot: 2 })),
  addFriendFromSuggestion: vi.fn(), undoFriendRequestFromSuggestion: vi.fn(), removeSuggestionFromCache: vi.fn(),
}));
vi.mock('@/src/lib/suggestionDismissals', () => ({ dismissSuggestion: vi.fn(async () => {}), loadDismissedSuggestionIds: vi.fn(async () => []) }));

import { useFriendSuggestions } from '@/src/lib/useFriendSuggestions';

describe('useFriendSuggestions', () => {
  it('returns each user once and never yourself or blocked users; loads once', async () => {
    const { result } = renderHook(() => useFriendSuggestions(24));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((i) => i.user.uid)).toEqual(['a', 'b']);
    expect(getFriendSuggestions).toHaveBeenCalledTimes(1);
  });
  it('dismissing removes the user immediately and does not trigger another network load', async () => {
    getFriendSuggestions.mockClear();
    const { result } = renderHook(() => useFriendSuggestions(24));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await result.current.dismiss('a');
    await waitFor(() => expect(result.current.items.map((i) => i.user.uid)).toEqual(['b']));
    expect(getFriendSuggestions).toHaveBeenCalledTimes(1);
  });
});
