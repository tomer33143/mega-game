import {
  CHEAT_ASLEEP_TURN_SECONDS,
  CHEAT_CALL_SECONDS,
  CHEAT_HAND,
  CHEAT_INTRO_SECONDS,
  CHEAT_MAX_SEATS,
  CHEAT_MAX_SECONDS,
  CHEAT_ONE_DECK_SEATS,
  CHEAT_OVER_SECONDS,
  CHEAT_REVEAL_SECONDS,
  CHEAT_TURN_SECONDS,
} from '@/lib/economy/config';
import type {
  CheatCall,
  CheatPlay,
  PrivateCheatState,
  PublicCheatState,
} from '@/lib/protocol/cards';
import { Rng, randomInt } from '@/lib/random';
import { Card, deal, makeDeck, nextSeat, rankOf, shuffled, sortHand } from '../cards/deck';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 8, "צ'יט": 8 cards each, the rest a closed stock. In turn, a player lays 1–4
 * cards face down on the pile and declares their rank. The first declaration on a
 * fresh pile is free; after that only one rank above or one below the last one (with
 * a wrap: after A, K or 2). Instead of laying, a player may draw a card from the stock.
 *
 * Stage 10 (house rules): only the next player may call "צ'יט!" on the play before
 * them, at any moment of their own turn until they play or draw. The cards turn over:
 * a lie, and the liar takes the whole pile; the truth, and the caller takes it. The pile
 * starts fresh and the caller plays. After someone lays their last card, the next player
 * has `CHEAT_CALL_SECONDS` to call or let them win ("pass").
 *
 * The cards on the pile never leave the host: the public view has counts and
 * declarations, and a call shows only the checked cards.
 */

export interface CheatState extends Stoppable {
  kind: 'cheat';
  playerIds: string[];
  watchers: string[];
  stage: PublicCheatState['stage'];
  stageEndsAt: number | null;
  hands: Record<string, Card[]>;
  stock: Card[];
  /** Every card on the pile (secret). */
  pile: Card[];
  plays: CheatPlay[];
  /** The last play and its real cards: the player in turn may call it. */
  open: { by: string; cards: Card[]; rank: number } | null;
  current: number | null;
  turn: string | null;
  turnEndsAt: number | null;
  asleepSince: number | null;
  call: CheatCall | null;
  lastDraw: PublicCheatState['lastDraw'];
  winner: string | null;
  startedAt: number;
  endsAt: number;
  done: boolean;
}

export type CheatAction =
  | { type: 'play'; cards: Card[]; rank: number }
  | { type: 'draw' }
  | { type: 'call' }
  | { type: 'pass' };

/** The player before laid their last card: the turn is only "צ'יט!" or "pass". */
export const lastCardUp = (s: CheatState): boolean => !!s.open && s.hands[s.open.by]?.length === 0;

function fail(code: string): never {
  const e = new Error(code) as Error & { code: string };
  e.code = code;
  throw e;
}

/** Ranks that may be declared after `current` (null: a fresh pile, any rank). */
export function allowedRanks(current: number | null): number[] {
  if (current === null) return Array.from({ length: 13 }, (_, i) => i + 1);
  const down = current === 1 ? 13 : current - 1;
  const up = current === 13 ? 1 : current + 1;
  return [down, up];
}

export function startCheat(allIds: string[], now: number, rng: Rng): CheatState {
  const playerIds = allIds.slice(0, CHEAT_MAX_SEATS);
  const decks = playerIds.length > CHEAT_ONE_DECK_SEATS ? 2 : 1;
  const { hands, rest } = deal(shuffled(makeDeck({ decks }), rng), playerIds, CHEAT_HAND);
  return {
    kind: 'cheat',
    playerIds,
    watchers: allIds.slice(CHEAT_MAX_SEATS),
    stage: 'intro',
    stageEndsAt: now + CHEAT_INTRO_SECONDS * 1000,
    hands,
    stock: rest,
    pile: [],
    plays: [],
    open: null,
    current: null,
    turn: playerIds[randomInt(rng, playerIds.length)],
    turnEndsAt: null,
    asleepSince: null,
    call: null,
    lastDraw: null,
    winner: null,
    startedAt: now,
    endsAt: now + CHEAT_MAX_SECONDS * 1000,
    done: false,
    stopAfterRound: false,
  };
}

function toTurn(s: CheatState, id: string | null, now: number): CheatState {
  const st: CheatState = { ...s, stage: 'turn', stageEndsAt: null, turn: id, asleepSince: null };
  const secs = lastCardUp(st) ? CHEAT_CALL_SECONDS : CHEAT_TURN_SECONDS;
  return { ...st, turnEndsAt: now + secs * 1000 };
}

