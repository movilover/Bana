import React from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';

export const SOCIALS = ['instagram', 'youtube', 'tiktok', 'facebook'] as const;
export type CustomLink = { title: string; url: string };

/** Only http(s) links are ever rendered, so a saved "javascript:" value cannot run. */
export function safeUrl(raw = '', platform = ''): string {
  let v = raw.trim();
  if (!v) return '';
  if (v.startsWith('@') && platform) v = `${platform}.com/${platform === 'youtube' || platform === 'tiktok' ? v : v.slice(1)}`;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try { return new URL(v).href; } catch { return ''; }
}

export function getLinks(u: { website?: string; socials?: Record<string, string>; customLinks?: CustomLink[] }) {
  return [
    { label: (u.website || '').replace(/^https?:\/\//, ''), url: safeUrl(u.website) },
    ...SOCIALS.map((k) => ({ label: k[0].toUpperCase() + k.slice(1), url: safeUrl(u.socials?.[k], k) })),
    ...(u.customLinks || []).map((c) => ({ label: c.title || c.url, url: safeUrl(c.url) })),
  ].filter((l) => l.url);
}

export function ProfileLinks({ links, cards }: { links: ReturnType<typeof getLinks>; cards?: boolean }) {
  if (!links.length) return cards ? <p className="py-8 text-center text-sm text-neutral-500">No links yet.</p> : null;
  return (
    <div className={cards ? 'space-y-2' : 'flex flex-wrap gap-2'}>
      {links.map((l, i) => (
        <a key={i} href={l.url} target="_blank" rel="noopener noreferrer"
          className={`inline-flex items-center gap-2 border border-neutral-200 dark:border-neutral-700 font-semibold hover:bg-neutral-50 dark:hover:bg-neutral-800 ${cards ? 'flex w-full justify-between rounded-2xl p-4 text-sm' : 'rounded-full px-3 py-1.5 text-xs'}`}>
          <span className="truncate max-w-[220px]">{l.label}</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      ))}
    </div>
  );
}

const input = 'w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 text-sm';

export function LinksEditor({ socials, setSocials, custom, setCustom }: {
  socials: Record<string, string>; setSocials: (v: Record<string, string>) => void;
  custom: CustomLink[]; setCustom: (v: CustomLink[]) => void;
}) {
  const edit = (i: number, patch: Partial<CustomLink>) => setCustom(custom.map((c, n) => (n === i ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-2">
      {SOCIALS.map((k) => (
        <input key={k} className={input} aria-label={k} placeholder={`${k}: @handle or URL`} maxLength={200}
          value={socials[k] || ''} onChange={(e) => setSocials({ ...socials, [k]: e.target.value })} />
      ))}
      {custom.map((c, i) => (
        <div key={i} className="flex gap-2">
          <input className={input} placeholder="Title" maxLength={40} value={c.title} onChange={(e) => edit(i, { title: e.target.value })} />
          <input className={input} placeholder="URL" maxLength={200} value={c.url} onChange={(e) => edit(i, { url: e.target.value })} />
          <button type="button" aria-label="Remove link" onClick={() => setCustom(custom.filter((_, n) => n !== i))}><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
      {custom.length < 5 && (
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold" onClick={() => setCustom([...custom, { title: '', url: '' }])}>
          <Plus className="w-4 h-4" /> Add custom link
        </button>
      )}
    </div>
  );
}
