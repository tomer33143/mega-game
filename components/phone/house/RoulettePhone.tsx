'use client';

import { ltr } from '@/lib/ltr';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  colOf,
  fmtChips,
  lineSpots,
  numberBg,
  OUTSIDE_LABELS,
  rowOf,
} from '@/components/roulette/board';
import { ROULETTE_CHIPS } from '@/lib/economy/config';
import { betReturn } from '@/lib/games/roulette/table';
import { PrivateRouletteState, PublicRouletteState } from '@/lib/protocol';
import { soundManager, triggerSuccessHaptic, vibrate } from '@/lib/sound';
import { SpinningRoulette } from '@/components/games/GameIcon';
import { fmt, useDeadline } from './HouseBet';
import styles from './RoulettePhone.module.css';

const LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 560px)';

function useLandscape(): boolean {
  const [land, setLand] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(LANDSCAPE_QUERY);
    const on = () => setLand(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return land;
}

const CHIP_COLORS: Record<number, string> = {
  10: '#3b82f6',
  25: '#22c55e',
  50: '#f97316',
  100: '#111827',
};

const EVEN_MONEY = ['low', 'even', 'red', 'black', 'odd', 'high'] as const;

/**
 * Roulette on the phone (stage 4): the full board, tap a chip value and then a
 * number, a line between numbers (split), a corner, or an outside bet. "🔍"
 * zooms into half the numbers with big targets. "⛶" (stage 10) opens the whole board
 * over the full screen (a portal to <body>, outside the FitBox), with the chips and the
 * sum in a thin bar. The cap is on the sum.
 */
export function RoulettePhone({
  view,
  me,
  meId,
  balance,
  onAction,
}: {
  view: PublicRouletteState;
  me: PrivateRouletteState | null;
  meId: string;
  balance: number;
  onAction: (action: unknown) => void;
}) {
  const land = useLandscape();
  const key = `${view.round}:${view.stage}`;
  const deadline = useDeadline(view.remainingMs, key);
  const [chip, setChip] = useState<number>(25);
  const [zoom, setZoom] = useState<null | 0 | 1>(null);
  const [full, setFull] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);

  const mine: Record<string, number> =
    me && me.round === view.round ? me.bets : (view.bets[meId] ?? {});
  const total = Object.values(mine).reduce((a, b) => a + b, 0);
  const max = me?.max ?? 0;
  const room = Math.min(max, me?.wallet ?? balance) - total;
  const done = view.done.includes(meId);
  const eligible = view.eligible.includes(meId);
  const secs = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

  const send = (action: Record<string, unknown>) => onAction({ round: view.round, ...action });
  const place = (betKey: string) => {
    if (view.stage !== 'betting' || done) return;
    if (chip > room) {
      soundManager.play('error');
      vibrate([20, 30, 20]);
      return;
    }
    soundManager.chip(0.4);
    vibrate(12);
    send({ type: 'place', key: betKey, amount: chip });
  };

  // Result: shown only after the ball settles on the TV.
  const sinceStage =
    view.stageDurationMs !== null && deadline !== null
      ? view.stageDurationMs - Math.max(0, deadline - Date.now())
      : 0;
  const revealed = view.stage === 'result' && view.result !== null && sinceStage >= view.settleMs;
  const pay = view.payouts[meId];
  useEffect(() => {
    if (!revealed || !pay) return;
    if (pay.returned > 0) triggerSuccessHaptic();
    else vibrate([60, 40, 60]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);

  const head = (
    <div className={styles.head}>
      <span className={styles.round}>
        🎡 סיבוב {view.round}/{view.rounds}
      </span>
      <div className={styles.history} dir="ltr">
        {view.history.slice(-7).map((n, i) => (
          <span key={i} style={{ background: numberBg(n) }}>
            {n}
          </span>
        ))}
      </div>
      {view.stage === 'betting' && secs !== null && (
        <span className={styles.timer} data-low={secs <= 5 ? '' : undefined}>
          {secs}
        </span>
      )}
    </div>
  );

  if (!eligible) {
    return (
      <div className={styles.root}>
        {head}
        <div className={styles.center}>
          <p className={styles.big}>👀 צופים הפעם</p>
          <p className={styles.sub}>אין לך צ׳יפים בסיבוב הזה.</p>
        </div>
      </div>
    );
  }

  if (view.stage !== 'betting') {
    const myBets = Object.entries(mine);
    return (
      <div className={styles.root}>
        {head}
        <div className={styles.center}>
          {!revealed ? (
            <>
              <div className={styles.spin}>
                <SpinningRoulette size="min(42vmin, 12rem)" />
              </div>
              <p className={styles.big}>הכדור מסתובב...</p>
            </>
          ) : (
            <>
              <p className={styles.resultNum} style={{ background: numberBg(view.result!) }}>
                {view.result}
              </p>
              {pay ? (
                pay.returned > 0 ? (
                  <p className={styles.won}>{ltr(`+${fmt(pay.returned)}`)} 🪙</p>
                ) : (
                  <p className={styles.lost}>הפסדת {fmt(pay.staked)} 🪙</p>
                )
              ) : (
                <p className={styles.sub}>לא הימרת בסיבוב הזה</p>
              )}
            </>
          )}
          {myBets.length > 0 && (
            <div className={styles.myBets}>
              {myBets.map(([k, a]) => {
                const hit = revealed && betReturn(k, a, view.result!) > 0;
                return (
                  <span
                    key={k}
                    data-hit={hit ? '' : undefined}
                    data-out={revealed && !hit ? '' : undefined}
                  >
                    {labelOf(k)} · {fmt(a)}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  const spots = lineSpots();
  const rows = zoom === null ? 12 : 6;
  const offset = zoom === 1 ? 6 : 0;
  const showZero = zoom !== 1;
  const visibleSpot = (row: number) => row > offset && row < offset + rows;

  const amountBadge = (k: string) =>
    mine[k] ? (
      <span className={styles.badge} style={{ background: CHIP_COLORS[25] }}>
        {fmtChips(mine[k])}
      </span>
    ) : null;

  const numberCell = (n: number) => {
    const r = rowOf(n) - offset;
    const c = colOf(n);
    return (
      <button
        key={n}
        type="button"
        className={styles.num}
        style={{
          background: numberBg(n),
          gridColumn: land ? r : c,
          gridRow: land ? 4 - c : r,
        }}
        onClick={() => place(`n:${n}`)}
      >
        {n}
        {amountBadge(`n:${n}`)}
      </button>
    );
  };

  const numbers = (
    <div
      className={styles.numbers}
      style={
        land
          ? { gridTemplateColumns: `repeat(${rows}, 1fr)`, gridTemplateRows: 'repeat(3, 1fr)' }
          : { gridTemplateColumns: 'repeat(3, 1fr)', gridTemplateRows: `repeat(${rows}, 1fr)` }
      }
      data-zoom={zoom !== null ? '' : undefined}
    >
      {Array.from({ length: 36 }, (_, i) => i + 1)
        .filter((n) => rowOf(n) > offset && rowOf(n) <= offset + rows)
        .map(numberCell)}
      {spots
        .filter((s) => visibleSpot(s.row))
        .map((s) => {
          const along = (s.row - offset) / rows;
          const across = s.col / 3;
          return (
            <button
              key={s.key}
              type="button"
              aria-label={labelOf(s.key)}
              className={styles.spot}
              data-on={mine[s.key] ? '' : undefined}
              style={
                land
                  ? { left: `${along * 100}%`, top: `${(1 - across) * 100}%` }
                  : { left: `${across * 100}%`, top: `${along * 100}%` }
              }
              onClick={() => place(s.key)}
            >
              {mine[s.key] ? fmtChips(mine[s.key]) : ''}
            </button>
          );
        })}
    </div>
  );

  const outside = (k: string, extra?: string) => (
    <button
      key={k}
      type="button"
      className={`${styles.out} ${extra ?? ''}`}
      data-kind={k}
      onClick={() => place(k)}
    >
      <span>{k === 'red' ? '🔴' : k === 'black' ? '⚫' : OUTSIDE_LABELS[k]}</span>
      {amountBadge(k)}
    </button>
  );

  const zero = showZero && (
    <button
      type="button"
      className={styles.zero}
      style={{ background: numberBg(0) }}
      onClick={() => place('n:0')}
    >
      0{amountBadge('n:0')}
    </button>
  );

  const board =
    zoom !== null ? (
      <div className={styles.boardZoom} data-land={land ? '' : undefined}>
        {zero}
        {numbers}
      </div>
    ) : land ? (
      <div className={styles.boardLand}>
        {zero}
        {numbers}
        <div className={styles.colsLand}>{['col:3', 'col:2', 'col:1'].map((k) => outside(k))}</div>
        <div className={styles.dozensLand}>{['dz:1', 'dz:2', 'dz:3'].map((k) => outside(k))}</div>
        <div className={styles.evenLand}>{EVEN_MONEY.map((k) => outside(k))}</div>
      </div>
    ) : (
      <div className={styles.boardPort}>
        {zero}
        <div className={styles.dozensPort}>{['dz:1', 'dz:2', 'dz:3'].map((k) => outside(k))}</div>
        <div className={styles.evenPort}>{EVEN_MONEY.map((k) => outside(k))}</div>
        {numbers}
        <div className={styles.colsPort}>{['col:1', 'col:2', 'col:3'].map((k) => outside(k))}</div>
      </div>
    );

  const lastTotal = Object.values(me?.last ?? {}).reduce((a, b) => a + b, 0);
  const chipButtons = ROULETTE_CHIPS.map((c) => (
    <button
      key={c}
      type="button"
      className={styles.chip}
      data-on={chip === c ? '' : undefined}
      disabled={c > room && total > 0}
      style={{ ['--cc' as string]: CHIP_COLORS[c] }}
      onClick={() => {
        setChip(c);
        vibrate(8);
      }}
    >
      {c}
    </button>
  ));
  const sum = (
    <span className={styles.sum}>
      <b>{fmt(total)}</b>
      <small>/ {fmt(max)}</small>
    </span>
  );
  const controls = (
    <div className={styles.controls}>
      <div className={styles.chips}>
        {chipButtons}
        <button
          type="button"
          className={styles.zoomBtn}
          aria-label="לוח במסך מלא"
          onClick={() => {
            setZoom(null);
            setFull(true);
            vibrate(10);
          }}
        >
          ⛶
        </button>
        <button
          type="button"
          className={styles.zoomBtn}
          data-on={zoom !== null ? '' : undefined}
          onClick={() => setZoom(zoom === null ? 0 : zoom === 0 ? 1 : null)}
        >
          {zoom === null ? '🔍' : zoom === 0 ? '1–18 ⇢' : '✕'}
        </button>
        {sum}
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={lastTotal === 0 || total > 0 || done}
          onClick={() => send({ type: 'repeat' })}
        >
          ↻ כמו בסיבוב הקודם
        </button>
        <button
          type="button"
          disabled={total === 0 || done}
          onClick={() => send({ type: 'clear' })}
        >
          🧹 נקה הכל
        </button>
        <button
          type="button"
          className={styles.doneBtn}
          disabled={done}
          onClick={() => {
            vibrate([20, 30, 60]);
            send({ type: 'done' });
          }}
        >
          {done ? '✓ מחכים לשאר' : total > 0 ? '✓ סיימתי' : 'מדלג/ת'}
        </button>
      </div>
    </div>
  );

  // Stage 10: the whole board over the full screen, for exact taps.
  const fullBoard =
    full && typeof document !== 'undefined'
      ? createPortal(
          <div className={styles.full} data-land={land ? '' : undefined}>
            <div className={styles.fullBar}>
              {chipButtons}
              {sum}
              <button type="button" className={styles.fullClose} onClick={() => setFull(false)}>
                ✕ סגור
              </button>
            </div>
            <div className={styles.boardWrap} dir="ltr">
              {board}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className={styles.root} data-land={land ? '' : undefined}>
      {fullBoard}
      {head}
      <div className={styles.layout}>
        <div className={styles.boardWrap} dir="ltr">
          {board}
        </div>
        {controls}
      </div>
    </div>
  );
}

function labelOf(key: string): string {
  if (OUTSIDE_LABELS[key])
    return key.startsWith('col') ? `טור ${key.slice(4)}` : OUTSIDE_LABELS[key];
  const [kind, arg] = key.split(':');
  if (kind === 'n') return `מספר ${arg}`;
  if (kind === 'sp') return `פיצול ${arg.replace('-', '/')}`;
  if (kind === 'co') {
    const n = Number(arg);
    return `פינה ${n}/${n + 1}/${n + 3}/${n + 4}`;
  }
  return key;
}

export const rouletteLabel = labelOf;
export const useIsLandscape = useLandscape;
