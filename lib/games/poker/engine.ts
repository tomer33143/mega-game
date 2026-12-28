import { BUY_IN_MAX, BUY_IN_MIN } from '@/lib/economy/config';
import { Rng } from '@/lib/random';
import { Card, shuffleDeck } from './cards';
import { blindsForHand, DEFAULT_POKER_CONFIG, PokerConfig } from './config';
import { compareHands, evaluateHand, HandCategory, HandValue } from './evaluate';
import type { HouseEffect } from '../types';
import { buildPots, splitPot } from './pots';

/**
 * No-Limit Texas Hold'em session (stage 3, M2). Pure and host-driven, like
 * every game: functions take a state and return a new one. The deck lives in
 * the state (the TV backs it up), so a TV refresh continues the very same hand.
 *
 * A session is a fixed number of hands; the blinds rise by level; a player who
 * runs out of chips may buy in again from the wallet, or watches; at the end every stack goes back to the wallet.
 */

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
/**
 * dealing  – shuffle + deal animation before the first action
 * betting  – someone is to act (toAct)
 * between  – pause before the next street is dealt
 * runout   – everyone is all-in: cards face up, remaining streets dealt slowly
 * showdown – hand result on screen (also after a win by fold)
 * done     – session over
 */
export type PokerStep = 'dealing' | 'betting' | 'between' | 'runout' | 'showdown' | 'done';
export type PreAction = 'check_fold' | 'call_any';
export type ActionLabel = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'sb' | 'bb';

export interface PokerSeat {
  id: string;
  /** Chips behind (not in this hand's pot). */
  stack: number;
  /** Put in on this street. */
  bet: number;
  /** Put in during this whole hand. */
  total: number;
  hole: Card[];
  /** Dealt into this hand. */
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Acted since the last full raise (a short all-in does not reopen the betting). */
  acted: boolean;
  /** No chips left: watches the rest of the session. */
  out: boolean;
  lastAction: ActionLabel | null;
}

export interface PokerStats {
  handsWon: number;
  allIns: number;
  /** Won without a showdown holding nothing (high card). */
  bluffs: number;
  preflopFolds: number;
}

export interface PotResult {
  amount: number;
  eligible: string[];
  winners: string[];
  shares: Record<string, number>;
  /** Name of the winning hand (showdown only). */
  handName: string | null;
}

export interface HandResult {
  handNo: number;
  showdown: boolean;
  pots: PotResult[];
  /** Chips each winner took (sum over pots). */
  won: Record<string, number>;
  /** Hands of the players whose cards were turned up. */
  hands: Record<string, { name: string; best: Card[]; category: HandCategory }>;
}

/** The last thing that happened, for TV animations and sounds (seq always grows). */
export interface PokerEvent {
  seq: number;
  type: 'hand' | 'action' | 'street' | 'runout' | 'showdown' | 'win' | 'show';
  seatId?: string;
  action?: ActionLabel;
  amount?: number;
}

export interface PokerState {
  kind: 'poker';
  /** Stage 4.5: the host asked to leave; the session ends after this hand. */
  stopAfterRound?: boolean;
  config: PokerConfig;
  seats: PokerSeat[];
  /** 1-based number of the current hand (0 before the first). */
  handNo: number;
  button: number;
  sbSeat: number;
  bbSeat: number;
  blinds: { sb: number; bb: number };
  deck: Card[];
  board: Card[];
  street: Street;
  step: PokerStep;
  stepEndsAt: number | null;
  toAct: number | null;
  turnStartedAt: number | null;
  turnEndsAt: number | null;
  /** Highest bet on this street. */
  currentBet: number;
  /** Size of the last full raise (the minimum next raise). */
  minRaise: number;
  /** All-in run-out in progress (hole cards face up). */
  runout: boolean;
  lastHand: HandResult | null;
  /** Winners without a showdown who chose to show their cards. */
  shown: string[];
  preActions: Record<string, PreAction>;
  /** The dealer character of this session (drawn 50/50). */
  dealer: 'male' | 'female';
  stats: Record<string, PokerStats>;
  event: PokerEvent;
  done: boolean;
  /** Fewer than two players have chips: waiting until then for someone to buy in again. */
  rebuyEndsAt?: number | null;
  /** Busted players who said "no thanks" (they may still change their mind). */
  satOut?: string[];
  /** Taken out by the host: folded, never dealt in again, cash out at the end. */
  gone?: string[];
  /** Chips a rebuy asks the evening to move from the wallet (applied and emptied there). */
  effects?: HouseEffect[];
}

