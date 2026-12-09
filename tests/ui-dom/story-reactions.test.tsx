import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { StoryReactionBar } from '@/src/components/feed/StoryReactionBar';

const floating = () => document.body.querySelectorAll('.bana-story-float').length;

function setup(signedIn = true) {
  const onCommit = vi.fn();
  const onNeedAuth = vi.fn();
  const onHoldChange = vi.fn();
  render(
    <StoryReactionBar current={null} counts={null} signedIn={signedIn} onNeedAuth={onNeedAuth} onCommit={onCommit} onHoldChange={onHoldChange} />
  );
  return { onCommit, onNeedAuth, onHoldChange };
}

describe('StoryReactionBar', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows the seven reactions in order', () => {
    setup();
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Like', 'Love', 'Haha', 'Care', 'Wow', 'Sad', 'Angry']);
  });

  it('a quick tap commits once as a toggle', () => {
    const { onCommit, onHoldChange } = setup();
    const love = screen.getByLabelText('Love');
    fireEvent.pointerDown(love);
    act(() => void vi.advanceTimersByTime(100));
    fireEvent.pointerUp(love);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('love', 'toggle');
    expect(onHoldChange).toHaveBeenNthCalledWith(1, true);
    expect(onHoldChange).toHaveBeenLastCalledWith(false);
  });

  it('keeps floating reactions while held and stops creating them the moment it is released', () => {
    const { onCommit } = setup();
    const angry = screen.getByLabelText('Angry');
    fireEvent.pointerDown(angry);
    act(() => void vi.advanceTimersByTime(1000));
    const whileHeld = floating();
    expect(whileHeld).toBeGreaterThan(5);

    fireEvent.pointerUp(angry);
    const atRelease = floating();
    act(() => void vi.advanceTimersByTime(1000));
    expect(floating()).toBeLessThanOrEqual(atRelease); // nothing new after release
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('angry', 'set');
  });

  it('asks a signed-out visitor to sign in and shows no animation', () => {
    const { onCommit, onNeedAuth } = setup(false);
    const like = screen.getByLabelText('Like');
    fireEvent.pointerDown(like);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.pointerUp(like);
    expect(onNeedAuth).toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(floating()).toBe(0);
  });

  it('a cancelled press (scroll / system gesture) saves nothing', () => {
    const { onCommit } = setup();
    const wow = screen.getByLabelText('Wow');
    fireEvent.pointerDown(wow);
    act(() => void vi.advanceTimersByTime(400));
    fireEvent.pointerCancel(wow);
    expect(onCommit).not.toHaveBeenCalled();
  });
});
