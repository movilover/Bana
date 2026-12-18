import React from 'react';

interface Props {
  label: string;
  loadedCount: number;
  loading: boolean;
  exhausted: boolean;
  onLoadMore: () => void;
}

/** Footer shown under capped admin lists so older records are always reachable. */
export function LoadMoreBar({ label, loadedCount, loading, exhausted, onLoadMore }: Props) {
  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3 text-xs">
      <span className="text-neutral-500" role="status">
        {loadedCount.toLocaleString()} {label} loaded{exhausted ? ' — that is everything.' : '. Older records may exist.'}
      </span>
      <button
        type="button"
        onClick={onLoadMore}
        disabled={loading || exhausted}
        className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 font-semibold disabled:opacity-50"
      >
        {loading ? 'Loading…' : exhausted ? 'No more' : 'Load older'}
      </button>
    </div>
  );
}
