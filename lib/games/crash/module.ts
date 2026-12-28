import {
  CRASH_BET_SECONDS,
  CRASH_GROWTH_PER_SECOND,
  CRASH_LAUNCH_SECONDS,
  CRASH_MAX_MULTIPLIER,
  CRASH_MIN_AUTO,
  CRASH_RESULT_SECONDS,
  CRASH_ROUNDS,
} from '@/lib/economy/config';
import type { CrashStage, PrivateCrashState, PublicCrashState } from '@/lib/protocol/crash';
import {
  betEffect,
  checkHouseBet,
  HouseGameError,
  HouseLimits,
  roundLimits,
  settleEffect,
  withEffects,
} from '../house';
import { GameModule, GameTickContext, HouseEffect } from '../types';
import { drop, without } from '@/lib/games/leave';
import { crashPayout, drawCrashPoint, msToReach, multiplierAt } from './engine';

/**
 * Crash (stage 4, against the house): a rocket's multiplier climbs from 1.00×
 * until it explodes. "קח!" before the explosion pays bet × multiplier; still in
 * when it explodes loses the bet. Five rounds; one bet per round, with an
 * optional auto cash-out that also works when the phone disconnects.
 *
 * The crash point is drawn with the evening's crypto rng when the round opens
 * and never leaves the host before the explosion. Cash-outs are timed by the
 * host clock when the message arrives, so a late "קח!" is always rejected.
 */
export interface CrashState {
  kind: 'crash';
  playerIds: string[];
  /** Stage 4.5: the host asked to leave; the game ends after this round. */
  stopAfterRound?: boolean;
  round: number;
  rounds: number;
  stage: CrashStage;
  stageStartedAt: number;
  stageEndsAt: number;
  /** Secret until it explodes. */
  crashPoint: number;
  /** Host time of take-off (flying), or 0. */
  flyStart: number;
  limits: Record<string, HouseLimits>;
  bets: Record<string, number>;
  autos: Record<string, number>;
  /** Where the win cap of the game cashes each player out by itself (stage 20). */
  caps?: Record<string, { mult: number; payout: number }>;
  cashed: Record<string, { mult: number; payout: number }>;
  history: number[];
  /** Best cash-out of the session per player (stage 8 stats). */
  best: Record<string, number>;
  done: boolean;
  effects?: HouseEffect[];
}

const sec = (s: number) => Math.round(s * 1000);
const roundId = (s: CrashState) => `r${s.round}`;

function openRound(
  s: CrashState,
  round: number,
  ctx: { now: number; rng: () => number; wallets?: Readonly<Record<string, number>> },
): CrashState {
  return {
    ...s,
    round,
    stage: 'betting',
    stageStartedAt: ctx.now,
    stageEndsAt: ctx.now + sec(CRASH_BET_SECONDS),
    crashPoint: drawCrashPoint(ctx.rng),
    flyStart: 0,
    limits: roundLimits(s.playerIds, ctx.wallets),
    bets: {},
    autos: {},
    caps: {},
    cashed: {},
  };
}

export function startCrash(
  playerIds: string[],
  now: number,
  rng: () => number,
  wallets?: Readonly<Record<string, number>>,
): CrashState {
  const base: CrashState = {
    kind: 'crash',
    playerIds: [...playerIds],
    round: 0,
    rounds: CRASH_ROUNDS,
    stage: 'betting',
    stageStartedAt: now,
    stageEndsAt: now,
    crashPoint: 1,
    flyStart: 0,
    limits: {},
    bets: {},
    autos: {},
    cashed: {},
    history: [],
    best: {},
    done: false,
  };
  return openRound(base, 1, { now, rng, wallets });
}

/** A valid auto cash-out target (two decimals), or null for none. */
function parseAuto(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new HouseGameError('BAD_ACTION');
  const r = Math.round(n * 100) / 100;
  if (r < CRASH_MIN_AUTO || r > CRASH_MAX_MULTIPLIER) throw new HouseGameError('BAD_ACTION');
  return r;
}

/** The multiplier each player who is still in cashes out at by itself: their own, or the win cap. */
function targets(s: CrashState): Array<[string, number]> {
  return Object.keys(s.bets)
    .filter((id) => !(id in s.cashed))
    .map((id): [string, number] => [
      id,
      Math.min(s.autos[id] ?? Infinity, s.caps?.[id]?.mult ?? Infinity),
    ])
    .filter(([, t]) => Number.isFinite(t));
}

function cashOut(s: CrashState, id: string, mult: number): CrashState {
  const payout = Math.min(crashPayout(s.bets[id], mult), s.caps?.[id]?.payout ?? Infinity);
  return withEffects(
    {
      ...s,
      cashed: { ...s.cashed, [id]: { mult, payout } },
      best: { ...s.best, [id]: Math.max(s.best[id] ?? 0, mult) },
    },
    settleEffect(roundId(s), id, payout, { round: s.round, mult }),
  );
}

