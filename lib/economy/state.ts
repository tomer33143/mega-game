import { STARTING_CHIPS } from './config';

/**
 * Economic state of one evening. Plain JSON so it can be backed up to
 * localStorage as-is. All functions in lib/economy are pure: they never
 * mutate their input and always return a new state.
 */
export interface EconomyState {
  /** Chips each player can spend right now. */
  wallets: Record<string, number>;
  /** Chips held for a running round/table: escrow[roundId][playerId]. */
  escrow: Record<string, Record<string, number>>;
  /** Append-only economic log. */
  ledger: LedgerEntry[];
  /** Next ledger sequence number. */
  seq: number;
}

export type LedgerEntryType =
  | 'grant' // starting chips (mints chips)
  | 'bet_lock' // wallet → escrow (ranked game bet)
  | 'payout' // escrow → wallet after a ranked game
  | 'refund' // escrow → wallet when a round is cancelled
  | 'buy_in' // wallet → escrow (pure gambling table)
  | 'cash_out' // escrow → wallet when a pure gambling table ends
  | 'wheel_spin' // a bankrupt-wheel spin (amount = prize, informational)
  | 'wheel_injection' // chips minted by the wheel
  | 'side_stake' // wallet → side pool (audience bet / head-to-head challenge)
  | 'side_payout' // side pool → wallet
  | 'game_stat' // no chips move: per-player game stats for stage 8 (amount 0, data in meta)
  | 'house_bet' // wallet → escrow: a bet locked against the house (casino games)
  | 'house_take' // the locked stake goes to the house (logged for every settled house bet)
  | 'house_payout' // the house pays the player: stake back + winnings (only when > 0)
  | 'trivia_prize' // new chips from the pot of a prize game (every one, not only trivia)
  | 'moment_bonus' // stage 20: new chips for beautiful moments in a game
  | 'bounty' // stage 20: new chips for finishing above the leader in the game the leader picked
  | 'duel_bonus' // stage 20: new chips from the house to a head-hunter who beat the leader
  | 'duel_transfer' // stage 20: the loser of a duel pays the winner (moves chips, mints none)
  | 'bot_exit'; // a removed bot's or person's whole wallet leaves the room (destroys chips)

/**
 * Ledger types that create chips out of nothing (the house paying is one of
 * them), and the ones that destroy chips.
 */
export const MINTING_TYPES: ReadonlyArray<LedgerEntryType> = [
  'grant',
  'wheel_injection',
  'trivia_prize',
  'moment_bonus',
  'bounty',
  'duel_bonus',
  'house_payout',
];
export const BURNING_TYPES: ReadonlyArray<LedgerEntryType> = ['house_take', 'bot_exit'];

export interface LedgerEntry {
  seq: number;
  ts: number;
  type: LedgerEntryType;
  playerId: string;
  amount: number;
  roundId?: string;
  meta?: Record<string, unknown>;
}

export type EconomyErrorCode =
  | 'UNKNOWN_PLAYER'
  | 'PLAYER_EXISTS'
  | 'INVALID_AMOUNT'
  | 'BELOW_MIN_BET'
  | 'ABOVE_CAP'
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_ELIGIBLE'
  | 'WRONG_GAME_KIND'
  | 'ROUND_LOCKED'
  | 'ROUND_NOT_LOCKED'
  | 'ALREADY_CONFIRMED'
  | 'UNKNOWN_ROUND'
  | 'ROUND_EXISTS'
  | 'BAD_SETTLEMENT'
  | 'UNBALANCED';

export class EconomyError extends Error {
  constructor(
    public readonly code: EconomyErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'EconomyError';
  }
}

export function createEconomy(): EconomyState {
  return { wallets: {}, escrow: {}, ledger: [], seq: 1 };
}

export function appendLedger(
  state: EconomyState,
  entries: Array<Omit<LedgerEntry, 'seq' | 'ts'>>,
  now: number,
): EconomyState {
  let seq = state.seq;
  const added = entries.map((e) => ({ ...e, seq: seq++, ts: now }));
  return { ...state, ledger: [...state.ledger, ...added], seq };
}

/**
 * A bot or a removed person leaves the evening. The whole wallet is written off as
 * `bot_exit`, so the balance stays: wallets + escrow = grants + … − bot_exit.
 * Only with nothing in escrow (the lobby, between games).
 */
export function exitPlayer(state: EconomyState, playerId: string, now: number): EconomyState {
  const amount = getBalance(state, playerId);
  if (getEscrowed(state, playerId) > 0) throw new EconomyError('ROUND_LOCKED');
  const wallets = { ...state.wallets };
  delete wallets[playerId];
  return appendLedger({ ...state, wallets }, [{ type: 'bot_exit', playerId, amount }], now);
}

/** Give a new player their starting chips for the evening. */
export function addPlayer(
  state: EconomyState,
  playerId: string,
  now = Date.now(),
  startingChips = STARTING_CHIPS,
): EconomyState {
  if (playerId in state.wallets) throw new EconomyError('PLAYER_EXISTS');
  const next = { ...state, wallets: { ...state.wallets, [playerId]: startingChips } };
  return appendLedger(next, [{ type: 'grant', playerId, amount: startingChips }], now);
}

