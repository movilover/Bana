// node --experimental-strip-types --test tests/verification/reel-fit.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickReelFit } from '../../src/lib/reelFit.ts';

const phone = { w: 390, h: 780 };       // 1:2 mobile stage (above bottom nav)
const tallPhone = { w: 360, h: 640 };   // ~9:16 stage
const desktopCol = { w: 480, h: 853 };  // desktop 9:16 column

test('9:16 portrait video covers the stage on phones and desktop', () => {
  assert.equal(pickReelFit({ w: 1080, h: 1920 }, phone), 'cover');
  assert.equal(pickReelFit({ w: 1080, h: 1920 }, tallPhone), 'cover');
  assert.equal(pickReelFit({ w: 1080, h: 1920 }, desktopCol), 'cover');
});
test('landscape 16:9 is contained (never cropped to a sliver)', () => {
  assert.equal(pickReelFit({ w: 1920, h: 1080 }, phone), 'contain');
  assert.equal(pickReelFit({ w: 1920, h: 1080 }, desktopCol), 'contain');
});
test('square and 4:5 are contained on a tall stage', () => {
  assert.equal(pickReelFit({ w: 1080, h: 1080 }, phone), 'contain');
  assert.equal(pickReelFit({ w: 1080, h: 1350 }, phone), 'contain');
});
test('falls back to the stored aspect-ratio hint until real size is known', () => {
  assert.equal(pickReelFit(null, null, '16:9'), 'contain');
  assert.equal(pickReelFit(null, phone, '1:1'), 'contain');
  assert.equal(pickReelFit(null, null, '9:16'), 'cover');
  assert.equal(pickReelFit(null, null, undefined), 'cover');
});
test('ignores zero/invalid sizes (jsdom, hidden tab) instead of dividing by zero', () => {
  assert.equal(pickReelFit({ w: 0, h: 0 }, phone, '9:16'), 'cover');
  assert.equal(pickReelFit({ w: 1080, h: 1920 }, { w: 0, h: 0 }, '16:9'), 'contain');
});
