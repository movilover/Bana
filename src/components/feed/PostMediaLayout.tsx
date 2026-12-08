import React from 'react';
import { Frame, Image as ImageIcon, LayoutGrid } from 'lucide-react';
import { ResilientImage } from '@/src/components/common/Avatar';
import { availableLayouts, coerceLayout, type PostLayout } from '@/src/lib/postLayout';

export type { PostLayout };

export const POST_LAYOUTS: { id: PostLayout; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'classic', label: 'Classic', hint: 'A simple post', icon: ImageIcon },
  { id: 'columns', label: 'Columns', hint: 'Photos in a grid', icon: LayoutGrid },
  { id: 'frame', label: 'Frame', hint: 'Framed like a print', icon: Frame },
];

export { availableLayouts, coerceLayout };

/** Grid ("Columns") and framed ("Frame") presentation of photos. Classic is the feed's own carousel. */
export function PostMediaLayout({
  layout,
  images,
  alt,
  activeIndex,
  onActiveChange,
  onOpen,
}: {
  layout: 'columns' | 'frame';
  images: string[];
  alt: string;
  activeIndex: number;
  onActiveChange: (i: number) => void;
  onOpen?: (i: number) => void;
}) {
  if (layout === 'frame') {
    const i = Math.min(activeIndex, images.length - 1);
    return (
      <div className="p-3 sm:p-4 bg-neutral-100 dark:bg-neutral-950">
        <figure className="mx-auto max-w-[460px] rounded-xl bg-white dark:bg-neutral-900 p-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.14)] ring-1 ring-black/5 dark:ring-white/10">
          <ResilientImage src={images[i]} alt={alt} className="w-full max-h-[520px] aspect-[4/5] object-cover rounded-md" />
          {images.length > 1 && (
            <div className="mt-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Photos">
              {images.map((src, idx) => (
                <button
                  key={`${src}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === i}
                  aria-label={`Photo ${idx + 1} of ${images.length}`}
                  onClick={() => onActiveChange(idx)}
                  className={`h-14 w-14 shrink-0 rounded-md overflow-hidden ring-2 ${idx === i ? 'ring-brand' : 'ring-transparent opacity-70'}`}
                >
                  <ResilientImage src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </figure>
      </div>
    );
  }

  // columns
  const shown = images.slice(0, 4);
  const extra = images.length - shown.length;
  const tile = (src: string, idx: number, cls: string) => (
    <button
      key={`${src}-${idx}`}
      type="button"
      onClick={() => onOpen?.(idx)}
      aria-label={`Open photo ${idx + 1} of ${images.length}`}
      className={`relative overflow-hidden bg-neutral-200 dark:bg-neutral-800 ${cls}`}
    >
      <ResilientImage src={src} alt={idx === 0 ? alt : ''} className="absolute inset-0 h-full w-full object-cover" />
      {extra > 0 && idx === shown.length - 1 && (
        <span className="absolute inset-0 bg-black/55 text-white text-2xl font-bold flex items-center justify-center">+{extra}</span>
      )}
    </button>
  );

  if (shown.length === 2)
    return <div className="grid grid-cols-2 gap-1">{shown.map((s, i) => tile(s, i, 'aspect-[3/4]'))}</div>;
  if (shown.length === 3)
    return (
      <div className="grid grid-cols-2 grid-rows-2 gap-1 aspect-[4/3]">
        {tile(shown[0], 0, 'row-span-2')}
        {tile(shown[1], 1, '')}
        {tile(shown[2], 2, '')}
      </div>
    );
  if (shown.length >= 4)
    return <div className="grid grid-cols-2 grid-rows-2 gap-1 aspect-square">{shown.map((s, i) => tile(s, i, ''))}</div>;
  return <ResilientImage src={images[0]} alt={alt} className="w-full max-h-[540px] object-cover" />;
}
