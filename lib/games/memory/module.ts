import {
  MEMORY_ASLEEP_SECONDS,
  MEMORY_AUTO_GAP_SECONDS,
  MEMORY_BOARDS,
  MEMORY_DEFAULT_SIZE,
  MEMORY_INTRO_SECONDS,
  MEMORY_MATCH_SECONDS,
  MEMORY_MISS_SECONDS,
  MEMORY_OVER_SECONDS,
  potPerPlayer,
  MEMORY_SETUP_SECONDS,
  MEMORY_TURN_SECONDS,
} from '@/lib/economy/config';
import type { PublicMemoryState } from '@/lib/protocol/memory';
import { randomInt, shuffle, type Rng } from '@/lib/random';
import { drop, without } from '../leave';
import { HOST_ID, sec } from '../roles/stage';
import type { GameModule, Stoppable } from '../types';
import { drawSymbols } from './bank';
import { holeOf, pairsOf } from './board';

/**
 * Stage 17, "זיכרון": the classic. In turn, open two cards: a pair is yours and you go
 * again, anything else closes after two seconds and the turn passes. Every phone steers
 * one cursor; the cards themselves are only ever seen on the TV.
 *
 *   setup (the host picks a board) → intro → [turn → show] … → over
 *
 * The layout (`cards`) never leaves the host. The TV's view has the open cards and what
 * was opened before (`world`), and even that is dropped from the broadcast to the phones.
 */
export interface MemoryState extends Stoppable {
  kind: 'memory';
  stage: PublicMemoryState['stage'];
  stageEndsAt: number | null;
  size: number;
  playerIds: string[];
  /** Symbol id per cell ('' for the centre of an odd board). Secret. */
  cards: string[];
  owners: Array<string | null>;
  open: number[];
  turn: string | null;
  turnEndsAt: number | null;
  auto: boolean;
  asleepSince: number | null;
  /** Everyone's cursor waits where they left it. */
  cursors: Record<string, number>;
  moved: number;
  pairs: Record<string, number>;
  streak: number;
  turnNo: number;
  log: Array<{ cell: number; symbol: string; turn: number }>;
  last: PublicMemoryState['last'];
  done: boolean;
}

export type MemoryAction =
  { type: 'board'; size: number } | { type: 'move'; to: number } | { type: 'pick'; cell: number };

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

/** Pairs off the board, also those of a player who was taken out. */
const taken = (s: MemoryState) => s.owners.filter((o) => o !== null).length / 2;
const closed = (s: MemoryState, i: number) =>
  !!s.cards[i] && s.owners[i] === null && !s.open.includes(i);

/** A board of `size`: pairs of symbols shuffled over every cell but the centre of an odd one. */
export function dealBoard(size: number, rng: Rng): string[] {
  const symbols = drawSymbols(pairsOf(size), rng);
  const cards = shuffle([...symbols, ...symbols], rng);
  const hole = holeOf(size);
  if (hole !== null) cards.splice(hole, 0, '');
  return cards;
}

function toTurn(s: MemoryState, id: string, now: number, again: boolean): MemoryState {
  return {
    ...s,
    stage: 'turn',
    stageEndsAt: null,
    turn: id,
    turnEndsAt: now + sec(MEMORY_TURN_SECONDS),
    auto: false,
    asleepSince: null,
    open: [],
    last: null,
    moved: 0,
    turnNo: s.turnNo + 1,
    streak: again ? s.streak : 0,
  };
}

function toOver(s: MemoryState, now: number): MemoryState {
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + sec(MEMORY_OVER_SECONDS),
    turn: null,
    turnEndsAt: null,
    open: [],
    last: null,
  };
}

/** The next player with a phone awake (or simply the next one when all of them sleep). */
function nextPlayer(s: MemoryState, isConnected: (id: string) => boolean): string {
  const at = s.playerIds.indexOf(s.turn ?? '');
  const order = s.playerIds.map((_, i) => s.playerIds[(at + 1 + i) % s.playerIds.length]);
  return order.find(isConnected) ?? order[0];
}

