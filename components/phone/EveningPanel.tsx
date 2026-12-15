'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import {
  BetAckMessage,
  PublicEveningState,
  PublicPlayer,
  WalletStateMessage,
} from '@/lib/protocol';
import { triggerSuccessHaptic } from '@/lib/sound';
import styles from './EveningPanel.module.css';

interface EveningPanelProps {
  evening: PublicEveningState;
  /** Local-clock deadline of the current phase (null = untimed). */
  deadline: number | null;
  wallet: WalletStateMessage | null;
  lastAck: BetAckMessage | null;
  me: PublicPlayer;
  players: PublicPlayer[];
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
  onChoose: (gameId: string) => void;
  onSpin: () => void;
}

const chips = (n: number) => n.toLocaleString('he-IL');
const signed = (n: number) => (n > 0 ? `+${chips(n)}` : n < 0 ? `−${chips(-n)}` : '0');

const ACK_REASONS: Record<string, string> = {
  BELOW_MIN_BET: 'מתחת להימור המינימלי',
  ABOVE_CAP: 'מעל התקרה',
  INSUFFICIENT_FUNDS: 'אין מספיק צ׳יפים',
  ALREADY_CONFIRMED: 'ההימור כבר ננעל',
  ROUND_LOCKED: 'ההימורים נסגרו',
  WRONG_PHASE: 'ההימורים נסגרו',
  STALE_ROUND: 'ההימורים נסגרו',
};

