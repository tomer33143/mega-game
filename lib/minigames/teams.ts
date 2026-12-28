import { isBotId } from '@/lib/evening/games';
import type { SoccerSide } from '@/lib/protocol/minigames';
import { StepRandom } from './core';

/** Two teams on one pitch (soccer, capture the flag): picking sides, and keeping it fair. */

export interface TeamWorld {
  /** The random state (used only to split). */
  rs: number;
  players: Record<string, { id: string; seat: number; team: SoccerSide }>;
}

export const other = (t: SoccerSide): SoccerSide => (t === 'red' ? 'blue' : 'red');

export const teamOf = (world: TeamWorld, side: SoccerSide) =>
  Object.values(world.players)
    .filter((f) => f.team === side)
    .sort((a, b) => a.seat - b.seat)
    .map((f) => f.id);

/** Someone on both sides: a game in play can go on. */
export const bothSides = (world: TeamWorld): boolean =>
  teamOf(world, 'red').length > 0 && teamOf(world, 'blue').length > 0;

/** null when the teams may start: neither empty, at most one apart. */
export function soccerTeamsProblem(world: TeamWorld): string | null {
  const r = teamOf(world, 'red').length;
  const b = teamOf(world, 'blue').length;
  if (!r || !b) return 'כולם באותה קבוצה, צריך להתחלק לשתיים';
  if (Math.abs(r - b) >= 2)
    return `${Math.max(r, b)} מול ${Math.min(r, b)} זה לא הוגן: מישהו/י עובר/ת לקבוצה ה${r > b ? 'כחולה' : 'אדומה'}`;
  return null;
}

/**
 * A random fair split: people spread evenly over the two teams first, then bots fill
 * the smaller team (so two people never end up alone against a team of bots).
 */
export function splitTeams<W extends TeamWorld>(world: W): W {
  const rand = new StepRandom(world.rs);
  const ids = Object.keys(world.players).sort();
  const shuffle = (a: string[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand.int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const people = shuffle(ids.filter((id) => !isBotId(id)));
  const bots = shuffle(ids.filter(isBotId));
  const count = { red: 0, blue: 0 };
  const players = { ...world.players };
  let next: SoccerSide = rand.r() < 0.5 ? 'red' : 'blue';
  for (const id of [...people, ...bots]) {
    const side: SoccerSide =
      count.red === count.blue ? next : count.red < count.blue ? 'red' : 'blue';
    if (count.red === count.blue) next = other(next);
    count[side] += 1;
    players[id] = { ...players[id], team: side };
  }
  return { ...world, rs: rand.rs, players };
}

/** Evens out unfair teams before the kick-off: bots move first, then the last seats. */
export function evenTeams<W extends TeamWorld>(world: W): W {
  if (!soccerTeamsProblem(world)) return world;
  const players = { ...world.players };
  const size = (s: SoccerSide) => Object.values(players).filter((f) => f.team === s).length;
  for (let guard = 0; guard < 20; guard++) {
    const r = size('red');
    const b = size('blue');
    if (r && b && Math.abs(r - b) <= 1) break;
    const big: SoccerSide = r > b ? 'red' : 'blue';
    const move = Object.values(players)
      .filter((f) => f.team === big)
      .sort((a, c) => Number(isBotId(c.id)) - Number(isBotId(a.id)) || c.seat - a.seat)[0];
    if (!move) break;
    players[move.id] = { ...move, team: other(big) };
  }
  return { ...world, players };
}

export function setTeam<W extends TeamWorld>(world: W, id: string, team: SoccerSide): W {
  const f = world.players[id];
  if (!f || f.team === team) return world;
  return { ...world, players: { ...world.players, [id]: { ...f, team } } };
}
