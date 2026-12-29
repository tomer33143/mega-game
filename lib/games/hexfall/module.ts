import {
  BOT_HEX_DECIDE_MS,
  DUEL_HEX_ROUNDS,
  HEX_COUNTDOWN_SECONDS,
  HEX_CRACK_TICKS,
  HEX_LAYERS,
  HEX_OVER_SECONDS,
  HEX_ROUNDS,
  HEX_RUSH,
  HEX_TABLE_SECONDS,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateHexState,
  PublicHexWorld,
  PublicMiniState,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { without } from '@/lib/games/leave';
import { HexWorld, jumpHeight, newHexWorld, readyAt, startHexWorld, stepHex } from './engine';

/**
 * Stage 22: "הרצפה בורחת" as a game module on the shared realtime round. Its rounds
 * (countdown, fight, table) run inside one long `play`, like brawl's.
 */

export type HexState = RoundState<HexWorld>;
export type PublicHexState = PublicMiniState<PublicHexWorld>;

/** The longest a game can take, and a little more. */
export const HEX_PLAY_SECONDS =
  HEX_ROUNDS *
    (HEX_RUSH.max +
      (HEX_LAYERS * HEX_CRACK_TICKS) / MINI_TICK_HZ +
      5 +
      HEX_TABLE_SECONDS +
      HEX_COUNTDOWN_SECONDS) +
  5;

function board(world: HexWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const p = world.players[id];
      return {
        id,
        score: p?.points ?? 0,
        kills: p?.totalKos ?? 0,
        deaths: 0,
        now: p?.wins ?? 0,
        alive: !!p?.alive,
      };
    })
    .sort((a, b) => b.score - a.score || b.now - a.now || b.kills - a.kills);
}

export const hexModule = makeRealtimeModule<HexWorld, PublicHexWorld, PrivateHexState>({
  id: 'hexfall',
  maxPlayers: 12,
  overSeconds: HEX_OVER_SECONDS,
  playSeconds: HEX_PLAY_SECONDS,
  isOver: (w) => w.moment === 'done',
  share: (w) => w.finished / w.rounds,
  newWorld: (ids, now, seed, duel) =>
    newHexWorld(ids, now, seed, duel ? DUEL_HEX_ROUNDS : HEX_ROUNDS),
  onPlay: startHexWorld,
  step: (w, inputs, at, startedAt) => stepHex(w, inputs, at, startedAt),
  leave: (w, id) => ({
    ...w,
    hits: w.hits.filter((h) => h.by !== id && h.to !== id),
    events: w.events
      .filter((e) => e.victim !== id)
      .map((e) => (e.killer === id ? { ...e, killer: null } : e)),
    players: Object.fromEntries(
      Object.entries(without(w.players, id)).map(([k, p]) => [
        k,
        p.lastPushBy === id ? { ...p, lastPushBy: null } : p,
      ]),
    ),
  }),
  prizeScores: (w, ids) => Object.fromEntries(ids.map((id) => [id, w.players[id]?.points ?? 0])),
  board,
  stats: (w) =>
    Object.fromEntries(
      Object.values(w.players).map((p) => [
        p.id,
        { wins: p.wins, pushes: p.totalKos, jumps: p.jumps },
      ]),
    ),
  publicWorld: (w, now, state): PublicHexWorld => {
    const t = w.tick / MINI_TICK_HZ;
    return {
      round: w.round,
      rounds: w.rounds,
      moment: w.moment,
      momentUntil: w.momentUntil,
      shape: w.shape,
      rings: w.rings,
      layers: w.layers,
      crack: w.crack,
      t,
      rush: t >= HEX_RUSH.from,
      players: Object.values(w.players).map((p) => ({
        id: p.id,
        seat: p.seat,
        inRound: p.inRound,
        alive: p.alive,
        x: p.x,
        y: p.y,
        z: jumpHeight(p.air),
        vx: p.vx,
        vy: p.vy,
        dir: p.dir,
        push: p.push,
        slide: Math.hypot(p.kx, p.ky) > 1.5,
        wobble: p.wobble,
        jumpReadyAt: readyAt(p.air + p.jumpCool, state.lastStepAt),
        pushReadyAt: readyAt(p.pushCool, state.lastStepAt),
        asleep: p.asleep,
        outAt: p.outAt,
        place: p.place,
        pushes: p.kos,
        gained: p.gained,
        points: p.points,
      })),
      hits: w.hits,
      events: w.events,
      beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_HEX_DECIDE_MS),
    };
  },
  privateView: (state, playerId): PrivateHexState => {
    const w = state.world;
    const p = w.players[playerId];
    const inRound = Object.values(w.players).filter((o) => o.inRound);
    return {
      game: 'hexfall',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: !!p?.alive,
      respawnAt: null,
      inRound: !!p?.inRound,
      round: w.round,
      rounds: w.rounds,
      moment: w.moment,
      momentUntil: w.momentUntil,
      left: inRound.filter((o) => o.alive).length,
      of: inRound.length,
      place: p?.place ?? null,
      kos: p?.kos ?? 0,
      gained: p?.gained ?? 0,
      points: p?.points ?? 0,
      shots: p?.fDone ?? 0,
      uses: p?.uDone ?? 0,
      rank: board(w, state.playerIds).findIndex((r) => r.id === playerId) + 1,
    };
  },
});
