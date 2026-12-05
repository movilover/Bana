import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import * as fs from 'firebase/firestore';

const authValue = { firebaseUser: { uid: 'u1' }, profile: { uid: 'u1', username: 'u', displayName: 'U', avatarUrl: '' }, openAuthModal: vi.fn() };
vi.mock('@/src/contexts/AuthContext', () => ({ useAuth: () => authValue }));
vi.mock('@/src/contexts/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock('@/src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore');
const fetchStories = vi.fn(async () => ({ items: [] }));
vi.mock('@/src/lib/firestoreQuery', () => ({ getDocsWithIndexFallback: (...a: any[]) => (fetchStories as any)(...a), sortByCreatedAtDesc: () => 0 }));
vi.mock('@/src/lib/firebasePlan', () => ({ readSessionCache: () => null, writeSessionCache: () => {} }));
vi.mock('@/src/components/feed/ReactionBar', () => ({ ReactionPickerButton: () => null }));

import { StoryCarousel } from '@/src/components/feed/StoryCarousel';
import { startUploadTask, updateUploadTask, completeUploadTask, failUploadTask, dismissUploadTask } from '@/src/lib/uploadTracker';

beforeEach(() => {
  (fs.getDocs as any).mockResolvedValue({ docs: [] });
  (fs.getDoc as any).mockResolvedValue({ exists: () => false });
});
afterEach(cleanup);

describe('Story upload progress ring', () => {
  it('shows live %, a ring that fills, success state, and refetches stories only after server confirmation', async () => {
    render(<StoryCarousel onAddStory={() => {}} />);
    await act(async () => { await Promise.resolve(); });
    const initialFetches = fetchStories.mock.calls.length;
    expect(screen.getByText('Your Story')).toBeTruthy();

    let id = '';
    act(() => { id = startUploadTask({ kind: 'story', fileName: 'story.jpg' }); });
    act(() => updateUploadTask(id, { pct: 40 }));
    expect(screen.getByText('Uploading 40%')).toBeTruthy();
    const ringCircles = document.querySelectorAll('svg circle');
    const fill = ringCircles[ringCircles.length - 1] as SVGCircleElement;
    const circ = 2 * Math.PI * 33;
    expect(Number(fill.getAttribute('stroke-dashoffset'))).toBeCloseTo(circ * 0.6, 1);
    expect(fetchStories.mock.calls.length).toBe(initialFetches); // not refreshed before completion

    await act(async () => { completeUploadTask(id); await Promise.resolve(); });
    expect(screen.getByText('Posted!')).toBeTruthy();
    expect(fetchStories.mock.calls.length).toBeGreaterThan(initialFetches); // refreshed after confirmation
    act(() => dismissUploadTask(id));
  });

  it('failed upload shows Failed (no success state)', () => {
    render(<StoryCarousel onAddStory={() => {}} />);
    let id = '';
    act(() => { id = startUploadTask({ kind: 'story', fileName: 's.jpg' }); });
    act(() => failUploadTask(id, 'x'));
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.queryByText('Posted!')).toBeNull();
    act(() => dismissUploadTask(id));
  });
});
