'use client';

import { inkOf } from '@/lib/avatar';
import type { PublicMiniState, PublicPlayer, PublicVolleyWorld } from '@/lib/protocol';
import { FinalTable } from '../FinalTable';
import { TEAM_COLOR } from './teamColor';
import flag from './Flag.module.css';
import styles from './Volley.module.css';

/** Stage 22: React over the volleyball court: the point, who serves, match point, the end. */

const TEAM = { red: 'האדומים', blue: 'הכחולים' } as const;
const HOW = {
  spike: '🔥 הנחתה',
  block: '🧱 חסימה',
  ace: '⚡ אייס',
  floor: '🏐 נקודה',
} as const;

export function VolleyOverlay({
  world: w,
  byId,
}: {
  world: PublicVolleyWorld;
  byId: Map<string, PublicPlayer>;
}) {
  const name = (id: string) => (
    <i style={{ color: inkOf(byId.get(id)?.color) }}>{byId.get(id)?.name ?? ''}</i>
  );
  const p = w.lastPoint;
  return (
    <>
      {w.moment === 'point' && p && (
        <div
          key={p.at}
          className={styles.point}
          style={{ ['--team' as string]: TEAM_COLOR[p.team] }}
        >
          <b>{HOW[p.kind]}!</b>
          <span>
            {p.by ? (
              <>
                {name(p.by)}
                {p.assist && <> · הרמה: {name(p.assist)}</>}
              </>
            ) : (
              <>הכדור נפל אצל {TEAM[p.team === 'red' ? 'blue' : 'red']}</>
            )}
          </span>
          <small dir="ltr">
            <u style={{ background: TEAM_COLOR.red }}>{w.score.red}</u> :{' '}
            <u style={{ background: TEAM_COLOR.blue }}>{w.score.blue}</u>
          </small>
        </div>
      )}
      {w.moment === 'serve' && w.server && (
        <div className={styles.serve} style={{ ['--team' as string]: TEAM_COLOR[w.side] }}>
          🏐 {name(w.server)} פותח/ת
        </div>
      )}
      {w.matchPoint && w.moment !== 'point' && (
        <div className={flag.golden}>🏆 נקודת ניצחון ל{TEAM[w.matchPoint]}!</div>
      )}
    </>
  );
}

export function VolleyFinal({
  view,
  byId,
}: {
  view: PublicMiniState;
  byId: Map<string, PublicPlayer>;
}) {
  const w = view.world as PublicVolleyWorld;
  const { score } = w;
  const winner =
    w.winner ?? (score.red === score.blue ? null : score.red > score.blue ? 'red' : 'blue');
  const by = new Map(w.players.map((p) => [p.id, p]));
  const rows = view.board.map((r) => {
    const p = by.get(r.id);
    return {
      id: r.id,
      place: 1 + view.board.filter((o) => o.score > r.score).length,
      total: `+${r.score}`,
      note: (
        <>
          <span
            className={flag.teamDot}
            style={{ background: TEAM_COLOR[view.teams?.[r.id] ?? 'red'] }}
          />
          🔥 {p?.spikes ?? 0} · 🧱 {p?.blocks ?? 0} · 🙌 {p?.assists ?? 0} · 🤿 {p?.saves ?? 0}
        </>
      ),
    };
  });
  return (
    <FinalTable
      title={
        winner ? (
          <span style={{ color: TEAM_COLOR[winner] }} className={flag.win}>
            🏆 {TEAM[winner]} ניצחו!
          </span>
        ) : (
          '🤝 תיקו!'
        )
      }
      rows={rows}
      byId={byId}
    >
      <p className={flag.finalScore} dir="ltr">
        <b style={{ background: TEAM_COLOR.red }}>{score.red}</b> :{' '}
        <b style={{ background: TEAM_COLOR.blue }}>{score.blue}</b>
      </p>
    </FinalTable>
  );
}
