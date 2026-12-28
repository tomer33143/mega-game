import {
  PRES_ASLEEP_TURN_SECONDS,
  PRES_EXCHANGE_SECONDS,
  PRES_FINAL_BANNER_SECONDS,
  PRES_FINAL_MULTIPLIER,
  PRES_INTRO_SECONDS,
  PRES_MAX_SEATS,
  PRES_MIN_SEATS,
  PRES_OVER_SECONDS,
  PRES_POINTS_ASSHOLE,
  PRES_POINTS_CITIZEN,
  PRES_POINTS_PRESIDENT,
  PRES_POINTS_VICE_ASSHOLE,
  PRES_POINTS_VP,
  PRES_QUAD,
  PRES_ROUNDS,
  PRES_ROUND_END_SECONDS,
  PRES_SWAP_PRESIDENT,
  PRES_SWAP_VP,
  PRES_THREES_SECONDS,
  PRES_TURN_SECONDS,
} from '@/lib/economy/config';
import type {
  PresidentPlay,
  PresidentSwap,
  PresidentTitle,
  PrivatePresidentState,
  PublicPresidentState,
} from '@/lib/protocol/cards';
import { Rng } from '@/lib/random';
import { Card, isJoker, makeDeck, nextSeat, rankOf, shuffled } from '../cards/deck';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 9, "פרזידנט" (President), the full folk version:
 *  - 52 cards + 2 jokers, all dealt. Low to high: 3 … K, A, 2, joker.
 *  - Every round starts with everyone throwing all their 3s to the middle. Round 1:
 *    whoever held 3♣ leads; later rounds: the seat after the asshole (who plays last).
 *  - The leader plays a single, a pair, a triple or a quad of one value (a joker fills
 *    in). Each next player plays as many cards of a higher or the same value, cuts, or
 *    passes (out of the trick). The same value (stage 10) skips the next player.
 *  - A 2 (or a joker played on its own, as a 2) cuts: the pile is cleared and the
 *    cutter leads again. When everyone else passed, the pile is cleared too and the last
 *    player leads.
 *  - Four of one value cut too, and whoever completed them leads again: a quad played at
 *    once, a pair on the same pair, or the fourth single after three of the same.
 *  - Whoever plays their last cards clears the pile: the next player leads.
 *  - Finishing with a cut (a 2) makes you the asshole of the next round, whatever your
 *    place.
 *  - Titles: president, vice president, citizens, vice asshole, asshole (3 players: no
 *    vices). Points by title each round, ×3 in the last round; the session is
 *    PRES_ROUNDS rounds.
 *  - From round 2, before the 3s are thrown: the president takes 2 cards from the
 *    asshole, the vice president 1 from the vice asshole. Two ways to take, switchable at
 *    any time: the panel (ask for a value; the host checks the bottom's hand) or
 *    negotiation (the bottom offers a card, the top takes it or vetoes it; a vetoed card
 *    may not be offered again). Then the top gives as many cards back, forced.
 *
 * Hands never leave the host. Played cards are open (they lie face up on the table).
 */

export interface SwapState {
  top: string;
  bottom: string;
  need: number;
  got: Card[];
  mode: PresidentSwap['mode'];
  offer: Card | null;
  vetoed: Card[];
  step: PresidentSwap['step'];
  ask: { power: number; ok: boolean; at: number } | null;
  received: Card[];
  event: PresidentSwap['event'];
  asleepSince: number | null;
}

export interface PresidentState extends Stoppable {
  kind: 'president';
  playerIds: string[];
  watchers: string[];
  stage: PublicPresidentState['stage'];
  stageEndsAt: number | null;
  round: number;
  rounds: number;
  hands: Record<string, Card[]>;
  scores: Record<string, number>;
  titles: Record<string, PresidentTitle> | null;
  top: PresidentPlay | null;
  pileCount: number;
  /** Cards of the top value in a row on the pile (four of them cut). */
  sameCount?: number;
  /** Who played the top group (the trick goes back to them). */
  lastBy: string | null;
  passes: string[];
  turn: string | null;
  turnEndsAt: number | null;
  asleepSince: number | null;
  last: PublicPresidentState['last'];
  cut: PublicPresidentState['cut'];
  /** Stage 10: the same value was played and this player was skipped. */
  skip?: PublicPresidentState['skip'];
  twoOutAt: PublicPresidentState['twoOutAt'];
  threes: Record<string, Card[]>;
  /** Who leads after the 3s are thrown. */
  starter: string | null;
  finishers: string[];
  twoOuts: string[];
  swaps: SwapState[] | null;
  /** What the top of each pair gave this round (by the player who got it). */
  gifts?: Record<string, { from: string; cards: Card[]; at: number }>;
  roundResult: PublicPresidentState['roundResult'];
  winner: string | null;
  done: boolean;
}

export type PresidentAction =
  | { type: 'play'; cards: Card[] }
  | { type: 'pass' }
  | { type: 'mode'; mode: 'panel' | 'veto' }
  | { type: 'ask'; power: number }
  | { type: 'offer'; card: Card }
  | { type: 'accept' }
  | { type: 'veto' }
  | { type: 'give'; cards: Card[] };

function fail(code: string): never {
  const e = new Error(code) as Error & { code: string };
  e.code = code;
  throw e;
}

/** 3 … 13 (K), A 14, 2 15, joker 16. */
export function power(c: Card): number {
  if (isJoker(c)) return 16;
  const r = rankOf(c);
  return r === 1 ? 14 : r === 2 ? 15 : r;
}
export const isCutCard = (c: Card) => isJoker(c) || rankOf(c) === 2;

/** Hand order on the phone: 3 up to the jokers. */
export const sortByPower = (cards: Card[]): Card[] =>
  [...cards].sort((a, b) => power(a) - power(b) || a.localeCompare(b));

/** Reads a group: one value (jokers fill in), 1–4 cards. Null if it is not a group. */
export function readPlay(
  cards: Card[],
): { power: number; cut: boolean; how: 'two' | 'joker' } | null {
  if (cards.length < 1 || cards.length > 4 || new Set(cards).size !== cards.length) return null;
  const real = cards.filter((c) => !isJoker(c));
  if (real.length === 0) return { power: 16, cut: true, how: 'joker' };
  const r = rankOf(real[0]);
  if (!real.every((c) => rankOf(c) === r)) return null;
  if (r === 2) return { power: 15, cut: true, how: 'two' };
  return { power: power(real[0]), cut: false, how: 'two' };
}

/**
 * May this group go on `top`? A cut always may; else the same count, of a higher or the
 * same value (stage 10: the same value skips the next player).
 */
export function beats(cards: Card[], top: PresidentPlay | null): boolean {
  const g = readPlay(cards);
  if (!g) return false;
  if (!top || g.cut) return true;
  return cards.length === top.cards.length && g.power >= top.power;
}

/** The cards that can be part of a legal play on `top`. */
export function playableCards(hand: Card[], top: PresidentPlay | null): Card[] {
  if (!top) return [...hand];
  const jokers = hand.filter(isJoker).length;
  const need = top.cards.length;
  return hand.filter((c) => {
    if (isCutCard(c)) return true;
    if (power(c) < top.power) return false;
    return hand.filter((x) => !isJoker(x) && rankOf(x) === rankOf(c)).length + jokers >= need;
  });
}

export function titlesFor(order: string[]): Record<string, PresidentTitle> {
  const n = order.length;
  return Object.fromEntries(
    order.map((id, i): [string, PresidentTitle] => {
      if (i === 0) return [id, 'president'];
      if (i === n - 1) return [id, 'asshole'];
      if (n >= 4 && i === 1) return [id, 'vp'];
      if (n >= 4 && i === n - 2) return [id, 'viceAsshole'];
      return [id, 'citizen'];
    }),
  );
}

export const TITLE_POINTS: Record<PresidentTitle, number> = {
  president: PRES_POINTS_PRESIDENT,
  vp: PRES_POINTS_VP,
  citizen: PRES_POINTS_CITIZEN,
  viceAsshole: PRES_POINTS_VICE_ASSHOLE,
  asshole: PRES_POINTS_ASSHOLE,
};

/** Deal the whole deck round the table. */
function dealAll(ids: string[], rng: Rng): Record<string, Card[]> {
  const deck = shuffled(makeDeck({ jokers: true }), rng);
  const hands: Record<string, Card[]> = Object.fromEntries(ids.map((id) => [id, []]));
  deck.forEach((c, i) => hands[ids[i % ids.length]].push(c));
  return hands;
}

const isFinal = (s: PresidentState) => s.round >= s.rounds;

export function startPresident(
  allIds: string[],
  now: number,
  rng: Rng,
  rounds = PRES_ROUNDS,
): PresidentState {
  const playerIds = allIds.slice(0, PRES_MAX_SEATS);
  return {
    kind: 'president',
    playerIds,
    watchers: allIds.slice(PRES_MAX_SEATS),
    stage: 'intro',
    stageEndsAt: now + PRES_INTRO_SECONDS * 1000,
    round: 1,
    rounds: Math.max(1, rounds),
    hands: dealAll(playerIds, rng),
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    titles: null,
    top: null,
    pileCount: 0,
    sameCount: 0,
    lastBy: null,
    passes: [],
    turn: null,
    turnEndsAt: null,
    asleepSince: null,
    last: null,
    cut: null,
    skip: null,
    twoOutAt: null,
    threes: {},
    starter: null,
    finishers: [],
    twoOuts: [],
    swaps: null,
    roundResult: null,
    winner: null,
    done: false,
    stopAfterRound: false,
  };
}

// --- The 3s and the first turn ---------------------------------------------------------

function toThrees(s: PresidentState, now: number): PresidentState {
  const hands: Record<string, Card[]> = {};
  const threes: Record<string, Card[]> = {};
  let clubs: string | null = null;
  for (const id of s.playerIds) {
    const mine = s.hands[id].filter((c) => !isJoker(c) && rankOf(c) === 3);
    if (mine.some((c) => c.startsWith('3c'))) clubs = id;
    threes[id] = mine;
    hands[id] = s.hands[id].filter((c) => !mine.includes(c));
  }
  const asshole = s.titles
    ? (Object.entries(s.titles).find(([, t]) => t === 'asshole')?.[0] ?? null)
    : null;
  const has = (p: string) => hands[p].length > 0;
  const starter =
    s.round === 1 || !asshole
      ? clubs && has(clubs)
        ? clubs
        : (s.playerIds.find(has) ?? s.playerIds[0])
      : (nextSeat(s.playerIds, asshole, has) ?? asshole);
  const secs = PRES_THREES_SECONDS + (isFinal(s) && s.rounds > 1 ? PRES_FINAL_BANNER_SECONDS : 0);
  return {
    ...s,
    stage: 'threes',
    stageEndsAt: now + secs * 1000,
    hands,
    threes,
    starter,
    swaps: null,
  };
}

function toTurn(s: PresidentState, id: string, now: number): PresidentState {
  return {
    ...s,
    stage: 'turn',
    stageEndsAt: null,
    turn: id,
    turnEndsAt: now + PRES_TURN_SECONDS * 1000,
    asleepSince: null,
  };
}

// --- Playing ------------------------------------------------------------------------------

const active = (s: PresidentState, id: string) => s.hands[id].length > 0;

/** The pile is cleared; `leader` (or the next one still holding cards) leads. */
function clearPile(
  s: PresidentState,
  leader: string,
  how: NonNullable<PresidentState['cut']>['how'],
  by: string,
  now: number,
): PresidentState {
  const lead = active(s, leader) ? leader : nextSeat(s.playerIds, leader, (p) => active(s, p));
  const st: PresidentState = {
    ...s,
    top: null,
    pileCount: 0,
    sameCount: 0,
    lastBy: null,
    passes: [],
    cut: { by, how, at: now },
  };
  return lead ? toTurn(st, lead, now) : st;
}

/** Whoever is next in the trick, or the trick is over. */
function advance(s: PresidentState, from: string, now: number): PresidentState {
  if (s.playerIds.filter((p) => active(s, p)).length <= 1) return endRound(s, now);
  const next = nextSeat(s.playerIds, from, (p) => active(s, p) && !s.passes.includes(p));
  if (!next || next === s.lastBy)
    return clearPile(s, s.lastBy ?? from, 'pass', s.lastBy ?? from, now);
  return toTurn(s, next, now);
}

function play(s: PresidentState, by: string, cards: Card[], now: number): PresidentState {
  if (!cards.every((c) => s.hands[by].includes(c))) fail('NOT_IN_HAND');
  const g = readPlay(cards);
  if (!g) fail('BAD_GROUP');
  if (!beats(cards, s.top)) fail('TOO_LOW');
  const hand = s.hands[by].filter((c) => !cards.includes(c));
  const p: PresidentPlay = { by, cards, power: g.power, cut: g.cut, at: now };
  let st: PresidentState = {
    ...s,
    hands: { ...s.hands, [by]: hand },
    last: { ...p, kind: 'play' },
    turnEndsAt: null,
    asleepSince: null,
  };
  if (hand.length === 0) {
    st = g.cut
      ? { ...st, twoOuts: [...st.twoOuts, by], twoOutAt: { id: by, at: now } }
      : { ...st, finishers: [...st.finishers, by] };
  }
  if (g.cut) {
    if (st.playerIds.filter((x) => active(st, x)).length <= 1)
      return endRound({ ...st, top: null, pileCount: 0, cut: { by, how: g.how, at: now } }, now);
    return clearPile(st, by, g.how, by, now);
  }
  const same = !!s.top && !s.top.cut && g.power === s.top.power;
  const sameCount = (same ? (s.sameCount ?? s.top!.cards.length) : 0) + cards.length;
  st = { ...st, top: p, pileCount: st.pileCount + cards.length, sameCount, lastBy: by };
  if (st.playerIds.filter((x) => active(st, x)).length <= 1) return endRound(st, now);
  // Four of one value (at once, or completed on the pile) cut: the same player leads
  // again. Out of cards: the pile is cleared for the next player.
  if (sameCount >= PRES_QUAD) return clearPile(st, by, 'quad', by, now);
  if (hand.length === 0) return clearPile(st, by, 'out', by, now);
  if (same) {
    // Stage 10: the same value skips the next player in the trick.
    const skipped = nextSeat(st.playerIds, by, (x) => active(st, x) && !st.passes.includes(x));
    if (skipped && skipped !== by) {
      st = { ...st, skip: { by, skipped, at: now } };
      return advance(st, skipped, now);
    }
  }
  return advance(st, by, now);
}

function pass(s: PresidentState, by: string, now: number): PresidentState {
  if (!s.top) fail('MUST_LEAD');
  const st: PresidentState = {
    ...s,
    passes: [...s.passes, by],
    last: { kind: 'pass', by, at: now },
    turnEndsAt: null,
    asleepSince: null,
  };
  return advance(st, by, now);
}

// --- End of a round and of the session ---------------------------------------------------

function endRound(s: PresidentState, now: number): PresidentState {
  const left = s.playerIds.filter((p) => active(s, p));
  const order = [...s.finishers, ...left, ...[...s.twoOuts].reverse()];
  const titles = titlesFor(order);
  const multiplier = isFinal(s) ? PRES_FINAL_MULTIPLIER : 1;
  const points = Object.fromEntries(order.map((id) => [id, TITLE_POINTS[titles[id]] * multiplier]));
  const scores = { ...s.scores };
  for (const id of order) scores[id] += points[id];
  return {
    ...s,
    stage: 'roundEnd',
    stageEndsAt: now + PRES_ROUND_END_SECONDS * 1000,
    scores,
    titles,
    roundResult: { order, titles, points, multiplier },
    turn: null,
    turnEndsAt: null,
    top: null,
  };
}

function toOver(s: PresidentState, now: number): PresidentState {
  const lastOrder = s.roundResult?.order ?? s.playerIds;
  const winner =
    [...s.playerIds].sort(
      (a, b) => s.scores[b] - s.scores[a] || lastOrder.indexOf(a) - lastOrder.indexOf(b),
    )[0] ?? null;
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + PRES_OVER_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    swaps: null,
    winner,
  };
}

