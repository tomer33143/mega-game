'use client';

import React from 'react';
import { triplesCard } from '@/lib/games/triples/module';

/**
 * Stage 6, "שלישייה": one card as sharp vector art. Dark glass card, neon shapes
 * (wave, diamond, pill) side by side, 1–3 of them, solid / striped / outline. The
 * same drawing on the phone and the TV; it scales to whatever box it gets.
 */

export const TRIPLES_COLORS = ['#ff3b6b', '#2dff8f', '#b66bff'] as const;
export const TRIPLES_COLOR_NAMES = ['אדום', 'ירוק', 'סגול'] as const;
export const TRIPLES_SHAPE_NAMES = ['גל', 'מעוין', 'גלולה'] as const;
export const TRIPLES_FILL_NAMES = ['מלא', 'מפוספס', 'ריק'] as const;

// One shape, 30 wide and 70 tall, centred on (0, 0).
const SHAPES = [
  // Wave: an S-like rounded body.
  'M-6,-35 C12,-36 16,-22 8,-10 C2,-1 6,8 14,14 C22,22 14,36 0,35 C-14,36 -18,22 -10,10 C-4,1 -8,-8 -14,-14 C-22,-23 -18,-34 -6,-35 Z',
  // Diamond.
  'M0,-35 L15,0 L0,35 L-15,0 Z',
  // Pill.
  'M-15,-20 A15,15 0 0 1 15,-20 L15,20 A15,15 0 0 1 -15,20 Z',
];

export function TriplesCard({ id, className }: { id: number; className?: string }) {
  const c = triplesCard(id);
  const color = TRIPLES_COLORS[c.color];
  const pat = `tp${id}`;
  const xs = c.count === 1 ? [75] : c.count === 2 ? [57, 93] : [40, 75, 110];
  const fill = c.fill === 0 ? color : c.fill === 1 ? `url(#${pat})` : 'none';
  const label = `${c.count} ${TRIPLES_SHAPE_NAMES[c.shape]}, ${TRIPLES_COLOR_NAMES[c.color]}, ${TRIPLES_FILL_NAMES[c.fill]}`;
  return (
    <svg
      viewBox="0 0 150 100"
      className={className}
      role="img"
      aria-label={label}
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <defs>
        <pattern id={pat} width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="5" height="2.2" fill={color} />
        </pattern>
        <linearGradient id={`${pat}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3b3478" />
          <stop offset="1" stopColor="#150f38" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="146" height="96" rx="11" fill={`url(#${pat}g)`} />
      <rect
        x="2"
        y="2"
        width="146"
        height="96"
        rx="11"
        fill="none"
        stroke={color}
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      {/* Glass: a light upper half. */}
      <path
        d="M13 3 H137 A10 10 0 0 1 147 13 V34 Q75 52 3 34 V13 A10 10 0 0 1 13 3 Z"
        fill="#fff"
        opacity="0.07"
      />
      {xs.map((x) => (
        <g key={x} transform={`translate(${x} 50)`}>
          <path
            d={SHAPES[c.shape]}
            fill={fill}
            stroke={color}
            strokeWidth="4"
            strokeLinejoin="round"
            style={{ filter: `drop-shadow(0 0 3px ${color})` }}
          />
        </g>
      ))}
    </svg>
  );
}
