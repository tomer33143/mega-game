'use client';

import React, { useEffect, useState } from 'react';
import { CardHand } from '@/components/cards/CardHand';
import { NewCards, useNewCards } from '@/components/cards/NewCards';
import { PlayingCard } from '@/components/poker/PlayingCard';
import { useHostClock } from '@/components/ui/useHostClock';
import { QUEEN_OFFER_SECONDS, QUEEN_TAKE_SECONDS } from '@/lib/economy/config';
import { PrivateQueenState, PublicPlayer, PublicQueenState } from '@/lib/protocol';
import { soundManager, vibrate } from '@/lib/sound';
import styles from './CardsPhone.module.css';

/**
 * Stage 8, "מלכה שחורה" on the phone. The passer picks a card to offer (it is tagged
 * #1, then #2, #3 if the receiver asks for more). The receiver sees the offered cards
 * face down with fixed tags, "קח" under each, and "לא סומך/ת – בקש עוד קלף" up to the
 * third, which then must be taken (its tag locks in).
 */
export function QueenPhone({
  meId,
  view,
  me,
  players,
  onAction,
}: {
  meId: string;
  view: PublicQueenState;
  me: PrivateQueenState | null;
  players: PublicPlayer[];
  onAction: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const myColor = byId.get(meId)?.color ?? '#22e3ff';
  const active = !!me && (me.mustOffer || me.mayTake);
  const now = useHostClock(view.now, active, 200);
  const left = active && view.stageEndsAt ? Math.max(0, view.stageEndsAt - now) : 0;
  const total = (me?.mustOffer ? QUEEN_OFFER_SECONDS : QUEEN_TAKE_SECONDS) * 1000;

  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [view.offered, view.stage, view.passes]);
  useEffect(() => {
    if (!active) return;
    vibrate([30, 40, 30]);
    soundManager.effect('turn');
  }, [active, view.offered]);
  useEffect(() => {
    if (me?.received) soundManager.effect('card');
  }, [me?.received, view.passes]);

  const got = useNewCards(me?.hand, view.stage === 'intro');
  const tags: Record<string, string> = {};
  (me?.myOffer ?? []).forEach((c, i) => (tags[c] = `קלף ${i + 1}`));

  if (!me) {
    return (
      <div className={styles.root}>
        <p className={styles.big}>👀 צופים</p>
        <p className={styles.small}>השולחן מלא. הביטו בטלוויזיה.</p>
      </div>
    );
  }

  const res = view.result;
  if (view.stage === 'over' && res) {
    const lost = res.loser === meId;
    return (
      <div className={styles.root} style={{ ['--me' as string]: myColor }}>
        <p className={styles.big}>
          {lost ? '🖤 המלכה השחורה אצלך' : res.winner === meId ? '🏆 רביעייה! ניצחת' : '😮‍💨 ניצלת'}
        </p>
        <p className={styles.status} data-kind={lost ? 'bad' : 'good'}>
          {res.winner ? `${name(res.winner)} השלים/ה רביעייה` : 'המשחק נעצר'} · המלכה אצל{' '}
          {name(res.loser)}
        </p>
        <div className={styles.handArea}>
          <CardHand cards={me.hand ?? []} color={myColor} disabled />
        </div>
      </div>
    );
  }

  const offer = () => {
    if (!sel) return;
    soundManager.effect('card');
    onAction({ type: 'offer', card: sel });
    setSel(null);
  };
  const take = (pick: number) => {
    vibrate(30);
    soundManager.effect('lock');
    onAction({ type: 'take', pick });
  };
  const more = () => {
    vibrate(15);
    onAction({ type: 'more' });
  };

  const status =
    view.stage === 'intro'
      ? '🃏 מחלקים...'
      : me.mustOffer
        ? view.offered
          ? `${name(view.to)} לא סומך/ת: בחר/י קלף ${view.offered + 1}${view.offered === 2 ? ' (חובה לקחת אותו)' : ''}`
          : `בחר/י קלף להעביר ל-${name(view.to)}`
        : me.mayTake
          ? `${name(view.from)} מציע/ה לך ${view.offered === 1 ? 'קלף' : `${view.offered} קלפים`}`
          : view.stage === 'pass' && view.lastPass
            ? `${name(view.lastPass.from)} העביר/ה קלף ל-${name(view.lastPass.to)}`
            : `${name(view.from)} מעביר/ה ל-${name(view.to)}`;

  return (
    <div className={styles.root} data-play="" style={{ ['--me' as string]: myColor }}>
      <div className={styles.head}>
        <span className={styles.corner}>
          {me.hand?.length ?? 0}
          <small>קלפים</small>
        </span>
        <p className={styles.status}>{status}</p>
        {active && (
          <div className={styles.timer}>
            <i style={{ width: `${(left / total) * 100}%` }} />
          </div>
        )}
      </div>

      <div className={styles.table}>
        {me.mayTake ? (
          <div className={styles.offers}>
            {Array.from({ length: view.offered }, (_, i) => {
              return (
                <div key={i} className={styles.offer}>
                  <span className={styles.offerTag}>קלף {i + 1}</span>
                  <PlayingCard card={null} size="md" />
                  <button
                    type="button"
                    className={styles.btn}
                    data-c="green"
                    onClick={() => take(i + 1)}
                  >
                    קח
                  </button>
                </div>
              );
            })}
          </div>
        ) : view.offered > 0 ? (
          <div className={styles.offers}>
            {Array.from({ length: view.offered + (view.forced ? 1 : 0) }, (_, i) => {
              const lock = view.forced && i === 2;
              return (
                <div key={i} className={styles.offer} data-locked={lock ? '' : undefined}>
                  <span className={styles.offerTag}>
                    {lock ? '🔒 ' : ''}קלף {i + 1}
                  </span>
                  <PlayingCard card={null} size="sm" dim={view.forced && !lock} />
                </div>
              );
            })}
          </div>
        ) : (
          <span className={styles.tableLabel}>
            ➜ {name(view.from)} ← {name(view.to)}
          </span>
        )}
      </div>

      <div className={styles.handArea}>
        <CardHand
          cards={me.hand ?? []}
          selected={sel ? [sel] : []}
          onTap={(c) => {
            if (!me.mustOffer || tags[c]) return;
            vibrate(8);
            setSel((s) => (s === c ? null : c));
          }}
          fresh={me.received}
          tags={tags}
          color={myColor}
          disabled={!me.mustOffer}
        />
      </div>
      <NewCards {...got} from={`מ-${name(view.lastPass?.from)}`} />

      <div className={styles.actions}>
        {me.mustOffer && (
          <button
            type="button"
            className={styles.btn}
            data-c="purple"
            disabled={!sel}
            onClick={offer}
          >
            הצע כקלף {view.offered + 1}
          </button>
        )}
        {me.mayTake && view.offered < 3 && !view.forced && (
          <button type="button" className={styles.btn} data-c="grey" onClick={more}>
            {view.offered === 2 ? 'לא סומך/ת – קלף 3 (חובה לקחת)' : 'לא סומך/ת – בקש עוד קלף'}
          </button>
        )}
        {!active && <p className={styles.hint}>המטרה: רביעייה. ולהיפטר מהמלכה השחורה!</p>}
      </div>
    </div>
  );
}
