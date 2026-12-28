import {
  YANIV_ASLEEP_TURN_SECONDS,
  YANIV_ASSAF_PENALTY,
  YANIV_CALL_MAX,
  YANIV_HAND,
  YANIV_HUNDRED_AT,
  YANIV_HUNDRED_TO,
  YANIV_INTRO_SECONDS,
  YANIV_MAX_SEATS,
  YANIV_MAX_SECONDS,
  YANIV_ONE_DECK_SEATS,
  YANIV_OUT_OVER,
  YANIV_OVER_SECONDS,
  YANIV_RESET_AT,
  YANIV_REVEAL_SECONDS,
  YANIV_SLAM_SECONDS,
  YANIV_TURN_SECONDS,
} from '@/lib/economy/config';
import type {
  PrivateYanivState,
  PublicYanivState,
  YanivGroup,
  YanivReveal,
} from '@/lib/protocol/cards';
import { Rng, randomInt } from '@/lib/random';
import {
  Card,
  deal,
  isJoker,
  makeDeck,
  nextSeat,
  rankOf,
  shuffled,
  sortHand,
  suitOf,
} from '../cards/deck';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 8, "יניב": rounds of 5 cards. On your turn you throw a single card, a set (2+
 * of one rank) or a run (3+ in a row of one suit, jokers fill gaps), and take one card:
 * from the closed stock, or the first or last card of the group the previous player
 * threw. Drew from the stock a card that goes on what you just threw? Slam it down
 * at once ("הדבקה"), before the next player moves.
 *
 * With 7 points or less in hand you may call "יניב!" instead of throwing. Everyone
 * shows: anyone with as little or less makes it an "אסאף" (the caller gets +30 and
 * their own hand, the assafers 0); else the caller gets 0. Everybody else adds their
 * hand. A score of exactly 50 drops to 0, exactly 100 to 50, and over 100 is out. The
 * last player still in wins.
 *
 * Values: joker 0, A 1, 2–10 by number, J/Q/K 10. Hands never leave the host before
 * the call; the discards are public.
 */

export interface YanivState extends Stoppable {
  kind: 'yaniv';
  playerIds: string[];
  watchers: string[];
  stage: PublicYanivState['stage'];
  stageEndsAt: number | null;
  round: number;
  decks: number;
  hands: Record<string, Card[]>;
  stock: Card[];
  /** Thrown groups, oldest first; the last one is on top. */
  discard: YanivGroup[];
  scores: Record<string, number>;
  out: string[];
  turn: string | null;
  turnEndsAt: number | null;
  asleepSince: number | null;
  last: PublicYanivState['last'];
  slam: { by: string; card: Card; until: number } | null;
  lastSlam: PublicYanivState['lastSlam'];
  nextStarter: string | null;
  reveal: YanivReveal | null;
  winner: string | null;
  startedAt: number;
  endsAt: number;
  done: boolean;
}

export type YanivAction =
  | { type: 'play'; cards: Card[]; take: 'stock' | 'first' | 'last' }
  | { type: 'slam' }
  | { type: 'yaniv' };

function fail(code: string): never {
  const e = new Error(code) as Error & { code: string };
  e.code = code;
  throw e;
}

// --- cards ----------------------------------------------------------------------------------

/** Points of one card: joker 0, A 1, J/Q/K 10. */
export const cardValue = (c: Card): number => Math.min(10, rankOf(c));
export const handValue = (cards: Card[]): number => cards.reduce((n, c) => n + cardValue(c), 0);

/**
 * What a throw is, in table order, or null when it is not a legal group.
 * A run: 3+ cards of one suit in a row (A low, K high), jokers fill gaps or extend it.
 */
