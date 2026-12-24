import React from 'react';
import { symbolOf } from '@/lib/games/memory/bank';
import styles from './Card.module.css';

/** Stage 17: one memory card. `--u` on a parent is a tenth of its width. */
export function MemoryCard({ symbol, open }: { symbol: string | null; open: boolean }) {
  return (
    <span className={styles.card} data-open={open ? '' : undefined}>
      <span className={`${styles.side} ${styles.back}`} />
      <span className={`${styles.side} ${styles.face}`}>
        <span className={styles.glyph}>{symbolOf(symbol)?.char ?? ''}</span>
      </span>
    </span>
  );
}
