import { RACE_STEER_DEAD, RACE_STEER_PX } from '@/lib/economy/config';

/**
 * Stage 17: the race's steering, pure. The wheel is where the thumb is, compared to where
 * it touched: a still thumb holds the bend, a lifted one drives straight at once.
 */
export function steerOf(dx: number): number {
  const v = Math.max(-1, Math.min(1, dx / RACE_STEER_PX));
  const a = Math.abs(v);
  if (a <= RACE_STEER_DEAD) return 0;
  return Math.sign(v) * ((a - RACE_STEER_DEAD) / (1 - RACE_STEER_DEAD));
}
