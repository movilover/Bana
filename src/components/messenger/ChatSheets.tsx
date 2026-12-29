import React, { useEffect, useState } from 'react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { ImagePlus, X } from 'lucide-react';
import { db } from '@/src/firebase';
import { uploadMediaWithProgress } from '@/src/lib/mediaUtils';
import { CHAT_THEMES, drawImageFile, saveChatTheme } from '@/src/lib/chatThemes';

const Sheet = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
  <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50" onClick={onClose}>
    <div className="w-full max-w-lg max-h-[75vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-neutral-900 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between"><h2 className="font-bold">{title}</h2><button type="button" aria-label="Close" onClick={onClose}><X className="w-5 h-5" /></button></div>
      {children}
    </div>
  </div>
);

export function ThemeSheet({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const pick = (value: string) => {
    try { saveChatTheme(chatId, value); onClose(); } catch { window.alert('That photo is too large to keep on this phone.'); }
  };
  return (
    <Sheet title="Chat theme" onClose={onClose}>
      <div className="grid grid-cols-3 gap-3 text-xs font-semibold text-center">
        <label className="space-y-1 cursor-pointer">
          <span className="aspect-[3/4] rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center"><ImagePlus className="w-7 h-7" /></span>Gallery
          <input type="file" accept="image/*" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) pick((await drawImageFile(f, 900)).toDataURL('image/jpeg', 0.7)); }} />
        </label>
        {CHAT_THEMES.map((t) => (
          <button key={t.id} type="button" onClick={() => pick(t.id)} className="space-y-1">
            <span className="aspect-[3/4] rounded-2xl p-2 flex flex-col justify-end gap-1" style={{ background: t.background }}>
              <span className="h-4 w-3/4 rounded-full bg-white/25" /><span className="h-4 w-2/3 self-end rounded-full" style={{ background: t.bubble }} />
            </span>{t.name}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => pick('')} className="w-full h-11 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-sm font-semibold">Default theme</button>
      <p className="text-xs text-neutral-500">The theme is saved on this phone, for this chat only.</p>
    </Sheet>
  );
}

const MINE = 'bana_my_stickers';
const builtIn = ['love', 'star', 'like', 'flower', 'smile'].map((n) => `${window.location.origin}${(import.meta as any).env.BASE_URL}stickers/${n}.svg`);

export function StickerSheet({ uid, chatId, onClose, onSend }: { uid: string; chatId: string; onClose: () => void; onSend: (url: string) => void }) {
  const [mine, setMine] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(MINE) || '[]'); } catch { return []; } });
  const [shared, setShared] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getDocs(query(collection(db, 'stickers'), limit(60))).then((s) => setShared(s.docs.map((d) => d.data().url))).catch(() => {});
  }, []);
  const create = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const canvas = await drawImageFile(file, 320, true);
      const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no()), 'image/png'));
      const url = await uploadMediaWithProgress(`messages/${chatId}/${uid}/${Date.now()}_sticker.png`, new File([blob], 'sticker.png', { type: 'image/png' }), () => {});
      const next = [url, ...mine].slice(0, 30);
      setMine(next);
      localStorage.setItem(MINE, JSON.stringify(next));
    } catch { window.alert('Could not create the sticker.'); }
    setBusy(false);
  };
  return (
    <Sheet title="Stickers" onClose={onClose}>
      <label className="flex items-center justify-center gap-2 h-11 rounded-xl bg-brand-solid text-white text-sm font-semibold cursor-pointer">
        <ImagePlus className="w-4 h-4" />{busy ? 'Creating…' : 'Make a sticker from my photo'}
        <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => create(e.target.files?.[0])} />
      </label>
      <div className="grid grid-cols-3 gap-3">
        {[...mine, ...builtIn, ...shared].map((url) => (
          <button key={url} type="button" onClick={() => { onSend(url); onClose(); }} aria-label="Send sticker" className="aspect-square active:scale-90 transition-transform">
            <img src={url} alt="" loading="lazy" className="w-full h-full object-contain" />
          </button>
        ))}
      </div>
    </Sheet>
  );
}
