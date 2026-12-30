'use client';

import { useEffect, useState } from 'react';
import type {
  PublicMiniState,
  PublicPlayer,
  PublicShooterWorld,
  ShooterMode,
  ShooterRoof,
} from '@/lib/protocol';
import { SHOOTER_TEAM } from '@/lib/economy/config';
import { MAP_NAME, SHOOTER_MAPS } from '@/lib/games/shooter/map';
import { inkOf } from '@/lib/avatar';
import { Avatar } from '@/components/avatar';
import { soundManager } from '@/lib/sound';
import { FinalTable } from '../FinalTable';
import { roofPicture } from './roofs';
import { TEAM_COLOR } from './teamColor';
import soccer from './Soccer.module.css';
import styles from './Shooter.module.css';

/** Stage 23: React over the roof: which fight and where, the table after a round, the end. */

type ById = Map<string, PublicPlayer>;
const TEAM = { red: 'האדומים', blue: 'הכחולים' } as const;

const MODES: Array<{ id: ShooterMode; icon: string; name: string; text: string }> = [
  { id: 'solo', icon: '🎯', name: 'כל אחד לעצמו', text: 'נקודה על כל פגיעה · חוזרים אחרי פסילה' },
  {
    id: 'teams',
    icon: '🛡️',
    name: 'קבוצות',
    text: `${SHOOTER_TEAM.hearts} חיים · הטוב מ-${SHOOTER_TEAM.rounds} סיבובים`,
  },
];

export function ShooterSetup({
  mode,
  picked,
  canTeams,
  roof,
  onAction,
}: {
  mode: ShooterMode;
  picked: boolean;
  canTeams: boolean;
  roof: ShooterRoof;
  onAction?: (action: unknown) => void;
}) {
  // The pictures are drawn in the browser, after the first paint.
  const [pictures, setPictures] = useState<Partial<Record<ShooterRoof, string>>>({});
  useEffect(() => {
    let i = 0;
    const t = setInterval(() => {
      const id = SHOOTER_MAPS[i++];
      if (!id) return clearInterval(t);
      setPictures((p) => ({ ...p, [id]: roofPicture(id) }));
    }, 60);
    return () => clearInterval(t);
  }, []);
  return (
    <>
      {canTeams && (
        <div className={soccer.modes} role="group" aria-label="סוג המשחק">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              autoFocus={m.id === 'solo'}
              data-on={picked && mode === m.id ? '' : undefined}
              onClick={() => {
                soundManager.effect('pop');
                onAction?.({ type: 'mode', mode: m.id });
              }}
            >
              <i>{m.icon}</i>
              <b>{m.name}</b>
              <small>{m.text}</small>
              {picked && mode === m.id && <em>✓</em>}
            </button>
          ))}
        </div>
      )}
      <div className={styles.roofs} role="group" aria-label="איזה גג">
        {(['any', ...SHOOTER_MAPS] as const).map((id) => (
          <button
            key={id}
            type="button"
            data-on={roof === id ? '' : undefined}
            onClick={() => {
              soundManager.effect('pop');
              onAction?.({ type: 'roof', roof: id });
            }}
          >
            <span
              className={styles.picture}
              style={pictures[id] ? { backgroundImage: `url(${pictures[id]})` } : undefined}
            >
              {id === 'any' && '🎲'}
            </span>
            {id === 'any' ? 'הפתעה' : MAP_NAME[id]}
          </button>
        ))}
      </div>
    </>
  );
}

/** Rounds won, as dots up to the three that win. */
export function RoundDots({ n }: { n: number }) {
  return (
    <em className={styles.dots}>
      {Array.from({ length: SHOOTER_TEAM.toWin }, (_, i) => (
        <u key={i} data-on={i < n ? '' : undefined} />
      ))}
    </em>
  );
}

function Face({ p }: { p?: PublicPlayer }) {
  return <span className={styles.face}>{p && <Avatar value={p.avatar} color={p.color} />}</span>;
}

