import {
  AIM_CLUE_POINTS,
  AIM_HIT_POINTS,
  AIM_MAX_ROUNDS,
  AIM_TOTAL_TURNS,
  WAVE_CLUE_FACTOR,
} from '@/lib/economy/config';

/**
 * Stage 15, shared by the aim games: how far a guess landed → points, for the guesser and
 * for whoever gave the clue.
 */
export interface Band {
  /** Up to and including this distance. */
  within: number;
  points: number;
}

/** `bands` from the closest out; past the last one there is nothing. */
export const guessScore = (distance: number, bands: ReadonlyArray<Band>): number =>
  bands.find((b) => distance <= b.within)?.points ?? 0;

export const isHit = (points: number): boolean => points >= AIM_HIT_POINTS;

/** על הסקאלה: the average of what the guessers got, times 1.5: the more exact, the better. */
export const clueScore = (points: readonly number[]): number =>
  points.length
    ? Math.round((WAVE_CLUE_FACTOR * points.reduce((a, b) => a + b, 0)) / points.length)
    : 0;

/** רמז הצבע: the more who understood, the better. Never a penalty. */
export const cueScore = (points: readonly number[]): number =>
  points.length ? Math.round((AIM_CLUE_POINTS * points.filter(isHit).length) / points.length) : 0;

/** 12 turns in all, so a game takes about the same time with any number of players. */
export const autoRounds = (players: number): number =>
  Math.min(AIM_MAX_ROUNDS, Math.max(1, Math.floor(AIM_TOTAL_TURNS / Math.max(1, players))));
