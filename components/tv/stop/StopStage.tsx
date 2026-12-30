'use client';

import React, { useEffect, useRef } from 'react';
import { Avatar } from '@/components/avatar';
import { watchSize } from '@/components/ui/watchSize';
import { STOP_COUNT_SECONDS, STOP_HIDE_MS, STOP_REVEAL } from '@/lib/economy/config';
import { ltr } from '@/lib/ltr';
import type { PublicPlayer, PublicStopState, StopResult } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { tableMusic } from '@/lib/sound/music';
import { startWind } from '@/lib/sound/wind';
import { FinalTable, winnerTitle, type FinalRow } from '../FinalTable';
import { cs, StopPainter } from './drawStop';
import styles from './Stop.module.css';

type ById = Map<string, PublicPlayer>;

/**
 * Stage 18, עצירה מושלמת on the TV: the target, the timer that hides, a quiet wait, and
 * the reveal on one time axis. While the timer is hidden there is no music, no clock and
 * nothing that blinks: only wind.
 */
export function StopStage({
  view,
  players,
  pausedAt,
}: {
  view: PublicStopState;
  players: PublicPlayer[];
  /** The game is paused since then: the picture stands still. */
  pausedAt?: number | null;
}) {
  const byId: ById = new Map(players.map((p) => [p.id, p]));
  const { stage, round, runAt, hiddenAt } = view;
  const paused = !!pausedAt;
  const quiet = stage === 'lead' || stage === 'wait';

  useEffect(() => {
    if (quiet) {
      tableMusic.stop();
      return startWind(soundManager.isMuted());
    }
    tableMusic.setFlavor('rules');
    tableMusic.setMood('lounge');
    return undefined;
  }, [quiet]);
  useEffect(() => () => tableMusic.stop(), []);

  // 3, 2, 1, go, and the sound of the hiding: at their own moments on the clock.
  useEffect(() => {
    if (paused) return;
    const at = (t: number, fn: () => void) =>
      t > Date.now() - 80 ? setTimeout(fn, Math.max(0, t - Date.now())) : null;
    const timers = [
      ...Array.from({ length: STOP_COUNT_SECONDS }, (_, i) =>
        at(runAt - (STOP_COUNT_SECONDS - i) * 1000, () => soundManager.effect('count')),
      ),
      at(runAt, () => soundManager.effect('go')),
      at(hiddenAt - STOP_HIDE_MS, () =>
        soundManager.effect(
          view.effect === 'shatter' ? 'slash' : view.effect === 'paint' ? 'pop' : 'whoosh',
        ),
      ),
    ];
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [runAt, hiddenAt, paused, view.effect]);

  // The nearest press of the game, told only after its round's reveal.
  const near = useRef<{ id: string; off: number } | null>(null);
  const first = view.results?.[0];
  const firstOff = first?.diff == null ? null : Math.abs(first.diff);
  useEffect(() => {
    if (!first || firstOff === null) return;
    if (firstOff < (near.current?.off ?? Infinity)) near.current = { id: first.id, off: firstOff };
  }, [first, firstOff]);

  if (stage === 'over') {
    const rows: FinalRow[] = [...view.playerIds]
      .sort((a, b) => view.scores[b] - view.scores[a] || view.off[a] - view.off[b])
      .map((id, _, all) => ({
        id,
        place:
          all.filter(
            (x) =>
              view.scores[x] > view.scores[id] ||
              (view.scores[x] === view.scores[id] && view.off[x] < view.off[id]),
          ).length + 1,
        total: view.scores[id],
        note: `סטייה ${cs(view.off[id])} שנ׳`,
      }));
    return (
      <div className={styles.stage}>
        <FinalTable title={winnerTitle(rows, byId)} rows={rows} byId={byId} />
      </div>
    );
  }

  return (
    <div className={styles.stage}>
      <header className={styles.band}>
        <span>
          סיבוב {round} מתוך {view.rounds}
        </span>
        <b>
          <small>עוצרים ב-</small>
          {ltr(cs(view.target))}
          <small>שניות</small>
        </b>
        <span>
          {view.stopAfterRound
            ? '🚪 הסיבוב האחרון'
            : stage !== 'reveal' &&
              near.current &&
              `🏅 הכי קרוב: ${byId.get(near.current.id)?.name ?? ''} ${ltr(cs(near.current.off))}`}
        </span>
      </header>
      {stage === 'reveal' && view.results ? (
        <Reveal key={round} view={view} results={view.results} byId={byId} />
      ) : (
        <Timer view={view} pausedAt={pausedAt ?? null} />
      )}
    </div>
  );
}

function Timer({ view, pausedAt }: { view: PublicStopState; pausedAt: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ view, pausedAt });
  live.current = { view, pausedAt };
  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const painter = new StopPainter();
    let size = { w: 1, h: 1 };
    const unwatch = watchSize(box.current!, (w, h, dpr) => {
      const k = Math.min(dpr, 2560 / Math.max(1, w));
      size = { w: w * k, h: h * k };
      c.width = Math.round(size.w);
      c.height = Math.round(size.h);
    });
    let raf = 0;
    const loop = () => {
      const { view: v, pausedAt: p } = live.current;
      painter.paint(g, size.w, size.h, {
        now: p ?? Date.now(),
        runAt: v.runAt,
        hiddenAt: v.hiddenAt,
        target: v.target,
        effect: v.effect,
        round: v.round,
      });
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      unwatch();
    };
  }, []);
  return (
    <div className={styles.screen} ref={box}>
      <canvas ref={canvas} />
      <p>{view.stage === 'wait' ? 'לוחצים בטלפון כשמגיע הרגע' : ''}</p>
    </div>
  );
}

