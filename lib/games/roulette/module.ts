import {
  ROULETTE_BET_SECONDS,
  ROULETTE_CHIPS,
  ROULETTE_RESULT_SECONDS,
  ROULETTE_ROUNDS,
  ROULETTE_SETTLE_SECONDS,
  ROULETTE_SPIN_SECONDS,
} from '@/lib/economy/config';
import type {
  PrivateRouletteState,
  PublicRouletteState,
  RouletteStage,
} from '@/lib/protocol/roulette';
import { randomInt } from '@/lib/random';
import {
  betEffect,
  HouseGameError,
  HouseLimits,
  roundLimits,
  settleEffect,
  withEffects,
} from '../house';
import { GameModule, GameTickContext, HouseEffect } from '../types';
import { drop, without } from '@/lib/games/leave';
import { betReturn, covered } from './table';

/**
 * Roulette (stage 4, against the house): six rounds of 20 seconds of betting on a
 * shared board. Chips stay on the board as drafts while betting is open (they
 * survive a disconnect or a TV refresh), and lock into escrow when the wheel
 * starts. The cap applies to the sum of a player's bets in a round.
 *
 * The number is drawn with the evening's crypto rng when the ball starts to
 * settle, and is public only from then on (the TV lands the ball on it).
 */
export interface RouletteState {
  kind: 'roulette';
  playerIds: string[];
  /** Stage 4.5: the host asked to leave; the game ends after this round. */
  stopAfterRound?: boolean;
  round: number;
  rounds: number;
  stage: RouletteStage;
  stageStartedAt: number;
  stageEndsAt: number;
  limits: Record<string, HouseLimits>;
  /** Wallets when the round opened (bets are checked against them). */
  wallets: Record<string, number>;
  bets: Record<string, Record<string, number>>;
  last: Record<string, Record<string, number>>;
  done: string[];
  result: number | null;
  payouts: Record<string, { staked: number; returned: number }>;
  history: number[];
  /** Stage 8 stats. */
  bestWin: Record<string, number>;
  straightHits: Record<string, number>;
  finished: boolean;
  effects?: HouseEffect[];
}

const sec = (s: number) => Math.round(s * 1000);
const roundId = (s: RouletteState) => `r${s.round}`;
const total = (b: Record<string, number> | undefined) =>
  Object.values(b ?? {}).reduce((x, y) => x + y, 0);

function openRound(
  s: RouletteState,
  round: number,
  now: number,
  wallets?: Readonly<Record<string, number>>,
): RouletteState {
  const last = { ...s.last };
  for (const [id, b] of Object.entries(s.bets)) if (total(b) > 0) last[id] = b;
  return {
    ...s,
    round,
    stage: 'betting',
    stageStartedAt: now,
    stageEndsAt: now + sec(ROULETTE_BET_SECONDS),
    limits: roundLimits(s.playerIds, wallets),
    wallets: { ...(wallets ?? {}) },
    bets: {},
    last,
    done: [],
    result: null,
    payouts: {},
  };
}

export function startRoulette(
  playerIds: string[],
  now: number,
  wallets?: Readonly<Record<string, number>>,
): RouletteState {
  return openRound(
    {
      kind: 'roulette',
      playerIds: [...playerIds],
      round: 0,
      rounds: ROULETTE_ROUNDS,
      stage: 'betting',
      stageStartedAt: now,
      stageEndsAt: now,
      limits: {},
      wallets: {},
      bets: {},
      last: {},
      done: [],
      result: null,
      payouts: {},
      history: [],
      bestWin: {},
      straightHits: {},
      finished: false,
    },
    1,
    now,
    wallets,
  );
}

/** Puts a player's whole set of bets for the round, after checking every rule. */
function setBets(
  s: RouletteState,
  playerId: string,
  bets: Record<string, number>,
  wallet: number,
): RouletteState {
  const limits = s.limits[playerId];
  if (!limits || limits.max <= 0) throw new HouseGameError('NO_CHIPS');
  const clean: Record<string, number> = {};
  for (const [key, amount] of Object.entries(bets)) {
    if (!covered(key)) throw new HouseGameError('BAD_ACTION');
    if (!Number.isInteger(amount) || amount < 0) throw new HouseGameError('BAD_ACTION');
    if (amount > 0) clean[key] = amount;
  }
  const sum = total(clean);
  if (sum > 0 && sum < limits.min) throw new HouseGameError('BELOW_MIN_BET');
  if (sum > limits.max) throw new HouseGameError('ABOVE_CAP');
  if (sum > wallet) throw new HouseGameError('INSUFFICIENT_FUNDS');
  const all = { ...s.bets };
  if (sum === 0) delete all[playerId];
  else all[playerId] = clean;
  return { ...s, bets: all, done: s.done.filter((id) => id !== playerId) };
}