export function getBalance(state: EconomyState, playerId: string): number {
  const balance = state.wallets[playerId];
  if (balance === undefined) throw new EconomyError('UNKNOWN_PLAYER');
  return balance;
}

export function isBankrupt(state: EconomyState, playerId: string): boolean {
  return getBalance(state, playerId) === 0;
}

/** Chips the player has tied up in running rounds/tables. */
export function getEscrowed(state: EconomyState, playerId: string): number {
  let sum = 0;
  for (const round of Object.values(state.escrow)) sum += round[playerId] ?? 0;
  return sum;
}

export function totalChips(state: EconomyState): number {
  let sum = 0;
  for (const v of Object.values(state.wallets)) sum += v;
  for (const round of Object.values(state.escrow)) for (const v of Object.values(round)) sum += v;
  return sum;
}

/**
 * Chips that should exist according to the ledger: grants + wheel injections +
 * trivia prizes + what the house paid − what the house took.
 */
export function mintedChips(state: EconomyState): number {
  let sum = 0;
  for (const e of state.ledger) {
    if (MINTING_TYPES.includes(e.type)) sum += e.amount;
    else if (BURNING_TYPES.includes(e.type)) sum -= e.amount;
  }
  return sum;
}

export interface BalanceReport {
  ok: boolean;
  expected: number;
  actual: number;
}

/**
 * Balance check: chips in the room (wallets + escrow) must always equal what was
 * minted through the ledger. Any difference is money that vanished or appeared.
 */
export function checkBalance(state: EconomyState): BalanceReport {
  const expected = mintedChips(state);
  const actual = totalChips(state);
  const negative =
    Object.values(state.wallets).some((v) => v < 0 || !Number.isInteger(v)) ||
    Object.values(state.escrow).some((r) =>
      Object.values(r).some((v) => v < 0 || !Number.isInteger(v)),
    );
  return { ok: expected === actual && !negative, expected, actual };
}

export function assertBalanced(state: EconomyState): EconomyState {
  const report = checkBalance(state);
  if (!report.ok) {
    throw new EconomyError(
      'UNBALANCED',
      `Chip balance broken: expected ${report.expected}, found ${report.actual}`,
    );
  }
  return state;
}

/** Stage 20: the only way chips go straight from one player to another (a duel). */
export function transferChips(
  state: EconomyState,
  from: string,
  to: string,
  amount: number,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  if (!Number.isInteger(amount) || amount < 0 || from === to)
    throw new EconomyError('INVALID_AMOUNT');
  if (amount > getBalance(state, from)) throw new EconomyError('INSUFFICIENT_FUNDS');
  if (amount === 0) return state;
  const wallets = {
    ...state.wallets,
    [from]: getBalance(state, from) - amount,
    [to]: getBalance(state, to) + amount,
  };
  return assertBalanced(
    appendLedger(
      { ...state, wallets },
      [{ type: 'duel_transfer', playerId: from, amount, meta: { ...meta, to } }],
      now,
    ),
  );
}

/** Move chips between a wallet and a round's escrow (positive = into escrow). */
export function moveToEscrow(
  state: EconomyState,
  roundId: string,
  playerId: string,
  amount: number,
): EconomyState {
  const balance = getBalance(state, playerId);
  const round = state.escrow[roundId] ?? {};
  const held = round[playerId] ?? 0;
  if (balance - amount < 0 || held + amount < 0) throw new EconomyError('INSUFFICIENT_FUNDS');
  return {
    ...state,
    wallets: { ...state.wallets, [playerId]: balance - amount },
    escrow: { ...state.escrow, [roundId]: { ...round, [playerId]: held + amount } },
  };
}

/** Remove an empty escrow bucket after a round is settled. */
export function closeEscrow(state: EconomyState, roundId: string): EconomyState {
  const round = state.escrow[roundId];
  if (!round) return state;
  if (Object.values(round).some((v) => v !== 0)) {
    throw new EconomyError('BAD_SETTLEMENT', `Escrow ${roundId} still holds chips`);
  }
  const escrow = { ...state.escrow };
  delete escrow[roundId];
  return { ...state, escrow };
}

/**
 * Chips minted by the bankrupt wheel (Milestone 5). The only way, besides the
 * starting grant, to create chips — and it is always logged.
 */
export function injectChips(
  state: EconomyState,
  playerId: string,
  amount: number,
  now = Date.now(),
  meta?: Record<string, unknown>,
): EconomyState {
  if (!Number.isInteger(amount) || amount < 0) throw new EconomyError('INVALID_AMOUNT');
  const balance = getBalance(state, playerId);
  let next: EconomyState = {
    ...state,
    wallets: { ...state.wallets, [playerId]: balance + amount },
  };
  next = appendLedger(
    next,
    [
      { type: 'wheel_spin', playerId, amount, meta },
      ...(amount > 0 ? [{ type: 'wheel_injection' as const, playerId, amount, meta }] : []),
    ],
    now,
  );
  return assertBalanced(next);
}
