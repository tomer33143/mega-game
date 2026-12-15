'use client';

import React, { useEffect, useState } from 'react';
import { PublicCoinFlipState } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './CoinGuess.module.css';

type Side = 'heads' | 'tails';
const LABEL: Record<Side, string> = { heads: 'עץ', tails: 'פלי' };

interface CoinGuessProps {
  coin: PublicCoinFlipState;
  /** Local-clock deadline of the current coin stage. */
  deadline: number | null;
  meId: string;
  onGuess: (flip: number, side: Side) => void;
}

/** Phone controller for the coin flip: two big physical buttons, then a lock screen. */
export function CoinGuess({ coin, deadline, meId, onGuess }: CoinGuessProps) {
  // My own pick per flip (the public state only says *that* I picked, not what).
  const [myPick, setMyPick] = useState<Record<number, Side>>({});
  const [pressed, setPressed] = useState<Side | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const secondsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const iGuessed = coin.guessed.includes(meId) || coin.flip in myPick;
  const pick = myPick[coin.flip] ?? (coin.guesses?.[meId] as Side | undefined);
  const score = coin.scores[meId] ?? 0;

  const choose = (side: Side) => {
    if (iGuessed || coin.stage !== 'guessing') return;
    vibrate([18, 30, 60]);
    soundManager.effect('lock');
    setMyPick((m) => ({ ...m, [coin.flip]: side }));
    onGuess(coin.flip, side);
  };

  const header = (
    <div className={styles.header}>
      <span>
        הטלה {coin.flip}/{coin.totalFlips}
      </span>
      <span className={styles.score}>
        {Array.from({ length: coin.totalFlips }, (_, i) => (
          <i key={i} data-on={i < score ? '' : undefined} />
        ))}
      </span>
      {coin.stage === 'guessing' && secondsLeft !== null && (
        <span className={styles.timer} data-urgent={secondsLeft <= 3 ? '' : undefined}>
          ⏱ {secondsLeft}
        </span>
      )}
    </div>
  );

  if (coin.stage === 'guessing' && !iGuessed) {
    return (
      <div className={styles.root}>
        {header}
        <p className={styles.prompt}>מה ייפול? בחרו בסתר 🤫</p>
        <div className={styles.buttons}>
          {(['heads', 'tails'] as Side[]).map((side) => (
            <button
              key={side}
              type="button"
              className={styles.coinButton}
              data-side={side}
              data-pressed={pressed === side ? '' : undefined}
              onPointerDown={() => {
                setPressed(side);
                vibrate(10);
              }}
              onPointerUp={() => setPressed(null)}
              onPointerLeave={() => setPressed(null)}
              onClick={() => choose(side)}
            >
              <span className={styles.coin}>
                <span className={styles.face}>{LABEL[side]}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (coin.stage === 'guessing' || coin.stage === 'flipping') {
    return (
      <div className={styles.root}>
        {header}
        <div className={styles.locked}>
          <div className={styles.lockedCoin} data-spin={coin.stage === 'flipping' ? '' : undefined}>
            {pick ? LABEL[pick] : iGuessed ? '🔒' : '🪙'}
          </div>
          <p className={styles.lockedText}>
            {pick ? `בחרת ${LABEL[pick]} 🔒` : iGuessed ? 'הבחירה ננעלה 🔒' : 'לא בחרת בזמן 😴'}
          </p>
          <p className={styles.sub}>
            {coin.stage === 'flipping'
              ? 'המטבע באוויר! הביטו בטלוויזיה 👀'
              : 'מחכים לשאר השחקנים...'}
          </p>
        </div>
      </div>
    );
  }

  // reveal / done
  const right = coin.correct.includes(meId);
  const guessedThisFlip = coin.guesses ? meId in coin.guesses : false;
  return (
    <div className={styles.root}>
      {header}
      <div className={styles.result} data-right={right ? '' : undefined}>
        <div className={styles.resultCoin}>{coin.result ? LABEL[coin.result] : '?'}</div>
        <p className={styles.resultText}>
          {!guessedThisFlip ? 'לא בחרת בזמן 😴' : right ? 'צדקת! +1 🎉' : 'פספסת 😬'}
        </p>
      </div>
    </div>
  );
}