/** Auto cash-outs whose target was reached by `ms` after take-off (and not past the crash). */
function runAutos(s: CrashState, ms: number): CrashState {
  const now = multiplierAt(ms);
  let next = s;
  const due = targets(s)
    .filter(([, t]) => t <= now && t <= s.crashPoint)
    .sort((a, b) => a[1] - b[1]);
  for (const [id, t] of due) next = cashOut(next, id, t);
  return next;
}

function explode(s: CrashState, now: number): CrashState {
  let next = runAutos(s, msToReach(s.crashPoint));
  // Hit the cap: everyone still in takes the maximum.
  if (s.crashPoint >= CRASH_MAX_MULTIPLIER) {
    for (const id of Object.keys(next.bets))
      if (!(id in next.cashed)) next = cashOut(next, id, CRASH_MAX_MULTIPLIER);
  }
  const losers = Object.keys(next.bets).filter((id) => !(id in next.cashed));
  next = withEffects(
    next,
    ...losers.map((id) =>
      settleEffect(roundId(s), id, 0, { round: s.round, crashed: s.crashPoint }),
    ),
  );
  return {
    ...next,
    stage: 'crashed',
    stageStartedAt: now,
    stageEndsAt: now + sec(CRASH_RESULT_SECONDS),
    history: [...next.history, s.crashPoint],
  };
}

const everyoneBet = (s: CrashState, isConnected: (id: string) => boolean) => {
  const can = Object.keys(s.limits).filter(isConnected);
  return can.length > 0 && can.every((id) => id in s.bets);
};

function launch(s: CrashState, now: number): CrashState {
  return {
    ...s,
    stage: 'launch',
    stageStartedAt: now,
    stageEndsAt: now + sec(CRASH_LAUNCH_SECONDS),
  };
}

function advance(s: CrashState, ctx: GameTickContext): CrashState {
  const { now } = ctx;
  switch (s.stage) {
    case 'betting':
      return now >= s.stageEndsAt || everyoneBet(s, ctx.isConnected) ? launch(s, now) : s;
    case 'launch': {
      if (now < s.stageEndsAt) return s;
      const flyStart = s.stageEndsAt;
      return {
        ...s,
        stage: 'flying',
        flyStart,
        stageStartedAt: flyStart,
        stageEndsAt: flyStart + msToReach(s.crashPoint),
      };
    }
    case 'flying':
      if (now >= s.stageEndsAt) return explode(s, now);
      return runAutos(s, now - s.flyStart);
    case 'crashed':
      if (now < s.stageEndsAt) return s;
      if (s.round >= s.rounds || s.stopAfterRound) return { ...s, done: true };
      return openRound(s, s.round + 1, ctx);
  }
}

