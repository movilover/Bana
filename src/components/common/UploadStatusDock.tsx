import React from 'react';
import { CheckCircle2, Loader2, RotateCcw, X, AlertCircle } from 'lucide-react';
import { BanaLogo } from '@/src/components/common/BanaLogo';
import { dismissUploadTask, useUploadTasks, type UploadTask } from '@/src/lib/uploadTracker';

const KIND_LABEL: Record<UploadTask['kind'], string> = {
  post: 'Post',
  photo: 'Photo',
  video: 'Video',
  reel: 'Reel',
  story: 'Story',
};

function statusText(t: UploadTask): string {
  if (t.status === 'uploading') return `Uploading ${KIND_LABEL[t.kind]}...`;
  if (t.status === 'processing') return 'Finishing up...';
  if (t.status === 'success') return `${KIND_LABEL[t.kind]} uploaded`;
  return 'Upload failed';
}

const ACTIVE_NOUN: Record<UploadTask['kind'], string> = {
  post: 'post',
  photo: 'photo',
  video: 'video',
  reel: 'reel',
  story: 'story',
};

/** Thin bar under the header: the page stays fully usable while the upload runs. */
function UploadTopBar({ t, others }: { t: UploadTask; others: number }) {
  const pct = Math.max(0, Math.min(100, t.pct));
  return (
    <div
      role="progressbar"
      aria-label={statusText(t)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="fixed inset-x-0 top-14 z-[45] bg-white/95 dark:bg-neutral-900/95 border-b border-neutral-200 dark:border-neutral-800"
    >
      <div className="flex items-center gap-2 px-4 py-1.5 text-xs font-semibold">
        <span className="flex-1 truncate">
          {t.status === 'processing' ? 'Finishing up...' : `Uploading your ${ACTIVE_NOUN[t.kind]}...`}
          {others > 0 ? ` (+${others} more)` : ''}
        </span>
        <span className="max-w-[30%] truncate font-normal text-neutral-500">{t.fileName}</span>
        <span className="tabular-nums">{pct}%</span>
        {t.cancel && (
          <button type="button" onClick={t.cancel} aria-label="Cancel upload" className="p-0.5">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <div className="h-[3px] bg-blue-100 dark:bg-neutral-800">
        <div className="h-full bg-brand-solid transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function UploadStatusDock() {
  const allTasks = useUploadTasks();
  if (allTasks.length === 0) return null;
  const running = allTasks.filter((t) => t.status === 'uploading' || t.status === 'processing');
  const tasks = allTasks.filter((t) => t.status !== 'uploading' && t.status !== 'processing');

  return (
    <>
      {running[0] && <UploadTopBar t={running[0]} others={running.length - 1} />}
      {tasks.some((t) => t.status === 'success' || t.status === 'failed') && (
    <div
      className="fixed inset-x-0 bottom-20 lg:bottom-4 z-[60] flex flex-col items-center gap-2 px-3 pointer-events-none"
      aria-live="polite"
    >
      {tasks.filter((t) => t.status !== 'uploading' && t.status !== 'processing').map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto w-full max-w-sm rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-xl p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <BanaLogo compact />
            <p className="flex-1 min-w-0 text-xs font-semibold text-neutral-950 dark:text-white truncate">
              {statusText(t)}
            </p>
            {t.status !== 'uploading' && t.status !== 'processing' && (
              <button
                type="button"
                onClick={() => dismissUploadTask(t.id)}
                aria-label="Dismiss"
                className="h-8 w-8 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-600 dark:text-neutral-300"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <p className="text-[11px] text-neutral-500 truncate">{t.fileName}</p>

          {(t.status === 'uploading' || t.status === 'processing') && (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                <div className="h-full rounded-full bg-neutral-950 dark:bg-white transition-all" style={{ width: `${t.pct}%` }} />
              </div>
              <div className="flex items-center justify-between text-[11px] text-neutral-600 dark:text-neutral-400">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" /> Keep BANA open until this finishes
                </span>
                <span className="font-mono tabular-nums font-semibold text-neutral-950 dark:text-white">{t.pct === 99 ? 'Finishing…' : `${t.pct}%`}</span>
              </div>
              {t.cancel && (
                <button type="button" onClick={t.cancel} className="text-[11px] font-semibold underline text-neutral-600 dark:text-neutral-400">
                  Cancel upload
                </button>
              )}
            </div>
          )}

          {t.status === 'success' && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-800 dark:text-neutral-200">
              <CheckCircle2 className="w-4 h-4" /> Confirmed by the server
            </p>
          )}

          {t.status === 'failed' && (
            <div className="space-y-2">
              <p className="inline-flex items-start gap-1.5 text-xs text-neutral-800 dark:text-neutral-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="whitespace-pre-line">{t.error || 'Something went wrong while uploading.'}</span>
              </p>
              {t.retry && (
                <button
                  type="button"
                  onClick={() => {
                    const r = t.retry;
                    dismissUploadTask(t.id);
                    r?.();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Retry
                </button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
      )}
    </>
  );
}