function nextRound(s: PresidentState, now: number, rng: Rng): PresidentState {
  const base: PresidentState = {
    ...s,
    round: s.round + 1,
    hands: dealAll(s.playerIds, rng),
    top: null,
    pileCount: 0,
    sameCount: 0,
    lastBy: null,
    passes: [],
    turn: null,
    last: null,
    cut: null,
    skip: null,
    twoOutAt: null,
    threes: {},
    finishers: [],
    twoOuts: [],
    gifts: {},
    roundResult: null,
  };
  const t = s.titles!;
  const who = (title: PresidentTitle) =>
    Object.entries(t).find(([, x]) => x === title)?.[0] ?? null;
  const swaps: SwapState[] = [];
  const pair = (top: string | null, bottom: string | null, need: number) => {
    if (top && bottom && need > 0)
      swaps.push({
        top,
        bottom,
        need,
        got: [],
        mode: 'panel',
        offer: null,
        vetoed: [],
        step: 'take',
        ask: null,
        received: [],
        event: null,
        asleepSince: null,
      });
  };
  pair(who('president'), who('asshole'), PRES_SWAP_PRESIDENT);
  pair(who('vp'), who('viceAsshole'), PRES_SWAP_VP);
  if (!swaps.length) return toThrees(base, now);
  return {
    ...base,
    stage: 'exchange',
    stageEndsAt: now + PRES_EXCHANGE_SECONDS * 1000,
    swaps,
  };
}

