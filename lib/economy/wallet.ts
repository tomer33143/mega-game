import { BET_CAP_TIERS, MIN_BET } from './config';

/**
 * Maximum bet allowed for a wallet, per the dynamic cap table.
 * `multiplier` raises the cap (e.g. ×2 in the final game) but never past the wallet.
 */
export function getBetCap(balance: number, multiplier = 1): number {
  if (balance <= 0) return 0;
  const tier =
    BET_CAP_TIERS.find((t) => balance >= t.minWallet) ?? BET_CAP_TIERS[BET_CAP_TIERS.length - 1];
  const cap = Math.floor(balance * tier.capRatio * multiplier);
  return Math.min(balance, Math.max(cap, getMinBet(balance)));
}

/** Minimum bet: MIN_BET, or the whole wallet when fewer chips remain. */
export function getMinBet(balance: number): number {
  if (balance <= 0) return 0;
  return Math.min(MIN_BET, balance);
}

export type BetAmountCheck =
  | { ok: true }
  | { ok: false; reason: 'INVALID_AMOUNT' | 'BELOW_MIN_BET' | 'ABOVE_CAP' | 'INSUFFICIENT_FUNDS' };

/** Checks only the amount against a wallet. 0 means "not betting" and is always legal. */
export function checkBetAmount(balance: number, amount: number, multiplier = 1): BetAmountCheck {
  if (!Number.isInteger(amount) || amount < 0) return { ok: false, reason: 'INVALID_AMOUNT' };
  if (amount === 0) return { ok: true };
  if (amount > balance) return { ok: false, reason: 'INSUFFICIENT_FUNDS' };
  if (amount < getMinBet(balance)) return { ok: false, reason: 'BELOW_MIN_BET' };
  if (amount > getBetCap(balance, multiplier)) return { ok: false, reason: 'ABOVE_CAP' };
  return { ok: true };
}
