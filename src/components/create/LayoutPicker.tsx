import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import {
  POST_LAYOUTS,
  PostMediaLayout,
  availableLayouts,
  type PostLayout,
} from '@/src/components/feed/PostMediaLayout';

/**
 * Layout dropdown for photo / video posts: Classic, Columns, Frame. Changing it updates the live preview
 * straight away. Layouts that don't fit the selection (e.g. Columns with one photo, or any video) are disabled.
 */
export function LayoutPicker({
  kind,
  files,
  value,
  onChange,
}: {
  kind: 'image' | 'video';
  files: File[];
  value: PostLayout;
  onChange: (next: PostLayout) => void;
}) {
  const [open, setOpen] = useState(true);
  const allowed = availableLayouts(kind, files.length);
  const current = POST_LAYOUTS.find((l) => l.id === value) || POST_LAYOUTS[0];

  // object URLs for the live preview (revoked when the selection changes)
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [files.length]);

  // keep the choice valid when the selection changes (e.g. a photo was removed)
  useEffect(() => {
    if (!allowed.includes(value)) onChange('classic');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed.join(','), value]);

  if (files.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="post-layout-options"
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="text-sm font-semibold">
            Layout <span className="font-medium text-neutral-500">· {current.label}</span>
          </span>
          <ChevronDown className={`w-4 h-4 text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div id="post-layout-options" role="radiogroup" aria-label="Post layout" className="grid grid-cols-3 gap-2 px-3 pb-3">
            {POST_LAYOUTS.map((l) => {
              const enabled = allowed.includes(l.id);
              const selected = value === l.id;
              const Icon = l.icon;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={!enabled}
                  onClick={() => onChange(l.id)}
                  title={enabled ? l.hint : l.id === 'columns' ? (kind === 'video' ? 'Columns is for photos' : 'Add two or more photos to use Columns') : ''}
                  className={`relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-xs font-semibold transition-colors ${
                    selected
                      ? 'border-brand bg-brand/10 text-brand'
                      : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                  } ${enabled ? '' : 'opacity-40 cursor-not-allowed'}`}
                >
                  <Icon className="w-5 h-5" />
                  {l.label}
                  {selected && <Check className="absolute top-1.5 right-1.5 w-3.5 h-3.5" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live preview: updates the moment the layout changes */}
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-neutral-500">Preview</p>
        <div className="rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-950" data-testid="layout-preview" data-layout={value}>
          {kind === 'image' ? (
            value === 'classic' ? (
              <div className="relative">
                <img src={urls[Math.min(active, urls.length - 1)]} alt="" className="w-full max-h-[420px] object-cover" />
                {urls.length > 1 && (
                  <div className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-mono text-white">
                    {Math.min(active, urls.length - 1) + 1} / {urls.length}
                  </div>
                )}
                {urls.length > 1 && (
                  <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5 pointer-events-none">
                    {urls.map((_, i) => (
                      <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === active ? 'bg-white' : 'bg-white/50'}`} />
                    ))}
                  </div>
                )}
                {urls.length > 1 && (
                  <button type="button" onClick={() => setActive((a) => (a + 1) % urls.length)} aria-label="Next photo" className="absolute inset-y-0 right-0 w-1/3" />
                )}
              </div>
            ) : (
              <PostMediaLayout layout={value} images={urls} alt="Preview" activeIndex={active} onActiveChange={setActive} />
            )
          ) : (
            <div className={value === 'frame' ? 'p-3 sm:p-4' : ''}>
              <video
                src={`${urls[0]}#t=0.001`}
                muted
                playsInline
                controls
                preload="metadata"
                className={`w-full max-h-[420px] bg-black ${value === 'frame' ? 'rounded-xl shadow-[0_6px_20px_rgba(15,23,42,0.18)] ring-1 ring-black/10' : ''}`}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
