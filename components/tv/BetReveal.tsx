'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PublicPlayer } from '@/lib/protocol';
import styles from './BetReveal.module.css';
import { FireAvatar } from './ExtrasTv';

const chips = (n: number) => n.toLocaleString('he-IL');
const TOWER_MAX_CHIPS = 18;

/** Counts up from 0 to `target` with an ease-out over `durationMs`. */
export function useCountUp(target: number, durationMs = 1400, delayMs = 0): number {
  const [value, setValue] = useState(0);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const start = performance.now() + delayMs;
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / durationMs));
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [target, durationMs, delayMs]);
  return value;
}

type TowerMode = 'choosing' | 'locked' | 'revealed';

/**
 * A player's card with a chip tower above the avatar. While betting it is a
 * shimmering mystery; at the reveal every tower shoots up at once.
 */
export function TowerCard({
  player,
  mode,
  amount = 0,
  maxAmount = 1,
  wallet,
  streak = 0,
}: {
  player: PublicPlayer | undefined;
  mode: TowerMode;
  amount?: number;
  maxAmount?: number;
  wallet?: number;
  streak?: number;
}) {
  const revealed = mode === 'revealed';
  const fraction = revealed ? amount / Math.max(1, maxAmount) : 0;
  const count = revealed
    ? amount > 0
      ? Math.max(1, Math.round(fraction * TOWER_MAX_CHIPS))
      : 0
    : 5;
  const heat = fraction < 0.34 ? 'cool' : fraction < 0.75 ? 'gold' : 'hot';

  return (
    <div
      className={styles.card}
      data-mode={mode}
      data-heat={heat}
      style={{
        borderColor: player?.color,
        opacity: player?.connected === false ? 0.45 : 1,
        ['--player' as string]: player?.color ?? '#00f0ff',
      }}
    >
      <div className={styles.towerZone}>
        {Array.from({ length: count }, (_, i) => (
          <div
            key={`${mode}-${i}`}
            className={styles.chip}
            style={{
              bottom: `${i * 8}px`,
              animationDelay: revealed ? `${i * 35}ms` : `${i * 0.15}s`,
            }}
          />
        ))}
        {mode !== 'revealed' && <div className={styles.mystery}>?</div>}
        {revealed && amount === 0 && <div className={styles.noBet}>—</div>}
      </div>
      <div className={styles.avatar}>
        <FireAvatar avatar={player?.avatar ?? '❔'} streak={streak} />
      </div>
      <div className={styles.name}>{player?.name ?? '?'}</div>
      <div className={styles.status}>
        {mode === 'choosing' && <span className={styles.choosing}>בוחר...</span>}
        {mode === 'locked' && <span className={styles.locked}>🔒 נעל</span>}
        {revealed && (
          <span className={styles.amount} data-none={amount === 0 ? '' : undefined}>
            {amount > 0 ? <RevealAmount amount={amount} /> : 'לא מהמר'}
          </span>
        )}
      </div>
      {wallet !== undefined && <div className={styles.wallet}>{chips(wallet)} 🪙</div>}
    </div>
  );
}

function RevealAmount({ amount }: { amount: number }) {
  const v = useCountUp(amount, 1100, 150);
  return <>{chips(v)} 🪙</>;
}

/** The pot in the middle, building up like a fireball. */
export function FireballPot({ amount, compact = false }: { amount: number; compact?: boolean }) {
  const shown = useCountUp(amount, 1600, 300);
  // Size grows with the pot (log scale so 50 and 5,000 both look right).
  const size =
    (compact ? 90 : 150) +
    Math.min(compact ? 60 : 130, Math.log10(1 + amount) * (compact ? 18 : 38));
  return (
    <div
      className={styles.fireball}
      style={{ width: size, height: size }}
      data-compact={compact ? '' : undefined}
    >
      <div className={styles.fireCore} />
      <div className={styles.fireRing} />
      <div className={styles.potText}>
        <span className={styles.potLabel}>הקופה</span>
        <span className={styles.potAmount}>{chips(shown)}</span>
      </div>
      {!compact &&
        Array.from({ length: 14 }, (_, i) => (
          <span
            key={i}
            className={styles.ember}
            style={{
              ['--a' as string]: `${(i / 14) * 360}deg`,
              animationDelay: `${(i % 7) * 0.18}s`,
            }}
          />
        ))}
    </div>
  );
}
