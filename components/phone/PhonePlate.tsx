'use client';

import React from 'react';
import chip3d from '@/components/chips/Chip3D.module.css';
import styles from './PhonePlate.module.css';

const fmt = (n: number) => n.toLocaleString('en-US');

/** The bet is in: its chips land in a stack (more chips for more money), and what happens next. */
export function LockedBet({ amount, children }: { amount: number; children?: React.ReactNode }) {
  const chips = amount >= 200 ? 5 : amount >= 100 ? 4 : amount >= 50 ? 3 : 2;
  return (
    <div className={styles.plate}>
      <div
        className={styles.stack}
        style={{ height: `calc(var(--e) + var(--t) * ${chips})` }}
        aria-hidden
      >
        {Array.from({ length: chips }, (_, i) => (
          <span
            key={i}
            className={`${styles.chip} ${chip3d.chip}`}
            style={{ bottom: `calc(var(--t) * ${i})`, animationDelay: `${i * 0.07}s` }}
          />
        ))}
      </div>
      <p className={styles.amount}>{fmt(amount)}</p>
      <p className={styles.label}>🔒 ההימור נעול</p>
      {children}
    </div>
  );
}

const MEDAL = ['#ffc21f', '#b9c6e2', '#d98945'];

/** The end of the evening on one phone: the place as a medal, and the chips it ended with. */
export function FinalPlace({ place, of, chips }: { place: number; of: number; chips: number }) {
  return (
    <div
      className={styles.plate}
      style={{ ['--heat' as string]: MEDAL[place - 1] ?? '#8f7bff' }}
      data-place={place}
    >
      <span className={styles.medal}>{place}</span>
      <p className={styles.place}>{place === 1 ? 'ניצחת את הערב!' : `מקום ${place} מתוך ${of}`}</p>
      <p className={styles.label}>🪙 {fmt(chips)} צ׳יפים</p>
    </div>
  );
}
