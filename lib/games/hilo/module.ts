import {
  HILO_BUY_IN_FLOOR,
  HILO_BUY_IN_SECONDS,
  HILO_BUY_IN_SHARE,
  HILO_CARDS,
  HILO_DEAL_SECONDS,
  HILO_GUESS_SECONDS,
  HILO_LOCK_SECONDS,
  HILO_OVER_SECONDS,
  HILO_REVEAL_SECONDS,
  HILO_STRIKES,
} from '@/lib/economy/config';
import { getMinBet } from '@/lib/economy/wallet';
import { drop, without } from '@/lib/games/leave';
import type {
  HiloGuess,
  HiloResult,
  HiloSeat,
  HiloStage,
  PrivateHiloState,
  PublicHiloState,
} from '@/lib/protocol/hilo';
import {
  betEffect,
  checkHouseBet,
  HouseGameError,
  HouseLimits,
  settleEffect,
  withEffects,
} from '../house';
import { rankValue, shuffleDeck } from '../poker/cards';
import type { GameModule, GameTickContext, HouseEffect } from '../types';

/**
 * גבוה או נמוך (against the house): seven cards of one deck in a row, the first one open.
 * Everyone brings in chips once. For each of the other six they guess higher or lower and
 * put any part of their chips on it: right doubles it, wrong or the same card loses it. A
 * wrong guess is a strike even with nothing on it, and after two they only watch.
 *
 * The chips brought in are one house bet for the whole game; what is left of them comes back
 * in one settlement at the end. The closed cards never leave the host.
 */
export interface HiloState {
  kind: 'hilo';
  playerIds: string[];
  stage: HiloStage;
  stageStartedAt: number;
  stageEndsAt: number;
  /** Secret from `open` on. */
  cards: string[];
  open: number;
  limits: Record<string, HouseLimits>;
  skipped: string[];
  seats: Record<string, HiloSeat>;
  /** What each player's chips may grow to (the win cap of the table). */
  caps: Record<string, number>;
  guesses: Record<string, HiloGuess>;
  results: Record<string, HiloResult> | null;
  /** The best number of right guesses, for the evening's stats. */
  hits: Record<string, number>;
  stopAfterRound?: boolean;
  done: boolean;
  effects?: HouseEffect[];
}

const ROUND = 'table';
const SECONDS: Record<HiloStage, number> = {
  buyin: HILO_BUY_IN_SECONDS,
  deal: HILO_DEAL_SECONDS,
  guess: HILO_GUESS_SECONDS,
  lock: HILO_LOCK_SECONDS,
  reveal: HILO_REVEAL_SECONDS,
  over: HILO_OVER_SECONDS,
};

const enter = (s: HiloState, stage: HiloStage, now: number): HiloState => ({
  ...s,
  stage,
  stageStartedAt: now,
  stageEndsAt: now + Math.round(SECONDS[stage] * 1000),
});

/** What a player with this table wallet may bring in. */
export function hiloLimits(wallet: number): HouseLimits {
  const max = Math.min(wallet, Math.max(HILO_BUY_IN_FLOOR, Math.floor(wallet * HILO_BUY_IN_SHARE)));
  return { min: Math.min(max, getMinBet(wallet)), max };
}

/** Still guessing: in, with chips and with a strike left. */
const active = (s: HiloState) => Object.keys(s.seats).filter((id) => !s.seats[id].out);

/** Everyone takes their chips: one settlement each, once. */
function payAll(s: HiloState): HiloState {
  return withEffects(
    s,
    ...Object.entries(s.seats).map(([id, seat]) => settleEffect(ROUND, id, seat.chips)),
  );
}

const finish = (s: HiloState, now: number): HiloState => ({
  ...enter(payAll(s), 'over', now),
  open: s.cards.length,
});

