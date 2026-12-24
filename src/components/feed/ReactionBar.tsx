import { ReactionIcon } from '@/src/components/feed/ReactionIcons';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ThumbsUp } from 'lucide-react';
import type { ReactionType } from '@/src/types/bana';
import { formatCompactNumber } from '@/src/lib/mediaUtils';
import { playReactionSound } from '@/src/lib/reactionSound';

export interface ReactionMeta {
  type: ReactionType;
  label: string;
  emoji: string;
  textColor: string;
}

export const REACTIONS: ReactionMeta[] = [
  { type: 'like', label: 'Like', emoji: '👍', textColor: 'text-brand' },
  { type: 'love', label: 'Love', emoji: '❤️', textColor: 'text-danger-fg' },
  { type: 'care', label: 'Care', emoji: '🥰', textColor: 'text-amber-500' },
  { type: 'haha', label: 'Haha', emoji: '😂', textColor: 'text-amber-500' },
  { type: 'wow', label: 'Wow', emoji: '😮', textColor: 'text-amber-500' },
  { type: 'sad', label: 'Sad', emoji: '😢', textColor: 'text-amber-500' },
  { type: 'angry', label: 'Angry', emoji: '😡', textColor: 'text-orange-600' },
];

export function getReactionMeta(type: ReactionType | null | undefined): ReactionMeta {
  return REACTIONS.find((r) => r.type === type) || REACTIONS[0];
}

const LONG_PRESS_MS = 340;
const MOVE_CANCEL_PX = 10;