// --- The exchange -------------------------------------------------------------------------

function move(s: PresidentState, from: string, to: string, cards: Card[]): PresidentState {
  return {
    ...s,
    hands: {
      ...s.hands,
      [from]: s.hands[from].filter((c) => !cards.includes(c)),
      [to]: [...s.hands[to], ...cards],
    },
  };
}

function setSwap(s: PresidentState, i: number, sw: SwapState): PresidentState {
  const swaps = s.swaps!.map((x, k) => (k === i ? sw : x));
  return { ...s, swaps };
}

/** The top took a card from the bottom. */
function taken(s: PresidentState, i: number, card: Card, now: number): PresidentState {
  const sw = s.swaps![i];
  const got = [...sw.got, card];
  const st = move(s, sw.bottom, sw.top, [card]);
  return setSwap(st, i, {
    ...sw,
    got,
    offer: null,
    step: got.length >= sw.need ? 'give' : 'take',
    event: { kind: 'take', at: now },
  });
}

function gave(s: PresidentState, i: number, cards: Card[], now: number): PresidentState {
  const sw = s.swaps![i];
  const moved = move(s, sw.top, sw.bottom, cards);
  const gifts = { ...s.gifts, [sw.bottom]: { from: sw.top, cards, at: now } };
  const st = setSwap({ ...moved, gifts }, i, {
    ...sw,
    step: 'done',
    received: cards,
    offer: null,
    event: { kind: 'give', at: now, cards: cards.map(() => '') },
  });
  return st.swaps!.every((x) => x.step === 'done') ? toThrees(st, now) : st;
}

