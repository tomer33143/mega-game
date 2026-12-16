/** Blackjack views (stage 4). The hole card and the shoe never leave the host. */
export type BlackjackStage = 'betting' | 'dealing' | 'playing' | 'dealer' | 'settle';
export type BlackjackResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface BlackjackHandView {
  cards: string[];
  bet: number;
  total: number;
  soft: boolean;
  doubled: boolean;
  done: boolean;
  natural: boolean;
  result: BlackjackResult | null;
  returned: number | null;
}

export interface BlackjackSeatView {
  hands: BlackjackHandView[];
  active: number;
  /** Ms left for the current decision when this was sent (null = not deciding). */
  decisionMs: number | null;
}

export interface PublicBlackjackState {
  hand: number;
  hands: number;
  stage: BlackjackStage;
  remainingMs: number | null;
  stageDurationMs: number | null;
  decisionSeconds: number;
  /** Dealer cards; null = the face-down hole card. */
  dealer: Array<string | null>;
  dealerTotal: number | null;
  dealerBlackjack: boolean;
  /** Seat order (players with chips this hand). */
  eligible: string[];
  /** Bets of this hand (before cards are dealt too). */
  bets: Record<string, number>;
  skipped: string[];
  seats: Record<string, BlackjackSeatView>;
  /** Settle: per player staked and returned. */
  results: Record<string, { staked: number; returned: number }>;
  /** Share of the shoe still to be dealt (0..1). */
  shoeLeft: number;
}

export interface PrivateBlackjackState {
  hand: number;
  stage: BlackjackStage;
  bet: number | null;
  min: number;
  max: number;
}
