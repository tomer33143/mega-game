'use client';

import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/avatar';
import { inkOf } from '@/lib/avatar';
import { LIVE_MOMENTS } from '@/lib/economy/config';
import type {
  PublicMiniState,
  PublicPlayer,
  PublicRaceWorld,
  PublicVolleyWorld,
} from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { FinalTable, winnerTitle } from '../FinalTable';
import styles from './LiveMoments.module.css';

/**
 * What a commentator would shout over a live game: a new leader, two in a row, the last lap,
 * a long rally, the last ten seconds. Read from the views, like the sounds: the engines do
 * not know of it.
 */

interface Call {
  key: number;
  icon: string;
  who?: string;
  text: string;
}

/** The leader alone, or null (a tie, or nobody scored). */
export function leaderOf(view: PublicMiniState): string | null {
  const [a, b] = view.board;
  if (!a || a.score <= 0 || a.score === b?.score) return null;
  return a.id;
}

export function LiveMoments({
  view,
  left,
  byId,
}: {
  view: PublicMiniState;
  /** Milliseconds on the round's clock (null: it has none). */
  left: number | null;
  byId: Map<string, PublicPlayer>;
}) {
  const [call, setCall] = useState<Call | null>(null);
  const next = useRef(0);
  const say = (icon: string, text: string, who?: string) => {
    setCall({ key: next.current++, icon, text, who });
    soundManager.effect('pop');
  };
  useEffect(() => {
    if (!call) return;
    const t = setTimeout(() => setCall(null), LIVE_MOMENTS.showMs);
    return () => clearTimeout(t);
  }, [call]);

  const playing = view.phase === 'play';
  const board = view.kind === 'snake' || view.kind === 'shooter';

  // A new leader. Not in the opening seconds, when everybody is.
  const leader = playing && board && view.fight !== 'teams' ? leaderOf(view) : null;
  const led = useRef<string | null>(null);
  useEffect(() => {
    if (!leader || leader === led.current) return;
    const was = led.current;
    led.current = leader;
    if (was && Date.now() - view.startedAt > LIVE_MOMENTS.leaderAfterMs)
      say('👑', 'עובר/ת להובלה!', leader);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leader]);

  // Two, three, four in a row by the same hand.
  const events = (view.world as { events?: Array<{ at: number; killer?: string | null }> })?.events;
  const lastKill = board && events?.length ? events[events.length - 1] : null;
  const streak = useRef<{ id: string; n: number; at: number } | null>(null);
  const killAt = lastKill?.at ?? 0;
  useEffect(() => {
    if (!lastKill?.killer) return;
    const s = streak.current;
    const again = s && s.id === lastKill.killer && killAt - s.at < LIVE_MOMENTS.comboMs;
    streak.current = { id: lastKill.killer, n: again ? s.n + 1 : 1, at: killAt };
    const n = streak.current.n;
    if (n >= 2)
      say('⚡', n === 2 ? 'שניים ברצף!' : n === 3 ? 'שלושה ברצף!!' : `${n} ברצף!!!`, s!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [killAt]);

  // The last lap.
  const race = view.kind === 'race' ? (view.world as PublicRaceWorld | undefined) : undefined;
  const front = race?.cars.find((c) => c.place === 1);
  const last =
    !!race && race.moment === 'race' && race.laps > 1 && (front?.lap ?? 0) === race.laps - 1;
  useEffect(() => {
    if (last) say('🏁', 'נכנס/ת להקפה האחרונה!', front?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  const vw = view.kind === 'volleyball' ? (view.world as PublicVolleyWorld | undefined) : undefined;
  const rally = vw?.moment === 'rally' ? vw.crossings : 0;
  const secs = left !== null ? Math.ceil(left / 1000) : null;
  const p = call?.who ? byId.get(call.who) : null;
  return (
    <>
      {playing && secs !== null && secs > 0 && secs <= 10 && view.kind !== 'soccer' && (
        <>
          <div className={styles.edge} aria-hidden />
          <div className={styles.last} key={secs} aria-hidden>
            {secs}
          </div>
        </>
      )}
      {playing && rally >= LIVE_MOMENTS.rallyFrom && (
        <div className={styles.rally} key={rally}>
          <b>{rally}</b> מעל הרשת
        </div>
      )}
      {playing && call && (
        <div
          key={call.key}
          className={styles.call}
          style={{ ['--c' as string]: p?.color ?? '#ffcc33' }}
        >
          <span aria-hidden>{call.icon}</span>
          {p && (
            <>
              <i>
                <Avatar value={p.avatar} color={p.color} />
              </i>
              <b style={{ color: inkOf(p.color) }}>{p.name}</b>
            </>
          )}
          {call.text}
        </div>
      )}
    </>
  );
}

/** The end of the snakes and of the roof: everybody by place, and what they did. */
export function BoardFinal({
  view,
  byId,
}: {
  view: PublicMiniState;
  byId: Map<string, PublicPlayer>;
}) {
  const snake = view.kind === 'snake';
  const rows = view.board.map((r) => ({
    id: r.id,
    place: 1 + view.board.filter((o) => o.score > r.score).length,
    total: r.score < 0 ? `−${-r.score}` : r.score,
    note: snake ? `⚔️ ${r.kills}` : `🎯 ${r.kills} · 💀 ${r.deaths}`,
  }));
  return (
    <FinalTable
      title={winnerTitle(rows, byId, snake ? 'הנחש הכי ארוך!' : 'שולט/ת בגג!')}
      rows={rows}
      byId={byId}
    />
  );
}
