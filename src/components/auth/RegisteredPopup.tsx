import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

export function RegisteredPopup() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('bana:registered', show);
    return () => window.removeEventListener('bana:registered', show);
  }, []);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-6">
      <div role="dialog" aria-modal="true" aria-labelledby="registered-title" className="w-full max-w-xs rounded-3xl bg-white dark:bg-neutral-900 p-6 text-center space-y-3 shadow-2xl">
        <CheckCircle2 className="w-16 h-16 mx-auto text-emerald-500" />
        <h2 id="registered-title" className="text-lg font-extrabold">Registration successful</h2>
        <p className="text-sm text-neutral-500">Your BANA account has been created. Welcome!</p>
        <button type="button" autoFocus onClick={() => setOpen(false)} className="w-full h-11 rounded-xl bg-brand-solid text-white font-bold">Continue</button>
      </div>
    </div>
  );
}
