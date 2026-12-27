'use client';

import React from 'react';
import { triplesCard } from '@/lib/games/triples/module';

/**
 * Stage 6, "שלישייה": one card as sharp vector art. Dark glass card, neon shapes
 * (circle, square, star) side by side, 1–3 of them, solid / striped / outline. The
 * same drawing on the phone and the TV; it scales to whatever box it gets.
 */

export const TRIPLES_COLORS = ['#3f9bff', '#ff3b4f', '#ffd52e'] as const;
export const TRIPLES_COLOR_NAMES = ['כחול', 'אדום', 'צהוב'] as const;
export const TRIPLES_SHAPE_NAMES = ['עיגול', 'ריבוע', 'כוכב'] as const;
export const TRIPLES_FILL_NAMES = ['מלא', 'מפוספס', 'ריק'] as const;

// One shape, about 38 across, centred on (0, 0).
const SHAPES = [
  // Circle.
  'M0,-18 A18,18 0 1 1 0,18 A18,18 0 1 1 0,-18 Z',
  // Square.
  'M-16.5,-16.5 H16.5 V16.5 H-16.5 Z',
  // Star.
  'M0,-21 L5.6,-6.9 L20.7,-5.9 L9.1,3.8 L12.8,18.5 L0,10.4 L-12.8,18.5 L-9.1,3.8 L-20.7,-5.9 L-5.6,-6.9 Z',
];

export function TriplesCard({ id, className }: { id: number; className?: string }) {
  const c = triplesCard(id);
  const color = TRIPLES_COLORS[c.color];
  const pat = `tp${id}`;
  const xs = c.count === 1 ? [75] : c.count === 2 ? [52, 98] : [31, 75, 119];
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