export class PokerError extends Error {
  constructor(
    public readonly code:
      'NOT_YOUR_TURN' | 'NOT_SEATED' | 'ILLEGAL' | 'BAD_AMOUNT' | 'WRONG_STEP' | 'BAD_ACTION',
  ) {
    super(code);
    this.name = 'PokerError';
  }
}

export type PokerAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** Raise (or bet) to this total for the street. The full stack = all-in. */
  | { type: 'raise'; amount: number }
  | { type: 'allin' }
  /** Pre-action while it is not my turn (null clears it). */
  | { type: 'pre'; pre: PreAction | null }
  /** Winner without a showdown turns the cards up. */
  | { type: 'show' }
  /** Out of chips: more from the wallet, in from the next hand. */
  | { type: 'rebuy'; amount: number }
  /** Out of chips and staying out: nobody waits. */
  | { type: 'sit_out' };

const ms = (s: number) => Math.round(s * 1000);

// --- helpers --------------------------------------------------------------------

const canAct = (s: PokerSeat) => s.inHand && !s.folded && !s.allIn;
const isLive = (s: PokerSeat) => s.inHand && !s.folded;

function nextSeat(state: PokerState, from: number, pred: (s: PokerSeat) => boolean): number {
  const n = state.seats.length;
  for (let i = 1; i <= n; i++) {
    const idx = (((from + i) % n) + n) % n;
    if (pred(state.seats[idx])) return idx;
  }
  return -1;
}

/** Seat ids in order starting left of the button (for odd chips). */
export function orderFromButton(state: PokerState): string[] {
  const n = state.seats.length;
  return Array.from({ length: n }, (_, i) => state.seats[(state.button + 1 + i) % n].id);
}

function withSeat(state: PokerState, idx: number, patch: Partial<PokerSeat>): PokerState {
  const seats = state.seats.map((s, i) => (i === idx ? { ...s, ...patch } : s));
  return { ...state, seats };
}

function bump(state: PokerState, event: Omit<PokerEvent, 'seq'>): PokerState {
  return { ...state, event: { ...event, seq: state.event.seq + 1 } };
}

function addStat(state: PokerState, id: string, key: keyof PokerStats, n = 1): PokerState {
  const cur = state.stats[id] ?? { handsWon: 0, allIns: 0, bluffs: 0, preflopFolds: 0 };
  return { ...state, stats: { ...state.stats, [id]: { ...cur, [key]: cur[key] + n } } };
}

export function seatIndex(state: PokerState, playerId: string): number {
  return state.seats.findIndex((s) => s.id === playerId);
}

export function potTotal(state: PokerState): number {
  return state.seats.reduce((a, s) => a + s.total, 0);
}

export function isLastHand(state: PokerState): boolean {
  return state.handNo >= state.config.handsPerSession;
}

/** Out of chips, with nothing left in the hand. */
const isBusted = (state: PokerState, s: PokerSeat): boolean =>
  s.stack === 0 && s.total === 0 && (s.out || state.step === 'showdown');

/** May this player buy in again? Only while another hand can still be dealt. */
export function mayRebuy(state: PokerState, playerId: string): boolean {
  const seat = state.seats[seatIndex(state, playerId)];
  if (state.gone?.includes(playerId)) return false;
  return (
    !!seat && isBusted(state, seat) && !state.done && !state.stopAfterRound && !isLastHand(state)
  );
}

/** The same limits as the buy-in, or the whole wallet when it holds less. */
export function rebuyLimits(wallet: number): { min: number; max: number } {
  return { min: Math.min(BUY_IN_MIN, wallet), max: Math.min(BUY_IN_MAX, wallet) };
}

