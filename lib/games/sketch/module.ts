import type { Rng } from '@/lib/random';
import {
  SKETCH_ASLEEP_SECONDS,
  SKETCH_DRAW_SECONDS,
  SKETCH_GUESS_GAP_MS,
  SKETCH_MAX_ROUNDS,
  SKETCH_OVER_SECONDS,
  SKETCH_POINTS,
  SKETCH_REVEAL_SECONDS,
  SKETCH_SETUP_SECONDS,
  SKETCH_SKIP_SECONDS,
  SKETCH_WORD_SECONDS,
} from '@/lib/economy/config';
import type {
  PrivateSketchState,
  PublicSketchState,
  SketchBatch,
  SketchBoard,
  Stroke,
} from '@/lib/protocol/sketch';
import { drop, without } from '../leave';
import { turnOrder } from '../roles/secret';
import { HOST_ID, sec } from '../roles/stage';
import type { GameModule, Stoppable } from '../types';
import { applyOps, emptyBoard } from './board';
import { cleanGuess, drawWord, judge, type SketchWord } from './words';

/**
 * Stage 18, רמז הציור: one draws a word on the phone, the drawing grows on the TV, and
 * everyone else types what it is.
 *
 *   setup → [word → draw → reveal (or skip)] × players × rounds → over
 *
 * The word leaves the host only to the drawer's phone. A guess that is nearly right would
 * give it away, so it is told only to whoever typed it.
 */
export interface SketchState extends Stoppable {
  kind: 'sketch';
  stage: PublicSketchState['stage'];
  playerIds: string[];
  order: string[];
  rounds: number;
  turn: number;
  word: SketchWord | null;
  swapped: boolean;
  board: SketchBoard;
  pen: { key: string; n: number } | null;
  /** The drawing for a screen that just opened, until it starts to draw. */
  restore: Stroke[] | null;
  /** Points of whoever guessed, in the order they did. */
  got: Array<{ id: string; points: number }>;
  said: Record<string, { text: string; at: number }>;
  tries: Record<string, { n: number; at: number; close: boolean }>;
  gains: Record<string, number> | null;
  scores: Record<string, number>;
  stats: Record<string, { guessed: number; drawn: number }>;
  endsAt: number | null;
  /** Since when the drawer's phone is asleep. */
  asleepAt: number | null;
  done: boolean;
}

export class SketchError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'SketchError';
  }
}

/** A right guess with `leftMs` to go: 50 to 200. */
export const guessPoints = (leftMs: number): number =>
  Math.round(
    SKETCH_POINTS.base +
      SKETCH_POINTS.fast * Math.max(0, Math.min(1, leftMs / sec(SKETCH_DRAW_SECONDS))),
  );

/** Everybody's points for one turn. */
export function turnGains(
  playerIds: readonly string[],
  drawer: string,
  got: ReadonlyArray<{ id: string; points: number }>,
): Record<string, number> {
  const gains: Record<string, number> = {};
  for (const id of playerIds)
    gains[id] = got.length || id === drawer ? 0 : (SKETCH_POINTS.none as number);
  for (const g of got) gains[g.id] = g.points;
  if (got.length)
    gains[drawer] = Math.round(got.reduce((n, g) => n + g.points, 0) / (playerIds.length - 1));
  return gains;
}

const drawerOf = (s: SketchState) => s.order[s.turn % s.order.length];
const total = (s: SketchState) => s.rounds * s.order.length;

const openTurn = (s: SketchState, turn: number, now: number, rng: Rng): SketchState => ({
  ...s,
  stage: 'word',
  turn,
  word: drawWord(rng),
  swapped: false,
  board: emptyBoard(turn),
  pen: null,
  restore: null,
  got: [],
  said: {},
  tries: {},
  gains: null,
  asleepAt: null,
  endsAt: now + sec(SKETCH_WORD_SECONDS),
});

const startDrawing = (s: SketchState, now: number): SketchState => ({
  ...s,
  stage: 'draw',
  endsAt: now + sec(SKETCH_DRAW_SECONDS),
});

const finish = (s: SketchState, now: number): SketchState => ({
  ...s,
  stage: 'over',
  endsAt: now + sec(SKETCH_OVER_SECONDS),
});

/** The next turn of someone who is still in the game (their place in `order` stays). */
function moveOn(s: SketchState, now: number, rng: Rng): SketchState {
  let turn = s.turn + 1;
  while (turn < total(s) && !s.playerIds.includes(s.order[turn % s.order.length])) turn++;
  return s.stopAfterRound || turn >= total(s) ? finish(s, now) : openTurn(s, turn, now, rng);
}

