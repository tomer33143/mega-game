'use client';

import React, { memo } from 'react';
import { Avatar } from '@/components/avatar';
import type { DialMark } from '@/components/aim/Dial';
import { COLS, GRID, placeOf, ROW_LETTERS, ROWS } from '@/lib/games/aim/colour';
import styles from './Aim.module.css';

const NUMBERS = Array.from({ length: COLS }, (_, i) => i + 1);

/** The 480 squares and their names. Drawn once: nothing on it ever moves. */
const Squares = memo(function Squares() {
  const numbers = (
    <div className={styles.axis} data-side="numbers" aria-hidden>
      {NUMBERS.map((n) => (
        <b key={n}>{n}</b>
      ))}
    </div>
  );
  const letters = (
    <div className={styles.axis} data-side="letters" aria-hidden>
      {ROW_LETTERS.map((l) => (
        <b key={l}>{l}</b>
      ))}
    </div>
  );
  return (
    <>
      <i />
      {numbers}
      <i />
      {letters}
      <div className={styles.cells}>
        {GRID.map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </div>
      {letters}
      <i />
      {numbers}
      <i />
    </>
  );
});

const at = (col: number, row: number, reach = 0) => ({
  left: `${((col - reach) / COLS) * 100}%`,
  top: `${((row - reach) / ROWS) * 100}%`,
  width: `${((2 * reach + 1) / COLS) * 100}%`,
  height: `${((2 * reach + 1) / ROWS) * 100}%`,
});

/**
 * Stage 15, "רמז הצבע": the board on the TV. It stays in the same place in every state of a
 * turn; the guesses and the target land on top of it.
 */
export function ColourBoard({ target, marks }: { target: number | null; marks: DialMark[] }) {
  const t = target === null ? null : placeOf(target);
  // The first and the last column are neighbours, so the rings go round.
  const copies = t ? [t.col, t.col - COLS, t.col + COLS] : [];
  return (
    <div className={styles.board} dir="ltr">
      <Squares />
      <div className={styles.over}>
        <div className={styles.rings}>
          {t &&
            copies.flatMap((col) =>
              [3, 2, 1].map((reach) => (
                <i key={`${col}:${reach}`} data-reach={reach} style={at(col, t.row, reach)} />
              )),
            )}
        </div>
        {t && <i className={styles.targetCell} style={at(t.col, t.row)} />}
        {marks.map((m, i) => {
          const p = placeOf(m.value);
          // Two on the same square stand side by side.
          const same = marks.filter((o) => o.value === m.value);
          const shift = same.indexOf(m) - (same.length - 1) / 2;
          return (
            <span
              key={m.id}
              className={styles.mark}
              style={{
                left: `${((p.col + 0.5 + shift * 0.7) / COLS) * 100}%`,
                top: `${((p.row + 0.5) / ROWS) * 100}%`,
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
