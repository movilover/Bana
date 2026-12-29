import React, { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { uploadMediaWithProgress } from '@/src/lib/mediaUtils';

export function StickerManager({ uid }: { uid: string }) {
  const [items, setItems] = useState<any[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => onSnapshot(collection(db, 'stickers'), (s) => setItems(s.docs.map((d) => ({ ...d.data(), id: d.id }))), (e) => setNote(e.message)), []);

  // SVG or PNG artwork is redrawn as a 320px PNG, so any design you code yourself works.
  const add = async (file?: File) => {
    if (!file) return;
    setNote('Uploading…');
    try {
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 320;
      const scale = 320 / Math.max(img.width || 320, img.height || 320);
      c.getContext('2d')!.drawImage(img, (320 - img.width * scale) / 2, (320 - img.height * scale) / 2, img.width * scale, img.height * scale);
      const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), 'image/png'));
      const url = await uploadMediaWithProgress(`users/${uid}/sticker_${Date.now()}.png`, new File([blob], 'sticker.png', { type: 'image/png' }), () => {});
      await addDoc(collection(db, 'stickers'), { url, createdAt: serverTimestamp() });
      setNote('Sticker added.');
    } catch (e: any) { setNote(e?.message || 'Upload failed.'); }
  };

  return (
    <div className="mb-5 space-y-3 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
      <h3 className="font-semibold text-sm">Chat stickers</h3>
      <input type="file" accept="image/svg+xml,image/png,image/webp" onChange={(e) => add(e.target.files?.[0])} className="text-xs" />
      <div className="flex flex-wrap gap-3">
        {items.map((s) => (
          <button key={s.id} type="button" title="Delete" onClick={() => window.confirm('Delete this sticker?') && deleteDoc(doc(db, 'stickers', s.id)).catch((e) => setNote(e.message))}>
            <img src={s.url} alt="Sticker" className="h-16 w-16 object-contain" />
          </button>
        ))}
      </div>
      {note && <p role="status" className="text-xs">{note}</p>}
    </div>
  );
}
