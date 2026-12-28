import {
  potPerPlayer,
  TRIPLES_INTRO_SECONDS,
  TRIPLES_LENGTHS,
  TRIPLES_OVER_SECONDS,
  TRIPLES_SESSION_SETS,
  TRIPLES_SETUP_SECONDS,
  TRIPLES_WRONG_LOCK_SECONDS,
  TRIPLES_WRONG_PENALTY,
} from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import type { PrivateTriplesState, PublicTriplesState, TriplesClaim } from '@/lib/protocol/triples';
import { drop, without } from '../leave';
import { HOST_ID } from '../roles/stage';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 6, "שלישייה": 81 cards, each with four features of three values (shape,
 * colour, count, fill). A triple is three cards where every feature is all the same
 * or all different. 12 cards are on the table; everyone hunts at once and claims
 * with three card numbers.
 *
 * Concurrency: the host handles actions one at a time, in arrival order. A claim is
 * checked against the board as it is right now: if one of its cards is gone,
 * someone was faster and the claim is dropped without a penalty (the phone is told
 * who). `boardVersion` goes up on every change.
 */

export type Shape = 0 | 1 | 2; // wave, diamond, pill
export type TColor = 0 | 1 | 2; // neon red, neon green, neon purple
export type Fill = 0 | 1 | 2; // solid, striped, outline

export interface TriplesCard {
  shape: Shape;
  color: TColor;
  /** 1–3 */
  count: number;
  fill: Fill;
}

export const TRIPLES_DECK_SIZE = 81;

/** A card's features from its number (base 3 digits). */
export function triplesCard(id: number): TriplesCard {
  return {
    shape: (id % 3) as Shape,
    color: (Math.floor(id / 3) % 3) as TColor,
    count: (Math.floor(id / 9) % 3) + 1,
    fill: (Math.floor(id / 27) % 3) as Fill,
  };
}

/** Every feature all the same or all different: per base-3 digit, the sum is 0 mod 3. */
export function isValidSet(a: number, b: number, c: number): boolean {
  if (a === b || b === c || a === c) return false;
  for (let d = 0, x = a, y = b, z = c; d < 4; d++) {
    if (((x % 3) + (y % 3) + (z % 3)) % 3 !== 0) return false;
    x = Math.floor(x / 3);
    y = Math.floor(y / 3);
    z = Math.floor(z / 3);
  }
  return true;
}

/** The one card that completes a and b to a triple. */
export function thirdCard(a: number, b: number): number {
  let out = 0;
  for (let d = 0, m = 1, x = a, y = b; d < 4; d++, m *= 3) {
    out += ((6 - (x % 3) - (y % 3)) % 3) * m;
    x = Math.floor(x / 3);
    y = Math.floor(y / 3);
  }
  return out;
}

/** All triples on the board (as slot-free card triples). */
export function findSetsOnBoard(board: readonly number[]): number[][] {
  const on = new Set(board);
  const out: number[][] = [];
  for (let i = 0; i < board.length; i++)
    for (let j = i + 1; j < board.length; j++) {
      const k = thirdCard(board[i], board[j]);
      // Count each triple once: the third card comes after j on the board.
      if (on.has(k) && board.indexOf(k) > j) out.push([board[i], board[j], k]);
    }
  return out;
}

export const hasSet = (board: readonly number[]) => findSetsOnBoard(board).length > 0;

export interface TriplesState extends Stoppable {
  kind: 'triples';
  playerIds: string[];
  stage: PublicTriplesState['stage'];
  stageStartedAt: number;
  stageEndsAt: number | null;
  /** Secret order of the cards still to come. */
  deck: number[];
  board: number[];
  boardVersion: number;
  scores: Record<string, number>;
  sets: Record<string, number>;
  wrong: Record<string, number>;
  lockedUntil: Record<string, number>;
  /** Who took each card off the board (to tell a late claimer who beat them). */
  takenBy: Record<number, string>;
  last: TriplesClaim | null;
  lastWrong: { by: string; cards: number[]; at: number } | null;
  extra: { at: number; count: number } | null;
  feedback: Record<string, { kind: 'ok' | 'wrong' | 'taken'; by?: string; at: number }>;
  totalSets: number;
  target: number;
  /** The whole deck is played (missing in an old backup: the quick game). */
  all?: boolean;
  endsAt: number;
  done: boolean;
}

export class TriplesError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const sec = (s: number) => Math.round(s * 1000);

/** Deals more cards (3 at a time) while the table has no triple and the deck has cards. */
function fillUntilSet(
  board: number[],
  deck: number[],
): { board: number[]; deck: number[]; added: number } {
  let added = 0;
  while (!hasSet(board) && deck.length >= 3) {
    board = [...board, ...deck.slice(0, 3)];
    deck = deck.slice(3);
    added += 3;
  }
  return { board, deck, added };
}

