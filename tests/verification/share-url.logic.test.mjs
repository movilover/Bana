import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShareUrl } from '../../src/lib/shareUrl.ts';
test('root deployment', () => assert.equal(buildShareUrl('https://x.io', '/', '/reels?reel=1'), 'https://x.io/reels?reel=1'));
test('sub-path deployment keeps the base path', () => assert.equal(buildShareUrl('https://x.io', '/bana/', '/reels?reel=1'), 'https://x.io/bana/reels?reel=1'));
test('tolerates missing/extra slashes and undefined base', () => {
  assert.equal(buildShareUrl('https://x.io/', 'bana', 'reels'), 'https://x.io/bana/reels');
  assert.equal(buildShareUrl('https://x.io', undefined, '///profile/a'), 'https://x.io/profile/a');
});
test('encoded ids are preserved', () => assert.equal(buildShareUrl('https://x.io', '/', `/profile/${encodeURIComponent('a b')}`), 'https://x.io/profile/a%20b'));
