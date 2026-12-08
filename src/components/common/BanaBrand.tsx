import React from 'react';
import bMark from '@/src/assets/bana-b.webp';
import wordmark from '@/src/assets/bana-wordmark.webp';

/**
 * BANA brand pieces. These use the exact logo artwork supplied for the project:
 *  - bana-b.webp        the bold black "B" icon
 *  - bana-wordmark.webp the spray-paint "BANA" lettering
 * Both files are black on transparent. On dark screens the wordmark is inverted to white.
 */

/** The B icon inside a small white rounded box. */
export function BanaMark({ className = 'h-10 w-10', title = 'BANA' }: { className?: string; title?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-white border border-neutral-200/80 shadow-[0_2px_8px_rgba(10,14,24,0.10)] ${className}`}
    >
      <img src={bMark} alt={title} draggable={false} className="h-[62%] w-auto select-none" />
    </span>
  );
}

/** The spray "BANA" lettering. `light` forces white (for always-dark surfaces such as Reels). */
export function BanaWordmark({
  className = 'h-7 w-auto',
  title = 'BANA',
  light = false,
}: {
  className?: string;
  title?: string;
  light?: boolean;
}) {
  return (
    <img
      src={wordmark}
      alt={title}
      draggable={false}
      className={`select-none ${className} ${light ? 'invert' : 'dark:invert'}`}
    />
  );
}

/** Mark + wordmark side by side (header, Messenger, sign-in). */
export function BanaBrandLockup({
  className = '',
  markClassName = 'h-9 w-9',
  wordClassName = 'h-7 w-auto',
  light = false,
}: {
  className?: string;
  markClassName?: string;
  wordClassName?: string;
  light?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-2 select-none whitespace-nowrap shrink-0 ${className}`}>
      <BanaMark className={markClassName} />
      <BanaWordmark className={wordClassName} light={light} />
    </span>
  );
}
