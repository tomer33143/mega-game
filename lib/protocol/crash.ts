/** Crash views (stage 4). The crash point is never public before the rocket explodes. */
export type CrashStage = 'betting' | 'launch' | 'flying' | 'crashed';

export interface PublicCrashState {
  round: number;
  rounds: number;
  stage: CrashStage;
  remainingMs: number | null;
  stageDurationMs: number | null;
  /** Flying: milliseconds since take-off on the host clock when this was sent. */
  elapsedMs: number | null;
  /** multiplier(t) = floor(100 · e^(growth · seconds)) / 100 */
  growth: number;
  maxMultiplier: number;
  /** Only once crashed. */
  crashedAt: number | null;
  /** Players with chips this round (who may bet). */
  eligible: string[];
  bets: Record<string, number>;
  cashed: Record<string, { mult: number; payout: number }>;
  /** Crash points of the previous rounds, oldest first. */
  history: number[];
}

export interface PrivateCrashState {
  round: number;
  stage: CrashStage;
  bet: number | null;
  auto: number | null;
  cashed: { mult: number; payout: number } | null;
  /** The multiplier that reaches the win cap: the rocket cashes out there by itself. */
  capAt: number | null;
  min: number;
  max: number;
}
