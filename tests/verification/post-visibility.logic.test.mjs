import test from 'node:test';
import assert from 'node:assert/strict';
import { decidePostView, POST_UNAVAILABLE_MESSAGE } from '../../src/lib/postVisibility.ts';
const P = (o = {}) => ({ authorId: 'a', status: 'published', visibility: 'public', ...o });
const R = (o = {}) => ({ isFollowing: false, isFriend: false, blockedEitherWay: false, ...o });
test('public published post: guests and strangers can view', () => {
  assert.equal(decidePostView(P(), null, null).allowed, true);
  assert.equal(decidePostView(P(), 'v', R()).allowed, true);
});
test('blocked either way hides even public posts', () => assert.deepEqual(decidePostView(P(), 'v', R({ blockedEitherWay: true })), { allowed: false, reason: 'blocked' }));
test('drafts/removed hidden from everyone but author/admin', () => {
  for (const status of ['draft', 'removed', undefined]) {
    assert.equal(decidePostView(P({ status }), 'v', R()).allowed, false);
    assert.equal(decidePostView(P({ status }), 'a', R()).allowed, true);
    assert.equal(decidePostView(P({ status }), 'x', R(), { isAdmin: true }).allowed, true);
  }
});
test('followers-only: follower/friend yes, stranger/guest no', () => {
  const p = P({ visibility: 'followers' });
  assert.equal(decidePostView(p, 'v', R({ isFollowing: true })).allowed, true);
  assert.equal(decidePostView(p, 'v', R({ isFriend: true })).allowed, true);
  assert.equal(decidePostView(p, 'v', R()).allowed, false);
  assert.equal(decidePostView(p, null, null).reason, 'sign_in_required');
});
test('friends-only: only friends (a follower is not enough)', () => {
  const p = P({ visibility: 'friends' });
  assert.equal(decidePostView(p, 'v', R({ isFriend: true })).allowed, true);
  assert.equal(decidePostView(p, 'v', R({ isFollowing: true })).allowed, false);
});
test('only_me and unknown visibility: author only; fail closed', () => {
  assert.equal(decidePostView(P({ visibility: 'only_me' }), 'v', R({ isFriend: true, isFollowing: true })).allowed, false);
  assert.equal(decidePostView(P({ visibility: 'only_me' }), 'a', R()).allowed, true);
  assert.equal(decidePostView(P({ visibility: 'weird' }), 'v', R({ isFriend: true })).allowed, false);
  assert.equal(decidePostView(P({ visibility: undefined }), 'v', R({ isFriend: true })).allowed, false);
});
test('blocked beats followers/friends visibility; unknown relationship fails closed', () => {
  assert.equal(decidePostView(P({ visibility: 'friends' }), 'v', R({ isFriend: true, blockedEitherWay: true })).reason, 'blocked');
  assert.equal(decidePostView(P({ visibility: 'followers' }), 'v', null).allowed, false);
});
test('missing post/author is not_found; message does not reveal why', () => {
  assert.equal(decidePostView(null, 'v', R()).reason, 'not_found');
  assert.equal(decidePostView({ status: 'published', visibility: 'public' }, 'v', R()).reason, 'not_found');
  assert.doesNotMatch(POST_UNAVAILABLE_MESSAGE, /block|private|friends/i);
});