function rebuy(
  state: PokerState,
  idx: number,
  amount: unknown,
  wallet: number,
  now: number,
): PokerState {
  const id = state.seats[idx].id;
  if (!mayRebuy(state, id)) throw new PokerError('ILLEGAL');
  const { min, max } = rebuyLimits(wallet);
  if (!Number.isInteger(amount) || (amount as number) <= 0) throw new PokerError('BAD_AMOUNT');
  const chips = amount as number;
  if (chips < min || chips > max) throw new PokerError('BAD_AMOUNT');
  const next = withSeat(state, idx, { stack: chips, out: false, allIn: false });
  return {
    ...next,
    satOut: (state.satOut ?? []).filter((x) => x !== id),
    effects: [...(state.effects ?? []), { op: 'buy_in', round: '', playerId: id, amount: chips }],
    // The table was waiting for this: deal in a moment.
    stepEndsAt: state.rebuyEndsAt ? now + 1200 : state.stepEndsAt,
  };
}

// --- session ----------------------------------------------------------------------

export function startPoker(
  playerIds: string[],
  stacks: Record<string, number>,
  now: number,
  rng: Rng,
  config: Partial<PokerConfig> = {},
): PokerState {
  const cfg = { ...DEFAULT_POKER_CONFIG, ...config };
  const seats: PokerSeat[] = playerIds.slice(0, cfg.maxSeats).map((id) => ({
    id,
    stack: stacks[id] ?? 0,
    bet: 0,
    total: 0,
    hole: [],
    inHand: false,
    folded: true,
    allIn: false,
    acted: false,
    out: (stacks[id] ?? 0) <= 0,
    lastAction: null,
  }));
  const state: PokerState = {
    kind: 'poker',
    config: cfg,
    seats,
    handNo: 0,
    // startHand moves the button to the next seat with chips.
    button: Math.floor(rng() * seats.length) - 1,
    sbSeat: -1,
    bbSeat: -1,
    blinds: { sb: 0, bb: 0 },
    deck: [],
    board: [],
    street: 'preflop',
    step: 'dealing',
    stepEndsAt: null,
    toAct: null,
    turnStartedAt: null,
    turnEndsAt: null,
    currentBet: 0,
    minRaise: 0,
    runout: false,
    lastHand: null,
    shown: [],
    preActions: {},
    dealer: rng() < 0.5 ? 'male' : 'female',
    stats: Object.fromEntries(
      seats.map((s) => [s.id, { handsWon: 0, allIns: 0, bluffs: 0, preflopFolds: 0 }]),
    ),
    event: { seq: 0, type: 'hand' },
    done: false,
  };
  return startHand(state, now, rng);
}

function post(state: PokerState, idx: number, amount: number, label: ActionLabel): PokerState {
  const seat = state.seats[idx];
  const pay = Math.min(amount, seat.stack);
  const next = withSeat(state, idx, {
    stack: seat.stack - pay,
    bet: seat.bet + pay,
    total: seat.total + pay,
    allIn: seat.stack - pay === 0,
    lastAction: label,
  });
  return seat.stack - pay === 0 ? addStat(next, seat.id, 'allIns') : next;
}

