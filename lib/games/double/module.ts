import {
  DOUBLE_CARD_SECONDS,
  DOUBLE_COUNT_SECONDS,
  DOUBLE_DECKS,
  DUEL_DOUBLE_CARDS,
  potPerPlayer,
  DOUBLE_GRACE_MS,
  DOUBLE_LOCK_SECONDS,
  DOUBLE_OVER_SECONDS,
  DOUBLE_SETUP_SECONDS,
  DOUBLE_TAKEN_SECONDS,
  DOUBLE_TRUST_MS,
  DOUBLE_WINDOW_MS,
} from '@/lib/economy/config';
import type {
  DoubleAction,
  DoubleDeck,
  PrivateDoubleState,
  PublicDoubleState,
} from '@/lib/protocol/double';
import { shuffle, type Rng } from '@/lib/random';
import { drop, without } from '../leave';
import { drawSymbols } from '../memory/bank';
import { HOST_ID, sec } from '../roles/stage';
import type { GameModule, Stoppable } from '../types';
import { cardSymbols, deckSize, shared } from './deck';

/**
 * Stage 19, "סמל כפול": a card in the middle and a card on every phone. Any two share exactly
 * one symbol; the first to touch it on their own card takes the middle one.
 *
 *   setup → count → play ⇄ taken → [count → play → taken: a tie] → over
 *
 * The touch is timed on the phone, on the TV's clock (like the perfect stop), and the
 * earliest one within a short window wins, so a slow network costs nobody a card.
 */
export interface DoubleState extends Stoppable {
  kind: 'double';
  stage: PublicDoubleState['stage'];
  stageEndsAt: number;
  playerIds: string[];
  deck: DoubleDeck;
  symbols: string[];
  /** Cards still closed. */
  pile: number[];
  /** Cards that left the game: a tie is settled with one of them. */
  used: number[];
  hands: Record<string, number>;
  center: number | null;
  round: number;
  openAt: number;
  /** Right touches on this card: when, on this clock. */
  claims: Record<string, number>;
  windowEndsAt: number | null;
  locked: Record<string, number>;
  last: PublicDoubleState['last'];
  scores: Record<string, number>;
  tiebreak: string[] | null;
  /** Middle cards that were played, of how many. */
  played: number;
  total: number;
  done: boolean;
}

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

const orderOf = (s: DoubleState) => DOUBLE_DECKS[s.deck].order;

function deal(s: DoubleState, deck: DoubleDeck, now: number, rng: Rng): DoubleState {
  const { order } = DOUBLE_DECKS[deck];
  const n = deckSize(order);
  const cards = shuffle(
    Array.from({ length: n }, (_, i) => i),
    rng,
  );
  const pile = cards.slice(s.playerIds.length);
  return {
    ...s,
    deck,
    stage: 'count',
    stageEndsAt: now + sec(DOUBLE_COUNT_SECONDS),
    symbols: drawSymbols(n, rng),
    hands: Object.fromEntries(s.playerIds.map((id, i) => [id, cards[i]])),
    pile,
    total: pile.length,
  };
}

function open(s: DoubleState, now: number): DoubleState {
  const [center, ...pile] = s.pile;
  return {
    ...s,
    stage: 'play',
    stageEndsAt: now + sec(DOUBLE_CARD_SECONDS),
    center,
    pile,
    round: s.round + 1,
    openAt: now,
    claims: {},
    windowEndsAt: null,
  };
}

/** The window is over (someone took it), or nobody found it in a minute. */
function close(s: DoubleState, now: number): DoubleState {
  const by =
    Object.keys(s.claims).sort((a, b) => s.claims[a] - s.claims[b])[0] ??
    // (No claims: nobody.)
    null;
  return {
    ...s,
    stage: 'taken',
    stageEndsAt: now + sec(DOUBLE_TAKEN_SECONDS),
    windowEndsAt: null,
    played: s.played + (s.tiebreak ? 0 : 1),
    scores: by ? { ...s.scores, [by]: s.scores[by] + 1 } : s.scores,
    last: {
      round: s.round,
      by,
      symbol: by && shared(orderOf(s), s.symbols, s.hands[by], s.center!),
    },
  };
}

const toOver = (s: DoubleState, now: number): DoubleState => ({
  ...s,
  stage: 'over',
  stageEndsAt: now + sec(DOUBLE_OVER_SECONDS),
  center: null,
});

/** The card lands in the taker's hand; then the next one, a tie-break, or the end. */
function next(s: DoubleState, now: number, rng: Rng): DoubleState {
  const by = s.last?.by;
  const st: DoubleState = by
    ? { ...s, hands: { ...s.hands, [by]: s.center! }, used: [...s.used, s.hands[by]] }
    : { ...s, used: [...s.used, s.center!] };
  if (s.stopAfterRound || s.tiebreak) return toOver(st, now);
  if (st.pile.length) return open(st, now);
  const best = Math.max(...Object.values(st.scores));
  const tied = st.playerIds.filter((id) => st.scores[id] === best);
  if (tied.length < 2 || best === 0) return toOver(st, now);
  return {
    ...st,
    stage: 'count',
    stageEndsAt: now + sec(DOUBLE_COUNT_SECONDS),
    center: null,
    tiebreak: tied,
    pile: [shuffle(st.used, rng)[0]],
  };
}

