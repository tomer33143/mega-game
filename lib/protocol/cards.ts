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
  stage: 'intro' | 'turn' | 'reveal' | 'over';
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
  /** Stage 10: this player laid their last card; the player in turn may only call or pass. */
  lastCard: string | null;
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
  /** I may call "צ'יט!" now: my turn, on the play right before me (stage 10). */
  canCall: boolean;
}

// --- פרזידנט (stage 9) ----------------------------------------------------------------------

export type PresidentTitle = 'president' | 'vp' | 'citizen' | 'viceAsshole' | 'asshole';

/** One pair in the exchange: the top title takes from the bottom one, then gives back. */
export interface PresidentSwap {
  top: string;
  bottom: string;
  need: number;
  /** How many the top has taken so far. */
  got: number;
  /** panel: the top asks by value; veto: the bottom offers a card at a time. */
  mode: 'panel' | 'veto';
  /** A card is on offer (veto mode); its face only in the top's private view. */
  offered: boolean;
  vetoed: number;
  step: 'take' | 'give' | 'done';
  /** The last thing that happened, for the TV arrows. */
  event: { kind: 'take' | 'veto' | 'miss' | 'give' | 'offer'; at: number; cards?: string[] } | null;
}

export interface PresidentPlay {
  by: string;
  cards: string[];
  /** 3 … 16 (2 is 15, a joker 16); the power the group plays as. */
  power: number;
  cut: boolean;
  at: number;
}

export interface PublicPresidentState {
  stage: 'intro' | 'exchange' | 'threes' | 'turn' | 'roundEnd' | 'over';
  stageEndsAt: number | null;
  round: number;
  rounds: number;
  finalRound: boolean;
  multiplier: number;
  seats: Array<{
    id: string;
    cards: number;
    score: number;
    /** The title from the last round (null in round 1). */
    title: PresidentTitle | null;
    /** Finished this round: their place (0 = first), or null. */
    place: number | null;
    /** Finished with a 2: an automatic asshole. */
    twoOut: boolean;
    passed: boolean;
  }>;
  watchers: string[];
  /** The play on top of the pile (cards on the table are open). */
  top: PresidentPlay | null;
  /** Cards in the current trick. */
  pileCount: number;
  /** Cards of the top value in a row on the pile: the fourth one cuts. */
  sameCount: number;
  turn: string | null;
  turnEndsAt: number | null;
  last: (PresidentPlay & { kind: 'play' }) | { kind: 'pass'; by: string; at: number } | null;
  /**
   * The pile was cut: by a 2, a joker, four of one value (`by` leads again), everyone
   * passing, or `by` playing their last cards (the next player leads).
   */
  cut: { by: string; how: 'two' | 'joker' | 'quad' | 'pass' | 'out'; at: number } | null;
  /** Stage 10: the same value was played on top: `skipped` lost their turn. */
  skip: { by: string; skipped: string; at: number } | null;
  /** Finished with a 2 just now (the siren). */
  twoOutAt: { id: string; at: number } | null;
  /** The 3s each player threw at the start of the round. */
  threes: Record<string, string[]>;
  exchange: PresidentSwap[] | null;
  roundResult: {
    order: string[];
    titles: Record<string, PresidentTitle>;
    points: Record<string, number>;
    multiplier: number;
  } | null;
  finishOrder: string[];
  winner: string | null;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivatePresidentState {
  hand: string[];
  myTurn: boolean;
  /** Cards that can be part of a legal play now (the others are dimmed). */
  playable: string[];
  canPass: boolean;
  /**
   * The cards the president (or the vice) gave me this round. It stays after the exchange
   * (which ends with the last gift, and a 3 is thrown at once), so the phone can show them.
   */
  gift?: { from: string; cards: string[]; at: number } | null;
  swap: {
    role: 'top' | 'bottom';
    other: string;
    need: number;
    step: PresidentSwap['step'];
    mode: PresidentSwap['mode'];
    /** Top: the cards taken so far; bottom: the cards taken from me. */
    got: string[];
    /** Top: the card on offer; bottom: the card I offered. */
    offer: string | null;
    /** Bottom: the cards the top vetoed (may not be offered again). */
    vetoed: string[];
    /** Top, panel: the last value asked and whether it was there. */
    ask: { power: number; ok: boolean; at: number } | null;
    /** Bottom: the cards the top gave me. */
    received: string[];
  } | null;
}
