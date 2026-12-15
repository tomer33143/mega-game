import { distributeRankedPot, PotDistribution, Ranking } from './pot';
import {
  appendLedger,
  assertBalanced,
  closeEscrow,
  EconomyError,
  EconomyState,
  getBalance,
  moveToEscrow,
} from './state';
import { checkBetAmount } from './wallet';

/**
 * Ranked games (coin flip, trivia, impostor, mafia): free to join, betting is
 * optional, only bettors compete for the pot.
 *
 * Pure gambling games (poker, crash): need chips to enter at all and play from
 * a buy-in — see table.ts.
 */
/**
 * How a game handles chips: 'ranked' (pot split by ranking), 'pure' (buy-in and
 * cash-out between players), 'house' (bets against the house, stage 4),
 * 'prize' (no bets; a minted prize split by score, stage 4 trivia).
 */
export type GameKind = 'ranked' | 'pure' | 'house' | 'prize';

export type RoundStatus = 'open' | 'locked' | 'settled' | 'refunded';

/**
 * One betting round for a ranked game.
 * Life cycle: open → (players draft & confirm) → locked → settled | refunded.
 */
export interface BettingRound {
  id: string;
  kind: 'ranked';
  status: RoundStatus;
  /** Bet cap multiplier (2 in the final "all or nothing" game). */
  capMultiplier: number;
  /** Players allowed to bet; undefined = every player with a wallet. */
  eligible?: string[];
  /** Slider value the player has not confirmed yet (may still change). */
  drafts: Record<string, number>;
  /** Confirmed bets: chips already moved to escrow, can never change. */
  locked: Record<string, number>;
  result?: PotDistribution;
}

export function openBettingRound(
  state: EconomyState,
  id: string,
  opts: { kind?: GameKind; capMultiplier?: number; eligible?: string[] } = {},
): BettingRound {
  if (opts.kind && opts.kind !== 'ranked') {
    throw new EconomyError('WRONG_GAME_KIND', 'Pure gambling games use a buy-in table');
  }
  if (state.escrow[id]) throw new EconomyError('ROUND_EXISTS');
  return {
    id,
    kind: 'ranked',
    status: 'open',
    capMultiplier: opts.capMultiplier ?? 1,
    eligible: opts.eligible,
    drafts: {},
    locked: {},
  };
}

export type BetValidation = { ok: true } | { ok: false; reason: EconomyError['code'] };

/** Full bet validation: legal amount, authorized player, right game kind, round still open. */
export function validateBet(
  state: EconomyState,
  round: BettingRound,
  playerId: string,
  amount: number,
): BetValidation {
  if (round.kind !== 'ranked') return { ok: false, reason: 'WRONG_GAME_KIND' };
  if (round.status !== 'open') return { ok: false, reason: 'ROUND_LOCKED' };
  if (!(playerId in state.wallets)) return { ok: false, reason: 'UNKNOWN_PLAYER' };
  if (round.eligible && !round.eligible.includes(playerId))
    return { ok: false, reason: 'NOT_ELIGIBLE' };
  if (playerId in round.locked) return { ok: false, reason: 'ALREADY_CONFIRMED' };
  const check = checkBetAmount(getBalance(state, playerId), amount, round.capMultiplier);
  return check.ok ? check : { ok: false, reason: check.reason };
}

function assertValid(v: BetValidation): void {
  if (!v.ok) throw new EconomyError(v.reason);
}

/** Update the player's slider value (not binding until confirmed). 0 = not betting. */
export function draftBet(
  state: EconomyState,
  round: BettingRound,
  playerId: string,
  amount: number,
): BettingRound {
  assertValid(validateBet(state, round, playerId, amount));
  return { ...round, drafts: { ...round.drafts, [playerId]: amount } };
}

/**
 * Player holds to lock: the bet becomes final and the chips move to escrow
 * immediately, so a disconnect or refresh afterwards cannot change or cancel it.
 * Confirming 0 is a final "not betting".
 */
