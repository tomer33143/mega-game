'use client';

import { ltr } from '@/lib/ltr';
import React, { useMemo, useState } from 'react';
import { FortuneWheel, WHEEL_SPIN_MS, WheelSpinView } from '@/components/wheel/FortuneWheel';
import { EveningState, wheelResultMs } from '@/lib/evening';
import { PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import styles from './WheelStage.module.css';
import { Avatar } from '@/components/avatar';

interface WheelStageProps {
  evening: EveningState;
  players: PublicPlayer[];
  prizes: number[];
  chances: number[];
}

/** Local start time of the current spin on the host (TV) clock. */
export function hostSpinStart(evening: EveningState): number | null {
  const cur = evening.wheel.current;
  if (evening.phase !== 'wheel' || cur?.status !== 'spun' || evening.phaseEndsAt === null)
    return null;
  return evening.phaseEndsAt - wheelResultMs(evening.config);
}

/** While the wheel is still turning, the prize must not leak through the wallets. */
export function isWheelPrizeHidden(evening: EveningState, now: number): boolean {
  const start = hostSpinStart(evening);
  return start !== null && now < start + WHEEL_SPIN_MS;
}

export function WheelStage({ evening, players, prizes, chances }: WheelStageProps) {
  const cur = evening.wheel.current;
  const player = players.find((p) => p.id === cur?.playerId);
  const start = hostSpinStart(evening);
  const spin: WheelSpinView | null = useMemo(
    () =>
      cur && cur.status === 'spun' && cur.prizeIndex !== null && start !== null
        ? {
            prizeIndex: cur.prizeIndex,
            power: cur.power ?? 0.5,
            seed: `${cur.playerId}:${evening.gameNumber}`,
            startedAt: start,
          }
        : null,
    [cur, start, evening.gameNumber],
  );
  const [landedKey, setLandedKey] = useState<string | null>(null);
  const spinKey = spin ? `${spin.seed}:${spin.startedAt}` : null;
  const landed = spinKey !== null && landedKey === spinKey;
  const won = cur?.chips ?? 0;
  const jackpot = cur?.prizeIndex === prizes.length - 1 && won > 0;
  const queueLeft = evening.wheel.queue.length - 1;
  // Only somebody who ran out of chips is on the bankrupt wheel.
  const losers = !!evening.wheel.bonus;

  return (
    <div
      className={styles.root}
      data-landed={landed ? '' : undefined}
      data-jackpot={jackpot && landed ? '' : undefined}
    >
      <div className={styles.side}>
        <h2 className={styles.title}>🎡 {losers ? 'גלגל הלוזרים' : 'גלגל פושטי הרגל'}</h2>
        {player && (
          <div className={styles.player} style={{ ['--c' as string]: player.color }}>
            <span className={styles.avatar}>
              <Avatar value={player.avatar} color={player.color} />
            </span>
            <span className={styles.name}>{player.name}</span>
            <span className={styles.broke}>
              {losers ? 'בתחתית הטבלה, אז מגיעה מתנה 🎁' : 'פשט/ה רגל 💸'}
            </span>
          </div>
        )}
        {!spin && <p className={styles.hint}>👆 מושך/ת את הגלגל בטלפון...</p>}
        {spin && !landed && <p className={styles.suspense}>הגלגל מסתובב...</p>}
        {landed && (
          <div className={styles.result} data-zero={won === 0 ? '' : undefined}>
            {won > 0 ? (
              <>
                {jackpot && <span className={styles.jackpot}>💰 ג׳קפוט! 💰</span>}
                <span className={styles.amount}>{ltr(`+${won.toLocaleString('he-IL')}`)} 🪙</span>
                <span className={styles.back}>{losers ? 'מתחילים לטפס!' : 'חוזר/ת למשחק!'}</span>
              </>
            ) : (
              <>
                <span className={styles.amount}>💀 כלום!</span>
                <span className={styles.back}>
                  {losers ? 'לא נורא, המשחק הבא שלך' : 'אפשר לנסות שוב אחרי המשחק הבא'}
                </span>
              </>
            )}
          </div>
        )}
        {queueLeft > 0 && <p className={styles.queue}>עוד {queueLeft} בתור לגלגל</p>}
      </div>

      <div className={styles.wheelBox}>
        <FortuneWheel
          prizes={prizes}
          chances={chances}
          spin={spin}
          onTick={(speed) => soundManager.wheelTick(speed)}
          onLand={() => {
            setLandedKey(spinKey);
            soundManager.effect(won === 0 ? 'wheelnone' : jackpot ? 'tada' : 'wheelwin');
          }}
        />
        {landed && won > 0 && (
          <div className={styles.confetti} aria-hidden>
            {Array.from({ length: jackpot ? 70 : 36 }, (_, i) => (
              <span
                key={i}
                style={{
                  ['--x' as string]: `${Math.cos(i * 2.4) * (160 + (i % 5) * 50)}px`,
                  ['--y' as string]: `${Math.sin(i * 2.4) * (140 + (i % 7) * 40) - 120}px`,
                  ['--r' as string]: `${i * 47}deg`,
                  background: ['#00f0ff', '#ff2e93', '#39ff14', '#ffb800', '#a855f7', '#fff'][
                    i % 6
                  ],
                  animationDelay: `${(i % 6) * 0.03}s`,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
