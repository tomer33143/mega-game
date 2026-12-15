/** Roulette views (stage 4). The result is public only once the ball has settled. */
export type RouletteStage = 'betting' | 'spinning' | 'result';

export interface PublicRouletteState {
  round: number;
  rounds: number;
  stage: RouletteStage;
  remainingMs: number | null;
  stageDurationMs: number | null;
  /** Result stage only: the winning number (the TV lands the ball on it first). */
  result: number | null;
  /** Of the result stage, how long the ball takes to settle. */
  settleMs: number;
  /** Everyone's chips on the shared board: player → bet key → amount. */
  bets: Record<string, Record<string, number>>;
  /** Players who pressed "done" this round. */
  done: string[];
  eligible: string[];
  /** Result stage: per player what was staked and what came back. */
  payouts: Record<string, { staked: number; returned: number }>;
  /** Previous results, oldest first. */
  history: number[];
}

export interface PrivateRouletteState {
  round: number;
  stage: RouletteStage;
  bets: Record<string, number>;
  total: number;
  /** Previous round's bets, for "כמו בסיבוב הקודם". */
  last: Record<string, number>;
  min: number;
  max: number;
  wallet: number;
  done: boolean;
}
