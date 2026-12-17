'use client';

import React from 'react';
import { grabCard } from '@/lib/games/grab/module';

/**
 * Stage 6, "חטוף!": a card as sharp vector art (thick neon strokes on a dark card,
 * readable from the couch). 18 symbols in six groups of three look-alikes, so the
 * eye gets fooled in the heat of the moment; 4 colours; and the arrow cards.
 */

export const GRAB_CARD_COLORS = ['#ff8a1f', '#22e3ff', '#b4ff2a', '#ff3ec8'] as const;
/** Stage 6.5: names for the TV's "who was first on what" line. */
export const GRAB_COLOR_NAMES = ['הכתום', 'התכלת', 'הירוק', 'הוורוד'] as const;
/** The six groups of three look-alike symbols, in SYMBOLS order. */
export const GRAB_GROUP_NAMES = [
  'הקווים',
  'העיגולים השבורים',
  'המשולשים',
  'הכוכבים',
  'האיקסים',
  'הגלים',
] as const;

/** "על המשולשים" / "על הצבע הכתום": what a duel was about. */
export function grabMatchLabel(card: number | null | undefined, rule: 'symbol' | 'color'): string {
  if (card === null || card === undefined) return '';
  const c = grabCard(card);
  if (c.type !== 'symbol') return '';
  return rule === 'color'
    ? `על הצבע ${GRAB_COLOR_NAMES[c.color]}`
    : `על ${GRAB_GROUP_NAMES[Math.floor(c.symbol / 3)]}`;
}