function reveal(s: SketchState, now: number): SketchState {
  const drawer = drawerOf(s);
  const gains = turnGains(s.playerIds, drawer, s.got);
  const stats = { ...s.stats };
  for (const g of s.got) stats[g.id] = { ...stats[g.id], guessed: stats[g.id].guessed + 1 };
  if (s.got.length) stats[drawer] = { ...stats[drawer], drawn: stats[drawer].drawn + 1 };
  return {
    ...s,
    stage: 'reveal',
    gains,
    scores: Object.fromEntries(s.playerIds.map((id) => [id, s.scores[id] + gains[id]])),
    stats,
    endsAt: now + sec(SKETCH_REVEAL_SECONDS),
  };
}

/** Everyone awake has it (and somebody does). */
const allGot = (s: SketchState, isConnected: (id: string) => boolean) =>
  s.got.length > 0 &&
  s.playerIds.every(
    (id) => id === drawerOf(s) || !isConnected(id) || s.got.some((g) => g.id === id),
  );

function draw(s: SketchState, a: Partial<SketchBatch>): SketchState {
  if (s.stage !== 'draw') throw new SketchError('WRONG_STAGE');
  const { pen } = s;
  if (!pen || a.key !== pen.key || typeof a.n !== 'number' || !Array.isArray(a.ops))
    throw new SketchError('BAD_ACTION');
  // Had it already, or one before it is missing (the phone sends the whole drawing then).
  const whole = Array.isArray(a.ops[0]) && a.ops[0][0] === 'r';
  if (a.n <= pen.n || (a.n !== pen.n + 1 && !whole)) return s;
  return {
    ...s,
    pen: { ...pen, n: a.n },
    board: applyOps(s.board, a.ops),
    restore: null,
  };
}

function guess(s: SketchState, id: string, raw: unknown, now: number): SketchState {
  if (s.stage !== 'draw') throw new SketchError('WRONG_STAGE');
  if (id === drawerOf(s)) throw new SketchError('NOT_A_GUESSER');
  if (s.got.some((g) => g.id === id)) throw new SketchError('LOCKED');
  const last = s.tries[id];
  if (last && now - last.at < SKETCH_GUESS_GAP_MS) throw new SketchError('TOO_FAST');
  const text = cleanGuess(raw);
  if (!text) throw new SketchError('BAD_GUESS');
  const verdict = judge(text, s.word!);
  const tries = {
    ...s.tries,
    [id]: { n: (last?.n ?? 0) + 1, at: now, close: verdict === 'close' },
  };
  if (verdict === 'right') {
    const { [id]: _mine, ...said } = s.said;
    void _mine;
    return { ...s, tries, said, got: [...s.got, { id, points: guessPoints(s.endsAt! - now) }] };
  }
  return verdict === 'close'
    ? { ...s, tries }
    : { ...s, tries, said: { ...s.said, [id]: { text, at: now } } };
}