function haptic(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

/**
 * Like button with a Facebook-style reaction picker.
 * - Tap: the default Like (or toggles the current reaction), exactly as before.
 * - Press and hold (touch) or hover (mouse): a large animated tray rises with all 7 reactions.
 *   While the finger is still down, slide it across the tray: the emoji under the finger grows and shows
 *   its name; lift the finger to choose it. Lifting anywhere else leaves the tray open so you can tap one.
 */
export function ReactionPickerButton({
  currentReaction,
  totalCount,
  onSelect,
  variant = 'card',
}: {
  currentReaction: ReactionType | null;
  totalCount: number;
  onSelect: (reaction: ReactionType) => void;
  variant?: 'card' | 'overlay' | 'inline';
}) {
  const [open, setOpen] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const [hoverIdx, setHoverIdx] = useState(-1);
  const [burst, setBurst] = useState<{ key: number; emoji: string } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const closeTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const draggingRef = useRef(false);
  const hoverRef = useRef(-1);
  const startRef = useRef({ x: 0, y: 0 });
  const selectRef = useRef<(r: ReactionType) => void>(() => {});

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const setHover = (idx: number) => {
    if (hoverRef.current === idx) return;
    hoverRef.current = idx;
    setHoverIdx(idx);
    if (idx >= 0) haptic(6);
  };

  const openTray = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(true);
  };

  const scheduleClose = () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 260);
  };

  // Keep the tray fully inside the viewport (never cut off on small screens).
  useLayoutEffect(() => {
    if (!open || !trayRef.current) {
      setShiftX(0);
      return;
    }
    const rect = trayRef.current.getBoundingClientRect();
    const margin = 8;
    let dx = 0;
    if (rect.right > window.innerWidth - margin) dx = window.innerWidth - margin - rect.right;
    if (rect.left + dx < margin) dx = margin - rect.left;
    setShiftX(dx);
  }, [open]);

  // Tap outside closes the tray (touch screens have no mouse-leave).
  useEffect(() => {
    if (!open) {
      setHover(-1);
      return;
    }
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Finger still down after a long press: slide to pick, lift to choose.
  useEffect(() => {
    if (!open) return;
    const reactionAt = (x: number, y: number): number => {
      const tray = trayRef.current;
      if (!tray) return -1;
      const t = tray.getBoundingClientRect();
      // Only the tray (and a little above it, where a finger drifts) counts. The button itself sits below the
      // tray, so lifting the finger without sliding leaves the tray open for a tap, like Facebook.
      if (y < t.top - 70 || y > t.bottom + 4 || x < t.left - 14 || x > t.right + 14) return -1;
      let best = -1;
      let bestDist = Infinity;
      itemRefs.current.forEach((el, i) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        const d = Math.abs(x - (r.left + r.width / 2));
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      return bestDist <= 34 ? best : -1;
    };
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      setHover(reactionAt(e.clientX, e.clientY));
    };
    const onUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      const idx = e.type === 'pointercancel' ? -1 : reactionAt(e.clientX, e.clientY);
      if (idx >= 0) selectRef.current(REACTIONS[idx].type);
      else setHover(-1);
    };
    // A held finger must not scroll the page while choosing (the hold itself never started a scroll).
    const onTouchMove = (e: TouchEvent) => {
      if (draggingRef.current && e.cancelable) e.preventDefault();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      document.removeEventListener('touchmove', onTouchMove);
    };
  }, [open]);

  useEffect(
    () => () => {
      clearLongPress();
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    },
    []
  );

  const select = (reaction: ReactionType) => {
    draggingRef.current = false;
    playReactionSound(reaction);
    onSelect(reaction);
    const meta = getReactionMeta(reaction);
    setBurst({ key: Date.now(), emoji: reaction });
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setBurst(null), 850);
    haptic(12);
    setOpen(false);
  };
  selectRef.current = select;

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressedRef.current = false;
    startRef.current = { x: e.clientX, y: e.clientY };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      draggingRef.current = e.pointerType !== 'mouse';
      haptic(14);
      setOpen(true);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!longPressTimerRef.current) return;
    if (Math.hypot(e.clientX - startRef.current.x, e.clientY - startRef.current.y) > MOVE_CANCEL_PX) clearLongPress();
  };

  const handlePointerEnd = () => clearLongPress();

  const handleButtonClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    select(currentReaction || 'like');
  };

  const activeMeta = currentReaction ? getReactionMeta(currentReaction) : null;

  const pressProps = {
    onClick: handleButtonClick,
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerEnd,
    onPointerCancel: handlePointerEnd,
    onPointerLeave: handlePointerEnd,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    style: { touchAction: 'manipulation', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } as React.CSSProperties,
    'aria-haspopup': 'true' as const,
    'aria-expanded': open,
  };

  const trayPosition =
    variant === 'overlay' ? 'right-12 bottom-0' : variant === 'inline' ? 'bottom-full left-0 mb-2' : 'bottom-full left-0 mb-3';

  const activeEmoji = (cls: string) =>
    activeMeta ? (
      <span key={burst?.key ?? 'static'} className={`${cls} ${burst ? 'bana-react-bounce' : ''}`}>
        <ReactionIcon type={activeMeta.type} size={20} />
      </span>
    ) : null;

  return (
    <div
      ref={rootRef}
      className="relative inline-flex items-center"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') openTray();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') scheduleClose();
      }}
    >
      {open && (
        <div
          ref={trayRef}
          role="menu"
          aria-label="Choose a reaction"
          style={{ transform: `translateX(${shiftX}px)` }}
          className={`absolute z-30 max-w-[calc(100vw-16px)] ${trayPosition}`}
        >
          <div className="bana-react-tray flex items-end gap-0.5 px-2 pt-1.5 pb-1.5 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shadow-[0_10px_30px_rgba(0,0,0,0.25)]">
            {REACTIONS.map((r, i) => {
              const hovered = hoverIdx === i;
              return (
                <button
                  key={r.type}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  type="button"
                  role="menuitem"
                  title={r.label}
                  aria-label={r.label}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setHover(i);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType === 'mouse') setHover(-1);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    longPressedRef.current = false;
                    select(r.type);
                  }}
                  className="relative flex items-end justify-center w-10 h-12 sm:w-11 sm:h-[52px] touch-manipulation"
                >
                  {hovered && (
                    <span className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-neutral-900/90 text-white text-[11px] font-semibold whitespace-nowrap shadow-lg">
                      {r.label}
                    </span>
                  )}
                  <span
                    className="bana-react-emoji block origin-bottom"
                    style={{ animationDelay: `${i * 38}ms` }}
                  >
                    <span
                      className="block text-[30px] sm:text-[33px] leading-none transition-transform duration-150 ease-out"
                      style={{
                        transform: hovered ? 'translateY(-14px) scale(1.65)' : currentReaction === r.type ? 'translateY(-4px) scale(1.2)' : 'none',
                        filter: hovered ? 'drop-shadow(0 6px 6px rgba(0,0,0,0.25))' : 'none',
                      }}
                    >
                      <ReactionIcon type={r.type} size={34} className="bana-reaction" />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {burst && (
        <span
          key={burst.key}
          aria-hidden="true"
          className="bana-react-burst pointer-events-none absolute left-1/2 top-0 z-20 text-3xl leading-none"
        >
          <ReactionIcon type={burst.emoji as any} size={34} />
        </span>
      )}

      {variant === 'overlay' ? (
        <button type="button" {...pressProps} className="flex flex-col items-center gap-1">
          <span
            className={`h-11 w-11 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-lg transition-transform active:scale-90 ${
              activeMeta ? 'ring-2 ring-white/40' : 'text-white'
            }`}
          >
            {activeMeta ? activeEmoji('') : <ThumbsUp className="w-5 h-5" />}
          </span>
          <span className="text-[11px] font-mono font-semibold text-white tabular-nums">
            {formatCompactNumber(totalCount)}
          </span>
        </button>
      ) : variant === 'inline' ? (
        <button
          type="button"
          {...pressProps}
          className={`inline-flex items-center gap-1 min-h-[32px] px-1.5 -mx-1.5 rounded-md text-[11px] font-semibold transition-colors ${
            activeMeta ? activeMeta.textColor : 'text-neutral-500 hover:text-neutral-950 dark:hover:text-white'
          }`}
        >
          {activeMeta ? activeEmoji('text-sm leading-none') : <ThumbsUp className="w-3.5 h-3.5" />}
          <span>{activeMeta ? activeMeta.label : 'Like'}</span>
          {totalCount > 0 && <span className="font-mono tabular-nums opacity-80">{formatCompactNumber(totalCount)}</span>}
        </button>
      ) : (
        <button
          type="button"
          {...pressProps}
          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors min-h-[40px] ${
            activeMeta
              ? activeMeta.textColor
              : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
          }`}
        >
          {activeMeta ? activeEmoji('text-base leading-none') : <ThumbsUp className="w-4 h-4" />}
          <span>{activeMeta ? activeMeta.label : 'Like'}</span>
          <span className="font-mono tabular-nums text-[11px] opacity-85">
            {totalCount > 0 ? formatCompactNumber(totalCount) : ''}
          </span>
        </button>
      )}
    </div>
  );
}

export function ReactionSummary({
  summary,
  totalCount,
}: {
  summary?: Record<string, number>;
  totalCount: number;
}) {
  if (totalCount <= 0) return null;

  const activeTypes = REACTIONS.filter((r) => (summary?.[r.type] || 0) > 0)
    .sort((a, b) => (summary?.[b.type] || 0) - (summary?.[a.type] || 0))
    .slice(0, 3);

  const displayIcons = activeTypes.length > 0 ? activeTypes : [REACTIONS[0]];

  return (
    <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
      <div className="flex items-center -space-x-1">
        {displayIcons.map((r) => (
          <span
            key={r.type}
            title={r.label}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px]"
          >
            {r.emoji}
          </span>
        ))}
      </div>
      <span className="font-mono tabular-nums">{formatCompactNumber(totalCount)}</span>
    </div>
  );
}
