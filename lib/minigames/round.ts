import {
  MINI_COUNTDOWN_SECONDS,
  MINI_MAX_PLAYERS,
  MINI_OVER_SECONDS,
  MINI_PRIZE_FLOOR,
  MINI_READY_SECONDS,
  MINI_ROUND_SECONDS,
} from '@/lib/economy/config';
import type { Rng } from '@/lib/random';
import { drop, without } from '@/lib/games/leave';
import type { GameModule, GameOutcome, Stoppable } from '@/lib/games/types';
import { acceptInput, advanceFixed, isInputAction, RtInput, STEP_MS } from './core';
import { isBotId } from '@/lib/evening/games';
import { HOST_ID } from '@/lib/games/clue/module';
import type { MiniPhase, PublicMiniState, MiniScoreRow } from '@/lib/protocol/minigames';

/**
 * Stage 11: the round every realtime mini game shares, around its own world.
 *
 * (Brawl plays its own rounds inside `play`: `playSeconds`, `isOver`, `share`.)
 *
 *   ready (phones turn to landscape; everyone ready or 20 s)
 *   → countdown (3 s) → play (3 min of fixed ticks) → over (the final board, 4 s) → done
 *
 * A game only brings its world: how it starts, one fixed step, its scores and views
 * (`RealtimeSpec`). `makeRealtimeModule` turns that into a regular `GameModule`, so
 * the evening, the registry, the bots, "exit the game" and "end now" work as for any
 * other game. The prize: like trivia, 200 × players, 30% of it equally and the rest
 * by score.
 */

export interface RoundState<W> extends Stoppable {
  kind: string;
  playerIds: string[];
  phase: MiniPhase;
  ready: string[];
  readyUntil: number;
  countdownEnds: number;
  startedAt: number;
  endsAt: number;
  overUntil: number;
  /** Host time of the last fixed step. */
  lastStepAt: number;
  /** Play time when the round ended early (exit / end now). */
  playedMs?: number;
  done?: boolean;
  inputs: Record<string, RtInput>;
  world: W;
}

export interface RealtimeSpec<W, WPub, Priv> {
  id: string;
  /** Fewest and most in the arena (default 2 and `MINI_MAX_PLAYERS`). */
  minPlayers?: number;
  maxPlayers?: number;
  /** Longest wait for phones before the countdown (default `MINI_READY_SECONDS`). */
  readySeconds?: number | ((players: number) => number);
  /** How long the end screen stays (default `MINI_OVER_SECONDS`). */
  overSeconds?: number;
  /** The longest play, seconds (default `MINI_ROUND_SECONDS`). */
  playSeconds?: number | ((world: W) => number);
  /** The game ended by itself (brawl: the last round's table is over). */
  isOver?(world: W): boolean;
  /** The share of the prize an early exit pays (default, or null: by time played). */
  share?(world: W): number | null;
  /**
   * Other actions while waiting (soccer: pick a side, "split us"). `playerId` may be
   * the TV (`HOST_ID`). Returns the new world, or throws with a `code`.
   */
  action?(world: W, playerId: string, action: unknown, state: RoundState<W>): W;
  /** Other actions in the middle of the play (soccer: the penalties). */
  playAction?(world: W, playerId: string, action: unknown, now: number): W;
  /** May the countdown start now (soccer: fair teams)? Default yes. */
  canStart?(world: W): boolean;
  /** The wait is over: last fixes before the countdown (soccer: even out the teams). */
  closeReady?(world: W): W;
  /** `duel`: the short version, for a duel of the full evening. `full`: nobody is at the TV to pick. */
  newWorld(playerIds: string[], now: number, seed: number, duel?: boolean, full?: boolean): W;
  /** One step while everyone gets ready: phones that are in already move around. */
  warmUp?(world: W, inputs: Readonly<Record<string, RtInput>>, at: number): W;
  /** The round starts: `endsAt` is when it ends (host time). */
  onPlay(world: W, at: number, endsAt: number): W;
  step(world: W, inputs: Readonly<Record<string, RtInput>>, at: number, startedAt: number): W;
  /** Points for the prize (never negative). */
  prizeScores(world: W, playerIds: string[]): Record<string, number>;
  /** The board on the TV and the phones, best first. */
  board(world: W, playerIds: string[]): MiniScoreRow[];
  /** A team game: the pot goes to the sides, not by place. */
  teams?: boolean | ((world: W) => boolean);
  /** Another pot per player than the length of the game gives (the race: by its races). */
  prizePerPlayer?(world: W): number;
  stats?(world: W): Record<string, Record<string, number>>;
  /** What the TV draws (left out of the broadcast to the phones). */
  publicWorld(world: W, now: number, state: RoundState<W>): WPub;
  privateView(state: RoundState<W>, playerId: string, now: number): Priv;
  /** Taken out by the host in the middle: the world without them, as if they never came. */
  leave(world: W, id: string, at: number, phase: MiniPhase): W;
  /** Enough people (and sides) to go on? Default: two players. */
  canGoOn?(world: W): boolean;
  /** More for the public view (soccer: teams and score), sent to the phones too. */
  publicExtra?(world: W): Partial<PublicMiniState<WPub>>;
}

