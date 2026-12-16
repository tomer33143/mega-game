import { Rng } from '@/lib/random';

/**
 * Coin flip (heads = "עץ", tails = "פלי"): the test game of stage 2.
 * 3 flips; before each flip every player secretly picks a side on the phone.
 * Each correct guess is a point; the ranking is by points (ties are common —
 * that is the point: it exercises ties, top half and side pots).
 *
 * Pure state machine driven by the host. The flip result is decided on the
 * host with the injected rng (crypto.getRandomValues in production).
 */
export type CoinSide = 'heads' | 'tails';

export const COIN_SIDE_LABEL: Record<CoinSide, string> = { heads: 'עץ', tails: 'פלי' };

export type CoinFlipStage = 'guessing' | 'flipping' | 'reveal' | 'done';

export interface CoinFlipConfig {
  totalFlips: number;
  guessSeconds: number;
  /** Length of the TV toss animation. */
  flipSeconds: number;
  revealSeconds: number;
}

export const DEFAULT_COIN_FLIP_CONFIG: CoinFlipConfig = {
  totalFlips: 3,
  guessSeconds: 10,
  flipSeconds: 6,
  revealSeconds: 4,
};

export interface CoinFlipState {
  kind: 'coin_flip';
  config: CoinFlipConfig;
  playerIds: string[];
  /** 1-based number of the current flip. */
  flip: number;
  stage: CoinFlipStage;
  stageEndsAt: number | null;
  /** Guesses for the current flip (final once made). */
  guesses: Record<string, CoinSide>;
  /** Result of each flip so far (the current one is set when the toss starts). */
  results: CoinSide[];
  /** Guesses of every finished flip, for the TV recap and the ledger. */
  history: Array<Record<string, CoinSide>>;
  scores: Record<string, number>;
  /** Stage 4.5: the host asked to leave after this flip. */
  stopAfterRound?: boolean;
}

export class CoinFlipError extends Error {
  constructor(
    public readonly code: 'WRONG_STAGE' | 'ALREADY_GUESSED' | 'NOT_PLAYING' | 'BAD_SIDE',
  ) {
    super(code);
    this.name = 'CoinFlipError';
  }
}

const ms = (s: number) => Math.round(s * 1000);

export function startCoinFlip(
  playerIds: string[],
  now: number,
  config: Partial<CoinFlipConfig> = {},
): CoinFlipState {
  const cfg = { ...DEFAULT_COIN_FLIP_CONFIG, ...config };
  return {
    kind: 'coin_flip',
    config: cfg,
    playerIds: [...playerIds],
    flip: 1,
    stage: 'guessing',
    stageEndsAt: now + ms(cfg.guessSeconds),
    guesses: {},
    results: [],
    history: [],
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
  };
}

/** Toss the coin with the host's crypto rng. */
export function tossCoin(rng: Rng): CoinSide {
  return rng() < 0.5 ? 'heads' : 'tails';
}

function startToss(state: CoinFlipState, now: number, rng: Rng): CoinFlipState {
  return {
    ...state,
    stage: 'flipping',
    results: [...state.results, tossCoin(rng)],
    stageEndsAt: now + ms(state.config.flipSeconds),
  };
}

/**
 * A secret guess from a phone. Final once made. When every connected player
 * has guessed, the toss starts right away.
 */
export function guessCoin(
  state: CoinFlipState,
  playerId: string,
  side: CoinSide,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): CoinFlipState {
  if (state.stage !== 'guessing') throw new CoinFlipError('WRONG_STAGE');
  if (!state.playerIds.includes(playerId)) throw new CoinFlipError('NOT_PLAYING');
  if (side !== 'heads' && side !== 'tails') throw new CoinFlipError('BAD_SIDE');
  if (playerId in state.guesses) throw new CoinFlipError('ALREADY_GUESSED');
  const next = { ...state, guesses: { ...state.guesses, [playerId]: side } };
  const everyone = next.playerIds.every((id) => id in next.guesses || !isConnected(id));
  return everyone ? startToss(next, now, rng) : next;
}

export function tickCoinFlip(state: CoinFlipState, now: number, rng: Rng): CoinFlipState {
  if (state.stageEndsAt === null || now < state.stageEndsAt) return state;
  switch (state.stage) {
    case 'guessing':
      return startToss(state, now, rng);
    case 'flipping': {
      const result = state.results[state.results.length - 1];
      const scores = { ...state.scores };
      for (const [id, side] of Object.entries(state.guesses)) if (side === result) scores[id] += 1;
      return {
        ...state,
        stage: 'reveal',
        scores,
        stageEndsAt: now + ms(state.config.revealSeconds),
      };
    }
    case 'reveal': {
      const history = [...state.history, state.guesses];
      if (state.flip >= state.config.totalFlips || state.stopAfterRound) {
        return { ...state, history, guesses: {}, stage: 'done', stageEndsAt: null };
      }
      return {
        ...state,
        history,
        guesses: {},
        flip: state.flip + 1,
        stage: 'guessing',
        stageEndsAt: now + ms(state.config.guessSeconds),
      };
    }
    default:
      return state;
  }
}

/** Ranking by points, ties grouped. */
export function coinFlipRanking(state: CoinFlipState): string[][] {
  const byScore = new Map<number, string[]>();
  for (const id of state.playerIds) {
    const s = state.scores[id] ?? 0;
    byScore.set(s, [...(byScore.get(s) ?? []), id]);
  }
  return [...byScore.entries()].sort((a, b) => b[0] - a[0]).map(([, ids]) => ids);
}

/** Players who guessed right on the current (revealed) flip. */
export function correctGuessers(state: CoinFlipState): string[] {
  const result = state.results[state.flip - 1];
  if (!result || (state.stage !== 'reveal' && state.stage !== 'done')) return [];
  return Object.entries(state.guesses)
    .filter(([, side]) => side === result)
    .map(([id]) => id);
}
