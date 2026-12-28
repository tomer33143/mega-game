import {
  QUEEN_ASLEEP_SECONDS,
  QUEEN_INTRO_SECONDS,
  QUEEN_MAX_SEATS,
  QUEEN_MAX_SECONDS,
  QUEEN_OFFER_SECONDS,
  QUEEN_OVER_SECONDS,
  QUEEN_PASS_SECONDS,
  QUEEN_TAKE_SECONDS,
} from '@/lib/economy/config';
import type { PrivateQueenState, PublicQueenState } from '@/lib/protocol/cards';
import { Rng, randomInt } from '@/lib/random';
import { Card, RANKS, SUITS, rankOf, shuffled, sortHand } from '../cards/deck';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 8, "מלכה שחורה" (the quads version): a deck with one quad per player (A, 2, 3 …)
 * and the black queen. Everyone holds 4 cards, the starter 5. Whoever holds 5 passes
 * one card to the next player, face down: the receiver sees offer #1 and may take it,
 * or not trust it and ask for #2 (then take #1 or #2), or ask for #3, which they then
 * must take. The game ends only when a player holds a quad and has passed the fifth
 * card away; whoever holds the black queen at that moment loses (also when the winner
 * passed it on with the very last card).
 */

export const BLACK_QUEEN: Card = 'Bs';
export const isQueen = (c: Card) => c === BLACK_QUEEN;

export interface QueenState extends Stoppable {
  kind: 'queen';
  playerIds: string[];
  watchers: string[];
  stage: PublicQueenState['stage'];
  stageEndsAt: number | null;
  hands: Record<string, Card[]>;
  from: string | null;
  to: string | null;
  /** The cards offered so far, in order (#1, #2, #3). Secret. */
  offer: Card[];
  forced: boolean;
  asleepSince: number | null;
  lastPass: PublicQueenState['lastPass'];
  /** The card that changed hands last (only its receiver sees it). */
  lastCard: Card | null;
  result: PublicQueenState['result'];
  passes: number;
  startedAt: number;
  endsAt: number;
  done: boolean;
}

export type QueenAction =
  { type: 'offer'; card: Card } | { type: 'take'; pick: number } | { type: 'more' };

function fail(code: string): never {
  const e = new Error(code) as Error & { code: string };
  e.code = code;
  throw e;
}

/** One quad per player (ranks A, 2, 3 …) and the black queen. */
export function queenDeck(players: number): Card[] {
  const out: Card[] = [];
  for (let r = 0; r < players; r++) for (const s of SUITS) out.push(RANKS[r] + s);
  return [...out, BLACK_QUEEN];
}

/** A rank held four times (a quad), or null. */
export function quadOf(hand: Card[]): number | null {
  const count = new Map<number, number>();
  for (const c of hand) if (!isQueen(c)) count.set(rankOf(c), (count.get(rankOf(c)) ?? 0) + 1);
  for (const [r, n] of count) if (n >= 4) return r;
  return null;
}

const next = (s: QueenState, id: string) =>
  s.playerIds[(s.playerIds.indexOf(id) + 1) % s.playerIds.length];

export function startQueen(allIds: string[], now: number, rng: Rng): QueenState {
  const playerIds = allIds.slice(0, QUEEN_MAX_SEATS);
  const deck = shuffled(queenDeck(playerIds.length), rng);
  const starter = playerIds[randomInt(rng, playerIds.length)];
  const hands: Record<string, Card[]> = Object.fromEntries(playerIds.map((id) => [id, []]));
  // Four each, one more to the starter.
  const order = [starter, ...playerIds.filter((p) => p !== starter)];
  deck.forEach((c, i) => hands[order[i % order.length]].push(c));
  return {
    kind: 'queen',
    playerIds,
    watchers: allIds.slice(QUEEN_MAX_SEATS),
    stage: 'intro',
    stageEndsAt: now + QUEEN_INTRO_SECONDS * 1000,
    hands,
    from: starter,
    to: null,
    offer: [],
    forced: false,
    asleepSince: null,
    lastPass: null,
    lastCard: null,
    result: null,
    passes: 0,
    startedAt: now,
    endsAt: now + QUEEN_MAX_SECONDS * 1000,
    done: false,
    stopAfterRound: false,
  };
}

