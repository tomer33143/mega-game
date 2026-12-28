import {
  GRAB_FREE_SECONDS,
  GRAB_INTRO_SECONDS,
  GRAB_MAX_SECONDS,
  GRAB_OUT_DELAY_SECONDS,
  GRAB_OVER_SECONDS,
  GRAB_PAUSE_SECONDS,
  GRAB_TURN_SECONDS,
} from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import type { GrabKind, GrabPet, PrivateGrabState, PublicGrabState } from '@/lib/protocol/grab';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 6, "חטוף!": 80 cards dealt face down to everyone. In turn, each player flips
 * the top of their hand onto their own face-up pile. When two face-up tops show the
 * same symbol (colour does not matter), those players race to grab the statue in the
 * middle: the fastest wins the duel and the slower ones collect the winner's face-up
 * pile and the pile under the statue. Grabbing when nothing matches collects every
 * face-up card on the table. First to have no cards at all wins.
 *
 * Special cards: "חטוף!" (anyone may grab; the winner puts their pile under the
 * statue), "שלוף!" (everyone flips at once), "צבע!" (match by colour
 * for as long as the card is face up on top of a pile; stage 6.5: the rule is read
 * from the table, never kept as a separate flag that a grab could switch off).
 *
 * Stage 6.5, sleeping phones: a player who is not connected is skipped in the turn
 * order, does not flip on "שלוף!" and does not count in a match. Their cards stay
 * where they are, and they come back into the turn order when the phone wakes.
 *
 * The host decides who was first: actions are handled one at a time in arrival
 * order, so the first grab that reaches the host wins and later ones are too late
 * (no penalty).
 */

export const GRAB_SYMBOLS = 18;
export const GRAB_COLORS = 4;
export const GRAB_DECK_SIZE = 80;
/** Card numbers of the special cards. */
export const GRAB_ALL = [72, 73, 74];
export const DRAW_ALL = [75, 76, 77];
export const BY_COLOR = [78, 79];

export type GrabCard =
  | { type: 'symbol'; symbol: number; color: number }
  | { type: 'in' }
  | { type: 'out' }
  | { type: 'color' };

export function grabCard(id: number): GrabCard {
  if (id < GRAB_SYMBOLS * GRAB_COLORS)
    return { type: 'symbol', symbol: id % GRAB_SYMBOLS, color: Math.floor(id / GRAB_SYMBOLS) };
  if (GRAB_ALL.includes(id)) return { type: 'in' };
  if (DRAW_ALL.includes(id)) return { type: 'out' };
  return { type: 'color' };
}

/** Do two face-up cards match under the current rule? Special cards never match. */
export function cardsMatch(a: number, b: number, mode: 'symbol' | 'color'): boolean {
  const x = grabCard(a);
  const y = grabCard(b);
  if (x.type !== 'symbol' || y.type !== 'symbol') return false;
  return mode === 'color' ? x.color === y.color : x.symbol === y.symbol;
}

export interface GrabMoment {
  by: string;
  at: number;
  kind: GrabKind;
  matched: string[];
  collected: Record<string, number>;
  toMiddle: number;
  /** Stage 6.5: the rule the grab was judged by, and the grabber's card, for the TV's line. */
  rule?: 'symbol' | 'color';
  card?: number | null;
}

export interface GrabState extends Stoppable {
  kind: 'grab';
  /** A cat or a dog on the table (missing in an old backup: a cat). */
  pet?: GrabPet;
  playerIds: string[];
  stage: 'intro' | 'play' | 'grab' | 'over';
  stageStartedAt: number;
  stageEndsAt: number | null;
  /** Face down, secret. The top is the last element. */
  hands: Record<string, number[]>;
  /** Face up. The top is the last element. */
  piles: Record<string, number[]>;
  /** Under the statue. */
  middle: number[];
  turn: string | null;
  turnEndsAt: number | null;
  /** Players whose phone is asleep right now (refreshed on every tick). */
  asleep?: string[];
  freeUntil: number | null;
  outAt: number | null;
  lastDraw: { by: string; card: number; at: number } | null;
  grab: GrabMoment | null;
  /** Who plays after the grab pause. */
  nextTurn: string | null;
  draws: number;
  grabs: Record<string, number>;
  wrongGrabs: Record<string, number>;
  winner: string | null;
  endsAt: number;
  done: boolean;
}

