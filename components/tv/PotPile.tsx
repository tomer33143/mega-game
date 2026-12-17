'use client';

import React, { useEffect, useRef, useState } from 'react';
import chip3d from '@/components/chips/Chip3D.module.css';
import { useCountUp } from './BetReveal';
import styles from './PotPile.module.css';
import { renderScale } from '@/components/ui/renderScale';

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
  /** true: from the pile out to a winner; false: from a tower into the pile. */
  out: boolean;
}

/** When chips start leaving the pile for the winners (seconds after mount). */
export const PAYOUT_START_S = 1.5;
/** Gap between one winner's chips and the next one's. */
export const PAYOUT_STEP_S = 0.4;
/** Flight time of a chip. */
export const FLY_S = 0.75;

/** When the chips of the `index`-th payee (in DOM order) land, in seconds after mount. */
export function payoutLandAt(index: number): number {
  return PAYOUT_START_S + index * PAYOUT_STEP_S + FLY_S;
}

/**
 * The pot as a treasure: stacks of thick chips that drop in one by one, golden
 * rays turning behind them and a plaque with the amount counting up.
 *
 * `flyFrom` (optional): a container whose `[data-tower]` elements are the bet
 * towers; at mount a few chips fly from each tower into the pile.
 *
 * `flyTo` (optional): a container whose `[data-payee]` elements (value = chips
 * won) receive chips flying out of the pile, one payee after the other
 * (see `payoutLandAt`).
 */
export function PotPile({
  amount,
  size = 'large',
  flyFrom,
  flyTo,
}: {
  amount: number;
  size?: 'large' | 'medium';
  flyFrom?: React.RefObject<HTMLElement>;
  flyTo?: React.RefObject<HTMLElement>;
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
      const pile = pileRef.current;
      if (!pile) return;
      const target = pile.getBoundingClientRect();
      const tx = target.left + target.width / 2;
      const ty = target.top + target.height * 0.6;
      // Screen distances → the pile's own (unscaled) pixels (stage 6.5).
      const k = renderScale(pile);
      const list: Flight[] = [];
      flyFrom?.current?.querySelectorAll<HTMLElement>('[data-tower]').forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const n = Math.min(4, Number(el.dataset.tower) || 0);
        for (let j = 0; j < n; j++) {
          list.push({
            dx: (r.left + r.width / 2 - tx) / k + (j - 1.5) * 10,
            dy: (r.top + r.height * 0.4 - ty) / k,
            delay: 0.55 + i * 0.07 + j * 0.09,
            color: el.dataset.color || COLORS[i % COLORS.length],
            out: false,
          });
        }
      });
      const payees = Array.from(
        flyTo?.current?.querySelectorAll<HTMLElement>('[data-payee]') ?? [],
      );
      const most = Math.max(1, ...payees.map((el) => Number(el.dataset.payee) || 0));
      payees.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const share = (Number(el.dataset.payee) || 0) / most;
        const n = 2 + Math.round(share * 4);
        for (let j = 0; j < n; j++) {
          list.push({
            dx: (r.left + r.width / 2 - tx) / k + (j - (n - 1) / 2) * 8,
            dy: (r.top + r.height / 2 - ty) / k,
            delay: PAYOUT_START_S + i * PAYOUT_STEP_S + j * 0.06,
            color: el.dataset.color || COLORS[(i * 2) % COLORS.length],
            out: true,
          });
        }
      });
      setFlights(list);
    });
    return () => cancelAnimationFrame(raf);
  }, [flyFrom, flyTo]);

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
            data-out={f.out ? '' : undefined}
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
