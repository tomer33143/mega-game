import {
  BLACKJACK_BET_SECONDS,
  BLACKJACK_DEAL_PER_CARD_SECONDS,
  BLACKJACK_DEAL_SECONDS,
  BLACKJACK_DEALER_CARD_SECONDS,
  BLACKJACK_BUST_PAUSE_SECONDS,
  BLACKJACK_DEALER_PAUSE_SECONDS,
  BLACKJACK_DECISION_SECONDS,
  BLACKJACK_DECKS,
  BLACKJACK_HANDS,
  BLACKJACK_HOLE_REVEAL_SECONDS,
  BLACKJACK_RESHUFFLE_AT,
  BLACKJACK_SETTLE_SECONDS,
} from '@/lib/economy/config';
import type {
  BlackjackResult,
  BlackjackStage,
  PrivateBlackjackState,
  PublicBlackjackState,
} from '@/lib/protocol/blackjack';
import {
  betEffect,
  checkHouseBet,
  HouseGameError,
  HouseLimits,
  roundLimits,
  settleEffect,
  withEffects,
} from '../house';
import { GameModule, GameTickContext, HouseEffect } from '../types';
import { drop, without } from '@/lib/games/leave';
import {
  Card,
  dealerHits,
  dealerPeeks,
  handReturn,
  handTotal,
  isBlackjack,
  isBust,
  legalMoves,
  newShoe,
} from './rules';

/**
 * Blackjack (stage 4, against the house): eight hands. Everyone bets at once
 * (15 s), gets two cards, and plays their own hand(s) against the dealer at the
 * same time, 15 s per decision (a timeout stands). Then the hole card turns,
 * the dealer draws to 17, and every hand is paid.
 */
export interface BjHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  done: boolean;
  /** Came from a split (a two-card 21 is then not a blackjack). */
  split: boolean;
  result: BlackjackResult | null;
  returned: number | null;
}

export interface BjSeat {
  hands: BjHand[];
  active: number;
  deadline: number;
}

export interface BlackjackState {
  kind: 'blackjack';
  playerIds: string[];
  /** Stage 4.5: the host asked to leave; the game ends after this round. */
  stopAfterRound?: boolean;
  hand: number;
  hands: number;
  stage: BlackjackStage;
  stageStartedAt: number;
  stageEndsAt: number;
  /** Secret: the cards still to come. */
  shoe: Card[];
  shoeSize: number;
  limits: Record<string, HouseLimits>;
  bets: Record<string, number>;
  skipped: string[];
  seats: Record<string, BjSeat>;
  dealer: Card[];
  holeHidden: boolean;
  /** Stage 8: the hole card turns only at this time (after the last player went bust). */
  holeAt?: number | null;
  results: Record<string, { staked: number; returned: number }>;
  /** Stage 8 stats. */
  naturals: Record<string, number>;
  bestWin: Record<string, number>;
  finished: boolean;
  effects?: HouseEffect[];
}

const sec = (s: number) => Math.round(s * 1000);
const roundId = (s: BlackjackState) => `r${s.hand}`;

function draw(s: BlackjackState): [Card, BlackjackState] {
  const [card, ...rest] = s.shoe;
  return [card, { ...s, shoe: rest }];
}

function openHand(
  s: BlackjackState,
  hand: number,
  now: number,
  rng: () => number,
  wallets?: Readonly<Record<string, number>>,
): BlackjackState {
  const reshuffle = s.shoe.length < s.shoeSize * BLACKJACK_RESHUFFLE_AT;
  return {
    ...s,
    hand,
    stage: 'betting',
    stageStartedAt: now,
    stageEndsAt: now + sec(BLACKJACK_BET_SECONDS),
    shoe: reshuffle ? newShoe(rng) : s.shoe,
    limits: roundLimits(s.playerIds, wallets),
    bets: {},
    skipped: [],
    seats: {},
    dealer: [],
    holeHidden: true,
    results: {},
  };
}