function startSpin(s: RouletteState, now: number): RouletteState {
  // Lock every board into escrow: from here a disconnect changes nothing.
  const effects = Object.entries(s.bets)
    .filter(([, b]) => total(b) > 0)
    .map(([id, b]) => betEffect(roundId(s), id, total(b), { round: s.round, bets: b }));
  return withEffects(
    {
      ...s,
      stage: 'spinning',
      stageStartedAt: now,
      stageEndsAt: now + sec(ROULETTE_SPIN_SECONDS),
    },
    ...effects,
  );
}

function settle(
  s: RouletteState,
  now: number,
  rng: () => number,
  winRoom?: Readonly<Record<string, number>>,
): RouletteState {
  const result = randomInt(rng, 37);
  const payouts: RouletteState['payouts'] = {};
  const bestWin = { ...s.bestWin };
  const straightHits = { ...s.straightHits };
  const effects: HouseEffect[] = [];
  for (const [id, b] of Object.entries(s.bets)) {
    const staked = total(b);
    if (staked <= 0) continue;
    let returned = 0;
    for (const [key, amount] of Object.entries(b)) {
      const back = betReturn(key, amount, result);
      returned += back;
      if (back > 0 && covered(key)!.length === 1) straightHits[id] = (straightHits[id] ?? 0) + 1;
    }
    returned = Math.min(returned, winRoom?.[id] ?? Infinity);
    payouts[id] = { staked, returned };
    bestWin[id] = Math.max(bestWin[id] ?? 0, returned - staked);
    effects.push(settleEffect(roundId(s), id, returned, { round: s.round, result }));
  }
  return withEffects(
    {
      ...s,
      stage: 'result',
      stageStartedAt: now,
      stageEndsAt: now + sec(ROULETTE_RESULT_SECONDS),
      result,
      payouts,
      history: [...s.history, result],
      bestWin,
      straightHits,
    },
    ...effects,
  );
}

const allDone = (s: RouletteState, isConnected: (id: string) => boolean) => {
  const can = Object.keys(s.limits).filter(isConnected);
  return can.length > 0 && can.every((id) => s.done.includes(id));
};

function advance(s: RouletteState, ctx: GameTickContext): RouletteState {
  const { now } = ctx;
  switch (s.stage) {
    case 'betting':
      return now >= s.stageEndsAt || allDone(s, ctx.isConnected) ? startSpin(s, now) : s;
    case 'spinning':
      return now >= s.stageEndsAt ? settle(s, now, ctx.rng, ctx.winRoom) : s;
    case 'result':
      if (now < s.stageEndsAt) return s;
      if (s.round >= s.rounds || s.stopAfterRound) return { ...s, finished: true };
      return openRound(s, s.round + 1, now, ctx.wallets);
  }
}

