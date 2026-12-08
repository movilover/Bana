import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, Home, X } from 'lucide-react';
import {
  AUTO_HOME_KINDS,
  UPLOAD_SUCCESS_TEXT,
  onUploadSuccessAnnounced,
  type UploadTaskKind,
} from '@/src/lib/uploadTracker';

const SHOW_MS = 7000;
const HOME = '/discover';

const CONFETTI = [
  { x: 8, c: '#3b82f6', d: 0, s: 8, r: 2 }, { x: 16, c: '#f59e0b', d: 120, s: 7, r: 1 }, { x: 24, c: '#6366f1', d: 60, s: 6, r: 3 },
  { x: 33, c: '#22c55e', d: 200, s: 7, r: 2 }, { x: 42, c: '#f97316', d: 20, s: 8, r: 1 }, { x: 50, c: '#3b82f6', d: 160, s: 6, r: 3 },
  { x: 58, c: '#a855f7', d: 90, s: 7, r: 2 }, { x: 66, c: '#f59e0b', d: 240, s: 8, r: 1 }, { x: 74, c: '#22c55e', d: 40, s: 6, r: 3 },
  { x: 82, c: '#6366f1', d: 180, s: 7, r: 2 }, { x: 90, c: '#f97316', d: 110, s: 8, r: 1 }, { x: 12, c: '#a855f7', d: 260, s: 6, r: 3 },
  { x: 38, c: '#3b82f6', d: 300, s: 7, r: 2 }, { x: 62, c: '#22c55e', d: 280, s: 6, r: 1 }, { x: 86, c: '#3b82f6', d: 330, s: 7, r: 3 },
];

/**
 * After a confirmed publish: take the person back to Home (posts, photos and videos) and show a success card with
 * a "Go to Home" button. Mounted once inside the router, so it also works when the upload finished while the
 * person was on another page. Drafts never trigger it.
 */
export function UploadSuccessHost() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;
  const [popup, setPopup] = useState<{ id: number; kind: UploadTaskKind } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () =>
      onUploadSuccessAnnounced(({ kind }) => {
        if (AUTO_HOME_KINDS.includes(kind) && pathRef.current !== HOME) navigate(HOME);
        setPopup({ id: Date.now(), kind });
        if (timerRef.current) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setPopup(null), SHOW_MS);
      }),
    [navigate]
  );

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    []
  );

  if (!popup) return null;
  const text = UPLOAD_SUCCESS_TEXT[popup.kind as UploadTaskKind];
  const close = () => setPopup(null);

  return (
    <div
      key={popup.id}
      className="fixed inset-0 z-[96] flex items-center justify-center p-6 bg-neutral-950/35 backdrop-blur-[2px]"
      onClick={close}
    >
      <div
        role="status"
        aria-live="polite"
        onClick={(e) => e.stopPropagation()}
        className="bana-popup-in relative w-full max-w-[330px] overflow-hidden rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-950 dark:text-white shadow-[0_20px_60px_rgba(0,0,0,0.3)] px-6 pt-10 pb-6 text-center"
      >
        {/* confetti (decorative) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-36 overflow-hidden" aria-hidden="true">
          {CONFETTI.map((p, i) => (
            <span
              key={i}
              className="bana-confetti absolute top-0 block"
              style={{
                left: `${p.x}%`,
                width: p.s,
                height: p.r === 3 ? p.s : p.s * 1.6,
                borderRadius: p.r === 3 ? 999 : 2,
                background: p.c,
                animationDelay: `${p.d}ms`,
              }}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-3 top-3 h-9 w-9 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-600 dark:text-neutral-300"
        >
          <X className="w-5 h-5" />
        </button>

        <span className="bana-check-pop relative mx-auto flex h-[84px] w-[84px] items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-500 text-white shadow-[0_8px_24px_rgba(34,197,94,0.35)]">
          <Check className="w-11 h-11" strokeWidth={3.2} />
        </span>

        <h2 className="mt-5 font-display text-[21px] font-extrabold leading-tight">{text.title}</h2>
        <p className="mt-1.5 text-[15px] text-neutral-500 dark:text-neutral-400">{text.sub}</p>

        <button
          type="button"
          onClick={() => {
            if (pathRef.current !== HOME) navigate(HOME);
            close();
          }}
          className="mt-6 w-full h-12 rounded-2xl bg-brand hover:bg-brand-hover text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition"
        >
          <Home className="w-[18px] h-[18px]" /> Go to Home
        </button>
      </div>
    </div>
  );
}
