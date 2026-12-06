import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

vi.mock('@/src/contexts/AuthContext', () => ({
  useAuth: () => ({ firebaseUser: { uid: 'u1', emailVerified: true }, profile: { username: 'u', displayName: 'U', avatarUrl: '' }, openAuthModal: vi.fn() }),
}));
vi.mock('@/src/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock('@/src/components/reels/ReelUploadModal', () => ({ ReelUploadModal: () => <div data-testid="reel-screen">REEL SCREEN</div> }));
vi.mock('@/src/components/voice/VoiceRecorderAndPlayer', () => ({ VoiceRecorder: () => <div>voice</div> }));
vi.mock('@/src/firebase', () => ({ db: {}, storage: {}, auth: {} }));
vi.mock('@/src/lib/hashtagSuggestions', () => ({
  warmHashtagIndex: vi.fn(),
  rememberPublishedHashtags: vi.fn(),
  suggestHashtags: vi.fn(async (q: string) =>
    [{ tag: 'dhaka', total: 12 }, { tag: 'dhanmondi', total: 5 }, { tag: 'food', total: 3 }].filter((t) => t.tag.startsWith(q))
  ),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), getDocs: vi.fn(async () => ({ docs: [] })),
  addDoc: vi.fn(), doc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), serverTimestamp: () => 'TS', onSnapshot: vi.fn(() => () => {}),
  Timestamp: { now: () => ({}) }, increment: vi.fn(), getDoc: vi.fn(),
}));

import { CreateModal } from '@/src/components/create/CreateModal';

afterEach(cleanup);
const base = { isOpen: true, onClose: () => {}, onCreated: () => {} } as any;
const text = () => document.body.textContent || '';

describe('Upload screens are strictly separated', () => {
  it('Post screen: post fields only, no Story/Reel UI', () => {
    render(<CreateModal {...base} initialMode="text" />);
    expect(text()).toContain('Create Post');
    expect(text()).toContain('Publish');
    expect(text()).toContain('Save Draft');
    expect(text()).not.toMatch(/Create Story|Publish Story|Reel|Sound|Video Title/);
    expect(screen.queryByRole('tab', { name: /story/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /reel/i })).toBeNull();
  });
  it('Story screen: story fields only', () => {
    render(<CreateModal {...base} initialMode="story" />);
    expect(text()).toContain('Create Story');
    expect(text()).toContain('Publish Story');
    expect(text()).not.toMatch(/Hashtags|Tag people|Discovery Category|Save Draft|Poll|Reel/);
  });
  it('Reel mode opens the dedicated Reel upload screen only', () => {
    render(<CreateModal {...base} initialMode="reel" />);
    expect(screen.getByTestId('reel-screen')).toBeTruthy();
    expect(text()).not.toMatch(/Create Post|Create Story/);
  });
  it('Chooser offers Post / Story / Reel and each opens its own screen', () => {
    const { unmount } = render(<CreateModal {...base} initialMode="text" startWithChooser />);
    expect(screen.getByText('Post')).toBeTruthy();
    expect(screen.getByText('Story')).toBeTruthy();
    expect(screen.getByText('Reel')).toBeTruthy();
    fireEvent.click(screen.getByText('Story').closest('button')!);
    expect(text()).toContain('Create Story');
    expect(text()).not.toMatch(/Create Post|Reel/);
    unmount();
    render(<CreateModal {...base} initialMode="text" startWithChooser />);
    fireEvent.click(screen.getByText('Reel').closest('button')!);
    expect(screen.getByTestId('reel-screen')).toBeTruthy();
  });
  it('Post kinds switcher offers only Post / Photos / Video (no Story, Reel, Poll or Voice)', () => {
    render(<CreateModal {...base} initialMode="text" />);
    for (const name of [/^post$/i, /photos/i, /video/i]) expect(screen.getByRole('tab', { name })).toBeTruthy();
    for (const name of [/story/i, /reel/i, /poll/i, /voice/i]) expect(screen.queryByRole('tab', { name })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /photos/i }));
    expect(text()).toContain('Add photos');
  });
  it('Post screen is Facebook-style: no separate Hashtags field, extras are folded into More options', () => {
    render(<CreateModal {...base} initialMode="text" />);
    expect(screen.getByLabelText('Post Visibility')).toBeTruthy();
    expect(screen.queryByPlaceholderText('dhaka, photography')).toBeNull();
    expect(text()).toContain('More options');
    expect(screen.getByLabelText('Back')).toBeTruthy();
  });
  it('Typing # shows matching hashtags and tapping one completes the word', async () => {
    render(<CreateModal {...base} initialMode="text" />);
    const box = screen.getByLabelText('Post text') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Nice day #dh', selectionStart: 12 } });
    const chip = await screen.findByRole('option', { name: /dhaka/i });
    expect(screen.getByRole('option', { name: /dhanmondi/i })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /food/i })).toBeNull();
    fireEvent.click(chip);
    expect((screen.getByLabelText('Post text') as HTMLTextAreaElement).value).toBe('Nice day #dhaka ');
  });
});
