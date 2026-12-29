'use client';

import React, { useEffect, useState } from 'react';
import { CardHand } from '@/components/cards/CardHand';
import { NewCards, useNewCards } from '@/components/cards/NewCards';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { CHEAT_CALL_SECONDS, CHEAT_TURN_SECONDS } from '@/lib/economy/config';
import { rankName } from '@/lib/games/cards/deck';
import { PrivateCheatState, PublicCheatState, PublicPlayer } from '@/lib/protocol';
import { ltr } from '@/lib/ltr';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './CardsPhone.module.css';

/** "2 × 8" for a play or a declaration. */
export const playText = (count: number, rank: number) =>
  ltr(`${count}\u00a0×\u00a0${rankName(rank)}`);

/**
 * Stage 8, "צ'יט" on the phone. On my turn: step 1 pick 1–4 cards from the hand
 * (grouped by rank when it gets big), step 2 a declaration panel with only the legal
 * ranks (one below and one above, or any on a fresh pile). Or draw from the stock.
 * Stage 10: the big red "צ'יט!" shows only on my turn, on the play right before me.
 */
export function CheatPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicCheatState;
  me: PrivateCheatState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const myTurn = !!me?.myTurn;
  const canCall = !!me?.canCall;
  const now = useHostClock(view.now, myTurn, 150);
  const lastCard = view.lastCard;
  const left =
    myTurn && view.turnEndsAt
      ? Math.max(0, view.turnEndsAt - now) /
        ((lastCard ? CHEAT_CALL_SECONDS : CHEAT_TURN_SECONDS) * 1000)
      : 0;

  const [sel, setSel] = useState<string[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const handKey = (me?.hand ?? []).join(',');
  useEffect(() => {
    setSel([]);
    setStep(1);
  }, [handKey, myTurn]);
  useEffect(() => {
    if (!myTurn) return;
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
  }, [myTurn]);

  const got = useNewCards(me?.hand, view.stage === 'intro');

  const lastPlay = view.plays[view.plays.length - 1] ?? null;

  if (!me) {
    return (
      <div className={styles.root}>
        <p className={styles.big}>👀 צופים</p>
        <p className={styles.small}>השולחן מלא. הביטו בטלוויזיה.</p>
      </div>
    );
  }
  if (view.stage === 'over') {
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>
          {view.winner === meId ? '🏆 נפטרת מכל הקלפים!' : `🏆 ${name(view.winner)}`}
        </p>
        <p className={styles.small}>נשארו לך {me.hand?.length ?? 0} קלפים</p>
      </div>
    );
  }

  const toggle = (c: string) => {
    if (!myTurn || step !== 1) return;
    vibrate(8);
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length >= 4 ? s : [...s, c]));
  };
  const declare = (rank: number) => {
    soundManager.effect('slam');
    vibrate(30);
    onAction({ type: 'play', cards: sel, rank });
  };
  const call = () => {
    triggerSuccessHaptic();
    soundManager.effect('cheat');
    onAction({ type: 'call' });
  };

  const c = view.call;
  const status =
    view.stage === 'intro'
      ? '🃏 מחלקים 8 קלפים...'
      : view.stage === 'reveal' && c
        ? c.taker === meId
          ? `😬 לקחת ${c.pile} קלפים`
          : c.lied
            ? `🚨 ${name(c.target)} שיקר/ה! לוקח/ת ${c.pile} קלפים`
            : `✅ ${name(c.target)} אמר/ה אמת. ${name(c.by)} לוקח/ת את הערימה`
        : myTurn && lastCard
          ? `${name(lastCard)} הניח/ה את הקלף האחרון! מאמין/ה או צ׳יט?`
          : myTurn
            ? step === 1
              ? canCall
                ? 'לא מאמין/ה? צ׳יט! או בחר/י 1–4 קלפים'
                : 'תורך: בחר/י 1–4 קלפים להניח הפוכים'
              : `מה את/ה מצהיר/ה על ${sel.length} הקלפים?`
            : `תורו/ה של ${name(view.turn)}`;

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        <span className={styles.corner}>
          {me.hand?.length ?? 0}
          <small>קלפים</small>
        </span>
        <p
          className={styles.status}
          data-kind={view.stage === 'reveal' && c ? (c.taker === meId ? 'bad' : 'good') : undefined}
        >
          {status}
        </p>
        {myTurn && (
          <div className={styles.timer}>
            <i style={{ width: `${left * 100}%` }} />
          </div>
        )}
      </div>

      <div className={styles.table}>
        <div className={styles.pileCol}>
          <PlayingCard card={null} size="sm" />
          <span className={styles.count}>ערימה {view.pile}</span>
        </div>
        {view.stage === 'reveal' && c ? (
          <div className={styles.group}>
            {c.cards.map((x) => (
              <PlayingCard key={x} card={x} size="sm" />
            ))}
          </div>
        ) : lastPlay ? (
          <span className={styles.bubble}>
            {name(lastPlay.by)}: {playText(lastPlay.count, lastPlay.rank)}
          </span>
        ) : (
          <span className={styles.tableLabel}>ערימה חדשה: מצהירים מה שרוצים</span>
        )}
        <div className={styles.pileCol}>
          <PlayingCard card={null} size="sm" />
          <span className={styles.count}>קופה {view.stock}</span>
        </div>
      </div>

      <div className={styles.handArea}>
        <CardHand
          cards={me.hand ?? []}
          selected={sel}
          onTap={toggle}
          fresh={got.cards}
          color={myColor}
          disabled={!myTurn || !!lastCard || step !== 1}
        />
      </div>
      <NewCards {...got} from={got.cards.length === 1 && !c ? 'מהקופה' : 'מהערימה'} />

      <div className={styles.actions}>
        {canCall && (
          <button type="button" className={`${styles.btn} ${styles.callBtn}`} onClick={call}>
            🚨 צ׳יט!
          </button>
        )}
        {myTurn && lastCard && (
          <button
            type="button"
            className={styles.btn}
            data-c="grey"
            onClick={() => onAction({ type: 'pass' })}
          >
            🏳 מאמין/ה, ניצחת
          </button>
        )}
        {myTurn && !lastCard && step === 1 && (
          <>
            <button
              type="button"
              className={styles.btn}
              data-c="green"
              disabled={!sel.length}
              onClick={() => setStep(2)}
            >
              הנח {sel.length || ''} ➜ הצהרה
            </button>
            <button
              type="button"
              className={styles.btn}
              data-c="grey"
              disabled={!view.stock}
              onClick={() => {
                soundManager.effect('card');
                onAction({ type: 'draw' });
              }}
            >
              📥 משוך מהקופה
            </button>
          </>
        )}
        {myTurn && step === 2 && (
          <>
            <div className={styles.ranks} data-two={view.allowed.length === 2 ? '' : undefined}>
              {view.allowed.map((r) => (
                <button key={r} type="button" className={styles.rank} onClick={() => declare(r)}>
                  {view.allowed.length === 2 ? playText(sel.length, r) : rankName(r)}
                </button>
              ))}
            </div>
            <button type="button" className={styles.btn} data-c="grey" onClick={() => setStep(1)}>
              ← חזרה לקלפים
            </button>
          </>
        )}
      </div>
    </div>
  );
}