export const rouletteModule: GameModule<RouletteState, PublicRouletteState, PrivateRouletteState> =
  {
    id: 'roulette',
    kind: 'house',
    minPlayers: 1,
    maxPlayers: 20,
    start: ({ playerIds, now, wallets }) => startRoulette(playerIds, now, wallets),
    onAction: (s, playerId, action, ctx) => {
      const a = action as {
        type?: string;
        round?: number;
        key?: string;
        amount?: number;
        bets?: Record<string, number>;
      };
      if (s.finished || s.stage !== 'betting') throw new HouseGameError('WRONG_STEP');
      if (a?.round !== undefined && a.round !== s.round) throw new HouseGameError('WRONG_STEP');
      const wallet = Math.min(ctx.wallets?.[playerId] ?? 0, s.wallets[playerId] ?? Infinity);
      const mine = s.bets[playerId] ?? {};
      let next: RouletteState;
      switch (a?.type) {
        case 'place': {
          const amount = Number(a.amount);
          if (!(ROULETTE_CHIPS as readonly number[]).includes(amount))
            throw new HouseGameError('BAD_ACTION');
          const key = String(a.key ?? '');
          next = setBets(s, playerId, { ...mine, [key]: (mine[key] ?? 0) + amount }, wallet);
          break;
        }
        case 'remove': {
          const key = String(a.key ?? '');
          const rest = { ...mine };
          delete rest[key];
          next = setBets(s, playerId, rest, wallet);
          break;
        }
        case 'clear':
          next = setBets(s, playerId, {}, wallet);
          break;
        case 'repeat': {
          const last = s.last[playerId];
          if (!last) throw new HouseGameError('BAD_ACTION');
          next = setBets(s, playerId, last, wallet);
          break;
        }
        case 'done':
          if (total(mine) <= 0 && !s.limits[playerId]) throw new HouseGameError('NO_CHIPS');
          next = s.done.includes(playerId) ? s : { ...s, done: [...s.done, playerId] };
          break;
        default:
          throw new HouseGameError('BAD_ACTION');
      }
      return allDone(next, ctx.isConnected) ? startSpin(next, ctx.now) : next;
    },
    onTick: (s, ctx) => {
      let cur = s;
      for (let i = 0; i < 12 && !cur.finished; i++) {
        const next = advance(cur, ctx);
        if (next === cur) break;
        cur = next;
        if ((cur.effects?.length ?? 0) > 0) break; // let the evening move the chips first
      }
      return cur;
    },
    /** Taken out by the host: chips on a spinning wheel go back. */
    leave: (s, id) => {
      if (s.finished || !s.playerIds.includes(id)) return s;
      const playerIds = drop(s.playerIds, id);
      const staked = total(s.bets[id]);
      const next: RouletteState = {
        ...s,
        playerIds,
        limits: without(s.limits, id),
        bets: without(s.bets, id),
        last: without(s.last, id),
        done: drop(s.done, id),
        payouts: without(s.payouts, id),
        finished: playerIds.length === 0,
      };
      return s.stage === 'spinning' && staked > 0
        ? withEffects(next, settleEffect(roundId(s), id, staked, { round: s.round, left: true }))
        : next;
    },
    isDone: (s) => s.finished && (s.effects?.length ?? 0) === 0,
    outcome: (s) => {
      const stats: Record<string, Record<string, number>> = {};
      for (const id of s.playerIds) {
        if (s.bestWin[id] === undefined) continue;
        stats[id] = {
          rouletteBestWin: s.bestWin[id],
          rouletteStraightHits: s.straightHits[id] ?? 0,
        };
      }
      return { kind: 'house', stats };
    },
    nextDeadline: (s) => (s.finished ? null : s.stageEndsAt),
    publicView: (s, now) => ({
      round: s.round,
      rounds: s.rounds,
      stage: s.stage,
      remainingMs: Math.max(0, s.stageEndsAt - now),
      stageDurationMs: s.stageEndsAt - s.stageStartedAt,
      result: s.stage === 'result' ? s.result : null,
      settleMs: sec(ROULETTE_SETTLE_SECONDS),
      bets: Object.fromEntries(Object.entries(s.bets).map(([id, b]) => [id, { ...b }])),
      done: [...s.done],
      eligible: Object.keys(s.limits),
      payouts: s.stage === 'result' ? { ...s.payouts } : {},
      history: [...s.history],
    }),
    // Chips still on the board are drafts until the spin: leave now and they stay
    // in the wallets. A spinning wheel lands and pays first.
    requestStop: (s) =>
      s.stage === 'betting' ? { ...s, finished: true } : { ...s, stopAfterRound: true },
    privateView: (s, playerId) => ({
      round: s.round,
      stage: s.stage,
      bets: { ...(s.bets[playerId] ?? {}) },
      total: total(s.bets[playerId]),
      last: { ...(s.last[playerId] ?? {}) },
      min: s.limits[playerId]?.min ?? 0,
      max: s.limits[playerId]?.max ?? 0,
      wallet: s.wallets[playerId] ?? 0,
      done: s.done.includes(playerId),
    }),
  };