export function makeRealtimeModule<W, WPub, Priv>(
  spec: RealtimeSpec<W, WPub, Priv>,
): GameModule<RoundState<W>, PublicMiniState<WPub>, Priv> {
  return {
    id: spec.id,
    kind: 'prize',
    minPlayers: spec.minPlayers ?? 2,
    maxPlayers: spec.maxPlayers ?? MINI_MAX_PLAYERS,
    start(ctx) {
      const max = spec.maxPlayers ?? MINI_MAX_PLAYERS;
      const seed = Math.floor(ctx.rng() * 2 ** 31);
      // At most 8 in the arena (soccer 10): people first, then bots; the rest watch the TV.
      const people = ctx.playerIds.filter((id) => !isBotId(id));
      const chosen = new Set([...people, ...ctx.playerIds.filter(isBotId)].slice(0, max));
      const playerIds = ctx.playerIds.filter((id) => chosen.has(id));
      const wait =
        typeof spec.readySeconds === 'function'
          ? spec.readySeconds(playerIds.length)
          : (spec.readySeconds ?? MINI_READY_SECONDS);
      return {
        kind: spec.id,
        playerIds,
        phase: 'ready',
        ready: [],
        readyUntil: ctx.now + wait * 1000,
        countdownEnds: 0,
        startedAt: 0,
        endsAt: 0,
        overUntil: 0,
        lastStepAt: ctx.now,
        inputs: {},
        world: spec.newWorld(playerIds, ctx.now, seed, ctx.duel, ctx.full),
      };
    },
    onAction(state, playerId, action, ctx) {
      const a0 = action as { type?: string };
      if (
        spec.action &&
        state.phase === 'ready' &&
        a0?.type !== 'ready' &&
        a0?.type !== 'input' &&
        (playerId === HOST_ID || state.playerIds.includes(playerId))
      ) {
        const world = spec.action(state.world, playerId, action, state);
        return world === state.world ? state : { ...state, world };
      }
      if (!state.playerIds.includes(playerId)) throw err('NOT_IN_GAME');
      if (isInputAction(action)) {
        const inputs = acceptInput(state.inputs, playerId, action, ctx.now);
        return inputs === state.inputs
          ? state
          : { ...state, inputs: inputs as Record<string, RtInput> };
      }
      const a = action as { type?: string };
      if (a?.type === 'ready') {
        if (state.phase !== 'ready' || state.ready.includes(playerId)) return state;
        return { ...state, ready: [...state.ready, playerId] };
      }
      if (spec.playAction && state.phase === 'play') {
        const world = spec.playAction(state.world, playerId, action, ctx.now);
        return world === state.world ? state : { ...state, world };
      }
      throw err('BAD_ACTION');
    },
    onTick(state, ctx) {
      return tickRound(spec, state, ctx.now, ctx.isConnected);
    },
    leave(state, id, { now }) {
      if (state.done || state.phase === 'over' || !state.playerIds.includes(id)) return state;
      let world = spec.leave(state.world, id, now, state.phase);
      // The teams were closed already: even them out again.
      if (state.phase === 'countdown' && spec.closeReady) world = spec.closeReady(world);
      const next: RoundState<W> = {
        ...state,
        playerIds: drop(state.playerIds, id),
        ready: drop(state.ready, id),
        inputs: without(state.inputs, id),
        world,
      };
      const goOn = state.phase === 'ready' || !spec.canGoOn || spec.canGoOn(world);
      if (next.playerIds.length >= 2 && goOn) return next;
      if (state.phase !== 'play') return { ...next, phase: 'over', playedMs: 0, done: true };
      return {
        ...next,
        phase: 'over',
        playedMs: Math.max(0, now - state.startedAt),
        overUntil: now + (spec.overSeconds ?? MINI_OVER_SECONDS) * 1000,
      };
    },
    isDone: (state) => !!state.done,
    outcome(state): GameOutcome {
      const whole = longest(spec, state.world) * 1000;
      const played = state.playedMs ?? (state.phase === 'over' || state.done ? whole : 0);
      const own = spec.share?.(state.world) ?? null;
      const share = own !== null ? Math.max(0, Math.min(1, own)) : Math.min(1, played / whole);
      const teams = typeof spec.teams === 'function' ? spec.teams(state.world) : spec.teams;
      return {
        kind: 'prize',
        scores: spec.prizeScores(state.world, state.playerIds),
        ...(spec.prizePerPlayer ? { prizePerPlayer: spec.prizePerPlayer(state.world) } : {}),
        ...(teams ? { split: 'side', floorShare: MINI_PRIZE_FLOOR } : {}),
        share,
        stats: spec.stats?.(state.world),
      };
    },
    nextDeadline(state) {
      if (state.done) return null;
      switch (state.phase) {
        case 'ready':
          return state.readyUntil;
        case 'countdown':
          return state.countdownEnds;
        case 'play':
          return Math.min(state.endsAt, state.lastStepAt + STEP_MS);
        case 'over':
          return state.overUntil;
      }
    },
    publicView(state, now): PublicMiniState<WPub> {
      return {
        kind: spec.id,
        phase: state.phase,
        playerIds: state.playerIds,
        ready: state.ready,
        readyUntil: state.readyUntil,
        countdownEnds: state.countdownEnds,
        startedAt: state.startedAt,
        endsAt: state.endsAt,
        board: spec.board(state.world, state.playerIds),
        stopAfterRound: !!state.stopAfterRound,
        now,
        world: spec.publicWorld(state.world, now, state),
        ...(spec.publicExtra ? spec.publicExtra(state.world) : {}),
      };
    },
    privateView(state, playerId, now) {
      if (!state.playerIds.includes(playerId)) return null;
      return { ...spec.privateView(state, playerId, now), now };
    },
    requestStop(state, now) {
      if (state.done || state.phase === 'over') return { ...state, stopAfterRound: true };
      if (state.phase !== 'play')
        return { ...state, stopAfterRound: true, phase: 'over', playedMs: 0, done: true };
      return {
        ...state,
        stopAfterRound: true,
        phase: 'over',
        playedMs: Math.max(0, now - state.startedAt),
        overUntil: now + (spec.overSeconds ?? MINI_OVER_SECONDS) * 1000,
      };
    },
  };
}