export function readGroup(cards: Card[]): { kind: YanivGroup['kind']; cards: Card[] } | null {
  if (!cards.length || new Set(cards).size !== cards.length) return null;
  if (cards.length === 1) return { kind: 'single', cards: [...cards] };
  const real = cards.filter((c) => !isJoker(c));
  const jokers = cards.filter(isJoker);
  // A set: every card of one rank (or only jokers).
  if (!jokers.length && real.every((c) => rankOf(c) === rankOf(real[0])))
    return { kind: 'set', cards: [...cards] };
  if (!real.length) return { kind: 'set', cards: [...cards] };
  if (cards.length < 3) return null;
  // A run: one suit, distinct ranks, the gaps fit the jokers.
  if (!real.every((c) => suitOf(c) === suitOf(real[0]))) return null;
  const sorted = [...real].sort((a, b) => rankOf(a) - rankOf(b));
  const ranks = sorted.map(rankOf);
  if (new Set(ranks).size !== ranks.length) return null;
  const gaps = ranks[ranks.length - 1] - ranks[0] + 1 - ranks.length;
  if (gaps > jokers.length) return null;
  const spare = jokers.length - gaps;
  const low = ranks[0];
  const high = ranks[ranks.length - 1];
  // Spare jokers go above the run, then below it; the run must stay within A..K.
  const above = Math.min(spare, 13 - high);
  const below = spare - above;
  if (low - below < 1) return null;
  const pool = [...jokers];
  const out: Card[] = [];
  for (let i = 0; i < below; i++) out.push(pool.shift()!);
  let k = 0;
  for (let r = low; r <= high; r++) {
    if (ranks[k] === r) out.push(sorted[k++]);
    else out.push(pool.shift()!);
  }
  for (let i = 0; i < above; i++) out.push(pool.shift()!);
  return { kind: 'run', cards: out };
}

/** The rank a run's card stands for (jokers included), by position. */
function runBounds(g: YanivGroup): { low: number; high: number; suit: string } {
  const i = g.cards.findIndex((c) => !isJoker(c));
  const base = rankOf(g.cards[i]) - i;
  return { low: base, high: base + g.cards.length - 1, suit: suitOf(g.cards[i]) };
}

/** Where a drawn card lands on top of `g` (slam-down), or null when it does not fit. */
export function slamPlace(g: YanivGroup, card: Card): 'start' | 'end' | null {
  if (g.kind === 'run') {
    const { low, high, suit } = runBounds(g);
    if (isJoker(card)) return high < 13 ? 'end' : low > 1 ? 'start' : null;
    if (suitOf(card) !== suit) return null;
    if (rankOf(card) === high + 1) return 'end';
    if (rankOf(card) === low - 1) return 'start';
    return null;
  }
  // A single or a set: the same rank (a joker on jokers).
  return rankOf(card) === rankOf(g.cards[0]) ? 'end' : null;
}

// --- the game -------------------------------------------------------------------------------

const inGame = (s: YanivState) => s.playerIds.filter((id) => !s.out.includes(id));

export function startYaniv(allIds: string[], now: number, rng: Rng): YanivState {
  const playerIds = allIds.slice(0, YANIV_MAX_SEATS);
  return {
    kind: 'yaniv',
    playerIds,
    watchers: allIds.slice(YANIV_MAX_SEATS),
    stage: 'intro',
    stageEndsAt: now + YANIV_INTRO_SECONDS * 1000,
    round: 0,
    decks: playerIds.length > YANIV_ONE_DECK_SEATS ? 2 : 1,
    hands: Object.fromEntries(playerIds.map((id) => [id, []])),
    stock: [],
    discard: [],
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    out: [],
    turn: null,
    turnEndsAt: null,
    asleepSince: null,
    last: null,
    slam: null,
    lastSlam: null,
    nextStarter: playerIds[randomInt(rng, playerIds.length)],
    reveal: null,
    winner: null,
    startedAt: now,
    endsAt: now + YANIV_MAX_SECONDS * 1000,
    done: false,
    stopAfterRound: false,
  };
}

function startRound(s: YanivState, now: number, rng: Rng): YanivState {
  const ids = inGame(s);
  const deck = shuffled(makeDeck({ jokers: true, decks: s.decks }), rng);
  const { hands, rest } = deal(deck, ids, YANIV_HAND);
  const first = rest[0];
  const starter =
    s.nextStarter && ids.includes(s.nextStarter)
      ? s.nextStarter
      : (nextSeat(s.playerIds, s.nextStarter ?? ids[0], (p) => ids.includes(p)) ?? ids[0]);
  return {
    ...s,
    round: s.round + 1,
    stage: 'turn',
    stageEndsAt: null,
    hands: { ...Object.fromEntries(s.playerIds.map((id) => [id, []])), ...hands },
    stock: rest.slice(1),
    discard: [{ cards: [first], kind: 'single', by: null }],
    turn: starter,
    turnEndsAt: now + YANIV_TURN_SECONDS * 1000,
    asleepSince: null,
    last: null,
    slam: null,
    lastSlam: null,
    reveal: null,
  };
}

