import { paidPlaces } from '@/lib/economy';

/**
 * Milestone 6 "addictive extras": near misses, win streaks, audience bets and
 * head-to-head challenges. Types and pure helpers only; the state machine in
 * evening.ts drives them.
 */

export type ChallengeStatus =
  | 'pending' // sent, waiting for the other player
  | 'accepted' // both stakes are in escrow
  | 'declined'
  | 'expired' // betting closed before an answer
  | 'settled' // paid out after the game
  | 'refunded'; // tie or cancelled game

export interface Challenge {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  status: ChallengeStatus;
  winnerId: string | null;
}

export interface AudienceBet {
  targetId: string;
  amount: number;
}

export interface EveningExtras {
  /** Consecutive games each player finished with a profit. */
  streaks: Record<string, number>;
  /** Challenges of the current game. */
  challenges: Challenge[];
  /** Audience bets of the current game (players who did not bet on it). */
  audience: Record<string, AudienceBet>;
  /** Until when audience bets are accepted (host clock), null = closed. */
  audienceClosesAt: number | null;
}

export interface ExtrasResult {
  /** Bettors who missed the paid places by exactly one spot. */
  nearMiss: string[];
  audience: {
    bets: Record<string, AudienceBet>;
    payouts: Record<string, number>;
    refunded: boolean;
  } | null;
  challenges: Challenge[];
}

export function emptyExtras(): EveningExtras {
  return { streaks: {}, challenges: [], audience: {}, audienceClosesAt: null };
}

export const challengePoolId = (gameNumber: number, c: Pick<Challenge, 'id'>) =>
  `c${gameNumber}:${c.id}`;
export const audiencePoolId = (gameNumber: number) => `a${gameNumber}`;

/** Is the player tied up in an accepted challenge (or has one outgoing pending)? */
export function isInChallenge(challenges: ReadonlyArray<Challenge>, playerId: string): boolean {
  return challenges.some(
    (c) =>
      (c.status === 'accepted' && (c.fromId === playerId || c.toId === playerId)) ||
      (c.status === 'pending' && c.fromId === playerId),
  );
}

/**
 * The "so close!" players: among bettors, the ranking group that starts right
 * at the first unpaid place. Needs at least 2 bettors.
 */
export function computeNearMiss(
  bets: Readonly<Record<string, number>>,
  ranking: ReadonlyArray<ReadonlyArray<string>>,
): string[] {
  const bettors = Object.keys(bets).filter((id) => bets[id] > 0);
  if (bettors.length < 2) return [];
  const isBettor = new Set(bettors);
  const groups = ranking.map((g) => g.filter((id) => isBettor.has(id))).filter((g) => g.length > 0);
  const ranked = new Set(groups.flat());
  const unranked = bettors.filter((id) => !ranked.has(id));
  if (unranked.length) groups.push(unranked);

  const k = paidPlaces(bettors.length);
  let start = 0;
  for (const g of groups) {
    if (start >= k) return [...g];
    start += g.length;
  }
  return [];
}

/** Profit this game → streak + 1; anything else (loss, no bet) → back to 0. */
export function updateStreaks(
  streaks: Readonly<Record<string, number>>,
  playerIds: ReadonlyArray<string>,
  net: Readonly<Record<string, number>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of playerIds) out[id] = (net[id] ?? 0) > 0 ? (streaks[id] ?? 0) + 1 : 0;
  return out;
}

/** A streak of 2+ wins sets the avatar on fire. */
export const STREAK_ON_FIRE = 2;
