'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { basicStrategy } from '@/lib/games/blackjack/bot';
import { cardPoints, legalMoves } from '@/lib/games/blackjack/rules';
import {
  BlackjackHandView,
  BlackjackResult,
  PrivateBlackjackState,
  PublicBlackjackState,
} from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import { fmt, HouseBet, useDeadline, type SendAction } from './HouseBet';
import { LockedBet } from '../PhonePlate';
import styles from './BlackjackPhone.module.css';

const MOVE_TEXT = { hit: 'קלף', stand: 'לעמוד', double: 'להכפיל', split: 'לפצל' } as const;
export const RESULT_TEXT: Record<BlackjackResult, string> = {
  blackjack: 'בלאק ג׳ק!',
  win: 'ניצחון',
  push: 'תיקו',
  lose: 'הפסד',
  bust: 'נשרפת',
};

const totalText = (h: { total: number; soft: boolean; natural: boolean }) =>
  h.natural ? 'BJ' : h.soft ? `${h.total - 10}/${h.total}` : String(h.total);

/**
 * Blackjack on the phone (stage 4): the chip tower to bet, then your cards with
 * four big buttons (קלף, עומד, הכפל, פצל). Swipe right on the cards for another
 * card, left to stand. A decision not made in 15 seconds stands.
 */