type Draw = (c: string) => React.ReactNode;
const S = {
  fill: 'none',
  strokeWidth: 7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** Every symbol drawn in a -40…40 box. */
const SYMBOLS: Draw[] = [
  // Lines: 4 parallel / 3 and a dot / 4 with a short one.
  (c) => (
    <g stroke={c} {...S}>
      {[-27, -9, 9, 27].map((x) => (
        <line key={x} x1={x} y1={-32} x2={x} y2={32} />
      ))}
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      {[-27, -9, 9].map((x) => (
        <line key={x} x1={x} y1={-32} x2={x} y2={32} />
      ))}
      <circle cx={27} cy={0} r={5} fill={c} />
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      {[-27, -9, 9].map((x) => (
        <line key={x} x1={x} y1={-32} x2={x} y2={32} />
      ))}
      <line x1={27} y1={-12} x2={27} y2={32} />
    </g>
  ),
  // Broken circle: gap right / left / top.
  (c) => <path d="M 28 -14 A 31 31 0 1 0 28 14" stroke={c} {...S} />,
  (c) => <path d="M -28 14 A 31 31 0 1 0 -28 -14" stroke={c} {...S} />,
  (c) => <path d="M -14 -28 A 31 31 0 1 0 14 -28" stroke={c} {...S} />,
  // Triangles: up / down / up with a dot inside.
  (c) => <path d="M 0 -32 L 32 26 L -32 26 Z" stroke={c} {...S} />,
  (c) => <path d="M 0 32 L 32 -26 L -32 -26 Z" stroke={c} {...S} />,
  (c) => (
    <g stroke={c} {...S}>
      <path d="M 0 -32 L 32 26 L -32 26 Z" />
      <circle cx={0} cy={8} r={4} fill={c} />
    </g>
  ),
  // Stars: 5 points / 6 points / 4 points.
  (c) => <path d={star(5, 34, 14)} stroke={c} {...S} />,
  (c) => <path d={star(6, 34, 16)} stroke={c} {...S} />,
  (c) => <path d={star(4, 36, 12)} stroke={c} {...S} />,
  // Crosses: plus / X / plus with a ring.
  (c) => (
    <g stroke={c} {...S}>
      <line x1={0} y1={-32} x2={0} y2={32} />
      <line x1={-32} y1={0} x2={32} y2={0} />
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      <line x1={-24} y1={-24} x2={24} y2={24} />
      <line x1={24} y1={-24} x2={-24} y2={24} />
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      <line x1={0} y1={-32} x2={0} y2={32} />
      <line x1={-32} y1={0} x2={32} y2={0} />
      <circle cx={0} cy={0} r={13} />
    </g>
  ),
  // Waves: 2 / 3 / two zigzags.
  (c) => (
    <g stroke={c} {...S}>
      {[-12, 12].map((y) => (
        <path key={y} d={wave(y)} />
      ))}
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      {[-22, 0, 22].map((y) => (
        <path key={y} d={wave(y)} />
      ))}
    </g>
  ),
  (c) => (
    <g stroke={c} {...S}>
      {[-12, 12].map((y) => (
        <path key={y} d={`M -32 ${y} L -16 ${y - 9} L 0 ${y} L 16 ${y - 9} L 32 ${y}`} />
      ))}
    </g>
  ),
];

function star(points: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (Math.PI * i) / points - Math.PI / 2;
    pts.push(`${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

function wave(y: number): string {
  return `M -32 ${y} C -22 ${y - 12}, -10 ${y - 12}, 0 ${y} S 22 ${y + 12}, 32 ${y}`;
}

/** Four arrows, pointing in (true) or out (false). */
function arrows(inward: boolean, colors: readonly string[]) {
  return [0, 90, 180, 270].map((deg, i) => (
    <g key={deg} transform={`rotate(${deg})`} stroke={colors[i % colors.length]} {...S}>
      {inward ? (
        <>
          <line x1={0} y1={-36} x2={0} y2={-12} />
          <path d="M -8 -20 L 0 -11 L 8 -20" />
        </>
      ) : (
        <>
          <line x1={0} y1={-10} x2={0} y2={-34} />
          <path d="M -8 -26 L 0 -35 L 8 -26" />
        </>
      )}
    </g>
  ));
}

export function GrabCardFace({ id, className }: { id: number; className?: string }) {
  const c = grabCard(id);
  const color = c.type === 'symbol' ? GRAB_CARD_COLORS[c.color] : '#ffffff';
  const body =
    c.type === 'symbol'
      ? SYMBOLS[c.symbol](color)
      : c.type === 'in'
        ? arrows(true, ['#ffffff'])
        : c.type === 'out'
          ? arrows(false, ['#ffffff'])
          : arrows(true, GRAB_CARD_COLORS);
  return (
    <svg
      viewBox="-50 -50 100 100"
      className={className}
      style={{ display: 'block', width: '100%', height: '100%' }}
      role="img"
      aria-label={c.type === 'symbol' ? `סמל ${c.symbol + 1}` : 'קלף חצים'}
    >
      <rect x={-48} y={-48} width={96} height={96} rx={12} fill="#0d0f22" />
      <rect
        x={-48}
        y={-48}
        width={96}
        height={96}
        rx={12}
        fill="none"
        stroke={color}
        strokeOpacity={0.45}
        strokeWidth={2.5}
      />
      <g style={{ filter: `drop-shadow(0 0 2.5px ${c.type === 'color' ? '#fff' : color})` }}>
        {body}
      </g>
    </svg>
  );
}

/** The back of a card (the hand on the phone, the piles on the TV). */
export function GrabCardBack({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-50 -50 100 100"
      className={className}
      style={{ display: 'block', width: '100%', height: '100%' }}
      aria-hidden
    >
      <defs>
        <linearGradient id="grabBack" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f5a2e" />
          <stop offset="1" stopColor="#0b2414" />
        </linearGradient>
      </defs>
      <rect x={-48} y={-48} width={96} height={96} rx={12} fill="url(#grabBack)" />
      <rect
        x={-40}
        y={-40}
        width={80}
        height={80}
        rx={8}
        fill="none"
        stroke="#7dff9a"
        strokeOpacity={0.5}
        strokeWidth={2}
      />
      <path d="M -6 -26 L 6 -26 L 4 26 L -4 26 Z" fill="#c98a4a" stroke="#ffd59a" strokeWidth={2} />
      <circle
        cx={0}
        cy={0}
        r={22}
        fill="none"
        stroke="#7dff9a"
        strokeWidth={3}
        strokeDasharray="6 5"
      />
    </svg>
  );
}
