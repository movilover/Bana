import React from 'react';

/**
 * Splits plain text into text and safe http(s) links.
 * No HTML is ever injected: links are real React elements with rel="noopener noreferrer nofollow".
 */
const URL_RE = /\b(https?:\/\/[^\s<>"']+)/gi;
const TRAILING_PUNCT_RE = /[.,;:!?)\]}]+$/;

export function LinkifiedText({ text, linkClassName }: { text: string; linkClassName?: string }) {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    let url = match[0];
    const trail = url.match(TRAILING_PUNCT_RE)?.[0] || '';
    if (trail) url = url.slice(0, url.length - trail.length);
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <a
        key={`l${key++}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={linkClassName || 'underline underline-offset-2 break-all'}
        onClick={(e) => e.stopPropagation()}
      >
        {url}
      </a>
    );
    last = start + url.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
