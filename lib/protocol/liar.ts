/** Stage 7, "שקרן!" (liar's dice): what the TV and the phones see. */

export interface LiarBid {
  by: string;
  count: number;
  /** 1–6. In a normal round 1 is the joker. */
  face: number;
}

export interface PublicLiarSeat {
  id: string;
  /** How many dice under the cup (never which). */
  dice: number;
  out: boolean;
}

export interface LiarReveal {
  kind: 'dudo' | 'calza';
  /** Who pressed "צ'יט!" / "בול!". */
  by: string;
  bid: LiarBid;
  /** Every cup, opened (only once someone called). */
  dice: Record<string, number[]>;
  /** How many dice count for the bid (with jokers in a normal round). */
  actual: number;
  /** Jokers counted (normal round, bid not on 1). */
  jokers: boolean;
  /** Who loses a die, or null when "בול!" was right. */
  loser: string | null;
  /** "בול!" right: who gets a die back. */
  gainer: string | null;
  at: number;
}

export interface PublicLiarState {
  stage: 'intro' | 'roll' | 'bidding' | 'reveal' | 'over';
  stageEndsAt: number | null;
  round: number;
  seats: PublicLiarSeat[];
  /** Players beyond the seats watch. */
  watchers: string[];
  totalDice: number;
  turn: string | null;
  turnEndsAt: number | null;
  bid: LiarBid | null;
  /** This round's bids, oldest first. */
  history: LiarBid[];
  /** A last-die round: no jokers, the face is locked once opened. */
  palifico: { by: string; face: number | null } | null;
  calza: boolean;
  reveal: LiarReveal | null;
  winner: string | null;
  stopAfterRound: boolean;
  endsAt: number;
  now: number;
}

export interface PrivateLiarState {
  /** My dice, or null when I am out or watching. */
  dice: number[] | null;
  myTurn: boolean;
}
