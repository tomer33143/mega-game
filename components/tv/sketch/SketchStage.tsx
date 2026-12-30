'use client';

import { clockText } from '@/lib/clock';
import { inkOf } from '@/lib/avatar';
import React, { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { setSketchBoard, sketchBoard } from '@/components/sketch/feed';
import { SketchPainter } from '@/components/sketch/painter';
import { useHostClock } from '@/components/ui/useHostClock';
import { SKETCH_BUBBLE_SECONDS, SKETCH_DRAW_SECONDS } from '@/lib/economy/config';
import { BOARD_H, BOARD_W } from '@/lib/games/sketch/board';
import { ltr } from '@/lib/ltr';
import type { PublicPlayer, PublicSketchState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { FinalTable, winnerTitle, type FinalRow } from '../FinalTable';
import styles from './Sketch.module.css';

/**
 * Stage 18, רמז הציור on the TV: who draws, a blank for every letter and the clock, the
 * drawing as it grows, and everyone under it. A wrong guess is a bubble over whoever typed
 * it; a right one is only a green check.
 */
export function SketchStage({
  view,
  players,
  onHostAction,
}: {
  view: PublicSketchState;
  players: PublicPlayer[];
  onHostAction?: (action: unknown) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const { stage, turn, drawer } = view;
  const now = useHostClock(view.now, stage !== 'over', 200);
  const left = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - now) / 1000)) : 0;

  useEffect(() => {
    tableMusic.setFlavor('doodle');
    tableMusic.setMood('lounge');
    return () => {
      tableMusic.stop();
      setSketchBoard(null);
    };
  }, []);
  const gotAny = view.got.length > 0;
  useEffect(() => {
    if (stage === 'word') soundManager.effect('turn');
    if (stage === 'draw') soundManager.effect('go');
    if (stage === 'reveal') soundManager.effect(gotAny ? 'tada' : 'aww');
    if (stage === 'skip') soundManager.effect('aww');
    // `gotAny` as it is when the stage opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, turn]);
  const got = view.got.length;
  const lastGot = useRef(got);
  useEffect(() => {
    if (got > lastGot.current) soundManager.effect('correct');
    lastGot.current = got;
  }, [got]);
  const newest = Math.max(0, ...Object.values(view.said).map((s) => s.at));
  const lastSaid = useRef(newest);
  useEffect(() => {
    if (newest > lastSaid.current) soundManager.effect('pop');
    lastSaid.current = newest;
  }, [newest]);
  const hurry = stage === 'draw' && left > 0 && left <= 10;
  useEffect(() => {
    if (hurry) soundManager.tick(1 - left / 12);
  }, [hurry, left]);

  useEffect(() => {
    if (stage !== 'setup' || !onHostAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'BUTTON') return;
      onHostAction({ type: 'next', turn });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, turn, onHostAction]);

  if (stage === 'setup')
    return (
      <div className={styles.full}>
        <h2>✏️ סדר הציירים</h2>
        <ol className={styles.order}>
          {view.order.map((id, i) => (
            <li key={id} style={{ ['--c' as string]: byId.get(id)?.color }}>
              <i>{i + 1}</i>
              <Avatar value={byId.get(id)?.avatar} color={byId.get(id)?.color} />
              <b dir="auto">{byId.get(id)?.name ?? '?'}</b>
            </li>
          ))}
        </ol>
        <div className={styles.rounds}>
          <span>כמה סיבובים?</span>
          {view.roundOptions.map((n) => (
            <button
              key={n}
              type="button"
              data-on={view.rounds === n ? '' : undefined}
              onClick={() => onHostAction?.({ type: 'rounds', turn, rounds: n })}
            >
              {n}
            </button>
          ))}
          <span className={styles.dim}>{view.totalTurns} ציורים</span>
        </div>
        {onHostAction && (
          <button
            type="button"
            className={styles.next}
            onClick={() => onHostAction({ type: 'next', turn })}
          >
            ▶ מתחילים
          </button>
        )}
        <span className={styles.dim}>מתחילים לבד בעוד {clockText(left)}</span>
      </div>
    );

  if (stage === 'over') {
    const rows: FinalRow[] = [...view.playerIds]
      .sort((a, b) => view.scores[b] - view.scores[a])
      .map((id) => ({
        id,
        place: view.playerIds.filter((x) => view.scores[x] > view.scores[id]).length + 1,
        total: view.scores[id],
      }));
    return (
      <div className={styles.full}>
        <FinalTable title={winnerTitle(rows, byId)} rows={rows} byId={byId} />
      </div>
    );
  }

  const who = byId.get(drawer);
  const others = view.playerIds.filter((id) => id !== drawer);
  return (
    <div className={styles.stage}>
      <header className={styles.band} style={{ ['--c' as string]: who?.color }}>
        <div className={styles.drawer}>
          <Avatar value={who?.avatar} color={who?.color} />
          <span>
            <small>
              ציור {turn + 1} מתוך {view.totalTurns}
            </small>
            <b dir="auto">{who?.name ?? '?'}</b>
          </span>
        </div>
        <div className={styles.word} key={`${stage}:${turn}`}>
          {view.word ? (
            <b className={styles.answer}>{view.word}</b>
          ) : stage === 'word' ? (
            <b className={styles.soft}>מקבל/ת מילה...</b>
          ) : (
            view.blanks.map((n, i) => (
              <span key={i} className={styles.blanks}>
                {Array.from({ length: n }, (_, j) => (
                  <i key={j} />
                ))}
              </span>
            ))
          )}
        </div>
        <div className={styles.clock} data-low={hurry ? '' : undefined}>
          {stage === 'draw' && (
            <>
              <svg viewBox="0 0 100 100" aria-hidden>
                <circle cx="50" cy="50" r="44" />
                <circle
                  cx="50"
                  cy="50"
                  r="44"
                  pathLength="100"
                  strokeDasharray={`${(100 * left) / SKETCH_DRAW_SECONDS} 100`}
                />
              </svg>
              <b>{clockText(left)}</b>
            </>
          )}
        </div>
      </header>

      <div className={styles.middle}>
        <div className={styles.easel}>
          <Board view={view} colour={who?.color} />
          {stage === 'word' && (
            <div className={styles.note}>
              <span>✏️</span>
              <b>
                <i style={{ color: inkOf(who?.color) }}>{who?.name}</i> מתכונן/ת לצייר
              </b>
              <small>מנחשים בטלפון, הכי מהר שאפשר</small>
            </div>
          )}
          {stage === 'skip' && (
            <div className={styles.note}>
              <span>📵</span>
              <b>הטלפון של {who?.name} התנתק</b>
              <small>עוברים לציור הבא, בלי נקודות</small>
            </div>
          )}
          {stage === 'reveal' && (
            <div className={styles.solved}>
              {gotAny ? `ניחשו ${got} מתוך ${others.length}` : 'אף אחד לא ניחש הפעם'}
            </div>
          )}
        </div>
      </div>

      <ol
        className={styles.players}
        data-two={view.playerIds.length > 10 ? '' : undefined}
        style={{
          ['--n' as string]:
            view.playerIds.length > 10
              ? Math.ceil(view.playerIds.length / 2)
              : view.playerIds.length,
        }}
      >
        {view.playerIds.map((id) => {
          const p = byId.get(id);
          const said = view.said[id];
          const has = view.got.includes(id);
          const gain = view.gains?.[id];
          return (
            <li
              key={id}
              style={{ ['--c' as string]: p?.color }}
              data-got={has ? '' : undefined}
              data-draws={id === drawer ? '' : undefined}
              data-off={p && !p.connected ? '' : undefined}
            >
              {stage === 'draw' && said && now - said.at < SKETCH_BUBBLE_SECONDS * 1000 && (
                <span className={styles.bubble} key={said.at} dir="auto">
                  {said.text}
                </span>
              )}
              {gain !== undefined && gain > 0 && (
                <span className={styles.gain}>{ltr(`+${gain}`)}</span>
              )}
              <span className={styles.face}>
                <Avatar value={p?.avatar} color={p?.color} />
                {has && <em>✔</em>}
                {id === drawer && <em data-pen="">✏️</em>}
              </span>
              <span className={styles.who}>
                <b dir="auto">{p?.name ?? '?'}</b>
                <small>{view.scores[id]}</small>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The canvas: every frame it draws a part of what came, so 20 bundles a second flow. */
function Board({ view, colour }: { view: PublicSketchState; colour?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const pen = useRef<HTMLSpanElement | null>(null);
  const [painter, setPainter] = useState<SketchPainter | null>(null);
  // The state from React is behind the feed by up to a second: it only fills an empty one.
  const world = view.world;
  if (world) {
    const cur = sketchBoard();
    const size = (b: typeof cur) => b?.strokes.reduce((n, s) => n + s.p.length, 0) ?? 0;
    if (
      !cur ||
      cur.key !== world.key ||
      world.rev > cur.rev ||
      (world.rev === cur.rev && size(world) > size(cur))
    )
      setSketchBoard(world);
  }
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) setPainter(new SketchPainter(g));
  }, []);
  useEffect(() => {
    if (!painter) return;
    let raf = 0;
    let lastAt = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const b = sketchBoard();
      if (!b) return;
      const behind = painter.behind(b);
      const at = behind ? painter.sync(b, Math.max(1, Math.ceil(behind / 3))) : null;
      if (at) lastAt = t;
      const el = pen.current;
      if (!el) return;
      if (at)
        el.style.transform = `translate(${(at[0] / BOARD_W) * 100}%, ${(at[1] / BOARD_H) * 100}%)`;
      el.style.opacity = t - lastAt < 500 && lastAt ? '1' : '0';
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [painter]);
  return (
    <div className={styles.board}>
      <canvas ref={ref} width={BOARD_W} height={BOARD_H} />
      <span ref={pen} className={styles.pen} style={{ ['--c' as string]: colour }}>
        <i>✏️</i>
      </span>
    </div>
  );
}
