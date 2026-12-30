'use client';

import { inkOf } from '@/lib/avatar';
import React, { useEffect, useMemo } from 'react';
import { useHostClock } from '@/components/ui/useHostClock';
import { CHEAT_CALL_SECONDS, CHEAT_TURN_SECONDS } from '@/lib/economy/config';
import { rankName, rankOf } from '@/lib/games/cards/deck';
import { PublicCheatState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { CardBacks, CardTable, Flight, SeatTimer, TvCard, seatPos, tableStyles } from './CardTable';
import styles from './CardStages.module.css';

const PILE = { x: 44, y: 50 };
const STOCK = { x: 58, y: 50 };

/**
 * Stage 8, "צ'יט" on the TV: the pile and the stock with live counts, cards flying face
 * down onto the pile, and a big bubble with the declaration. On "צ'יט!" the table freezes
 * under a red light, the checked cards turn over slowly to a heartbeat, and the whole
 * pile flies to whoever takes it. A draw from the stock is shown on the seat.
 */
export function CheatStage({ view, players }: { view: PublicCheatState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const color = (id: string | null | undefined) => (id ? (byId.get(id)?.color ?? '#ccc') : '#ccc');
  const live = view.stage === 'turn';
  const now = useHostClock(view.now, live, 200);
  const n = view.seats.length;
  const posOf = (id: string) =>
    seatPos(
      view.seats.findIndex((s) => s.id === id),
      n,
    );
  const c = view.call;
  const last = view.plays[view.plays.length - 1] ?? null;

  useEffect(() => {
    tableMusic.setFlavor('tavern');
    tableMusic.setMood(view.stage === 'reveal' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  const playKey = last ? `${last.by}:${last.at}` : '';
  useEffect(() => {
    if (playKey) soundManager.effect('slam');
  }, [playKey]);
  const drawKey = view.lastDraw ? `${view.lastDraw.by}:${view.lastDraw.at}` : '';
  useEffect(() => {
    if (drawKey) soundManager.effect('card');
  }, [drawKey]);
  const callKey = c ? `${c.by}:${c.at}` : '';
  useEffect(() => {
    if (!c) return;
    soundManager.effect('cheat');
    const ts = [450, 900].map((d) => window.setTimeout(() => soundManager.effect('heartbeat'), d));
    ts.push(window.setTimeout(() => soundManager.effect(c.lied ? 'cheer' : 'lose'), 1500));
    return () => ts.forEach((t) => clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callKey]);
  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('jackpot');
  }, [view.stage]);

  const flights = useMemo<Flight[]>(() => {
    const out: Flight[] = [];
    if (c && view.stage === 'reveal')
      out.push({
        key: `c${callKey}`,
        from: PILE,
        to: posOf(c.taker),
        cards: Array(Math.min(6, c.pile)).fill(null),
        delayMs: 1800,
        slow: true,
      });
    else if (last && view.stage === 'turn' && now - last.at < 1500)
      out.push({
        key: `p${playKey}`,
        from: posOf(last.by),
        to: PILE,
        cards: Array(last.count).fill(null),
      });
    if (view.lastDraw && now - view.lastDraw.at < 1500)
      out.push({
        key: `d${drawKey}`,
        from: STOCK,
        to: posOf(view.lastDraw.by),
        cards: [null],
        slow: true,
      });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callKey, playKey, drawKey, view.stage]);

  const banner = (() => {
    if (view.stage === 'intro')
      return <span>🤥 צ׳יט: מניחים הפוך, מצהירים, ומי שלא מאמין/ה צועק/ת צ׳יט!</span>;
    if (view.stage === 'over')
      return <span className={styles.gold}>🏆 {name(view.winner)} נפטר/ה מכל הקלפים!</span>;
    if (c)
      return (
        <span className={c.lied ? styles.green : styles.red} key={callKey}>
          🚨 {name(c.by)}: צ׳יט! ·{' '}
          {c.lied
            ? `${name(c.target)} שיקר/ה ולוקח/ת ${c.pile} קלפים`
            : `${name(c.target)} אמר/ה אמת! ${name(c.by)} לוקח/ת ${c.pile} קלפים`}
        </span>
      );
    if (view.lastCard && view.turn)
      return (
        <span key={playKey}>
          {name(view.lastCard)} הניח/ה את הקלף האחרון!{' '}
          <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b>: מאמין/ה, או{' '}
          <b className={styles.red}>צ׳יט!</b>
        </span>
      );
    if (view.turn && last && last.by !== view.turn)
      return (
        <span key={playKey}>
          תורו/ה של <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b> · רק הוא/היא
          יכול/ה לקרוא <b className={styles.red}>צ׳יט!</b> על {name(last.by)}
        </span>
      );
    if (view.turn)
      return (
        <span>
          תורו/ה של <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b>
          {view.current
            ? ` · ${rankName(view.allowed[0])} או ${rankName(view.allowed[1])}`
            : ' · ערימה חדשה'}
        </span>
      );
    return null;
  })();

  const turnLeft = view.turnEndsAt
    ? (view.turnEndsAt - now) / ((view.lastCard ? CHEAT_CALL_SECONDS : CHEAT_TURN_SECONDS) * 1000)
    : 0;
  const reveal = view.stage === 'reveal' && !!c;

  return (
    <CardTable
      players={players}
      banner={banner}
      flights={flights}
      tint="#5c1d2a"
      overlay={reveal ? <div className={styles.redSpot} /> : null}
      seats={view.seats.map((s) => ({
        id: s.id,
        mark:
          view.stage === 'over'
            ? s.id === view.winner
              ? 'gold'
              : null
            : reveal
              ? s.id === c!.taker
                ? 'bad'
                : null
              : view.turn === s.id
                ? 'turn'
                : null,
        extra: (
          <>
            <CardBacks n={s.cards} max={12} race />
            {view.lastDraw?.by === s.id && now - view.lastDraw.at < 3000 && (
              <span className={styles.drawTag} key={drawKey}>
                📥 משך/ה מהקופה
              </span>
            )}
            {view.turn === s.id && view.stage === 'turn' && <SeatTimer left={turnLeft} />}
          </>
        ),
      }))}
    >
      <div className={tableStyles.pile}>
        <span className={tableStyles.pileStack}>
          {view.pile > 0 ? (
            Array.from({ length: Math.min(5, view.pile) }, (_, i) => (
              <span
                key={i}
                style={{ transform: `rotate(${((i * 37) % 24) - 12}deg)`, display: 'inline-block' }}
              >
                <TvCard card={null} w={5} />
              </span>
            ))
          ) : (
            <i className={styles.emptySlot} />
          )}
        </span>
        <span className={tableStyles.label}>ערימה {view.pile}</span>
      </div>

      {reveal ? (
        <div className={tableStyles.pile}>
          <span className={styles.callCards}>
            {c!.cards.map((x, i) => (
              <span
                key={x}
                className={styles.callCard}
                data-lie={rankOf(x) !== c!.rank ? '' : undefined}
                style={{ animationDelay: `${i * 0.25}s` }}
              >
                <TvCard card={x} w={5.6} />
              </span>
            ))}
          </span>
          <span className={tableStyles.bubble}>
            הוצהר: {c!.cards.length} × {rankName(c!.rank)}
          </span>
        </div>
      ) : last ? (
        <span className={`${tableStyles.bubble} ${styles.declare}`} key={playKey}>
          {name(last.by)} הצהיר/ה: {last.count} × {rankName(last.rank)}
        </span>
      ) : (
        <span className={tableStyles.label}>ערימה חדשה: מצהירים כל ערך</span>
      )}

      <div className={tableStyles.pile}>
        <span className={tableStyles.pileStack}>
          <TvCard card={null} w={4.2} />
          <TvCard card={null} w={4.2} />
        </span>
        <span className={tableStyles.label}>קופה {view.stock}</span>
      </div>
    </CardTable>
  );
}
