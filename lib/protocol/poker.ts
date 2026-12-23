/**
 * Poker wire types (stage 3, M3). The public table goes to everyone inside
 * EVENING_STATE.game.view; hole cards only ever travel on the player's private
 * channel (GAME_PRIVATE). An automated test (lib/games/poker/module.test.ts)
 * checks that no hidden card ever appears in the public view.
 */
export type PokerCard = string;

export type PokerActionLabel = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'sb' | 'bb';

export interface PublicPokerSeat {
  id: string;
  stack: number;
  /** Put in on this street. */
  bet: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Busted: watches the rest of the session. */
  out: boolean;
  lastAction: PokerActionLabel | null;
  /** Holds two face-down cards. */
  hasCards: boolean;
  /** Face-up cards: only at the showdown, in an all-in run-out, or when the winner shows. */
  cards: PokerCard[] | null;
  /** Name of the shown hand ("זוג מלכים"). */
  handName: string | null;
}

export interface PublicPokerPot {
  amount: number;
  eligible: string[];
  winners: string[];
  shares: Record<string, number>;
  handName: string | null;
}

export interface PublicPokerState {
  handNo: number;
  handsTotal: number;
  blinds: { sb: number; bb: number };
  /** Next hand raises the blinds (shown as a warning). */
  nextBlinds: { sb: number; bb: number } | null;
  dealer: 'male' | 'female';
  seats: PublicPokerSeat[];
  buttonId: string | null;
  sbId: string | null;
  bbId: string | null;
  step: 'dealing' | 'betting' | 'between' | 'runout' | 'showdown' | 'done';
  street: 'preflop' | 'flop' | 'turn' | 'river';
  board: PokerCard[];
  /** All chips in the middle, current street bets included. */
  pot: number;
  /** Chips already collected into the pot (previous streets). */
  collected: number;
  currentBet: number;
  toActId: string | null;
  turnRemainingMs: number | null;
  turnSeconds: number;
  /** All-in run-out: the slow-motion drama. */
  runout: boolean;
  lastHand: {
    handNo: number;
    showdown: boolean;
    pots: PublicPokerPot[];
    won: Record<string, number>;
  } | null;
  event: {
    seq: number;
    type: 'hand' | 'action' | 'street' | 'runout' | 'showdown' | 'win' | 'show';
    seatId?: string;
    action?: PokerActionLabel;
    amount?: number;
  };
  done: boolean;
  /** No hand can be dealt until one of these buys in again; null = not waiting. */
  waitingRebuy?: string[] | null;
}

export interface PrivatePokerState {
  /** My two hole cards (empty if not dealt this hand). */
  hole: PokerCard[];
  /** Best hand with the board so far ("זוג מלכים"). */
  handName: string | null;
  myTurn: boolean;
  turnRemainingMs: number | null;
  /** Legal moves, only on my turn. Raise amounts are "raise to" totals for the street. */
  legal: {
    canCheck: boolean;
    callAmount: number;
    canRaise: boolean;
    minRaiseTo: number;
    maxRaiseTo: number;
    isOpening: boolean;
    /** My bet already on this street (raise sizes count from it). */
    myBet: number;
    pot: number;
  } | null;
  pre: 'check_fold' | 'call_any' | null;
  /** Won without a showdown: may turn the cards up. */
  canShow: boolean;
  stack: number;
  inHand: boolean;
  folded: boolean;
  out: boolean;
  /** Out of chips and another hand is coming: may bring more from the wallet. */
  rebuy?: 'offer' | 'declined' | null;
}
