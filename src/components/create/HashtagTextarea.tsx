import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hash } from 'lucide-react';
import { applyHashtagSuggestion, getActiveHashtagQuery } from '@/src/lib/hashtags';
import { suggestHashtags, warmHashtagIndex } from '@/src/lib/hashtagSuggestions';

interface Props {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  autoFocus?: boolean;
  ariaLabel?: string;
}

/**
 * Text box with live hashtag suggestions. As soon as the user types "#" (and then a letter or digit),
 * matching hashtags that other people already use appear as chips right under the box; tapping one
 * completes the word. Suggestions never block typing and fail silently if the list can't be loaded.
 */
export function HashtagTextarea({ value, onChange, placeholder, rows = 5, className, autoFocus, ariaLabel }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(value.length);
  const [items, setItems] = useState<Array<{ tag: string; total: number }>>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);

  const active = getActiveHashtagQuery(value, caret);
  const query = active ? active.query : null;
  const hidden = active !== null && dismissedAt === active.start;

  useEffect(() => {
    warmHashtagIndex();
  }, []);

  useEffect(() => {
    if (query === null) {
      setItems([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      suggestHashtags(query, 8).then((res) => {
        if (cancelled) return;
        // Don't offer a tag the user has already typed in full and nothing else.
        setItems(res.filter((r) => !(r.tag === query && res.length === 1)));
        setActiveIdx(0);
      });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const syncCaret = useCallback(() => {
    const el = ref.current;
    if (el) setCaret(el.selectionStart ?? el.value.length);
  }, []);

  const choose = (tag: string) => {
    if (!active) return;
    const r = applyHashtagSuggestion(value, active, tag);
    onChange(r.text);
    setDismissedAt(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(r.caret, r.caret);
      setCaret(r.caret);
    });
  };

  const showChips = active !== null && !hidden && items.length > 0;

  return (
    <div className="space-y-2">
      <textarea
        ref={ref}
        value={value}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        rows={rows}
        placeholder={placeholder}
        className={className}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
        }}
        onSelect={syncCaret}
        onKeyUp={syncCaret}
        onClick={syncCaret}
        onKeyDown={(e) => {
          if (!showChips) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            setActiveIdx((i) => (i + 1) % items.length);
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            setActiveIdx((i) => (i - 1 + items.length) % items.length);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            choose(items[activeIdx]?.tag || items[0].tag);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDismissedAt(active!.start);
          }
        }}
      />

      {showChips ? (
        <div
          role="listbox"
          aria-label="Hashtag suggestions"
          className="flex gap-2 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1"
        >
          {items.map((it, idx) => (
            <button
              key={it.tag}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              // keep the keyboard open and the caret in place while tapping a suggestion
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(it.tag)}
              className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${
                idx === activeIdx
                  ? 'border-brand bg-brand/10 text-brand'
                  : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 hover:border-brand'
              }`}
            >
              <Hash className="w-3.5 h-3.5" />
              {it.tag}
              <span className="text-[11px] font-medium text-neutral-500">{it.total}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-neutral-500">Tip: type # to add a hashtag. People can find your post by it.</p>
      )}
    </div>
  );
}