/** A pair that runs out of time: the bottom's best cards go up, the top's lowest go back. */
function autoSwap(s: PresidentState, i: number, now: number): PresidentState {
  let st = s;
  let sw = st.swaps![i];
  while (sw.step === 'take') {
    const pool = st.hands[sw.bottom].filter((c) => !sw.vetoed.includes(c));
    const from = pool.length ? pool : st.hands[sw.bottom];
    const best = sortByPower(from).pop()!;
    st = taken(st, i, best, now);
    sw = st.swaps![i];
  }
  if (sw.step === 'give') {
    const low = sortByPower(st.hands[sw.top]).slice(0, sw.need);
    st = gave(st, i, low, now);
  }
  return st;
}

function swapAction(
  s: PresidentState,
  playerId: string,
  a: PresidentAction,
  now: number,
): PresidentState {
  const i = s.swaps!.findIndex((x) => x.top === playerId || x.bottom === playerId);
  if (i < 0) fail('NOT_IN_SWAP');
  const sw = s.swaps![i];
  const isTop = sw.top === playerId;
  switch (a.type) {
    case 'mode':
      if (!isTop || sw.step !== 'take') fail('NOT_NOW');
      if (a.mode !== 'panel' && a.mode !== 'veto') fail('BAD_ACTION');
      return setSwap(s, i, { ...sw, mode: a.mode, offer: null });
    case 'ask': {
      if (!isTop || sw.step !== 'take' || sw.mode !== 'panel') fail('NOT_NOW');
      const want = Number(a.power);
      const card = sortByPower(s.hands[sw.bottom]).find((c) => power(c) === want);
      if (!card)
        return setSwap(s, i, {
          ...sw,
          ask: { power: want, ok: false, at: now },
          event: { kind: 'miss', at: now },
        });
      const st = taken(s, i, card, now);
      return setSwap(st, i, { ...st.swaps![i], ask: { power: want, ok: true, at: now } });
    }
    case 'offer': {
      if (isTop || sw.step !== 'take' || sw.mode !== 'veto' || sw.offer) fail('NOT_NOW');
      const card = String(a.card);
      if (!s.hands[sw.bottom].includes(card)) fail('NOT_IN_HAND');
      if (sw.vetoed.includes(card)) fail('VETOED');
      return setSwap(s, i, { ...sw, offer: card, event: { kind: 'offer', at: now } });
    }
    case 'accept':
      if (!isTop || !sw.offer) fail('NOT_NOW');
      return taken(s, i, sw.offer, now);
    case 'veto': {
      if (!isTop || !sw.offer) fail('NOT_NOW');
      const vetoed = [...sw.vetoed, sw.offer];
      const st = setSwap(s, i, { ...sw, offer: null, vetoed, event: { kind: 'veto', at: now } });
      // Nothing left to offer: the best card goes up anyway.
      const left = s.hands[sw.bottom].filter((c) => !vetoed.includes(c));
      return left.length ? st : taken(st, i, sortByPower(s.hands[sw.bottom]).pop()!, now);
    }
    case 'give': {
      if (!isTop || sw.step !== 'give') fail('NOT_NOW');
      const cards = Array.isArray(a.cards) ? a.cards.map(String) : [];
      if (cards.length !== sw.need || new Set(cards).size !== cards.length) fail('BAD_CARDS');
      if (!cards.every((c) => s.hands[sw.top].includes(c))) fail('NOT_IN_HAND');
      return gave(s, i, cards, now);
    }
    default:
      fail('BAD_ACTION');
  }
}

