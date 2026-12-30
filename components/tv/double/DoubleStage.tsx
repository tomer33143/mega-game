'use client';

import { GameProgress } from '@/components/tv/GameProgress';
import { inkOf } from '@/lib/avatar';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { DoubleCard } from '@/components/double/DoubleCard';
import { renderScale } from '@/components/ui/renderScale';
import { useHostClock } from '@/components/ui/useHostClock';
import { DOUBLE_DECKS, potPerPlayer } from '@/lib/economy/config';
import { deckSize } from '@/lib/games/double/deck';
import type { DoubleDeck, PublicDoubleState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './DoubleStage.module.css';

/**
 * Stage 19, "סמל כפול" on the TV: the middle card as big as the screen, and everyone on both
 * sides with their points and a small copy of their card. A taken card shows the symbol
 * that did it, then flies to its new owner.
 */
export function DoubleStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicDoubleState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const { stage, round, order, symbols, center } = view;
  const now = useHostClock(view.now, stage !== 'over', 100);

  useEffect(() => {
    tableMusic.setFlavor('arcade');
    tableMusic.setMood('lounge');
  }, []);
  useEffect(() => {
    tableMusic.setHeat(view.tiebreak ? 3 : view.left <= 6 ? 2 : 1);
  }, [view.left, view.tiebreak]);
  useEffect(() => () => tableMusic.stop(), []);

  const taken = stage === 'taken';
  const last = view.last;
  const by = taken ? (last?.by ?? null) : null;
  useEffect(() => {
    if (stage === 'play') soundManager.effect('card');
    if (stage === 'over') soundManager.effect('tada');
  }, [stage, round]);
  useEffect(() => {
    if (!taken) return;
    soundManager.effect(by ? 'correct' : 'knock');
    const t = by ? setTimeout(() => soundManager.effect('grab'), 900) : undefined;
    return () => clearTimeout(t);
  }, [taken, by, round]);
  // How long the card lay open before it was taken.
  const [quick, setQuick] = useState<number | null>(null);
  useEffect(() => {
    setQuick(
      by && Math.abs(Date.now() - view.now) < 1500
        ? Math.max(0.1, (Date.now() - view.openAt) / 1000)
        : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [by, round]);
  const lockedNow = view.playerIds.filter((id) => (view.locked[id] ?? 0) > now).length;
  const lockedWas = useRef(0);
  useEffect(() => {
    if (lockedNow > lockedWas.current) soundManager.effect('buzz');
    lockedWas.current = lockedNow;
  }, [lockedNow]);
  const count = Math.min(3, Math.max(1, Math.ceil((view.stageEndsAt - now) / 1000)));
  useEffect(() => {
    if (stage === 'count') soundManager.effect('count');
  }, [stage, count]);

  // --- the card flies to its new owner ---------------------------------------------------
  const seats = useRef(new Map<string, HTMLElement>());
  const middle = useRef<HTMLDivElement>(null);
  const [fly, setFly] = useState<{ x: number; y: number; k: number } | null>(null);
  useLayoutEffect(() => {
    const to = by ? seats.current.get(by) : null;
    const from = middle.current;
    if (!to || !from) {
      setFly(null);
      return;
    }
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const s = renderScale(from);
    setFly({
      x: (b.left + b.width / 2 - a.left - a.width / 2) / s,
      y: (b.top + b.height / 2 - a.top - a.height / 2) / s,
      k: b.width / a.width,
    });
  }, [by, round]);

  if (stage === 'setup') return <Setup view={view} now={now} onHostAction={onHostAction} />;

  const best = Math.max(...Object.values(view.scores));
  const over = stage === 'over';
  const half = Math.ceil(view.playerIds.length / 2);
  const winners = view.playerIds.filter((id) => view.scores[id] === best);
  const seat = (id: string) => {
    const p = byId.get(id);
    const lock = Math.ceil(((view.locked[id] ?? 0) - now) / 1000);
    return (
      <li
        key={id}
        style={{ ['--c' as string]: p?.color }}
        data-got={by === id ? '' : undefined}
        data-win={over && best > 0 && view.scores[id] === best ? '' : undefined}
        data-off={
          (p && !p.connected) || (view.tiebreak && !view.tiebreak.includes(id) && !over)
            ? ''
            : undefined
        }
      >
        <span
          className={styles.small}
          ref={(el) => {
            if (el) seats.current.set(id, el);
            else seats.current.delete(id);
          }}
        >
          <DoubleCard
            order={order}
            symbols={symbols}
            card={view.hands[id]}
            mark={by === id ? last!.symbol : null}
          />
          {lock > 0 && !over && <b className={styles.lock}>{lock}</b>}
        </span>
        <span className={styles.who}>
          <Avatar value={p?.avatar} color={p?.color} />
          <span className={styles.name} dir="auto">
            {p?.name}
          </span>
          {!over && best > 0 && winners.length === 1 && winners[0] === id && <span>👑</span>}
        </span>
        <b className={styles.score} key={`s${view.scores[id]}`}>
          {view.scores[id]}
        </b>
      </li>
    );
  };

  return (
    <div className={styles.stage} data-many={view.playerIds.length > 6 ? '' : undefined}>
      <ul className={styles.seats}>{view.playerIds.slice(0, half).map(seat)}</ul>
      <div className={styles.middle}>
        <div className={styles.table} ref={middle}>
          {over ? (
            <div className={styles.end}>
              <span>🏆</span>
              <h2>
                {winners.map((id, i) => (
                  <React.Fragment key={id}>
                    {i > 0 && ' ו-'}
                    <bdi>{byId.get(id)?.name}</bdi>
                  </React.Fragment>
                ))}
              </h2>
              <p>עם {best} קלפים</p>
            </div>
          ) : center !== null ? (
            <div
              key={`${round}`}
              className={styles.center}
              data-fly={taken && fly ? '' : undefined}
              data-gone={taken && !by ? '' : undefined}
              style={
                fly
                  ? {
                      ['--fx' as string]: `${fly.x}px`,
                      ['--fy' as string]: `${fly.y}px`,
                      ['--fk' as string]: fly.k,
                    }
                  : undefined
              }
            >
              <DoubleCard
                order={order}
                symbols={symbols}
                card={center}
                mark={by ? last!.symbol : null}
              />
            </div>
          ) : (
            <div className={styles.back}>
              <b key={count}>{count}</b>
            </div>
          )}
        </div>
        {!over && !view.tiebreak && <GameProgress done={round} of={round + view.left} />}
        <p className={styles.line}>
          {taken ? (
            by ? (
              <b style={{ color: inkOf(byId.get(by)?.color) }}>
                <bdi>{byId.get(by)?.name}</bdi> לקח/ה!
                {quick !== null && <> תוך {quick.toFixed(1)} שנ׳</>}
              </b>
            ) : (
              'אף אחד לא מצא. קלף חדש!'
            )
          ) : over ? (
            'נגמרה החפיסה'
          ) : view.tiebreak ? (
            <b>⚖️ שוויון! קלף הכרעה אחד</b>
          ) : stage === 'count' ? (
            'מסתכלים על הקלף שבטלפון...'
          ) : view.left === 0 ? (
            'הקלף האחרון!'
          ) : (
            <>נשארו {view.left} קלפים</>
          )}
        </p>
      </div>
      <ul className={styles.seats}>{view.playerIds.slice(half).map(seat)}</ul>
    </div>
  );
}

const SAMPLE = Array.from({ length: 57 }, (_, i) => `MEM-${String(i * 2 + 1).padStart(3, '0')}`);

function Setup({
  view,
  now,
  onHostAction,
}: {
  view: PublicDoubleState;
  now: number;
  onHostAction?: (action: unknown) => void;
}) {
  const left = Math.max(0, Math.ceil((view.stageEndsAt - now) / 1000));
  return (
    <div className={styles.setup}>
      <h2>איזו חפיסה?</h2>
      <div className={styles.decks}>
        {(['full', 'short'] as DoubleDeck[]).map((deck) => {
          const d = DOUBLE_DECKS[deck];
          return (
            <button
              key={deck}
              type="button"
              autoFocus={deck === 'full'}
              onClick={() => {
                soundManager.effect('pop');
                onHostAction?.({ type: 'deck', deck });
              }}
            >
              <span className={styles.sample}>
                <DoubleCard order={d.order} symbols={SAMPLE} card={9} />
              </span>
              <b>{deck === 'full' ? 'מלאה' : 'קצרה'}</b>
              <span>
                {deckSize(d.order)} קלפים, {d.order + 1} סמלים בקלף
              </span>
              <em>בערך {d.minutes} דקות</em>
              <small>פרס: {potPerPlayer(d.minutes)} לכל משתתף/ת</small>
            </button>
          );
        })}
      </div>
      <p>בלי בחירה מתחילים בחפיסה המלאה בעוד {left} שניות</p>
    </div>
  );
}