export function BlackjackPhone({
  view,
  me,
  meId,
  balance,
  onAction,
}: {
  view: PublicBlackjackState;
  me: PrivateBlackjackState | null;
  meId: string;
  balance: number;
  onAction: SendAction;
}) {
  const key = `${view.hand}:${view.stage}`;
  const deadline = useDeadline(view.remainingMs, key);
  const seat = view.seats[meId];
  const myBet = view.bets[meId] ?? (me?.hand === view.hand ? me.bet : null);
  const skipped = view.skipped.includes(meId);
  const eligible = view.eligible.includes(meId);
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);

  // Decision clock (anchored when the seat's decision changes).
  const decisionKey = seat
    ? `${view.hand}:${view.stage}:${seat.active}:${seat.hands.map((h) => h.cards.length).join()}`
    : '';
  const decisionAt = useRef<{ key: string; endsAt: number | null }>({ key: '', endsAt: null });
  if (decisionAt.current.key !== decisionKey) {
    decisionAt.current = {
      key: decisionKey,
      endsAt: seat?.decisionMs != null ? Date.now() + seat.decisionMs : null,
    };
  }
  const decisionLeft =
    decisionAt.current.endsAt === null ? null : Math.max(0, decisionAt.current.endsAt - Date.now());

  const active: BlackjackHandView | null =
    seat && view.stage === 'playing' && !seat.hands[seat.active]?.done
      ? seat.hands[seat.active]
      : null;
  const moves = active
    ? legalMoves(active, seat!.hands.length, seat!.hands.length > 1, balance)
    : { hit: false, stand: false, double: false, split: false };
  // For whoever does not know the chart: what the odds say about this hand.
  const [tip, setTip] = useState(false);
  const up = view.dealer[0];
  const advice = active && up ? basicStrategy(active.cards, cardPoints(up), moves) : null;
  const [sent, setSent] = useState('');
  const act = (type: 'hit' | 'stand' | 'double' | 'split') => {
    if (!active || sent === decisionKey + type) return;
    if (!moves[type]) {
      soundManager.play('error');
      return;
    }
    setSent(decisionKey + type);
    vibrate(type === 'stand' ? 25 : 12);
    soundManager.effect(type === 'stand' ? 'knock' : 'card');
    onAction({ type, hand: view.hand }, (r) => {
      if (!r.ok) setSent('');
    });
  };

  // Swipe on the cards: right = hit, left = stand.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(0);

  // Result haptics.
  const res = view.results[meId];
  useEffect(() => {
    if (view.stage !== 'settle' || !res) return;
    if (res.returned > res.staked) triggerSuccessHaptic();
    else if (res.returned < res.staked) vibrate([80, 50, 80]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const head = (
    <div className={styles.head}>
      <span>
        🃏 יד {view.hand}/{view.hands}
      </span>
      {active && advice && (
        <button
          type="button"
          className={styles.tip}
          data-on={tip ? '' : undefined}
          onClick={() => {
            setTip(!tip);
            vibrate(8);
          }}
        >
          {tip ? `💡 כדאי: ${MOVE_TEXT[advice]}` : '💡 מה כדאי?'}
        </button>
      )}
      {decisionLeft !== null && active && (
        <span className={styles.clock} data-low={decisionLeft < 5000 ? '' : undefined}>
          {Math.ceil(decisionLeft / 1000)}
        </span>
      )}
    </div>
  );

  if (!eligible) {
    return (
      <div className={styles.root}>
        {head}
        <div className={styles.center}>
          <p className={styles.big}>👀 צופים הפעם</p>
          <p className={styles.sub}>אין לך צ׳יפים ביד הזו.</p>
        </div>
      </div>
    );
  }

  if (view.stage === 'betting' && myBet === null) {
    if (skipped)
      return (
        <div className={styles.root}>
          {head}
          <div className={styles.center}>
            <p className={styles.big}>מדלג/ת היד</p>
            <p className={styles.sub}>נתראה ביד הבאה 🃏</p>
          </div>
        </div>
      );
    return (
      <div className={styles.root}>
        {head}
        <HouseBet
          roundKey={`bj:${view.hand}`}
          meId={meId}
          balance={balance}
          min={me?.min ?? 10}
          max={me?.max ?? balance}
          deadline={deadline}
          totalSeconds={(view.stageDurationMs ?? 15000) / 1000}
          lockLabel="🃏 חלק לי!"
          onBet={(amount, done) => onAction({ type: 'bet', hand: view.hand, amount }, done)}
          onSkip={() => onAction({ type: 'skip', hand: view.hand })}
        />
      </div>
    );
  }

  const dealer = (
    <div className={styles.dealer}>
      <span className={styles.label}>הדילר</span>
      <div className={styles.cards} data-small="" dir="ltr">
        {view.dealer.map((c, i) => (
          <PlayingCard key={i} card={c} size="sm" />
        ))}
      </div>
      {view.dealerTotal !== null && (
        <span className={styles.total}>{view.dealerBlackjack ? 'BJ' : view.dealerTotal}</span>
      )}
    </div>
  );

  if (!seat) {
    return (
      <div className={styles.root}>
        {head}
        {view.dealer.length > 0 && dealer}
        <div className={styles.center}>
          {myBet !== null ? (
            <LockedBet amount={myBet}>
              <p className={styles.sub}>מחכים לשאר...</p>
            </LockedBet>
          ) : (
            <p className={styles.sub}>לא שיחקת ביד הזו</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root} data-stage={view.stage}>
      {head}
      <div className={styles.table}>
        {dealer}
        <div
          className={styles.mine}
          style={{ transform: `translateX(${drag}px) rotate(${drag / 30}deg)` }}
          onPointerDown={(e) => {
            if (!active) return;
            swipe.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            if (!swipe.current) return;
            setDrag(Math.max(-90, Math.min(90, e.clientX - swipe.current.x)));
          }}
          onPointerUp={(e) => {
            if (!swipe.current) return;
            const dx = e.clientX - swipe.current.x;
            swipe.current = null;
            setDrag(0);
            if (dx > 60) act('hit');
            else if (dx < -60) act('stand');
          }}
          onPointerCancel={() => {
            swipe.current = null;
            setDrag(0);
          }}
        >
          {seat.hands.map((h, i) => (
            <div
              key={i}
              className={styles.hand}
              data-active={
                view.stage === 'playing' && i === seat.active && !h.done ? '' : undefined
              }
              data-result={h.result ?? undefined}
            >
              <div className={styles.cards} dir="ltr">
                {h.cards.map((c, j) => (
                  <PlayingCard key={j} card={c} size={seat.hands.length > 1 ? 'sm' : 'md'} />
                ))}
              </div>
              <div className={styles.handInfo}>
                <span className={styles.total} data-bust={h.total > 21 ? '' : undefined}>
                  {totalText(h)}
                </span>
                <span className={styles.bet}>
                  {fmt(h.bet)} 🪙{h.doubled ? ' ×2' : ''}
                </span>
                {h.result && (
                  <span className={styles.result} data-r={h.result}>
                    {RESULT_TEXT[h.result]}
                    {h.returned ? ` +${fmt(h.returned)}` : ''}
                  </span>
                )}
              </div>
            </div>
          ))}
          {active && !tip && <p className={styles.swipeHint}>החלקה ימינה לקלף, שמאלה לעמוד</p>}
        </div>
      </div>

      {view.stage === 'playing' && active ? (
        <div className={styles.buttons}>
          <button type="button" data-kind="hit" disabled={!moves.hit} onClick={() => act('hit')}>
            <b>קלף</b>
            <small>HIT</small>
          </button>
          <button type="button" data-kind="stand" onClick={() => act('stand')}>
            <b>עומד</b>
            <small>STAND</small>
          </button>
          <button
            type="button"
            data-kind="double"
            disabled={!moves.double}
            onClick={() => act('double')}
          >
            <b>הכפל</b>
            <small>DOUBLE</small>
          </button>
          <button
            type="button"
            data-kind="split"
            disabled={!moves.split}
            onClick={() => act('split')}
          >
            <b>פצל</b>
            <small>SPLIT</small>
          </button>
        </div>
      ) : (
        <p className={styles.status}>
          {view.stage === 'dealing'
            ? 'מחלקים קלפים...'
            : view.stage === 'playing'
              ? 'סיימת, מחכים לשאר...'
              : view.stage === 'dealer'
                ? 'תור הדילר...'
                : res
                  ? res.returned > res.staked
                    ? `🎉 +${fmt(res.returned - res.staked)} 🪙`
                    : res.returned === res.staked
                      ? 'קיבלת את ההימור בחזרה'
                      : `הפסדת ${fmt(res.staked - res.returned)} 🪙`
                  : ''}
        </p>
      )}
    </div>
  );
}