export function startBlackjack(
  playerIds: string[],
  now: number,
  rng: () => number,
  wallets?: Readonly<Record<string, number>>,
): BlackjackState {
  const shoe = newShoe(rng);
  return openHand(
    {
      kind: 'blackjack',
      playerIds: [...playerIds],
      hand: 0,
      hands: BLACKJACK_HANDS,
      stage: 'betting',
      stageStartedAt: now,
      stageEndsAt: now,
      shoe,
      shoeSize: BLACKJACK_DECKS * 52,
      limits: {},
      bets: {},
      skipped: [],
      seats: {},
      dealer: [],
      holeHidden: true,
      results: {},
      naturals: {},
      bestWin: {},
      finished: false,
    },
    1,
    now,
    rng,
    wallets,
  );
}

const seatOrder = (s: BlackjackState) => s.playerIds.filter((id) => s.bets[id] > 0);

function deal(s: BlackjackState, now: number): BlackjackState {
  const order = seatOrder(s);
  if (order.length === 0) return settle({ ...s, dealer: [] }, now);
  let cur = s;
  const cards: Record<string, Card[]> = Object.fromEntries(order.map((id) => [id, []]));
  const dealer: Card[] = [];
  // Two rounds, one card at a time, dealer last (up card, then the hole card).
  for (let r = 0; r < 2; r++) {
    for (const id of order) {
      let c: Card;
      [c, cur] = draw(cur);
      cards[id].push(c);
    }
    let d: Card;
    [d, cur] = draw(cur);
    dealer.push(d);
  }
  const seats: Record<string, BjSeat> = {};
  for (const id of order) {
    const natural = isBlackjack(cards[id]);
    seats[id] = {
      hands: [
        {
          cards: cards[id],
          bet: s.bets[id],
          doubled: false,
          done: natural,
          split: false,
          result: null,
          returned: null,
        },
      ],
      active: 0,
      deadline: 0,
    };
  }
  const n = order.length * 2 + 2;
  return {
    ...cur,
    stage: 'dealing',
    stageStartedAt: now,
    stageEndsAt: now + sec(BLACKJACK_DEAL_SECONDS + n * BLACKJACK_DEAL_PER_CARD_SECONDS),
    seats,
    dealer,
    holeHidden: true,
  };
}

const seatDone = (seat: BjSeat) => seat.hands.every((h) => h.done);

function startPlaying(s: BlackjackState, now: number): BlackjackState {
  // The dealer peeks: a dealer blackjack ends the hand at once.
  if (dealerPeeks(s.dealer[0]) && isBlackjack(s.dealer)) return revealDealer(s, now);
  const seats: Record<string, BjSeat> = {};
  for (const [id, seat] of Object.entries(s.seats))
    seats[id] = { ...seat, deadline: now + sec(BLACKJACK_DECISION_SECONDS) };
  const next = { ...s, seats, stage: 'playing' as const, stageStartedAt: now, stageEndsAt: now };
  return Object.values(seats).every(seatDone) ? revealDealer(next, now) : next;
}

function revealDealer(s: BlackjackState, now: number, afterBust = false): BlackjackState {
  // After a bust the table waits a little longer with the hole card down.
  const holeAt = afterBust ? now + sec(BLACKJACK_BUST_PAUSE_SECONDS) : null;
  return {
    ...s,
    stage: 'dealer',
    holeHidden: afterBust,
    holeAt,
    stageStartedAt: now,
    stageEndsAt:
      (holeAt ?? now) + sec(BLACKJACK_DEALER_PAUSE_SECONDS + BLACKJACK_HOLE_REVEAL_SECONDS),
  };
}

/** Is any hand still waiting on the dealer's total? */
const liveHands = (s: BlackjackState) =>
  Object.values(s.seats).some((seat) =>
    seat.hands.some((h) => !isBust(h.cards) && !(isBlackjack(h.cards) && !h.split)),
  );

function dealerStep(
  s: BlackjackState,
  now: number,
  winRoom?: Readonly<Record<string, number>>,
): BlackjackState {
  if (!isBlackjack(s.dealer) && liveHands(s) && dealerHits(s.dealer)) {
    const [c, cur] = draw(s);
    return {
      ...cur,
      dealer: [...s.dealer, c],
      stageStartedAt: now,
      stageEndsAt: now + sec(BLACKJACK_DEALER_CARD_SECONDS),
    };
  }
  return settle(s, now, winRoom);
}