const after = (s: CheatState, id: string) =>
  nextSeat(s.playerIds, id, (p) => s.hands[p].length > 0) ?? id;

function play(s: CheatState, by: string, cards: Card[], rank: number, now: number): CheatState {
  if (!cards.length || cards.length > 4 || new Set(cards).size !== cards.length) fail('BAD_CARDS');
  if (!cards.every((c) => s.hands[by].includes(c))) fail('NOT_IN_HAND');
  if (!allowedRanks(s.current).includes(rank)) fail('BAD_RANK');
  const st: CheatState = {
    ...s,
    hands: { ...s.hands, [by]: s.hands[by].filter((c) => !cards.includes(c)) },
    pile: [...s.pile, ...cards],
    plays: [...s.plays, { by, count: cards.length, rank, at: now }],
    open: { by, cards, rank },
    current: rank,
    call: null,
  };
  if (st.stopAfterRound || now >= st.endsAt) return toOver(st, now, null);
  // Straight to the next player, who may call this play during their turn.
  return toTurn(st, after(st, by), now);
}

function draw(s: CheatState, by: string, now: number): CheatState {
  if (!s.stock.length) fail('STOCK_EMPTY');
  const st: CheatState = {
    ...s,
    hands: { ...s.hands, [by]: [...s.hands[by], s.stock[0]] },
    stock: s.stock.slice(1),
    lastDraw: { by, at: now },
    // Drawing ends the turn: the play before can no longer be called.
    open: null,
  };
  return toTurn(st, after(st, by), now);
}

function call(s: CheatState, by: string, now: number): CheatState {
  const open = s.open!;
  const lied = open.cards.some((c) => rankOf(c) !== open.rank);
  const taker = lied ? open.by : by;
  return {
    ...s,
    hands: { ...s.hands, [taker]: [...s.hands[taker], ...s.pile] },
    call: {
      by,
      target: open.by,
      cards: open.cards,
      rank: open.rank,
      lied,
      taker,
      pile: s.pile.length,
      at: now,
    },
    pile: [],
    plays: [],
    current: null,
    stage: 'reveal',
    stageEndsAt: now + CHEAT_REVEAL_SECONDS * 1000,
  };
}

export function cheatAction(
  s: CheatState,
  playerId: string,
  raw: unknown,
  now: number,
): CheatState {
  const a = raw as CheatAction;
  if (s.done) fail('NOT_NOW');
  if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
  if (s.stage !== 'turn') fail('NOT_NOW');
  if (a?.type === 'call') {
    if (!s.open) fail('NOT_NOW');
    if (s.open.by === playerId) fail('OWN_PLAY');
    // Stage 10: only the player right after, during their own turn.
    if (s.turn !== playerId) fail('NOT_YOUR_TURN');
    return call(s, playerId, now);
  }
  if (s.turn !== playerId) fail('NOT_YOUR_TURN');
  if (lastCardUp(s)) {
    if (a?.type === 'pass') return toOver(s, now, s.open!.by);
    fail('LAST_CARD');
  }
  if (a?.type === 'play') {
    if (!Array.isArray(a.cards)) fail('BAD_CARDS');
    return play(s, playerId, a.cards.map(String), Number(a.rank), now);
  }
  if (a?.type === 'draw') return draw(s, playerId, now);
  fail('BAD_ACTION');
}

/** A turn that plays itself: one true card if there is one, else the lowest card. */
export function autoMove(s: CheatState, id: string): { cards: Card[]; rank: number } {
  const allowed = allowedRanks(s.current);
  const hand = sortHand(s.hands[id]);
  const honest = hand.find((c) => allowed.includes(rankOf(c)));
  return honest
    ? { cards: [honest], rank: rankOf(honest) }
    : { cards: [hand[0]], rank: allowed[0] };
}

function toOver(s: CheatState, now: number, winner: string | null): CheatState {
  const w =
    winner ?? [...s.playerIds].sort((a, b) => s.hands[a].length - s.hands[b].length)[0] ?? null;
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + CHEAT_OVER_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    winner: w,
  };
}

/** The reveal ended: the target won with an honest last card, or the next player plays. */
function settle(s: CheatState, now: number): CheatState {
  const by = s.call?.target ?? s.open?.by ?? s.turn!;
  if (s.hands[by].length === 0) return toOver(s, now, by);
  if (s.stopAfterRound || now >= s.endsAt) return toOver(s, now, null);
  return toTurn({ ...s, open: null }, after(s, by), now);
}

