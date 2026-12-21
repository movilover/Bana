import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Minus, Plus, RotateCcw, X } from 'lucide-react';

interface ImageCropModalProps {
  file: File;
  /** 'round' = profile picture (circle mask), 'rect' = cover photo. */
  shape: 'round' | 'rect';
  /** width / height of the frame. */
  aspect: number;
  title: string;
  /** Width in pixels of the saved image (height follows the aspect). */
  outputWidth: number;
  busy?: boolean;
  progress?: number | null;
  onCancel: () => void;
  onSave: (cropped: File) => void;
}

/**
 * Pick-then-adjust photo editor: drag to move, slider / buttons / mouse wheel / pinch to zoom.
 * What is inside the frame is exactly what is saved.
 */
export function ImageCropModal({ file, shape, aspect, title, outputWidth, busy, progress, onCancel, onSave }: ImageCropModalProps) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 }); // image centre relative to frame centre (px)
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState({ w: 300, h: 300 / aspect });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.onerror = () => setFailed(true);
    i.src = url;
  }, [url]);

  // Frame size follows the available width.
  useEffect(() => {
    const measure = () => {
      const el = frameRef.current?.parentElement;
      const maxW = Math.min(el?.clientWidth || 340, 560);
      const maxH = Math.min(window.innerHeight * 0.5, 460);
      const w = Math.min(maxW, maxH * aspect);
      setFrame({ w, h: w / aspect });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [aspect]);

  const base = img ? Math.max(frame.w / img.naturalWidth, frame.h / img.naturalHeight) : 1;
  const scale = base * zoom;

  const clamp = useCallback(
    (x: number, y: number, z: number) => {
      if (!img) return { x: 0, y: 0 };
      const sc = base * z;
      const maxX = Math.max(0, (img.naturalWidth * sc - frame.w) / 2);
      const maxY = Math.max(0, (img.naturalHeight * sc - frame.h) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
    },
    [img, base, frame.w, frame.h]
  );

  const applyZoom = (z: number) => {
    const nz = Math.min(4, Math.max(1, z));
    setZoom(nz);
    setOff((o) => clamp(o.x, o.y, nz));
  };
  useEffect(() => {
    setOff((o) => clamp(o.x, o.y, zoom));
  }, [frame.w, frame.h, clamp, zoom]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      drag.current = null;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = Array.from(pointers.current.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      applyZoom(pinch.current.zoom * (d / (pinch.current.dist || 1)));
      return;
    }
    if (drag.current) {
      setOff(clamp(drag.current.ox + (e.clientX - drag.current.x), drag.current.oy + (e.clientY - drag.current.y), zoom));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    const rest = Array.from(pointers.current.values())[0];
    drag.current = rest ? { x: rest.x, y: rest.y, ox: off.x, oy: off.y } : null;
  };

  const save = () => {
    if (!img) return;
    const outW = outputWidth;
    const outH = Math.round(outputWidth / aspect);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = outW / frame.w;
    const dw = img.naturalWidth * scale * ratio;
    const dh = img.naturalHeight * scale * ratio;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, outW / 2 + off.x * ratio - dw / 2, outH / 2 + off.y * ratio - dh / 2, dw, dh);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        onSave(new File([blob], `${shape === 'round' ? 'avatar' : 'cover'}_${Date.now()}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92
    );
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/70 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full sm:max-w-xl bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white rounded-t-3xl sm:rounded-3xl overflow-hidden flex flex-col max-h-[100dvh]">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-neutral-100 dark:border-neutral-800">
          <h2 className="font-display font-bold text-lg">{title}</h2>
          <button type="button" onClick={onCancel} disabled={busy} aria-label="Close" className="h-10 w-10 -mr-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900 flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-5 space-y-4 overflow-y-auto">
          <div className="flex justify-center">
            <div
              ref={frameRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={(e) => applyZoom(zoom * (e.deltaY < 0 ? 1.08 : 0.92))}
              className={`relative overflow-hidden bg-neutral-200 dark:bg-neutral-900 touch-none select-none cursor-grab active:cursor-grabbing ${
                shape === 'round' ? 'rounded-full' : 'rounded-2xl'
              }`}
              style={{ width: frame.w, height: frame.h }}
            >
              {img && (
                <img
                  src={url}
                  alt=""
                  draggable={false}
                  className="absolute max-w-none pointer-events-none"
                  style={{
                    width: img.naturalWidth * scale,
                    height: img.naturalHeight * scale,
                    left: frame.w / 2 + off.x - (img.naturalWidth * scale) / 2,
                    top: frame.h / 2 + off.y - (img.naturalHeight * scale) / 2,
                  }}
                />
              )}
              {!img && !failed && (
                <div className="absolute inset-0 flex items-center justify-center text-neutral-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              )}
              {failed && <p className="absolute inset-0 flex items-center justify-center text-sm text-neutral-500 text-center px-6">This image could not be opened. Please choose another photo.</p>}
              {/* thirds grid helps to line things up */}
              <div className="absolute inset-0 pointer-events-none opacity-40 [background-image:linear-gradient(to_right,transparent_33%,rgba(255,255,255,.7)_33%,rgba(255,255,255,.7)_calc(33%+1px),transparent_calc(33%+1px),transparent_66%,rgba(255,255,255,.7)_66%,rgba(255,255,255,.7)_calc(66%+1px),transparent_calc(66%+1px)),linear-gradient(to_bottom,transparent_33%,rgba(255,255,255,.7)_33%,rgba(255,255,255,.7)_calc(33%+1px),transparent_calc(33%+1px),transparent_66%,rgba(255,255,255,.7)_66%,rgba(255,255,255,.7)_calc(66%+1px),transparent_calc(66%+1px))]" />
            </div>
          </div>

          <p className="text-center text-xs text-neutral-500">Drag to move · pinch, scroll or use the slider to zoom</p>

          <div className="flex items-center gap-3">
            <button type="button" onClick={() => applyZoom(zoom - 0.2)} aria-label="Zoom out" className="h-10 w-10 shrink-0 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
              <Minus className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={zoom}
              onChange={(e) => applyZoom(Number(e.target.value))}
              aria-label="Zoom"
              className="flex-1 accent-[#0866FF]"
            />
            <button type="button" onClick={() => applyZoom(zoom + 0.2)} aria-label="Zoom in" className="h-10 w-10 shrink-0 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOff({ x: 0, y: 0 });
              }}
              aria-label="Reset"
              title="Reset"
              className="h-10 w-10 shrink-0 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          {busy && (
            <div className="h-1.5 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden" role="progressbar" aria-valuenow={progress ?? 0}>
              <div className="h-full bg-brand-solid transition-all" style={{ width: `${progress ?? 5}%` }} />
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onCancel} disabled={busy} className="h-11 px-5 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm font-semibold disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!img || busy}
            className="h-11 px-6 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
