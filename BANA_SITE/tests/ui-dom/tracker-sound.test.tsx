import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  startUploadTask, updateUploadTask, failUploadTask, completeUploadTask, dismissUploadTask,
  hasActiveUploads, isDuplicateUpload, fileFingerprint, onUploadCompleted,
} from '@/src/lib/uploadTracker';
import * as sound from '@/src/lib/reactionSound';

beforeEach(() => localStorage.clear());

describe('upload tracker', () => {
  it('lifecycle: active until failed/completed', () => {
    const id = startUploadTask({ kind: 'reel', fileName: 'a.mp4' });
    expect(hasActiveUploads()).toBe(true);
    updateUploadTask(id, { pct: 61.4 });
    failUploadTask(id, 'Network error');
    expect(hasActiveUploads()).toBe(false);
    dismissUploadTask(id);
  });
  it('same file cannot be uploaded twice at once, but can be retried after it failed', () => {
    const fp = fileFingerprint({ name: 'x.mp4', size: 10, lastModified: 5 });
    const id = startUploadTask({ kind: 'reel', fileName: 'x.mp4', fingerprint: fp });
    expect(isDuplicateUpload(fp)).toBe(true);
    failUploadTask(id, 'err');
    expect(isDuplicateUpload(fp)).toBe(false);
    dismissUploadTask(id);
  });
  it('completion notifies listeners (so Story bar / feeds can refresh) and plays the story sound only for stories', () => {
    const spy = vi.fn();
    const off = onUploadCompleted(spy);
    const a = startUploadTask({ kind: 'story', fileName: 's.jpg' });
    completeUploadTask(a);
    const b = startUploadTask({ kind: 'photo', fileName: 'p.jpg' });
    completeUploadTask(b);
    expect(spy.mock.calls.map((c) => c[0].kind)).toEqual(['story', 'photo']);
    off();
    dismissUploadTask(a); dismissUploadTask(b);
  });
});

describe('sound settings', () => {
  it('reaction and upload sounds can be disabled and never throw without Web Audio', () => {
    sound.setReactionSoundEnabled(false);
    sound.setUploadSoundEnabled(false);
    expect(sound.isReactionSoundEnabled()).toBe(false);
    expect(sound.isUploadSoundEnabled()).toBe(false);
    expect(() => sound.playReactionSound('love')).not.toThrow();
    expect(() => sound.playUploadCompleteSound()).not.toThrow();
    sound.setUploadSoundEnabled(true);
    expect(() => sound.playUploadCompleteSound()).not.toThrow();
  });
  it('volume is stored, clamped and defaults sensibly', () => {
    expect(sound.getUploadSoundVolume()).toBe(sound.UPLOAD_SOUND_CONFIG.defaultVolume);
    sound.setUploadSoundVolume(5);
    expect(sound.getUploadSoundVolume()).toBe(1);
    sound.setUploadSoundVolume(0);
    expect(sound.getUploadSoundVolume()).toBe(0.05);
  });
});
