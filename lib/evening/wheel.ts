import {
  BANKRUPT_WHEEL_PRIZES,
  MAX_WHEEL_SPINS_PER_EVENING,
  WHEEL_PRIZE_STEP,
} from '@/lib/economy';
import { Rng } from '@/lib/random';

export interface WheelPrize {
  chips: number;
  chance: number;
}

export function median(values: ReadonlyArray<number>): number {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** The prizes when the room has grown (stage 20): same chances, round numbers. */
export function scaledWheelPrizes(factor = 1): WheelPrize[] {
  return BANKRUPT_WHEEL_PRIZES.map((p) => ({
    ...p,
    chips: Math.round((p.chips * Math.max(1, factor)) / WHEEL_PRIZE_STEP) * WHEEL_PRIZE_STEP,
  }));
}

/** Picks a prize index by weight. */
export function pickWheelPrize(
  rng: Rng,
  prizes: ReadonlyArray<WheelPrize> = BANKRUPT_WHEEL_PRIZES,
): number {
  const total = prizes.reduce((sum, p) => sum + p.chance, 0);
  let roll = rng() * total;
  for (let i = 0; i < prizes.length; i++) {
    roll -= prizes[i].chance;
    if (roll < 0) return i;
  }
  return prizes.length - 1;
}

export function wheelExpectedValue(
  prizes: ReadonlyArray<WheelPrize> = BANKRUPT_WHEEL_PRIZES,
): number {
  return prizes.reduce((sum, p) => sum + p.chips * p.chance, 0);
}

/**
 * Wheel eligibility after game `gameNumber`:
 * - only bankrupt players (wallet 0);
 * - at most MAX_WHEEL_SPINS_PER_EVENING spins per evening;
 * - one spin per between-games window, so after landing on "nothing" the next
 *   spin comes only after another game.
 */
export function isWheelEligible(input: {
  balance: number;
  spinsUsed: number;
  lastSpinGame: number | undefined;
  gameNumber: number;
}): boolean {
  return (
    input.balance === 0 &&
    input.spinsUsed < MAX_WHEEL_SPINS_PER_EVENING &&
    input.lastSpinGame !== input.gameNumber
  );
}
