/** Stage 23, "הכוסות של הקוסם": what the TV and the phones see. */

/** Cups on the table, and places on it: 0 is the left end of the screen. */
export const CUP_COUNT = 5;

/**
 * One move of the shuffle: which place every moving cup leaves and where it lands. Two
 * cups trade places, four trade in pairs, or three go round.
 */
export interface CupMove {
  /** Milliseconds from the start of the shuffle. */
  at: number;
  ms: number;
  map: Array<[from: number, to: number]>;
  /** Cups going right pass in front (nearer the crowd); false: behind. */
  front: boolean;
}

export interface CupsResult {
  id: string;
  /** null: chose nothing. */
  pick: number | null;
  right: boolean;
  points: number;
}

export interface PublicCupsState {
  /**
   * show: the ball in its cup, then the cups come down; shuffle; pick: everyone chooses on
   * the phone; reveal; over.
   */
  stage: 'show' | 'shuffle' | 'pick' | 'reveal' | 'over';
  stageStartedAt: number;
  stageEndsAt: number;
  playerIds: string[];
  round: number;
  rounds: number;
  /** What finding the ball is worth in this round. */
  points: number;
  /** The last round: the magician turns the red ball into gold. */
  gold: boolean;
  /** Who chose already (never what). */
  picked: string[];
  /** Where the ball is and who found it: only at the reveal. */
  answer: number | null;
  results: CupsResult[] | null;
  scores: Record<string, number>;
  hits: Record<string, number>;
  stopAfterRound: boolean;
  now: number;
  /**
   * What the crowd sees on the table. For the TV alone: `liteMiniView` drops it from the
   * broadcast, so no phone ever holds the way to the ball.
   */
  world?: { start: number; moves: CupMove[] };
}

export interface PrivateCupsState {
  round: number;
  pick: number | null;
}

export type CupsAction = { type: 'pick'; round: number; cup: number };