// --- Actions and the clock ---------------------------------------------------------------

export function presidentAction(
  s: PresidentState,
  playerId: string,
  raw: unknown,
  now: number,
): PresidentState {
  const a = raw as PresidentAction;
  if (s.done) fail('NOT_NOW');
  if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
  if (s.stage === 'exchange') return swapAction(s, playerId, a, now);
  if (s.stage !== 'turn') fail('NOT_NOW');
  if (s.turn !== playerId) fail('NOT_YOUR_TURN');
  if (a?.type === 'play') {
    if (!Array.isArray(a.cards)) fail('BAD_GROUP');
    return play(s, playerId, a.cards.map(String), now);
  }
  if (a?.type === 'pass') return pass(s, playerId, now);
  fail('BAD_ACTION');
}

/** A turn that plays itself: lead the lowest group (a cut only if nothing else); follow: pass. */
export function autoMove(s: PresidentState, id: string): PresidentAction {
  const hand = sortByPower(s.hands[id]);
  if (s.top) return { type: 'pass' };
  const plain = hand.filter((c) => !isCutCard(c));
  if (!plain.length) return { type: 'play', cards: [hand[0]] };
  const low = power(plain[0]);
  return { type: 'play', cards: plain.filter((c) => power(c) === low).slice(0, 4) };
}