/** Deal the next hand, or end the session (hands done / fewer than 2 with chips). */
export function startHand(
  prev: PokerState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
  canRebuy: (playerId: string) => boolean = () => false,
): PokerState {
  const left = (id: string) => !!prev.gone?.includes(id);
  const withChips = prev.seats.filter((s) => s.stack > 0 && !left(s.id));
  // Stage 6.5: a player whose phone is asleep sits this hand out (no cards, no blinds).
  // With fewer than two awake players the table waits for someone to come back.
  // Ask once per seat: the answer must not change halfway through dealing.
  const awakeIds = new Set(
    prev.seats.filter((s) => !left(s.id) && isConnected(s.id)).map((s) => s.id),
  );
  const awake = withChips.filter((s) => awakeIds.has(s.id));
  if (
    awake.length < 2 &&
    withChips.length >= 2 &&
    prev.handNo < prev.config.handsPerSession &&
    !prev.stopAfterRound
  ) {
    return { ...prev, step: 'showdown', stepEndsAt: now + 2000, toAct: null, turnEndsAt: null };
  }
  // Someone just lost everything and no hand can be dealt: a chance to buy in again.
  if (
    withChips.length < 2 &&
    (prev.rebuyEndsAt == null || now < prev.rebuyEndsAt) &&
    prev.seats.some((s) => mayRebuy(prev, s.id) && canRebuy(s.id) && !prev.satOut?.includes(s.id))
  ) {
    const rebuyEndsAt = prev.rebuyEndsAt ?? now + ms(prev.config.rebuySeconds);
    return {
      ...prev,
      step: 'showdown',
      rebuyEndsAt,
      stepEndsAt: rebuyEndsAt,
      toAct: null,
      turnEndsAt: null,
    };
  }
  if (prev.handNo >= prev.config.handsPerSession || withChips.length < 2 || prev.stopAfterRound) {
    return {
      ...prev,
      seats: prev.seats.map((s) => ({
        ...s,
        stack: s.stack + s.total,
        bet: 0,
        total: 0,
        inHand: false,
        out: s.stack + s.total <= 0,
      })),
      step: 'done',
      stepEndsAt: null,
      rebuyEndsAt: null,
      toAct: null,
      turnStartedAt: null,
      turnEndsAt: null,
      done: true,
    };
  }
  const handNo = prev.handNo + 1;
  const level = blindsForHand(prev.config, handNo);
  let state: PokerState = {
    ...prev,
    handNo,
    blinds: { sb: level.sb, bb: level.bb },
    seats: prev.seats.map((s) => ({
      ...s,
      bet: 0,
      total: 0,
      hole: [],
      inHand: s.stack > 0 && awakeIds.has(s.id),
      folded: s.stack <= 0 || !awakeIds.has(s.id),
      allIn: false,
      acted: false,
      out: s.stack <= 0,
      lastAction: null,
    })),
    board: [],
    street: 'preflop',
    runout: false,
    lastHand: null,
    shown: [],
    preActions: {},
    toAct: null,
    turnStartedAt: null,
    turnEndsAt: null,
    rebuyEndsAt: null,
  };
  const button = nextSeat(state, prev.button, (s) => s.inHand);
  state = { ...state, button };

  // Shuffle on the host (crypto rng) and deal two cards each, starting left of the button.
  const deck = shuffleDeck(rng);
  const order: number[] = [];
  for (let i = 1, idx = button; i <= state.seats.length; i++) {
    idx = (button + i) % state.seats.length;
    if (state.seats[idx].inHand) order.push(idx);
  }
  const holes = new Map<number, Card[]>(order.map((i) => [i, []]));
  for (let r = 0; r < 2; r++) for (const i of order) holes.get(i)!.push(deck.shift()!);
  state = {
    ...state,
    deck,
    seats: state.seats.map((s, i) => (holes.has(i) ? { ...s, hole: holes.get(i)! } : s)),
  };

  const headsUp = order.length === 2;
  const sbSeat = headsUp ? button : nextSeat(state, button, (s) => s.inHand);
  const bbSeat = nextSeat(state, sbSeat, (s) => s.inHand);
  state = post(state, sbSeat, level.sb, 'sb');
  state = post(state, bbSeat, level.bb, 'bb');
  state = {
    ...state,
    sbSeat,
    bbSeat,
    currentBet: level.bb,
    minRaise: level.bb,
    step: 'dealing',
    stepEndsAt: now + ms(state.config.dealSeconds),
  };
  return bump(state, { type: 'hand' });
}

// --- betting --------------------------------------------------------------------------

/** Does this seat still have to act on this street? */
function needsAction(state: PokerState, seat: PokerSeat): boolean {
  if (!canAct(seat)) return false;
  if (seat.bet < state.currentBet) return true;
  const others = state.seats.filter((s) => s !== seat && canAct(s)).length;
  return !seat.acted && others > 0;
}

