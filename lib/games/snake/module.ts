import {
  BOT_MINI_DECIDE_MS,
  SNAKE_ARENA,
  SNAKE_FINAL_SECONDS,
  SNAKE_MIN_BOOST_LEN,
} from '@/lib/economy/config';
import type {
  MiniScoreRow,
  PrivateSnakeState,
  PublicMiniState,
  PublicSnakeWorld,
} from '@/lib/protocol/minigames';
import { makeRealtimeModule, RoundState } from '@/lib/minigames/round';
import { r1 } from '@/lib/minigames/core';
import { without } from '@/lib/games/leave';
import { newWorld, radiusOf, scoreOf, SnakeWorld, stepSnake } from './engine';

/** Stage 11: snake as a game module (the round is shared, `lib/minigames/round.ts`). */

export type SnakeState = RoundState<SnakeWorld>;
export type PublicSnakeState = PublicMiniState<PublicSnakeWorld>;

function board(world: SnakeWorld, ids: string[]): MiniScoreRow[] {
  return ids
    .map((id) => {
      const s = world.snakes[id];
      return {
        id,
        score: s ? scoreOf(s.best) : 0,
        kills: s?.kills ?? 0,
        deaths: s?.deaths ?? 0,
        now: s?.alive ? scoreOf(s.len) : 0,
        alive: !!s?.alive,
      };
    })
    .sort((a, b) => b.score - a.score || b.kills - a.kills);
}

export const snakeModule = makeRealtimeModule<SnakeWorld, PublicSnakeWorld, PrivateSnakeState>({
  id: 'snake',
  newWorld: (ids, now, seed) => newWorld(ids, now, now + 1e9, seed),
  onPlay: (world, at, endsAt) => ({
    ...world,
    endsAt,
    // Everyone is born at the start of play (not while waiting for the phones).
    snakes: Object.fromEntries(
      Object.entries(world.snakes).map(([id, s]) => [id, { ...s, born: at }]),
    ),
  }),
  step: (world, inputs, at, startedAt) => stepSnake(world, inputs, at, startedAt),
  leave: (world, id) => ({ ...world, snakes: without(world.snakes, id) }),
  prizeScores: (world, ids) =>
    Object.fromEntries(ids.map((id) => [id, scoreOf(world.snakes[id]?.best ?? 0)])),
  board,
  stats: (world) =>
    Object.fromEntries(
      Object.values(world.snakes).map((s) => [
        s.id,
        { best: scoreOf(s.best), kills: s.kills, deaths: s.deaths },
      ]),
    ),
  publicWorld: (world, now, state): PublicSnakeWorld => {
    const food: number[] = [];
    for (const f of world.food) food.push(f.x, f.y, f.v);
    return {
      arena: world.arena ?? SNAKE_ARENA,
      snakes: Object.values(world.snakes).map((s) => ({
        id: s.id,
        alive: s.alive,
        pts: s.pts,
        r: r1(radiusOf(s.len)),
        boost: s.boost,
        asleep: s.asleep,
        seat: s.seat,
        len: scoreOf(s.len),
        respawnAt: s.respawnAt,
        born: s.born,
      })),
      food,
      events: world.events,
      final: state.phase === 'play' && state.endsAt - now <= SNAKE_FINAL_SECONDS * 1000,
      beat: Math.floor((state.phase === 'play' ? now - state.startedAt : 0) / BOT_MINI_DECIDE_MS),
    };
  },
  privateView: (state, playerId): PrivateSnakeState => {
    const s = state.world.snakes[playerId];
    const rows = board(state.world, state.playerIds);
    return {
      game: 'snake',
      phase: state.phase,
      ready: state.ready.includes(playerId),
      alive: !!s?.alive,
      respawnAt: s?.respawnAt ?? null,
      len: s ? scoreOf(s.len) : 0,
      best: s ? scoreOf(s.best) : 0,
      kills: s?.kills ?? 0,
      canBoost: !!s && s.len > SNAKE_MIN_BOOST_LEN,
      rank: rows.findIndex((r) => r.id === playerId) + 1,
    };
  },
});
