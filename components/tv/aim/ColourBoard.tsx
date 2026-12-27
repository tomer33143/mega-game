'use client';

import React, { memo } from 'react';
import { Avatar } from '@/components/avatar';
import type { DialMark } from '@/components/aim/Dial';
import { HEX_H, HEX_W, hexCentre, hexPoints, hexRing } from '@/components/aim/hex';
import { GRID, placeOf, ROW_LETTERS } from '@/lib/games/aim/colour';
import styles from './Aim.module.css';

const at = (cell: number, dx = 0) => {
  const c = hexCentre(cell);
  return { left: `${((c.x + dx) / HEX_W) * 100}%`, top: `${(c.y / HEX_H) * 100}%` };
};
const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 130 ? '#000' : '#fff';
};

/** The tiles, each with its number, and the letter of every row. Drawn once: nothing moves. */
const Tiles = memo(function Tiles() {
  const letters = ROW_LETTERS.map((l, row) => (
    <b key={l} style={{ top: `${((row * 0.75 + 0.5) / HEX_H) * 100}%` }}>
      {l}
    </b>
  ));
  return (
    <>
      <div className={styles.letters} aria-hidden>
        {letters}
      </div>
      <div className={styles.cells}>
        <svg viewBox={`0 0 ${HEX_W} ${HEX_H}`} preserveAspectRatio="none" aria-hidden>
          {GRID.map((c, i) => (
            <polygon key={i} points={hexPoints(i)} fill={c} />
          ))}
        </svg>
        {GRID.map((c, i) => (
          <small key={i} style={{ ...at(i), color: inkOn(c) }}>
            {placeOf(i).col + 1}
          </small>
        ))}
      </div>
      <div className={styles.letters} aria-hidden>
        {letters}
      </div>
    </>
  );
});

/**
 * "רמז הצבע": the honeycomb of colours on the TV. A row has a letter at both ends and every
 * tile its own number, so nobody has to follow a line across the board. It stays in the same
 * place in every state of a turn; the guesses and the target land on top of it.
 */
export function ColourBoard({ target, marks }: { target: number | null; marks: DialMark[] }) {
  return (
    <div className={styles.board} dir="ltr">
      <Tiles />
      <div className={styles.over}>
        {target !== null && (
          <svg
            key={target}
            className={styles.rings}
            viewBox={`0 0 ${HEX_W} ${HEX_H}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            {[3, 2, 1, 0].map((reach) => {
              const d = hexRing(target, reach);
              return (
                <g key={reach} data-reach={reach}>
                  <path d={d} data-edge="" />
                  <path d={d} />
                </g>
              );
            })}
          </svg>
        )}
        {marks.map((m, i) => {
          // Two on the same tile stand side by side.
          const same = marks.filter((o) => o.value === m.value);
          const shift = same.indexOf(m) - (same.length - 1) / 2;
          return (
            <span
              key={m.id}
              className={styles.mark}
              style={{
                ...at(m.value, shift * 0.7),
                ['--c' as string]: m.color,
                animationDelay: `${i * 0.04}s`,
              }}
            >
              <Avatar value={m.avatar} color={m.color} />
              {m.points != null && <b data-zero={m.points ? undefined : ''}>+{m.points}</b>}
            </span>
          );
        })}
      </div>
    </div>
  );
}