export function confirmBet(
  state: EconomyState,
  round: BettingRound,
  playerId: string,
  amount: number,
  now = Date.now(),
): { state: EconomyState; round: BettingRound } {
  assertValid(validateBet(state, round, playerId, amount));
  const drafts = { ...round.drafts };
  delete drafts[playerId];
  const nextRound = { ...round, drafts, locked: { ...round.locked, [playerId]: amount } };
  if (amount === 0) return { state, round: nextRound };

  let next = moveToEscrow(state, round.id, playerId, amount);
  next = appendLedger(next, [{ type: 'bet_lock', playerId, amount, roundId: round.id }], now);
  return { state: assertBalanced(next), round: nextRound };
}

/**
 * End of the bet timer. Unconfirmed drafts of connected players are locked
 * automatically; disconnected players who did not confirm are "not betting".
 */
export function lockRound(
  state: EconomyState,
  round: BettingRound,
  now = Date.now(),
  isConnected: (playerId: string) => boolean = () => true,
): { state: EconomyState; round: BettingRound } {
  if (round.status !== 'open') throw new EconomyError('ROUND_LOCKED');
  let s = state;
  let r = round;
  for (const [playerId, amount] of Object.entries(round.drafts)) {
    const keep = isConnected(playerId) && validateBet(s, r, playerId, amount).ok;
    ({ state: s, round: r } = keep
      ? confirmBet(s, r, playerId, amount, now)
      : { state: s, round: { ...r, drafts: omit(r.drafts, playerId) } });
  }
  return { state: s, round: { ...r, drafts: {}, status: 'locked' } };
}

/** Bettors of a locked round (players who confirmed a positive amount). */
export function getBettors(round: BettingRound): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, amount] of Object.entries(round.locked)) if (amount > 0) out[id] = amount;
  return out;
}

/** Pays out a locked round by the game's ranking and closes its escrow. */
export function settleRankedRound(
  state: EconomyState,
  round: BettingRound,
  ranking: Ranking,
  now = Date.now(),
): { state: EconomyState; round: BettingRound; result: PotDistribution } {
  if (round.status !== 'locked') throw new EconomyError('ROUND_NOT_LOCKED');
  const bets = getBettors(round);
  const result = distributeRankedPot(bets, ranking);

  let s = state;
  for (const [playerId, bet] of Object.entries(bets)) {
    // Release the stake from escrow and credit the payout in one step.
    s = moveToEscrow(s, round.id, playerId, -bet);
    s = {
      ...s,
      wallets: { ...s.wallets, [playerId]: s.wallets[playerId] - bet + result.payouts[playerId] },
    };
  }
  s = closeEscrow(s, round.id);
  s = appendLedger(
    s,
    Object.keys(bets).map((playerId) => ({
      type: 'payout' as const,
      playerId,
      amount: result.payouts[playerId],
      roundId: round.id,
      meta: { bet: bets[playerId], net: result.net[playerId] },
    })),
    now,
  );
  return { state: assertBalanced(s), round: { ...round, status: 'settled', result }, result };
}

/** Cancels a round (e.g. host aborted the game): every stake goes back. */
export function refundRound(
  state: EconomyState,
  round: BettingRound,
  now = Date.now(),
): { state: EconomyState; round: BettingRound } {
  if (round.status === 'settled' || round.status === 'refunded')
    throw new EconomyError('ROUND_LOCKED');
  const bets = getBettors(round);
  let s = state;
  for (const [playerId, bet] of Object.entries(bets)) s = moveToEscrow(s, round.id, playerId, -bet);
  s = closeEscrow(s, round.id);
  s = appendLedger(
    s,
    Object.entries(bets).map(([playerId, amount]) => ({
      type: 'refund' as const,
      playerId,
      amount,
      roundId: round.id,
    })),
    now,
  );
  return { state: assertBalanced(s), round: { ...round, drafts: {}, status: 'refunded' } };
}

function omit<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}