export function startTriples(
  playerIds: string[],
  now: number,
  rng: Rng,
  target = TRIPLES_SESSION_SETS,
): TriplesState {
  const all = shuffle(
    Array.from({ length: TRIPLES_DECK_SIZE }, (_, i) => i),
    rng,
  );
  const first = fillUntilSet(all.slice(0, 12), all.slice(12));
  const zero = Object.fromEntries(playerIds.map((id) => [id, 0]));
  return {
    kind: 'triples',
    playerIds: [...playerIds],
    stage: 'setup',
    stageStartedAt: now,
    stageEndsAt: now + sec(TRIPLES_SETUP_SECONDS),
    deck: first.deck,
    board: first.board,
    boardVersion: 1,
    scores: { ...zero },
    sets: { ...zero },
    wrong: { ...zero },
    lockedUntil: {},
    takenBy: {},
    last: null,
    lastWrong: null,
    extra: first.added ? { at: now, count: first.added } : null,
    feedback: {},
    totalSets: 0,
    target,
    all: false,
    endsAt:
      now + sec(TRIPLES_SETUP_SECONDS + TRIPLES_INTRO_SECONDS + TRIPLES_LENGTHS.short.seconds),
    done: false,
  };
}

/** The length was chosen (or nobody did): the opening card, and then the game. */
function toIntro(s: TriplesState, all: boolean, now: number): TriplesState {
  return {
    ...s,
    all,
    stage: 'intro',
    stageStartedAt: now,
    stageEndsAt: now + sec(TRIPLES_INTRO_SECONDS),
    endsAt: now + sec(TRIPLES_INTRO_SECONDS + TRIPLES_LENGTHS[all ? 'all' : 'short'].seconds),
  };
}

function toOver(s: TriplesState, now: number): TriplesState {
  return { ...s, stage: 'over', stageStartedAt: now, stageEndsAt: now + sec(TRIPLES_OVER_SECONDS) };
}

/** Takes a valid triple off the table: refill the same slots, or shrink back to 12. */
function takeSet(s: TriplesState, by: string, cards: number[], now: number): TriplesState {
  const gone = new Set(cards);
  let deck = s.deck;
  let board: number[];
  const added: number[] = [];
  if (s.board.length > 12 || deck.length < 3) {
    board = s.board.filter((c) => !gone.has(c));
  } else {
    board = s.board.map((c) => {
      if (!gone.has(c)) return c;
      const next = deck[0];
      deck = deck.slice(1);
      added.push(next);
      return next;
    });
  }
  const filled = fillUntilSet(board, deck);
  const takenBy = { ...s.takenBy };
  for (const c of cards) takenBy[c] = by;
  const totalSets = s.totalSets + 1;
  let next: TriplesState = {
    ...s,
    deck: filled.deck,
    board: filled.board,
    boardVersion: s.boardVersion + 1,
    scores: { ...s.scores, [by]: (s.scores[by] ?? 0) + 1 },
    sets: { ...s.sets, [by]: (s.sets[by] ?? 0) + 1 },
    takenBy,
    last: {
      by,
      cards: [...cards],
      at: now,
      added: [...added, ...filled.board.slice(board.length)],
    },
    extra: filled.added ? { at: now, count: filled.added } : s.extra,
    feedback: { ...s.feedback, [by]: { kind: 'ok', at: now } },
    totalSets,
  };
  if ((!s.all && totalSets >= s.target) || !hasSet(next.board) || s.stopAfterRound)
    next = toOver(next, now);
  return next;
}

export function triplesAction(
  s: TriplesState,
  playerId: string,
  action: unknown,
  now: number,
): TriplesState {
  const a = action as { type?: string; cards?: unknown; all?: unknown };
  if (playerId === HOST_ID) {
    if (a?.type !== 'length' || s.stage !== 'setup') throw new TriplesError('NOT_NOW');
    return toIntro(s, a.all === true, now);
  }
  if (a?.type !== 'claim') throw new TriplesError('UNKNOWN_ACTION');
  if (s.stage !== 'play') throw new TriplesError('NOT_PLAYING');
  if (!s.playerIds.includes(playerId)) throw new TriplesError('NOT_IN_GAME');
  if ((s.lockedUntil[playerId] ?? 0) > now) throw new TriplesError('LOCKED');
  const cards = a.cards;
  if (
    !Array.isArray(cards) ||
    cards.length !== 3 ||
    !cards.every((c) => Number.isInteger(c) && c >= 0 && c < TRIPLES_DECK_SIZE) ||
    new Set(cards).size !== 3
  )
    throw new TriplesError('BAD_CLAIM');
  const missing = (cards as number[]).find((c) => !s.board.includes(c));
  if (missing !== undefined) {
    // Someone was faster (or the board changed under the phone): no penalty.
    return {
      ...s,
      feedback: {
        ...s.feedback,
        [playerId]: { kind: 'taken', by: s.takenBy[missing], at: now },
      },
    };
  }
  const [x, y, z] = cards as number[];
  if (!isValidSet(x, y, z)) {
    return {
      ...s,
      scores: {
        ...s.scores,
        [playerId]: Math.max(0, (s.scores[playerId] ?? 0) - TRIPLES_WRONG_PENALTY),
      },
      wrong: { ...s.wrong, [playerId]: (s.wrong[playerId] ?? 0) + 1 },
      lockedUntil: { ...s.lockedUntil, [playerId]: now + sec(TRIPLES_WRONG_LOCK_SECONDS) },
      lastWrong: { by: playerId, cards: [x, y, z], at: now },
      feedback: { ...s.feedback, [playerId]: { kind: 'wrong', at: now } },
    };
  }
  return takeSet(s, playerId, [x, y, z], now);
}