function settle(
  s: BlackjackState,
  now: number,
  winRoom?: Readonly<Record<string, number>>,
): BlackjackState {
  const seats: Record<string, BjSeat> = {};
  const results: BlackjackState['results'] = {};
  const naturals = { ...s.naturals };
  const bestWin = { ...s.bestWin };
  const effects: HouseEffect[] = [];
  for (const [id, seat] of Object.entries(s.seats)) {
    let staked = 0;
    let returned = 0;
    const hands = seat.hands.map((h) => {
      const natural = isBlackjack(h.cards) && !h.split;
      const r = handReturn(h.cards, h.bet, s.dealer, natural);
      staked += h.bet;
      returned += r.returned;
      if (r.result === 'blackjack') naturals[id] = (naturals[id] ?? 0) + 1;
      return { ...h, done: true, result: r.result, returned: r.returned };
    });
    seats[id] = { ...seat, hands };
    returned = Math.min(returned, winRoom?.[id] ?? Infinity);
    results[id] = { staked, returned };
    bestWin[id] = Math.max(bestWin[id] ?? 0, returned - staked);
    effects.push(settleEffect(roundId(s), id, returned, { hand: s.hand }));
  }
  return withEffects(
    {
      ...s,
      seats,
      results,
      naturals,
      bestWin,
      holeHidden: false,
      stage: 'settle',
      stageStartedAt: now,
      stageEndsAt: now + sec(Object.keys(seats).length ? BLACKJACK_SETTLE_SECONDS : 1.5),
    },
    ...effects,
  );
}

const everyoneBet = (s: BlackjackState, isConnected: (id: string) => boolean) => {
  const can = Object.keys(s.limits).filter(isConnected);
  return can.length > 0 && can.every((id) => id in s.bets || s.skipped.includes(id));
};

function advance(s: BlackjackState, ctx: GameTickContext): BlackjackState {
  const { now } = ctx;
  switch (s.stage) {
    case 'betting':
      return now >= s.stageEndsAt || everyoneBet(s, ctx.isConnected) ? deal(s, now) : s;
    case 'dealing':
      return now >= s.stageEndsAt ? startPlaying(s, now) : s;
    case 'playing': {
      // Timeouts stand; so does a player whose phone fell asleep (stage 6.5: no waiting).
      let changed = false;
      const seats = { ...s.seats };
      for (const [id, seat] of Object.entries(seats)) {
        if (seatDone(seat) || (now < seat.deadline && ctx.isConnected(id))) continue;
        seats[id] = standActive(seat, now);
        changed = true;
      }
      if (!changed) return s;
      const next = { ...s, seats };
      return Object.values(seats).every(seatDone) ? revealDealer(next, now) : next;
    }
    case 'dealer':
      if (s.holeHidden && s.holeAt && now >= s.holeAt)
        return { ...s, holeHidden: false, holeAt: null };
      return now >= s.stageEndsAt ? dealerStep(s, now, ctx.winRoom) : s;
    case 'settle':
      if (now < s.stageEndsAt) return s;
      if (s.hand >= s.hands || s.stopAfterRound) return { ...s, finished: true };
      return openHand(s, s.hand + 1, now, ctx.rng, ctx.wallets);
  }
}

/** Finishes the active hand and moves to the next one of the seat (after a split). */
function nextHand(seat: BjSeat, hands: BjHand[], now: number): BjSeat {
  let active = seat.active;
  while (active < hands.length && hands[active].done) active++;
  return {
    hands,
    active: Math.min(active, hands.length - 1),
    deadline: now + sec(BLACKJACK_DECISION_SECONDS),
  };
}

function standActive(seat: BjSeat, now: number): BjSeat {
  const hands = seat.hands.map((h, i) => (i === seat.active ? { ...h, done: true } : h));
  return nextHand(seat, hands, now);
}

function legal(s: BlackjackState, playerId: string, wallet: number) {
  const seat = s.seats[playerId];
  const h = seat && !seatDone(seat) ? seat.hands[seat.active] : null;
  const m = h
    ? legalMoves(h, seat.hands.length, h.split, wallet)
    : { hit: false, double: false, split: false };
  return { seat, h, canHit: m.hit, canDouble: m.double, canSplit: m.split };
}

export const blackjackModule: GameModule<
  BlackjackState,
  PublicBlackjackState,
  PrivateBlackjackState
