import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_CLOUDINARY_SETTINGS, normalizeCloudinarySettings, resolveCloudinaryPurpose, shouldUseCloudinary, validateCloudinarySettings,
  type CloudinarySettings,
} from '@/src/lib/cloudinary/settings';
import { CloudinaryUploadError, uploadToCloudinary } from '@/src/lib/cloudinary/upload';

const on = (over: Partial<CloudinarySettings['toggles']> = {}): CloudinarySettings => ({
  ...DEFAULT_CLOUDINARY_SETTINGS, enabled: true, cloudName: 'demo-cloud', uploadPreset: 'bana_unsigned',
  toggles: { ...DEFAULT_CLOUDINARY_SETTINGS.toggles, ...over },
});

describe('which uploads can go to Cloudinary (toggle routing)', () => {
  it('maps the app\'s object keys to the right toggle', () => {
    expect(resolveCloudinaryPurpose('users/u1/avatar_1.jpg', 'image/jpeg')).toBe('profilePicture');
    expect(resolveCloudinaryPurpose('users/u1/cover_1.jpg', 'image/jpeg')).toBe('coverPhoto');
    expect(resolveCloudinaryPurpose('stories/u1/a.jpg', 'image/jpeg')).toBe('storyPhoto');
    expect(resolveCloudinaryPurpose('stories/u1/a.mp4', 'video/mp4')).toBe('storyVideo');
    expect(resolveCloudinaryPurpose('posts/u1/a.jpg', 'image/jpeg')).toBe('postPhotos');
    expect(resolveCloudinaryPurpose('marketplace/u1/a.jpg', 'image/jpeg')).toBe('otherPhotos');
  });
  it('never routes big videos, reels, voice, messages, documents or backups', () => {
    for (const [k, m] of [['posts/u1/a.mp4', 'video/mp4'], ['reels/u1/a.mp4', 'video/mp4'], ['reels/u1/thumb_a.jpg', 'image/jpeg'], ['voice/u1/a.webm', 'audio/webm'], ['messages/c/a.jpg', 'image/jpeg'], ['verification/u1/id.pdf', 'application/pdf'], ['backups/x.jpg', 'image/jpeg']]) {
      expect(resolveCloudinaryPurpose(k, m), k).toBeNull();
    }
  });
  it('off by default; master switch off = existing system for everything', () => {
    expect(shouldUseCloudinary(DEFAULT_CLOUDINARY_SETTINGS, 'users/u/avatar_1.jpg', 'image/jpeg')).toBe(false);
    expect(shouldUseCloudinary({ ...on({ profilePicture: true }), enabled: false }, 'users/u/avatar_1.jpg', 'image/jpeg')).toBe(false);
  });
  it('only the switched-on types use Cloudinary', () => {
    const s = on({ profilePicture: true, storyVideo: true });
    expect(shouldUseCloudinary(s, 'users/u/avatar_1.jpg', 'image/jpeg')).toBe(true);
    expect(shouldUseCloudinary(s, 'stories/u/a.mp4', 'video/mp4')).toBe(true);
    expect(shouldUseCloudinary(s, 'users/u/cover_1.jpg', 'image/jpeg')).toBe(false);
    expect(shouldUseCloudinary(s, 'posts/u/a.jpg', 'image/jpeg')).toBe(false);
  });
  it('invalid configuration is never used', () => {
    expect(shouldUseCloudinary({ ...on({ profilePicture: true }), cloudName: '' }, 'users/u/avatar_1.jpg', 'image/jpeg')).toBe(false);
    expect(validateCloudinarySettings({ ...on(), cloudName: 'a/b?x' }).length).toBeGreaterThan(0);
    expect(validateCloudinarySettings({ ...on(), apiBase: 'http://insecure' }).length).toBeGreaterThan(0);
  });
  it('tolerates empty or partial stored documents', () => {
    expect(normalizeCloudinarySettings(null)).toEqual(DEFAULT_CLOUDINARY_SETTINGS);
    expect(normalizeCloudinarySettings({ enabled: true, toggles: { storyPhoto: true } }).toggles.storyPhoto).toBe(true);
    expect(normalizeCloudinarySettings({ toggles: { storyPhoto: 'yes' } }).toggles.storyPhoto).toBe(false);
  });
});

describe('uploadToCloudinary (unsigned, real progress, no secrets)', () => {
  let sent: { url?: string; body?: FormData } = {};
  let responder: (x: any) => void;
  beforeEach(() => {
    sent = {};
    (globalThis as any).XMLHttpRequest = class {
      upload: any = {}; status = 0; responseText = ''; onload: any; onerror: any; onabort: any; ontimeout: any;
      open(_m: string, url: string) { sent.url = url; }
      send(body: FormData) { sent.body = body; responder(this); }
      abort() { this.onabort?.(); }
    };
  });
  afterEach(() => { delete (globalThis as any).XMLHttpRequest; });
  const file = new File([new Uint8Array(10)], 'a.png', { type: 'image/png' });

  it('posts file + upload_preset only (no api key / secret / signature) to the right endpoint, returns the secure URL', async () => {
    responder = (x) => { x.upload.onprogress({ lengthComputable: true, loaded: 5, total: 10 }); x.status = 200; x.responseText = JSON.stringify({ secure_url: 'https://res.example/a.png', public_id: 'pid', resource_type: 'image', width: 1, height: 1, bytes: 10, format: 'png' }); x.onload(); };
    const pct: number[] = [];
    const r = await uploadToCloudinary(on(), file, { onProgress: (p) => pct.push(p) });
    expect(sent.url).toBe('https://api.cloudinary.com/v1_1/demo-cloud/image/upload');
    expect([...sent.body!.keys()].sort()).toEqual(['file', 'upload_preset']);
    expect(sent.body!.get('upload_preset')).toBe('bana_unsigned');
    expect(r.secureUrl).toBe('https://res.example/a.png');
    expect(pct).toEqual([50, 100]);
  });
  it('video files use the video endpoint', async () => {
    responder = (x) => { x.status = 200; x.responseText = JSON.stringify({ secure_url: 'https://res.example/v.mp4', public_id: 'v', duration: 4.2 }); x.onload(); };
    const r = await uploadToCloudinary(on(), new File([new Uint8Array(4)], 'v.mp4', { type: 'video/mp4' }));
    expect(sent.url).toContain('/video/upload');
    expect(r.durationSeconds).toBe(4.2);
  });
  const fail = (status: number, message: string) => { responder = (x) => { x.status = status; x.responseText = JSON.stringify({ error: { message } }); x.onload(); }; };
  it.each([
    [400, 'Upload preset not found', 'CLD_PRESET'],
    [400, 'Invalid cloud_name demo', 'CLD_CLOUD'],
    [400, 'File size too large. Got 99999999', 'CLD_SIZE'],
    [400, 'Invalid image file', 'CLD_FORMAT'],
    [401, 'Something else', 'CLD_REJECTED'],
  ])('maps rejection (%s "%s") to %s', async (status, message, code) => {
    fail(status as number, message as string);
    await expect(uploadToCloudinary(on(), file)).rejects.toMatchObject({ code });
  });
  it('network failure and cancel are reported distinctly', async () => {
    responder = (x) => x.onerror();
    await expect(uploadToCloudinary(on(), file)).rejects.toBeInstanceOf(CloudinaryUploadError);
    responder = (x) => x.abort();
    await expect(uploadToCloudinary(on(), file)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