export class GrabError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const sec = (s: number) => Math.round(s * 1000);
/** Safety net: a game that somehow never ends stops after this many flips. */
const MAX_DRAWS = 3000;

export function startGrab(playerIds: string[], now: number, rng: Rng): GrabState {
  const deck = shuffle(
    Array.from({ length: GRAB_DECK_SIZE }, (_, i) => i),
    rng,
  );
  const n = playerIds.length;
  const each = Math.floor(GRAB_DECK_SIZE / n);
  const hands: Record<string, number[]> = {};
  const piles: Record<string, number[]> = {};
  playerIds.forEach((id, i) => {
    hands[id] = deck.slice(i * each, (i + 1) * each);
    piles[id] = [];
  });
  const zero = Object.fromEntries(playerIds.map((id) => [id, 0]));
  return {
    kind: 'grab',
    playerIds: [...playerIds],
    stage: 'intro',
    stageStartedAt: now,
    stageEndsAt: now + sec(GRAB_INTRO_SECONDS),
    hands,
    piles,
    // What does not divide evenly starts under the statue.
    middle: deck.slice(n * each),
    turn: playerIds[Math.floor(rng() * n)] ?? null,
    turnEndsAt: null,
    asleep: [],
    freeUntil: null,
    outAt: null,
    lastDraw: null,
    grab: null,
    nextTurn: null,
    draws: 0,
    grabs: { ...zero },
    wrongGrabs: { ...zero },
    winner: null,
    endsAt: now + sec(GRAB_INTRO_SECONDS + GRAB_MAX_SECONDS),
    done: false,
    pet: rng() < 0.5 ? 'cat' : 'dog',
  };
}

export const cardsLeft = (s: GrabState, id: string) =>
  (s.hands[id]?.length ?? 0) + (s.piles[id]?.length ?? 0);
const top = (s: GrabState, id: string): number | null => {
  const p = s.piles[id];
  return p && p.length ? p[p.length - 1] : null;
};

const isAsleep = (s: GrabState, id: string) => (s.asleep ?? []).includes(id);
const awakeIds = (s: GrabState) => s.playerIds.filter((id) => !isAsleep(s, id));

/**
 * The matching rule right now: by colour while a "צבע!" card lies face up on
 * top of any pile (of a player who is in play), by symbol otherwise.
 */
export function grabMode(s: GrabState): 'symbol' | 'color' {
  return awakeIds(s).some((id) => {
    const t = top(s, id);
    return t !== null && grabCard(t).type === 'color';
  })
    ? 'color'
    : 'symbol';
}

/** Players whose face-up top matches this player's top (under the current rule). */
export function matchesOf(s: GrabState, id: string): string[] {
  const mine = top(s, id);
  if (mine === null || isAsleep(s, id)) return [];
  const mode = grabMode(s);
  return s.playerIds.filter((o) => {
    if (o === id || isAsleep(s, o)) return false;
    const t = top(s, o);
    return t !== null && cardsMatch(mine, t, mode);
  });
}

/** Is there anything to grab right now (a match anywhere, or "חטוף!")? */
export function grabOpen(s: GrabState): boolean {
  return s.freeUntil !== null || s.playerIds.some((id) => matchesOf(s, id).length > 0);
}

/** Can this player flip now (awake, with cards in hand)? */
const canFlip = (s: GrabState, id: string) => !isAsleep(s, id) && s.hands[id]?.length > 0;

/** The next awake player after `from` who still has cards in hand (or null when nobody has). */
function nextWithHand(s: GrabState, from: string | null): string | null {
  const n = s.playerIds.length;
  const start = from ? s.playerIds.indexOf(from) : -1;
  for (let k = 1; k <= n; k++) {
    const id = s.playerIds[(start + k + n) % n];
    if (canFlip(s, id)) return id;
  }
  return null;
}

/** No awake player has a hand left: their face-up piles turn back over into their hands. */
function recycle(s: GrabState): GrabState {
  const hands = { ...s.hands };
  const piles = { ...s.piles };
  for (const id of awakeIds(s)) {
    hands[id] = [...piles[id]].reverse();
    piles[id] = [];
  }
  return { ...s, hands, piles };
}

