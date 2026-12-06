import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const ME = 'me';
const state: any = { messages: [], convs: [], failMessages: false };

vi.mock('@/src/contexts/AuthContext', () => ({
  useAuth: () => ({
    firebaseUser: { uid: ME },
    profile: { uid: ME, username: 'me', displayName: 'Me', avatarUrl: '' },
    settings: { showReadReceipts: true },
    platformSettings: { enableMessaging: true },
    updateLocalSettings: vi.fn(),
  }),
}));
vi.mock('@/src/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedMessengerTheme: 'light', messengerTheme: 'light' }) }));
vi.mock('@/src/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock('@/src/contexts/CallContext', () => ({
  useCall: () => ({ startCall: vi.fn(), startGroupCall: vi.fn(), joinGroupCall: vi.fn(), activeGroupRoomsByConversation: {} }),
}));
vi.mock('@/src/components/layout/AppShell', () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/src/components/messenger/GroupManageModal', () => ({ GroupManageModal: () => null }));
vi.mock('@/src/components/feed/StoryCarousel', () => ({ StoryCarousel: () => null }));
vi.mock('@/src/components/create/CreateModal', () => ({ CreateModal: () => null }));
vi.mock('@/src/components/messenger/CallHistoryView', () => ({ CallHistoryView: () => null }));
vi.mock('@/src/components/voice/VoiceRecorderAndPlayer', () => ({ VoicePlayer: () => null, VoiceRecorder: () => null }));
vi.mock('@/src/components/common/ReportDialog', () => ({ ReportDialog: () => null }));
vi.mock('@/src/components/common/LiveVerifiedBadge', () => ({ LiveVerifiedBadge: () => null }));
vi.mock('@/src/lib/webrtcCalling', () => ({ checkPairBlockedAndPrivacy: vi.fn(async () => ({ status: 'allowed' })) }));
vi.mock('@/src/lib/socialGraph', () => ({ createSocialNotification: vi.fn() }));
vi.mock('@/src/lib/calling/realtimeClient', () => ({ realtimeSocket: { connect: vi.fn(), on: vi.fn(), off: vi.fn(), emit: vi.fn() } }));
vi.mock('@/src/firebase', () => ({ db: {}, storage: {}, auth: {} }));
vi.mock('firebase/firestore');
vi.mock('firebase/storage');
vi.mock('@/src/lib/firestoreQuery', () => ({
  sortByCreatedAtDesc: () => 0,
  sortByCreatedAtAsc: () => 0,
  subscribeWithIndexFallback: (opts: any) => {
    // conversations query is first used with 'updatedAt'; messages query supplies a comparator named sortByCreatedAtDesc.
    const isMessages = opts.comparator && opts.comparator.length === 0;
    queueMicrotask(() => {
      if (isMessages) {
        if (state.failMessages) opts.onError(new Error('boom'));
        else opts.onData([...state.messages].reverse());
      } else {
        opts.onData(state.convs);
      }
    });
    return () => {};
  },
}));

import { MessengerPage } from '@/src/pages/MessengerPage';
import * as fs from 'firebase/firestore';

const ts = (n: number) => ({ toMillis: () => n, seconds: n / 1000 });
const conv = {
  id: 'c1', isGroup: false, participantIds: [ME, 'peer'], unreadCounts: {}, updatedAt: ts(5),
  participantMeta: { peer: { displayName: 'Peer Person', avatarUrl: '' }, [ME]: { displayName: 'Me', avatarUrl: '' } },
  lastMessageText: 'hello', lastMessageSenderId: 'peer',
};
const msg = (id: string, sender: string, text: string, extra: any = {}) => ({
  id, conversationId: 'c1', senderId: sender, type: 'text', text, createdAt: ts(Number(id.replace(/\D/g, '')) * 1000),
  readBy: [sender], deliveredTo: [sender], ...extra,
});

const mount = () =>
  render(
    <MemoryRouter initialEntries={['/messages/c1']}>
      <Routes><Route path="/messages/:conversationId" element={<MessengerPage />} /></Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  localStorage.clear();
  state.failMessages = false;
  state.convs = [conv];
  state.messages = [
    msg('m1', 'peer', 'Hi there'),
    msg('m2', ME, 'My question', { readBy: [ME, 'peer'], deliveredTo: [ME, 'peer'] }),
    msg('m3', 'peer', 'An answer', { replyToId: 'm2', replyPreview: 'image' }),
  ];
  (fs.getDoc as any).mockResolvedValue({ exists: () => false });
  (fs.updateDoc as any).mockResolvedValue(undefined);
  (fs.getDocs as any).mockResolvedValue({ docs: [] });
  (fs.doc as any).mockImplementation((_d: any, c: string, id: string) => ({ c, id }));
  (fs.collection as any).mockImplementation((_d: any, c: string) => ({ c }));
  (fs.arrayUnion as any).mockImplementation((...a: any[]) => a);
  (fs.serverTimestamp as any).mockImplementation(() => 'TS');
  (fs.onSnapshot as any).mockImplementation(() => () => {});
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

describe('Messenger', () => {
  it('renders the conversation with messages, a friendly reply label and the Seen avatar on my last read message', async () => {
    mount(); await flush();
    expect(screen.getByText('Hi there')).toBeTruthy();
    expect(screen.getByText('My question')).toBeTruthy();
    expect(screen.getByText(/Replying to: Photo/)).toBeTruthy(); // 'image' stored value shown as "Photo"
    expect(screen.getAllByLabelText('Seen').length).toBe(1);
  });

  it('long press opens the action sheet; Reply shows a preview above the composer which can be cancelled', async () => {
    vi.useFakeTimers();
    mount(); await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const bubble = screen.getByText('Hi there').closest('div[style]') as HTMLElement;
    fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 });
    act(() => { vi.advanceTimersByTime(520); });
    expect(screen.getByRole('dialog', { name: /message actions/i })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /reply/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/Replying to: Hi there/)).toBeTruthy();
    vi.useRealTimers();
  });

  it('a short touch does NOT open the sheet', async () => {
    vi.useFakeTimers();
    mount(); await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const bubble = screen.getByText('Hi there').closest('div[style]') as HTMLElement;
    fireEvent.pointerDown(bubble, { pointerType: 'touch', clientX: 5, clientY: 5 });
    act(() => { vi.advanceTimersByTime(100); });
    fireEvent.pointerUp(bubble, { pointerType: 'touch' });
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.queryByRole('dialog')).toBeNull();
    vi.useRealTimers();
  });

  it('Delete for me hides the message on this device only (no database write) and persists it', async () => {
    mount(); await flush();
    const bubble = screen.getByText('Hi there').closest('div[style]') as HTMLElement;
    fireEvent.contextMenu(bubble);
    fireEvent.click(screen.getByRole('button', { name: /delete for me/i }));
    (fs.updateDoc as any).mockClear();
    fireEvent.click(screen.getAllByRole('button', { name: /delete for me/i }).pop()!); // confirm dialog
    await flush();
    expect(screen.queryByText('Hi there')).toBeNull();
    expect(JSON.parse(localStorage.getItem('bana.hiddenMessages.me')!)).toContain('m1');
    const deleteWrites = (fs.updateDoc as any).mock.calls.filter((c: any[]) => c[1] && c[1].isDeleted);
    expect(deleteWrites.length).toBe(0);
  });

  it('Delete for everyone is offered only on my own messages', async () => {
    mount(); await flush();
    fireEvent.contextMenu(screen.getByText('Hi there').closest('div[style]') as HTMLElement);
    expect(screen.queryByRole('button', { name: /delete for everyone/i })).toBeNull();
    fireEvent.click(screen.getByRole('dialog').parentElement!); // overlay closes
    fireEvent.contextMenu(screen.getByText('My question').closest('div[style]') as HTMLElement);
    expect(screen.getByRole('button', { name: /delete for everyone/i })).toBeTruthy();
  });

  it('shows an error with Retry when messages cannot load', async () => {
    state.failMessages = true;
    mount(); await flush();
    expect(screen.getByRole('alert').textContent).toMatch(/could not be loaded|offline/i);
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });

  it('composer input is 16px on mobile (prevents iOS zoom) and root uses the visible-viewport height', async () => {
    const { container } = mount(); await flush();
    const input = screen.getByPlaceholderText('Write a message...') as HTMLInputElement;
    expect(input.className).toMatch(/text-base/);
    expect(input.getAttribute('enterkeyhint')).toBe('send');
    expect((container.querySelector('[style*="--bana-vvh"]') as HTMLElement)).toBeTruthy();
  });
});
