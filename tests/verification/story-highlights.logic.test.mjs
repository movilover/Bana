import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVisibility, normalizeTitle, canAddStory, createHighlight, addStory, removeStory, renameHighlight, setCover, reorderHighlights,
  moveItem, deleteHighlight, sortHighlights, coverUrl, canViewHighlight, parseHighlight, MAX_HIGHLIGHTS, MAX_ITEMS_PER_HIGHLIGHT, MAX_TITLE_LENGTH,
} from '../../src/lib/storyHighlights.ts';
const S = (id, o = {}) => ({ id, authorId: 'me', mediaType: 'image', mediaUrl: `https://m/${id}.jpg`, visibility: 'public', status: 'expired', ...o });
const mk = (title = 'Trips', first = S('s1')) => createHighlight({ id: 'h1', ownerId: 'me', title, first, existingCount: 0, nowMs: 1 }).value;
const R = (o = {}) => ({ isFollowing: false, isFriend: false, blockedEitherWay: false, ...o });

test('title rules: trimmed, collapsed, 1..30 chars (counts emoji as characters)', () => {
  assert.deepEqual(normalizeTitle('  Summer   2026 '), { ok: true, title: 'Summer 2026' });
  assert.equal(normalizeTitle('   ').ok, false);
  assert.equal(normalizeTitle('x'.repeat(MAX_TITLE_LENGTH)).ok, true);
  assert.equal(normalizeTitle('x'.repeat(MAX_TITLE_LENGTH + 1)).ok, false);
  assert.equal(normalizeTitle('😀'.repeat(MAX_TITLE_LENGTH)).ok, true);
});
test('only own, non-deleted stories with media can be added', () => {
  assert.equal(canAddStory(S('a'), 'me').ok, true);
  assert.equal(canAddStory(S('a', { authorId: 'other' }), 'me').ok, false);
  assert.equal(canAddStory(S('a', { status: 'deleted' }), 'me').ok, false);
  assert.equal(canAddStory(S('a', { mediaUrl: undefined }), 'me').ok, false);
  assert.equal(canAddStory(S('a', { mediaUrl: undefined, backupMediaUrl: 'https://b' }), 'me').ok, true);
  assert.equal(canAddStory(S('a', { mediaType: 'text', mediaUrl: undefined }), 'me').ok, true);
  assert.equal(canAddStory(null, 'me').ok, false);
});
test('create: cover defaults to first story; limit of highlights enforced', () => {
  const h = mk(); assert.equal(h.coverStoryId, 's1'); assert.equal(h.items.length, 1); assert.equal(h.order, 0);
  assert.equal(createHighlight({ id: 'x', ownerId: 'me', title: 'a', first: S('s'), existingCount: MAX_HIGHLIGHTS, nowMs: 1 }).ok, false);
  assert.equal(createHighlight({ id: 'x', ownerId: 'me', title: '', first: S('s'), existingCount: 0, nowMs: 1 }).ok, false);
  assert.equal(createHighlight({ id: 'x', ownerId: 'me', title: 'ok', first: S('s', { authorId: 'z' }), existingCount: 0, nowMs: 1 }).ok, false);
});
test('add/remove stories: no duplicates, cap, cover reassigned when cover removed', () => {
  let h = mk();
  assert.equal(addStory(h, S('s1'), 2).ok, false);
  h = addStory(h, S('s2'), 2).value; h = addStory(h, S('s3'), 3).value;
  assert.deepEqual(h.items.map((i) => i.storyId), ['s1', 's2', 's3']);
  h = removeStory(h, 's1').value; assert.equal(h.coverStoryId, 's2');
  assert.equal(removeStory(h, 'nope').ok, false);
  h = removeStory(removeStory(h, 's2').value, 's3').value; assert.equal(h.coverStoryId, null); assert.equal(h.items.length, 0);
  let big = mk(); for (let i = 2; i <= MAX_ITEMS_PER_HIGHLIGHT; i++) big = addStory(big, S('b' + i), i).value;
  assert.equal(big.items.length, MAX_ITEMS_PER_HIGHLIGHT); assert.equal(addStory(big, S('extra'), 9).ok, false);
});
test('rename and cover selection', () => {
  const h = addStory(mk(), S('s2'), 2).value;
  assert.equal(renameHighlight(h, 'Food').value.title, 'Food'); assert.equal(renameHighlight(h, '').ok, false);
  assert.equal(setCover(h, 's2').value.coverStoryId, 's2'); assert.equal(setCover(h, 'zzz').ok, false);
  assert.equal(coverUrl(setCover(h, 's2').value), 'https://m/s2.jpg');
});
test('visibility is the strictest of the stories and shrinks/grows as stories change', () => {
  let h = mk('A', S('s1', { visibility: 'public' }));
  assert.equal(h.visibility, 'public');
  h = addStory(h, S('s2', { visibility: 'friends' }), 2).value; assert.equal(h.visibility, 'friends');
  h = addStory(h, S('s3', { visibility: 'followers' }), 3).value; assert.equal(h.visibility, 'friends');
  h = removeStory(h, 's2').value; assert.equal(h.visibility, 'followers');
  assert.equal(computeVisibility([]), 'only_me');
  assert.equal(computeVisibility([{ visibility: 'garbage' }]), 'friends');
});
test('reorder highlights re-numbers order; invalid positions rejected; delete re-numbers', () => {
  const list = ['a', 'b', 'c'].map((id, i) => ({ ...mk(id, S(id)), id, order: i }));
  const r = reorderHighlights(list, 0, 2).value; assert.deepEqual(r.map((h) => [h.id, h.order]), [['b', 0], ['c', 1], ['a', 2]]);
  assert.equal(reorderHighlights(list, 0, 3).ok, false); assert.equal(reorderHighlights(list, -1, 1).ok, false); assert.equal(reorderHighlights(list, 0.5, 1).ok, false);
  assert.deepEqual(deleteHighlight(list, 'b').map((h) => [h.id, h.order]), [['a', 0], ['c', 1]]);
  assert.deepEqual(sortHighlights([{ ...list[2], order: 0 }, { ...list[0], order: 0 }]).map((h) => h.id), ['a', 'c']);
});
test('reorder stories inside a highlight', () => {
  let h = mk(); h = addStory(h, S('s2'), 2).value; h = addStory(h, S('s3'), 3).value;
  assert.deepEqual(moveItem(h, 2, 0).value.items.map((i) => i.storyId), ['s3', 's1', 's2']);
  assert.equal(moveItem(h, 0, 9).ok, false);
});
test('viewer rules: owner/admin always; public needs no block; followers/friends strict; empty owner-only; fail closed', () => {
  const pub = mk('P', S('p', { visibility: 'public' })), fol = mk('F', S('f', { visibility: 'followers' })), fr = mk('R', S('r', { visibility: 'friends' }));
  assert.equal(canViewHighlight(fr, 'me', null), true); assert.equal(canViewHighlight(fr, 'x', null, true), true);
  assert.equal(canViewHighlight(pub, null, null), true); assert.equal(canViewHighlight(pub, 'v', R({ blockedEitherWay: true })), false);
  assert.equal(canViewHighlight(fol, 'v', R({ isFollowing: true })), true); assert.equal(canViewHighlight(fol, 'v', R()), false); assert.equal(canViewHighlight(fol, null, null), false);
  assert.equal(canViewHighlight(fr, 'v', R({ isFollowing: true })), false); assert.equal(canViewHighlight(fr, 'v', R({ isFriend: true })), true);
  assert.equal(canViewHighlight(fr, 'v', R({ isFriend: true, blockedEitherWay: true })), false);
  const empty = { ...pub, items: [] }; assert.equal(canViewHighlight(empty, 'v', R()), false); assert.equal(canViewHighlight(empty, 'me', R()), true);
  assert.equal(canViewHighlight(null, 'me', null), false);
});
test('stored visibility is never trusted: a tampered "public" value cannot expose friends-only stories', () => {
  const h = { ...mk('T', S('t', { visibility: 'friends' })), visibility: 'public' };
  assert.equal(canViewHighlight(h, 'stranger', R()), false);
});
test('parseHighlight is defensive', () => {
  assert.equal(parseHighlight('x', null), null); assert.equal(parseHighlight('x', { title: 'a' }), null);
  const p = parseHighlight('x', { ownerId: 'o', title: 'T', items: [{ storyId: 's', mediaType: 'image', visibility: 'public' }, { storyId: 5 }, null, { storyId: 'z', mediaType: 'weird' }], order: 'nope' });
  assert.equal(p.items.length, 1); assert.equal(p.order, 0); assert.equal(p.coverStoryId, 's'); assert.equal(p.visibility, 'public');
});
