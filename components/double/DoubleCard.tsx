import React from 'react';
import { symbolOf } from '@/lib/games/memory/bank';
import { cardSymbols, inkOf, layout } from '@/lib/games/double/deck';
import styles from './DoubleCard.module.css';

/**
 * Stage 19: one round card of דאבל, exactly the same on the TV and on a phone. `--d` on it or
 * on a parent is its width. `mark`: a symbol that shines.
 */
export function DoubleCard({
  order,
  symbols,
  card,
  mark,
  tone = 'good',
}: {
  order: number;
  symbols: string[];
  card: number;
  mark?: string | null;
  tone?: 'good' | 'bad';
}) {
  const spots = layout(order, card);
  return (
    <span className={styles.card} dir="ltr">
      {cardSymbols(order, symbols, card).map((id, i) => {
        const { x, y, r, turn } = spots[i];
        return (
          <span
            key={id}
            className={styles.spot}
            data-mark={mark === id ? tone : undefined}
            style={{
              left: `${50 + x * 50}%`,
              top: `${50 + y * 50}%`,
              ['--r' as string]: r,
              color: inkOf(id),
            }}
          >
            <i style={{ transform: `rotate(${turn}deg)` }}>{symbolOf(id)?.char}</i>
          </span>
        );
      })}
    </span>
  );
}

/** The symbol a finger at (x, y) meant (−1…1 from the middle of the card), or null. */
export function symbolAt(
  order: number,
  symbols: string[],
  card: number,
  x: number,
  y: number,
): string | null {
  const ids = cardSymbols(order, symbols, card);
  let best: { id: string; off: number } | null = null;
  layout(order, card).forEach((s, i) => {
    const off = Math.hypot(s.x - x, s.y - y) - s.r;
    if (!best || off < best.off) best = { id: ids[i], off };
  });
  // A little outside still counts: fingers are round.
  const hit = best as { id: string; off: number } | null;
  return hit && hit.off < 0.07 ? hit.id : null;
}