function pick(s: MemoryState, cell: number, now: number): MemoryState {
  if (!closed(s, cell)) fail('BAD_CELL');
  const id = s.turn!;
  const st: MemoryState = {
    ...s,
    open: [...s.open, cell],
    cursors: { ...s.cursors, [id]: cell },
    moved: 0,
    log: [...s.log, { cell, symbol: s.cards[cell], turn: s.turnNo }],
  };
  if (st.open.length < 2)
    return s.auto ? { ...st, turnEndsAt: now + sec(MEMORY_AUTO_GAP_SECONDS) } : st;
  const [a, b] = st.open;
  const match = st.cards[a] === st.cards[b];
  return {
    ...st,
    stage: 'show',
    stageEndsAt: now + sec(match ? MEMORY_MATCH_SECONDS : MEMORY_MISS_SECONDS),
    turnEndsAt: null,
    last: { cells: [a, b], match, by: id },
    ...(match && {
      owners: st.owners.map((o, i) => (i === a || i === b ? id : o)),
      pairs: { ...st.pairs, [id]: st.pairs[id] + 1 },
      streak: st.streak + 1,
    }),
  };
}

export const memoryModule: GameModule<MemoryState, PublicMemoryState, null> = {
  id: 'memory',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: 12,

  start: ({ playerIds, now, rng }) => ({
    kind: 'memory',
    stage: 'setup',
    stageEndsAt: now + sec(MEMORY_SETUP_SECONDS),
    size: MEMORY_DEFAULT_SIZE,
    playerIds: shuffle(playerIds, rng),
    cards: [],
    owners: [],
    open: [],
    turn: null,
    turnEndsAt: null,
    auto: false,
    asleepSince: null,
    cursors: {},
    moved: 0,
    pairs: Object.fromEntries(playerIds.map((id) => [id, 0])),
    streak: 0,
    turnNo: 0,
    log: [],
    last: null,
    done: false,
  }),

  onAction(s, playerId, raw, { now, rng }) {
    const a = raw as MemoryAction;
    if (playerId === HOST_ID) {
      if (a?.type !== 'board' || s.stage !== 'setup') fail('BAD_ACTION');
      if (!MEMORY_BOARDS.some((b) => b.size === a.size)) fail('BAD_BOARD');
      return deal(s, a.size, now, rng);
    }
    if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
    if (s.turn !== playerId) fail('NOT_YOUR_TURN');
    if (a?.type === 'move') {
      // Also while a pair flies off: the cursor is already on its way to the next card.
      if (s.stage !== 'turn' && !(s.stage === 'show' && s.last?.match)) fail('NOT_NOW');
      if (!Number.isInteger(a.to) || !s.cards[a.to]) fail('BAD_CELL');
      if (s.cursors[playerId] === a.to) return s;
      return { ...s, cursors: { ...s.cursors, [playerId]: a.to }, moved: s.moved + 1 };
    }
    if (a?.type === 'pick') {
      if (s.stage !== 'turn' || s.auto) fail('NOT_NOW');
      return pick(s, a.cell, now);
    }
    return fail('BAD_ACTION');
  },

  onTick(s, { now, rng, isConnected }) {
    if (s.done) return s;
    const due = s.stageEndsAt !== null && now >= s.stageEndsAt;
    switch (s.stage) {
      case 'setup':
        return due ? deal(s, s.size, now, rng) : s;
      case 'intro':
        return due ? toTurn(s, nextPlayer(s, isConnected), now, false) : s;
      case 'show': {
        if (!due) return s;
        if (taken(s) === pairsOf(s.size) || s.stopAfterRound) return toOver(s, now);
        const again = !!s.last?.match && isConnected(s.turn!);
        return toTurn(s, again ? s.turn! : nextPlayer(s, isConnected), now, again);
      }
      case 'turn': {
        const id = s.turn!;
        if (!isConnected(id) && !s.auto) {
          // Nobody is awake at all: the game waits where it is.
          if (!s.playerIds.some(isConnected))
            return now >= s.turnEndsAt! ? { ...s, turnEndsAt: now + sec(MEMORY_TURN_SECONDS) } : s;
          if (s.asleepSince === null) return { ...s, asleepSince: now };
          if (now < s.asleepSince + sec(MEMORY_ASLEEP_SECONDS)) return s;
          return toTurn(s, nextPlayer(s, isConnected), now, false);
        }
        const st = s.asleepSince === null ? s : { ...s, asleepSince: null };
        if (now < st.turnEndsAt!) return st;
        const free = st.cards.map((_, i) => i).filter((i) => closed(st, i));
        return pick({ ...st, auto: true }, free[randomInt(rng, free.length)], now);
      }
      case 'over':
        return due ? { ...s, done: true } : s;
    }
  },

  isDone: (s) => s.done,

  outcome: (s) => ({
    kind: 'prize',
    scores: s.pairs,
    prizePerPlayer: potPerPlayer(MEMORY_BOARDS.find((b) => b.size === s.size)!.minutes),
    share: taken(s) / pairsOf(s.size),
    stats: Object.fromEntries(s.playerIds.map((id) => [id, { pairs: s.pairs[id] }])),
  }),

  nextDeadline(s) {
    if (s.done) return null;
    if (s.stage !== 'turn') return s.stageEndsAt;
    return s.asleepSince === null
      ? s.turnEndsAt
      : Math.min(s.turnEndsAt!, s.asleepSince + sec(MEMORY_ASLEEP_SECONDS));
  },

  publicView: (s, now) => ({
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    size: s.size,
    hole: holeOf(s.size),
    playerIds: s.playerIds,
    turn: s.turn,
    turnEndsAt: s.turnEndsAt,
    auto: s.auto,
    cursor: (s.turn && s.cursors[s.turn]) || 0,
    open: s.open,
    owners: s.owners,
    pairs: s.pairs,
    streak: s.streak,
    step: s.log.length,
    last: s.last,
    totalPairs: pairsOf(s.size),
    stopAfterRound: !!s.stopAfterRound,
    now,
    world: {
      faces: Object.fromEntries(s.open.map((i) => [i, s.cards[i]])),
      log: s.log,
      turnNo: s.turnNo,
      moved: s.moved,
    },
  }),

  privateView: () => null,

  leave(s, id, { now, isConnected }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const next = nextPlayer({ ...s, turn: id }, (p) => p !== id && isConnected(p));
    const st: MemoryState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      pairs: without(s.pairs, id),
      cursors: without(s.cursors, id),
    };
    if (st.playerIds.length < 2)
      return s.stage === 'setup' || s.stage === 'intro' ? { ...st, done: true } : toOver(st, now);
    if (s.turn !== id) return st;
    if (taken(s) === pairsOf(s.size) || s.stopAfterRound) return toOver(st, now);
    // Nobody is awake: the next one in the order all the same.
    return toTurn(st, st.playerIds.includes(next) ? next : st.playerIds[0], now, false);
  },

  /** Between turns it ends now; with a card open, this turn is played out first. */
  requestStop(s, now) {
    if (s.stage === 'setup' || s.stage === 'intro' || s.stage === 'over')
      return { ...s, stopAfterRound: true, done: true };
    if (s.stage === 'turn' && !s.open.length) return toOver({ ...s, stopAfterRound: true }, now);
    return { ...s, stopAfterRound: true };
  },
};

function deal(s: MemoryState, size: number, now: number, rng: Rng): MemoryState {
  const cards = dealBoard(size, rng);
  return {
    ...s,
    size,
    cards,
    owners: cards.map(() => null),
    stage: 'intro',
    stageEndsAt: now + sec(MEMORY_INTRO_SECONDS),
  };
}
