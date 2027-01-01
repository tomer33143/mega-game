'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { HILO_BUY_IN_SECONDS, HILO_FLIP_SECONDS } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import type { HiloDir, PrivateHiloState, PublicHiloState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import { LockedBet } from '../PhonePlate';
import { fmt, HouseBet, useDeadline, type SendAction } from './HouseBet';
import styles from './HiloPhone.module.css';

const SHARES: Array<[string, number]> = [
  ['0', 0],
  ['רבע', 0.25],
  ['חצי', 0.5],
  ['הכול', 1],
];

/**
 * גבוה או נמוך on the phone: how much to bring in, and then for every card two big arrows,
 * how many chips to put on it, and one button that locks both.
 */
export function HiloPhone({
  view,
  me,
  meId,
  balance,
  onAction,
}: {
  view: PublicHiloState;
  me: PrivateHiloState | null;
  meId: string;
  balance: number;
  onAction: SendAction;
}) {
  const { stage, open } = view;
  const now = useHostClock(view.now, true, 100);
  const deadline = useDeadline(view.stageEndsAt - view.now, stage);
  const seat = view.seats[meId];
  const result = view.results?.[meId];
  // The TV turns the card first.
  const shown = stage === 'reveal' && now >= view.stageStartedAt + (HILO_FLIP_SECONDS + 0.4) * 1000;
  useEffect(() => {
    if (!shown || !result) return;
    if (result.right) {
      triggerSuccessHaptic();
      soundManager.effect(result.delta > 0 ? 'coins' : 'correct');
    } else vibrate([90, 50, 90]);
    // Once per card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (stage === 'buyin') {
    if (seat)
      return (
        <div className={styles.root}>
          <LockedBet amount={seat.buyIn}>
            <p className={styles.sub}>אלה הצ׳יפים שלך לכל המשחק. מחכים לשאר...</p>
          </LockedBet>
        </div>
      );
    if (!view.eligible.includes(meId)) return <Say big="👀 צופים הפעם" sub="אין לך צ׳יפים" />;
    if (view.skipped.includes(meId))
      return (
        <Say big="לא נכנסת הפעם" sub="אפשר עוד להתחרט, עד שכולם בוחרים">
          <button
            type="button"
            className={styles.plain}
            onClick={() =>
              onAction({
                type: 'buy',
                amount: Math.max(me?.min ?? 10, Math.floor((me?.max ?? 0) / 2)),
              })
            }
          >
            להיכנס עם {fmt(Math.max(me?.min ?? 10, Math.floor((me?.max ?? 0) / 2)))}
          </button>
        </Say>
      );
    return (
      <div className={styles.root}>
        <p className={styles.sub}>כמה להכניס? פעם אחת, לכל ששת הקלפים</p>
        <HouseBet
          roundKey="hilo:buy"
          meId={meId}
          balance={balance}
          min={me?.min ?? 10}
          max={me?.max ?? balance}
          deadline={deadline}
          totalSeconds={HILO_BUY_IN_SECONDS}
          lockLabel="🎴 נכנסים!"
          skipLabel="לא נכנס/ת הפעם"
          onBet={(amount, done) => onAction({ type: 'buy', amount }, done)}
          onSkip={() => onAction({ type: 'skip' })}
        />
      </div>
    );
  }

  if (!seat) return <Say big="👀 צופים" sub="לא נכנסת למשחק הזה" />;

  if (stage === 'over') {
    const net = seat.chips - seat.buyIn;
    return (
      <Say
        big={net > 0 ? '🏆 יצאת ברווח!' : net < 0 ? 'הבית ניצח הפעם' : 'יצאת באפס'}
        sub={`נכנסת עם ${fmt(seat.buyIn)}, יצאת עם ${fmt(seat.chips)}`}
      >
        <p className={styles.net} data-up={net > 0 ? '' : undefined}>
          {ltr(net > 0 ? `+${fmt(net)}` : net < 0 ? `−${fmt(-net)}` : '0')} 🪙
        </p>
      </Say>
    );
  }

  if (stage === 'deal')
    return <Say big="🎴 הקלפים יורדים" sub={`יש לך ${fmt(seat.chips)} צ׳יפים`} />;

  if (stage === 'reveal') {
    if (!shown || !result)
      return result ? (
        <Say big="עיניים לטלוויזיה!" sub="הקלף מתהפך..." />
      ) : (
        <Out seat={seat} strikes={view.strikes} />
      );
    return (
      <Say
        big={
          result.right
            ? result.delta > 0
              ? 'צדקת!'
              : 'צדקת! (בלי הימור)'
            : result.dir === null
              ? 'לא ענית בזמן'
              : 'טעות'
        }
        sub={`יש לך ${fmt(seat.chips)} צ׳יפים`}
      >
        <p className={styles.net} data-up={result.right ? '' : undefined}>
          {ltr(
            result.delta > 0
              ? `+${fmt(result.delta)}`
              : result.delta < 0
                ? `−${fmt(-result.delta)}`
                : '0',
          )}{' '}
          🪙
        </p>
        <Strikes n={seat.strikes} of={view.strikes} />
        {seat.out === 'strikes' && (
          <p className={styles.sub}>זו הפסילה השנייה. הצ׳יפים שנשארו שלך, ומכאן צופים</p>
        )}
        {seat.out === 'cap' && <p className={styles.sub}>🧢 הגעת לתקרת הזכייה! הכול שמור</p>}
      </Say>
    );
  }

  if (seat.out) return <Out seat={seat} strikes={view.strikes} />;
  const locked = me?.open === open ? me.guess : null;
  if (stage === 'lock' || locked || view.ready.includes(meId))
    return (
      <Say
        big={
          locked ? (
            <span data-dir={locked.dir} className={styles.locked}>
              {locked.dir === 'up' ? '▲ גבוה' : '▼ נמוך'}
            </span>
          ) : (
            'עיניים לטלוויזיה!'
          )
        }
        sub={
          locked
            ? locked.bet
              ? `${fmt(locked.bet)} צ׳יפים על הקלף הזה`
              : 'רק ניחוש, בלי צ׳יפים'
            : 'הקלף מתהפך...'
        }
      >
        {stage === 'guess' && <p className={styles.sub}>🔒 נעול. מחכים לשאר...</p>}
      </Say>
    );
  return (
    <Guess
      key={open}
      view={view}
      chips={seat.chips}
      strikesLeft={seat.strikes}
      cap={me?.cap ?? null}
      left={(view.stageEndsAt - now) / 1000}
      onAction={onAction}
    />
  );
}

function Guess({
  view,
  chips,
  strikesLeft,
  cap,
  left,
  onAction,
}: {
  view: PublicHiloState;
  chips: number;
  strikesLeft: number;
  cap: number | null;
  left: number;
  onAction: SendAction;
}) {
  const [dir, setDir] = useState<HiloDir | null>(null);
  const [bet, setBet] = useState(() => Math.floor(chips / 4));
  const [sent, setSent] = useState(false);
  const card = view.cards[view.open - 1];
  useEffect(() => vibrate(40), []);
  const lock = () => {
    if (!dir || sent) return;
    setSent(true);
    soundManager.effect('lock');
    vibrate(35);
    onAction({ type: 'guess', open: view.open, dir, amount: bet }, (r) => {
      if (!r.ok) setSent(false);
    });
  };
  // Chose but did not lock: it goes in with the last second and not to the bin.
  const auto = useRef(false);
  useEffect(() => {
    if (left > 0.8 || auto.current || !dir) return;
    auto.current = true;
    lock();
  });
  const step = chips >= 400 ? 10 : chips >= 100 ? 5 : 1;
  const room = cap === null ? null : Math.max(0, cap - chips);
  return (
    <div className={styles.guess}>
      <div className={styles.card}>
        {card && <PlayingCard card={card} size="lg" />}
        <Strikes n={strikesLeft} of={view.strikes} />
        <span className={styles.time} data-late={left <= 5 ? '' : undefined}>
          {Math.max(0, Math.ceil(left))}
        </span>
      </div>
      <div className={styles.dirs}>
        {(['up', 'down'] as const).map((d) => (
          <button
            key={d}
            type="button"
            data-dir={d}
            data-on={dir === d ? '' : undefined}
            aria-pressed={dir === d}
            onClick={() => {
              setDir(d);
              vibrate(20);
              soundManager.effect('pop');
            }}
          >
            <i>{d === 'up' ? '▲' : '▼'}</i>
            <span>
              {d === 'up' ? 'גבוה' : 'נמוך'}
              <small>{d === 'up' ? 'אס הכי גבוה' : '2 הכי נמוך'}</small>
            </span>
          </button>
        ))}
      </div>
      <div className={styles.bet}>
        <p>
          על הקלף: <b>{fmt(bet)}</b> מתוך {fmt(chips)}
        </p>
        <input
          type="range"
          min={0}
          max={chips}
          step={step}
          value={bet}
          aria-label="כמה צ׳יפים על הקלף"
          style={{ ['--p' as string]: `${chips ? (bet / chips) * 100 : 0}%` }}
          onChange={(e) => {
            const v = Number(e.target.value);
            // The last step may be short: the end of the slider is always everything.
            setBet(v + step > chips ? chips : v);
          }}
        />
        <div className={styles.shares}>
          {SHARES.map(([label, share]) => {
            const value = Math.floor(chips * share);
            return (
              <button
                key={label}
                type="button"
                data-on={bet === value ? '' : undefined}
                onClick={() => {
                  setBet(value);
                  vibrate(10);
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        <button type="button" className={styles.lock} disabled={!dir || sent} onClick={lock}>
          {sent
            ? 'נועלים...'
            : !dir
              ? 'קודם: גבוה או נמוך?'
              : bet
                ? `🔒 נעילה, ${fmt(bet)} על ${dir === 'up' ? 'גבוה' : 'נמוך'}`
                : `🔒 רק ניחוש: ${dir === 'up' ? 'גבוה' : 'נמוך'}`}
        </button>
        <small>
          {room !== null && bet > room
            ? `עד תקרת הזכייה חסרים לך רק ${fmt(room)}`
            : bet === 0
              ? 'גם בלי צ׳יפים, טעות היא פסילה'
              : card?.[0] === 'A'
                ? 'אס הוא הכי גבוה, אין קלף מעליו'
                : card?.[0] === '2'
                  ? '2 הוא הכי נמוך, אין קלף מתחתיו'
                  : 'אותו קלף = הפסד'}
        </small>
      </div>
    </div>
  );
}

function Out({ seat, strikes }: { seat: PublicHiloState['seats'][string]; strikes: number }) {
  return (
    <Say
      big={
        seat.out === 'cap'
          ? '🧢 הגעת לתקרה!'
          : seat.out === 'broke'
            ? 'נגמרו הצ׳יפים על השולחן'
            : `${strikes} פסילות`
      }
      sub={seat.chips > 0 ? `${fmt(seat.chips)} צ׳יפים שמורים לך עד הסוף` : 'צופים עד סוף המשחק'}
    />
  );
}

const Strikes = ({ n, of }: { n: number; of: number }) => (
  <span className={styles.strikes} aria-label={`${n} פסילות מתוך ${of}`}>
    {Array.from({ length: of }, (_, i) => (
      <i key={i} data-on={i < n ? '' : undefined}>
        ✕
      </i>
    ))}
  </span>
);

function Say({
  big,
  sub,
  children,
}: {
  big: React.ReactNode;
  sub: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.say}>
      <h2>{big}</h2>
      {children}
      <p className={styles.sub}>{sub}</p>
    </div>
  );
}