> = {
  id: 'blackjack',
  kind: 'house',
  minPlayers: 1,
  maxPlayers: 12,
  start: ({ playerIds, now, rng, wallets }) => startBlackjack(playerIds, now, rng, wallets),
  onAction: (s, playerId, action, ctx) => {
    const a = action as { type?: string; amount?: number; hand?: number };
    if (s.finished) throw new HouseGameError('WRONG_STEP');
    if (a?.hand !== undefined && a.hand !== s.hand) throw new HouseGameError('WRONG_STEP');
    const wallet = ctx.wallets?.[playerId] ?? 0;

    if (a?.type === 'bet' || a?.type === 'skip') {
      if (s.stage !== 'betting') throw new HouseGameError('WRONG_STEP');
      if (playerId in s.bets || s.skipped.includes(playerId))
        throw new HouseGameError('ALREADY_BET');
      let next: BlackjackState;
      if (a.type === 'skip') {
        if (!s.limits[playerId]) throw new HouseGameError('NO_CHIPS');
        next = { ...s, skipped: [...s.skipped, playerId] };
      } else {
        const amount = Number(a.amount);
        checkHouseBet(s.limits[playerId], wallet, amount, amount);
        next = withEffects(
          { ...s, bets: { ...s.bets, [playerId]: amount } },
          betEffect(roundId(s), playerId, amount, { hand: s.hand }),
        );
      }
      return everyoneBet(next, ctx.isConnected) ? deal(next, ctx.now) : next;
    }

    if (s.stage !== 'playing') throw new HouseGameError('WRONG_STEP');
    const { seat, h, canHit, canDouble, canSplit } = legal(s, playerId, wallet);
    if (!seat || !h) throw new HouseGameError('NOT_PLAYING');
    let cur = s;
    let newSeat: BjSeat;
    const hands = [...seat.hands];
    const extra: HouseEffect[] = [];
    switch (a?.type) {
      case 'hit': {
        if (!canHit) throw new HouseGameError('BAD_ACTION');
        let c: Card;
        [c, cur] = draw(cur);
        const cards = [...h.cards, c];
        const t = handTotal(cards).total;
        hands[seat.active] = { ...h, cards, done: t >= 21 };
        newSeat = nextHand(seat, hands, ctx.now);
        break;
      }
      case 'stand':
        newSeat = standActive(seat, ctx.now);
        break;
      case 'double': {
        if (!canDouble) throw new HouseGameError('INSUFFICIENT_FUNDS');
        let c: Card;
        [c, cur] = draw(cur);
        hands[seat.active] = {
          ...h,
          cards: [...h.cards, c],
          bet: h.bet * 2,
          doubled: true,
          done: true,
        };
        extra.push(betEffect(roundId(s), playerId, h.bet, { hand: s.hand, double: true }));
        newSeat = nextHand(seat, hands, ctx.now);
        break;
      }
      case 'split': {
        if (!canSplit) throw new HouseGameError('BAD_ACTION');
        let c1: Card;
        let c2: Card;
        [c1, cur] = draw(cur);
        [c2, cur] = draw(cur);
        const aces = h.cards[0][0] === 'A';
        const mk = (first: Card, second: Card): BjHand => {
          const cards = [first, second];
          return {
            cards,
            bet: h.bet,
            doubled: false,
            split: true,
            // Split aces take one card each; a 21 stands.
            done: aces || handTotal(cards).total === 21,
            result: null,
            returned: null,
          };
        };
        const split = [mk(h.cards[0], c1), mk(h.cards[1], c2)];
        extra.push(betEffect(roundId(s), playerId, h.bet, { hand: s.hand, split: true }));
        newSeat = nextHand({ ...seat, active: 0 }, split, ctx.now);
        break;
      }
      default:
        throw new HouseGameError('BAD_ACTION');
    }
    let next = withEffects({ ...cur, seats: { ...cur.seats, [playerId]: newSeat } }, ...extra);
    if (Object.values(next.seats).every(seatDone)) {
      // The last move went over 21: give the table a moment before the dealer.
      const busted =
        (a.type === 'hit' || a.type === 'double') &&
        newSeat.hands.some((h) => handTotal(h.cards).total > 21);
      next = revealDealer(next, ctx.now, busted);
    }
    return next;
  },
  onTick: (s, ctx) => {
    let cur = s;
    for (let i = 0; i < 20 && !cur.finished; i++) {
      const next = advance(cur, ctx);
      if (next === cur) break;
      cur = next;
      if ((cur.effects?.length ?? 0) > 0) break; // let the evening move the chips first
    }
    return cur;
  },
  /** Taken out by the host: the cards go, and what they put on this hand goes back. */
  leave: (s, id, { now }) => {
    if (s.finished || !s.playerIds.includes(id)) return s;
    const playerIds = drop(s.playerIds, id);
    const staked =
      s.stage === 'settle'
        ? 0
        : (s.seats[id]?.hands.reduce((sum, h) => sum + h.bet, 0) ?? s.bets[id] ?? 0);
    let next: BlackjackState = {
      ...s,
      playerIds,
      limits: without(s.limits, id),
      bets: without(s.bets, id),
      skipped: drop(s.skipped, id),
      seats: without(s.seats, id),
      results: without(s.results, id),
      finished: playerIds.length === 0,
    };
    if (!next.finished && s.stage === 'playing' && Object.values(next.seats).every(seatDone))
      next = revealDealer(next, now);
    return staked > 0
      ? withEffects(next, settleEffect(roundId(s), id, staked, { hand: s.hand, left: true }))
      : next;
  },
  isDone: (s) => s.finished && (s.effects?.length ?? 0) === 0,
  outcome: (s) => {
    const stats: Record<string, Record<string, number>> = {};
    for (const id of s.playerIds) {
      if (s.bestWin[id] === undefined) continue;
      stats[id] = { blackjackBestWin: s.bestWin[id], blackjackNaturals: s.naturals[id] ?? 0 };
    }
    return { kind: 'house', stats };
  },
  nextDeadline: (s) => {
    if (s.finished) return null;
    if (s.stage === 'dealer' && s.holeHidden && s.holeAt) return s.holeAt;
    if (s.stage !== 'playing') return s.stageEndsAt;
    const open = Object.values(s.seats).filter((seat) => !seatDone(seat));
    return open.length ? Math.min(...open.map((seat) => seat.deadline)) : s.stageEndsAt;
  },
  publicView: (s, now) => {
    const dealer = s.dealer.map((c, i) => (i === 1 && s.holeHidden ? null : c));
    const shown = dealer.filter((c): c is string => c !== null);
    return {
      hand: s.hand,
      hands: s.hands,
      stage: s.stage,
      remainingMs: s.stage === 'playing' ? null : Math.max(0, s.stageEndsAt - now),
      stageDurationMs: s.stage === 'playing' ? null : s.stageEndsAt - s.stageStartedAt,
      decisionSeconds: BLACKJACK_DECISION_SECONDS,
      dealer,
      dealerTotal: shown.length ? handTotal(shown).total : null,
      dealerBlackjack: !s.holeHidden && isBlackjack(s.dealer),
      eligible: Object.keys(s.limits),
      bets: { ...s.bets },
      skipped: [...s.skipped],
      seats: Object.fromEntries(
        Object.entries(s.seats).map(([id, seat]) => [
          id,
          {
            hands: seat.hands.map((h) => {
              const t = handTotal(h.cards);
              return {
                cards: [...h.cards],
                bet: h.bet,
                total: t.total,
                soft: t.soft && t.total < 21,
                doubled: h.doubled,
                done: h.done,
                natural: isBlackjack(h.cards) && !h.split,
                result: h.result,
                returned: h.returned,
              };
            }),
            active: seat.active,
            decisionMs:
              s.stage === 'playing' && !seatDone(seat) ? Math.max(0, seat.deadline - now) : null,
          },
        ]),
      ),
      results: s.stage === 'settle' ? { ...s.results } : {},
      shoeLeft: s.shoe.length / s.shoeSize,
    };
  },
  // Before the deal: leave now (bets go back). Once cards are out the hand is
  // played and paid as usual, then the game ends.
  requestStop: (s) =>
    s.stage === 'betting' ? { ...s, finished: true } : { ...s, stopAfterRound: true },
  privateView: (s, playerId) => ({
    hand: s.hand,
    stage: s.stage,
    bet: s.bets[playerId] ?? null,
    min: s.limits[playerId]?.min ?? 0,
    max: s.limits[playerId]?.max ?? 0,
  }),
};
