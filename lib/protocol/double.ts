/** Stage 19, "סמל כפול": what the TV and the phones see. */
export type DoubleDeck = 'full' | 'short';

export interface PublicDoubleState {
  /** count: 3-2-1, the middle card still closed; taken: it flies to whoever took it. */
  stage: 'setup' | 'count' | 'play' | 'taken' | 'over';
  stageEndsAt: number;
  playerIds: string[];
  deck: DoubleDeck;
  /** The order of the deck's plane; card n is `cardSymbols(order, n)` into `symbols`. */
  order: number;
  symbols: string[];
  /** The card of every player. During `taken` the taker still holds the old one. */
  hands: Record<string, number>;
  /** The card in the middle, only from the moment it opens. */
  center: number | null;
  /** Counts the middle cards; every touch says which one it was for. */
  round: number;
  openAt: number;
  /** Cards still to come after this one. */
  left: number;
  scores: Record<string, number>;
  /** Host time until which a phone is locked after a wrong symbol. */
  locked: Record<string, number>;
  /** The last card: who took it (null: nobody found it) and by which symbol. */
  last: { round: number; by: string | null; symbol: string | null } | null;
  /** Only these play now: they finished with the same points. */
  tiebreak: string[] | null;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivateDoubleState {
  lockedUntil: number | null;
  /** My right touch on this card has arrived. */
  found: boolean;
}

/** `t`: the moment of the touch on the TV's clock, or null when the phone does not know it. */
export type DoubleAction = { type: 'tap'; round: number; symbol: string; t: number | null };
