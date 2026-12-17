/**
 * Stage 8: the public and private views of the card games (יניב, מלכה שחורה, צ'יט).
 * Cards are strings (`lib/games/cards/deck.ts`). No hidden card is ever in a public
 * view: hands are counts until a reveal.
 */

// --- יניב -------------------------------------------------------------------------------

export interface YanivGroup {
  /** In table order (a run low to high). */
  cards: string[];
  kind: 'single' | 'set' | 'run';
  by: string | null;
}

export interface YanivReveal {
  caller: string;
  hands: Record<string, string[]>;
  values: Record<string, number>;
  /** Players with as little as the caller or less (the caller pays the penalty). */
  assaf: string[];
  /** Points added this round. */
  added: Record<string, number>;
  before: Record<string, number>;
  after: Record<string, number>;
  /** Exactly 50 → 0, exactly 100 → 50. */
  resets: Record<string, 'fifty' | 'hundred'>;
  out: string[];
  at: number;
}

export interface PublicYanivState {
  stage: 'intro' | 'turn' | 'reveal' | 'over';
  stageEndsAt: number | null;
  round: number;
  seats: Array<{ id: string; cards: number; score: number; out: boolean }>;
  watchers: string[];
  /** The group on top of the discard pile: its first and last cards may be taken. */
  top: YanivGroup | null;
  stock: number;
  discarded: number;
  turn: string | null;
  turnEndsAt: number | null;
  /** The last move, for the TV: what was thrown and where the card came from. */
  last: {
    by: string;
    cards: string[];
    kind: YanivGroup['kind'];
    took: string | null;
    at: number;
  } | null;
  /** A slam-down is open for this player (the drawn card stays secret until it lands). */
  slam: { by: string; until: number } | null;
  lastSlam: { by: string; card: string; at: number } | null;
  reveal: YanivReveal | null;
  outOrder: string[];
  winner: string | null;
  callMax: number;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivateYanivState {
  hand: string[] | null;
  value: number;
  myTurn: boolean;
  canYaniv: boolean;
  /** The card I may slam right now. */
  slamCard: string | null;
}

// --- מלכה שחורה -------------------------------------------------------------------------

export interface PublicQueenState {
  stage: 'intro' | 'offer' | 'take' | 'pass' | 'over';
  stageEndsAt: number | null;
  seats: Array<{ id: string; cards: number }>;
  watchers: string[];
  /** Who passes, to whom. */
  from: string | null;
  to: string | null;
  /** Cards offered so far (1–3), face down. */
  offered: number;
  /** The receiver asked for the third card: they must take it. */
  forced: boolean;
  /** The last pass, for the arrow and the card flight (which offer was taken). */
  lastPass: { from: string; to: string; pick: number; offered: number; at: number } | null;
  /** The end: every hand open, who has the quad, who holds the queen. */
  result: { winner: string; loser: string; hands: Record<string, string[]>; at: number } | null;
  passes: number;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivateQueenState {
  hand: string[] | null;
  /** I pass: the cards I offered, in order (#1, #2, #3). */
  myOffer: string[] | null;
  /** I pass and must choose the next card to offer. */
  mustOffer: boolean;
  /** I receive: I may take one of the offered cards or ask for another. */
  mayTake: boolean;
  /** The card I just got (to light it up in my hand). */
  received: string | null;
}

// --- צ'יט --------------------------------------------------------------------------------

export interface CheatPlay {
  by: string;
  count: number;
  /** The declared rank, 1 (A) … 13 (K). */
  rank: number;
  at: number;
}

export interface CheatCall {
  by: string;
  /** Whose play was checked. */
  target: string;
  /** The checked cards, face up. */
  cards: string[];
  rank: number;
  lied: boolean;
  /** Who takes the whole pile. */
  taker: string;
  pile: number;
  at: number;
}

export interface PublicCheatState {
  stage: 'intro' | 'turn' | 'window' | 'reveal' | 'over';
  stageEndsAt: number | null;
  seats: Array<{ id: string; cards: number; done: boolean }>;
  watchers: string[];
  turn: string | null;
  turnEndsAt: number | null;
  pile: number;
  stock: number;
  /** The plays on the current pile, newest last (counts and declared ranks only). */
  plays: CheatPlay[];
  /** Declared rank now on top (null: a fresh pile, any rank). */
  current: number | null;
  /** Ranks the player in turn may declare. */
  allowed: number[];
  call: CheatCall | null;
  /** Someone drew from the stock (for the TV). */
  lastDraw: { by: string; at: number } | null;
  finishers: string[];
  winner: string | null;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivateCheatState {
  hand: string[] | null;
  myTurn: boolean;
  /** I may call "צ'יט!" now (someone else's play is open). */
  canCall: boolean;
}
