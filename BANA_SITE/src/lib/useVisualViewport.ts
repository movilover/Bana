import { useEffect, useState } from 'react';

export interface ViewportBox {
  height: number;
  offsetTop: number;
  keyboardOpen: boolean;
}

/**
 * Tracks the *visible* viewport (window.visualViewport). On mobile browsers the visible area shrinks when the
 * on-screen keyboard opens, while `100vh` does not (iOS Safari) or changes inconsistently (Android Chrome).
 * Sizing a full-screen chat to this height keeps the composer above the keyboard.
 * Falls back to window.innerHeight where visualViewport is unsupported.
 */
export function useVisualViewport(enabled = true): ViewportBox {
  const read = (): ViewportBox => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const height = vv ? vv.height : typeof window !== 'undefined' ? window.innerHeight : 0;
    const offsetTop = vv ? vv.offsetTop : 0;
    const keyboardOpen = typeof window !== 'undefined' && window.innerHeight - height > 120;
    return { height: Math.round(height), offsetTop: Math.round(offsetTop), keyboardOpen };
  };

  const [box, setBox] = useState<ViewportBox>(read);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setBox(read()));
    };
    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      cancelAnimationFrame(raf);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return box;
}