export const sketchModule: GameModule<SketchState, PublicSketchState, PrivateSketchState> = {
  id: 'sketch',
  kind: 'prize',
  minPlayers: 3,
  maxPlayers: 12,

  start: ({ playerIds, now, rng }) => ({
    kind: 'sketch',
    stage: 'setup',
    playerIds: [...playerIds],
    order: turnOrder(playerIds, rng),
    rounds: playerIds.length > 6 ? 1 : 2,
    turn: 0,
    word: null,
    swapped: false,
    board: emptyBoard(0),
    pen: null,
    restore: null,
    got: [],
    said: {},
    tries: {},
    gains: null,
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    stats: Object.fromEntries(playerIds.map((id) => [id, { guessed: 0, drawn: 0 }])),
    endsAt: now + sec(SKETCH_SETUP_SECONDS),
    asleepAt: null,
    done: false,
  }),

  onAction(s, playerId, action, { now, rng, isConnected }) {
    const a = (action ?? {}) as { type?: string; [k: string]: unknown };
    if (playerId === HOST_ID) {
      if (a.type === 'rounds' && s.stage === 'setup') {
        const n = a.rounds;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > SKETCH_MAX_ROUNDS)
          throw new SketchError('BAD_ROUNDS');
        return { ...s, rounds: n };
      }
      if (a.type === 'next' && a.turn === s.turn && s.stage === 'setup')
        return openTurn(s, 0, now, rng);
      throw new SketchError('BAD_ACTION');
    }
    if (!s.playerIds.includes(playerId)) throw new SketchError('NOT_PLAYING');
    if (a.turn !== s.turn) throw new SketchError('STALE');
    if (a.type === 'guess') {
      const next = guess(s, playerId, a.text, now);
      return allGot(next, isConnected) ? reveal(next, now) : next;
    }
    if (playerId !== drawerOf(s)) throw new SketchError('NOT_YOUR_TURN');
    switch (a.type) {
      case 'draw':
        return draw(s, a as Partial<SketchBatch>);
      case 'hello': {
        // The drawing screen opened (again): it gets what is on the board.
        if (s.stage !== 'word' && s.stage !== 'draw') throw new SketchError('WRONG_STAGE');
        if (typeof a.key !== 'string' || !a.key || a.key.length > 20)
          throw new SketchError('BAD_ACTION');
        if (s.pen?.key === a.key) return s;
        return { ...s, pen: { key: a.key, n: 0 }, restore: s.board.strokes };
      }
      case 'swap':
        if (s.stage !== 'word' || s.swapped) throw new SketchError('WRONG_STAGE');
        return { ...s, word: drawWord(rng), swapped: true };
      case 'start':
        if (s.stage !== 'word') throw new SketchError('WRONG_STAGE');
        return startDrawing(s, now);
      default:
        throw new SketchError('BAD_ACTION');
    }
  },

  onTick(s, { now, rng, isConnected }) {
    const due = s.endsAt !== null && now >= s.endsAt;
    switch (s.stage) {
      case 'setup':
        return due ? openTurn(s, 0, now, rng) : s;
      case 'word':
      case 'draw': {
        // Nobody is there at all: wait, do not run through everyone's turn.
        if (!s.playerIds.some(isConnected)) return s;
        const asleep = !isConnected(drawerOf(s));
        if (asleep && s.asleepAt !== null && now >= s.asleepAt + sec(SKETCH_ASLEEP_SECONDS))
          return { ...s, stage: 'skip', endsAt: now + sec(SKETCH_SKIP_SECONDS) };
        if (s.stage === 'draw' && (due || allGot(s, isConnected))) return reveal(s, now);
        // The clock does not start for a phone that is not there.
        if (due && s.stage === 'word' && !asleep) return startDrawing(s, now);
        if (asleep === (s.asleepAt !== null)) return s;
        return { ...s, asleepAt: asleep ? now : null };
      }
      case 'reveal':
      case 'skip':
        return due ? moveOn(s, now, rng) : s;
      case 'over':
        return due && !s.done ? { ...s, done: true } : s;
    }
  },

  leave(s, id, { now, rng }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const st: SketchState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      order: s.stage === 'setup' ? drop(s.order, id) : s.order,
      got: s.got.filter((g) => g.id !== id),
      said: without(s.said, id),
      tries: without(s.tries, id),
      gains: s.gains && without(s.gains, id),
      scores: without(s.scores, id),
      stats: without(s.stats, id),
    };
    if (st.playerIds.length < 2)
      return s.stage === 'setup' ? { ...st, done: true } : finish(st, now);
    const drawing = s.stage === 'word' || s.stage === 'draw';
    return drawing && drawerOf(s) === id ? moveOn(st, now, rng) : st;
  },

  isDone: (s) => s.done,

  outcome(s) {
    // Ended early: the prize is the share of the turns that were played.
    const played = s.stage === 'setup' ? 0 : s.turn + (['word', 'draw'].includes(s.stage) ? 0 : 1);
    return {
      kind: 'prize',
      scores: { ...s.scores },
      share: Math.min(1, played / total(s)),
      stats: s.stats,
    };
  },

  nextDeadline: (s) => (s.done ? null : s.endsAt),

  publicView(s, now) {
    const open = s.stage === 'reveal' || s.stage === 'skip';
    return {
      stage: s.stage,
      now,
      endsAt: s.endsAt,
      playerIds: s.playerIds,
      order: s.order.filter((id) => s.playerIds.includes(id)),
      rounds: s.rounds,
      roundOptions: Array.from({ length: SKETCH_MAX_ROUNDS }, (_, i) => i + 1),
      turn: s.turn,
      totalTurns: total(s),
      round: Math.floor(s.turn / s.order.length) + 1,
      drawer: drawerOf(s),
      // While the word may still be swapped its length says nothing.
      blanks: s.stage === 'draw' ? s.word!.word.split(' ').map((w) => [...w].length) : [],
      got: s.got.map((g) => g.id),
      said: s.said,
      word: open ? s.word!.word : null,
      gains: s.stage === 'reveal' ? s.gains : null,
      scores: s.scores,
      stopAfterRound: !!s.stopAfterRound,
      world: s.board,
    };
  },

  privateView(s, playerId) {
    if (!s.playerIds.includes(playerId)) return null;
    const mine = playerId === drawerOf(s) && (s.stage === 'word' || s.stage === 'draw');
    const t = s.tries[playerId];
    return {
      word: mine ? s.word!.word : null,
      canSwap: mine && s.stage === 'word' && !s.swapped,
      pen: mine ? s.pen : null,
      restore: mine ? s.restore : null,
      got: s.got.some((g) => g.id === playerId),
      tries: t?.n ?? 0,
      close: t?.close ?? false,
    };
  },

  requestStop(s, now) {
    // A turn in play is finished first; between turns there is nothing to finish.
    if (s.stage === 'setup' || s.stage === 'over') return { ...s, done: true };
    if (s.stage === 'reveal' || s.stage === 'skip' || s.stage === 'word') return finish(s, now);
    return { ...s, stopAfterRound: true };
  },
};