function reveal(s: HiloState, ctx: GameTickContext): HiloState {
  const diff = rankValue(s.cards[s.open]) - rankValue(s.cards[s.open - 1]);
  const results: HiloState['results'] = {};
  const seats = { ...s.seats };
  const hits = { ...s.hits };
  for (const id of active(s)) {
    const g = s.guesses[id];
    // A phone that fell asleep is not punished; whoever simply did not answer is.
    if (!g && !ctx.isConnected(id)) continue;
    const right = !!g && (g.dir === 'up' ? diff > 0 : diff < 0);
    const bet = g?.bet ?? 0;
    const before = seats[id];
    const cap = s.caps[id] ?? Infinity;
    const chips = Math.min(before.chips + (right ? bet : -bet), Math.max(cap, before.chips));
    const strikes = before.strikes + (right ? 0 : 1);
    if (right) hits[id] = (hits[id] ?? 0) + 1;
    results[id] = { dir: g?.dir ?? null, bet, right, delta: chips - before.chips };
    seats[id] = {
      ...before,
      chips,
      strikes,
      out: chips <= 0 ? 'broke' : strikes >= HILO_STRIKES ? 'strikes' : chips >= cap ? 'cap' : null,
    };
  }
  return { ...enter(s, 'reveal', ctx.now), seats, hits, results, open: s.open + 1 };
}

const allIn = (s: HiloState, isConnected: (id: string) => boolean) => {
  const can = Object.keys(s.limits).filter(isConnected);
  return can.length > 0 && can.every((id) => id in s.seats || s.skipped.includes(id));
};
const allGuessed = (s: HiloState, isConnected: (id: string) => boolean) => {
  const can = active(s).filter(isConnected);
  return can.length > 0 && can.every((id) => id in s.guesses);
};

function advance(s: HiloState, ctx: GameTickContext): HiloState {
  const { now } = ctx;
  const late = now >= s.stageEndsAt;
  switch (s.stage) {
    case 'buyin':
      if (!late && !allIn(s, ctx.isConnected)) return s;
      return Object.keys(s.seats).length ? enter(s, 'deal', now) : { ...s, done: true };
    case 'deal':
      return late ? { ...enter(s, 'guess', now), open: 1, guesses: {}, results: null } : s;
    case 'guess':
      return late || allGuessed(s, ctx.isConnected) ? enter(s, 'lock', now) : s;
    case 'lock':
      return late ? reveal(s, ctx) : s;
    case 'reveal':
      if (!late) return s;
      if (s.stopAfterRound || s.open >= s.cards.length || !active(s).length) return finish(s, now);
      return { ...enter(s, 'guess', now), guesses: {}, results: null };
    case 'over':
      return late ? { ...s, done: true } : s;
  }
}