export interface LegalActions {
  canCheck: boolean;
  /** Chips needed to call (0 when checking is possible). */
  callAmount: number;
  canRaise: boolean;
  /** Raise-to totals for this street. */
  minRaiseTo: number;
  maxRaiseTo: number;
  /** Nobody bet yet on this street (a "bet" rather than a "raise"). */
  isOpening: boolean;
}

export function legalActions(state: PokerState, idx: number): LegalActions {
  const seat = state.seats[idx];
  const toCall = Math.max(0, state.currentBet - seat.bet);
  const callAmount = Math.min(toCall, seat.stack);
  const othersToFace = state.seats.filter((s, i) => i !== idx && canAct(s)).length;
  const maxRaiseTo = seat.bet + seat.stack;
  return {
    canCheck: toCall === 0,
    callAmount,
    canRaise: !seat.acted && seat.stack > toCall && othersToFace > 0,
    minRaiseTo: Math.min(state.currentBet + state.minRaise, maxRaiseTo),
    maxRaiseTo,
    isOpening: state.currentBet === 0,
  };
}

function setTurn(state: PokerState, idx: number, now: number): PokerState {
  return {
    ...state,
    step: 'betting',
    toAct: idx,
    turnStartedAt: now,
    turnEndsAt: now + ms(state.config.turnSeconds),
    stepEndsAt: null,
  };
}

/** First to act on the current street, or the street is already settled. */
function startBetting(state: PokerState, now: number): PokerState {
  const from = state.street === 'preflop' ? state.bbSeat : state.button;
  const first = nextSeat(state, from, (s) => needsAction(state, s));
  return first < 0 ? completeStreet(state, now) : setTurn(state, first, now);
}

function afterAction(state: PokerState, now: number): PokerState {
  const live = state.seats.filter(isLive);
  if (live.length === 1) return winByFold(state, now);
  const next = nextSeat(state, state.toAct ?? state.button, (s) => needsAction(state, s));
  return next < 0 ? completeStreet(state, now) : setTurn(state, next, now);
}

function completeStreet(state: PokerState, now: number): PokerState {
  const cleared: PokerState = {
    ...state,
    seats: state.seats.map((s) => ({
      ...s,
      bet: 0,
      acted: false,
      lastAction: s.lastAction === 'fold' || s.lastAction === 'allin' ? s.lastAction : null,
    })),
    currentBet: 0,
    minRaise: state.blinds.bb,
    toAct: null,
    turnStartedAt: null,
    turnEndsAt: null,
    preActions: {},
  };
  if (state.street === 'river') return showdown(cleared, now);
  const actors = cleared.seats.filter(canAct).length;
  if (actors <= 1) {
    // Everyone (or all but one) is all-in: cards face up, the rest is dealt slowly.
    return bump(
      {
        ...cleared,
        step: 'runout',
        runout: true,
        stepEndsAt: now + ms(state.config.runoutSeconds),
      },
      { type: 'runout' },
    );
  }
  return { ...cleared, step: 'between', stepEndsAt: now + ms(state.config.streetPauseSeconds) };
}

function dealNextStreet(state: PokerState): PokerState {
  const deck = [...state.deck];
  deck.shift(); // burn
  const next: Street =
    state.street === 'preflop' ? 'flop' : state.street === 'flop' ? 'turn' : 'river';
  const cards = deck.splice(0, next === 'flop' ? 3 : 1);
  return bump(
    { ...state, deck, board: [...state.board, ...cards], street: next },
    {
      type: 'street',
    },
  );
}

function evalSeat(state: PokerState, seat: PokerSeat): HandValue {
  return evaluateHand([...seat.hole, ...state.board]);
}

