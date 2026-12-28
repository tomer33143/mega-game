import {
  BOT_MINI_DECIDE_MS,
  SHOOTER_ARENA,
  SHOOTER_POINTS,
  SHOOTER_ROUND_SECONDS,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateShooterState,
  PublicMiniState,
  PublicShooterWorld,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { without } from '@/lib/games/leave';
import {
  aimAt,
  mapOf,
  newShooterWorld,
  Shooter,
  ShooterWorld,
  startShooterWorld,
  stepShooter,
} from './engine';

/** Stage 11: the shooter as a game module (the round is shared, `lib/minigames/round.ts`). */

export type ShooterState = RoundState<ShooterWorld>;
export type PublicShooterState = PublicMiniState<PublicShooterWorld>;

/** A point for every hit on somebody else (more with a missile or a bomb), one less for a death. */
export const shooterPoints = (p: Shooter | undefined): number =>
  p ? (p.hits ?? 0) * SHOOTER_POINTS.hit + (p.extra ?? 0) + p.deaths * SHOOTER_POINTS.death : 0;

function board(world: ShooterWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const p = world.players[id];
      return {
        id,
        score: shooterPoints(p),
        // The column of hits (the points), not only of last hits.
        kills: p?.hits ?? 0,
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
  playSeconds: SHOOTER_ROUND_SECONDS,
  newWorld: (ids, now, seed) => newShooterWorld(ids, now, seed),
  onPlay: (world, at) => startShooterWorld(world, at),
  step: (world, inputs, at, startedAt) => stepShooter(world, inputs, at, startedAt),
  leave: (world, id) => ({
    ...world,
    players: without(world.players, id),
    bullets: world.bullets.filter((b) => b.owner !== id),
    missiles: world.missiles.filter((m) => m.owner !== id),
    bombs: world.bombs.filter((b) => b.owner !== id),
  }),
  // Hits minus deaths, never below zero (30% of the prize is equal for everyone anyway).
  prizeScores: (world, ids) =>
    Object.fromEntries(ids.map((id) => [id, Math.max(0, shooterPoints(world.players[id]))])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.players).map((p) => [
        p.id,
        { hits: p.hits ?? 0, kills: p.kills, deaths: p.deaths },
      ]),
    ),
  publicWorld: (world, now, state): PublicShooterWorld => {
    const bullets: number[] = [];
    for (const b of world.bullets) bullets.push(b.x, b.y, b.vx, b.vy, b.seat);
    const M = mapOf(world);
    const seen = Object.values(world.players).filter((p) => p.alive && now >= p.immuneUntil);
    return {
      arena: world.arena ?? SHOOTER_ARENA,
      players: Object.values(world.players).map((p) => ({
        id: p.id,
        alive: p.alive,
        x: p.x,
        y: p.y,
        dir: p.dir,
        hp: p.hp,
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
          p.alive && state.phase === 'play'
            ? (aimAt(
                p,
                seen.filter((e) => e.id !== p.id),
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
    const rows = board(state.world, state.playerIds);
    return {
      game: 'shooter',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: !!p?.alive,
      respawnAt: p?.respawnAt ?? null,
      hp: p?.hp ?? 0,
      ammo: p?.ammo ?? 0,
      reloadUntil: p?.reloadUntil ?? null,
      ability: p?.ability ?? null,
      hits: p?.hits ?? 0,
      points: shooterPoints(p),
      kills: p?.kills ?? 0,
      deaths: p?.deaths ?? 0,
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      immuneUntil: p?.immuneUntil ?? 0,
      rank: rows.findIndex((r) => r.id === playerId) + 1,
    };
  },
});
