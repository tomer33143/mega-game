import {
  BOT_PONG_DECIDE_MS,
  PONG_MAX_PLAYERS,
  PONG_OVER_SECONDS,
  PONG_PLAY_SECONDS,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivatePongState,
  PublicMiniState,
  PublicPongWorld,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import {
  laneMid,
  leavePong,
  newPongWorld,
  placeOf,
  pongPoints,
  PongWorld,
  startPongWorld,
  stepPong,
} from './engine';

/**
 * Stage 18: pong as a game module on the shared realtime round. One long `play` that
 * ends by itself when one is left; leaving early pays by how many are already out.
 */

export type PongState = RoundState<PongWorld>;
export type PublicPongState = PublicMiniState<PublicPongWorld>;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

function board(w: PongWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => ({
      id,
      score: pongPoints(w, id),
      kills: 0,
      deaths: placeOf(w, id),
      now: w.players[id]?.lives ?? 0,
      alive: !!w.players[id] && w.players[id].place === null,
    }))
    .sort((a, b) => a.deaths - b.deaths || b.now - a.now);
}

export const pongModule = makeRealtimeModule<PongWorld, PublicPongWorld, PrivatePongState>({
  id: 'pong',
  maxPlayers: PONG_MAX_PLAYERS,
  overSeconds: PONG_OVER_SECONDS,
  playSeconds: PONG_PLAY_SECONDS,
  isOver: (w) => w.moment === 'done',
  share: (w) => {
    const all = Object.keys(w.players).length;
    if (w.moment === 'done' || w.moment === 'end') return 1;
    return all > 1 ? (all - w.layout.ring.length) / (all - 1) : 0;
  },
  newWorld: (ids, now, seed) => newPongWorld(ids, now, seed),
  onPlay: (w, at, endsAt) => startPongWorld(w, at, endsAt),
  step: (w, inputs, at) => stepPong(w, inputs, at),
  leave: (w, id, at, phase) => leavePong(w, id, at, phase === 'play'),
  prizeScores: (w, ids) => Object.fromEntries(ids.map((id) => [id, pongPoints(w, id)])),
  board,
  publicWorld: (w, now, state): PublicPongWorld => ({
    moment: w.moment,
    momentAt: w.momentAt,
    momentUntil: w.momentUntil,
    layout: w.layout,
    before: w.before,
    ball: { x: r3(w.ball.x), y: r3(w.ball.y), vx: r3(w.ball.vx), vy: r3(w.ball.vy) },
    heat: w.heat,
    dir: w.dir,
    flight: w.flight,
    flightAt: w.flightAt,
    players: Object.values(w.players).map((p) => ({
      id: p.id,
      seat: p.seat,
      lives: p.lives,
      u: r3(p.u),
      wall: p.wall,
      place: p.place,
      points: pongPoints(w, p.id),
    })),
    hits: w.hits,
    beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_PONG_DECIDE_MS),
  }),
  privateView: (state, id): PrivatePongState => {
    const w = state.world;
    const p = w.players[id];
    const square = w.layout.shape === 'square';
    const lane = w.layout.ring.indexOf(id);
    return {
      game: 'pong',
      phase: state.phase,
      ready: state.ready.includes(id),
      alive: !!p && p.place === null,
      respawnAt: null,
      lives: p?.lives ?? 0,
      place: p?.place ?? null,
      of: state.playerIds.length,
      points: pongPoints(w, id),
      moment: w.moment,
      momentUntil: w.momentUntil,
      side: square && lane >= 0 ? (lane === 0 ? 'right' : 'left') : null,
      final: square && state.playerIds.length > 2,
      angle: lane >= 0 ? r3(laneMid(w.layout, lane)) : 0,
      arc: (Math.PI * 2) / Math.max(1, w.layout.ring.length),
      shots: 0,
      uses: 0,
      rank: placeOf(w, id),
    };
  },
});