function payPots(
  state: PokerState,
  decide: (eligible: string[]) => { winners: string[]; handName: string | null },
): { state: PokerState; pots: PotResult[]; won: Record<string, number> } {
  const pots = buildPots(
    state.seats.map((s) => ({ id: s.id, total: s.total, folded: !isLive(s) })),
  );
  const order = orderFromButton(state);
  const won: Record<string, number> = {};
  const results: PotResult[] = pots.map((p) => {
    const { winners, handName } = decide(p.eligible);
    const shares = splitPot(p.amount, winners, order);
    for (const [id, n] of Object.entries(shares)) won[id] = (won[id] ?? 0) + n;
    return { amount: p.amount, eligible: p.eligible, winners, shares, handName };
  });
  let next: PokerState = {
    ...state,
    seats: state.seats.map((s) => ({ ...s, stack: s.stack + (won[s.id] ?? 0) })),
  };
  for (const id of Object.keys(won)) {
    const seat = state.seats.find((s) => s.id === id)!;
    if (won[id] > seat.total) next = addStat(next, id, 'handsWon');
  }
  return { state: next, pots: results, won };
}

function showdown(state: PokerState, now: number): PokerState {
  const live = state.seats.filter(isLive);
  const hands = new Map(live.map((s) => [s.id, evalSeat(state, s)]));
  const paid = payPots(state, (eligible) => {
    let best: HandValue | null = null;
    let winners: string[] = [];
    for (const id of eligible) {
      const h = hands.get(id)!;
      const c = best ? compareHands(h, best) : 1;
      if (c > 0) {
        best = h;
        winners = [id];
      } else if (c === 0) winners.push(id);
    }
    return { winners, handName: best?.name ?? null };
  });
  const lastHand: HandResult = {
    handNo: state.handNo,
    showdown: true,
    pots: paid.pots,
    won: paid.won,
    hands: Object.fromEntries(
      [...hands.entries()].map(([id, h]) => [
        id,
        { name: h.name, best: h.best, category: h.category },
      ]),
    ),
  };
  return bump(
    {
      ...paid.state,
      seats: paid.state.seats.map((s) => ({ ...s, bet: 0, total: 0 })),
      step: 'showdown',
      stepEndsAt: now + ms(state.config.showdownSeconds),
      toAct: null,
      lastHand,
    },
    { type: 'showdown' },
  );
}

function winByFold(state: PokerState, now: number): PokerState {
  const winner = state.seats.find(isLive)!;
  const paid = payPots(state, () => ({ winners: [winner.id], handName: null }));
  let next = paid.state;
  // A "bluff": took the pot holding nothing at all.
  if (evalSeat(state, winner).category === HandCategory.HighCard)
    next = addStat(next, winner.id, 'bluffs');
  const lastHand: HandResult = {
    handNo: state.handNo,
    showdown: false,
    pots: paid.pots,
    won: paid.won,
    hands: {},
  };
  return bump(
    {
      ...next,
      seats: next.seats.map((s) => ({ ...s, bet: 0, total: 0 })),
      step: 'showdown',
      stepEndsAt: now + ms(state.config.foldWinSeconds),
      toAct: null,
      turnStartedAt: null,
      turnEndsAt: null,
      lastHand,
    },
    { type: 'win', seatId: winner.id, amount: paid.won[winner.id] },
  );
}