function withWinner(s: GrabState, now: number): GrabState {
  const w = s.playerIds.find((id) => cardsLeft(s, id) === 0);
  if (!w) return s;
  return {
    ...s,
    winner: w,
    stage: 'over',
    stageStartedAt: now,
    stageEndsAt: now + sec(GRAB_OVER_SECONDS),
    turn: null,
    turnEndsAt: null,
    freeUntil: null,
    outAt: null,
  };
}

function toOver(s: GrabState, now: number): GrabState {
  return {
    ...s,
    stage: 'over',
    stageStartedAt: now,
    stageEndsAt: now + sec(GRAB_OVER_SECONDS),
    turn: null,
    turnEndsAt: null,
    freeUntil: null,
    outAt: null,
  };
}

/**
 * Sets the turn (skipping empty hands and sleeping phones) and its timer; recycles when
 * nobody can flip. With fewer than two awake players the turn waits (turn null) until
 * someone comes back.
 */
function passTurn(s: GrabState, to: string | null, now: number): GrabState {
  if (awakeIds(s).length < 2) return { ...s, turn: null, turnEndsAt: null };
  let next = to && canFlip(s, to) ? to : nextWithHand(s, to);
  if (next === null) {
    s = recycle(s);
    next = to && canFlip(s, to) ? to : nextWithHand(s, to);
  }
  return { ...s, turn: next, turnEndsAt: next ? now + sec(GRAB_TURN_SECONDS) : null };
}

/** Flips one card from a hand onto its pile and applies a special card. */
function flip(s: GrabState, id: string, now: number): { s: GrabState; card: number } {
  const hand = s.hands[id];
  const card = hand[hand.length - 1];
  let next: GrabState = {
    ...s,
    hands: { ...s.hands, [id]: hand.slice(0, -1) },
    piles: { ...s.piles, [id]: [...s.piles[id], card] },
    lastDraw: { by: id, card, at: now },
    draws: s.draws + 1,
  };
  const c = grabCard(card);
  if (c.type === 'in') next = { ...next, freeUntil: now + sec(GRAB_FREE_SECONDS) };
  else if (c.type === 'out') next = { ...next, outAt: now + sec(GRAB_OUT_DELAY_SECONDS) };
  // "צבע!" needs nothing here: grabMode() reads them from the table.
  return { s: next, card };
}

function draw(s: GrabState, id: string, now: number): GrabState {
  const { s: next } = flip(s, id, now);
  if (next.draws >= MAX_DRAWS) return toOver(next, now);
  // While "חטוף!" or "שלוף!" is pending, the turn clock waits for them.
  if (next.freeUntil !== null || next.outAt !== null)
    return { ...next, turn: nextWithHand(next, id) ?? id, turnEndsAt: null };
  return passTurn(next, nextWithHand(next, id), now);
}

/** Deals `cards` round-robin to the bottom of these players' hands. */
function giveTo(
  hands: Record<string, number[]>,
  to: string[],
  cards: number[],
): Record<string, number> {
  const got: Record<string, number> = Object.fromEntries(to.map((id) => [id, 0]));
  cards.forEach((c, i) => {
    const id = to[i % to.length];
    hands[id] = [c, ...hands[id]];
    got[id] += 1;
  });
  return got;
}

function doGrab(s: GrabState, id: string, now: number): GrabState {
  const hands = { ...s.hands };
  const piles = { ...s.piles };
  let middle = s.middle;
  const rule = grabMode(s);
  const card = top(s, id);
  let moment: GrabMoment;
  let nextTurn: string;
  if (s.freeUntil !== null) {
    // "חטוף!": the fastest puts their face-up pile under the statue.
    moment = {
      by: id,
      at: now,
      kind: 'free',
      matched: [],
      collected: {},
      toMiddle: piles[id].length,
    };
    middle = [...middle, ...piles[id]];
    piles[id] = [];
    nextTurn = id;
  } else {
    const matched = matchesOf(s, id);
    if (matched.length) {
      // A duel: the slower ones collect the winner's face-up pile and the middle.
      const cards = [...piles[id], ...middle];
      piles[id] = [];
      middle = [];
      const collected = giveTo(hands, matched, cards);
      moment = { by: id, at: now, kind: 'duel', matched, collected, toMiddle: 0 };
      nextTurn = matched[0];
    } else {
      // Nothing matched: the grabber collects every face-up card on the table.
      const cards = s.playerIds.flatMap((p) => piles[p]);
      for (const p of s.playerIds) piles[p] = [];
      const collected = giveTo(hands, [id], cards);
      moment = { by: id, at: now, kind: 'wrong', matched: [], collected, toMiddle: 0 };
      nextTurn = id;
    }
  }
  moment = { ...moment, rule, card };
  const next: GrabState = {
    ...s,
    hands,
    piles,
    middle,
    freeUntil: null,
    outAt: null,
    grab: moment,
    nextTurn,
    stage: 'grab',
    stageStartedAt: now,
    stageEndsAt: now + sec(GRAB_PAUSE_SECONDS),
    turnEndsAt: null,
    grabs: moment.kind === 'wrong' ? s.grabs : { ...s.grabs, [id]: (s.grabs[id] ?? 0) + 1 },
    wrongGrabs:
      moment.kind === 'wrong'
        ? { ...s.wrongGrabs, [id]: (s.wrongGrabs[id] ?? 0) + 1 }
        : s.wrongGrabs,
  };
  return next;
}

