import { CRASH_GROWTH_PER_SECOND, CRASH_MAX_MULTIPLIER, CRASH_RTP } from '@/lib/economy/config';
import { Rng } from '@/lib/random';

/**
 * Crash math (stage 4). The crash point is drawn on the host before the round:
 * P(crash ≥ x) = 0.97 / x for every x ≥ 1 (two decimals), so 3% of rounds crash
 * at 1.00× and any cash-out strategy returns 97% on average. Capped at 50×.
 */
export function drawCrashPoint(rng: Rng): number {
  const u = 1 - rng(); // (0, 1]
  const raw = CRASH_RTP / u;
  if (raw < 1) return 1;
  return Math.min(CRASH_MAX_MULTIPLIER, Math.floor(raw * 100 + 1e-9) / 100);
}

/** The multiplier `ms` after take-off (two decimals, rounded down). */
export function multiplierAt(ms: number): number {
  if (ms <= 0) return 1;
  return Math.floor(100 * Math.exp((CRASH_GROWTH_PER_SECOND * ms) / 1000) + 1e-9) / 100;
}

/** Milliseconds after take-off when the multiplier first reaches `mult`. */
export function msToReach(mult: number): number {
  if (mult <= 1) return 0;
  return Math.ceil((Math.log(mult) / CRASH_GROWTH_PER_SECOND) * 1000);
}

/** Chips back for a cash-out at `mult` (rounded down). */
export const crashPayout = (bet: number, mult: number) => Math.floor(bet * mult + 1e-9);
