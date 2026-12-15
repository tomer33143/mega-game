'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PublicPlayer } from '@/lib/protocol';
import chip3d from '@/components/chips/Chip3D.module.css';
import styles from './BetReveal.module.css';
import { FireAvatar } from './ExtrasTv';

const chips = (n: number) => n.toLocaleString('he-IL');
const TOWER_MAX_CHIPS = 15;
const CHIP_T = 9;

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
      <div
        className={styles.towerZone}
        data-tower={revealed && amount > 0 ? Math.max(1, Math.round(fraction * 4)) : undefined}
        data-color={player?.color}
      >
        {Array.from({ length: count }, (_, i) => (
          <div
            key={`${mode}-${i}`}
            className={`${styles.chip} ${chip3d.chip}`}
            style={{
              bottom: `${i * CHIP_T}px`,
              animationDelay: revealed ? `${i * 35}ms` : `${i * 0.15}s`,
            }}
          />
        ))}
        {mode !== 'revealed' && <div className={styles.mystery}>?</div>}
        {revealed && amount === 0 && <div className={styles.noBet}>—</div>}
      </div>
      <div className={styles.avatar}>
        <FireAvatar avatar={player?.avatar ?? '❔'} color={player?.color} streak={streak} />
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