function useSecondsLeft(deadline: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function EveningPanel({
  evening,
  deadline,
  wallet,
  lastAck,
  me,
  players,
  onBet,
  onChoose,
  onSpin,
}: EveningPanelProps) {
  const secondsLeft = useSecondsLeft(deadline);
  const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name ?? '';
  const balance = wallet?.balance ?? evening.wallets[me.id] ?? 0;

  return (
    <div className={styles.panel}>
      <div className={styles.walletBar} style={{ borderColor: me.color }}>
        <span>
          {me.avatar} {me.name}
        </span>
        <span className={styles.balance} data-testid="phone-balance">
          🪙 {chips(balance)}
        </span>
      </div>

      <div className={styles.meta}>
        <span>
          {evening.phase === 'finished'
            ? 'הערב הסתיים'
            : `משחק ${evening.gameNumber}/${evening.totalGames}`}
          {evening.isFinalGame && evening.phase !== 'finished' ? ' · 🔥 הכל או כלום' : ''}
        </span>
        {secondsLeft !== null && (
          <span className={styles.timer} data-urgent={secondsLeft <= 5 ? '' : undefined}>
            ⏱ {secondsLeft}
          </span>
        )}
      </div>

      {evening.phase === 'choosing' && evening.choice && (
        <ChoosingView evening={evening} meId={me.id} nameOf={nameOf} onChoose={onChoose} />
      )}

      {evening.phase === 'betting' && evening.betting && (
        <BettingView
          key={evening.betting.roundId}
          roundId={evening.betting.roundId}
          wallet={wallet?.roundId === evening.betting.roundId ? wallet : null}
          lastAck={lastAck}
          onBet={onBet}
        />
      )}

      {(evening.phase === 'reveal' || evening.phase === 'playing') && evening.betting?.amounts && (
        <div className={styles.center}>
          <p className={styles.big}>
            {evening.betting.amounts[me.id] > 0
              ? `הימרת ${chips(evening.betting.amounts[me.id])} 🪙`
              : 'לא הימרת הפעם'}
          </p>
          <p className={styles.sub}>
            קופה: {chips(evening.betting.pot ?? 0)} 🪙 · הביטו בטלוויזיה!
          </p>
        </div>
      )}

      {evening.phase === 'results' && evening.result && (
        <div className={styles.center}>
          {evening.result.refunded ? (
            <p className={styles.big}>המשחק בוטל, ההימור הוחזר</p>
          ) : me.id in evening.result.bets ? (
            <>
              <p className={styles.big} data-sign={evening.result.net[me.id] >= 0 ? 'up' : 'down'}>
                {signed(evening.result.net[me.id])} 🪙
              </p>
              <p className={styles.sub}>
                הימרת {chips(evening.result.bets[me.id])}, קיבלת{' '}
                {chips(evening.result.payouts[me.id])}
              </p>
            </>
          ) : (
            <p className={styles.big}>לא הימרת — בלי רווח ובלי הפסד</p>
          )}
          {evening.result.potWinnerId === me.id && (
            <p className={styles.crown}>👑 זכית בקופה — תבחר/י את המשחק הבא!</p>
          )}
        </div>
      )}

      {evening.phase === 'wheel' && evening.wheel?.current && (
        <div className={styles.center}>
          {evening.wheel.current.playerId === me.id ? (
            evening.wheel.current.status === 'waiting' ? (
              <>
                <p className={styles.big}>פשטת רגל 😬 אבל יש גלגל!</p>
                <Button
                  variant="success"
                  size="xl"
                  fullWidth
                  onClick={() => {
                    triggerSuccessHaptic();
                    onSpin();
                  }}
                >
                  🎡 סובב את הגלגל!
                </Button>
              </>
            ) : (
              <p className={styles.big}>
                {evening.wheel.current.chips
                  ? `🎉 זכית ב-${evening.wheel.current.chips}!`
                  : 'כלום הפעם 😬'}
              </p>
            )
          ) : (
            <p className={styles.sub}>
              {nameOf(evening.wheel.current.playerId)} מסובב/ת את הגלגל...
            </p>
          )}
        </div>
      )}

      {evening.phase === 'finished' && (
        <div className={styles.center}>
          <p className={styles.big}>
            מקום{' '}
            {Object.values(evening.wallets).filter((w) => w > (evening.wallets[me.id] ?? 0))
              .length + 1}{' '}
            עם {chips(evening.wallets[me.id] ?? 0)} 🪙
          </p>
        </div>
      )}
    </div>
  );
}

function ChoosingView({
  evening,
  meId,
  nameOf,
  onChoose,
}: {
  evening: PublicEveningState;
  meId: string;
  nameOf: (id: string | null) => string;
  onChoose: (gameId: string) => void;
}) {
  const choice = evening.choice!;
  if (choice.picked) {
    const game = choice.options.find((g) => g.id === choice.picked);
    return (
      <div className={styles.center}>
        <p className={styles.big}>
          {game?.emoji} {game?.name}
        </p>
        <p className={styles.sub}>{choice.pickedBy === 'wheel' ? 'הגלגל בחר' : 'נבחר!'}</p>
      </div>
    );
  }
  if (choice.chooserId !== meId) {
    return (
      <div className={styles.center}>
        <p className={styles.sub}>👑 {nameOf(choice.chooserId)} בוחר/ת את המשחק הבא...</p>
      </div>
    );
  }
  return (
    <div className={styles.center}>
      <p className={styles.big}>👑 בחר/י את המשחק הבא</p>
      <div className={styles.options}>
        {choice.options.map((g) => (
          <Button key={g.id} variant="primary" size="lg" fullWidth onClick={() => onChoose(g.id)}>
            {g.emoji} {g.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

function BettingView({
  roundId,
  wallet,
  lastAck,
  onBet,
}: {
  roundId: string;
  wallet: WalletStateMessage | null;
  lastAck: BetAckMessage | null;
  onBet: (roundId: string, amount: number, confirm: boolean) => void;
}) {
  const [amount, setAmount] = useState<number | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const min = wallet?.minBet ?? 0;
  const max = wallet?.maxBet ?? 0;
  const value = Math.min(max, Math.max(min, amount ?? wallet?.draft ?? min));

  useEffect(
    () => () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    },
    [],
  );

  if (!wallet) return <p className={styles.sub}>טוען ארנק...</p>;

  if (wallet.lockedBet !== null) {
    return (
      <div className={styles.center}>
        <p className={styles.big}>
          🔒 {wallet.lockedBet > 0 ? `ננעל: ${chips(wallet.lockedBet)} 🪙` : 'לא מהמר הפעם'}
        </p>
        <p className={styles.sub}>ממתינים לשאר השחקנים...</p>
      </div>
    );
  }

  if (max === 0) {
    return (
      <div className={styles.center}>
        <p className={styles.big}>אין צ׳יפים להימור</p>
        <p className={styles.sub}>משחקים בחינם — בהצלחה!</p>
      </div>
    );
  }

  const update = (next: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(next)));
    setAmount(clamped);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => onBet(roundId, clamped, false), 250);
  };

  const rejected = lastAck && !lastAck.ok && lastAck.roundId === roundId ? lastAck : null;

  return (
    <div className={styles.betting}>
      <div className={styles.betAmount} data-testid="phone-bet-amount">
        {chips(value)} 🪙
      </div>
      <input
        type="range"
        className={styles.slider}
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => update(Number(e.target.value))}
        aria-label="סכום ההימור"
      />
      <div className={styles.limits}>
        <span>מינ׳ {chips(min)}</span>
        <span>
          תקרה {chips(max)}
          {max === wallet.betBase ? ' (All-in)' : ''}
        </span>
      </div>
      <div className={styles.quick}>
        <Button variant="ghost" size="sm" onClick={() => update(max * 0.25)}>
          25%
        </Button>
        <Button variant="ghost" size="sm" onClick={() => update(max * 0.5)}>
          50%
        </Button>
        <Button variant="ghost" size="sm" onClick={() => update(max)}>
          מקסימום
        </Button>
      </div>
      {rejected && (
        <p className={styles.error} role="alert">
          {ACK_REASONS[rejected.reason ?? ''] ?? 'ההימור נדחה'}
        </p>
      )}
      <Button
        variant="success"
        size="xl"
        fullWidth
        onClick={() => {
          if (draftTimer.current) clearTimeout(draftTimer.current);
          triggerSuccessHaptic();
          onBet(roundId, value, true);
        }}
      >
        🔒 נעל הימור
      </Button>
      <Button variant="ghost" size="md" fullWidth onClick={() => onBet(roundId, 0, true)}>
        לא מהמר הפעם
      </Button>
    </div>
  );
}