export function presidentTick(
  s: PresidentState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean = () => true,
): PresidentState {
  if (s.done) return s;
  const due = now >= (s.stageEndsAt ?? Infinity);
  switch (s.stage) {
    case 'intro':
      return due ? toThrees(s, now) : s;
    case 'threes':
      return due ? toTurn(s, s.starter ?? s.playerIds[0], now) : s;
    case 'exchange': {
      if (due) {
        let st = s;
        st.swaps!.forEach((sw, i) => {
          if (st.stage === 'exchange' && st.swaps![i].step !== 'done') st = autoSwap(st, i, now);
        });
        return st;
      }
      let st = s;
      for (let i = 0; st.stage === 'exchange' && i < st.swaps!.length; i++) {
        const sw = st.swaps![i];
        if (sw.step === 'done') continue;
        const stuck =
          !isConnected(sw.top) ||
          (sw.step === 'take' && sw.mode === 'veto' && !sw.offer && !isConnected(sw.bottom));
        if (!stuck) {
          if (sw.asleepSince !== null) st = setSwap(st, i, { ...sw, asleepSince: null });
          continue;
        }
        if (sw.asleepSince === null) {
          st = setSwap(st, i, { ...sw, asleepSince: now });
          continue;
        }
        if (now - sw.asleepSince < PRES_ASLEEP_TURN_SECONDS * 1000) continue;
        if (!isConnected(sw.top)) st = autoSwap(st, i, now);
        else {
          // The bottom sleeps in negotiation: offer their best card that was not vetoed.
          const pool = st.hands[sw.bottom].filter((c) => !sw.vetoed.includes(c));
          const card = sortByPower(pool.length ? pool : st.hands[sw.bottom]).pop()!;
          st = setSwap(st, i, {
            ...sw,
            offer: card,
            asleepSince: null,
            event: { kind: 'offer', at: now },
          });
        }
      }
      return st;
    }
    case 'turn': {
      const id = s.turn!;
      const auto = () => {
        const m = autoMove(s, id);
        return m.type === 'play' ? play(s, id, m.cards, now) : pass(s, id, now);
      };
      if (!isConnected(id)) {
        if (s.asleepSince === null) return { ...s, asleepSince: now };
        if (now - s.asleepSince >= PRES_ASLEEP_TURN_SECONDS * 1000) return auto();
      } else if (s.asleepSince !== null) s = { ...s, asleepSince: null };
      if (s.turnEndsAt !== null && now >= s.turnEndsAt) return auto();
      return s;
    }
    case 'roundEnd':
      if (!due) return s;
      return s.round >= s.rounds || s.stopAfterRound ? toOver(s, now) : nextRound(s, now, rng);
    case 'over':
      return due ? { ...s, done: true } : s;
  }
}

