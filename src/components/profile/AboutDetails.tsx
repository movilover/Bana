import React, { useEffect, useState } from 'react';
import { ABOUT_FIELDS, AboutKey, loadAbout } from '@/src/lib/profileAbout';

export function AboutDetails({ uid, owner }: { uid: string; owner: boolean }) {
  const [rows, setRows] = useState<[string, { value: string }][]>([]);
  useEffect(() => {
    loadAbout(uid, owner).then((a) => setRows(Object.entries(a))).catch(() => setRows([]));
  }, [uid, owner]);
  if (!rows.length) return null;
  return (
    <dl className="bana-flat bg-white dark:bg-neutral-900 p-4 space-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k}><dt className="text-xs text-neutral-500">{ABOUT_FIELDS[k as AboutKey]}</dt><dd className="whitespace-pre-wrap break-words">{v.value}</dd></div>
      ))}
    </dl>
  );
}