/** Apply a betting action of the player to act (validated). */
function act(state: PokerState, idx: number, action: PokerAction, now: number): PokerState {
  const seat = state.seats[idx];
  const legal = legalActions(state, idx);
  let next = state;
  let label: ActionLabel;
  let amount = 0;

  const putIn = (to: number) => {
    const put = to - seat.bet;
    const stack = seat.stack - put;
    next = withSeat(next, idx, {
      stack,
      bet: to,
      total: seat.total + put,
      allIn: stack === 0,
      acted: true,
    });
    if (stack === 0) next = addStat(next, seat.id, 'allIns');
  };

  const type = action.type === 'call' && legal.canCheck ? 'check' : action.type;
  if (type === 'fold') {
    next = withSeat(next, idx, { folded: true, acted: true });
    if (state.street === 'preflop') next = addStat(next, seat.id, 'preflopFolds');
    label = 'fold';
  } else if (type === 'check') {
    if (!legal.canCheck) throw new PokerError('ILLEGAL');
    next = withSeat(next, idx, { acted: true });
    label = 'check';
  } else if (type === 'call') {
    putIn(seat.bet + legal.callAmount);
    amount = seat.bet + legal.callAmount;
    label = legal.callAmount === seat.stack ? 'allin' : 'call';
  } else if (type === 'raise' || type === 'allin') {
    const to = type === 'allin' ? legal.maxRaiseTo : Number((action as { amount: number }).amount);
    if (!Number.isInteger(to)) throw new PokerError('BAD_AMOUNT');
    if (to <= state.currentBet) {
      // "All-in" for no more than the call is just a call.
      if (to !== legal.maxRaiseTo) throw new PokerError('BAD_AMOUNT');
      return act(state, idx, { type: 'call' }, now);
    }
    if (!legal.canRaise) {
      // Nobody left to respond (or a short all-in did not reopen): "all-in" is a call.
      if (type === 'allin') return act(state, idx, { type: 'call' }, now);
      throw new PokerError('ILLEGAL');
    }
    if (to > legal.maxRaiseTo) throw new PokerError('BAD_AMOUNT');
    if (to < legal.minRaiseTo && to !== legal.maxRaiseTo) throw new PokerError('BAD_AMOUNT');
    const increment = to - state.currentBet;
    putIn(to);
    amount = to;
    if (increment >= state.minRaise) {
      // A full raise reopens the betting for everyone else.
      next = {
        ...next,
        minRaise: increment,
        seats: next.seats.map((s, i) => (i === idx || !canAct(s) ? s : { ...s, acted: false })),
      };
    }
    next = { ...next, currentBet: to };
    label = to === legal.maxRaiseTo ? 'allin' : legal.isOpening ? 'bet' : 'raise';
  } else {
    throw new PokerError('BAD_ACTION');
  }

  next = withSeat(next, idx, { lastAction: label });
  const preActions = { ...next.preActions };
  delete preActions[seat.id];
  next = bump({ ...next, preActions }, { type: 'action', seatId: seat.id, action: label, amount });
  return afterAction(next, now);
}

/** A phone action. Throws PokerError when it is not allowed right now. */
export function pokerAction(
  state: PokerState,
  playerId: string,
  action: PokerAction,
  now: number,
  wallet = 0,
): PokerState {
  const idx = seatIndex(state, playerId);
  if (idx < 0) throw new PokerError('NOT_SEATED');
  const seat = state.seats[idx];
  if (!action || typeof action !== 'object') throw new PokerError('BAD_ACTION');

  if (action.type === 'pre') {
    if (!isLive(seat) || seat.allIn) throw new PokerError('ILLEGAL');
    const preActions = { ...state.preActions };
    if (action.pre === 'check_fold' || action.pre === 'call_any') preActions[playerId] = action.pre;
    else delete preActions[playerId];
    return { ...state, preActions };
  }
  if (action.type === 'rebuy') return rebuy(state, idx, action.amount, wallet, now);
  if (action.type === 'sit_out') {
    if (!mayRebuy(state, playerId)) throw new PokerError('ILLEGAL');
    if (state.satOut?.includes(playerId)) return state;
    // Asks again at once whether anyone is left to wait for.
    return {
      ...state,
      satOut: [...(state.satOut ?? []), playerId],
      stepEndsAt: state.rebuyEndsAt ? now : state.stepEndsAt,
    };
  }
  if (action.type === 'show') {
    const lh = state.lastHand;
    if (state.step !== 'showdown' || !lh || lh.showdown || !(playerId in lh.won))
      throw new PokerError('ILLEGAL');
    if (state.shown.includes(playerId)) return state;
    return bump(
      { ...state, shown: [...state.shown, playerId] },
      { type: 'show', seatId: playerId },
    );
  }
  if (state.step !== 'betting' || state.toAct !== idx) throw new PokerError('NOT_YOUR_TURN');
  return act(state, idx, action, now);
}

/** Taken out by the host, and no longer in this hand: the seat is not on the table. */
export const isGone = (state: PokerState, seat: PokerSeat): boolean =>
  !!state.gone?.includes(seat.id) && !isLive(seat);

