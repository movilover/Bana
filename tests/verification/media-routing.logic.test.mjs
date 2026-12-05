import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MEDIA_ROUTING,
  normalizeMediaRouting,
  validateMediaRouting,
  resolveRouteType,
  getActiveRoute,
  checkAudioLimits,
  classifyRouteError,
  isFallbackAllowed,
  isBackupCompatible,
} from '../../src/lib/mediaRoutingCore.ts';

const cfg = (routes = {}, extra = {}) =>
  normalizeMediaRouting({ autoFallback: false, routes, ...extra });

test('default config has every route off (existing behaviour unchanged)', () => {
  assert.ok(Object.values(DEFAULT_MEDIA_ROUTING.routes).every((r) => r.enabled === false));
  assert.equal(getActiveRoute(DEFAULT_MEDIA_ROUTING, 'stories/u1/story_1.jpg', 'image/jpeg'), null);
});

test('route types come from the same object-key conventions the app uses', () => {
  assert.equal(resolveRouteType('users/u1/avatar_1.jpg', 'image/jpeg'), 'profile_picture');
  assert.equal(resolveRouteType('users/u1/cover_1.jpg', 'image/jpeg'), 'cover_photo');
  assert.equal(resolveRouteType('stories/u1/story_1.mp4', 'video/mp4'), 'story_video');
  assert.equal(resolveRouteType('stories/u1/story_1.jpg', 'image/jpeg'), 'story_photo');
  assert.equal(resolveRouteType('posts/u1/p.png', 'image/png'), 'post_photo');
  assert.equal(resolveRouteType('posts/u1/p.mp4', 'video/mp4'), 'long_video');
  assert.equal(resolveRouteType('reels/u1/reel_1.mp4', 'video/mp4'), 'reel_video');
  assert.equal(resolveRouteType('reels/u1/thumb_1.jpg', 'image/jpeg'), null);
  assert.equal(resolveRouteType('voice/u1/v.webm', 'audio/webm'), 'audio');
  assert.equal(resolveRouteType('messages/c1/x.png', 'image/png'), null);
});

test('changing one media type does not change another', () => {
  const c = cfg({ story_photo: { enabled: true, primary: 'cloudflare_r2', backup: '' } });
  assert.equal(getActiveRoute(c, 'stories/u/s.jpg', 'image/jpeg')?.rule.primary, 'cloudflare_r2');
  assert.equal(getActiveRoute(c, 'posts/u/p.jpg', 'image/jpeg'), null);
  assert.equal(getActiveRoute(c, 'stories/u/s.mp4', 'video/mp4'), null);
});

test('validation: backup must differ from primary; Mux cannot be selected; type limits', () => {
  assert.ok(validateMediaRouting(cfg({ story_photo: { enabled: true, primary: 'cloudflare_r2', backup: 'cloudflare_r2' } })).length > 0);
  assert.ok(validateMediaRouting(cfg({ reel_video: { enabled: true, primary: 'mux', backup: 'cloudflare_r2' } })).some((e) => /not integrated/.test(e)));
  assert.ok(validateMediaRouting(cfg({ audio: { enabled: true, primary: 'cloudinary', backup: '' } })).length > 0);
  assert.ok(validateMediaRouting(cfg({ story_photo: { enabled: true, primary: 'cloudflare_r2', backup: 'cloudinary' } })).length > 0);
  assert.deepEqual(validateMediaRouting(cfg({ story_photo: { enabled: true, primary: 'cloudinary', backup: 'cloudflare_r2' } })), []);
  assert.ok(validateMediaRouting(cfg({}, { autoFallback: true })).some((e) => /Auto-fallback/.test(e)));
});

test('an invalid or unintegrated route is never active', () => {
  const c = cfg({ reel_video: { enabled: true, primary: 'mux', backup: '' } });
  assert.equal(getActiveRoute(c, 'reels/u/reel_1.mp4', 'video/mp4'), null);
});

test('audio limits only apply when the admin sets them', () => {
  assert.equal(checkAudioLimits(DEFAULT_MEDIA_ROUTING, 'audio/webm', 99 * 1024 * 1024), null);
  const c = cfg({}, { audio: { maxSizeMB: 5, formats: ['webm', 'mp4'] } });
  assert.match(checkAudioLimits(c, 'audio/webm', 6 * 1024 * 1024), /larger/);
  assert.match(checkAudioLimits(c, 'audio/wav', 1024), /not allowed/);
  assert.equal(checkAudioLimits(c, 'audio/webm;codecs=opus', 1024), null);
});

test('errors: no blind retry on credential / permission / config problems', () => {
  assert.equal(classifyRouteError(Object.assign(new Error('x'), { name: 'AbortError' })), 'cancelled');
  assert.equal(classifyRouteError(Object.assign(new Error('Unauthorized'), { status: 401 })), 'credential');
  assert.equal(classifyRouteError(new Error('Permission denied')), 'permission');
  assert.equal(classifyRouteError(Object.assign(new Error('x'), { code: 'BANA_ROUTE_CONFIG' })), 'config');
  assert.equal(isFallbackAllowed(new Error('Network request failed')), true);
  assert.equal(isFallbackAllowed(new Error('Invalid API key')), false);
  assert.equal(isFallbackAllowed(new Error('403 Forbidden')), false);
});

test('backup compatibility is checked before falling back', () => {
  assert.equal(isBackupCompatible('cloudflare_r2', 500 * 1024 * 1024).ok, true);
  assert.equal(isBackupCompatible('supabase_storage', 80 * 1024 * 1024).ok, false);
});