export const hiloModule: GameModule<HiloState, PublicHiloState, PrivateHiloState> = {
  id: 'hilo',
  kind: 'house',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now, rng, wallets }) =>
    enter(
      {
        kind: 'hilo',
        playerIds: [...playerIds],
        stage: 'buyin',
        stageStartedAt: now,
        stageEndsAt: now,
        cards: shuffleDeck(rng).slice(0, HILO_CARDS),
        open: 0,
        limits: Object.fromEntries(
          playerIds
            .filter((id) => (wallets?.[id] ?? 0) > 0)
            .map((id) => [id, hiloLimits(wallets![id])]),
        ),
        skipped: [],
        seats: {},
        caps: {},
        guesses: {},
        results: null,
        hits: {},
        done: false,
      },
      'buyin',
      now,
    ),
  onAction: (s, id, action, ctx) => {
    const a = action as { type?: string; amount?: unknown; dir?: unknown; open?: number };
    if (s.done) throw new HouseGameError('WRONG_STEP');
    if (a?.type === 'buy' || a?.type === 'skip') {
      if (s.stage !== 'buyin') throw new HouseGameError('WRONG_STEP');
      if (id in s.seats) throw new HouseGameError('ALREADY_BET');
      if (!s.limits[id]) throw new HouseGameError('NO_CHIPS');
      let next: HiloState;
      if (a.type === 'skip') {
        if (s.skipped.includes(id)) return s;
        next = { ...s, skipped: [...s.skipped, id] };
      } else {
        const amount = Number(a.amount);
        checkHouseBet(s.limits[id], ctx.wallets?.[id] ?? 0, amount, amount);
        const room = ctx.winRoom?.[id];
        next = withEffects(
          {
            ...s,
            skipped: drop(s.skipped, id),
            seats: {
              ...s.seats,
              [id]: { buyIn: amount, chips: amount, strikes: 0, out: null },
            },
            // The chips brought in may come back on top of what may still be won.
            caps: room === undefined ? s.caps : { ...s.caps, [id]: room + amount },
          },
          betEffect(ROUND, id, amount),
        );
      }
      return allIn(next, ctx.isConnected) && Object.keys(next.seats).length
        ? enter(next, 'deal', ctx.now)
        : next;
    }
    if (a?.type === 'guess') {
      if (s.stage !== 'guess') throw new HouseGameError('WRONG_STEP');
      if (a.open !== undefined && a.open !== s.open) throw new HouseGameError('WRONG_STEP');
      const seat = s.seats[id];
      if (!seat || seat.out) throw new HouseGameError('NOT_PLAYING');
      if (id in s.guesses) throw new HouseGameError('ALREADY_BET');
      if (a.dir !== 'up' && a.dir !== 'down') throw new HouseGameError('BAD_ACTION');
      const bet = Number(a.amount ?? 0);
      if (!Number.isInteger(bet) || bet < 0) throw new HouseGameError('BAD_ACTION');
      if (bet > seat.chips) throw new HouseGameError('INSUFFICIENT_FUNDS');
      const next = { ...s, guesses: { ...s.guesses, [id]: { dir: a.dir, bet } as HiloGuess } };
      return allGuessed(next, ctx.isConnected) ? enter(next, 'lock', ctx.now) : next;
    }
    throw new HouseGameError('BAD_ACTION');
  },
  onTick: (s, ctx) => (s.done ? s : advance(s, ctx)),
  /** Taken out by the host: their chips go back to the wallet as they are now. */
  leave: (s, id) => {
    if (s.done || !s.playerIds.includes(id)) return s;
    const seat = s.seats[id];
    const playerIds = drop(s.playerIds, id);
    const seats = without(s.seats, id);
    const next: HiloState = {
      ...s,
      playerIds,
      limits: without(s.limits, id),
      skipped: drop(s.skipped, id),
      seats,
      caps: without(s.caps, id),
      guesses: without(s.guesses, id),
      results: s.results && without(s.results, id),
      hits: without(s.hits, id),
      done: playerIds.length === 0 || (s.stage !== 'buyin' && !Object.keys(seats).length),
    };
    return seat && s.stage !== 'over'
      ? withEffects(next, settleEffect(ROUND, id, seat.chips, { left: true }))
      : next;
  },
  isDone: (s) => s.done && !s.effects?.length,
  outcome: (s) => ({
    kind: 'house',
    stats: Object.fromEntries(Object.entries(s.hits).map(([id, n]) => [id, { hiloHits: n }])),
  }),
  nextDeadline: (s) => (s.done ? null : s.stageEndsAt),
  // Before the cards come down nobody played: locked chips go back. Later: after this card.
  requestStop: (s) =>
    s.stage === 'buyin'
      ? { ...s, done: true }
      : s.stage === 'over'
        ? s
        : { ...s, stopAfterRound: true },
  closeNow: (s) => ({
    ...(s.done || s.stage === 'over' ? s : payAll(s)),
    done: true,
  }),
  publicView: (s, now) => ({
    stage: s.stage,
    now,
    stageStartedAt: s.stageStartedAt,
    stageEndsAt: s.stageEndsAt,
    // The first card opens while they are dealt.
    cards: s.cards.map((c, i) => (i < Math.max(s.open, s.stage === 'deal' ? 1 : 0) ? c : null)),
    open: s.open,
    strikes: HILO_STRIKES,
    eligible: Object.keys(s.limits),
    skipped: [...s.skipped],
    seats: { ...s.seats },
    ready: Object.keys(s.guesses),
    guesses: s.stage === 'lock' || s.stage === 'reveal' ? { ...s.guesses } : null,
    results: s.results,
    lastCard: s.stage === 'reveal' ? s.open >= s.cards.length : s.open === s.cards.length - 1,
    stopAfterRound: s.stopAfterRound,
  }),
  privateView: (s, id) => ({
    stage: s.stage,
    open: s.open,
    min: s.limits[id]?.min ?? 0,
    max: s.limits[id]?.max ?? 0,
    guess: s.guesses[id] ?? null,
    cap: s.caps[id] ?? null,
  }),
};
