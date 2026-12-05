import { useEffect, useRef } from 'react';

/** Runs `callback` whenever the browser reports the connection is back (e.g. to retry a failed load). */
export function useOnReconnect(callback: () => void) {
  const ref = useRef(callback);
  ref.current = callback;
  useEffect(() => {
    const handler = () => ref.current();
    window.addEventListener('online', handler);
    return () => window.removeEventListener('online', handler);
  }, []);
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
