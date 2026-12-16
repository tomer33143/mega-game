import {
  TRIVIA_LEVEL_POINTS,
  TRIVIA_ORDER_PAIR_PENALTY,
  TRIVIA_ORDER_ZERO_AT,
  TRIVIA_SLIDER_NEAR_SHARE,
  TRIVIA_SLIDER_ZERO_AT,
  TRIVIA_SPEED_BONUS,
} from '@/lib/economy/config';
import { TriviaLevel } from './questions';

/**
 * Share of the points a slider answer earns: 1 when exact; otherwise at most
 * TRIVIA_SLIDER_NEAR_SHARE, going down linearly to 0 at a distance of
 * TRIVIA_SLIDER_ZERO_AT of the range. Example: range 1900–2025, answer 1948:
 * 1948 → 1, 1950 → 0.42, 1961 and beyond → 0.
 */
export function sliderShare(guess: number, answer: number, min: number, max: number): number {
  if (guess === answer) return 1;
  const zeroAt = (max - min) * TRIVIA_SLIDER_ZERO_AT;
  const off = Math.abs(guess - answer);
  if (zeroAt <= 0 || off >= zeroAt) return 0;
  return TRIVIA_SLIDER_NEAR_SHARE * (1 - off / zeroAt);
}

/** Pairs of items in the wrong order (0 = exact). */
export function orderInversions(guess: number[], correct: number[]): number {
  const rank = new Map(correct.map((item, i) => [item, i]));
  const seq = guess.map((item) => rank.get(item) ?? 0);
  let inv = 0;
  for (let i = 0; i < seq.length; i++)
    for (let j = i + 1; j < seq.length; j++) if (seq[i] > seq[j]) inv++;
  return inv;
}

/**
 * Share of an order answer (stage 4.5): exact = 1, each pair in the wrong
 * order −1/3, and from 2 wrong pairs on, 0. Swapping two neighbours = 1 pair.
 */
export function orderShare(guess: number[], correct: number[]): number {
  const inv = orderInversions(guess, correct);
  if (inv >= TRIVIA_ORDER_ZERO_AT) return 0;
  return Math.max(0, 1 - inv * TRIVIA_ORDER_PAIR_PENALTY);
}

/**
 * Points for an answer: the level's points × share (1 for a correct choice) ×
 * a speed bonus of up to +50% by the time left. Never negative.
 */
export function answerPoints(level: TriviaLevel, share: number, timeLeftRatio: number): number {
  if (share <= 0) return 0;
  const speed = Math.max(0, Math.min(1, timeLeftRatio));
  return Math.round(TRIVIA_LEVEL_POINTS[level] * share * (1 + TRIVIA_SPEED_BONUS * speed));
}
