import React, { useId } from 'react';

const ring = (points: number, outer: number, inner: number) => {
  const at = (i: number, r: number) => {
    const a = (Math.PI * i) / points - Math.PI / 2;
    return `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
  };
  let d = `M${at(0, inner)}`;
  for (let i = 0; i < points; i++) d += ` Q${at(i * 2 + 1, outer)} ${at(i * 2 + 2, inner)}`;
  return `${d}Z`;
};

const SHAPES: Record<string, string> = {
  check: ring(10, 13.2, 10),
  star: ring(10, 13.2, 10),
  gold: ring(16, 13, 10.2),
  crown: 'M12 1.2 21.5 4.6v6.9c0 5.600-3.900 9.500-9.500 11.3C6.4 21 2.500 17.100 2.500 11.500V4.600Z',
};

/** Original BANA seal: a shape per tier, a soft gradient and a white mark. */
export function VerifiedSeal({ size = 15, icon = 'check', color = '#0866FF' }: { size?: number; icon?: string; color?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".45" />
          <stop offset=".55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".25" />
        </linearGradient>
      </defs>
      <path d={SHAPES[icon] || SHAPES.check} fill={color} />
      <path d={SHAPES[icon] || SHAPES.check} fill={`url(#${id})`} />
      {icon === 'star'
        ? <path fill="#fff" d="m12 6.400 1.600 3.500 3.800.400-2.900 2.600.800 3.800-3.300-1.900-3.300 1.900.800-3.800-2.900-2.600 3.800-.400Z" />
        : <path fill="none" stroke="#fff" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" d="m7.600 12.200 3 3 5.800-6" />}
    </svg>
  );
}
