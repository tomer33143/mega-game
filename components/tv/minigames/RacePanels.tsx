'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { MiniScoreRow, PublicPlayer, PublicRaceWorld } from '@/lib/protocol';
import { RACE_COUNTS, RACE_DEFAULT_COUNT } from '@/lib/economy/config';
import { getTrack } from '@/lib/games/race/track';
import { Avatar } from '@/components/avatar';
import { soundManager } from '@/lib/sound';
import { ltr } from '@/lib/ltr';
import styles from './Race.module.css';

/** Stage 17: React around the race: how many races, the track's card, the lights, the live
 * table, the table between races and the podium. */

const MEDAL = ['🥇', '🥈', '🥉'];

/** The track from above, small, with its finish line. */
function TrackMap({ id }: { id: string }) {
  const { d, box, w, start, tan } = useMemo(() => {
    const t = getTrack(id);
    const line = t.pts
      .filter((_, i) => i % 3 === 0)
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    return { d: `${line} Z`, box: t.box, w: t.def.width, start: t.pts[0], tan: t.tan[0] };
  }, [id]);
  return (
    <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} className={styles.map} aria-hidden>
      <path d={d} fill="none" stroke="#fff" strokeWidth={w * 0.86} strokeLinejoin="round" />
      <path d={d} fill="none" stroke="#3d4154" strokeWidth={w * 0.66} strokeLinejoin="round" />
      <path
        d={d}
        fill="none"
        stroke="#ffd23f"
        strokeWidth="0.5"
        strokeDasharray="1.6 1.6"
        className={styles.flow}
      />
      <path
        d={`M${start.x - tan.y * 2} ${start.y + tan.x * 2} L${start.x + tan.y * 2} ${start.y - tan.x * 2}`}
        stroke="#ff3344"
        strokeWidth="1"
      />
    </svg>
  );
}

