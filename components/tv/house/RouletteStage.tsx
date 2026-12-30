'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import {
  colOf,
  fmtChips,
  lineSpots,
  numberBg,
  OUTSIDE_LABELS,
  rowOf,
} from '@/components/roulette/board';
import { betReturn, covered, pocketColor } from '@/lib/games/roulette/table';
import { PublicPlayer, PublicRouletteState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { RouletteWheel3D } from './RouletteWheel3D';
import styles from './RouletteStage.module.css';

const fmt = (n: number) => n.toLocaleString('he-IL');
const EVEN_MONEY = ['low', 'even', 'red', 'black', 'odd', 'high'];

interface Stack {
  id: string;
  color: string;
  amount: number;
}

/**
 * Roulette on the TV (stage 4): the 3D wheel on one side, the shared board on
 * the other with every player's chips in their colour. When the ball lands the
 * winning number explodes, losing chips are swept to the house, winning chips
 * fly to their owners, and a straight-up hit sets off the jackpot.
 */
export function RouletteStage({
  view,
  players,
  lowQuality,
}: {
  view: PublicRouletteState;
  players: PublicPlayer[];
  lowQuality?: boolean;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 100);
    return () => clearInterval(t);
  }, []);

  // Local clock for the stage (remainingMs is refreshed by the host every tick).
  const stageKey = `${view.round}:${view.stage}`;
  const anchor = useRef<{ key: string; endsAt: number }>({ key: '', endsAt: 0 });
  if (anchor.current.key !== stageKey || view.remainingMs !== null) {
    anchor.current = { key: stageKey, endsAt: Date.now() + (view.remainingMs ?? 0) };
  }
  const left = Math.max(0, anchor.current.endsAt - Date.now());
  const since = (view.stageDurationMs ?? 0) - left;
  const revealed = view.stage === 'result' && view.result !== null && since >= view.settleMs;
  const result = revealed ? view.result : null;
  // The host adds the number the moment the ball starts to land: until it has landed,
  // nothing on the screen may know it.
  const history = view.stage === 'result' && !revealed ? view.history.slice(0, -1) : view.history;
  const rest = history.length ? history[history.length - 1] : null;

  // Sounds and music.
  useEffect(() => {
    tableMusic.setFlavor('casino');
    tableMusic.setMood(view.stage === 'spinning' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);
  const straightHit = useMemo(() => {
    if (result === null) return false;
    return Object.values(view.bets).some((b) =>
      Object.keys(b).some((k) => covered(k)?.length === 1 && betReturn(k, 1, result) > 0),
    );
  }, [result, view.bets]);
  useEffect(() => {
    if (!revealed) return;
    soundManager.effect(straightHit ? 'jackpot' : 'reveal');
    if (Object.values(view.payouts).some((p) => p.returned > 0))
      setTimeout(() => soundManager.effect('win'), 700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);
  const betCount = Object.values(view.bets).reduce((n, b) => n + Object.keys(b).length, 0);
  const prevBets = useRef(betCount);
  useEffect(() => {
    if (betCount > prevBets.current) soundManager.chip(0.4);
    prevBets.current = betCount;
  }, [betCount]);

  // Every bet key → stacks of each player.
  const stacks = useMemo(() => {
    const m = new Map<string, Stack[]>();
    for (const [id, b] of Object.entries(view.bets)) {
      const color = byId.get(id)?.color ?? '#888';
      for (const [k, amount] of Object.entries(b)) {
        if (!m.has(k)) m.set(k, []);
        m.get(k)!.push({ id, color, amount });
      }
    }
    return m;
  }, [view.bets, byId]);

  const chipsOn = (k: string) => {
    const list = stacks.get(k);
    if (!list) return null;
    const won = result !== null && betReturn(k, 1, result) > 0;
    const lost = result !== null && !won;
    return (
      <span
        className={styles.stacks}
        data-won={won ? '' : undefined}
        data-lost={lost ? '' : undefined}
      >
        {list.map((s, i) => (
          <span
            key={s.id}
            className={styles.chip}
            style={{ ['--pc' as string]: s.color, ['--i' as string]: i }}
          >
            {fmtChips(s.amount)}
          </span>
        ))}
      </span>
    );
  };

  const cellState = (nums: number[] | null) =>
    result === null ? undefined : nums?.includes(result) ? 'win' : 'dim';

  // The best of the round, once the ball has landed.
  const best = revealed
    ? Object.entries(view.payouts)
        .map(([id, x]) => ({ id, net: x.returned - x.staked }))
        .filter((x) => x.net > 0)
        .sort((a, b) => b.net - a.net)[0]
    : undefined;

  const secs = view.stage === 'betting' ? Math.ceil(left / 1000) : null;

  return (
    <div className={styles.stage}>
      <div className={styles.wheelSide}>
        <div className={styles.wheel}>
          {/* Stage 6.5: a WebGL failure shows a flat wheel; the board keeps working. */}
          <ErrorBoundary
            label="roulette wheel"
            fallback={() => (
              <div
                className={styles.flatWheel}
                data-spin={view.stage === 'spinning' ? '' : undefined}
              >
                <span style={{ background: numberBg(result ?? rest ?? 0) }}>
                  {result ?? rest ?? '🎡'}
                </span>
              </div>
            )}
          >
            <RouletteWheel3D
              stage={view.stage}
              result={view.result}
              rest={rest}
              settleMs={view.settleMs}
              sinceStageMs={since}
              lowQuality={lowQuality}
            />
          </ErrorBoundary>
          {result !== null && (
            <div
              className={styles.bigNumber}
              style={{ background: numberBg(result) }}
              key={view.round}
            >
              {result}
            </div>
          )}
          {straightHit && result !== null && (
            <div className={styles.jackpot}>
              💎{' '}
              {Object.entries(view.bets)
                .filter(([, b]) =>
                  Object.keys(b).some(
                    (k) => covered(k)?.length === 1 && betReturn(k, 1, result) > 0,
                  ),
                )
                .map(([id]) => byId.get(id)?.name)
                .join(', ')}{' '}
              בול על {result}!
            </div>
          )}
        </div>
        <div className={styles.status}>
          {view.stage === 'betting' && (
            <>
              <span>🎡 הימורים פתוחים</span>
              <b className={styles.secs} data-low={secs !== null && secs <= 5 ? '' : undefined}>
                {secs}
              </b>
            </>
          )}
          {view.stage === 'spinning' && <span>אין יותר הימורים · הכדור מסתובב...</span>}
          {view.stage === 'result' && !revealed && <span>הכדור נוחת...</span>}
          {revealed && (
            <span>
              יצא <b>{result}</b>
              {best && (
                <em className={styles.best}>
                  🏅 {byId.get(best.id)?.name} {ltr(`+${fmt(best.net)}`)}
                </em>
              )}
            </span>
          )}
          <span className={styles.roundTag}>
            סיבוב {view.round}/{view.rounds}
          </span>
        </div>
      </div>

      <div className={styles.boardSide}>
        <div className={styles.history} dir="ltr">
          {history.length > 1 && (
            <em className={styles.tally} dir="rtl">
              🔴 {history.filter((n) => pocketColor(n) === 'red').length} · ⚫{' '}
              {history.filter((n) => pocketColor(n) === 'black').length} · 🟢{' '}
              {history.filter((n) => n === 0).length}
            </em>
          )}
          {history.slice(-14).map((n, i, arr) => (
            <span
              key={`${i}-${n}`}
              style={{ background: numberBg(n) }}
              data-last={i === arr.length - 1 && revealed ? '' : undefined}
            >
              {n}
            </span>
          ))}
        </div>

        <div className={styles.board} dir="ltr">
          <div
            className={styles.zero}
            style={{ background: numberBg(0) }}
            data-state={cellState([0])}
          >
            0{chipsOn('n:0')}
          </div>
          <div className={styles.numbers}>
            {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
              <div
                key={n}
                className={styles.num}
                style={{ background: numberBg(n), gridColumn: rowOf(n), gridRow: 4 - colOf(n) }}
                data-state={cellState([n])}
              >
                <span>{n}</span>
                {chipsOn(`n:${n}`)}
              </div>
            ))}
            {lineSpots()
              .filter((s) => stacks.has(s.key))
              .map((s) => (
                <div
                  key={s.key}
                  className={styles.lineSpot}
                  style={{ left: `${(s.row / 12) * 100}%`, top: `${(1 - s.col / 3) * 100}%` }}
                >
                  {chipsOn(s.key)}
                </div>
              ))}
          </div>
          <div className={styles.cols}>
            {['col:3', 'col:2', 'col:1'].map((k) => (
              <div key={k} className={styles.out} data-state={cellState(covered(k))}>
                2:1{chipsOn(k)}
              </div>
            ))}
          </div>
          <div className={styles.dozens}>
            {['dz:1', 'dz:2', 'dz:3'].map((k) => (
              <div key={k} className={styles.out} data-state={cellState(covered(k))}>
                {OUTSIDE_LABELS[k]}
                {chipsOn(k)}
              </div>
            ))}
          </div>
          <div className={styles.even}>
            {EVEN_MONEY.map((k) => (
              <div key={k} className={styles.out} data-kind={k} data-state={cellState(covered(k))}>
                {k === 'red' ? '🔴' : k === 'black' ? '⚫' : OUTSIDE_LABELS[k]}
                {chipsOn(k)}
              </div>
            ))}
          </div>
        </div>

        <div className={styles.players}>
          {view.eligible.map((id) => {
            const p = byId.get(id);
            const staked = Object.values(view.bets[id] ?? {}).reduce((a, b) => a + b, 0);
            const pay = revealed ? view.payouts[id] : undefined;
            const done = view.done.includes(id);
            return (
              <div
                key={id}
                className={styles.player}
                style={{ ['--pc' as string]: p?.color ?? '#888' }}
                data-in={staked > 0 ? '' : undefined}
                data-won={pay && pay.returned > 0 ? '' : undefined}
                data-lost={pay && pay.returned === 0 ? '' : undefined}
              >
                <span className={styles.pAvatar}>
                  <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                  {done && view.stage === 'betting' && <span className={styles.check}>✓</span>}
                </span>
                <span className={styles.pName}>{p?.name ?? id}</span>
                <span className={styles.pAmount}>
                  {pay
                    ? pay.returned > 0
                      ? ltr(`+${fmt(pay.returned)}`)
                      : `−${fmt(pay.staked)}`
                    : staked > 0
                      ? `${fmt(staked)} 🪙`
                      : '—'}
                </span>
                {pay && pay.returned > 0 && (
                  <span className={styles.flyIn} aria-hidden>
                    🪙
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