/**
 * Taken out by the host: their cards leave the round. A trick they led is over, and an
 * exchange with them is off. Under three players there is no game.
 */
export function presidentLeave(
  s: PresidentState,
  id: string,
  now: number,
  rng: Rng,
): PresidentState {
  if (s.done || s.stage === 'over') return s;
  if (!s.playerIds.includes(id)) return { ...s, watchers: drop(s.watchers, id) };
  const has = (p: string) => p !== id && active(s, p);
  const nextIn = nextSeat(s.playerIds, id, (p) => has(p) && !s.passes.includes(p));
  const nextAny = nextSeat(s.playerIds, id, has);
  const playerIds = drop(s.playerIds, id);
  let st: PresidentState = {
    ...s,
    playerIds,
    hands: s.stage === 'intro' && playerIds.length ? dealAll(playerIds, rng) : without(s.hands, id),
    scores: without(s.scores, id),
    titles: s.titles && without(s.titles, id),
    threes: without(s.threes, id),
    finishers: drop(s.finishers, id),
    twoOuts: drop(s.twoOuts, id),
    passes: drop(s.passes, id),
    starter: s.starter === id ? nextAny : s.starter,
    swaps: s.swaps && s.swaps.filter((x) => x.top !== id && x.bottom !== id),
    roundResult: s.roundResult && {
      ...s.roundResult,
      order: drop(s.roundResult.order, id),
      titles: without(s.roundResult.titles, id),
      points: without(s.roundResult.points, id),
    },
  };
  if (playerIds.length < 3) return toOver(st, now);
  if (s.stage === 'exchange')
    return st.swaps!.every((x) => x.step === 'done') ? toThrees(st, now) : st;
  if (s.stage !== 'turn') return st;
  if (playerIds.filter((p) => active(st, p)).length <= 1) return endRound(st, now);
  if (s.lastBy === id) {
    st = { ...st, top: null, pileCount: 0, sameCount: 0, lastBy: null, passes: [] };
    return toTurn(st, s.turn === id ? nextAny! : s.turn!, now);
  }
  if (s.turn !== id) return st;
  if (s.lastBy && (!nextIn || nextIn === s.lastBy))
    return clearPile(st, s.lastBy, 'pass', s.lastBy, now);
  return toTurn(st, nextIn ?? nextAny!, now);
}

