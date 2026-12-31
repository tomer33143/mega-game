'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CARD_LOOK } from '@/components/scratch/CardArt';
import { cardOf, SCRATCH_CARDS } from '@/lib/games/scratch/cards';
import { stepOn } from '@/lib/games/scratch/module';
import { ltr } from '@/lib/ltr';
import type { PrivateScratchState, PublicScratchState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import { fmt, type SendAction } from '../house/HouseBet';
import { ScratchTicket } from './ScratchTicket';
import styles from './ScratchPhone.module.css';

const ARROWS = [
  ['up', '▲', 'למעלה'],
  ['right', '▶', 'ימינה'],
  ['left', '◀', 'שמאלה'],
  ['down', '▼', 'למטה'],
] as const;

const signed = (n: number) => ltr(n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');

/**
 * כרטיסי גירוד on the phone: four arrows that move my face on the TV's wall of cards and a
 * button with the price on it; then the card itself, to scratch.
 */
export function ScratchPhone({
  view,
  me,
  meId,
  balance,
  onAction,
}: {
  view: PublicScratchState;
  me: PrivateScratchState | null;
  meId: string;
  balance: number;
  onAction: SendAction;
}) {
  const mine = view.players.find((p) => p.id === meId);
  const ticket = me?.ticket ?? null;
  // The arrow answers at once; what the TV says counts a moment later.
  const [guess, setGuess] = useState<number | null>(null);
  const [buying, setBuying] = useState(false);
  useEffect(() => {
    if (guess === null) return;
    const t = setTimeout(() => setGuess(null), 900);
    return () => clearTimeout(t);
  }, [guess, mine?.at]);
  useEffect(() => setBuying(false), [ticket?.no]);

  const prize = ticket?.prize ?? null;
  const cheered = useRef<number | null>(prize !== null ? ticket!.no : null);
  useEffect(() => {
    if (prize === null || !ticket || cheered.current === ticket.no) return;
    cheered.current = ticket.no;
    const { price } = cardOf(ticket.card);
    if (prize >= price * 4) soundManager.effect('jackpot');
    else if (prize > 0) soundManager.effect('coins');
    if (prize > 0) triggerSuccessHaptic();
    else vibrate(60);
  }, [prize, ticket]);

  if (!mine) return <Say big="👀 צופים" sub="הביטו בטלוויזיה" />;
  const net = mine.won - mine.spent;
  const buy = (at: number) => {
    const card = SCRATCH_CARDS[at];
    setBuying(true);
    vibrate(30);
    soundManager.effect('cashout');
    onAction({ type: 'buy', card: card.id }, (r) => {
      if (!r.ok) setBuying(false);
    });
  };

  if (ticket) {
    const card = cardOf(ticket.card);
    const last = ticket.tiles[ticket.opened[ticket.opened.length - 1]];
    const settled = ticket.opened.length >= ticket.picked.length;
    return (
      <div className={styles.hand}>
        <header>
          <b>{card.name}</b>
          <span>{fmt(card.price)} 🪙</span>
        </header>
        <ScratchTicket key={ticket.no} ticket={ticket} onAction={onAction} />
        <footer>
          {prize !== null ? (
            <>
              <p className={styles.prize} data-none={prize === 0 ? '' : undefined}>
                {prize > 0 ? `זכית ב-${fmt(prize)}!` : 'לא הפעם'}
              </p>
              {view.stage === 'open' && (
                <div className={styles.pair}>
                  <button
                    type="button"
                    className={styles.gold}
                    onClick={() => onAction({ type: 'back' })}
                  >
                    לחנות
                  </button>
                  <button
                    type="button"
                    disabled={buying || balance < card.price}
                    onClick={() => buy(SCRATCH_CARDS.indexOf(card))}
                  >
                    עוד כזה · {fmt(card.price)}
                  </button>
                </div>
              )}
            </>
          ) : ticket.card === 'climb' && last?.k === 'ledge' && settled ? (
            <button
              type="button"
              className={styles.gold}
              onClick={() => {
                vibrate(30);
                onAction({ type: 'take', no: ticket.no });
              }}
            >
              לקחת {fmt(last.v)} ולרדת
            </button>
          ) : card.choice ? (
            <small>נוגעים במקום שבוחרים, ומגרדים אותו</small>
          ) : (
            <button
              type="button"
              className={styles.quiet}
              onClick={() =>
                ticket.tiles.forEach((_, i) => {
                  if (!ticket.opened.includes(i)) onAction({ type: 'open', no: ticket.no, i });
                })
              }
            >
              לגלות הכול
            </button>
          )}
        </footer>
      </div>
    );
  }

  if (view.stage === 'closing')
    return (
      <Say big="החנות נסגרה" sub={mine.cards ? `סך הכול ${signed(net)}` : 'נתראה בפעם הבאה'} />
    );
  if (mine.done)
    return (
      <Say
        big="סיימת כאן"
        sub={
          mine.cards
            ? `${mine.cards === 1 ? 'כרטיס אחד' : `${mine.cards} כרטיסים`}, סך הכול ${signed(net)}`
            : 'לא קנית הפעם'
        }
      >
        <p className={styles.sub}>כשכולם מסיימים החנות נסגרת</p>
        <button type="button" className={styles.gold} onClick={() => onAction({ type: 'back' })}>
          רגע, עוד כרטיס
        </button>
      </Say>
    );

  const at = guess ?? mine.at;
  const card = SCRATCH_CARDS[at];
  const poor = balance < card.price;
  return (
    <div className={styles.shop}>
      <div
        className={styles.pick}
        style={{
          ['--a' as string]: CARD_LOOK[card.id].a,
          ['--b' as string]: CARD_LOOK[card.id].b,
        }}
      >
        <b>{card.name}</b>
        <p>{card.how}</p>
        <span>פרס ראשון {fmt(card.top)}</span>
      </div>
      <div className={styles.pad}>
        {ARROWS.map(([dir, sign, label]) => {
          const to = stepOn(at, dir);
          return (
            <button
              key={dir}
              type="button"
              data-dir={dir}
              aria-label={label}
              disabled={to === at}
              onClick={() => {
                setGuess(to);
                vibrate(12);
                onAction({ type: 'move', dir });
              }}
            >
              {sign}
            </button>
          );
        })}
        <i aria-hidden>📺</i>
      </div>
      <div className={styles.till}>
        <button
          type="button"
          className={styles.gold}
          disabled={poor || buying}
          onClick={() => buy(at)}
        >
          {buying ? (
            'קונים...'
          ) : poor ? (
            <>חסרים לך צ׳יפים · {fmt(card.price)} 🪙</>
          ) : (
            <>קנה · {fmt(card.price)} 🪙</>
          )}
        </button>
        <button type="button" className={styles.quiet} onClick={() => onAction({ type: 'done' })}>
          {mine.cards ? `סיימתי (${signed(net)})` : 'לא קונה הפעם'}
        </button>
      </div>
    </div>
  );
}

function Say({ big, sub, children }: { big: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className={styles.say}>
      <h2>{big}</h2>
      <p className={styles.sub}>{sub}</p>
      {children}
    </div>
  );
}