export function triplesTick(s: TriplesState, now: number): TriplesState {
  if (s.done) return s;
  if (s.stage === 'setup')
    return s.stageEndsAt !== null && now >= s.stageEndsAt ? toIntro(s, false, now) : s;
  if (s.stage === 'intro' && s.stageEndsAt !== null && now >= s.stageEndsAt)
    return { ...s, stage: 'play', stageStartedAt: now, stageEndsAt: null };
  if (s.stage === 'play' && now >= s.endsAt) return toOver(s, now);
  if (Object.values(s.lockedUntil).some((t) => t <= now))
    return {
      ...s,
      lockedUntil: Object.fromEntries(Object.entries(s.lockedUntil).filter(([, t]) => t > now)),
    };
  if (s.stage === 'over' && s.stageEndsAt !== null && now >= s.stageEndsAt)
    return { ...s, done: true };
  return s;
}

/** Taken out by the host: off the score table, and the game goes on. */
export function triplesLeave(s: TriplesState, id: string, now: number): TriplesState {
  if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
  const st: TriplesState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    scores: without(s.scores, id),
    sets: without(s.sets, id),
    wrong: without(s.wrong, id),
    lockedUntil: without(s.lockedUntil, id),
    feedback: without(s.feedback, id),
  };
  return st.playerIds.length < 2 ? toOver(st, now) : st;
}

export function triplesRequestStop(s: TriplesState, now: number): TriplesState {
  if (s.done || s.stage === 'over') return s;
  return toOver({ ...s, stopAfterRound: true }, now);
}

export function triplesPublic(s: TriplesState, now: number): PublicTriplesState {
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    board: [...s.board],
    boardVersion: s.boardVersion,
    deckLeft: s.deck.length,
    scores: { ...s.scores },
    sets: { ...s.sets },
    wrong: { ...s.wrong },
    lockedUntil: Object.fromEntries(Object.entries(s.lockedUntil).filter(([, t]) => t > now)),
    last: s.last,
    lastWrong: s.lastWrong,
    extra: s.extra,
    totalSets: s.totalSets,
    target: s.target,
    all: !!s.all,
    endsAt: s.endsAt,
    now,
    playerIds: [...s.playerIds],
  };
}

export const triplesModule: GameModule<TriplesState, PublicTriplesState, PrivateTriplesState> = {
  id: 'triples',
  kind: 'prize',
  minPlayers: 2,
  // Every player in the room plays (up to 12), nobody watches.
  maxPlayers: 12,
  start: ({ playerIds, now, rng }) => startTriples(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => triplesAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => triplesTick(s, ctx.now),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: Object.fromEntries(s.playerIds.map((id) => [id, Math.max(0, s.scores[id] ?? 0)])),
    prizePerPlayer: potPerPlayer(TRIPLES_LENGTHS[s.all ? 'all' : 'short'].minutes),
    stats: Object.fromEntries(
      s.playerIds.map((id) => [
        id,
        { triplesSets: s.sets[id] ?? 0, triplesWrong: s.wrong[id] ?? 0 },
      ]),
    ),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage === 'play') {
      return Math.min(s.endsAt, ...Object.values(s.lockedUntil));
    }
    return s.stageEndsAt;
  },
  publicView: triplesPublic,
  privateView: (s, playerId, now) =>
    s.playerIds.includes(playerId)
      ? {
          lockedUntil: (s.lockedUntil[playerId] ?? 0) > now ? s.lockedUntil[playerId] : null,
          feedback: s.feedback[playerId] ?? null,
        }
      : null,
  leave: (s, id, ctx) => triplesLeave(s, id, ctx.now),
  requestStop: triplesRequestStop,
};