export const crashModule: GameModule<CrashState, PublicCrashState, PrivateCrashState> = {
  id: 'crash',
  kind: 'house',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now, rng, wallets }) => startCrash(playerIds, now, rng, wallets),
  onAction: (s, playerId, action, ctx) => {
    const a = action as { type?: string; amount?: number; auto?: unknown; round?: number };
    if (s.done) throw new HouseGameError('WRONG_STEP');
    if (a?.round !== undefined && a.round !== s.round) throw new HouseGameError('WRONG_STEP');
    if (a?.type === 'bet') {
      // The launch countdown still takes bets: a phone that looked offline (and so
      // did not hold the round) may still be on its way in.
      if (s.stage !== 'betting' && s.stage !== 'launch') throw new HouseGameError('WRONG_STEP');
      if (playerId in s.bets) throw new HouseGameError('ALREADY_BET');
      const amount = Number(a.amount);
      checkHouseBet(s.limits[playerId], ctx.wallets?.[playerId] ?? 0, amount, amount);
      const auto = parseAuto(a.auto);
      let next = withEffects(
        { ...s, bets: { ...s.bets, [playerId]: amount } },
        betEffect(roundId(s), playerId, amount, { round: s.round }),
      );
      if (auto !== null) next = { ...next, autos: { ...next.autos, [playerId]: auto } };
      const room = ctx.winRoom?.[playerId];
      if (room !== undefined) {
        // The stake leaves the table wallet too, so it may come back on top of the room.
        const payout = room + amount;
        const mult = Math.max(CRASH_MIN_AUTO, Math.ceil((payout / amount) * 100 - 1e-6) / 100);
        next = { ...next, caps: { ...next.caps, [playerId]: { mult, payout } } };
      }
      return next.stage === 'betting' && everyoneBet(next, ctx.isConnected)
        ? launch(next, ctx.now)
        : next;
    }
    if (a?.type === 'auto') {
      if (s.stage !== 'betting' && s.stage !== 'launch') throw new HouseGameError('WRONG_STEP');
      if (!(playerId in s.bets)) throw new HouseGameError('NOT_PLAYING');
      const auto = parseAuto(a.auto);
      const autos = { ...s.autos };
      if (auto === null) delete autos[playerId];
      else autos[playerId] = auto;
      return { ...s, autos };
    }
    if (a?.type === 'cashout') {
      if (s.stage !== 'flying') throw new HouseGameError('TOO_LATE');
      if (!(playerId in s.bets)) throw new HouseGameError('NOT_PLAYING');
      if (playerId in s.cashed) throw new HouseGameError('WRONG_STEP');
      // Host clock decides: at or after the explosion is too late, always.
      if (ctx.now >= s.stageEndsAt) throw new HouseGameError('TOO_LATE');
      const ms = ctx.now - s.flyStart;
      const withAutos = runAutos(s, ms);
      if (playerId in withAutos.cashed) return withAutos; // the auto target came first
      const mult = Math.min(multiplierAt(ms), s.crashPoint);
      if (mult >= s.crashPoint && s.crashPoint < CRASH_MAX_MULTIPLIER)
        throw new HouseGameError('TOO_LATE');
      return cashOut(withAutos, playerId, mult);
    }
    throw new HouseGameError('BAD_ACTION');
  },
  onTick: (s, ctx) => {
    let cur = s;
    for (let i = 0; i < 12 && !cur.done; i++) {
      const next = advance(cur, ctx);
      if (next === cur) break;
      cur = next;
      // Let the evening apply chip moves before the next round reads the wallets.
      if ((cur.effects?.length ?? 0) > 0) break;
    }
    return cur;
  },
  /** Taken out by the host: a bet that is still open goes back. */
  leave: (s, id) => {
    if (s.done || !s.playerIds.includes(id)) return s;
    const playerIds = drop(s.playerIds, id);
    const next: CrashState = {
      ...s,
      playerIds,
      limits: without(s.limits, id),
      bets: without(s.bets, id),
      autos: without(s.autos, id),
      caps: s.caps && without(s.caps, id),
      cashed: without(s.cashed, id),
      done: playerIds.length === 0,
    };
    const open = id in s.bets && !(id in s.cashed) && s.stage !== 'crashed';
    return open
      ? withEffects(next, settleEffect(roundId(s), id, s.bets[id], { round: s.round, left: true }))
      : next;
  },
  isDone: (s) => s.done && (s.effects?.length ?? 0) === 0,
  outcome: (s) => ({
    kind: 'house',
    stats: Object.fromEntries(
      Object.entries(s.best).map(([id, best]) => [id, { crashBestMultiplier: best }]),
    ),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage !== 'flying') return s.stageEndsAt;
    // Wake up for the next auto cash-out too.
    const pending = targets(s)
      .filter(([, t]) => t <= s.crashPoint)
      .map(([, t]) => s.flyStart + msToReach(t));
    return Math.min(s.stageEndsAt, ...pending);
  },
  publicView: (s, now) => {
    const crashed = s.stage === 'crashed';
    return {
      round: s.round,
      rounds: s.rounds,
      stage: s.stage,
      remainingMs: s.stage === 'flying' ? null : Math.max(0, s.stageEndsAt - now),
      stageDurationMs: s.stage === 'flying' ? null : s.stageEndsAt - s.stageStartedAt,
      elapsedMs: s.stage === 'flying' ? Math.max(0, now - s.flyStart) : null,
      growth: CRASH_GROWTH_PER_SECOND,
      maxMultiplier: CRASH_MAX_MULTIPLIER,
      crashedAt: crashed ? s.crashPoint : null,
      eligible: Object.keys(s.limits),
      bets: { ...s.bets },
      cashed: { ...s.cashed },
      history: [...s.history],
    };
  },
  // Before take-off nothing is in play yet: leave now (locked bets go back).
  // In the air: this round explodes and pays as usual, then the game ends.
  requestStop: (s) =>
    s.stage === 'betting' || s.stage === 'launch'
      ? { ...s, done: true }
      : { ...s, stopAfterRound: true },
  privateView: (s, playerId) => ({
    round: s.round,
    stage: s.stage,
    bet: s.bets[playerId] ?? null,
    auto: s.autos[playerId] ?? null,
    cashed: s.cashed[playerId] ?? null,
    capAt: s.caps?.[playerId]?.mult ?? null,
    min: s.limits[playerId]?.min ?? 0,
    max: s.limits[playerId]?.max ?? 0,
  }),
};
