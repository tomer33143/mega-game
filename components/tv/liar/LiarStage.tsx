'use client';

import { inkOf } from '@/lib/avatar';
import React, { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { bidText, DieFace } from '@/components/liar/dice';
import { cupLiftAt, liftOrder, verdictAt } from '@/components/liar/timeline';
import { useHostClock } from '@/components/ui/useHostClock';
import { PublicLiarState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { placeOutside } from '../outsideLabels';
import { LiarScene, type ScenePoint } from './LiarScene';
import styles from './LiarStage.module.css';

/**
 * Stage 7, "שקרן!" on the TV: the 3D table (LiarScene) with a label on every cup
 * (avatar, name, dice left as little dice, the turn ring), a status line on top,
 * the bid big in the middle, this round's bids down the side, and the reveal: the
 * live count as the cups lift, then the verdict with confetti or a red flash.
 */
export function LiarStage({ view, players }: { view: PublicLiarState; players: PublicPlayer[] }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null | undefined) => (id ? (byId.get(id)?.name ?? '?') : '?');
  const color = (id: string | null | undefined) => (id ? (byId.get(id)?.color ?? '#ccc') : '#ccc');
  const hostNow = useHostClock(view.now, view.stage === 'bidding', 200);
  const [points, setPoints] = useState<Record<string, ScenePoint>>({});
  // Stage 10: the seat labels go outside the table (measured after every render, since a
  // label grows when its dice are shown).
  const tableRef = useRef<HTMLDivElement | null>(null);
  const seatEls = useRef(new Map<string, HTMLElement>());
  useLayoutEffect(() => {
    const box = tableRef.current;
    const c = points.__center;
    if (!box || !c) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    const labels = [...seatEls.current]
      .filter(([id]) => points[id])
      .map(([id, el]) => ({
        id,
        el,
        rim: { x: (points[id].x / 100) * w, y: (points[id].y / 100) * h },
      }));
    placeOutside(labels, { x: (c.x / 100) * w, y: (c.y / 100) * h }, w, h, {
      side: 6,
      top: 4,
      bottom: 4,
    });
  });

  useEffect(() => {
    tableMusic.setFlavor('tavern');
    tableMusic.setMood(view.stage === 'reveal' ? 'tension' : 'lounge');
  }, [view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  const jokers = !view.palifico;
  const r = view.reveal;
  const revealKey = r ? `${r.by}:${r.at}` : '';

  // Sounds: the rattle on a new roll, a knock on a bid, the call, a heartbeat as the
  // cups lift, the verdict.
  const rollKey = view.stage === 'roll' ? `r${view.round}` : '';
  useEffect(() => {
    if (rollKey) soundManager.effect('rattle');
  }, [rollKey]);
  const bidKey = view.bid ? `${view.bid.by}:${view.bid.count}:${view.bid.face}` : '';
  useEffect(() => {
    if (bidKey) soundManager.effect('knock');
  }, [bidKey]);
  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('jackpot');
  }, [view.stage]);

  // The reveal clock: ms since the call, ticking locally.
  const [since, setSince] = useState(-1);
  useEffect(() => {
    if (!r) {
      setSince(-1);
      return;
    }
    soundManager.effect(r.kind === 'calza' ? 'bull' : 'cheat');
    const start = performance.now();
    const cups = view.seats.length;
    const timers: number[] = [];
    for (let i = 0; i < cups; i++) {
      timers.push(window.setTimeout(() => soundManager.effect('lift'), cupLiftAt(i)));
      timers.push(window.setTimeout(() => soundManager.effect('heartbeat'), cupLiftAt(i) - 200));
    }
    const good = r.loser === r.bid.by;
    timers.push(
      window.setTimeout(() => soundManager.effect(good ? 'cheer' : 'lose'), verdictAt(cups)),
    );
    const iv = window.setInterval(() => setSince(performance.now() - start), 60);
    return () => {
      timers.forEach((t) => clearTimeout(t));
      clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey]);

  // The live count: dice that count under the cups lifted so far.
  const order = useMemo(
    () =>
      r
        ? liftOrder(
            view.seats.map((s) => s.id),
            r.bid.by,
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revealKey, view.seats.length],
  );
  const counts = (v: number) =>
    !!r && (v === r.bid.face || (r.jokers && r.bid.face !== 1 && v === 1));
  const lifted = (id: string) => r && since >= cupLiftAt(order.indexOf(id)) + 260;
  const liveCount = r
    ? order.filter(lifted).reduce((n, id) => n + (r.dice[id] ?? []).filter(counts).length, 0)
    : 0;
  const verdict = !!r && since >= verdictAt(view.seats.length);
  // The host has already taken the lost dice. Until the verdict lands, every seat shows what
  // it had when the cups were called, else the number on a cup gives the result away.
  const seats = view.seats.map((s) =>
    view.stage === 'reveal' && r && !verdict && r.dice[s.id]?.length
      ? { ...s, dice: r.dice[s.id].length, out: false }
      : s,
  );

  const verdictText = (() => {
    if (!r) return '';
    const out = r.loser && view.seats.find((s) => s.id === r.loser)?.out;
    const tail = out ? ` · ${name(r.loser)} יצא/ה מהמשחק` : '';
    if (r.kind === 'calza')
      return r.loser === r.bid.by
        ? `🎯 בול מדויק! ${name(r.bid.by)} מאבד/ת ${r.lost ?? 2} קוביות${tail}`
        : `❌ לא בול! ${name(r.by)} מאבד/ת קובייה${tail}`;
    return r.loser === r.bid.by
      ? `🎯 צ'יט מוצלח! ${name(r.bid.by)} בלף/ה ומאבד/ת קובייה${tail}`
      : `😬 היו מספיק! ${name(r.by)} מאבד/ת קובייה${tail}`;
  })();
  const good = !!r && r.loser === r.bid.by;

  const turnLeft = view.turnEndsAt ? Math.max(0, view.turnEndsAt - hostNow) : 0;
  const turnTotal = 25000;

  // The last two never play a blind round: say so while one of them is down to one die.
  const inPlay = view.seats.filter((s) => !s.out);
  const lastTwoDie =
    !r && !view.palifico && view.stage !== 'over' && inPlay.length === 2
      ? inPlay
          .filter((s) => s.dice === 1)
          .map((s) => name(s.id))
          .join(' ו-')
      : '';

  const banner = (() => {
    if (view.stage === 'intro')
      return <span>🎲 שקרן! מעלים טענות על כל הקוביות שבשולחן. לא מאמינים? צ׳יט!</span>;
    if (view.stage === 'roll') return <span>🥤 מנערים את הכוסות... סיבוב {view.round}</span>;
    if (view.stage === 'over')
      return (
        <span className={styles.win}>
          🏆 {view.winner ? `${name(view.winner)} ניצח/ה!` : 'המשחק נגמר'}
        </span>
      );
    if (r && verdict)
      return (
        <span className={good ? styles.good : styles.bad} key="v">
          {verdictText}
        </span>
      );
    if (r)
      return (
        <span className={r.kind === 'calza' ? styles.bull : styles.cheat}>
          {r.kind === 'calza' ? '🎯 בול!' : "🚨 צ'יט!"} {name(r.by)}{' '}
          {r.kind === 'calza' ? 'אומר/ת שיש בדיוק' : 'לא מאמין/ה ל'}-
          {bidText(r.bid.count, r.bid.face, r.jokers)}
        </span>
      );
    if (view.turn)
      return (
        <span>
          תורו/ה של <b style={{ color: inkOf(color(view.turn)) }}>{name(view.turn)}</b>
          {view.bid ? ': להעלות או צ׳יט!' : ': פותח/ת את הסיבוב'}
        </span>
      );
    return null;
  })();

  return (
    <div
      className={styles.stage}
      data-reveal={r ? '' : undefined}
      data-flash={verdict ? (good ? 'good' : 'bad') : undefined}
    >
      <div className={styles.banner}>{banner}</div>
      {view.palifico && view.stage !== 'over' && (
        <div className={styles.palifico}>
          🙈 סיבוב עיוור של {name(view.palifico.by)}: בלי ג׳וקרים ו-1 לא נספר. רק מי שיש לו קובייה
          אחת מציץ/ה
        </div>
      )}

      {lastTwoDie && (
        <div className={styles.palifico}>
          ☝️ {lastTwoDie} עם קובייה אחת. בשניים האחרונים אין סיבוב עיוור: כולם מציצים, ו-1 הוא ג׳וקר
        </div>
      )}

      <div className={styles.table} ref={tableRef}>
        <div className={styles.cssTable} />
        {/* How many dice are left, all through the round (the reveal has its own count). */}
        {!r && view.stage !== 'over' && (
          <div className={styles.total} aria-label={`${view.totalDice} קוביות על השולחן`}>
            <b>🎲 {view.totalDice}</b>
            <span>קוביות על השולחן</span>
            <small>בממוצע {Math.round(view.totalDice / (jokers ? 3 : 6))} מכל מספר</small>
          </div>
        )}
        <LiarScene
          seats={view.seats.map((s) => ({
            ...s,
            // Whoever just lost the last die still had a cup in this reveal.
            out: s.out && !r?.dice[s.id]?.length,
            color: color(s.id),
          }))}
          turn={view.stage === 'bidding' ? view.turn : null}
          bid={view.bid}
          jokers={jokers}
          reveal={
            r
              ? {
                  key: revealKey,
                  dice: r.dice,
                  face: r.bid.face,
                  jokers: r.jokers,
                  bidder: r.bid.by,
                  loser: r.loser,
                  gainer: r.gainer,
                  lost: r.lost,
                }
              : null
          }
          rollKey={rollKey}
          onLayout={setPoints}
        />

        {/* The bid, big in the middle (the 3D die floats just above it). */}
        {view.bid && !r && view.stage === 'bidding' && (
          <div className={styles.bid} key={bidKey}>
            <span className={styles.bidCount}>{view.bid.count}</span>
            <span className={styles.bidX}>×</span>
            <DieFace face={view.bid.face} joker={jokers} size="1em" />
            <span className={styles.bidBy} style={{ color: inkOf(color(view.bid.by)) }}>
              {name(view.bid.by)}
            </span>
          </div>
        )}

        {/* The live count during the reveal. */}
        {r && (
          <div
            className={styles.count}
            data-verdict={verdict ? (good ? 'good' : 'bad') : undefined}
          >
            <span className={styles.countLabel}>
              {r.kind === 'calza' ? 'בול על' : 'הטענה'}:{' '}
              {bidText(r.bid.count, r.bid.face, r.jokers)}
            </span>
            <span className={styles.countNum} key={liveCount}>
              {liveCount}
            </span>
            <span className={styles.countLabel}>
              נמצאו{r.jokers && r.bid.face !== 1 ? ' (עם הג׳וקרים)' : ''}
            </span>
          </div>
        )}

        {seats.map((s) => {
          const p = byId.get(s.id);
          const pt = points[s.id];
          if (!pt) return null;
          const isTurn = view.stage === 'bidding' && view.turn === s.id;
          const dice = r?.dice[s.id];
          const showDice = !!dice && lifted(s.id);
          // Once its cup lifts (the reveal) the owner moves to the chip with the dice; a cup the
          // reveal zoom pushed off the top shows nothing on it either. A far cup near the top
          // keeps its avatar inside the box (`top` at least 7%, the avatar's height).
          const onCup =
            pt.tx !== undefined &&
            pt.bx !== undefined &&
            pt.w !== undefined &&
            !showDice &&
            (pt.ty ?? 0) > 1;
          const flags = {
            'data-turn': isTurn ? '' : undefined,
            'data-out': s.out ? '' : undefined,
            'data-off': p?.connected === false ? '' : undefined,
            'data-loser': verdict && r?.loser === s.id ? '' : undefined,
            'data-winner': view.winner === s.id ? '' : undefined,
          };
          return (
            <Fragment key={s.id}>
              {/* Stage 11: who owns each cup, on the cup itself: the avatar on its top, the
                  name on its side (up to two lines), so no label hides a cup. */}
              {onCup && (
                <>
                  <span
                    className={styles.cupAv}
                    style={{
                      left: `${pt.tx}%`,
                      top: `${Math.max(pt.ty ?? 0, 7)}%`,
                      ['--c' as string]: p?.color ?? '#888',
                    }}
                    {...flags}
                  >
                    {isTurn && (
                      <svg className={styles.ring} viewBox="0 0 40 40" aria-hidden>
                        <circle cx="20" cy="20" r="17" />
                        <circle
                          cx="20"
                          cy="20"
                          r="17"
                          className={styles.ringLeft}
                          style={{ strokeDashoffset: `${(1 - turnLeft / turnTotal) * 106.8}` }}
                        />
                      </svg>
                    )}
                    <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                    {/* Dice left, as a die with the number, on the avatar. */}
                    {!s.out && !showDice && (
                      <b className={styles.cupDice} aria-label={`${s.dice} קוביות`}>
                        {s.dice}
                      </b>
                    )}
                  </span>
                  {!s.out && (
                    <span
                      className={styles.cupName}
                      style={{ left: `${pt.bx}%`, top: `${pt.by}%`, width: `${pt.w}%` }}
                      data-lifted={showDice ? '' : undefined}
                    >
                      <span
                        data-long={
                          (p?.name ?? '').split(/[\s-]/).some((w) => w.length > 8) ? '' : undefined
                        }
                      >
                        {p?.name ?? '?'}
                        {p?.connected === false && ' 📵'}
                      </span>
                    </span>
                  )}
                </>
              )}
              {(!onCup || showDice) && (
                <div
                  className={styles.seat}
                  ref={(el) => {
                    if (el) seatEls.current.set(s.id, el);
                    else seatEls.current.delete(s.id);
                  }}
                  style={{ ['--c' as string]: p?.color ?? '#888' }}
                  {...flags}
                >
                  {!onCup && (
                    <>
                      <span className={styles.av}>
                        <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                      </span>
                      <span className={styles.name}>{p?.name ?? '?'}</span>
                    </>
                  )}
                  {showDice ? (
                    <span className={styles.diceRow}>
                      {dice!.map((v, i) => (
                        <DieFace
                          key={i}
                          face={v}
                          color={p?.color}
                          joker={r!.jokers}
                          glow={counts(v)}
                          className={counts(v) ? styles.hit : styles.miss}
                        />
                      ))}
                    </span>
                  ) : (
                    <span className={styles.diceLeft}>
                      {s.out ? (
                        <small>בחוץ</small>
                      ) : (
                        <>
                          {Array.from({ length: s.dice }, (_, i) => (
                            <i key={i} />
                          ))}
                          <b>{s.dice}</b>
                        </>
                      )}
                    </span>
                  )}
                </div>
              )}
            </Fragment>
          );
        })}

        {verdict && good && <Confetti key={revealKey} />}
      </div>

      {view.history.length > 0 && view.stage !== 'over' && (
        <ol className={styles.history}>
          {view.history.slice(-7).map((b, i, arr) => (
            <li
              key={`${b.by}${b.count}${b.face}`}
              data-last={i === arr.length - 1 ? '' : undefined}
            >
              <span style={{ color: inkOf(color(b.by)) }}>{name(b.by)}</span>
              <b>{b.count}</b>×<DieFace face={b.face} joker={jokers} />
            </li>
          ))}
        </ol>
      )}
      {view.watchers.length > 0 && (
        <div className={styles.watchers}>👀 צופים: {view.watchers.map(name).join(', ')}</div>
      )}
    </div>
  );
}

function Confetti() {
  const bits = useRef(
    Array.from({ length: 60 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.6,
      hue: (i * 47) % 360,
      dur: 1.6 + Math.random() * 1.2,
    })),
  );
  return (
    <div className={styles.confetti} aria-hidden>
      {bits.current.map((b, i) => (
        <i
          key={i}
          style={{
            left: `${b.left}%`,
            animationDelay: `${b.delay}s`,
            animationDuration: `${b.dur}s`,
            background: `hsl(${b.hue} 90% 60%)`,
          }}
        />
      ))}
    </div>
  );
}
