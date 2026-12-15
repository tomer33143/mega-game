import { getBetCap, getMinBet } from '@/lib/economy/wallet';
import { HouseEffect } from './types';

/**
 * Shared rules of the games played against the house (stage 4): blackjack,
 * roulette and crash. Every game is a session of rounds; in each round every
 * player with chips may bet (in parallel, on a timer); who does not bet sits
 * the round out. The cap is the stage 2 dynamic cap of the wallet at the start
 * of the round (30% / 50% / 100%, min 10). Bets lock at once into escrow (the
 * evening applies the game's `effects`), so a disconnect never cancels them.
 */
export class HouseGameError extends Error {
  constructor(
    public readonly code:
      | 'WRONG_STEP'
      | 'NO_CHIPS'
      | 'BELOW_MIN_BET'
      | 'ABOVE_CAP'
      | 'INSUFFICIENT_FUNDS'
      | 'ALREADY_BET'
      | 'NOT_PLAYING'
      | 'BAD_ACTION'
      | 'TOO_LATE',
  ) {
    super(code);
    this.name = 'HouseGameError';
  }
}

/** Limits of one round for a wallet (taken when the round opens). */
export interface HouseLimits {
  min: number;
  max: number;
}

export function houseLimits(wallet: number): HouseLimits {
  return { min: getMinBet(wallet), max: getBetCap(wallet) };
}

/** Limits for everyone with chips, when a round opens. */
export function roundLimits(
  playerIds: ReadonlyArray<string>,
  wallets: Readonly<Record<string, number>> | undefined,
): Record<string, HouseLimits> {
  const out: Record<string, HouseLimits> = {};
  for (const id of playerIds) {
    const w = wallets?.[id] ?? 0;
    if (w > 0) out[id] = houseLimits(w);
  }
  return out;
}

/**
 * Checks a bet that brings the player's total for the round to `total`.
 * `extra` is what this action takes from the wallet right now.
 */
export function checkHouseBet(
  limits: HouseLimits | undefined,
  wallet: number,
  total: number,
  extra: number,
): void {
  if (!limits || limits.max <= 0) throw new HouseGameError('NO_CHIPS');
  if (!Number.isInteger(extra) || extra <= 0) throw new HouseGameError('BAD_ACTION');
  if (extra > wallet) throw new HouseGameError('INSUFFICIENT_FUNDS');
  if (total < limits.min) throw new HouseGameError('BELOW_MIN_BET');
  if (total > limits.max) throw new HouseGameError('ABOVE_CAP');
}

export const betEffect = (
  round: string,
  playerId: string,
  amount: number,
  meta?: Record<string, unknown>,
): HouseEffect => ({ op: 'bet', round, playerId, amount, meta });

export const settleEffect = (
  round: string,
  playerId: string,
  amount: number,
  meta?: Record<string, unknown>,
): HouseEffect => ({ op: 'settle', round, playerId, amount, meta });

/** Appends effects to a state that carries them. */
export function withEffects<S extends { effects?: HouseEffect[] }>(
  state: S,
  ...effects: HouseEffect[]
): S {
  return { ...state, effects: [...(state.effects ?? []), ...effects] };
}
