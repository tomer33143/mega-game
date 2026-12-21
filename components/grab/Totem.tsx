'use client';

import React from 'react';
import { GrabCardBack } from './GrabCard';
import styles from './Totem.module.css';

/**
 * Stage 11, "חטוף!": the stick in the middle, drawn in 2.5D (SVG with round shading):
 * a carved jungle totem of three faces with glowing eyes, wings on top and neon bands,
 * standing on a wooden base. Under it, always visible, the cards that went under the
 * stick: a small fanned stack and a badge with how many (a dim "0" when there are none).
 * `hit` (a key) makes it jump and flash in `color` when someone grabs it.
 */
export function Totem({
  hit,
  color = '#7dff9a',
  under,
}: {
  hit?: string;
  color?: string;
  under: number;
}) {
  const shown = Math.min(under, 7);
  return (
    <div className={styles.wrap} style={{ ['--glow' as string]: color }}>
      <div className={styles.under} data-empty={under === 0 ? '' : undefined}>
        <div className={styles.stack}>
          {Array.from({ length: shown }, (_, i) => (
            <span
              key={i}
              className={styles.stackCard}
              style={{
                ['--i' as string]: i - (shown - 1) / 2,
                ['--k' as string]: i,
              }}
            >
              <GrabCardBack />
            </span>
          ))}
        </div>
      </div>
      <div key={hit} className={styles.totem} data-hit={hit ? '' : undefined}>
        <svg viewBox="0 0 200 330" className={styles.svg} aria-hidden>
          <defs>
            <linearGradient id="totemWood" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#3d2010" />
              <stop offset="0.28" stopColor="#a8642c" />
              <stop offset="0.45" stopColor="#d99a58" />
              <stop offset="0.7" stopColor="#8a4f22" />
              <stop offset="1" stopColor="#2e1708" />
            </linearGradient>
            <linearGradient id="totemDark" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#24120a" />
              <stop offset="0.4" stopColor="#6b3a18" />
              <stop offset="1" stopColor="#1c0d05" />
            </linearGradient>
            <radialGradient id="totemEye">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.35" style={{ stopColor: 'var(--glow)' }} />
              <stop offset="1" style={{ stopColor: 'var(--glow)', stopOpacity: 0 }} />
            </radialGradient>
            <linearGradient id="totemWing" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ffd36b" />
              <stop offset="1" stopColor="#b5651d" />
            </linearGradient>
          </defs>

          {/* Shadow and the round wooden base (a short cylinder seen from above). */}
          <ellipse cx="100" cy="312" rx="78" ry="14" fill="rgba(0,0,0,0.55)" />
          <path d="M30 290 v14 a70 14 0 0 0 140 0 v-14 Z" fill="url(#totemDark)" />
          <ellipse cx="100" cy="290" rx="70" ry="14" fill="#7a4519" />
          <ellipse
            cx="100"
            cy="290"
            rx="58"
            ry="10"
            fill="none"
            style={{ stroke: 'var(--glow)' }}
            strokeWidth="2.5"
            className={styles.baseRing}
          />

          {/* The pole: three carved faces, bottom to top. */}
          {[0, 1, 2].map((k) => {
            const y = 214 - k * 74;
            const w = 44 - k * 3;
            return (
              <g key={k}>
                <rect x={100 - w} y={y} width={w * 2} height="76" rx="10" fill="url(#totemWood)" />
                {/* Brow and nose carved into the wood. */}
                <path
                  d={`M${100 - w + 8} ${y + 22} q${w - 8} -14 ${w * 2 - 16} 0`}
                  fill="none"
                  stroke="#2a1407"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path d={`M100 ${y + 30} l-7 18 h14 Z`} fill="#5a2f12" />
                {/* Glowing eyes. */}
                <circle cx={100 - w * 0.45} cy={y + 32} r="10" fill="#1a0b03" />
                <circle cx={100 + w * 0.45} cy={y + 32} r="10" fill="#1a0b03" />
                <circle
                  cx={100 - w * 0.45}
                  cy={y + 32}
                  r="9"
                  fill="url(#totemEye)"
                  className={styles.eye}
                />
                <circle
                  cx={100 + w * 0.45}
                  cy={y + 32}
                  r="9"
                  fill="url(#totemEye)"
                  className={styles.eye}
                />
                {/* Mouth: teeth on the bottom face, a grin, then an O. */}
                {k === 0 && (
                  <path
                    d={`M${100 - 22} ${y + 56} h44 v10 h-44 Z M${100 - 15} ${y + 56} v10 M${100 - 5} ${y + 56} v10 M${100 + 5} ${y + 56} v10 M${100 + 15} ${y + 56} v10`}
                    fill="#f4e3c0"
                    stroke="#2a1407"
                    strokeWidth="2.5"
                  />
                )}
                {k === 1 && (
                  <path
                    d={`M${100 - 20} ${y + 55} q20 16 40 0`}
                    fill="none"
                    stroke="#2a1407"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                )}
                {k === 2 && <ellipse cx="100" cy={y + 59} rx="8" ry="7" fill="#2a1407" />}
                {/* A neon band between faces. */}
                <rect
                  x={100 - w - 2}
                  y={y + 70}
                  width={w * 2 + 4}
                  height="7"
                  rx="3.5"
                  style={{ fill: 'var(--glow)' }}
                  className={styles.band}
                />
              </g>
            );
          })}

          {/* Wings and a beak on top. */}
          <path
            d="M58 88 C20 70 6 40 10 22 C30 40 48 48 66 50 Z"
            fill="url(#totemWing)"
            stroke="#5a2f12"
            strokeWidth="3"
          />
          <path
            d="M142 88 C180 70 194 40 190 22 C170 40 152 48 134 50 Z"
            fill="url(#totemWing)"
            stroke="#5a2f12"
            strokeWidth="3"
          />
          <path d="M60 70 q40 -46 80 0 v20 h-80 Z" fill="url(#totemWood)" />
          <path d="M92 64 l8 22 l8 -22 Z" fill="#ffb238" stroke="#5a2f12" strokeWidth="2" />
          <circle cx="100" cy="40" r="7" style={{ fill: 'var(--glow)' }} className={styles.eye} />
        </svg>
      </div>
      <span className={styles.count} data-empty={under === 0 ? '' : undefined}>
        {under > 0 ? (
          <>
            <b>{under}</b> {under === 1 ? 'קלף' : 'קלפים'} מתחת למקל
          </>
        ) : (
          'אין קלפים מתחת למקל'
        )}
      </span>
    </div>
  );
}
