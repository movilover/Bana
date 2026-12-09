import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Heart, ThumbsUp } from 'lucide-react';
import type { ReactionType } from '@/src/types/bana';
import { getReactionMeta } from '@/src/components/feed/ReactionBar';

/** The seven Story reactions, in display order. */
export const STORY_REACTION_ORDER: ReactionType[] = ['like', 'love', 'haha', 'care', 'wow', 'sad', 'angry'];

/** A press shorter than this is a tap (toggle). Longer is a "hold" (keeps the reaction, never removes it). */
const TAP_MS = 350;
const SPAWN_MS = 130;
const SPAWN_MS_REDUCED = 400;
const MAX_LIVE = 26;

interface Motion {
  dur: [number, number]; // seconds
  drift: number; // px sideways
  rot: number; // deg
  size: [number, number]; // px
  rise: [number, number]; // vh
  glow: string;
  shake?: boolean;
}

/** Each reaction keeps its own look and motion. */
const MOTION: Record<ReactionType, Motion> = {
  like: { dur: [1.7, 2.3], drift: 46, rot: 10, size: [38, 58], rise: [46, 66], glow: 'rgba(8,102,255,.55)' },
  love: { dur: [1.9, 2.7], drift: 54, rot: 8, size: [38, 62], rise: [48, 70], glow: 'rgba(243,62,88,.6)' },
  haha: { dur: [1.5, 2.1], drift: 72, rot: 28, size: [36, 54], rise: [44, 62], glow: 'rgba(255,193,7,.55)' },
  care: { dur: [1.8, 2.5], drift: 50, rot: 12, size: [36, 54], rise: [46, 64], glow: 'rgba(255,120,150,.55)' },
  wow: { dur: [1.6, 2.2], drift: 40, rot: 6, size: [40, 62], rise: [44, 62], glow: 'rgba(255,193,7,.55)' },
  sad: { dur: [2.3, 3.1], drift: 30, rot: 5, size: [34, 50], rise: [40, 56], glow: 'rgba(80,140,255,.5)' },
  angry: { dur: [1.3, 1.8], drift: 36, rot: 4, size: [38, 56], rise: [42, 60], glow: 'rgba(255,87,34,.6)', shake: true },
};

