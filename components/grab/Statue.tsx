'use client';

import React from 'react';
import type { GrabPet } from '@/lib/protocol';
import { GrabCardBack } from './GrabCard';
import styles from './Statue.module.css';

/**
 * "חטוף!": the statue in the exact middle of the table that everybody grabs. The host
 * draws a cat or a dog for each game (`pet`, half and half), and the TV, the phones and the
 * icon all draw the same one: glazed china on a round base, with a collar that lights up in
 * the grabber's colour (`--glow`).
 */
export const PET_NAME: Record<GrabPet, string> = { cat: 'החתול', dog: 'הכלב' };

const LOOK: Record<GrabPet, { light: string; mid: string; dark: string; line: string }> = {
  cat: { light: '#ffe2b0', mid: '#ff9f45', dark: '#c85a14', line: '#5a2508' },
  dog: { light: '#fff3e0', mid: '#e3b98a', dark: '#9a653a', line: '#4a2a14' },
};

/** The drawing alone (200 × 240, the figure centred on x = 100). */
export function StatueArt({ pet, className }: { pet: GrabPet; className?: string }) {
  const k = LOOK[pet];
  const id = (s: string) => `st-${pet}-${s}`;
  const body = `url(#${id('body')})`;
  const line = { stroke: k.line, strokeWidth: 4, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 200 240" className={className} aria-hidden>
      <defs>
        <radialGradient id={id('body')} cx="0.36" cy="0.26" r="0.85">
          <stop offset="0" stopColor={k.light} />
          <stop offset="0.45" stopColor={k.mid} />
          <stop offset="1" stopColor={k.dark} />
        </radialGradient>
        <linearGradient id={id('base')} x1="0" x2="1">
          <stop offset="0" stopColor="#8a5a14" />
          <stop offset="0.35" stopColor="#ffe08a" />
          <stop offset="0.6" stopColor="#e0a832" />
          <stop offset="1" stopColor="#7a4a0c" />
        </linearGradient>
      </defs>

      {/* The base: a short gold drum seen from above. */}
      <ellipse cx="100" cy="226" rx="84" ry="12" fill="rgba(0,0,0,0.45)" />
      <path d="M24 202 v14 a76 15 0 0 0 152 0 v-14 Z" fill={`url(#${id('base')})`} />
      <ellipse cx="100" cy="202" rx="76" ry="15" fill="#fff0bd" />
      <ellipse cx="100" cy="202" rx="64" ry="11" fill="#d99e2b" />

      {/* Tail, behind. */}
      {pet === 'cat' ? (
        <path
          d="M146 190 C190 186 190 136 166 126"
          fill="none"
          stroke={k.line}
          strokeWidth="24"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M142 176 C166 170 176 150 170 134 C186 146 184 184 150 194 Z"
          fill={body}
          {...line}
        />
      )}
      {pet === 'cat' && (
        <path
          d="M146 190 C190 186 190 136 166 126"
          fill="none"
          stroke={k.mid}
          strokeWidth="16"
          strokeLinecap="round"
        />
      )}

      {/* Sitting body, a pale tummy and two front paws. */}
      <path
        d="M100 104 C140 104 156 150 154 184 C153 204 128 208 100 208 C72 208 47 204 46 184 C44 150 60 104 100 104 Z"
        fill={body}
        {...line}
      />
      <ellipse cx="100" cy="168" rx="26" ry="32" fill="#fff8ec" opacity="0.9" />
      {[78, 122].map((x) => (
        <g key={x}>
          <ellipse
            cx={x}
            cy="200"
            rx="19"
            ry="12"
            fill={pet === 'cat' ? '#fff8ec' : k.light}
            {...line}
          />
          <path
            d={`M${x - 6} 200 v7 M${x + 6} 200 v7`}
            stroke={k.line}
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      ))}

      {/* Ears. */}
      {pet === 'cat' ? (
        <>
          <path d="M42 58 L44 6 L88 30 Z" fill={body} {...line} />
          <path d="M158 58 L156 6 L112 30 Z" fill={body} {...line} />
          <path d="M52 42 L53 20 L72 31 Z M148 42 L147 20 L128 31 Z" fill="#ff9db0" />
        </>
      ) : null}

      {/* The big head. */}
      <ellipse cx="100" cy="74" rx="66" ry="54" fill={body} {...line} />
      {pet === 'cat' ? (
        <path
          d="M100 22 v18 M82 25 l4 15 M118 25 l-4 15"
          stroke={k.dark}
          strokeWidth="7"
          strokeLinecap="round"
        />
      ) : (
        <>
          {/* A patch round one eye, and long soft ears over the sides. */}
          <ellipse cx="126" cy="66" rx="24" ry="26" fill="#a86a3a" opacity="0.8" />
          <path
            d="M52 34 C22 26 10 62 20 100 C26 118 46 114 48 94 C50 74 60 56 66 40 Z"
            fill="#8a5028"
            {...line}
          />
          <path
            d="M148 34 C178 26 190 62 180 100 C174 118 154 114 152 94 C150 74 140 56 134 40 Z"
            fill="#8a5028"
            {...line}
          />
        </>
      )}

      {/* Face: round shiny eyes, cheeks, a nose and a smile. */}
      <g className={styles.eyes}>
        {[74, 126].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="72" rx="13" ry="16" fill="#1c1018" />
            <circle cx={x - 4} cy="65" r="5.5" fill="#fff" />
            <circle cx={x + 5} cy="79" r="2.6" fill="#fff" opacity="0.8" />
          </g>
        ))}
      </g>
      <ellipse cx="54" cy="94" rx="10" ry="6" fill="#ff7f8f" opacity="0.6" />
      <ellipse cx="146" cy="94" rx="10" ry="6" fill="#ff7f8f" opacity="0.6" />
      {pet === 'cat' ? (
        <>
          <path d="M94 88 h12 l-6 7 Z" fill="#ff6a86" stroke={k.line} strokeWidth="2" />
          <path
            d="M100 95 q-3 11 -14 8 M100 95 q3 11 14 8"
            fill="none"
            stroke={k.line}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M44 84 L20 78 M44 92 L20 96 M156 84 L180 78 M156 92 L180 96"
            stroke="#fff8ec"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <ellipse cx="100" cy="98" rx="25" ry="17" fill="#fff8ec" />
          <path
            d="M92 104 h16 v9 a8 8 0 0 1 -16 0 Z"
            fill="#ff6a86"
            stroke={k.line}
            strokeWidth="2.5"
          />
          <path
            d="M100 95 q-3 11 -14 8 M100 95 q3 11 14 8"
            fill="none"
            stroke={k.line}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <ellipse cx="100" cy="89" rx="10" ry="7" fill="#2a1712" />
          <ellipse cx="97" cy="86.5" rx="3" ry="2" fill="#fff" opacity="0.7" />
        </>
      )}

      {/* The collar lights up with whoever grabs. */}
      <path
        d="M60 124 q40 22 80 0"
        fill="none"
        style={{ stroke: 'var(--glow, #ff5fa8)' }}
        strokeWidth="11"
        strokeLinecap="round"
      />
      <circle cx="100" cy="141" r="10" fill="#ffd23f" stroke="#8a5a14" strokeWidth="3" />
      {/* Glaze: the lamp on the china. */}
      <path
        d="M58 48 q12 -16 30 -18"
        fill="none"
        stroke="#fff"
        strokeWidth="8"
        strokeLinecap="round"
        opacity="0.75"
      />
      <path
        d="M62 140 q-6 18 -4 34"
        fill="none"
        stroke="#fff"
        strokeWidth="6"
        strokeLinecap="round"
        opacity="0.5"
      />
    </svg>
  );
}

