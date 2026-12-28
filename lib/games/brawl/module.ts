import {
  BOT_BRAWL_DECIDE_MS,
  BRAWL_COUNTDOWN_SECONDS,
  BRAWL_OVER_SECONDS,
  BRAWL_RADIUS,
  BRAWL_ROUNDS,
  BRAWL_TABLE_SECONDS,
  BRAWL_WARN_SECONDS,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateBrawlState,
  PublicBrawlWorld,
  PublicMiniState,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { without } from '@/lib/games/leave';
import {
  brawlRadius,
  BrawlWorld,
  dashReadyAt,
  newBrawlWorld,
  startBrawlWorld,
  stepBrawl,
} from './engine';

/**
 * Stage 16: brawl as a game module on the shared realtime round. Its five rounds
 * (countdown, fight, table) run inside one long `play`; the game ends by itself after
 * the fifth table. Leaving early pays by the rounds that ended.
 */

export type BrawlState = RoundState<BrawlWorld>;
export type PublicBrawlState = PublicMiniState<PublicBrawlWorld>;

/** The longest a game can take (every fight to the last second), and a little more. */
export const BRAWL_PLAY_SECONDS =
  BRAWL_ROUNDS *
    (BRAWL_RADIUS[BRAWL_RADIUS.length - 1][0] + BRAWL_TABLE_SECONDS + BRAWL_COUNTDOWN_SECONDS) +
  5;

function board(world: BrawlWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const p = world.players[id];
      return {
        id,
        score: p?.points ?? 0,
        kills: p?.totalKos ?? 0,
        deaths: 0,
        now: p?.pct ?? 0,
        alive: !!p?.alive,
      };
    })
    .sort((a, b) => b.score - a.score || b.kills - a.kills);
}

export const brawlModule = makeRealtimeModule<BrawlWorld, PublicBrawlWorld, PrivateBrawlState>({
  id: 'brawl',
  overSeconds: BRAWL_OVER_SECONDS,
  playSeconds: BRAWL_PLAY_SECONDS,
  isOver: (world) => world.moment === 'done',
  share: (world) => world.finished / world.rounds,
  newWorld: (ids, now, seed) => newBrawlWorld(ids, now, seed),
  onPlay: (world, at) => startBrawlWorld(world, at),
  step: (world, inputs, at, startedAt) => stepBrawl(world, inputs, at, startedAt),
  leave: (world, id) => ({ ...world, players: without(world.players, id) }),
  prizeScores: (world, ids) =>
    Object.fromEntries(ids.map((id) => [id, world.players[id]?.points ?? 0])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.players).map((p) => [
        p.id,
        { knockouts: p.totalKos, hits: p.landed, wins: p.wins },
      ]),
    ),
  publicWorld: (world, now, state): PublicBrawlWorld => {
    const t = world.tick / MINI_TICK_HZ;
    return {
      round: world.round,
      rounds: world.rounds,
      moment: world.moment,
      momentUntil: world.momentUntil,
      radius: brawlRadius(t),
      next: brawlRadius(t + BRAWL_WARN_SECONDS),
      t,
      players: Object.values(world.players).map((p) => ({
        id: p.id,
        seat: p.seat,
        inRound: p.inRound,
        alive: p.alive,
        x: p.x,
        y: p.y,
        dir: p.dir,
        kx: p.kx,
        ky: p.ky,
        moving: Math.hypot(p.vx, p.vy) > 1,
        pct: p.pct,
        punch: p.punch,
        dash: p.dash,
        dashReadyAt: dashReadyAt(p, state.lastStepAt),
        stun: p.stun,
        freeze: p.freeze,
        asleep: p.asleep,
        outAt: p.outAt,
        place: p.place,
        kos: p.kos,
        gained: p.gained,
        points: p.points,
      })),
      hits: world.hits,
      events: world.events,
      beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_BRAWL_DECIDE_MS),
    };
  },
  privateView: (state, playerId): PrivateBrawlState => {
    const w = state.world;
    const p = w.players[playerId];
    const rows = board(w, state.playerIds);
    return {
      game: 'brawl',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: !!p?.alive,
      respawnAt: null,
      inRound: !!p?.inRound,
      round: w.round,
      rounds: w.rounds,
      moment: w.moment,
      momentUntil: w.momentUntil,
      pct: p?.pct ?? 0,
      dashReadyAt: p ? dashReadyAt(p, state.lastStepAt) : 0,
      place: p?.place ?? null,
      kos: p?.kos ?? 0,
      gained: p?.gained ?? 0,
      points: p?.points ?? 0,
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      rank: rows.findIndex((r) => r.id === playerId) + 1,
    };
  },
});
