'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect, useMemo } from 'react';
import { quadOf } from '@/lib/games/queen/module';
import { PublicPlayer, PublicQueenState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { CardBacks, CardTable, Flight, TvCard, seatPos, tableStyles } from './CardTable';
import styles from './CardStages.module.css';

/**
 * Stage 8, "מלכה שחורה" on the TV: a ring of players and a flowing arrow from the passer
 * to the receiver. The offered cards lie face down in the middle with lit tags (קלף 1,
 * 2, 3; the third locks in). The taken card flies across. At the end every hand turns
 * over, the quad glows gold, and the black queen rises at the loser's seat in a
 * violet-black blast.
 */
export function QueenStage({ view, players }: { view: PublicQueenState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const color = (id: string | null | undefined) => (id ? (byId.get(id)?.color ?? '#ccc') : '#ccc');
  const n = view.seats.length;
  const posOf = (id: string | null) =>
    id
      ? seatPos(
          view.seats.findIndex((s) => s.id === id),
          n,
        )
      : { x: 50, y: 50 };
  const res = view.result;

  useEffect(() => {
    tableMusic.setFlavor('tavern');
    tableMusic.setMood(view.stage === 'over' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  useEffect(() => {
    if (view.offered) soundManager.effect(view.forced ? 'lock' : 'card');
  }, [view.offered, view.forced]);
  const passKey = view.lastPass ? `${view.lastPass.from}:${view.lastPass.at}` : '';
  useEffect(() => {
    if (passKey) soundManager.effect('whoosh');
  }, [passKey]);
  useEffect(() => {
    if (view.stage !== 'over' || !res) return;
    soundManager.effect('reveal');
    const t = window.setTimeout(() => soundManager.effect('queen'), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.stage]);

  const flights = useMemo<Flight[]>(() => {
    const p = view.lastPass;
    if (!p || view.stage === 'intro') return [];
    return [{ key: passKey, from: posOf(p.from), to: posOf(p.to), cards: [null], slow: true }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passKey]);

  // The arrow: a gentle curve through the middle from the passer to the receiver.
  const a = posOf(view.from);
  const b = posOf(view.to);
  const showArrow = !!view.from && !!view.to && view.stage !== 'over' && view.stage !== 'intro';

  const banner = (() => {
    if (view.stage === 'intro') return <span>👸 מלכה שחורה: אוספים רביעייה, ונפטרים מהמלכה!</span>;
    if (view.stage === 'over' && res)
      return (
        <span className={styles.purple} key="o">
          🖤 המלכה השחורה אצל {name(res.loser)}
          {res.winner ? ` · ${name(res.winner)} השלים/ה רביעייה!` : ''}
        </span>
      );
    if (view.stage === 'take')
      return (
        <span>
          <b style={{ color: inkOf(color(view.to)) }}>{name(view.to)}</b>:{' '}
          {view.offered === 1 ? 'לקחת את קלף 1, או לבקש עוד?' : `קלף 1 או קלף 2?`}
        </span>
      );
    if (view.stage === 'offer')
      return view.forced ? (
        <span className={styles.red} key="f">
          🔒 {name(view.to)} ביקש/ה קלף 3, וחייב/ת לקחת אותו
        </span>
      ) : (
        <span>
          <b style={{ color: inkOf(color(view.from)) }}>{name(view.from)}</b>
          {view.offered ? ` מציע/ה קלף ${view.offered + 1}` : ' בוחר/ת קלף להעביר'} ל-
          <b style={{ color: inkOf(color(view.to)) }}>{name(view.to)}</b>
        </span>
      );
    if (view.stage === 'pass' && view.lastPass)
      return (
        <span key={passKey}>
          {name(view.lastPass.to)} לקח/ה את קלף {view.lastPass.pick}
        </span>
      );
    return null;
  })();

  const over = view.stage === 'over' && !!res;
  return (
    <CardTable
      players={players}
      banner={banner}
      spot={over}
      flights={flights}
      tint="#3b1d5c"
      overlay={
        showArrow && (
          <svg
            className={styles.arrow}
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            <defs>
              <marker
                id="qArrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10z" fill="#ffd23f" />
              </marker>
            </defs>
            <path
              d={`M ${scale(a.x)} ${scale(a.y)} Q 50 50 ${scale(b.x)} ${scale(b.y)}`}
              vectorEffect="non-scaling-stroke"
              markerEnd="url(#qArrow)"
            />
          </svg>
        )
      }
      seats={view.seats.map((s) => {
        const hand = over ? res!.hands[s.id] : null;
        return {
          id: s.id,
          mark: over
            ? s.id === res!.loser
              ? 'queen'
              : s.id === res!.winner
                ? 'gold'
                : null
            : s.id === view.from || s.id === view.to
              ? 'turn'
              : null,
          extra: hand ? (
            <span className={styles.queenHand} data-quad={quadOf(hand) !== null ? '' : undefined}>
              {hand.map((c) => (
                <TvCard key={c} card={c} w={1.9} />
              ))}
            </span>
          ) : (
            <CardBacks n={s.cards} />
          ),
        };
      })}
    >
      {over ? (
        <div className={styles.queenReveal}>
          <TvCard card="Bs" w={9} />
          <span className={tableStyles.bubble}>{name(res!.loser)} נשאר/ה עם המלכה השחורה</span>
        </div>
      ) : (
        <div className={styles.offers}>
          {Array.from(
            {
              length:
                view.stage === 'pass' && view.lastPass
                  ? view.lastPass.offered
                  : view.offered + (view.forced ? 1 : 0),
            },
            (_, i) => {
              const lock = view.forced && i === 2;
              const taken = view.stage === 'pass' && view.lastPass?.pick === i + 1;
              return (
                <div
                  key={i}
                  className={styles.offer}
                  data-locked={lock || (taken && i === 2) ? '' : undefined}
                  data-taken={taken ? '' : undefined}
                  data-dim={
                    (view.forced && !lock) || (view.stage === 'pass' && !taken) ? '' : undefined
                  }
                >
                  <span className={styles.offerTag}>
                    {lock ? '🔒 ' : taken ? '✓ ' : ''}קלף {i + 1}
                  </span>
                  <TvCard card={null} w={6} />
                </div>
              );
            },
          )}
          {view.offered === 0 && !view.forced && view.stage !== 'pass' && (
            <span className={tableStyles.label}>
              {view.passes} העברות · מי שמשלים/ה רביעייה ומעביר/ה את החמישי מנצח/ת
            </span>
          )}
        </div>
      )}
    </CardTable>
  );
}

/** Pull a seat point a little toward the middle so the arrow starts at the seat's edge. */
const scale = (v: number) => 50 + (v - 50) * 0.78;
