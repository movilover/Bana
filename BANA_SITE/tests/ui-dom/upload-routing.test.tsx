import { describe, it, expect, vi, beforeEach } from 'vitest';

const state: any = { settings: null as any, cloudinary: vi.fn(), multi: vi.fn() };
vi.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: { uid: 'u1' } }) }));
vi.mock('@/src/lib/cloudinary/service', () => ({
  fetchCloudinarySettings: async () => state.settings,
  uploadViaCloudinary: (...a: any[]) => state.cloudinary(...a),
}));
vi.mock('@/src/lib/storage/storageManager', () => ({ uploadToMultiCloudStorage: (...a: any[]) => state.multi(...a) }));

import { DEFAULT_CLOUDINARY_SETTINGS } from '@/src/lib/cloudinary/settings';
import { uploadMediaWithMetadata } from '@/src/lib/mediaUtils';

const cfg = (toggles: any = {}) => ({ ...DEFAULT_CLOUDINARY_SETTINGS, enabled: true, cloudName: 'demo', uploadPreset: 'p', toggles: { ...DEFAULT_CLOUDINARY_SETTINGS.toggles, ...toggles } });
const img = new File([new Uint8Array(8)], 'a.jpg', { type: 'image/jpeg' });
const multiOk = { assetId: 'multi1', checksumSha256: 'abc', metadata: { url: 'https://r2/x.jpg', providerId: 'cloudflare_r2', objectKey: 'k' } };

beforeEach(() => {
  state.settings = DEFAULT_CLOUDINARY_SETTINGS;
  state.cloudinary = vi.fn(async () => ({ assetId: 'cld1', result: { secureUrl: 'https://res.cloudinary/x.jpg', publicId: 'pid' } }));
  state.multi = vi.fn(async () => multiOk);
});

describe('uploadMediaWithMetadata routing', () => {
  it('Cloudinary disabled (default): existing system only, exactly as before', async () => {
    const r = await uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {});
    expect(state.cloudinary).not.toHaveBeenCalled();
    expect(state.multi).toHaveBeenCalledTimes(1);
    expect(r.url).toBe('https://r2/x.jpg');
  });
  it('toggle ON for profile pictures: Cloudinary handles it and the asset id is returned', async () => {
    state.settings = cfg({ profilePicture: true });
    const r = await uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {});
    expect(state.multi).not.toHaveBeenCalled();
    expect(r).toMatchObject({ url: 'https://res.cloudinary/x.jpg', assetId: 'cld1', providerId: 'cloudinary' });
  });
  it('toggle OFF for that type: stays on the existing system even if others are on', async () => {
    state.settings = cfg({ storyPhoto: true });
    await uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {});
    expect(state.cloudinary).not.toHaveBeenCalled();
    expect(state.multi).toHaveBeenCalled();
  });
  it('big videos (post/reel) never use Cloudinary even with everything on', async () => {
    state.settings = cfg({ profilePicture: true, coverPhoto: true, storyPhoto: true, storyVideo: true, postPhotos: true, otherPhotos: true });
    const vid = new File([new Uint8Array(8)], 'a.mp4', { type: 'video/mp4' });
    await uploadMediaWithMetadata('posts/u1/a.mp4', vid, {});
    await uploadMediaWithMetadata('reels/u1/a.mp4', vid, {});
    expect(state.cloudinary).not.toHaveBeenCalled();
    expect(state.multi).toHaveBeenCalledTimes(2);
  });
  it('Cloudinary failure falls back to the existing system (upload still succeeds)', async () => {
    state.settings = cfg({ profilePicture: true });
    state.cloudinary = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'CLD_PRESET' }); });
    const r = await uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {});
    expect(r.url).toBe('https://r2/x.jpg');
    expect(state.multi).toHaveBeenCalledTimes(1);
  });
  it('if both fail, the Cloudinary error is reported (the intended path)', async () => {
    state.settings = cfg({ profilePicture: true });
    state.cloudinary = vi.fn(async () => { throw Object.assign(new Error('preset'), { code: 'CLD_PRESET' }); });
    state.multi = vi.fn(async () => { throw new Error('no Media Broker configured'); });
    await expect(uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {})).rejects.toMatchObject({ code: 'CLD_PRESET' });
  });
  it('user cancel is not retried on another provider', async () => {
    state.settings = cfg({ profilePicture: true });
    state.cloudinary = vi.fn(async () => { throw new DOMException('c', 'AbortError'); });
    await expect(uploadMediaWithMetadata('users/u1/avatar_1.jpg', img, {})).rejects.toMatchObject({ name: 'AbortError' });
    expect(state.multi).not.toHaveBeenCalled();
  });
  it('existing system errors are unchanged when Cloudinary is not involved', async () => {
    state.multi = vi.fn(async () => { throw new Error('no Media Broker configured'); });
    await expect(uploadMediaWithMetadata('posts/u1/a.jpg', img, {})).rejects.toThrow(/no Media Broker/);
  });
});