export function cheatTick(
  s: CheatState,
  now: number,
  isConnected: (id: string) => boolean = () => true,
): CheatState {
  if (s.done) return s;
  switch (s.stage) {
    case 'intro':
      return now >= (s.stageEndsAt ?? 0) ? toTurn(s, s.turn, now) : s;
    case 'reveal':
      return now >= (s.stageEndsAt ?? 0) ? settle(s, now) : s;
    case 'turn': {
      if (now >= s.endsAt) return toOver(s, now, null);
      const id = s.turn!;
      const auto = () => {
        // Nobody called the last card in time: it wins.
        if (lastCardUp(s)) return toOver(s, now, s.open!.by);
        const m = autoMove(s, id);
        return play(s, id, m.cards, m.rank, now);
      };
      if (!isConnected(id)) {
        if (s.asleepSince === null) return { ...s, asleepSince: now };
        if (now - s.asleepSince >= CHEAT_ASLEEP_TURN_SECONDS * 1000) return auto();
      } else if (s.asleepSince !== null) s = { ...s, asleepSince: null };
      if (s.turnEndsAt !== null && now >= s.turnEndsAt) return auto();
      return s;
    }
    case 'over':
      return now >= (s.stageEndsAt ?? 0) ? { ...s, done: true } : s;
  }
}

/** Taken out by the host: their cards go under the stock, and their turn to the next one. */
export function cheatLeave(s: CheatState, id: string, now: number): CheatState {
  if (s.done || s.stage === 'over') return s;
  if (!s.playerIds.includes(id)) return { ...s, watchers: drop(s.watchers, id) };
  const next = nextSeat(s.playerIds, id, (p) => p !== id && s.hands[p].length > 0);
  const st: CheatState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    hands: without(s.hands, id),
    stock: [...s.stock, ...s.hands[id]],
    open: s.open?.by === id ? null : s.open,
  };
  if (st.playerIds.length < 2 || !next) return toOver(st, now, null);
  if (s.stage === 'reveal') return s.call?.target === id ? toTurn(st, next, now) : st;
  if (s.stage === 'intro') return s.turn === id ? { ...st, turn: next } : st;
  if (s.turn !== id && s.open?.by !== id) return st;
  return toTurn(st, s.turn === id ? next : s.turn, now);
}

export function cheatRequestStop(s: CheatState, now: number): CheatState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'intro' || s.stage === 'turn') return toOver(s, now, null);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

/** The winner n, then by fewest cards in hand. */
export function cheatScores(s: CheatState): Record<string, number> {
  const n = s.playerIds.length;
  const order = [...s.playerIds].sort((a, b) =>
    a === s.winner ? -1 : b === s.winner ? 1 : s.hands[a].length - s.hands[b].length,
  );
  return Object.fromEntries(order.map((id, i) => [id, n - i]));
}

export function cheatPublic(s: CheatState, now: number): PublicCheatState {
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    seats: s.playerIds.map((id) => ({
      id,
      cards: s.hands[id].length,
      done: s.winner === id,
    })),
    watchers: s.watchers,
    turn: s.stage === 'turn' ? s.turn : null,
    turnEndsAt: s.turnEndsAt,
    pile: s.pile.length,
    stock: s.stock.length,
    plays: s.plays,
    current: s.current,
    allowed: allowedRanks(s.current),
    // The checked cards are shown only once someone called.
    call: s.stage === 'reveal' ? s.call : null,
    lastCard: s.stage === 'turn' && lastCardUp(s) ? s.open!.by : null,
    lastDraw: s.lastDraw,
    finishers: s.winner ? [s.winner] : [],
    winner: s.winner,
    stopAfterRound: !!s.stopAfterRound,
    now,
  };
}

export const cheatModule: GameModule<CheatState, PublicCheatState, PrivateCheatState> = {
  id: 'cheat',
  kind: 'prize',
  minPlayers: 3,
  maxPlayers: CHEAT_MAX_SEATS,
  start: ({ playerIds, now, rng }) => startCheat(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => cheatAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => cheatTick(s, ctx.now, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: cheatScores(s),
    stats: Object.fromEntries(s.playerIds.map((id) => [id, { cheatWon: s.winner === id ? 1 : 0 }])),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage !== 'turn') return s.stageEndsAt;
    return Math.min(s.endsAt, s.turnEndsAt ?? Infinity);
  },
  publicView: cheatPublic,
  privateView: (s, playerId) => {
    if (!s.playerIds.includes(playerId)) return null;
    return {
      hand: sortHand(s.hands[playerId]),
      myTurn: s.stage === 'turn' && s.turn === playerId,
      canCall: s.stage === 'turn' && s.turn === playerId && !!s.open && s.open.by !== playerId,
    };
  },
  leave: (s, id, ctx) => cheatLeave(s, id, ctx.now),
  requestStop: cheatRequestStop,
};
