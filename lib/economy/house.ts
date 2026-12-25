import {
  appendLedger,
  assertBalanced,
  closeEscrow,
  EconomyError,
  EconomyState,
  getBalance,
  moveToEscrow,
} from './state';

/**
 * The house (stage 4): a bottomless bank the casino games (blackjack, roulette,
 * crash) play against. A bet moves wallet → escrow (`house_bet`), so a locked
 * bet survives a disconnect. Settling logs the stake going to the house
 * (`house_take`) and, when the player gets anything back, the house paying it
 * (`house_payout` = stake back + winnings). The balance law stays exact:
 * wallets + escrow = grants + wheel + trivia + house paid − house took.
 */

export function houseBet(
  state: EconomyState,
  roundId: string,
  playerId: string,
  amount: number,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  if (!Number.isInteger(amount) || amount <= 0) throw new EconomyError('INVALID_AMOUNT');
  if (amount > getBalance(state, playerId)) throw new EconomyError('INSUFFICIENT_FUNDS');
  let s = moveToEscrow(state, roundId, playerId, amount);
  s = appendLedger(s, [{ type: 'house_bet', playerId, amount, roundId, meta }], now);
  return assertBalanced(s);
}

/** What a player has locked against the house in this round. */
export function houseStake(state: EconomyState, roundId: string, playerId: string): number {
  return state.escrow[roundId]?.[playerId] ?? 0;
}

/**
 * Settles one player's bets of a round: `payout` is everything they get back
 * (0 = lost, stake = push, more = won). Closes the escrow bucket once empty.
 */
export function houseSettle(
  state: EconomyState,
  roundId: string,
  playerId: string,
  payout: number,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  if (!Number.isInteger(payout) || payout < 0) throw new EconomyError('INVALID_AMOUNT');
  const stake = houseStake(state, roundId, playerId);
  if (stake <= 0) throw new EconomyError('UNKNOWN_ROUND', `${playerId} has no bet in ${roundId}`);
  const round = state.escrow[roundId];
  let s: EconomyState = {
    ...state,
    wallets: { ...state.wallets, [playerId]: getBalance(state, playerId) + payout },
    escrow: { ...state.escrow, [roundId]: { ...round, [playerId]: 0 } },
  };
  s = appendLedger(
    s,
    [
      { type: 'house_take', playerId, amount: stake, roundId, meta },
      ...(payout > 0
        ? [{ type: 'house_payout' as const, playerId, amount: payout, roundId, meta }]
        : []),
    ],
    now,
  );
  if (Object.values(s.escrow[roundId]).every((v) => v === 0)) s = closeEscrow(s, roundId);
  return assertBalanced(s);
}

/** Every stake still locked in escrow buckets whose id starts with `prefix`. */
export function openHouseStakes(
  state: EconomyState,
  prefix: string,
): Array<{ roundId: string; playerId: string; stake: number }> {
  const out: Array<{ roundId: string; playerId: string; stake: number }> = [];
  for (const [roundId, bucket] of Object.entries(state.escrow)) {
    if (!roundId.startsWith(prefix)) continue;
    for (const [playerId, stake] of Object.entries(bucket))
      if (stake > 0) out.push({ roundId, playerId, stake });
  }
  return out;
}

/** House result of the whole evening so far: positive = the house is up. */
export function houseProfit(state: EconomyState): number {
  let sum = 0;
  for (const e of state.ledger) {
    if (e.type === 'house_take') sum += e.amount;
    else if (e.type === 'house_payout') sum -= e.amount;
  }
  return sum;
}

export type AwardType = 'trivia_prize' | 'moment_bonus' | 'bounty' | 'duel_bonus';

/** New chips from the pot of a prize game (shares per player, already rounded). */
export const awardTriviaPrize = (
  state: EconomyState,
  shares: Readonly<Record<string, number>>,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState => awardChips(state, 'trivia_prize', shares, now, meta);

/** New chips of one kind: pots, moment bonuses, bounties and duel bonuses. */
export function awardChips(
  state: EconomyState,
  type: AwardType,
  shares: Readonly<Record<string, number>>,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  const wallets = { ...state.wallets };
  const entries: Array<{
    type: AwardType;
    playerId: string;
    amount: number;
    meta?: Record<string, unknown>;
  }> = [];
  for (const [playerId, amount] of Object.entries(shares)) {
    if (!Number.isInteger(amount) || amount < 0) throw new EconomyError('INVALID_AMOUNT');
    if (amount === 0) continue;
    wallets[playerId] = getBalance(state, playerId) + amount;
    entries.push({ type, playerId, amount, meta });
  }
  return assertBalanced(appendLedger({ ...state, wallets }, entries, now));
}

/** Total trivia prizes minted this evening. */
export function triviaMinted(state: EconomyState): number {
  return state.ledger.filter((e) => e.type === 'trivia_prize').reduce((a, e) => a + e.amount, 0);
}
