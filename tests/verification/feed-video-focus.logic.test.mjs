// node --experimental-strip-types --test tests/verification/feed-video-focus.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reportFeedVideoVisibility, removeFeedVideo, claimFeedPlayback, getFeedVideoFocusSnapshot,
  shouldFeedVideoPlay, subscribeFeedVideoFocus, resetFeedVideoFocus,
} from '../../src/lib/feedVideoFocus.ts';

const plays = (id) => shouldFeedVideoPlay(id, getFeedVideoFocusSnapshot());

test('nothing visible means nothing plays', () => {
  resetFeedVideoFocus();
  assert.equal(plays('a'), false);
  reportFeedVideoVisibility('a', 0.3);
  assert.equal(plays('a'), false);
});

test('only the most visible video plays; the other stays paused', () => {
  resetFeedVideoFocus();
  reportFeedVideoVisibility('a', 0.6);
  reportFeedVideoVisibility('b', 0.9);
  assert.equal(plays('b'), true);
  assert.equal(plays('a'), false);
});

test('hysteresis: the playing video is not stolen by a barely-more-visible neighbour', () => {
  resetFeedVideoFocus();
  reportFeedVideoVisibility('a', 0.8);
  reportFeedVideoVisibility('b', 0.85);
  assert.equal(plays('a'), true);
  reportFeedVideoVisibility('b', 1);
  reportFeedVideoVisibility('a', 0.7);
  assert.equal(plays('b'), true);
});

test('scrolling away hands over to the next visible video and pauses the old one', () => {
  resetFeedVideoFocus();
  reportFeedVideoVisibility('a', 1);
  reportFeedVideoVisibility('b', 0.55);
  assert.equal(plays('a'), true);
  reportFeedVideoVisibility('a', 0.1);
  assert.equal(plays('a'), false);
  assert.equal(plays('b'), true);
});

test('a manually started video wins until the active video changes', () => {
  resetFeedVideoFocus();
  reportFeedVideoVisibility('a', 0.9);
  reportFeedVideoVisibility('b', 0.6);
  claimFeedPlayback('b');
  assert.equal(plays('b'), true);
  assert.equal(plays('a'), false);
  removeFeedVideo('a');
  removeFeedVideo('b');
  reportFeedVideoVisibility('c', 0.8);
  assert.equal(plays('c'), true);
});

test('unmounting the active video promotes the next, and listeners are notified only on change', () => {
  resetFeedVideoFocus();
  let n = 0;
  const off = subscribeFeedVideoFocus(() => n++);
  reportFeedVideoVisibility('a', 0.9);
  reportFeedVideoVisibility('b', 0.6);
  const before = n;
  reportFeedVideoVisibility('b', 0.62);
  assert.equal(n, before);
  removeFeedVideo('a');
  assert.equal(plays('b'), true);
  off();
});
