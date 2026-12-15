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
 * Side stakes (Milestone 6): audience bets and head-to-head challenges.
 * Both are closed pools between players — no outside money ever comes in,
 * so the room balance is untouched: chips only move wallet → pool → wallet.
 */

export type SideStakeKind = 'audience' | 'challenge';

/** Puts `amount` chips of a player into a side pool (escrow). */
export function stakeSide(
  state: EconomyState,
  poolId: string,
  playerId: string,
  amount: number,
  kind: SideStakeKind,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  if (!Number.isInteger(amount) || amount <= 0) throw new EconomyError('INVALID_AMOUNT');
  if (getBalance(state, playerId) < amount) throw new EconomyError('INSUFFICIENT_FUNDS');
  let next = moveToEscrow(state, poolId, playerId, amount);
  next = appendLedger(
    next,
    [{ type: 'side_stake', playerId, amount, roundId: poolId, meta: { kind, ...meta } }],
    now,
  );
  return assertBalanced(next);
}

/**
 * Empties a side pool: every stake is released and `payouts` is credited.
 * The payouts must add up to exactly what the pool holds.
 */
export function settleSidePool(
  state: EconomyState,
  poolId: string,
  payouts: Record<string, number>,
  kind: SideStakeKind,
  now = Date.now(),
): EconomyState {
  const pool = state.escrow[poolId] ?? {};
  const held = Object.values(pool).reduce((a, b) => a + b, 0);
  const paid = Object.values(payouts).reduce((a, b) => a + b, 0);
  if (held !== paid || Object.values(payouts).some((v) => v < 0 || !Number.isInteger(v))) {
    throw new EconomyError('BAD_SETTLEMENT', `Side pool ${poolId}: holds ${held}, pays ${paid}`);
  }
  // Empty the pool (stakes leave escrow) and credit only the payouts.
  const wallets = { ...state.wallets };
  for (const [playerId, amount] of Object.entries(payouts)) {
    if (!(playerId in wallets)) throw new EconomyError('UNKNOWN_PLAYER');
    wallets[playerId] += amount;
  }
  const emptied = Object.fromEntries(Object.keys(pool).map((id) => [id, 0]));
  let s: EconomyState = { ...state, wallets, escrow: { ...state.escrow, [poolId]: emptied } };
  s = closeEscrow(s, poolId);
  s = appendLedger(
    s,
    Object.keys({ ...pool, ...payouts }).map((playerId) => ({
      type: 'side_payout' as const,
      playerId,
      amount: payouts[playerId] ?? 0,
      roundId: poolId,
      meta: { kind, stake: pool[playerId] ?? 0 },
    })),
    now,
  );
  return assertBalanced(s);
}

/** Gives every stake in a side pool back (game cancelled, nobody right, ...). */
export function refundSidePool(
  state: EconomyState,
  poolId: string,
  kind: SideStakeKind,
  now = Date.now(),
): EconomyState {
  const pool = state.escrow[poolId];
  if (!pool) return state;
  return settleSidePool(state, poolId, { ...pool }, kind, now);
}

/**
 * Audience pool, parimutuel style: whoever picked a winner shares the whole
 * pool in proportion to their stake. If nobody picked right (or only one
 * person bet), everyone simply gets their stake back. Integer chips: the
 * remainder goes to the biggest correct stake (then by id, deterministic).
 */
export function audiencePayouts(
  stakes: Record<string, { amount: number; targetId: string }>,
  winners: ReadonlySet<string>,
): { payouts: Record<string, number>; refunded: boolean } {
  const ids = Object.keys(stakes);
  const right = ids.filter((id) => winners.has(stakes[id].targetId));
  const refund = () => ({
    payouts: Object.fromEntries(ids.map((id) => [id, stakes[id].amount])),
    refunded: true,
  });
  if (ids.length < 2 || right.length === 0) return refund();

  const pool = ids.reduce((a, id) => a + stakes[id].amount, 0);
  const rightTotal = right.reduce((a, id) => a + stakes[id].amount, 0);
  const payouts: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  let given = 0;
  for (const id of right) {
    payouts[id] = Math.floor((pool * stakes[id].amount) / rightTotal);
    given += payouts[id];
  }
  const top = [...right].sort(
    (a, b) => stakes[b].amount - stakes[a].amount || a.localeCompare(b),
  )[0];
  payouts[top] += pool - given;
  return { payouts, refunded: false };
}

/**
 * Head-to-head: the better-ranked player takes both stakes; a tie (same
 * ranking group, or both unranked) refunds. `rankOf` = group index, lower is better.
 */
export function challengePayouts(
  a: string,
  b: string,
  stake: number,
  rankOf: (id: string) => number,
): { payouts: Record<string, number>; winnerId: string | null } {
  const ra = rankOf(a);
  const rb = rankOf(b);
  if (ra === rb) return { payouts: { [a]: stake, [b]: stake }, winnerId: null };
  const winnerId = ra < rb ? a : b;
  const loserId = winnerId === a ? b : a;
  return { payouts: { [winnerId]: stake * 2, [loserId]: 0 }, winnerId };
}