/** Stock empty: every thrown card but the top group goes back, shuffled. */
function refill(s: YanivState, rng: Rng): YanivState {
  if (s.stock.length) return s;
  const top = s.discard[s.discard.length - 1];
  const back = s.discard.slice(0, -1).flatMap((g) => g.cards);
  return { ...s, stock: shuffled(back, rng), discard: top ? [top] : [] };
}

function play(
  s: YanivState,
  by: string,
  cards: Card[],
  take: 'stock' | 'first' | 'last',
  now: number,
  rng: Rng,
): YanivState {
  const hand = s.hands[by];
  if (!cards.every((c) => hand.includes(c))) fail('NOT_IN_HAND');
  const group = readGroup(cards);
  if (!group) fail('BAD_GROUP');
  // Taking the next player's turn closes any open slam.
  let st: YanivState = { ...s, slam: null };
  const prev = st.discard[st.discard.length - 1] ?? null;
  let took: Card;
  let rest = hand.filter((c) => !cards.includes(c));
  let fromStock = false;
  if (take === 'stock') {
    st = refill(st, rng);
    if (!st.stock.length) fail('STOCK_EMPTY');
    took = st.stock[0];
    st = { ...st, stock: st.stock.slice(1) };
    fromStock = true;
  } else {
    if (!prev) fail('NOTHING_TO_TAKE');
    took = take === 'first' ? prev.cards[0] : prev.cards[prev.cards.length - 1];
    const left = prev.cards.filter((c) => c !== took);
    st = {
      ...st,
      discard: left.length
        ? [...st.discard.slice(0, -1), { ...prev, cards: left }]
        : st.discard.slice(0, -1),
    };
  }
  rest = [...rest, took];
  const thrown: YanivGroup = { cards: group.cards, kind: group.kind, by };
  const next = nextSeat(st.playerIds, by, (p) => !st.out.includes(p));
  const slamOk = fromStock && slamPlace(thrown, took) !== null;
  return {
    ...st,
    hands: { ...st.hands, [by]: rest },
    discard: [...st.discard, thrown],
    turn: next,
    turnEndsAt: now + YANIV_TURN_SECONDS * 1000,
    asleepSince: null,
    last: { by, cards: group.cards, kind: group.kind, took: fromStock ? null : took, at: now },
    slam: slamOk ? { by, card: took, until: now + YANIV_SLAM_SECONDS * 1000 } : null,
  };
}

function slam(s: YanivState, by: string, now: number): YanivState {
  if (!s.slam || s.slam.by !== by || now > s.slam.until) fail('NO_SLAM');
  const top = s.discard[s.discard.length - 1];
  const card = s.slam.card;
  const where = top && top.by === by ? slamPlace(top, card) : null;
  if (!where) fail('NO_SLAM');
  const cards = where === 'start' ? [card, ...top.cards] : [...top.cards, card];
  return {
    ...s,
    hands: { ...s.hands, [by]: s.hands[by].filter((c) => c !== card) },
    discard: [...s.discard.slice(0, -1), { ...top, cards }],
    slam: null,
    lastSlam: { by, card, at: now },
  };
}

/** Score changes after the round: exactly 50 → 0, exactly 100 → 50, over 100 → out. */
export function settleScore(score: number): { score: number; reset?: 'fifty' | 'hundred' } {
  if (score === YANIV_RESET_AT) return { score: 0, reset: 'fifty' };
  if (score === YANIV_HUNDRED_AT) return { score: YANIV_HUNDRED_TO, reset: 'hundred' };
  return { score };
}