export const doubleModule: GameModule<DoubleState, PublicDoubleState, PrivateDoubleState> = {
  id: 'double',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: 12,

  start: ({ playerIds, now, rng, duel }) => {
    const s: DoubleState = {
      kind: 'double',
      stage: 'setup',
      stageEndsAt: now + sec(DOUBLE_SETUP_SECONDS),
      playerIds,
      deck: 'full',
      symbols: [],
      pile: [],
      used: [],
      hands: {},
      center: null,
      round: 0,
      openAt: now,
      claims: {},
      windowEndsAt: null,
      locked: {},
      last: null,
      scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
      tiebreak: null,
      played: 0,
      total: 1,
      done: false,
    };
    if (!duel) return s;
    // A duel of the full evening: the short deck, a few cards, and no setup screen.
    const dealt = deal(s, 'short', now, rng);
    const pile = dealt.pile.slice(0, DUEL_DOUBLE_CARDS);
    return { ...dealt, pile, total: pile.length };
  },

  onAction(s, playerId, raw, { now, rng }) {
    if (playerId === HOST_ID) {
      const { type, deck } = (raw ?? {}) as { type?: string; deck?: unknown };
      if (type !== 'deck' || (deck !== 'full' && deck !== 'short')) fail('BAD_ACTION');
      if (s.stage !== 'setup') fail('NOT_NOW');
      return deal(s, deck, now, rng);
    }
    const a = (raw ?? {}) as Partial<DoubleAction>;
    if (a.type !== 'tap') fail('BAD_ACTION');
    if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
    // Meant for a card that is gone: too late, but never a mistake.
    if (a.round !== s.round || s.stage === 'taken') fail('TOO_LATE');
    if (s.stage !== 'play') fail('NOT_NOW');
    if (s.tiebreak && !s.tiebreak.includes(playerId)) fail('NOT_PLAYING');
    if ((s.locked[playerId] ?? 0) > now) fail('LOCKED');
    if (playerId in s.claims) fail('ALREADY');
    const mine = s.hands[playerId];
    const symbol = String(a.symbol);
    if (!cardSymbols(orderOf(s), s.symbols, mine).includes(symbol)) fail('BAD_ACTION');
    // The touch itself, when the phone knows the TV's time; an odd claim counts as now.
    const claimed = typeof a.t === 'number' && Number.isFinite(a.t) ? Math.round(a.t) : now;
    const at = claimed > now || claimed < now - DOUBLE_TRUST_MS ? now : claimed;
    if (at < s.openAt + DOUBLE_GRACE_MS) fail('TOO_SOON');
    if (symbol !== shared(orderOf(s), s.symbols, mine, s.center!))
      return { ...s, locked: { ...s.locked, [playerId]: now + sec(DOUBLE_LOCK_SECONDS) } };
    return {
      ...s,
      claims: { ...s.claims, [playerId]: at },
      windowEndsAt: s.windowEndsAt ?? now + DOUBLE_WINDOW_MS,
    };
  },

  onTick(s, { now, rng }) {
    if (s.done) return s;
    if (s.stage === 'play') return now >= (s.windowEndsAt ?? s.stageEndsAt) ? close(s, now) : s;
    if (now < s.stageEndsAt) return s;
    switch (s.stage) {
      case 'setup':
        return deal(s, 'full', now, rng);
      case 'count':
        return open(s, now);
      case 'taken':
        return next(s, now, rng);
      case 'over':
        return { ...s, done: true };
    }
  },

  isDone: (s) => s.done,

  outcome: (s) => ({
    kind: 'prize',
    scores: s.scores,
    prizePerPlayer: potPerPlayer(DOUBLE_DECKS[s.deck].minutes),
    share: Math.min(1, s.played / s.total),
    stats: Object.fromEntries(s.playerIds.map((id) => [id, { cards: s.scores[id] }])),
  }),

  nextDeadline: (s) => (s.done ? null : (s.windowEndsAt ?? s.stageEndsAt)),

  publicView: (s, now) => ({
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    playerIds: s.playerIds,
    deck: s.deck,
    order: orderOf(s),
    symbols: s.symbols,
    hands: s.hands,
    center: s.center,
    round: s.round,
    openAt: s.openAt,
    left: s.tiebreak ? 0 : s.pile.length,
    scores: s.scores,
    locked: s.locked,
    last: s.last,
    tiebreak: s.tiebreak,
    stopAfterRound: !!s.stopAfterRound,
    now,
  }),

  privateView: (s, id) =>
    s.playerIds.includes(id)
      ? { lockedUntil: s.locked[id] ?? null, found: s.stage === 'play' && id in s.claims }
      : null,

  leave(s, id, { now }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const claims = without(s.claims, id);
    const st: DoubleState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      used: id in s.hands ? [...s.used, s.hands[id]] : s.used,
      hands: without(s.hands, id),
      claims,
      windowEndsAt: Object.keys(claims).length ? s.windowEndsAt : null,
      locked: without(s.locked, id),
      scores: without(s.scores, id),
      tiebreak: s.tiebreak && drop(s.tiebreak, id),
      last: s.last?.by === id ? { ...s.last, by: null, symbol: null } : s.last,
    };
    if (st.playerIds.length < 2) return s.played ? toOver(st, now) : { ...st, done: true };
    return st.tiebreak && st.tiebreak.length < 2 ? toOver(st, now) : st;
  },

  requestStop(s, now) {
    const st = { ...s, stopAfterRound: true };
    if (s.stage === 'play' || s.stage === 'taken' || s.stage === 'over') return st;
    return s.played ? toOver(st, now) : { ...st, done: true };
  },
};
