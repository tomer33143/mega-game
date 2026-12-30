import {
  BOT_MINI_DECIDE_MS,
  MINI_READY_SECONDS,
  SHOOTER_ARENA,
  SHOOTER_HP,
  SHOOTER_POINTS,
  SHOOTER_READY_SECONDS,
  SHOOTER_ROUND_SECONDS,
  SHOOTER_TEAM,
  SHOOTER_TEAM_POINTS,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateShooterState,
  PublicMiniState,
  PublicShooterWorld,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { HOST_ID } from '@/lib/games/clue/module';
import { bothSides, other, soccerTeamsProblem, type TeamWorld } from '@/lib/minigames/teams';
import { without } from '@/lib/games/leave';
import {
  aimAt,
  canTeams,
  closeWorld,
  inTeams,
  mapOf,
  moveTo,
  newShooterWorld,
  setMode,
  setRoof,
  Shooter,
  ShooterWorld,
  split,
  startShooterWorld,
  stepRoof,
  stillStanding,
} from './engine';
import { isShooterMap } from './map';

/**
 * Stage 11: the shooter as a game module (the round is shared, `lib/minigames/round.ts`).
 * Stage 23: six roofs, and two kinds of fight. The TV picks (in a full evening the game
 * does): everybody for themselves, where every hit is a point, or two teams over rounds.
 */

export type ShooterState = RoundState<ShooterWorld>;
export type PublicShooterState = PublicMiniState<PublicShooterWorld>;

/** A point for every hit on somebody else (more with a missile or a bomb), one less for a death. */
export const shooterPoints = (p: Shooter | undefined): number =>
  p ? (p.hits ?? 0) * SHOOTER_POINTS.hit + (p.extra ?? 0) + p.deaths * SHOOTER_POINTS.death : 0;

/** Ahead in rounds (the winners, once there are three). */
const ahead = (w: ShooterWorld) => {
  const s = w.score ?? { red: 0, blue: 0 };
  return w.winner ?? (s.red === s.blue ? null : s.red > s.blue ? 'red' : 'blue');
};

/** What a player is worth in the prize: in teams mostly the win, then rounds and knock outs. */
function pointsOf(w: ShooterWorld, id: string): number {
  const p = w.players[id];
  if (!inTeams(w)) return shooterPoints(p);
  if (!p?.team) return 0;
  const T = SHOOTER_TEAM_POINTS;
  return (ahead(w) === p.team ? T.win : 0) + (w.score?.[p.team] ?? 0) * T.round + p.kills * T.ko;
}

const asTeams = (w: ShooterWorld) => w as ShooterWorld & TeamWorld;
const bad = () => Object.assign(new Error('BAD_ACTION'), { code: 'BAD_ACTION' });

/** The longest a game in teams can take: every round goes into the storm, with extra hearts. */
const LONGEST_TEAMS =
  SHOOTER_TEAM.rounds *
  (SHOOTER_TEAM.countdown +
    SHOOTER_TEAM.table +
    SHOOTER_TEAM.stormAfter +
    SHOOTER_TEAM.stormEvery * SHOOTER_TEAM.hearts * 3);

function board(world: ShooterWorld, ids: string[]): MiniScoreRow[] {
  const teams = inTeams(world);
  return ids
    .map((id) => {
      const p = world.players[id];
      return {
        id,
        score: pointsOf(world, id),
        // The column of hits (the points), not only of last hits. In teams: rivals put out.
        kills: (teams ? p?.kills : p?.hits) ?? 0,
        deaths: p?.deaths ?? 0,
        now: p?.alive ? p.hp : 0,
        alive: !!p?.alive,
      };
    })
    .sort((a, b) => b.score - a.score || b.kills - a.kills);
}

export const shooterModule = makeRealtimeModule<
  ShooterWorld,
  PublicShooterWorld,
  PrivateShooterState
>({
  id: 'shooter',
  // With fewer than two against two there is nothing to pick, so nothing to wait for.
  readySeconds: (n) => (n < SHOOTER_TEAM.minPlayers ? MINI_READY_SECONDS : SHOOTER_READY_SECONDS),
  playSeconds: (w) => (inTeams(w) ? LONGEST_TEAMS : SHOOTER_ROUND_SECONDS),
  teams: inTeams,
  isOver: (w) => !!w.done,
  share: (w) =>
    !inTeams(w)
      ? null
      : w.winner
        ? 1
        : Math.max(w.score?.red ?? 0, w.score?.blue ?? 0) / SHOOTER_TEAM.toWin,
  newWorld: (ids, now, seed, duel, full) =>
    newShooterWorld(ids, now, seed, undefined, {
      surprise: true,
      auto: !!full && !duel,
      pick: !full && !duel,
    }),
  action(w, playerId, action, state) {
    const a = action as { type?: string; mode?: unknown; team?: unknown; roof?: unknown };
    const at = state.lastStepAt;
    const host = playerId === HOST_ID;
    if (a?.type === 'mode' && host && (a.mode === 'solo' || a.mode === 'teams')) {
      if (a.mode === 'teams' && !canTeams(w)) throw bad();
      return setMode(w, a.mode, at);
    }
    if (a?.type === 'roof' && host && (a.roof === 'any' || isShooterMap(a.roof)))
      return setRoof(w, a.roof, at);
    if (a?.type === 'split' && inTeams(w)) return split(w, at);
    if (a?.type === 'team' && !host && inTeams(w) && (a.team === 'red' || a.team === 'blue'))
      return moveTo(w, playerId, a.team, at);
    throw bad();
  },
  canStart: (w) => w.picked !== false && (!inTeams(w) || !soccerTeamsProblem(asTeams(w))),
  closeReady: closeWorld,
  canGoOn: (w) => !inTeams(w) || bothSides(asTeams(w)),
  onPlay: (world, at) => startShooterWorld(world, at),
  step: stepRoof,
  leave: (world, id, at, phase) => {
    const w: ShooterWorld = {
      ...world,
      players: without(world.players, id),
      bullets: world.bullets.filter((b) => b.owner !== id),
      missiles: world.missiles.filter((m) => m.owner !== id),
      bombs: world.bombs.filter((b) => b.owner !== id),
    };
    // Too few for teams now: nothing is left to pick.
    return phase === 'ready' && !canTeams(w) ? setMode(w, 'solo', at) : w;
  },
  // Hits minus deaths, never below zero (30% of the prize is equal for everyone anyway).
  prizeScores: (world, ids) =>
    Object.fromEntries(ids.map((id) => [id, Math.max(0, pointsOf(world, id))])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.players).map((p) => [
        p.id,
        { hits: p.hits ?? 0, kills: p.kills, deaths: p.deaths },
      ]),
    ),
  publicExtra: (w) => ({
    fight: w.mode ?? 'solo',
    picked: w.picked !== false,
    roof: w.roof ?? 'any',
    ...(inTeams(w)
      ? {
          teams: Object.fromEntries(
            Object.values(w.players).map((p) => [p.id, p.team ?? ('red' as const)]),
          ),
          teamsProblem: soccerTeamsProblem(asTeams(w)),
          score: w.score ?? { red: 0, blue: 0 },
        }
      : {}),
  }),
  publicWorld: (world, now, state): PublicShooterWorld => {
    const bullets: number[] = [];
    for (const b of world.bullets) bullets.push(b.x, b.y, b.vx, b.vy, b.seat);
    const M = mapOf(world);
    const seen = Object.values(world.players).filter((p) => p.alive && now >= p.immuneUntil);
    return {
      arena: world.arena ?? SHOOTER_ARENA,
      map: M.id,
      mode: world.mode ?? 'solo',
      round: world.round ?? 1,
      rounds: SHOOTER_TEAM.rounds,
      moment: world.moment ?? 'fight',
      momentUntil: world.momentUntil ?? 0,
      score: world.score ?? { red: 0, blue: 0 },
      roundWon: world.roundWon ?? null,
      winner: world.winner ?? null,
      stormAt:
        inTeams(world) && world.moment === 'fight'
          ? (world.since ?? 0) + SHOOTER_TEAM.stormAfter * 1000
          : 0,
      players: Object.values(world.players).map((p) => ({
        id: p.id,
        alive: p.alive,
        x: p.x,
        y: p.y,
        dir: p.dir,
        hp: p.hp,
        max: p.max ?? SHOOTER_HP,
        team: p.team ?? null,
        roundHits: (p.hits ?? 0) - (p.hitsWere ?? 0),
        ammo: p.ammo,
        reloadUntil: p.reloadUntil,
        immuneUntil: p.immuneUntil,
        respawnAt: p.respawnAt,
        ability: p.ability,
        ricochetUntil: p.ricochetUntil,
        seat: p.seat,
        asleep: p.asleep,
        hitAt: p.hitAt,
        aimId:
          p.alive && state.phase === 'play' && (world.moment ?? 'fight') === 'fight'
            ? (aimAt(
                p,
                seen.filter((e) => e.id !== p.id && (!p.team || e.team !== p.team)),
                null,
                M,
              )?.id ?? null)
            : null,
      })),
      bullets,
      missiles: world.missiles.map((m) => ({ x: m.x, y: m.y, dir: m.dir, seat: m.seat })),
      bombs: world.bombs.map((b) => ({ x: b.x, y: b.y, at: b.at, seat: b.seat })),
      pickup: world.pickup,
      nextPickupAt: world.nextPickupAt,
      blasts: world.blasts,
      hits: world.hits ?? [],
      events: world.events,
      beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_MINI_DECIDE_MS),
    };
  },
  privateView: (state, playerId): PrivateShooterState => {
    const p = state.world.players[playerId];
    const w = state.world;
    const rows = board(w, state.playerIds);
    return {
      game: 'shooter',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: !!p?.alive,
      respawnAt: p?.respawnAt ?? null,
      hp: p?.hp ?? 0,
      max: p?.max ?? SHOOTER_HP,
      mode: w.mode ?? 'solo',
      team: p?.team ?? null,
      round: w.round ?? 1,
      rounds: SHOOTER_TEAM.rounds,
      moment: w.moment ?? 'fight',
      momentUntil: w.momentUntil ?? 0,
      roundWon: w.roundWon ?? null,
      mates: p?.team ? stillStanding(w, p.team) : 0,
      foes: p?.team ? stillStanding(w, other(p.team)) : 0,
      ammo: p?.ammo ?? 0,
      reloadUntil: p?.reloadUntil ?? null,
      ability: p?.ability ?? null,
      hits: p?.hits ?? 0,
      points: pointsOf(w, playerId),
      kills: p?.kills ?? 0,
      deaths: p?.deaths ?? 0,
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      immuneUntil: p?.immuneUntil ?? 0,
      rank: rows.findIndex((r) => r.id === playerId) + 1,
    };
  },
});