function callYaniv(s: YanivState, by: string, now: number): YanivState {
  const ids = inGame(s);
  const values = Object.fromEntries(ids.map((id) => [id, handValue(s.hands[id])]));
  if (values[by] > YANIV_CALL_MAX) fail('TOO_HIGH');
  const assaf = ids.filter((id) => id !== by && values[id] <= values[by]);
  const added: Record<string, number> = {};
  for (const id of ids) {
    if (id === by) added[id] = assaf.length ? YANIV_ASSAF_PENALTY + values[id] : 0;
    else added[id] = assaf.includes(id) ? 0 : values[id];
  }
  const before = { ...s.scores };
  const after: Record<string, number> = { ...s.scores };
  const resets: YanivReveal['resets'] = {};
  const out: string[] = [];
  for (const id of ids) {
    if (!added[id]) continue;
    const r = settleScore(before[id] + added[id]);
    after[id] = r.score;
    if (r.reset) resets[id] = r.reset;
    if (r.score > YANIV_OUT_OVER) out.push(id);
  }
  return {
    ...s,
    stage: 'reveal',
    stageEndsAt: now + YANIV_REVEAL_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    slam: null,
    scores: after,
    out: [...s.out, ...out],
    nextStarter: assaf[0] ?? by,
    reveal: {
      caller: by,
      hands: Object.fromEntries(ids.map((id) => [id, sortHand(s.hands[id])])),
      values,
      assaf,
      added,
      before,
      after,
      resets,
      out,
      at: now,
    },
  };
}

export function yanivAction(
  s: YanivState,
  playerId: string,
  raw: unknown,
  now: number,
  rng: Rng,
): YanivState {
  const a = raw as YanivAction;
  if (s.done || s.stage !== 'turn') fail('NOT_NOW');
  if (!s.playerIds.includes(playerId) || s.out.includes(playerId)) fail('NOT_PLAYING');
  if (a?.type === 'slam') return slam(s, playerId, now);
  if (s.turn !== playerId) fail('NOT_YOUR_TURN');
  if (a?.type === 'yaniv') return callYaniv(s, playerId, now);
  if (a?.type === 'play') {
    if (!Array.isArray(a.cards)) fail('BAD_GROUP');
    if (!['stock', 'first', 'last'].includes(a.take)) fail('BAD_TAKE');
    return play(s, playerId, a.cards, a.take, now, rng);
  }
  fail('BAD_ACTION');
}

/** A turn that plays itself: the best throw by value, a card from the stock. */
export function autoPlay(s: YanivState, id: string): Card[] {
  const hand = s.hands[id];
  // The richest legal group of the hand: sets and runs first, else the highest card.
  let best: Card[] = [];
  let bestValue = -1;
  const consider = (cards: Card[]) => {
    const v = handValue(cards);
    if (readGroup(cards) && v > bestValue) {
      best = cards;
      bestValue = v;
    }
  };
  for (const c of hand) consider([c]);
  for (let r = 1; r <= 13; r++) consider(hand.filter((c) => !isJoker(c) && rankOf(c) === r));
  for (const suit of 'shdc') {
    const same = sortHand(hand.filter((c) => !isJoker(c) && suitOf(c) === suit));
    for (let i = 0; i < same.length; i++)
      for (let j = i + 2; j < same.length; j++) consider(same.slice(i, j + 1));
  }
  return best;
}

function autoTurn(s: YanivState, now: number, rng: Rng): YanivState {
  const id = s.turn!;
  if (handValue(s.hands[id]) <= YANIV_CALL_MAX) return callYaniv(s, id, now);
  const refilled = refill(s, rng);
  return play(refilled, id, autoPlay(s, id), refilled.stock.length ? 'stock' : 'last', now, rng);
}

function toOver(s: YanivState, now: number): YanivState {
  const left = inGame(s);
  const winner = left.length
    ? [...left].sort((a, b) => s.scores[a] - s.scores[b])[0]
    : ([...s.playerIds].sort((a, b) => s.scores[a] - s.scores[b])[0] ?? null);
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + YANIV_OVER_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    slam: null,
    winner,
  };
}

export function yanivTick(
  s: YanivState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean = () => true,
): YanivState {
  if (s.done) return s;
  switch (s.stage) {
    case 'intro':
      return now >= (s.stageEndsAt ?? 0) ? startRound(s, now, rng) : s;
    case 'turn': {
      if (s.slam && now > s.slam.until) s = { ...s, slam: null };
      if (now >= s.endsAt) return toOver(s, now);
      if (!s.turn) return s;
      if (!isConnected(s.turn)) {
        if (s.asleepSince === null) return { ...s, asleepSince: now };
        if (now - s.asleepSince >= YANIV_ASLEEP_TURN_SECONDS * 1000) return autoTurn(s, now, rng);
      } else if (s.asleepSince !== null) s = { ...s, asleepSince: null };
      if (s.turnEndsAt !== null && now >= s.turnEndsAt) return autoTurn(s, now, rng);
      return s;
    }
    case 'reveal': {
      if (now < (s.stageEndsAt ?? 0)) return s;
      if (inGame(s).length <= 1 || s.stopAfterRound || now >= s.endsAt) return toOver(s, now);
      return startRound(s, now, rng);
    }
    case 'over':
      return now >= (s.stageEndsAt ?? 0) ? { ...s, done: true } : s;
  }
}

