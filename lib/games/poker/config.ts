/**
 * Poker tunables (stage 3). Every number of the poker session lives here.
 * Buy-in limits are shared by all pure games: BUY_IN_MIN / BUY_IN_MAX in
 * lib/economy/config.ts.
 */
export interface BlindLevel {
  /** First hand (1-based) of this level. */
  fromHand: number;
  sb: number;
  bb: number;
}

export interface PokerConfig {
  /** Fixed session length, so a poker game never eats the evening. */
  handsPerSession: number;
  blindLevels: BlindLevel[];
  minSeats: number;
  maxSeats: number;
  /** Time to act. At the end: check if possible, otherwise fold. */
  turnSeconds: number;
  /** A disconnected player's turn is played (check/fold) after this short pause. */
  disconnectedActSeconds: number;
  /** Shuffle + deal animation before the first action of a hand. */
  dealSeconds: number;
  /** Pause between betting rounds (dealer burns and turns cards). */
  streetPauseSeconds: number;
  /** All-in run-out: pause before each remaining street, for the drama. */
  runoutSeconds: number;
  /** Showdown result on screen. */
  showdownSeconds: number;
  /** Too few players have chips: how long the table waits for someone to buy in again. */
  rebuySeconds: number;
  /** Everyone folded: the winner may show their cards meanwhile. */
  foldWinSeconds: number;
}

export const DEFAULT_POKER_CONFIG: PokerConfig = {
  handsPerSession: 10,
  blindLevels: [
    { fromHand: 1, sb: 5, bb: 10 },
    { fromHand: 4, sb: 10, bb: 20 },
    { fromHand: 7, sb: 20, bb: 40 },
  ],
  minSeats: 2,
  maxSeats: 10,
  turnSeconds: 25,
  disconnectedActSeconds: 1.5,
  dealSeconds: 3.5,
  streetPauseSeconds: 1.6,
  runoutSeconds: 2.8,
  showdownSeconds: 7,
  rebuySeconds: 20,
  foldWinSeconds: 4.5,
};

export function blindsForHand(config: PokerConfig, handNo: number): BlindLevel {
  let level = config.blindLevels[0];
  for (const l of config.blindLevels) if (handNo >= l.fromHand) level = l;
  return level;
}