function longest<W>(spec: { playSeconds?: number | ((world: W) => number) }, world: W): number {
  const s = spec.playSeconds ?? MINI_ROUND_SECONDS;
  return typeof s === 'function' ? s(world) : s;
}

export function tickRound<W, WPub, Priv>(
  spec: RealtimeSpec<W, WPub, Priv>,
  state: RoundState<W>,
  now: number,
  isConnected: (id: string) => boolean,
): RoundState<W> {
  if (state.done) return state;
  let s = state;
  if (s.phase === 'ready' && spec.warmUp && Object.keys(s.inputs).length) {
    const { warmUp } = spec;
    const { inputs } = s;
    const r = advanceFixed(s.world, s.lastStepAt, now, (w, at) => warmUp(w, inputs, at));
    if (r.world !== s.world) s = { ...s, world: r.world, lastStepAt: r.lastStepAt };
  }
  if (s.phase === 'ready') {
    const waiting = s.playerIds.filter((id) => isConnected(id) && !s.ready.includes(id));
    const fair = spec.canStart ? spec.canStart(s.world) : true;
    if (now < s.readyUntil && (waiting.length || !fair)) return s;
    s = {
      ...s,
      phase: 'countdown',
      countdownEnds: now + MINI_COUNTDOWN_SECONDS * 1000,
      world: spec.closeReady ? spec.closeReady(s.world) : s.world,
    };
  }
  if (s.phase === 'countdown') {
    if (now < s.countdownEnds) return s;
    const startedAt = s.countdownEnds;
    const endsAt = startedAt + longest(spec, s.world) * 1000;
    s = {
      ...s,
      phase: 'play',
      startedAt,
      endsAt,
      lastStepAt: startedAt,
      world: spec.onPlay(s.world, startedAt, endsAt),
    };
  }
  if (s.phase === 'play') {
    const startedAt = s.startedAt;
    const inputs = s.inputs;
    const r = advanceFixed(
      s.world,
      s.lastStepAt,
      now,
      (w, at) => spec.step(w, inputs, at, startedAt),
      s.endsAt,
    );
    if (r.world !== s.world || r.lastStepAt !== s.lastStepAt)
      s = { ...s, world: r.world, lastStepAt: r.lastStepAt };
    if (spec.isOver?.(s.world) && s.endsAt > now) s = { ...s, endsAt: now };
    if (now >= s.endsAt)
      s = { ...s, phase: 'over', overUntil: now + (spec.overSeconds ?? MINI_OVER_SECONDS) * 1000 };
    else return s;
  }
  if (s.phase === 'over' && now >= s.overUntil) s = { ...s, done: true };
  return s;
}

function err(code: string): Error {
  return Object.assign(new Error(code), { code });
}

/** A deterministic seed source for tests. */
export const seedFrom = (rng: Rng) => Math.floor(rng() * 2 ** 31);
