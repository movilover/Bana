import React, { useId } from 'react';
import type { ReactionType } from '@/src/types/bana';

/**
 * BANA's own reaction faces: smooth gradient discs with drawn expressions (Like, Love, Haha, Care, Wow, Sad, Angry).
 * Pure SVG, no images or fonts, so they look identical on every phone and stay sharp at any size.
 */
export function ReactionIcon({ type, size = 40, className }: { type: ReactionType; size?: number; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const yellow = `y${uid}`;
  const blue = `b${uid}`;
  const red = `r${uid}`;
  const angry = `a${uid}`;
  const ink = '#4a2c00';

  const defs = (
    <defs>
      <radialGradient id={yellow} cx="35%" cy="28%" r="80%">
        <stop offset="0" stopColor="#FFE98A" />
        <stop offset="0.6" stopColor="#FFC93C" />
        <stop offset="1" stopColor="#F5A100" />
      </radialGradient>
      <linearGradient id={blue} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3FB7FF" />
        <stop offset="1" stopColor="#0A5BDD" />
      </linearGradient>
      <linearGradient id={red} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FF7A93" />
        <stop offset="1" stopColor="#E0173B" />
      </linearGradient>
      <radialGradient id={angry} cx="40%" cy="25%" r="85%">
        <stop offset="0" stopColor="#FF9A5A" />
        <stop offset="0.55" stopColor="#F2542D" />
        <stop offset="1" stopColor="#C8200E" />
      </radialGradient>
    </defs>
  );

  let body: React.ReactNode;
  switch (type) {
    case 'like':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${blue})`} />
          <g transform="translate(9.2 9) scale(0.9)" fill="#fff" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round">
            <path d="M7 10v12" />
            <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
          </g>
        </>
      );
      break;
    case 'love':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${red})`} />
          <g transform="translate(8.6 9.4) scale(0.98)" fill="#fff">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </g>
        </>
      );
      break;
    case 'haha':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${yellow})`} />
          <path d="M9.5 16.5Q13 11.5 16.5 16.5M23.5 16.5Q27 11.5 30.5 16.5" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M9 22Q20 38 31 22Z" fill="#7a1f1f" />
          <ellipse cx="20" cy="29.5" rx="5.5" ry="3" fill="#FF7B8C" />
          <path d="M9 22h22" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".9" />
        </>
      );
      break;
    case 'care':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${yellow})`} />
          <path d="M9.5 17.5Q13 21 16.5 17.5M23.5 17.5Q27 21 30.5 17.5" fill="none" stroke={ink} strokeWidth="2.3" strokeLinecap="round" />
          <path d="M13.5 25.5Q20 31 26.5 25.5" fill="none" stroke={ink} strokeWidth="2.3" strokeLinecap="round" />
          <circle cx="9" cy="23" r="2.6" fill="#FF8FA3" opacity=".55" />
          <circle cx="31" cy="23" r="2.6" fill="#FF8FA3" opacity=".55" />
          <path d="M29 36c-5.6-4.4-6.4-8.4-3.6-10.2 1.6-1 3.1-.2 3.6 1 .5-1.2 2-2 3.6-1 2.8 1.8 2 5.8-3.6 10.2Z" fill="#F0284A" stroke="#fff" strokeWidth="1.2" />
        </>
      );
      break;
    case 'wow':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${yellow})`} />
          <path d="M9.5 10.5Q13 7.5 16.5 10M23.5 10Q27 7.5 30.5 10.5" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="14" cy="17" rx="2.4" ry="3.4" fill={ink} />
          <ellipse cx="26" cy="17" rx="2.4" ry="3.4" fill={ink} />
          <ellipse cx="20" cy="29" rx="4.4" ry="5.8" fill="#6b2a0e" />
        </>
      );
      break;
    case 'sad':
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${yellow})`} />
          <path d="M9 14.5 16 12.5M31 14.5 24 12.5" stroke={ink} strokeWidth="2" strokeLinecap="round" />
          <circle cx="14" cy="19" r="2.2" fill={ink} />
          <circle cx="26" cy="19" r="2.2" fill={ink} />
          <path d="M13.5 30Q20 23.5 26.5 30" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M30 23c2.6 3.2 2.8 5.2 0 6.4-2.8-1.2-2.6-3.2 0-6.4Z" fill="#4FB3FF" stroke="#fff" strokeWidth="0.8" />
        </>
      );
      break;
    case 'angry':
    default:
      body = (
        <>
          <circle cx="20" cy="20" r="20" fill={`url(#${angry})`} />
          <path d="M8.5 11.5 17 16M31.5 11.5 23 16" stroke="#3a0a00" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="14" cy="20" r="2.3" fill="#3a0a00" />
          <circle cx="26" cy="20" r="2.3" fill="#3a0a00" />
          <path d="M13.5 30Q20 23.5 26.5 30" fill="none" stroke="#3a0a00" strokeWidth="2.6" strokeLinecap="round" />
        </>
      );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} role="img" aria-label={type} focusable="false">
      {defs}
      {body}
      {/* glossy highlight and inner rim */}
      <ellipse cx="20" cy="8.5" rx="12" ry="6" fill="#fff" opacity=".22" />
      <circle cx="20" cy="20" r="19.4" fill="none" stroke="#000" strokeOpacity=".12" strokeWidth="1.2" />
      <circle cx="20" cy="20" r="19.6" fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="0.8" />
      <ellipse cx="14" cy="9" rx="8" ry="4" fill="#fff" opacity="0.18" />
    </svg>
  );
}
