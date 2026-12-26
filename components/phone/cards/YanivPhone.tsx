'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CardHand } from '@/components/cards/CardHand';
import { NewCards, useNewCards } from '@/components/cards/NewCards';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { YANIV_SLAM_SECONDS, YANIV_TURN_SECONDS } from '@/lib/economy/config';
import { handValue, readGroup } from '@/lib/games/yaniv/module';
import { PrivateYanivState, PublicPlayer, PublicYanivState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import styles from './CardsPhone.module.css';

/**
 * Stage 8, "יניב" on the phone: my hand (pick the cards to throw), my hand's value big in
 * the corner, the group on the pile (its two ends can be taken), and after a legal pick
 * the buttons "take from the stock / take this card". "יניב!" burns gold at 7 or less.
 * A drawn card that fits pops up "הדבק קלף!" for a few seconds.
 */
export function YanivPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicYanivState;
  me: PrivateYanivState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const seat = view.seats.find((s) => s.id === meId);
  const myTurn = !!me?.myTurn;
  const slamOpen = !!me?.slamCard && !!view.slam && view.slam.by === meId;
  const now = useHostClock(view.now, myTurn || slamOpen, 200);
  const turnLeft = myTurn && view.turnEndsAt ? Math.max(0, view.turnEndsAt - now) : 0;
  const slamLeft = slamOpen && view.slam ? Math.max(0, view.slam.until - now) : 0;

  const [sel, setSel] = useState<string[]>([]);
  const handKey = (me?.hand ?? []).join(',');
  useEffect(() => setSel([]), [handKey, myTurn]);
  useEffect(() => {
    if (!myTurn) return;
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
  }, [myTurn]);
  useEffect(() => {
    if (!slamOpen) return;
    vibrate([60, 40, 60]);
    soundManager.effect('shimmer');
  }, [slamOpen]);

  const got = useNewCards(me?.hand, view.round);
  const fromPile = view.last?.by === meId && !!view.last.took;

  const group = useMemo(() => (sel.length ? readGroup(sel) : null), [sel]);
  const toggle = (c: string) => {
    if (!myTurn) return;
    vibrate(8);
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  };
  const throwAndTake = (take: 'stock' | 'first' | 'last') => {
    if (!group) return;
    soundManager.effect('card');
    onAction({ type: 'play', cards: sel, take });
    setSel([]);
  };
  const yaniv = () => {
    triggerSuccessHaptic();
    soundManager.effect('yaniv');
    onAction({ type: 'yaniv' });
  };
  const slam = () => {
    vibrate(40);
    soundManager.effect('slam');
    onAction({ type: 'slam' });
  };

  const top = view.top;
  const ends = top ? [...new Set([top.cards[0], top.cards[top.cards.length - 1]])] : [];
  const value = me?.value ?? 0;

  // Not at the table (or out): a short status.
  if (!seat || seat.out || !me) {
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>{seat?.out ? '💥 עברת את ה-100' : '👀 צופים'}</p>
        <p className={styles.small}>
          {seat?.out ? 'יצאת מהמשחק. ממשיכים לצפות בטלוויזיה.' : 'השולחן מלא. הביטו בטלוויזיה.'}
        </p>
        <Scores view={view} meId={meId} name={name} />
      </div>
    );
  }

  const r = view.reveal;
  if (view.stage === 'reveal' && r) {
    const mine = r.added[meId] ?? 0;
    const reset = r.resets[meId];
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>
          {r.caller === meId
            ? r.assaf.length
              ? '😱 אסאף!'
              : '🏆 יניב!'
            : r.assaf.includes(meId)
              ? '🎯 אסאף!'
              : `${name(r.caller)}: יניב!`}
        </p>
        <p className={styles.status} data-kind={mine ? 'bad' : 'good'}>
          {mine ? `+${mine} נקודות` : 'בלי נקודות בסיבוב הזה'}
        </p>
        {reset && (
          <p className={styles.resetBig}>
            <b>{reset === 'fifty' ? '🎉 התאפסת!' : '🎉 ירדת ל-50!'}</b>
            {reset === 'fifty' ? 'בדיוק 50 נקודות, חוזרים ל-0' : 'בדיוק 100 נקודות, חוזרים ל-50'}
          </p>
        )}
        {r.out.includes(meId) && (
          <p className={styles.status} data-kind="bad">
            💥 יצאת מהמשחק
          </p>
        )}
        <Scores view={view} meId={meId} name={name} />
      </div>
    );
  }
  if (view.stage === 'over') {
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>
          {view.winner === meId ? '🏆 ניצחת!' : `🏆 ${name(view.winner)}`}
        </p>
        <Scores view={view} meId={meId} name={name} />
      </div>
    );
  }

  const canThrow = myTurn && !!group;
  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        <span className={styles.corner} data-hot={value <= view.callMax ? '' : undefined}>
          סכום: {value}
          <small>ניקוד {seat.score}/100</small>
        </span>
        <p className={styles.status}>
          {view.stage === 'intro'
            ? '🃏 מחלקים 5 קלפים...'
            : myTurn
              ? group
                ? `זורקים ${group.kind === 'run' ? 'רצף' : group.kind === 'set' ? 'קבוצה' : 'קלף'} (${handValue(sel)}). מאיפה לוקחים?`
                : 'תורך: בחר/י קלף, זוג או רצף'
              : `תורו/ה של ${name(view.turn)}`}
        </p>
        {myTurn && (
          <div className={styles.timer}>
            <i style={{ width: `${(turnLeft / (YANIV_TURN_SECONDS * 1000)) * 100}%` }} />
          </div>
        )}
      </div>

      <div className={styles.table}>
        <div className={styles.pileCol}>
          <PlayingCard card={null} size="sm" />
          <span className={styles.count}>{view.stock}</span>
        </div>
        <div className={styles.pileCol}>
          <div className={styles.group}>
            {top?.cards.map((c, i) => (
              <span
                key={c}
                data-end={i === 0 || i === top.cards.length - 1 ? '' : undefined}
                style={{ display: 'inline-block' }}
              >
                <PlayingCard card={c} size="sm" />
              </span>
            ))}
          </div>
          <span className={styles.tableLabel}>
            {top?.by ? `${name(top.by)} זרק/ה` : 'הקלף הפתוח'}
          </span>
        </div>
      </div>

      <div className={styles.handArea}>
        <CardHand
          cards={me.hand ?? []}
          selected={sel}
          onTap={toggle}
          fresh={got.cards}
          color={myColor}
          disabled={!myTurn}
        />
      </div>
      {!slamOpen && <NewCards {...got} from={fromPile ? 'מהערימה' : 'מהקופה'} />}

      <div className={styles.actions}>
        {myTurn && (
          <>
            <button
              type="button"
              className={styles.btn}
              data-c="grey"
              disabled={!canThrow || !view.stock}
              onClick={() => throwAndTake('stock')}
            >
              🂠 זרוק וקח מהקופה
            </button>
            {ends.map((c, i) => (
              <button
                key={c}
                type="button"
                className={styles.btn}
                data-c="green"
                disabled={!canThrow}
                onClick={() => throwAndTake(i === 0 ? 'first' : 'last')}
              >
                זרוק וקח <PlayingCard card={c} size="sm" style={{ ['--w' as string]: '26px' }} />
              </button>
            ))}
            <button
              type="button"
              className={`${styles.btn} ${styles.yaniv}`}
              data-fire={me.canYaniv ? '' : undefined}
              disabled={!me.canYaniv}
              onClick={yaniv}
            >
              {me.canYaniv ? '🔥 יניב!' : `יניב! (עד ${view.callMax})`}
            </button>
          </>
        )}
        {!myTurn && view.last && (
          <p className={styles.hint}>
            {name(view.last.by)} זרק/ה {view.last.cards.length} ולקח/ה{' '}
            {view.last.took ? 'מהערימה' : 'מהקופה'}
          </p>
        )}
      </div>

      {slamOpen && me.slamCard && (
        <div className={styles.slam}>
          <span className={styles.status}>הקלף שמשכת מתאים!</span>
          <PlayingCard card={me.slamCard} size="md" />
          <button type="button" className={styles.slamBtn} onClick={slam}>
            ⚡ הדבק קלף!
          </button>
          <div className={styles.timer}>
            <i style={{ width: `${(slamLeft / (YANIV_SLAM_SECONDS * 1000)) * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}

function Scores({
  view,
  meId,
  name,
}: {
  view: PublicYanivState;
  meId: string;
  name: (id: string) => string;
}) {
  const rows = [...view.seats].sort((a, b) => Number(a.out) - Number(b.out) || a.score - b.score);
  return (
    <div className={styles.revealList}>
      {rows.map((s) => (
        <div key={s.id} data-me={s.id === meId ? '' : undefined}>
          <span>
            {s.out ? '💥 ' : ''}
            {name(s.id)}
          </span>
          <b>{s.score}</b>
        </div>
      ))}
    </div>
  );
}
