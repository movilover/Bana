import { describe, it, expect } from 'vitest';
import { classifyUploadError, uploadErrorToText } from '@/src/lib/uploadErrors';

describe('classifyUploadError', () => {
  const cases: Array<[string, unknown, string]> = [
    ['missing Media Broker (the real cause of "upload does not work")', new Error('Multi-cloud upload blocked: Cloudflare R2 has no Media Broker configured. Deploy workers/bana-media-broker'), 'UPL_CFG_001'],
    ['offline fetch failure', new TypeError('Failed to fetch'), 'NET_002'],
    ['file too large', new Error('File exceeds the 150 MB limit'), 'FILE_SIZE_001'],
    ['unsupported format', new Error('Unsupported video codec'), 'FILE_TYPE_001'],
    ['auth', Object.assign(new Error('x'), { code: 'storage/unauthenticated' }), 'AUTH_001'],
    ['duplicate', new Error('Duplicate upload already in progress for this exact file.'), 'UPL_DUP_001'],
    ['cancel', new DOMException('Aborted', 'AbortError'), 'UPL_CANCELLED'],
    ['quota', Object.assign(new Error('x'), { code: 'resource-exhausted' }), 'UPL_QUOTA_001'],
    ['unknown', new Error('weird'), 'UPL_UNKNOWN_001'],
  ];
  for (const [name, err, code] of cases) {
    it(`${name} -> ${code}`, () => expect(classifyUploadError(err).code).toBe(code));
  }
  it('metadata stage reports "upload succeeded but metadata save failed"', () => {
    const info = classifyUploadError(Object.assign(new Error('x'), { code: 'permission-denied' }), { stage: 'metadata' });
    expect(info.code).toBe('META_001');
    expect(info.title).toMatch(/metadata save failed/i);
    expect(info.retryable).toBe(true);
  });
  it('every error has title, description, code, suggested action', () => {
    for (const [, err] of cases) {
      const i = classifyUploadError(err);
      expect(i.title && i.description && i.code && i.action).toBeTruthy();
      expect(uploadErrorToText(i)).toContain('Error code:');
    }
  });
  it('configuration errors are not retryable; network errors are', () => {
    expect(classifyUploadError(new Error('has no Media Broker configured')).retryable).toBe(false);
    expect(classifyUploadError(new TypeError('Failed to fetch')).retryable).toBe(true);
  });
  it('never leaks secrets, signed links or long tokens from raw messages', () => {
    const leaky = new Error('POST https://api.example.com/upload?signature=abc123 failed key=SUPERSECRETKEYVALUE token: ' + 'x'.repeat(60));
    const text = uploadErrorToText(classifyUploadError(leaky));
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).not.toMatch(/SUPERSECRETKEYVALUE|abc123/);
    expect(text).not.toMatch(/x{40}/);
  });
});