/**
 * On the TV: the statue, the cards lying under it (`UnderCount` counts them), and a jump
 * and a flash in `color` when someone grabs it (`hit` is a key).
 */
export function Statue({
  pet,
  hit,
  color = '#ff5fa8',
  under,
}: {
  pet: GrabPet;
  hit?: string;
  color?: string;
  under: number;
}) {
  const shown = Math.min(under, 7);
  return (
    <div className={styles.wrap} style={{ ['--glow' as string]: color }}>
      <div className={styles.under}>
        {Array.from({ length: shown }, (_, i) => (
          <span
            key={i}
            className={styles.stackCard}
            style={{ ['--i' as string]: i - (shown - 1) / 2, ['--k' as string]: i }}
          >
            <GrabCardBack />
          </span>
        ))}
      </div>
      <div key={hit} className={styles.statue} data-hit={hit ? '' : undefined} data-pet={pet}>
        <StatueArt pet={pet} className={styles.svg} />
      </div>
    </div>
  );
}

/** "N cards under the statue". Apart from the statue, so that the stage can keep it on top. */
export function UnderCount({
  n,
  color,
  className,
}: {
  n: number;
  color: string;
  className?: string;
}) {
  return (
    <span
      className={`${styles.count} ${className ?? ''}`}
      data-empty={n === 0 ? '' : undefined}
      style={{ ['--glow' as string]: color }}
    >
      {n > 0 ? (
        <>
          <b>{n}</b> {n === 1 ? 'קלף' : 'קלפים'} מתחת לפסל
        </>
      ) : (
        'אין קלפים מתחת לפסל'
      )}
    </span>
  );
}
