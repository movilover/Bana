import { useSyncExternalStore } from 'react';
import { playUploadCompleteSound, primeUiAudio } from './reactionSound';

/**
 * Lightweight in-memory registry of media uploads so progress stays visible after the upload
 * screen is closed or the user navigates to another page of the app.
 *
 * Limits (by design, no fake behaviour): uploads continue while the BANA tab stays open
 * (in-app navigation is fine). They stop if the tab is closed/reloaded or the OS kills the browser.
 */
export type UploadTaskKind = 'post' | 'photo' | 'video' | 'reel' | 'story';
export type UploadTaskStatus = 'uploading' | 'processing' | 'success' | 'failed';

export interface UploadTask {
  id: string;
  kind: UploadTaskKind;
  fileName: string;
  pct: number;
  status: UploadTaskStatus;
  error?: string;
  retry?: () => void;
  cancel?: () => void;
  /** name:size:lastModified of the first file, used to stop the same file being uploaded twice at once. */
  fingerprint?: string;
  startedAt: number;
}

let tasks: UploadTask[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function commit(next: UploadTask[]) {
  tasks = next;
  emit();
}

export function startUploadTask(input: {
  kind: UploadTaskKind;
  fileName: string;
  retry?: () => void;
  cancel?: () => void;
  fingerprint?: string;
}): string {
  primeUiAudio(); // called from a user action, so later completion sounds are allowed by the browser
  const id = `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  commit([...tasks, { id, pct: 0, status: 'uploading', startedAt: Date.now(), ...input }]);
  return id;
}

export function updateUploadTask(id: string, patch: Partial<Omit<UploadTask, 'id'>>) {
  if (!tasks.some((t) => t.id === id)) return;
  commit(tasks.map((t) => (t.id === id ? { ...t, ...patch, pct: Math.max(0, Math.min(100, Math.round(patch.pct ?? t.pct))) } : t)));
}

export function fileFingerprint(file: { name: string; size: number; lastModified?: number }): string {
  return `${file.name}:${file.size}:${file.lastModified ?? 0}`;
}

/** True when a task for this exact file is already uploading/processing. */
export function isDuplicateUpload(fingerprint: string): boolean {
  return tasks.some((t) => t.fingerprint === fingerprint && (t.status === 'uploading' || t.status === 'processing'));
}

type CompletionListener = (info: { kind: UploadTaskKind }) => void;
const completionListeners = new Set<CompletionListener>();

/** Lets screens (Story bar, feeds) refresh once an upload is confirmed by the server. */
export function onUploadCompleted(cb: CompletionListener): () => void {
  completionListeners.add(cb);
  return () => completionListeners.delete(cb);
}

type SuccessListener = (info: { kind: UploadTaskKind }) => void;
const successListeners = new Set<SuccessListener>();

/** Uploads of these kinds take the person back to the Home page once they are confirmed. */
export const AUTO_HOME_KINDS: ReadonlyArray<UploadTaskKind> = ['post', 'photo', 'video'];

export const UPLOAD_SUCCESS_TEXT: Record<UploadTaskKind, { title: string; sub: string }> = {
  post: { title: 'Post Published Successfully!', sub: 'Your post is now live on BANA' },
  photo: { title: 'Photo Uploaded Successfully!', sub: 'Your photo is now live on BANA' },
  video: { title: 'Video Uploaded Successfully!', sub: 'Your video is now live on BANA' },
  reel: { title: 'Reel Published Successfully!', sub: 'Your reel is now live in Reels' },
  story: { title: 'Story Posted Successfully!', sub: 'Your story is visible for 24 hours' },
};

/** The success popup / "go Home" handler listens here. Only fired for confirmed, non-draft publishes. */
export function onUploadSuccessAnnounced(cb: SuccessListener): () => void {
  successListeners.add(cb);
  return () => successListeners.delete(cb);
}

export function announceUploadSuccess(kind: UploadTaskKind) {
  successListeners.forEach((cb) => {
    try {
      cb({ kind });
    } catch {
      /* a listener must never break an upload */
    }
  });
}

export function completeUploadTask(id: string, opts: { announce?: boolean } = {}) {
  const done = tasks.find((t) => t.id === id);
  updateUploadTask(id, { status: 'success', pct: 100, error: undefined });
  if (done) {
    if (done.kind === 'story') playUploadCompleteSound();
    completionListeners.forEach((cb) => {
      try {
        cb({ kind: done.kind });
      } catch {
        /* a listener must never break an upload */
      }
    });
  }
  if (opts.announce && done) announceUploadSuccess(done.kind);
  // When the success popup takes over, the progress card only needs to stay long enough to show 100%.
  window.setTimeout(() => dismissUploadTask(id), opts.announce ? 900 : 4000);
}

export function failUploadTask(id: string, error: string, opts: { retryable?: boolean } = {}) {
  updateUploadTask(id, { status: 'failed', error, ...(opts.retryable === false ? { retry: undefined } : {}) });
}

export function dismissUploadTask(id: string) {
  commit(tasks.filter((t) => t.id !== id));
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useUploadTasks(): UploadTask[] {
  return useSyncExternalStore(subscribe, () => tasks, () => tasks);
}

export function hasActiveUploads(): boolean {
  return tasks.some((t) => t.status === 'uploading' || t.status === 'processing');
}
