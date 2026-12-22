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
    prizePerPlayer: o.prizePerPlayer,
    share: o.winner === 'impostors' ? o.impostorShare : 1,
    stats: o.stats,
  };
}
