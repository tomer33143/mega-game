'use client';

import React from 'react';
import { grabCard } from '@/lib/games/grab/module';

/**
 * Stage 6, "חטוף!": a card as sharp vector art (thick neon strokes on a dark card,
 * readable from the couch). 18 symbols in six groups of three look-alikes, so the
 * eye gets fooled in the heat of the moment; 4 colours; and three cards that say what to do:
 * "חטוף!", "שלוף!" and "צבע!" (in all four colours).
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

/** The word on a special card, big enough for the couch. */
function Word({ text, y, size = 33 }: { text: string; y: number; size?: number }) {
  return (
    <text
      y={y}
      fontSize={size}
      fontWeight={900}
      textAnchor="middle"
      direction="rtl"
      fill="#fff"
      stroke="#140a28"
      strokeWidth={6}
      strokeLinejoin="round"
      paintOrder="stroke"
      style={{ fontFamily: 'var(--font-display)' }}
    >
      {text}
    </text>
  );
}

/** "חטוף!": everybody grabs. An open hand on hot pink. */
function GrabAll() {
  return (
    <>
      <rect x={-48} y={-48} width={96} height={96} rx={12} fill="#ff2f6e" />
      {Array.from({ length: 12 }, (_, i) => (
        <path key={i} d="M0 -8 L-7 -66 L7 -66 Z" fill="#ff6f9c" transform={`rotate(${i * 30})`} />
      ))}
      <text y={8} fontSize={46} textAnchor="middle">
        ✋
      </text>
      <Word text="חטוף!" y={38} />
    </>
  );
}

/** "שלוף!": everybody flips a card. Three cards fanned out on blue. */
function DrawAll() {
  return (
    <>
      <rect x={-48} y={-48} width={96} height={96} rx={12} fill="#1f6bff" />
      <circle cy={-10} r={33} fill="#4d8dff" />
      {[-26, 0, 26].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 0 26)`}>
          <rect
            x={-12}
            y={-41}
            width={24}
            height={34}
            rx={4}
            fill="#fff"
            stroke="#140a28"
            strokeWidth={2.5}
          />
          <path d="M0 -33 L6 -24 L0 -15 L-6 -24 Z" fill="#1f6bff" />
        </g>
      ))}
      <Word text="שלוף!" y={38} />
    </>
  );
}

/** "צבע!": from now on by colour. The deck's four colours, and a letter in each. */
function ByColor() {
  const [a, b, c, d] = GRAB_CARD_COLORS;
  return (
    <>
      <clipPath id="grabColorClip">
        <rect x={-48} y={-48} width={96} height={96} rx={12} />
      </clipPath>
      <g clipPath="url(#grabColorClip)">
        <path d="M0 0 L-60 -60 H60 Z" fill={a} />
        <path d="M0 0 L60 -60 V60 Z" fill={b} />
        <path d="M0 0 L60 60 H-60 Z" fill={c} />
        <path d="M0 0 L-60 60 V-60 Z" fill={d} />
      </g>
      <rect x={-43} y={-21} width={86} height={42} rx={14} fill="#140a28" />
      <text
        y={12.5}
        fontSize={37}
        fontWeight={900}
        textAnchor="middle"
        direction="rtl"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        <tspan fill={a}>צ</tspan>
        <tspan fill={b}>ב</tspan>
        <tspan fill={c}>ע</tspan>
        <tspan fill={d}>!</tspan>
      </text>
    </>
  );
}

const SPECIAL = {
  in: { label: 'חטוף!', art: GrabAll },
  out: { label: 'שלוף!', art: DrawAll },
  color: { label: 'צבע!', art: ByColor },
} as const;

export function GrabCardFace({ id, className }: { id: number; className?: string }) {
  const c = grabCard(id);
  const frame = {
    viewBox: '-50 -50 100 100',
    className,
    style: { display: 'block', width: '100%', height: '100%' },
    role: 'img',
  } as const;
  if (c.type !== 'symbol') {
    const { label, art: Art } = SPECIAL[c.type];
    return (
      <svg {...frame} aria-label={`קלף ${label}`}>
        <Art />
        <rect
          x={-46}
          y={-46}
          width={92}
          height={92}
          rx={11}
          fill="none"
          stroke="#fff"
          strokeWidth={4}
        />
      </svg>
    );
  }
  const color = GRAB_CARD_COLORS[c.color];
  return (
    <svg {...frame} aria-label={`סמל ${c.symbol + 1}`}>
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
      <g style={{ filter: `drop-shadow(0 0 2.5px ${color})` }}>{SYMBOLS[c.symbol](color)}</g>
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
          <stop offset="0" stopColor="#7a4dff" />
          <stop offset="1" stopColor="#3a1a9a" />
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
        stroke="#ffd98a"
        strokeOpacity={0.8}
        strokeWidth={3}
      />
      {/* A paw. */}
      <g fill="#ffd98a">
        <path d="M0 -2 C12 -2 20 10 17 18 C14 25 6 20 0 20 C-6 20 -14 25 -17 18 C-20 10 -12 -2 0 -2 Z" />
        <ellipse cx={-20} cy={-6} rx={6} ry={8} transform="rotate(-24 -20 -6)" />
        <ellipse cx={-8} cy={-17} rx={6.4} ry={9} />
        <ellipse cx={8} cy={-17} rx={6.4} ry={9} />
        <ellipse cx={20} cy={-6} rx={6} ry={8} transform="rotate(24 20 -6)" />
      </g>
    </svg>
  );
}
