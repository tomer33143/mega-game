import {
  AIM_CLUE_POINTS,
  AIM_HIT_POINTS,
  AIM_MAX_ROUNDS,
  AIM_TOTAL_TURNS,
  WAVE_BANDS,
  WAVE_TOO_EASY,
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

/**
 * אורך גל: the clue should be understood by everyone but one. Nobody hit: 0. Everybody
 * hit: too easy, 0. The most at all but one.
 */
export function clueScore(hits: number, guessers: number, tooEasy = hits === guessers): number {
  if (hits <= 0 || tooEasy || guessers < 2) return 0;
  return Math.round((AIM_CLUE_POINTS * Math.min(hits, guessers - 1)) / (guessers - 1));
}

/** Was the אורך גל clue too easy (strict or soft, see the config)? */
export const waveTooEasy = (points: number[]): boolean =>
  points.length > 0 &&
  points.every((p) => (WAVE_TOO_EASY === 'hit' ? isHit(p) : p >= WAVE_BANDS[0].points));

/** רמז הצבע: the more who understood, the better. Never a penalty. */
export const cueScore = (hits: number, guessers: number): number =>
  guessers > 0 ? Math.round((AIM_CLUE_POINTS * hits) / guessers) : 0;

/** 12 turns in all, so a game takes about the same time with any number of players. */
export const autoRounds = (players: number): number =>
  Math.min(AIM_MAX_ROUNDS, Math.max(1, Math.floor(AIM_TOTAL_TURNS / Math.max(1, players))));