export function grabAction(
  s: GrabState,
  playerId: string,
  action: unknown,
  now: number,
): GrabState {
  const a = action as { type?: string };
  if (!s.playerIds.includes(playerId)) throw new GrabError('NOT_IN_GAME');
  // A phone that acts is awake (the next tick confirms it from the connection).
  if (isAsleep(s, playerId)) s = { ...s, asleep: (s.asleep ?? []).filter((x) => x !== playerId) };
  if (a?.type === 'grab') {
    // Late grabs (someone was faster) land in the pause and are simply too late.
    if (s.stage !== 'play') throw new GrabError('TOO_LATE');
    return doGrab(s, playerId, now);
  }
  if (a?.type === 'draw') {
    if (s.stage !== 'play') throw new GrabError('NOT_PLAYING');
    if (s.turn !== playerId) throw new GrabError('NOT_YOUR_TURN');
    if (s.outAt !== null || s.freeUntil !== null) throw new GrabError('WAIT');
    if (!s.hands[playerId].length) throw new GrabError('NO_CARDS');
    return draw(s, playerId, now);
  }
  throw new GrabError('UNKNOWN_ACTION');
}

/** Taken out by the host: their cards leave the table with them. */
export function grabLeave(s: GrabState, id: string, now: number): GrabState {
  if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
  const n = s.playerIds.length;
  const next = s.playerIds[(s.playerIds.indexOf(id) + 1) % n];
  const st: GrabState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    hands: without(s.hands, id),
    piles: without(s.piles, id),
    grabs: without(s.grabs, id),
    wrongGrabs: without(s.wrongGrabs, id),
    asleep: drop(s.asleep ?? [], id),
    nextTurn: s.nextTurn === id ? next : s.nextTurn,
    turn: s.turn === id ? next : s.turn,
    grab: s.grab && {
      ...s.grab,
      matched: drop(s.grab.matched, id),
      collected: without(s.grab.collected, id),
    },
  };
  if (st.playerIds.length < 2) return toOver(st, now);
  if (s.turn !== id || s.stage !== 'play') return st;
  if (s.freeUntil !== null || s.outAt !== null) return st;
  return passTurn(st, next, now);
}

/** Refreshes who is asleep; a waiting turn starts again when enough players are back. */
function refreshAsleep(s: GrabState, isConnected: (id: string) => boolean, now: number): GrabState {
  const asleep = s.playerIds.filter((id) => !isConnected(id));
  const prev = s.asleep ?? [];
  if (asleep.length === prev.length && asleep.every((id) => prev.includes(id))) return s;
  let next: GrabState = { ...s, asleep };
  if (next.stage !== 'play' || next.outAt !== null || next.freeUntil !== null) return next;
  // The player in turn fell asleep, or the table was waiting: pass the turn on.
  if (next.turn === null || isAsleep(next, next.turn) || awakeIds(next).length < 2)
    next = passTurn(next, next.turn, now);
  return next;
}