export function presidentRequestStop(s: PresidentState, now: number): PresidentState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'intro') return toOver(s, now);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

export function presidentPublic(s: PresidentState, now: number): PublicPresidentState {
  const place = (id: string): number | null => {
    const f = s.finishers.indexOf(id);
    if (f >= 0) return f;
    const t = s.twoOuts.indexOf(id);
    return t >= 0 ? s.playerIds.length - 1 - t : null;
  };
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    round: s.round,
    rounds: s.rounds,
    finalRound: isFinal(s) && s.rounds > 1,
    multiplier: isFinal(s) ? PRES_FINAL_MULTIPLIER : 1,
    seats: s.playerIds.map((id) => ({
      id,
      cards: s.hands[id].length,
      score: s.scores[id],
      title: s.titles?.[id] ?? null,
      place: place(id),
      twoOut: s.twoOuts.includes(id),
      passed: s.passes.includes(id),
    })),
    watchers: s.watchers,
    top: s.top,
    pileCount: s.pileCount,
    sameCount: s.top ? (s.sameCount ?? s.top.cards.length) : 0,
    turn: s.stage === 'turn' ? s.turn : null,
    turnEndsAt: s.turnEndsAt,
    last: s.last,
    cut: s.cut,
    skip: s.skip ?? null,
    twoOutAt: s.twoOutAt,
    threes: s.threes,
    exchange: s.swaps
      ? s.swaps.map((sw) => ({
          top: sw.top,
          bottom: sw.bottom,
          need: sw.need,
          got: sw.got.length,
          mode: sw.mode,
          offered: !!sw.offer,
          vetoed: sw.vetoed.length,
          step: sw.step,
          event: sw.event,
        }))
      : null,
    roundResult: s.roundResult,
    finishOrder: [...s.finishers],
    winner: s.winner,
    stopAfterRound: !!s.stopAfterRound,
    now,
  };
}

export function presidentPrivate(s: PresidentState, id: string): PrivatePresidentState | null {
  if (!s.playerIds.includes(id)) return null;
  const hand = sortByPower(s.hands[id]);
  const myTurn = s.stage === 'turn' && s.turn === id;
  const sw = s.swaps?.find((x) => x.top === id || x.bottom === id) ?? null;
  return {
    hand,
    myTurn,
    playable: myTurn ? playableCards(hand, s.top) : [],
    canPass: myTurn && !!s.top,
    gift: s.gifts?.[id] ?? null,
    swap:
      sw && s.stage === 'exchange'
        ? sw.top === id
          ? {
              role: 'top',
              other: sw.bottom,
              need: sw.need,
              step: sw.step,
              mode: sw.mode,
              got: sw.got,
              offer: sw.offer,
              vetoed: sw.vetoed,
              ask: sw.ask,
              received: [],
            }
          : {
              role: 'bottom',
              other: sw.top,
              need: sw.need,
              step: sw.step,
              mode: sw.mode,
              got: sw.got,
              offer: sw.offer,
              vetoed: sw.vetoed,
              ask: null,
              received: sw.received,
            }
        : null,
  };
}

export const presidentModule: GameModule<
  PresidentState,
  PublicPresidentState,
  PrivatePresidentState
> = {
  id: 'president',
  kind: 'prize',
  minPlayers: PRES_MIN_SEATS,
  maxPlayers: PRES_MAX_SEATS,
  start: ({ playerIds, now, rng }) => startPresident(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => presidentAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => presidentTick(s, ctx.now, ctx.rng, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: { ...s.scores },
    stats: Object.fromEntries(
      s.playerIds.map((id) => [id, { presidentWon: s.winner === id ? 1 : 0 }]),
    ),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage === 'turn') return s.turnEndsAt;
    return s.stageEndsAt;
  },
  publicView: presidentPublic,
  privateView: (s, id) => presidentPrivate(s, id),
  leave: (s, id, ctx) => presidentLeave(s, id, ctx.now, ctx.rng),
  requestStop: presidentRequestStop,
};
