'use client';

import { inkOf } from '@/lib/avatar';
import type { PublicFlagWorld, PublicMiniState, PublicPlayer } from '@/lib/protocol';
import { FLAG_WIN_SCORE } from '@/lib/economy/config';
import { FinalTable } from '../FinalTable';
import { TEAM_COLOR } from './drawSoccer';
import styles from './Flag.module.css';

/** Stage 18: React over the capture the flag pitch: the alarm, the points, the end. */

const TEAM = { red: 'האדומים', blue: 'הכחולים' } as const;

export function FlagOverlay({
  world,
  byId,
  now,
}: {
  world: PublicFlagWorld;
  byId: Map<string, PublicPlayer>;
  now: number;
}) {
  const point = world.events.filter((e) => e.kind === 'point' && now - e.at < 2200).slice(-1)[0];
  const robbed = (['red', 'blue'] as const).filter((s) => world.flags[s].holder);
  const name = (id: string) => (
    <i style={{ color: inkOf(byId.get(id)?.color) }}>{byId.get(id)?.name ?? ''}</i>
  );
  return (
    <>
      {robbed.map((s) => (
        <div
          key={s}
          className={styles.alarm}
          data-both={robbed.length > 1 ? s : undefined}
          style={{ ['--team' as string]: TEAM_COLOR[s] }}
        />
      ))}
      {!point && robbed.length > 0 && (
        <div className={styles.news}>
          {robbed.map((s) => (
            <span
              key={s}
              style={{ ['--team' as string]: TEAM_COLOR[s === 'red' ? 'blue' : 'red'] }}
            >
              🚨 {name(world.flags[s].holder!)} עם הדגל של {TEAM[s]}!
            </span>
          ))}
        </div>
      )}
      {point && (
        <div
          className={styles.point}
          key={point.at}
          style={{ ['--team' as string]: TEAM_COLOR[point.team] }}
        >
          <b>🚩 נקודה!</b>
          <span>
            {name(point.by)} הביא/ה דגל ל{TEAM[point.team].slice(1)}
          </span>
        </div>
      )}
      {world.helped && !world.golden && !world.done && (
        <div className={styles.helped} style={{ ['--team' as string]: TEAM_COLOR[world.helped] }}>
          ⚡ {TEAM[world.helped]} בחיסרון, אז הם מהירים יותר וחוזרים מהר
        </div>
      )}
      {world.golden && !world.done && <div className={styles.golden}>⚡ הדגל הבא מנצח!</div>}
    </>
  );
}

export function FlagScoreDots({ n }: { n: number }) {
  return (
    <em className={styles.dots}>
      {Array.from({ length: FLAG_WIN_SCORE }, (_, i) => (
        <u key={i} data-on={i < n ? '' : undefined} />
      ))}
    </em>
  );
}

export function FlagFinal({
  view,
  byId,
}: {
  view: PublicMiniState;
  byId: Map<string, PublicPlayer>;
}) {
  const w = view.world as PublicFlagWorld;
  const score = w.score;
  const winner =
    w.winner ?? (score.red === score.blue ? null : score.red > score.blue ? 'red' : 'blue');
  const rows = view.board.map((r) => ({
    id: r.id,
    place: 1 + view.board.filter((o) => o.score > r.score).length,
    total: `+${r.score}`,
    note: (
      <>
        <span
          className={styles.teamDot}
          style={{ background: TEAM_COLOR[view.teams?.[r.id] ?? 'red'] }}
        />
        🚩 {r.now} · ✋ {r.kills}
      </>
    ),
  }));
  return (
    <FinalTable
      title={
        winner ? (
          <span style={{ color: TEAM_COLOR[winner] }} className={styles.win}>
            🏆 {TEAM[winner]} ניצחו!
          </span>
        ) : (
          '🤝 תיקו!'
        )
      }
      rows={rows}
      byId={byId}
    >
      <p className={styles.finalScore} dir="ltr">
        <b style={{ background: TEAM_COLOR.red }}>{score.red}</b> :{' '}
        <b style={{ background: TEAM_COLOR.blue }}>{score.blue}</b>
      </p>
    </FinalTable>
  );
}