/** Near the target every hundredth is seen, far from it seconds are close together. */
const bend = (cs: number) => Math.log1p(cs / 12);

function Reveal({
  view,
  results,
  byId,
}: {
  view: PublicStopState;
  results: StopResult[];
  byId: ById;
}) {
  const n = results.length;
  const far = Math.max(100, ...results.map((r) => Math.abs(r.diff ?? 0)));
  const place = (diff: number) => 50 + (Math.sign(diff) * bend(Math.abs(diff)) * 44) / bend(far);
  /** The farthest lands first. */
  const landAt = (i: number) => STOP_REVEAL.start + (n - 1 - i) * STOP_REVEAL.each;
  const pointsAt = STOP_REVEAL.start + n * STOP_REVEAL.each + 0.4;
  const age = Math.max(0, (Date.now() - view.stageStartedAt) / 1000);

  useEffect(() => {
    const later = (s: number, fn: () => void) =>
      s >= age ? setTimeout(fn, (s - age) * 1000) : null;
    const timers = [
      later(0, () => soundManager.effect('drumroll')),
      ...results.map((r, i) =>
        later(landAt(i) + 0.28, () => soundManager.effect(r.bull ? 'bull' : 'land')),
      ),
      later(pointsAt, () => soundManager.effect(results.some((r) => r.bull) ? 'cheer' : 'shimmer')),
    ];
    return () => timers.forEach((t) => t && clearTimeout(t));
    // Once per reveal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ticks = [10, 50, 100, 300, 1000].filter((t) => t <= far);
  return (
    <div className={styles.reveal} data-many={n > 8 ? '' : undefined}>
      <div className={styles.axis} dir="ltr" aria-hidden>
        <div className={styles.lane}>
          <i
            className={styles.bullBand}
            style={{ left: `${place(-10)}%`, width: `${place(10) - place(-10)}%` }}
          />
          {ticks.flatMap((t) =>
            [-t, t].map((d) => (
              <span key={d} style={{ left: `${place(d)}%` }}>
                <small>
                  {d < 0 ? '−' : '+'}
                  {t < 100 ? t / 100 : Math.round(t / 100)}
                </small>
              </span>
            )),
          )}
          <span data-target="" style={{ left: '50%' }}>
            <small>{cs(view.target)}</small>
          </span>
        </div>
      </div>
      <ol>
        {results.map((r, i) => {
          const p = byId.get(r.id);
          const x = r.diff === null ? 50 : place(r.diff);
          // The label sits on the outer side, unless there is no room there.
          const right = r.diff !== null && (r.diff >= 0 ? x < 74 : x < 26);
          return (
            <li key={r.id} style={{ ['--c' as string]: p?.color ?? '#999' }}>
              <span className={styles.who}>
                <Avatar value={p?.avatar} color={p?.color} />
                <b dir="auto">{p?.name ?? '?'}</b>
              </span>
              <div className={styles.track} dir="ltr">
                {r.diff === null ? (
                  <em
                    className={styles.none}
                    dir="rtl"
                    style={{ animationDelay: `${landAt(i) - age}s` }}
                  >
                    לא לחצ/ה
                  </em>
                ) : (
                  <span
                    className={styles.pin}
                    data-bull={r.bull ? '' : undefined}
                    data-side={right ? 'right' : 'left'}
                    style={{ left: `${x}%`, animationDelay: `${landAt(i) - age}s` }}
                  >
                    <Avatar value={p?.avatar} color={p?.color} />
                    <b>
                      {cs(r.time!)}
                      <small>
                        {r.diff < 0 ? '−' : '+'}
                        {cs(Math.abs(r.diff))}
                      </small>
                      {r.bull && <i dir="rtl">🎯 בול!</i>}
                    </b>
                  </span>
                )}
              </div>
              <span className={styles.points} style={{ animationDelay: `${pointsAt - age}s` }}>
                <b dir="ltr">+{r.points}</b>
                <small>{view.scores[r.id]}</small>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
