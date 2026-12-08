// node --experimental-strip-types --test tests/verification/post-layout.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { availableLayouts, coerceLayout, columnsTiles } from '../../src/lib/postLayout.ts';

test('photos: Columns needs two or more photos; Classic and Frame always work', () => {
  assert.deepEqual(availableLayouts('image', 1), ['classic', 'frame']);
  assert.deepEqual(availableLayouts('image', 2), ['classic', 'columns', 'frame']);
  assert.deepEqual(availableLayouts('image', 9), ['classic', 'columns', 'frame']);
});
test('video: Classic or Frame only', () => {
  assert.deepEqual(availableLayouts('video', 1), ['classic', 'frame']);
});
test('a saved layout that no longer fits falls back to Classic', () => {
  assert.equal(coerceLayout('columns', 'image', 1), 'classic');
  assert.equal(coerceLayout('columns', 'video', 1), 'classic');
  assert.equal(coerceLayout('frame', 'video', 1), 'frame');
  assert.equal(coerceLayout('columns', 'image', 3), 'columns');
  assert.equal(coerceLayout('weird', 'image', 3), 'classic');
  assert.equal(coerceLayout(undefined, 'image', 3), 'classic');
});
test('columns grid shows four tiles and counts the rest', () => {
  assert.deepEqual(columnsTiles(2), { shown: 2, extra: 0 });
  assert.deepEqual(columnsTiles(4), { shown: 4, extra: 0 });
  assert.deepEqual(columnsTiles(7), { shown: 4, extra: 3 });
});