/** Over the ready screen: the host picks how many races. */
export function RaceSetup({
  world,
  onPick,
}: {
  world: PublicRaceWorld;
  onPick?: (races: number) => void;
}) {
  return (
    <div className={styles.setup}>
      <h2>כמה מרוצים הערב?</h2>
      <div className={styles.counts}>
        {RACE_COUNTS.map((c) => (
          <button
            key={c.races}
            type="button"
            autoFocus={c.races === RACE_DEFAULT_COUNT}
            data-on={world.picked && world.races === c.races ? '' : undefined}
            onClick={() => {
              soundManager.effect('pop');
              onPick?.(c.races);
            }}
          >
            <b>{c.races}</b>
            <span>{c.races === 1 ? 'מרוץ אחד' : 'מרוצים'}</span>
            <small>בערך {c.minutes} דקות</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function TrackCard({ id, laps, next }: { id: string; laps?: number; next?: boolean }) {
  const { def } = getTrack(id);
  return (
    <div className={styles.trackCard} data-next={next ? '' : undefined}>
      <TrackMap id={id} />
      <div>
        <small>{next ? 'המרוץ הבא' : 'המסלול'}</small>
        <h2>{def.name}</h2>
        <p>{def.hint}</p>
        {laps && <em>{laps} הקפות</em>}
      </div>
    </div>
  );
}

/** Three red lights, a silent second, green. */
export function Lights({ world }: { world: PublicRaceWorld }) {
  const [, tick] = useState(0);
  const on = world.moment === 'grid' || (world.moment === 'race' && world.t < 1.6);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => tick((n) => n + 1), 50);
    return () => clearInterval(t);
  }, [on]);
  if (!on) return null;
  const left = (world.momentUntil - Date.now()) / 1000;
  const green = world.moment === 'race' || left <= 0;
  const lit = green ? 3 : left > 3 ? 1 : left > 2 ? 2 : 3;
  // Away from the grid: at the bottom when the race starts at the top.
  const { pts, box } = getTrack(world.track);
  const low = pts[0].y < box.y + box.h / 2;
  return (
    <div
      className={styles.lights}
      data-green={green ? '' : undefined}
      data-low={low ? '' : undefined}
      dir="ltr"
    >
      {[0, 1, 2].map((i) => (
        <i key={i} data-on={i < lit ? '' : undefined} />
      ))}
      {green && <b dir="rtl">סע!</b>}
    </div>
  );
}

/** How much of all the laps a car has behind it, 0..1. */
function lapShare(w: PublicRaceWorld, c: PublicRaceWorld['cars'][number]): number {
  const { pts } = getTrack(w.track);
  return Math.max(0, Math.min(1, (c.lap + c.at / pts.length) / w.laps));
}

/** The live table: rows slide to their place. */
export function RaceList({
  world,
  byId,
}: {
  world: PublicRaceWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const racing = world.moment === 'race';
  // Who has just passed somebody (green) or was passed (red), for a moment.
  const was = useRef(new Map<string, number>());
  const moved = useRef(new Map<string, { up: boolean; at: number }>());
  for (const c of world.cars) {
    const before = was.current.get(c.id);
    if (racing && before !== undefined && before !== c.place && world.t > 3)
      moved.current.set(c.id, { up: c.place < before, at: world.t });
    was.current.set(c.id, c.place);
  }
  // Between races the list is the points, not the last finish.
  const total = [...world.cars].sort((a, b) => b.points - a.points || a.place - b.place);
  return (
    <ol className={styles.list} style={{ ['--rows' as string]: world.cars.length }}>
      {world.cars.map((c) => {
        const p = byId.get(c.id);
        const row = racing ? c.place : total.indexOf(c) + 1;
        const m = moved.current.get(c.id);
        const fresh = racing && m && world.t >= m.at && world.t - m.at < 1.6 ? m : null;
        return (
          <li
            key={c.id}
            style={{
              ['--c' as string]: p?.color ?? '#999',
              transform: `translateY(${(row - 1) * 100}%)`,
            }}
            data-done={racing && c.finished !== null ? '' : undefined}
            data-move={fresh ? (fresh.up ? 'up' : 'down') : undefined}
          >
            <div>
              <b className={styles.place}>{row}</b>
              <span className={styles.face}>
                {p && <Avatar value={p.avatar} color={p.color} />}
              </span>
              <span className={styles.name} dir="auto">
                {p?.name}
              </span>
              {racing && c.finished === null && (
                <span
                  className={styles.lap}
                  style={{ transform: `scaleX(${lapShare(world, c)})` }}
                  aria-hidden
                />
              )}
              <span className={styles.gap}>
                {c.asleep && racing
                  ? '💤'
                  : racing && c.finished !== null
                    ? '🏁'
                    : !racing
                      ? `⭐${c.points}`
                      : c.place === 1
                        ? 'מוביל/ה'
                        : ltr(`+${c.gap.toFixed(1)}`)}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RaceTable({
  world,
  byId,
}: {
  world: PublicRaceWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const rows = [...world.cars].sort((a, b) => a.place - b.place);
  const total = [...world.cars].sort((a, b) => b.points - a.points);
  return (
    <div className={styles.table}>
      <h2>
        🏁 {byId.get(rows[0]?.id)?.name} ניצח/ה במרוץ {world.race}
      </h2>
      <div className={styles.tableRow}>
        <ol className={styles.rows} data-many={rows.length > 8 ? '' : undefined}>
          {rows.map((c, i) => {
            const p = byId.get(c.id);
            return (
              <li
                key={c.id}
                style={{ ['--c' as string]: p?.color, animationDelay: `${i * 0.07}s` }}
              >
                <b className={styles.place}>{MEDAL[i] ?? i + 1}</b>
                <span className={styles.face}>
                  {p && <Avatar value={p.avatar} color={p.color} />}
                </span>
                <span className={styles.name} dir="auto">
                  {p?.name}
                </span>
                <span className={styles.gained}>{ltr(`+${c.gained}`)}</span>
                <span className={styles.total}>
                  {c.points}
                  <small> · מקום {total.findIndex((x) => x.points === c.points) + 1}</small>
                </span>
              </li>
            );
          })}
        </ol>
        {world.nextTrack && <TrackCard id={world.nextTrack} next />}
      </div>
    </div>
  );
}

/** All races are over: three steps, and the rest under them. */
export function RaceFinal({
  board,
  byId,
}: {
  board: MiniScoreRow[];
  byId: Map<string, PublicPlayer>;
}) {
  const place = (r: MiniScoreRow) => board.filter((x) => x.score > r.score).length + 1;
  const steps = [board[1], board[0], board[2]];
  return (
    <div className={styles.table}>
      <h2>🏆 הפודיום</h2>
      <div className={styles.podium} dir="ltr">
        {steps.map((r, i) => {
          if (!r) return null;
          const p = byId.get(r.id);
          const h = [1, 2, 0][i];
          return (
            <div
              key={r.id}
              style={{ ['--c' as string]: p?.color, animationDelay: `${(2 - h) * 0.45}s` }}
              data-h={h}
            >
              <span className={styles.bigFace}>
                {p && <Avatar value={p.avatar} color={p.color} />}
              </span>
              <b dir="auto">{p?.name}</b>
              <i>
                {MEDAL[place(r) - 1]}
                <small>{r.score} נק׳</small>
              </i>
            </div>
          );
        })}
      </div>
      {board.length > 3 && (
        <p className={styles.rest}>
          {board.slice(3).map((r) => (
            <span key={r.id}>
              {place(r)}. {byId.get(r.id)?.name} ({r.score})
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
