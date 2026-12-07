import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { BanaMark } from '@/src/components/common/BanaBrand';
import {
  AUTO_HOME_KINDS,
  UPLOAD_SUCCESS_TEXT,
  onUploadSuccessAnnounced,
  type UploadTaskKind,
} from '@/src/lib/uploadTracker';

const SHOW_MS = 3800;

/**
 * After a confirmed publish: take the person back to Home (posts, photos and videos) and show a small BANA-styled
 * success popup there. Mounted once inside the router, so it works even if the person moved to another page while
 * the upload was running. Drafts never trigger it.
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
        if (AUTO_HOME_KINDS.includes(kind) && pathRef.current !== '/discover') navigate('/discover');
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

  return (
    <div
      key={popup.id}
      role="status"
      aria-live="polite"
      className="bana-popup-in fixed left-1/2 z-[95] w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-950 dark:text-white shadow-[0_12px_40px_rgba(0,0,0,0.22)]"
      style={{ top: 'max(0.75rem, env(safe-area-inset-top))', ['--bana-popup-ms' as string]: `${SHOW_MS}ms` }}
    >
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="bana-check-pop h-9 w-9 shrink-0 rounded-full bg-emerald-500 text-white flex items-center justify-center">
          <Check className="w-5 h-5" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-tight">{text.title}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">{text.sub}</p>
        </div>
        <BanaMark className="h-7 w-7 shrink-0 opacity-90" />
        <button
          type="button"
          onClick={() => setPopup(null)}
          aria-label="Dismiss"
          className="h-8 w-8 shrink-0 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-500"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="h-[3px] bg-neutral-100 dark:bg-neutral-800">
        <div className="bana-popup-bar h-full bg-neutral-950 dark:bg-white" />
      </div>
    </div>
  );
}