function toOffer(s: QueenState, from: string, now: number): QueenState {
  return {
    ...s,
    stage: 'offer',
    stageEndsAt: now + QUEEN_OFFER_SECONDS * 1000,
    from,
    to: next(s, from),
    offer: [],
    forced: false,
    asleepSince: null,
  };
}

function offer(s: QueenState, by: string, card: Card, now: number): QueenState {
  if (s.stage !== 'offer' || s.from !== by) fail('NOT_YOUR_TURN');
  if (!s.hands[by].includes(card)) fail('NOT_IN_HAND');
  if (s.offer.includes(card)) fail('ALREADY_OFFERED');
  const offered = [...s.offer, card];
  const st: QueenState = { ...s, offer: offered, asleepSince: null };
  // The third card must be taken.
  if (offered.length === 3) return take({ ...st, forced: true }, 3, now);
  return { ...st, stage: 'take', stageEndsAt: now + QUEEN_TAKE_SECONDS * 1000 };
}

function take(s: QueenState, pick: number, now: number): QueenState {
  const from = s.from!;
  const to = s.to!;
  if (s.forced && pick !== 3) fail('MUST_TAKE_THIRD');
  if (!Number.isInteger(pick) || pick < 1 || pick > s.offer.length) fail('BAD_PICK');
  const card = s.offer[pick - 1];
  const hands = {
    ...s.hands,
    [from]: s.hands[from].filter((c) => c !== card),
    [to]: [...s.hands[to], card],
  };
  const lastPass = { from, to, pick, offered: s.offer.length, at: now };
  const st: QueenState = {
    ...s,
    hands,
    offer: [],
    lastPass,
    lastCard: card,
    passes: s.passes + 1,
    asleepSince: null,
  };
  // The passer is down to four: a quad ends the game.
  if (quadOf(hands[from]) !== null) return finish(st, from, now);
  return { ...st, stage: 'pass', stageEndsAt: now + QUEEN_PASS_SECONDS * 1000 };
}

function finish(s: QueenState, winner: string, now: number): QueenState {
  const loser = s.playerIds.find((id) => s.hands[id].some(isQueen)) ?? winner;
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + QUEEN_OVER_SECONDS * 1000,
    result: {
      winner,
      loser,
      hands: Object.fromEntries(s.playerIds.map((id) => [id, sortHand(s.hands[id])])),
      at: now,
    },
  };
}

export function queenAction(
  s: QueenState,
  playerId: string,
  raw: unknown,
  now: number,
): QueenState {
  const a = raw as QueenAction;
  if (s.done) fail('NOT_NOW');
  if (a?.type === 'offer') return offer(s, playerId, String(a.card), now);
  if (a?.type === 'take' || a?.type === 'more') {
    if (s.stage !== 'take' || s.to !== playerId) fail('NOT_YOUR_TURN');
    if (a.type === 'take') return take(s, Number(a.pick), now);
    if (s.offer.length >= 3) fail('NO_MORE');
    // Asking for the third card: whatever it is, it must be taken.
    return {
      ...s,
      stage: 'offer',
      stageEndsAt: now + QUEEN_OFFER_SECONDS * 1000,
      asleepSince: null,
      forced: s.offer.length === 2,
    };
  }
  fail('BAD_ACTION');
}

/** What a passer offers by itself: the queen first, else a card of its rarest rank. */
export function autoOffer(s: QueenState): Card {
  const hand = s.hands[s.from!].filter((c) => !s.offer.includes(c));
  const q = hand.find(isQueen);
  if (q) return q;
  const count = (r: number) => s.hands[s.from!].filter((c) => rankOf(c) === r).length;
  return [...hand].sort((a, b) => count(rankOf(a)) - count(rankOf(b)))[0];
}

function autoStep(s: QueenState, now: number): QueenState {
  if (s.stage === 'offer') return offer(s, s.from!, autoOffer(s), now);
  if (s.stage === 'take') return take(s, s.forced ? 3 : 1, now);
  return s;
}

