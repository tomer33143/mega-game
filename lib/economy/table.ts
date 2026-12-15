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
 * Pure gambling games (poker, crash). A player needs chips to enter — even to
 * watch. The prizes are only what the players brought: chips go wallet → table
 * on buy-in, and whatever is left on each player's stack goes back at the end.
 */

/** Can this player sit at a pure gambling table at all? */
export function canEnterPureGame(state: EconomyState, playerId: string): boolean {
  return (state.wallets[playerId] ?? 0) > 0;
}

export function buyIn(
  state: EconomyState,
  tableId: string,
  playerId: string,
  amount: number,
  now = Date.now(),
): EconomyState {
  if (!Number.isInteger(amount) || amount <= 0) throw new EconomyError('INVALID_AMOUNT');
  if (amount > getBalance(state, playerId)) throw new EconomyError('INSUFFICIENT_FUNDS');
  let s = moveToEscrow(state, tableId, playerId, amount);
  s = appendLedger(s, [{ type: 'buy_in', playerId, amount, roundId: tableId }], now);
  return assertBalanced(s);
}

/** Chips currently on the table for each player (their buy-ins). */
export function getTableStacks(state: EconomyState, tableId: string): Record<string, number> {
  return { ...(state.escrow[tableId] ?? {}) };
}

/**
 * Ends the table: `finalStacks` is what each seated player holds at the end
 * (decided by the game). It must account for exactly every chip on the table.
 */
export function cashOutTable(
  state: EconomyState,
  tableId: string,
  finalStacks: Readonly<Record<string, number>>,
  now = Date.now(),
): EconomyState {
  const table = state.escrow[tableId];
  if (!table) throw new EconomyError('UNKNOWN_ROUND');
  const seated = Object.keys(table);
  const onTable = seated.reduce((sum, id) => sum + table[id], 0);
  let paid = 0;
  for (const [id, chips] of Object.entries(finalStacks)) {
    if (!(id in table))
      throw new EconomyError('BAD_SETTLEMENT', `${id} is not seated at ${tableId}`);
    if (!Number.isInteger(chips) || chips < 0) throw new EconomyError('INVALID_AMOUNT');
    paid += chips;
  }
  if (paid !== onTable) {
    throw new EconomyError(
      'BAD_SETTLEMENT',
      `Table holds ${onTable} chips but ${paid} were paid out`,
    );
  }

  const wallets = { ...state.wallets };
  for (const id of seated) wallets[id] += finalStacks[id] ?? 0;
  const zeroed = Object.fromEntries(seated.map((id) => [id, 0]));
  let s: EconomyState = { ...state, wallets, escrow: { ...state.escrow, [tableId]: zeroed } };
  s = closeEscrow(s, tableId);
  s = appendLedger(
    s,
    seated.map((playerId) => ({
      type: 'cash_out' as const,
      playerId,
      amount: finalStacks[playerId] ?? 0,
      roundId: tableId,
      meta: { boughtIn: table[playerId], net: (finalStacks[playerId] ?? 0) - table[playerId] },
    })),
    now,
  );
  return assertBalanced(s);
}