/** Taken out by the host: their cards go under the stock, and their turn to the next one. */
export function yanivLeave(s: YanivState, id: string, now: number): YanivState {
  if (s.done || s.stage === 'over') return s;
  if (!s.playerIds.includes(id)) return { ...s, watchers: drop(s.watchers, id) };
  const next = nextSeat(s.playerIds, id, (p) => p !== id && !s.out.includes(p));
  const st: YanivState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    out: drop(s.out, id),
    hands: without(s.hands, id),
    scores: without(s.scores, id),
    stock: s.stage === 'turn' ? [...s.stock, ...s.hands[id]] : s.stock,
    slam: s.slam?.by === id ? null : s.slam,
    nextStarter: s.nextStarter === id ? next : s.nextStarter,
  };
  if (inGame(st).length <= 1) return st.stage === 'reveal' ? st : toOver(st, now);
  if (s.turn !== id) return st;
  return { ...st, turn: next, turnEndsAt: now + YANIV_TURN_SECONDS * 1000, asleepSince: null };
}

export function yanivRequestStop(s: YanivState, now: number): YanivState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'intro') return toOver(s, now);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

/** Places: the winner n, then the lowest scores; out players by when they went out. */
export function yanivScores(s: YanivState): Record<string, number> {
  const n = s.playerIds.length;
  const order = [
    ...inGame(s).sort((a, b) =>
      a === s.winner ? -1 : b === s.winner ? 1 : s.scores[a] - s.scores[b],
    ),
    ...[...s.out].reverse(),
  ];
  return Object.fromEntries(order.map((id, i) => [id, n - i]));
}

export function yanivPublic(s: YanivState, now: number): PublicYanivState {
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    round: s.round,
    seats: s.playerIds.map((id) => ({
      id,
      cards: s.hands[id].length,
      score: s.scores[id],
      out: s.out.includes(id),
    })),
    watchers: s.watchers,
    top: s.discard[s.discard.length - 1] ?? null,
    stock: s.stock.length,
    discarded: s.discard.reduce((n, g) => n + g.cards.length, 0),
    turn: s.turn,
    turnEndsAt: s.turnEndsAt,
    last: s.last,
    slam: s.slam ? { by: s.slam.by, until: s.slam.until } : null,
    lastSlam: s.lastSlam,
    reveal: s.stage === 'reveal' || s.stage === 'over' ? s.reveal : null,
    outOrder: s.out,
    winner: s.winner,
    callMax: YANIV_CALL_MAX,
    stopAfterRound: !!s.stopAfterRound,
    now,
  };
}

export const yanivModule: GameModule<YanivState, PublicYanivState, PrivateYanivState> = {
  id: 'yaniv',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: YANIV_MAX_SEATS,
  start: ({ playerIds, now, rng }) => startYaniv(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => yanivAction(s, playerId, action, ctx.now, ctx.rng),
  onTick: (s, ctx) => yanivTick(s, ctx.now, ctx.rng, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: yanivScores(s),
    stats: Object.fromEntries(s.playerIds.map((id) => [id, { yanivWon: s.winner === id ? 1 : 0 }])),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage !== 'turn') return s.stageEndsAt;
    const t = [s.endsAt, s.turnEndsAt, s.slam ? s.slam.until + 1 : null].filter(
      (x): x is number => x !== null,
    );
    return t.length ? Math.min(...t) : null;
  },
  publicView: yanivPublic,
  privateView: (s, playerId) => {
    if (!s.playerIds.includes(playerId)) return null;
    const hand = s.hands[playerId];
    const myTurn = s.stage === 'turn' && s.turn === playerId;
    return {
      hand: hand.length ? sortHand(hand) : null,
      value: handValue(hand),
      myTurn,
      canYaniv: myTurn && handValue(hand) <= YANIV_CALL_MAX,
      slamCard: s.slam && s.slam.by === playerId ? s.slam.card : null,
    };
  },
  leave: (s, id, ctx) => yanivLeave(s, id, ctx.now),
  requestStop: yanivRequestStop,
};