export function queenTick(
  s: QueenState,
  now: number,
  isConnected: (id: string) => boolean = () => true,
): QueenState {
  if (s.done) return s;
  switch (s.stage) {
    case 'intro':
      return now >= (s.stageEndsAt ?? 0) ? toOffer(s, s.from!, now) : s;
    case 'pass': {
      if (now < (s.stageEndsAt ?? 0)) return s;
      if (s.stopAfterRound || now >= s.endsAt) return toTimeUp(s, now);
      return toOffer(s, s.to!, now);
    }
    case 'offer':
    case 'take': {
      const who = s.stage === 'offer' ? s.from! : s.to!;
      if (!isConnected(who)) {
        if (s.asleepSince === null) return { ...s, asleepSince: now };
        if (now - s.asleepSince >= QUEEN_ASLEEP_SECONDS * 1000) return autoStep(s, now);
      } else if (s.asleepSince !== null) s = { ...s, asleepSince: null };
      if (now >= (s.stageEndsAt ?? Infinity)) return autoStep(s, now);
      return s;
    }
    case 'over':
      return now >= (s.stageEndsAt ?? 0) ? { ...s, done: true } : s;
  }
}

/** Stopped or out of time: no quad; the queen's holder still loses. */
function toTimeUp(s: QueenState, now: number): QueenState {
  const loser = s.playerIds.find((id) => s.hands[id].some(isQueen)) ?? '';
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + QUEEN_OVER_SECONDS * 1000,
    result: {
      winner: '',
      loser,
      hands: Object.fromEntries(s.playerIds.map((id) => [id, sortHand(s.hands[id])])),
      at: now,
    },
  };
}

/**
 * Taken out by the host: a quad and maybe the queen are missing now, so everyone left gets
 * new cards. Under three players there is no game.
 */
export function queenLeave(s: QueenState, id: string, now: number, rng: Rng): QueenState {
  if (s.done || s.stage === 'over') return s;
  if (!s.playerIds.includes(id)) return { ...s, watchers: drop(s.watchers, id) };
  const playerIds = drop(s.playerIds, id);
  if (playerIds.length < 3) {
    const st: QueenState = { ...s, playerIds, hands: without(s.hands, id) };
    return { ...toTimeUp(st, now), done: true };
  }
  return {
    ...startQueen(playerIds, now, rng),
    watchers: s.watchers,
    passes: s.passes,
    startedAt: s.startedAt,
    endsAt: s.endsAt,
    stopAfterRound: s.stopAfterRound,
  };
}

export function queenRequestStop(s: QueenState, now: number): QueenState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'intro' || s.stage === 'pass') return toTimeUp(s, now);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

/** The quad 2, everyone else 1, the queen's holder 0. */
export function queenScores(s: QueenState): Record<string, number> {
  const loser = s.result?.loser ?? s.playerIds.find((id) => s.hands[id].some(isQueen));
  const winner = s.result?.winner;
  return Object.fromEntries(
    s.playerIds.map((id) => [id, id === loser ? 0 : id === winner ? 2 : 1]),
  );
}

export function queenPublic(s: QueenState, now: number): PublicQueenState {
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    seats: s.playerIds.map((id) => ({ id, cards: s.hands[id].length })),
    watchers: s.watchers,
    from: s.stage === 'over' ? null : s.from,
    to: s.stage === 'over' ? null : s.to,
    offered: s.offer.length,
    forced: s.forced,
    lastPass: s.lastPass,
    result: s.stage === 'over' ? s.result : null,
    passes: s.passes,
    stopAfterRound: !!s.stopAfterRound,
    now,
  };
}

export const queenModule: GameModule<QueenState, PublicQueenState, PrivateQueenState> = {
  id: 'queen',
  kind: 'prize',
  minPlayers: 3,
  maxPlayers: QUEEN_MAX_SEATS,
  start: ({ playerIds, now, rng }) => startQueen(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => queenAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => queenTick(s, ctx.now, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: queenScores(s),
    stats: Object.fromEntries(
      s.playerIds.map((id) => [id, { queenLost: s.result?.loser === id ? 1 : 0 }]),
    ),
  }),
  nextDeadline: (s) => (s.done ? null : s.stageEndsAt),
  publicView: queenPublic,
  privateView: (s, playerId) => {
    if (!s.playerIds.includes(playerId)) return null;
    const passing = s.from === playerId && (s.stage === 'offer' || s.stage === 'take');
    return {
      hand: sortHand(s.hands[playerId]),
      myOffer: passing ? [...s.offer] : null,
      mustOffer: s.stage === 'offer' && s.from === playerId,
      mayTake: s.stage === 'take' && s.to === playerId,
      received: s.lastPass?.to === playerId && s.stage !== 'over' ? s.lastCard : null,
    };
  },
  leave: (s, id, ctx) => queenLeave(s, id, ctx.now, ctx.rng),
  requestStop: queenRequestStop,
};
