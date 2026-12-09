import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const startCall = vi.fn();
vi.mock('@/src/firebase', () => ({ db: {}, storage: {}, auth: {} }));
vi.mock('firebase/firestore');
vi.mock('@/src/contexts/CallContext', () => ({ useCall: () => ({ startCall }) }));

import { CallHistoryCard, describeCall, formatCallDuration } from '@/src/components/messenger/CallCards';

const base = {
  id: 'c1',
  conversationId: 'conv1',
  callType: 'audio',
  callerId: 'me',
  callerName: 'Me',
  calleeId: 'bob',
  calleeName: 'Bob',
  status: 'ended',
  createdAt: { seconds: 1700000000 },
} as any;

describe('call history', () => {
  afterEach(() => {
    cleanup();
    startCall.mockClear();
  });

  it('formats real durations', () => {
    expect(formatCallDuration(45)).toBe('45 sec');
    expect(formatCallDuration(755)).toBe('12 min 35 sec');
    expect(formatCallDuration(3720)).toBe('1 hr 2 min');
  });

  it('completed call shows the stored duration, for both directions', () => {
    expect(describeCall({ ...base, durationSeconds: 755 }, 'me')).toMatchObject({ title: 'Audio call', detail: '12 min 35 sec', tone: 'ok' });
    expect(describeCall({ ...base, durationSeconds: 755 }, 'bob')).toMatchObject({ title: 'Audio call', detail: '12 min 35 sec' });
  });

  it('unanswered / cancelled / declined are different states, and missed is only red for the receiver', () => {
    const missed = { ...base, status: 'missed', endReason: 'no_answer' };
    expect(describeCall(missed, 'bob')).toMatchObject({ title: 'Missed audio call', tone: 'missed', action: 'Call back' });
    expect(describeCall(missed, 'me')).toMatchObject({ title: 'Audio call · No answer', tone: 'neutral' });
    const cancelled = { ...base, status: 'missed', endReason: 'cancelled_by_caller' };
    expect(describeCall(cancelled, 'me')?.title).toBe('Cancelled audio call');
    expect(describeCall(cancelled, 'bob')?.title).toBe('Missed audio call');
    const declined = { ...base, callType: 'video', status: 'rejected', endReason: 'declined_by_callee' };
    expect(describeCall(declined, 'me')?.title).toBe('Video call declined');
    expect(describeCall(declined, 'bob')?.title).toBe('You declined the video call');
    expect(describeCall({ ...base, status: 'calling' }, 'me')).toBeNull();
  });

  it('Call back starts a new call to the OTHER person with the same type', () => {
    render(<CallHistoryCard call={{ ...base, callerId: 'bob', callerName: 'Bob', calleeId: 'me', calleeName: 'Me', callType: 'video', status: 'missed', endReason: 'no_answer' }} uid="me" />);
    expect(screen.getByText('Missed video call')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Call back' }));
    expect(startCall).toHaveBeenCalledWith({ conversationId: 'conv1', callType: 'video', callee: { uid: 'bob', displayName: 'Bob', avatarUrl: undefined } });
  });
});
