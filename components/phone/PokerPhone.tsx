'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { rebuyLimits } from '@/lib/games/poker/engine';
import { PrivatePokerState, PublicPlayer, PublicPokerState } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import { BetTower } from './BetTower';
import { HandRanks } from './HandRanks';
import styles from './PokerPhone.module.css';
import { PlayerTag } from '@/components/avatar';

const chips = (n: number) => n.toLocaleString('he-IL');

type Action =
  | { type: 'fold' | 'check' | 'call' | 'allin' | 'show' }
  | { type: 'raise'; amount: number }
  | { type: 'rebuy'; amount: number }
  | { type: 'sit_out' }
  | { type: 'pre'; pre: 'check_fold' | 'call_any' | null };

const ACTION_TEXT: Record<string, string> = {
  fold: 'פרש',
  check: 'צ׳ק',
  call: 'השווה',
  bet: 'הימר',
  raise: 'העלה',
  allin: 'ALL-IN',
  sb: 'בליינד קטן',
  bb: 'בליינד גדול',
};

/** Countdown from the last private update (the host sends the remaining time). */
function useCountdown(remainingMs: number | null, key: string): number | null {
  const [end, setEnd] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setEnd(remainingMs === null ? null : Date.now() + remainingMs);
    // Only when the turn itself changes, not on every update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (end === null) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [end]);
  return end === null ? null : Math.max(0, end - now);
}

/** Hole cards: face down; drag up (or hold) to peek. */
function HoleCards({ hole, handName }: { hole: string[]; handName: string | null }) {
  const [lift, setLift] = useState(0);
  const start = useRef<number | null>(null);
  const peeking = lift > 0.45;
  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    start.current = e.clientY;
    setLift(0.2);
  };
  const onMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    const next = Math.min(1, Math.max(0.2, (start.current - e.clientY) / 120 + 0.2));
    if (next > 0.45 && lift <= 0.45) vibrate(12);
    setLift(next);
  };
  const onUp = () => {
    start.current = null;
    setLift(0);
  };
  if (hole.length === 0) return null;
  return (
    <div className={styles.holeWrap}>
      <div
        className={styles.hole}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        role="button"
        aria-label="גררו למעלה כדי להציץ בקלפים"
      >
        {hole.map((c, i) => (
          <div
            key={c}
            className={styles.holeCard}
            style={{
              transform: `translateY(${-lift * 70}px) rotate(${(i ? 1 : -1) * (6 + lift * 6)}deg)`,
            }}
          >
            <PlayingCard card={peeking ? c : null} size="lg" />
          </div>
        ))}
      </div>
      <p className={styles.peekHint}>
        {peeking ? <strong className={styles.handName}>{handName}</strong> : '☝️ גררו למעלה להצצה'}
      </p>
    </div>
  );
}

/** Out of chips: bring more from the wallet, in from the next hand. */
function Rebuy({
  meId,
  wallet,
  id,
  onBuy,
  onSkip,
}: {
  meId: string;
  wallet: number;
  id: string;
  onBuy: (amount: number) => void;
  onSkip: () => void;
}) {
  const { min, max } = rebuyLimits(wallet);
  return (
    <div className={styles.raisePanel}>
      <p className={styles.title}>💸 נגמרו הצ׳יפים. להוסיף מהארנק?</p>
      <p className={styles.sub}>בארנק {chips(wallet)} 🪙. נכנסים שוב ביד הבאה</p>
      <BetTower
        roundId={id}
        wallet={{
          v: 1,
          type: 'WALLET_STATE',
          playerId: meId,
          balance: wallet,
          roundId: null,
          betBase: wallet,
          minBet: min,
          maxBet: max,
          lockedBet: null,
          draft: null,
          buyIn: null,
        }}
        deadline={null}
        totalSeconds={20}
        lastAck={null}
        isFinalGame={false}
        sendDrafts={false}
        tapBelowMax
        skip={{ label: 'לא תודה' }}
        labels={{ cap: 'מקסימום', lock: '✅ להוסיף', unit: 'מהארנק' }}
        quick={[...new Set([min, Math.round((min + max) / 2), max])].map((value) => ({
          label: chips(value),
          value,
        }))}
        onBet={(_, amount, confirm) => {
          if (!confirm) return;
          if (amount > 0) onBuy(amount);
          else onSkip();
        }}
      />
    </div>
  );
}

