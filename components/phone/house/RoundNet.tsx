'use client';

import { ltr } from '@/lib/ltr';
import styles from './RoundNet.module.css';

const fmt = (n: number) => n.toLocaleString('he-IL');

/**
 * Stage 10: what a round of a house game came to for me, after the losses are taken off
 * the wins (several roulette bets, one winning and three losing, is a net figure, not
 * "+360"). Big: the net; small under it: how much was bet and how much came back.
 */
export function RoundNet({ staked, returned }: { staked: number; returned: number }) {
  const net = returned - staked;
  return (
    <div className={styles.root}>
      {net > 0 ? (
        <p className={styles.won}>
          {ltr(`+${fmt(net)}`)} 🪙 <span className={styles.tag}>רווח נקי</span>
        </p>
      ) : net < 0 ? (
        <p className={styles.lost}>
          {ltr(`−${fmt(-net)}`)} 🪙 <span className={styles.tag}>הפסד נקי</span>
        </p>
      ) : (
        <p className={styles.even}>יצאת באפס</p>
      )}
      <p className={styles.detail}>
        הימרת {fmt(staked)} · חזר {fmt(returned)}
      </p>
    </div>
  );
}
