// node --experimental-strip-types --test tests/verification/hashtags.logic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHashtag, extractHashtags, mergeHashtags, getActiveHashtagQuery,
  applyHashtagSuggestion, aggregateHashtags, searchHashtagStats,
} from '../../src/lib/hashtags.ts';

test('normalize: lower-case, strips # and junk, keeps Bangla and digits', () => {
  assert.equal(normalizeHashtag('#Dhaka!'), 'dhaka');
  assert.equal(normalizeHashtag('##ঢাকা'), 'ঢাকা');
  assert.equal(normalizeHashtag('  2026 '), '2026');
  assert.equal(normalizeHashtag('#'), '');
});

test('extract: finds inline tags (English, Bangla, numbers), unique, in order', () => {
  assert.deepEqual(extractHashtags('Hello #Dhaka and #ঢাকা #dhaka #2026'), ['dhaka', 'ঢাকা', '2026']);
  assert.deepEqual(extractHashtags('mail a#b and &#39; are not tags'), []);
  assert.deepEqual(extractHashtags('#a#b'), ['a']);
});

test('extract: caps at 10 tags', () => {
  const t = Array.from({ length: 15 }, (_, i) => `#t${i}`).join(' ');
  assert.equal(extractHashtags(t).length, 10);
});

test('merge: combines sources without duplicates', () => {
  assert.deepEqual(mergeHashtags(['Dhaka', '#food'], ['dhaka', 'travel']), ['dhaka', 'food', 'travel']);
});

test('active query: detects the #word being typed at the caret', () => {
  const text = 'Nice day #dh';
  assert.deepEqual(getActiveHashtagQuery(text, text.length), { query: 'dh', start: 9, end: 12 });
  assert.deepEqual(getActiveHashtagQuery('#', 1), { query: '', start: 0, end: 1 });
  assert.deepEqual(getActiveHashtagQuery('look #1', 7), { query: '1', start: 5, end: 7 });
  assert.equal(getActiveHashtagQuery('Nice day ', 9), null);
  assert.equal(getActiveHashtagQuery('abc#x', 5), null);
  assert.equal(getActiveHashtagQuery('#done ', 6), null); // caret after the space: no longer typing a tag
});

test('apply suggestion: replaces the typed token and moves the caret', () => {
  const text = 'Nice day #dh more';
  const r = getActiveHashtagQuery(text, 12);
  const out = applyHashtagSuggestion(text, r, 'dhaka');
  assert.equal(out.text, 'Nice day #dhaka more');
  assert.equal(out.caret, 'Nice day #dhaka '.length);
});

test('aggregate: counts per tag, per source and per user (each item once)', () => {
  const stats = aggregateHashtags([
    { source: 'post', hashtags: ['Dhaka', 'food'], text: 'x #dhaka', authorId: 'u1', authorUsername: 'rina', createdAtMs: 1000 },
    { source: 'post', hashtags: ['dhaka'], authorId: 'u2', authorUsername: 'sam', createdAtMs: 3000 },
    { source: 'reel', hashtags: ['dhaka'], authorId: 'u1', authorUsername: 'rina', createdAtMs: 2000 },
    { source: 'post', hashtags: [], text: 'no tags here', authorId: 'u3' },
  ]);
  const dhaka = stats.find((s) => s.tag === 'dhaka');
  assert.equal(dhaka.total, 3);
  assert.equal(dhaka.posts, 2);
  assert.equal(dhaka.reels, 1);
  assert.equal(dhaka.lastUsedMs, 3000);
  assert.equal(dhaka.firstUsedMs, 1000);
  assert.deepEqual(dhaka.users.map((u) => [u.username, u.count]), [['rina', 2], ['sam', 1]]);
  assert.equal(stats[0].tag, 'dhaka'); // most used first
  assert.equal(stats.find((s) => s.tag === 'food').total, 1);
});

test('search: prefix matches first (most used first); empty query = most used', () => {
  const stats = [
    { tag: 'dhaka', total: 5 }, { tag: 'dhanmondi', total: 9 }, { tag: 'food', total: 7 }, { tag: 'abdhi', total: 20 },
  ];
  assert.deepEqual(searchHashtagStats(stats, 'dh').map((s) => s.tag), ['dhanmondi', 'dhaka', 'abdhi']);
  assert.deepEqual(searchHashtagStats(stats, '').map((s) => s.tag), ['abdhi', 'dhanmondi', 'food', 'dhaka']);
  assert.deepEqual(searchHashtagStats(stats, '#FO').map((s) => s.tag), ['food']);
  assert.deepEqual(searchHashtagStats(stats, 'zzz'), []);
});
