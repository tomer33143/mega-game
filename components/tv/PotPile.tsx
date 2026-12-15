'use client';

import React, { useEffect, useRef, useState } from 'react';
import chip3d from '@/components/chips/Chip3D.module.css';
import { useCountUp } from './BetReveal';
import styles from './PotPile.module.css';

const chips = (n: number) => n.toLocaleString('he-IL');

/** Just the gold plaque with the amount (for scenes that draw their own pile). */
export function PotPlaque({ amount }: { amount: number }) {
  const shown = useCountUp(amount, 1400, 200);
  return (
    <div className={styles.plaque} data-floating="">
      <span className={styles.label}>💰 הקופה</span>
      <span className={styles.amount}>{chips(shown)}</span>
    </div>
  );
}

/** Chip colors of the pile, cycled per stack. */
const COLORS = ['#ffb800', '#ff2e5b', '#00f0ff', '#b56cff', '#ffb800', '#39ff88', '#ff8a1f'];

/**
 * Stack layout: back row first (drawn behind), then the front row. `x` is the
 * offset from the center in chip widths, `h` the share of the chips.
 */
const STACKS = [
  { x: -1.05, y: 0, h: 0.8 },
  { x: 0, y: 0, h: 1.25 },
  { x: 1.05, y: 0, h: 0.9 },
  { x: -1.55, y: 1, h: 0.45 },
  { x: -0.52, y: 1, h: 0.7 },
  { x: 0.52, y: 1, h: 0.6 },
  { x: 1.55, y: 1, h: 0.4 },
];

/** How many chips the pile shows for a pot (log scale: 50 and 5,000 both look right). */
export function pileChipCount(amount: number): number {
  if (amount <= 0) return 0;
  return Math.round(Math.min(46, 7 + 11 * Math.log10(1 + amount / 15)));
}

interface Flight {
  dx: number;
  dy: number;
  delay: number;
  color: string;
}

/**
 * The pot as a treasure: stacks of thick chips that drop in one by one, golden
 * rays turning behind them and a plaque with the amount counting up.
 *
 * `flyFrom` (optional): a container whose `[data-tower]` elements are the bet
 * towers; at mount a few chips fly from each tower into the pile.
 */
export function PotPile({
  amount,
  size = 'large',
  flyFrom,
}: {
  amount: number;
  size?: 'large' | 'medium';
  flyFrom?: React.RefObject<HTMLElement>;
}) {
  const shown = useCountUp(amount, 1700, 350);
  const total = pileChipCount(amount);
  const weight = STACKS.reduce((a, s) => a + s.h, 0);
  const counts = STACKS.map((s) => Math.round((total * s.h) / weight));
  const pileRef = useRef<HTMLDivElement | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);

  useEffect(() => {
    // Measure after the commit, once the towers are laid out.
    const raf = requestAnimationFrame(() => {
      const root = flyFrom?.current;
      const pile = pileRef.current;
      if (!root || !pile) return;
      const target = pile.getBoundingClientRect();
      const tx = target.left + target.width / 2;
      const ty = target.top + target.height * 0.6;
      const list: Flight[] = [];
      root.querySelectorAll<HTMLElement>('[data-tower]').forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const n = Math.min(4, Number(el.dataset.tower) || 0);
        for (let k = 0; k < n; k++) {
          list.push({
            dx: r.left + r.width / 2 - tx + (k - 1.5) * 10,
            dy: r.top + r.height * 0.4 - ty,
            delay: 0.55 + i * 0.07 + k * 0.09,
            color: el.dataset.color || COLORS[i % COLORS.length],
          });
        }
      });
      setFlights(list);
    });
    return () => cancelAnimationFrame(raf);
  }, [flyFrom]);

  let order = 0;
  return (
    <div className={styles.root} data-size={size}>
      <div className={styles.rays} aria-hidden />
      <div className={styles.halo} aria-hidden />
      <div className={styles.pile} ref={pileRef}>
        {STACKS.map((s, si) =>
          Array.from({ length: counts[si] }, (_, i) => {
            const delay = 0.35 + (order++ / Math.max(1, total)) * 1.4;
            return (
              <div
                key={`${si}-${i}`}
                className={`${styles.chip} ${chip3d.chip}`}
                style={{
                  ['--heat' as string]: COLORS[si % COLORS.length],
                  ['--x' as string]: s.x,
                  ['--row' as string]: s.y,
                  ['--i' as string]: i,
                  ['--jit' as string]: `${((i * 37 + si * 11) % 7) - 3}px`,
                  animationDelay: `${delay}s`,
                  zIndex: s.y * 100 + i,
                }}
              />
            );
          }),
        )}
        {flights.map((f, i) => (
          <div
            key={`f${i}`}
            className={`${styles.flyer} ${chip3d.chip}`}
            style={{
              ['--heat' as string]: f.color,
              ['--dx' as string]: `${f.dx}px`,
              ['--dy' as string]: `${f.dy}px`,
              animationDelay: `${f.delay}s`,
            }}
          />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <span
            key={`s${i}`}
            className={styles.sparkle}
            style={{
              left: `${10 + ((i * 41) % 80)}%`,
              top: `${5 + ((i * 29) % 70)}%`,
              animationDelay: `${(i * 0.37) % 2.2}s`,
            }}
          />
        ))}
      </div>
      <div className={styles.plaque}>
        <span className={styles.label}>💰 הקופה</span>
        <span className={styles.amount}>{chips(shown)}</span>
      </div>
    </div>
  );
}
