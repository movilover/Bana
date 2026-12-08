import React, { useEffect, useRef, useState } from 'react';
import { formatDurationClock } from '@/src/lib/videoUtils';

const MIN_CLIP_SECONDS = 1;
const FRAME_COUNT = 8;

interface ReelTrimTimelineProps {
  videoUrl: string;
  duration: number;
  start: number;
  end: number;
  current: number;
  onChange: (start: number, end: number) => void;
  onSeek: (t: number) => void;
}

/** Filmstrip with two drag handles (start / end) and a playhead. Frames are drawn locally; failures just leave a plain strip. */
export function ReelTrimTimeline({ videoUrl, duration, start, end, current, onChange, onSeek }: ReelTrimTimelineProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [frames, setFrames] = useState<string[]>([]);
  const dragRef = useRef<'start' | 'end' | null>(null);

  useEffect(() => {
    if (!videoUrl || !duration || duration <= 0) return;
    let cancelled = false;
    const v = document.createElement('video');
    v.src = videoUrl;
    v.muted = true;
    v.preload = 'auto';
    v.playsInline = true;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const out: string[] = [];
    const grab = (i: number) => {
      if (cancelled || !ctx) return;
      if (i >= FRAME_COUNT) {
        setFrames(out);
        return;
      }
      const onSeeked = () => {
        v.removeEventListener('seeked', onSeeked);
        try {
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          out.push(canvas.toDataURL('image/jpeg', 0.5));
        } catch {
          // frame could not be read: abandon the filmstrip quietly
          return;
        }
        grab(i + 1);
      };
      v.addEventListener('seeked', onSeeked);
      v.currentTime = Math.min(duration - 0.05, (duration * (i + 0.5)) / FRAME_COUNT);
    };
    v.addEventListener('loadeddata', () => grab(0), { once: true });
    return () => {
      cancelled = true;
      v.removeAttribute('src');
      v.load();
    };
  }, [videoUrl, duration]);

  const toTime = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return 0;
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };

  const move = (clientX: number) => {
    const t = toTime(clientX);
    if (dragRef.current === 'start') {
      const s = Math.min(t, end - MIN_CLIP_SECONDS);
      onChange(Math.max(0, s), end);
      onSeek(Math.max(0, s));
    } else if (dragRef.current === 'end') {
      const e = Math.max(t, start + MIN_CLIP_SECONDS);
      onChange(start, Math.min(duration, e));
      onSeek(Math.max(start, Math.min(duration, e) - 0.1));
    }
  };

  const pct = (t: number) => `${duration > 0 ? (t / duration) * 100 : 0}%`;
  const handleCls =
    'absolute top-0 bottom-0 w-3.5 -ml-[7px] rounded-md bg-white shadow flex items-center justify-center touch-none cursor-ew-resize z-10';

  return (
    <div className="space-y-1.5 select-none">
      <div
        ref={trackRef}
        className="relative h-14 rounded-lg bg-neutral-800 overflow-visible"
        onPointerMove={(e) => dragRef.current && move(e.clientX)}
        onPointerUp={() => (dragRef.current = null)}
        onPointerCancel={() => (dragRef.current = null)}
      >
        <div className="absolute inset-0 flex rounded-lg overflow-hidden">
          {frames.length > 0
            ? frames.map((f, i) => <img key={i} src={f} alt="" draggable={false} className="h-full flex-1 min-w-0 object-cover" />)
            : null}
        </div>
        {/* dimmed outside the kept range */}
        <div className="absolute inset-y-0 left-0 bg-black/60 rounded-l-lg pointer-events-none" style={{ width: pct(start) }} />
        <div className="absolute inset-y-0 right-0 bg-black/60 rounded-r-lg pointer-events-none" style={{ width: `calc(100% - ${pct(end)})` }} />
        <div
          className="absolute inset-y-0 border-y-2 border-white pointer-events-none"
          style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }}
        />
        {/* tap the strip to move the playhead */}
        <div className="absolute inset-0 cursor-pointer" onClick={(e) => onSeek(Math.max(start, Math.min(end, toTime(e.clientX))))} />
        <div className="absolute inset-y-0 w-0.5 bg-brand pointer-events-none" style={{ left: pct(Math.max(start, Math.min(end, current))) }} />
        <button
          type="button"
          aria-label="Trim start"
          className={handleCls}
          style={{ left: pct(start) }}
          onPointerDown={(e) => {
            dragRef.current = 'start';
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') onChange(Math.max(0, start - 0.5), end);
            if (e.key === 'ArrowRight') onChange(Math.min(end - MIN_CLIP_SECONDS, start + 0.5), end);
          }}
        >
          <span className="h-5 w-0.5 rounded bg-neutral-400" />
        </button>
        <button
          type="button"
          aria-label="Trim end"
          className={handleCls}
          style={{ left: pct(end) }}
          onPointerDown={(e) => {
            dragRef.current = 'end';
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') onChange(start, Math.max(start + MIN_CLIP_SECONDS, end - 0.5));
            if (e.key === 'ArrowRight') onChange(start, Math.min(duration, end + 0.5));
          }}
        >
          <span className="h-5 w-0.5 rounded bg-neutral-400" />
        </button>
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-neutral-400">
        <span>{formatDurationClock(start)}</span>
        <span className="text-neutral-200 font-semibold">{formatDurationClock(Math.max(0, end - start))} selected</span>
        <span>{formatDurationClock(end)}</span>
      </div>
    </div>
  );
}