export function grabTick(
  s: GrabState,
  now: number,
  isConnected: (id: string) => boolean = () => true,
): GrabState {
  if (s.done) return s;
  s = refreshAsleep(s, isConnected, now);
  if (s.stage === 'intro') {
    if (s.stageEndsAt !== null && now >= s.stageEndsAt)
      return passTurn({ ...s, stage: 'play', stageStartedAt: now, stageEndsAt: null }, s.turn, now);
    return s;
  }
  if (s.stage === 'over') {
    if (s.stageEndsAt !== null && now >= s.stageEndsAt) return { ...s, done: true };
    return s;
  }
  if (s.stage === 'grab') {
    if (s.stageEndsAt === null || now < s.stageEndsAt) return s;
    const won = withWinner(s, now);
    if (won.winner) return won;
    if (s.stopAfterRound) return toOver(s, now);
    return passTurn(
      { ...s, stage: 'play', stageStartedAt: now, stageEndsAt: null, nextTurn: null },
      s.nextTurn,
      now,
    );
  }
  // play
  if (now >= s.endsAt) return toOver(s, now);
  if (s.outAt !== null && now >= s.outAt) {
    // Arrows out: everyone with a hand flips at once.
    let next: GrabState = { ...s, outAt: null };
    for (const id of s.playerIds) if (canFlip(next, id)) next = flip(next, id, now).s;
    if (next.outAt !== null && next.outAt <= now) next = { ...next, outAt: null };
    const won = withWinner(next, now);
    if (won.winner) return won;
    if (next.freeUntil !== null || next.outAt !== null) return { ...next, turnEndsAt: null };
    return passTurn(next, next.turn, now);
  }
  if (s.freeUntil !== null && now >= s.freeUntil)
    return passTurn({ ...s, freeUntil: null }, s.turn, now);
  if (s.turn && s.turnEndsAt !== null && now >= s.turnEndsAt) {
    if (s.stopAfterRound) return toOver(s, now);
    return draw(s, s.turn, now);
  }
  return s;
}

export function grabRequestStop(s: GrabState, now: number): GrabState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'grab') return { ...s, stopAfterRound: true };
  return toOver({ ...s, stopAfterRound: true }, now);
}

/** Finishing order: the winner first, then by the fewest cards left (ties share a place). */
export function grabScores(s: GrabState): Record<string, number> {
  const n = s.playerIds.length;
  const left = (id: string) => (id === s.winner ? -1 : cardsLeft(s, id));
  const out: Record<string, number> = {};
  for (const id of s.playerIds) {
    const better = s.playerIds.filter((o) => left(o) < left(id)).length;
    out[id] = n - better;
  }
  return out;
}

export function grabPublic(s: GrabState, now: number): PublicGrabState {
  return {
    pet: s.pet ?? 'cat',
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    seats: s.playerIds.map((id) => ({
      id,
      hand: s.hands[id].length,
      pile: s.piles[id].length,
      top: top(s, id),
    })),
    middle: s.middle.length,
    turn: s.turn,
    turnEndsAt: s.turnEndsAt,
    mode: grabMode(s),
    asleep: s.asleep ?? [],
    freeUntil: s.freeUntil,
    outAt: s.outAt,
    lastDraw: s.lastDraw,
    grab: s.grab,
    draws: s.draws,
    winner: s.winner,
    endsAt: s.endsAt,
    now,
  };
}

export const grabModule: GameModule<GrabState, PublicGrabState, PrivateGrabState> = {
  id: 'grab',
  kind: 'prize',
  minPlayers: 3,
  // Every player in the room plays (up to 12), nobody watches.
  maxPlayers: 12,
  start: ({ playerIds, now, rng }) => startGrab(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => grabAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => grabTick(s, ctx.now, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: grabScores(s),
    stats: Object.fromEntries(
      s.playerIds.map((id) => [
        id,
        {
          grabWon: s.winner === id ? 1 : 0,
          grabs: s.grabs[id] ?? 0,
          grabWrong: s.wrongGrabs[id] ?? 0,
        },
      ]),
    ),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage !== 'play') return s.stageEndsAt;
    const t = [s.endsAt, s.turnEndsAt, s.outAt, s.freeUntil].filter((x): x is number => x !== null);
    return Math.min(...t);
  },
  publicView: grabPublic,
  privateView: (s, playerId) =>
    s.playerIds.includes(playerId)
      ? { hand: s.hands[playerId].length, myTurn: s.stage === 'play' && s.turn === playerId }
      : null,
  leave: (s, id, ctx) => grabLeave(s, id, ctx.now),
  requestStop: grabRequestStop,
};
