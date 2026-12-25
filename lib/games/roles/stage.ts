import {
  IMPOSTOR_MAX_ROUNDS,
  IMPOSTOR_NEXT_ROUND_SECONDS,
  IMPOSTOR_OVER_SECONDS,
} from '@/lib/economy/config';
import type { DetectiveSide, PublicMatch } from '@/lib/protocol/impostor';
import type { GameOutcome } from '../types';

/** Stage 13: small pieces both detective games share. */
export const HOST_ID = '__host__';
export const sec = (s: number): number => Math.round(s * 1000);

export class RolesError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'RolesError';
  }
}

/**
 * The prize goes to a side: all of it to the citizens, only `impostorShare` of it to
 * the impostors (the rest is never minted). No winner, no prize.
 */
export function sideOutcome(o: {
  playerIds: string[];
  impostors: string[];
  winner: 'citizens' | 'impostors' | null;
  prizePerPlayer: number;
  impostorShare: number;
  stats?: Record<string, Record<string, number>>;
}): GameOutcome {
  const won = (id: string) =>
    o.winner !== null && o.impostors.includes(id) === (o.winner === 'impostors');
  return {
    kind: 'prize',
    scores: Object.fromEntries(o.playerIds.map((id) => [id, won(id) ? 1 : 0])),
    split: 'side',
    prizePerPlayer: o.prizePerPlayer,
    share: o.winner === 'impostors' ? o.impostorShare : 1,
    stats: o.stats,
  };
}

/** How one round (one word, one question) of a longer game ended. */
export interface RoundResult {
  winner: DetectiveSide | null;
  impostors: string[];
  stats: Record<string, Record<string, number>>;
}

/** Several rounds in one game; missing in old backups (= a single round). */
export interface Rounds {
  /** How many the host picked, 1–IMPOSTOR_MAX_ROUNDS. */
  rounds?: number;
  /** The round being played, from 1. */
  match?: number;
  results?: RoundResult[];
}

export const roundsPicked = (raw: unknown): number => {
  const n = raw === undefined ? 1 : raw;
  if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > IMPOSTOR_MAX_ROUNDS)
    throw new RolesError('BAD_COUNT');
  return n as number;
};

export const moreRounds = (s: Rounds & { stopAfterRound?: boolean }): boolean =>
  !s.stopAfterRound && (s.match ?? 1) < (s.rounds ?? 1);

/** How long the end of a round stays up. */
export const overMs = (s: Rounds & { stopAfterRound?: boolean }): number =>
  sec(moreRounds(s) ? IMPOSTOR_NEXT_ROUND_SECONDS : IMPOSTOR_OVER_SECONDS);

const wonRound = (r: RoundResult, id: string) =>
  r.winner !== null && r.impostors.includes(id) === (r.winner === 'impostors');

export const publicMatch = (s: Rounds & { playerIds: string[] }): PublicMatch => ({
  no: s.match ?? 1,
  of: s.rounds ?? 1,
  wins: Object.fromEntries(
    s.playerIds.map((id) => [id, (s.results ?? []).filter((r) => wonRound(r, id)).length]),
  ),
});

/**
 * The prize of a game is the same however many rounds it has: each round is worth an
 * equal part of it, and goes to the side that won it exactly like a one-round game. A
 * round that was not played (the host left) or had no winner pays nothing.
 */
export function roundsOutcome(o: {
  playerIds: string[];
  rounds: number;
  results: RoundResult[];
  prizePerPlayer: number;
  impostorShare: number;
}): GameOutcome {
  const worth = (o.prizePerPlayer * o.playerIds.length) / o.rounds;
  const amounts: Record<string, number> = Object.fromEntries(o.playerIds.map((id) => [id, 0]));
  const scores = { ...amounts };
  const stats: Record<string, Record<string, number>> = {};
  for (const r of o.results) {
    const winners = o.playerIds.filter((id) => wonRound(r, id));
    const part = worth * (r.winner === 'impostors' ? o.impostorShare : 1);
    for (const id of winners) {
      amounts[id] += Math.floor(part / winners.length);
      scores[id] += 1;
    }
    for (const [id, row] of Object.entries(r.stats)) {
      const sum = (stats[id] ??= {});
      for (const [k, v] of Object.entries(row)) sum[k] = (sum[k] ?? 0) + v;
    }
  }
  return { kind: 'prize', scores, amounts, prizePerPlayer: o.prizePerPlayer, stats };
}