export function PokerPhone({
  meId,
  table,
  me,
  wallet,
  players,
  onAction,
}: {
  meId: string;
  /** Chips left outside the table: what a rebuy can take from. */
  wallet: number;
  table: PublicPokerState;
  me: PrivatePokerState | null;
  players: PublicPlayer[];
  onAction: (action: Action) => void;
}) {
  const [raising, setRaising] = useState(false);
  const [changedMind, setChangedMind] = useState(false);
  useEffect(() => {
    if (!me?.rebuy) setChangedMind(false);
    if (me?.rebuy === 'offer') vibrate([40, 60, 40]);
  }, [me?.rebuy]);
  const turnKey = `${table.handNo}:${table.street}:${table.event.seq}:${me?.myTurn}`;
  const msLeft = useCountdown(me?.myTurn ? me.turnRemainingMs : null, turnKey);
  const secondsLeft = msLeft === null ? null : Math.ceil(msLeft / 1000);
  const mySeat = table.seats.find((s) => s.id === meId) ?? null;
  const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name ?? '';

  // Your turn: chime and vibration; strong vibration with 5 s left.
  const wasMyTurn = useRef(false);
  useEffect(() => {
    if (me?.myTurn && !wasMyTurn.current) {
      soundManager.effect('turn');
      vibrate([60, 60, 120]);
    }
    if (!me?.myTurn) setRaising(false);
    wasMyTurn.current = !!me?.myTurn;
  }, [me?.myTurn]);
  const warned = useRef<string | null>(null);
  useEffect(() => {
    if (secondsLeft !== null && secondsLeft <= 5 && secondsLeft > 0 && warned.current !== turnKey) {
      warned.current = turnKey;
      vibrate([200, 80, 200, 80, 300]);
      soundManager.tick(1);
    }
  }, [secondsLeft, turnKey]);

  // --- not at the table: spectator view ---------------------------------------------
  if (!mySeat) {
    return (
      <div className={styles.root}>
        <p className={styles.title}>👀 צופים בפוקר</p>
        <Board table={table} />
        <ul className={styles.standings}>
          {[...table.seats]
            .sort((a, b) => b.stack + b.bet - (a.stack + a.bet))
            .map((s) => (
              <li key={s.id} data-folded={s.folded || s.out ? '' : undefined}>
                <span>
                  <PlayerTag player={players.find((p) => p.id === s.id)} fallback={nameOf(s.id)} />
                </span>
                <span>{chips(s.stack)} 🪙</span>
              </li>
            ))}
        </ul>
        <p className={styles.sub}>ההימור מהצד על מי שירוויח הכי הרבה פתוח בתחילת המשחק</p>
      </div>
    );
  }

  const legal = me?.legal ?? null;
  const toCall = legal?.callAmount ?? 0;
  const potRaise = (fraction: number) => {
    if (!legal) return 0;
    const potAfterCall = legal.pot + toCall;
    return legal.myBet + toCall + Math.round(potAfterCall * fraction);
  };
  const clampRaise = (v: number) =>
    legal ? Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, v)) : v;

  const rebuy = wallet > 0 ? (me?.rebuy ?? null) : null;
  const offering = rebuy === 'offer' || (rebuy === 'declined' && changedMind);
  const playing = !table.done && !mySeat.out;
  return (
    <div className={styles.root} data-raising={raising || offering ? '' : undefined}>
      <div className={styles.tableSide}>
        <div className={styles.header}>
          <span>
            יד {table.handNo}/{table.handsTotal}
          </span>
          <span>
            בליינדים {table.blinds.sb}/{table.blinds.bb}
          </span>
          <span className={styles.pot}>קופה {chips(table.pot)}</span>
        </div>

        <Board table={table} />

        <div className={styles.stackRow}>
          <span className={styles.stack}>{chips(me?.stack ?? mySeat.stack)} 🪙</span>
          {mySeat.bet > 0 && <span className={styles.myBet}>ברחוב: {chips(mySeat.bet)}</span>}
        </div>

        {playing && me && !mySeat.folded && <HoleCards hole={me.hole} handName={me.handName} />}
        {playing && !raising && <HandRanks />}
        {playing && mySeat.folded && mySeat.inHand && <p className={styles.sub}>פרשת מהיד הזאת</p>}
      </div>

      <div className={styles.controlSide}>
        {table.done ? (
          <p className={styles.title}>🏁 המושב נגמר! הצ׳יפים חוזרים לארנק</p>
        ) : offering ? (
          <Rebuy
            meId={meId}
            wallet={wallet}
            id={`rebuy:${table.handNo}`}
            onBuy={(amount) => onAction({ type: 'rebuy', amount })}
            onSkip={() => {
              setChangedMind(false);
              if (rebuy === 'offer') onAction({ type: 'sit_out' });
            }}
          />
        ) : rebuy === 'declined' ? (
          <>
            <p className={styles.title}>👀 צופים עד סוף המושב</p>
            <button type="button" className={styles.showBtn} onClick={() => setChangedMind(true)}>
              🪙 בעצם כן, להוסיף צ׳יפים
            </button>
          </>
        ) : mySeat.out ? (
          <p className={styles.title}>💸 נגמרו הצ׳יפים, צופים עד סוף המושב</p>
        ) : (
          <>
            {me?.canShow && (
              <button
                type="button"
                className={styles.showBtn}
                onClick={() => onAction({ type: 'show' })}
              >
                😎 להראות את הקלפים לכולם
              </button>
            )}

            {me?.myTurn && legal ? (
              raising && legal.canRaise ? (
                <div className={styles.raisePanel}>
                  <BetTower
                    roundId={`raise:${turnKey}`}
                    wallet={{
                      v: 1,
                      type: 'WALLET_STATE',
                      playerId: meId,
                      balance: me.stack,
                      roundId: null,
                      betBase: legal.maxRaiseTo,
                      minBet: legal.minRaiseTo,
                      maxBet: legal.maxRaiseTo,
                      lockedBet: null,
                      draft: null,
                      buyIn: null,
                    }}
                    deadline={msLeft === null ? null : Date.now() + msLeft}
                    totalSeconds={table.turnSeconds}
                    lastAck={null}
                    isFinalGame={false}
                    sendDrafts={false}
                    tapBelowMax
                    skip={null}
                    labels={{
                      cap: 'ALL-IN',
                      lock: legal.isOpening ? '✅ הימור' : '✅ העלאה',
                      unit: legal.isOpening ? 'הימור' : 'העלאה עד',
                    }}
                    quick={[
                      { label: '½ קופה', value: clampRaise(potRaise(0.5)) },
                      { label: 'קופה', value: clampRaise(potRaise(1)) },
                      { label: 'ALL-IN', value: legal.maxRaiseTo },
                    ]}
                    onBet={(_, amount, confirm) => {
                      if (!confirm) return;
                      onAction(
                        amount >= legal.maxRaiseTo ? { type: 'allin' } : { type: 'raise', amount },
                      );
                      setRaising(false);
                    }}
                  />
                  <button type="button" className={styles.back} onClick={() => setRaising(false)}>
                    ← חזרה
                  </button>
                </div>
              ) : (
                <div className={styles.turn}>
                  <div className={styles.timerBar}>
                    <div
                      className={styles.timerFill}
                      data-urgent={secondsLeft !== null && secondsLeft <= 5 ? '' : undefined}
                      style={{
                        width: `${msLeft === null ? 100 : (msLeft / (table.turnSeconds * 1000)) * 100}%`,
                      }}
                    />
                  </div>
                  <p className={styles.yourTurn}>
                    🫵 התור שלך! {secondsLeft !== null && <span>{secondsLeft}</span>}
                  </p>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.fold}
                      onClick={() => onAction({ type: 'fold' })}
                    >
                      פרישה
                    </button>
                    {legal.canCheck ? (
                      <button
                        type="button"
                        className={styles.check}
                        onClick={() => onAction({ type: 'check' })}
                      >
                        צ׳ק
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.call}
                        onClick={() => onAction({ type: 'call' })}
                      >
                        {toCall >= me.stack ? 'ALL-IN' : 'השוואה'} {chips(toCall)}
                      </button>
                    )}
                    {legal.canRaise && (
                      <button
                        type="button"
                        className={styles.raise}
                        onClick={() => {
                          vibrate(10);
                          setRaising(true);
                        }}
                      >
                        {legal.isOpening ? 'הימור ⬆️' : 'העלאה ⬆️'}
                      </button>
                    )}
                  </div>
                </div>
              )
            ) : (
              !mySeat.folded &&
              !mySeat.allIn &&
              table.step !== 'showdown' &&
              table.step !== 'done' && (
                <div className={styles.waiting}>
                  <p className={styles.sub}>
                    {table.toActId ? `⏳ ${nameOf(table.toActId)} חושב/ת...` : 'הדילר מחלק...'}
                  </p>
                  <div className={styles.pre}>
                    {(
                      [
                        ['check_fold', 'צ׳ק/פרישה'],
                        ['call_any', 'השווה הכול'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        data-on={me?.pre === key ? '' : undefined}
                        onClick={() => onAction({ type: 'pre', pre: me?.pre === key ? null : key })}
                      >
                        {me?.pre === key ? '☑' : '☐'} {label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
            {mySeat.allIn && !table.done && (
              <p className={styles.allIn}>🔥 ALL-IN! מחזיקים אצבעות</p>
            )}
          </>
        )}

        {table.step === 'showdown' && table.lastHand && (
          <HandSummary table={table} nameOf={nameOf} meId={meId} />
        )}
        {mySeat.lastAction && table.step === 'betting' && !me?.myTurn && (
          <p className={styles.lastAction}>הפעולה שלך: {ACTION_TEXT[mySeat.lastAction]}</p>
        )}
      </div>
    </div>
  );
}

function Board({ table }: { table: PublicPokerState }) {
  return (
    <div className={styles.board}>
      {Array.from({ length: 5 }, (_, i) => (
        <PlayingCard
          key={i}
          card={table.board[i] ?? null}
          size="sm"
          dim={!table.board[i]}
          style={table.board[i] ? undefined : { opacity: 0.18 }}
        />
      ))}
    </div>
  );
}

function HandSummary({
  table,
  nameOf,
  meId,
}: {
  table: PublicPokerState;
  nameOf: (id: string) => string;
  meId: string;
}) {
  const lh = table.lastHand!;
  const iWon = (lh.won[meId] ?? 0) > 0;
  return (
    <div className={styles.summary} data-won={iWon ? '' : undefined}>
      {lh.pots.map((p, i) => (
        <p key={i}>
          {i === 0 ? '🏆' : '➕ קופה צדדית:'} {p.winners.map(nameOf).join(' + ')} לוקח/ת{' '}
          {chips(p.amount)}
          {p.handName ? ` עם ${p.handName}` : ''}
        </p>
      ))}
    </div>
  );
}