/** Between the rounds: who took it, who was left standing, and who hit the most. */
export function ShooterRound({
  world,
  byId,
  now,
}: {
  world: PublicShooterWorld;
  byId: ById;
  now: number;
}) {
  const side = world.roundWon;
  if (!side) return null;
  const left = world.players.filter((p) => p.alive && p.team === side);
  const top = [...world.players].sort((a, b) => b.roundHits - a.roundHits)[0];
  const best = top && top.roundHits > 0 ? byId.get(top.id) : undefined;
  return (
    <div
      className={styles.round}
      style={{ ['--team' as string]: TEAM_COLOR[side] }}
      data-done={world.winner ? '' : undefined}
    >
      <small>
        סיבוב {world.round} מתוך {world.rounds}
      </small>
      <b className={styles.took}>
        {world.winner ? `🏆 ${TEAM[side]} ניצחו!` : `${TEAM[side]} לקחו את הסיבוב!`}
      </b>
      <p className={styles.score} dir="ltr">
        <i style={{ background: TEAM_COLOR.red }}>{world.score.red}</i> :{' '}
        <i style={{ background: TEAM_COLOR.blue }}>{world.score.blue}</i>
      </p>
      <div className={styles.facts}>
        {left.length > 0 ? (
          <span>
            נשארו על הגג:
            {left.map((p) => (
              <span key={p.id} className={styles.who}>
                <Face p={byId.get(p.id)} />
                <b style={{ color: inkOf(byId.get(p.id)?.color) }}>{byId.get(p.id)?.name}</b>❤️
                {p.hp}
              </span>
            ))}
          </span>
        ) : (
          <span>נפלו יחד! הסיבוב הולך למי שפגעו יותר</span>
        )}
        {best && (
          <span>
            הכי הרבה פגיעות:
            <span className={styles.who}>
              <Face p={best} />
              <b style={{ color: inkOf(best.color) }}>{best.name}</b>🎯{top.roundHits}
            </span>
          </span>
        )}
      </div>
      {!world.winner && (
        <small>
          {Math.max(world.score.red, world.score.blue) === SHOOTER_TEAM.toWin - 1
            ? 'עוד ניצחון אחד וזה נגמר · '
            : ''}
          הסיבוב הבא בעוד {Math.max(1, Math.ceil((world.momentUntil - now) / 1000))}
        </small>
      )}
    </div>
  );
}

/** Everybody loses hearts from here: the round went on too long. */
export function ShooterStorm({ at, now }: { at: number; now: number }) {
  if (!at || now < at - 5000) return null;
  return (
    <div className={styles.storm} data-on={now >= at ? '' : undefined}>
      {now < at
        ? `⚠️ בעוד ${Math.ceil((at - now) / 1000)} כולם מתחילים לאבד חיים`
        : `💔 חיים יורדים לכולם כל ${SHOOTER_TEAM.stormEvery} שניות!`}
    </div>
  );
}

export function ShooterTeamsFinal({ view, byId }: { view: PublicMiniState; byId: ById }) {
  const w = view.world as PublicShooterWorld;
  const { score } = w;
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
        💥 {r.kills} · 💀 {r.deaths}
      </>
    ),
  }));
  return (
    <FinalTable
      title={
        winner ? (
          <span className={styles.win} style={{ ['--team' as string]: TEAM_COLOR[winner] }}>
            🏆 {TEAM[winner]} ניצחו!
          </span>
        ) : (
          '🤝 תיקו!'
        )
      }
      rows={rows}
      byId={byId}
    >
      <p className={styles.score} dir="ltr">
        <i style={{ background: TEAM_COLOR.red }}>{score.red}</i> :{' '}
        <i style={{ background: TEAM_COLOR.blue }}>{score.blue}</i>
      </p>
    </FinalTable>
  );
}
