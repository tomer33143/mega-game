/** Stage 15, the aim games (אורך גל, רמז הצבע): what the TV and the phones see. */

export interface PublicAimState {
  stage: 'setup' | 'clue' | 'skip' | 'guess' | 'reveal' | 'table' | 'over';
  now: number;
  endsAt: number | null;
  playerIds: string[];
  /** Everyone gives a clue once per round, in this order. */
  order: string[];
  rounds: number;
  /** The rounds the host may pick on the opening screen. */
  roundOptions: number[];
  /** Turns from 0; `round` from 1. */
  turn: number;
  totalTurns: number;
  round: number;
  /** Whose clue it is, and whose is next (null: the last turn). */
  giver: string;
  next: string | null;
  /** אורך גל: the two ends of the scale. */
  scale: { left: string; right: string; flip: boolean } | null;
  clue: string | null;
  /** Who guesses, and who already locked (never where). */
  guessers: string[];
  locked: string[];
  reveal: {
    /** 0 the guesses, 1 the target, 2 the points. */
    step: number;
    guesses: Record<string, number>;
    /** Only from step 1. */
    target: number | null;
    /** This turn's points per player (the giver too), only at step 2. */
    points: Record<string, number> | null;
    /** At step 2: how many understood, and whether the clue was too easy. */
    hits: number | null;
    tooEasy: boolean;
  } | null;
  /** Without this turn's points until step 2. */
  scores: Record<string, number>;
  stopAfterRound: boolean;
}

export interface PrivateAimState {
  /** Only for the clue giver, before the reveal. */
  target: number | null;
  myGuess: number | null;
}