interface Particle {
  id: number;
  type: ReactionType;
  x: number;
  y: number;
  size: number;
  dx: number;
  rot: number;
  dur: number;
  rise: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function ReactionFace({ type, size }: { type: ReactionType; size: number }) {
  const meta = getReactionMeta(type);
  if (type === 'love') {
    return (
      <span
        className="flex items-center justify-center rounded-full bg-[#F33E58] text-white"
        style={{ width: size, height: size }}
      >
        <Heart style={{ width: size * 0.55, height: size * 0.55 }} className="fill-current" />
      </span>
    );
  }
  if (type === 'like') {
    return (
      <span
        className="flex items-center justify-center rounded-full bg-brand text-white"
        style={{ width: size, height: size }}
      >
        <ThumbsUp style={{ width: size * 0.5, height: size * 0.5 }} className="fill-current" />
      </span>
    );
  }
  return (
    <span className="flex items-center justify-center leading-none" style={{ width: size, height: size, fontSize: size * 0.82 }}>
      {meta.emoji}
    </span>
  );
}

interface StoryReactionBarProps {
  /** The signed-in user's saved reaction on this story. */
  current: ReactionType | null;
  /** Counts per reaction on this story, or null when they could not be read. */
  counts: Partial<Record<ReactionType, number>> | null;
  signedIn: boolean;
  onNeedAuth: () => void;
  /** Called once when the finger is lifted. `toggle` = a quick tap (tapping your own reaction removes it). `set` = a hold. */
  onCommit: (reaction: ReactionType, mode: 'toggle' | 'set') => void;
  /** Lets the story viewer pause the story timer while the user is holding. */
  onHoldChange?: (holding: boolean) => void;
}

/**
 * Facebook-style reaction row for Stories.
 * Press and hold (touch or mouse): the chosen reaction keeps floating up the screen until the finger lifts.
 * New reactions stop being created the instant the press ends; the ones already in the air finish their exit.
 * Only one reaction is saved per user, written once when the press ends.
 */
export function StoryReactionBar({ current, counts, signedIn, onNeedAuth, onCommit, onHoldChange }: StoryReactionBarProps) {
  const [particles, setParticles] = useState<Particle[]>([]);
  const [holding, setHolding] = useState<{ type: ReactionType; count: number } | null>(null);
  const [labelVisible, setLabelVisible] = useState<{ type: ReactionType; count: number } | null>(null);
  const holdRef = useRef<{
    type: ReactionType;
    startedAt: number;
    count: number;
    timer: number | null;
    x: number;
    y: number;
    pointerId: number;
  } | null>(null);
  const idRef = useRef(0);
  const labelTimer = useRef<number | null>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    try {
      reducedMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reducedMotion.current = false;
    }
  }, []);

  const spawn = useCallback(() => {
    const h = holdRef.current;
    if (!h) return;
    const m = MOTION[h.type];
    h.count += 1;
    const p: Particle = {
      id: ++idRef.current,
      type: h.type,
      x: h.x + rand(-18, 18),
      y: h.y - 8,
      size: Math.round(rand(m.size[0], m.size[1])),
      dx: rand(-m.drift, m.drift),
      rot: rand(-m.rot, m.rot),
      dur: rand(m.dur[0], m.dur[1]),
      rise: rand(m.rise[0], m.rise[1]),
    };
    setParticles((prev) => (prev.length >= MAX_LIVE ? [...prev.slice(prev.length - MAX_LIVE + 1), p] : [...prev, p]));
    setHolding({ type: h.type, count: h.count });
    try {
      if (h.count === 1) navigator.vibrate?.(8);
    } catch {
      /* not supported */
    }
  }, []);

  const finish = useCallback(
    (commit: boolean) => {
      const h = holdRef.current;
      if (!h) return;
      holdRef.current = null;
      if (h.timer !== null) window.clearInterval(h.timer);
      setHolding(null);
      onHoldChange?.(false);
      // keep the "Love · 24" pill visible a moment so the number can be read
      setLabelVisible({ type: h.type, count: h.count });
      if (labelTimer.current) window.clearTimeout(labelTimer.current);
      labelTimer.current = window.setTimeout(() => setLabelVisible(null), 900);
      if (commit) onCommit(h.type, Date.now() - h.startedAt < TAP_MS ? 'toggle' : 'set');
    },
    [onCommit, onHoldChange]
  );

  const begin = (type: ReactionType, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!signedIn) {
      onNeedAuth();
      return;
    }
    if (holdRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const r = e.currentTarget.getBoundingClientRect();
    holdRef.current = {
      type,
      startedAt: Date.now(),
      count: 0,
      timer: null,
      x: r.left + r.width / 2,
      y: r.top,
      pointerId: e.pointerId,
    };
    if (labelTimer.current) window.clearTimeout(labelTimer.current);
    setLabelVisible(null);
    onHoldChange?.(true);
    spawn();
    holdRef.current.timer = window.setInterval(spawn, reducedMotion.current ? SPAWN_MS_REDUCED : SPAWN_MS);
  };

  // Safety: never keep spawning if the page is hidden / the window loses focus / the component unmounts.
  useEffect(() => {
    const stop = () => finish(false);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [finish]);
  useEffect(
    () => () => {
      const h = holdRef.current;
      if (h?.timer) window.clearInterval(h.timer);
      holdRef.current = null;
      if (labelTimer.current) window.clearTimeout(labelTimer.current);
    },
    []
  );

  const total = counts ? Object.values(counts).reduce((a, b) => a + (b || 0), 0) : 0;
  const pill = holding || labelVisible;

  const layer =
    typeof document !== 'undefined'
      ? createPortal(
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[300] overflow-hidden">
            <style>{`
              @keyframes bana-story-float {
                0%   { transform: translate3d(-50%, 0, 0) scale(.35) rotate(0deg); opacity: 0; }
                10%  { opacity: 1; transform: translate3d(calc(-50% + var(--dx) * .15), -6vh, 0) scale(1) rotate(calc(var(--rot) * .3)); }
                70%  { opacity: 1; }
                100% { transform: translate3d(calc(-50% + var(--dx)), calc(var(--rise) * -1vh), 0) scale(.85) rotate(var(--rot)); opacity: 0; }
              }
              @keyframes bana-story-shake { 0%,100% { transform: translateX(0) } 25% { transform: translateX(-3px) rotate(-6deg) } 75% { transform: translateX(3px) rotate(6deg) } }
              .bana-story-float { position: fixed; will-change: transform, opacity; animation: bana-story-float var(--dur) cubic-bezier(.2,.7,.3,1) forwards; }
              .bana-story-shake { animation: bana-story-shake .18s linear infinite; }
              @media (prefers-reduced-motion: reduce) { .bana-story-float { animation-duration: .9s !important; } .bana-story-shake { animation: none; } }
            `}</style>
            {particles.map((p) => {
              const m = MOTION[p.type];
              return (
                <span
                  key={p.id}
                  className="bana-story-float"
                  onAnimationEnd={() => setParticles((prev) => prev.filter((x) => x.id !== p.id))}
                  style={
                    {
                      left: p.x,
                      top: p.y,
                      '--dx': `${p.dx}px`,
                      '--rot': `${p.rot}deg`,
                      '--rise': p.rise,
                      '--dur': `${p.dur}s`,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className={`block rounded-full ${m.shake ? 'bana-story-shake' : ''}`}
                    style={{ filter: `drop-shadow(0 0 10px ${m.glow})` }}
                  >
                    <ReactionFace type={p.type} size={p.size} />
                  </span>
                </span>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-2.5">
      {/* Live label while holding (reference: "Love · 24") or the hint */}
      <div className="h-8 flex items-center justify-center" aria-live="polite">
        {pill ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 backdrop-blur-sm px-3.5 py-1.5 text-[15px] font-bold text-white tabular-nums">
            <span className="text-base leading-none">{getReactionMeta(pill.type).emoji}</span>
            {getReactionMeta(pill.type).label} · {pill.count}
          </span>
        ) : (
          <span className="text-[13px] text-white/85">Press and hold to send reactions</span>
        )}
      </div>

      <div role="group" aria-label="React to this story" className="flex items-center justify-between gap-1">
        {STORY_REACTION_ORDER.map((type) => {
          const meta = getReactionMeta(type);
          const active = current === type;
          const holdingThis = holding?.type === type;
          return (
            <button
              key={type}
              type="button"
              aria-label={`${meta.label}${counts?.[type] ? ` (${counts[type]})` : ''}`}
              aria-pressed={active}
              onPointerDown={(e) => begin(type, e)}
              onPointerUp={() => finish(true)}
              onPointerCancel={() => finish(false)}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                  e.preventDefault();
                  if (!signedIn) return onNeedAuth();
                  onCommit(type, 'toggle');
                }
              }}
              className={`relative h-12 w-12 shrink-0 rounded-full flex items-center justify-center select-none touch-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent] transition-transform duration-150 ${
                holdingThis ? 'scale-125' : active ? 'scale-110' : 'active:scale-110'
              } ${active ? 'ring-2 ring-white/90' : ''}`}
              style={holdingThis ? { filter: `drop-shadow(0 0 12px ${MOTION[type].glow})` } : undefined}
            >
              <ReactionFace type={type} size={type === 'like' || type === 'love' ? 44 : 44} />
            </button>
          );
        })}
      </div>
      {total > 0 && <span className="sr-only">{total} reactions on this story</span>}
      {layer}
    </div>
  );
}
