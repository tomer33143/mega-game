'use client';

import { GameProgress } from '@/components/tv/GameProgress';
import React, { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { GameIcon } from '@/components/games/GameIcon';
import { MemoryCard } from '@/components/memory/Card';
import { useMemoryCursor } from '@/components/memory/feed';
import { renderScale } from '@/components/ui/renderScale';
import { useHostClock } from '@/components/ui/useHostClock';
import {
  MEMORY_BOARDS,
  MEMORY_DEFAULT_SIZE,
  potPerPlayer,
  MEMORY_TURN_SECONDS,
} from '@/lib/economy/config';
import { pairsOf } from '@/lib/games/memory/board';
import type { PublicMemoryState, PublicPlayer } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import styles from './MemoryStage.module.css';

/**
 * Stage 17, "זיכרון" on the TV: the board as big as the screen allows, whose turn it is on
 * one side and everyone's pairs on the other. The cursor is the only thing that moves
 * between two cards. A pair flies to its owner's row, so the room sees whose it is.
 */
export function MemoryStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicMemoryState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const turn = view.turn ? byId.get(view.turn) : undefined;
  const now = useHostClock(view.now, view.stage === 'turn' || view.stage === 'setup', 200);

  useEffect(() => {
    tableMusic.setFlavor('memory');
    tableMusic.setMood('lounge');
  }, []);
  const left = view.totalPairs - Object.values(view.pairs).reduce((a, b) => a + b, 0);
  useEffect(() => {
    tableMusic.setHeat(view.stage === 'over' ? 3 : left <= 5 ? 2 : 1);
  }, [left, view.stage]);
  useEffect(() => () => tableMusic.stop(), []);

  // --- sounds ---------------------------------------------------------------------------
  const step = useRef(view.step);
  useEffect(() => {
    if (view.step > step.current) soundManager.effect('card');
    step.current = view.step;
  }, [view.step]);
  const showKey = view.last ? `${view.step}` : '';
  useEffect(() => {
    if (!showKey || !view.last) return;
    const match = view.last.match;
    const t = setTimeout(() => soundManager.effect(match ? 'correct' : 'knock'), 320);
    const t2 = match ? setTimeout(() => soundManager.effect('coins'), 1050) : undefined;
    return () => {
      clearTimeout(t);
      if (t2) clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showKey]);
  useEffect(() => {
    if (view.stage === 'over') soundManager.effect('tada');
  }, [view.stage]);

  // --- a pair flies to its owner's row -----------------------------------------------------
  const cellEls = useRef(new Map<number, HTMLElement>());
  const rowEls = useRef(new Map<string, HTMLElement>());
  const [fly, setFly] = useState<Record<number, { x: number; y: number }>>({});
  useLayoutEffect(() => {
    const last = view.last;
    if (!last?.match) {
      setFly({});
      return;
    }
    const row = rowEls.current.get(last.by)?.getBoundingClientRect();
    const out: Record<number, { x: number; y: number }> = {};
    for (const c of last.cells) {
      const el = cellEls.current.get(c);
      const r = el?.getBoundingClientRect();
      if (!row || !r) continue;
      const k = renderScale(el);
      out[c] = {
        x: (row.left + row.width / 2 - (r.left + r.width / 2)) / k,
        y: (row.top + row.height / 2 - (r.top + r.height / 2)) / k,
      };
    }
    setFly(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showKey]);

  // A closing card still turns with its picture on it.
  const faces = useRef<Record<number, string>>({});
  Object.assign(faces.current, view.world?.faces ?? {});

  if (view.stage === 'setup') return <Setup view={view} now={now} onHostAction={onHostAction} />;

  const best = Math.max(1, ...Object.values(view.pairs));
  const rows = [...view.playerIds].sort((a, b) => view.pairs[b] - view.pairs[a]);
  const over = view.stage === 'over';
  const time = view.turnEndsAt ? Math.max(0, view.turnEndsAt - now) : 0;
  const streak = view.streak;

  return (
    <div className={styles.stage} data-many={view.playerIds.length > 8 ? '' : undefined}>
      <aside className={styles.side}>
        {over ? (
          <div className={styles.turn} style={{ ['--c' as string]: '#ffd23f' }}>
            <b className={styles.big}>🏁</b>
            <h2>נגמרו הזוגות!</h2>
            <p>
              {rows
                .filter((id) => view.pairs[id] === best)
                .map((id, i) => (
                  <Fragment key={id}>
                    {i > 0 && ' ו-'}
                    <bdi>{byId.get(id)?.name}</bdi>
                  </Fragment>
                ))}{' '}
              עם {best} זוגות
            </p>
          </div>
        ) : view.stage === 'intro' ? (
          <div className={styles.turn} style={{ ['--c' as string]: '#ffd23f' }}>
            <b className={styles.big}>🃏</b>
            <h2>מחלקים...</h2>
            <p>{view.totalPairs} זוגות על השולחן</p>
          </div>
        ) : (
          turn && (
            <div
              className={styles.turn}
              key={turn.id}
              style={{ ['--c' as string]: turn.color }}
              data-turn=""
            >
              <span className={styles.face}>
                <Avatar value={turn.avatar} color={turn.color} />
              </span>
              <h2 dir="auto">{turn.name}</h2>
              <p>
                {view.last
                  ? view.last.match
                    ? 'זוג! משחק/ת שוב'
                    : 'לא זוג... כדאי לזכור'
                  : view.auto
                    ? 'נגמר הזמן: קלפים באקראי'
                    : view.open.length
                      ? 'ואיפה השני?'
                      : 'בוחר/ת קלף ראשון'}
              </p>
              <div className={styles.timer} data-low={time < 6000 && !view.last ? '' : undefined}>
                <i
                  style={{
                    transform: `scaleX(${view.turnEndsAt ? Math.min(1, time / (MEMORY_TURN_SECONDS * 1000)) : 0})`,
                  }}
                />
              </div>
              {streak > 1 && (
                <span className={styles.streak} key={streak}>
                  🔥 {streak} ברצף
                </span>
              )}
            </div>
          )
        )}
        <p className={styles.left}>
          {left === 1 ? 'נשאר זוג אחד!' : left === 0 ? 'הלוח ריק' : `נשארו ${left} זוגות`}
        </p>
        <GameProgress done={view.totalPairs - left} of={view.totalPairs} />
      </aside>

      <div
        className={styles.board}
        dir="ltr"
        style={{ ['--n' as string]: view.size, ['--cur' as string]: turn?.color ?? '#fff' }}
        data-stage={view.stage}
      >
        {view.owners.map((owner, i) => {
          if (i === view.hole)
            return (
              <span key={i} className={styles.hole}>
                <GameIcon id="memory" size="calc(var(--u) * 6)" />
              </span>
            );
          const flying = view.last?.match && view.last.cells.includes(i);
          const missed = view.last && !view.last.match && view.last.cells.includes(i);
          const open = view.open.includes(i);
          return (
            <span
              key={i}
              className={styles.cell}
              ref={(el) => {
                if (el) cellEls.current.set(i, el);
                else cellEls.current.delete(i);
              }}
              style={{
                ['--i' as string]: (i % view.size) + Math.floor(i / view.size),
                ...(fly[i] && {
                  ['--fx' as string]: `${fly[i].x}px`,
                  ['--fy' as string]: `${fly[i].y}px`,
                }),
              }}
              data-empty={owner && !flying ? '' : undefined}
            >
              {(!owner || flying) && (
                <span
                  className={styles.holder}
                  data-fly={flying && fly[i] ? '' : undefined}
                  data-miss={missed ? '' : undefined}
                >
                  <MemoryCard symbol={faces.current[i] ?? null} open={open} />
                </span>
              )}
            </span>
          );
        })}
        {turn && !over && (
          <Cursor by={view.turn} cell={view.cursor} size={view.size} wait={view.stage === 'show'} />
        )}
      </div>

      <ol className={styles.list}>
        {rows.map((id) => {
          const p = byId.get(id);
          const got = view.last?.match && view.last.by === id;
          return (
            <li
              key={id}
              ref={(el) => {
                if (el) rowEls.current.set(id, el);
                else rowEls.current.delete(id);
              }}
              style={{ ['--c' as string]: p?.color }}
              data-turn={id === view.turn ? '' : undefined}
              data-got={got ? view.step : undefined}
              data-off={p && !p.connected ? '' : undefined}
              data-first={over && view.pairs[id] === best ? '' : undefined}
            >
              <span className={styles.av}>{p && <Avatar value={p.avatar} color={p.color} />}</span>
              <span className={styles.name} dir="auto">
                {p?.name}
                {p && !p.connected && ' 📵'}
              </span>
              <b key={view.pairs[id]}>{view.pairs[id]}</b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Cursor(p: { by: string | null; cell: number; size: number; wait: boolean }) {
  const at = useMemoryCursor(p.by, p.cell);
  return (
    <span
      className={styles.cursor}
      data-wait={p.wait ? '' : undefined}
      style={{
        transform: `translate(${(at % p.size) * 100}%, ${Math.floor(at / p.size) * 100}%)`,
      }}
    >
      <i />
    </span>
  );
}

function Setup({
  view,
  now,
  onHostAction,
}: {
  view: PublicMemoryState;
  now: number;
  onHostAction?: (action: unknown) => void;
}) {
  const left = Math.max(0, Math.ceil(((view.stageEndsAt ?? now) - now) / 1000));
  return (
    <div className={styles.setup}>
      <h2>כמה גדול הלוח?</h2>
      <div className={styles.boards}>
        {MEMORY_BOARDS.map((b) => {
          const prize = potPerPlayer(b.minutes);
          return (
            <button
              key={b.size}
              type="button"
              autoFocus={b.size === MEMORY_DEFAULT_SIZE}
              onClick={() => {
                soundManager.effect('pop');
                onHostAction?.({ type: 'board', size: b.size });
              }}
            >
              <span className={styles.mini} style={{ ['--n' as string]: b.size }} aria-hidden>
                {Array.from({ length: b.size * b.size }, (_, i) => (
                  <i
                    key={i}
                    data-hole={b.size % 2 && i === (b.size * b.size - 1) / 2 ? '' : undefined}
                  />
                ))}
              </span>
              <b dir="ltr">
                {b.size}×{b.size}
              </b>
              <span>{pairsOf(b.size)} זוגות</span>
              <em>בערך {b.minutes} דקות</em>
              <small>פרס: {prize} לכל משתתף/ת</small>
            </button>
          );
        })}
      </div>
      <p>בוחרים בעכבר. בלי בחירה, מתחילים ב-6×6 בעוד {left} שניות</p>
    </div>
  );
}