/**
 * Taken out by the host: they fold at once, are never dealt in or waited for again, and
 * take their stack home at the end. Whoever is all in has nothing left to decide, so that
 * hand is still played out for them.
 */
export function pokerLeave(state: PokerState, playerId: string, now: number): PokerState {
  const idx = seatIndex(state, playerId);
  if (idx < 0 || state.done || state.gone?.includes(playerId)) return state;
  const { [playerId]: _pre, ...preActions } = state.preActions;
  let next: PokerState = {
    ...state,
    preActions,
    gone: [...(state.gone ?? []), playerId],
    // The table was waiting for a rebuy: ask again who it waits for.
    stepEndsAt: state.rebuyEndsAt ? now : state.stepEndsAt,
  };
  if (state.step === 'showdown' || state.step === 'done') {
    return withSeat(next, idx, { folded: true });
  }
  if (!canAct(state.seats[idx])) return next;
  next = withSeat(next, idx, { folded: true, acted: true, lastAction: 'fold' });
  next = bump(next, { type: 'action', seatId: playerId, action: 'fold', amount: 0 });
  if (state.toAct === idx) return afterAction(next, now);
  return next.seats.filter(isLive).length === 1 ? winByFold(next, now) : next;
}

/** Time out / disconnected / pre-action: check if possible, otherwise fold (or call for "call any"). */
function autoAct(state: PokerState, idx: number, now: number): PokerState {
  const id = state.seats[idx].id;
  const pre = state.preActions[id];
  const legal = legalActions(state, idx);
  if (pre === 'call_any') return act(state, idx, { type: 'call' }, now);
  return act(state, idx, { type: legal.canCheck ? 'check' : 'fold' }, now);
}

export function tickPoker(
  state: PokerState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean,
  canRebuy: (playerId: string) => boolean = () => false,
): PokerState {
  if (state.done) return state;
  // "Exit the game" while waiting for a rebuy: nothing to wait for any more.
  if (state.rebuyEndsAt && state.stopAfterRound) return startHand(state, now, rng, isConnected);
  if (state.step === 'betting' && state.toAct !== null) {
    const seat = state.seats[state.toAct];
    const graceOver =
      state.turnStartedAt !== null &&
      now >= state.turnStartedAt + ms(state.config.disconnectedActSeconds);
    if (state.preActions[seat.id]) return autoAct(state, state.toAct, now);
    if (!isConnected(seat.id) && graceOver) return autoAct(state, state.toAct, now);
    if (state.turnEndsAt !== null && now >= state.turnEndsAt)
      return autoAct(state, state.toAct, now);
    return state;
  }
  if (state.stepEndsAt === null || now < state.stepEndsAt) return state;
  switch (state.step) {
    case 'dealing':
      return startBetting({ ...state, step: 'betting' }, now);
    case 'between':
      return startBetting(dealNextStreet(state), now);
    case 'runout': {
      if (state.street === 'river') return showdown(state, now);
      const dealt = dealNextStreet(state);
      return dealt.street === 'river'
        ? { ...dealt, stepEndsAt: now + ms(state.config.runoutSeconds) }
        : { ...dealt, stepEndsAt: now + ms(state.config.runoutSeconds) };
    }
    case 'showdown':
      return startHand(state, now, rng, isConnected, canRebuy);
    default:
      return state;
  }
}

/** Next deadline on the host clock (simulator / catch-up). */
export function pokerDeadline(state: PokerState): number | null {
  if (state.done) return null;
  if (state.step === 'betting' && state.toAct !== null) {
    if (state.preActions[state.seats[state.toAct].id]) return state.turnStartedAt;
    return state.turnEndsAt;
  }
  return state.stepEndsAt;
}

/** Final stacks (only meaningful once done: then no chips are in a pot). */
export function finalStacks(state: PokerState): Record<string, number> {
  return Object.fromEntries(state.seats.map((s) => [s.id, s.stack + s.total]));
}

/** Chips at the table (stacks + this hand's pot): constant for the whole session. */
export function tableChips(state: PokerState): number {
  return state.seats.reduce((a, s) => a + s.stack + s.total, 0);
}
