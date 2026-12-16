import { PublicCoinFlipState } from '@/lib/protocol';
import {
  CoinFlipError,
  CoinFlipState,
  CoinSide,
  coinFlipRanking,
  correctGuessers,
  guessCoin,
  startCoinFlip,
  tickCoinFlip,
} from './coinFlip';
import { GameModule } from './types';

const COIN_STAGE_SECONDS = {
  guessing: 'guessSeconds',
  flipping: 'flipSeconds',
  reveal: 'revealSeconds',
} as const;

export function toPublicCoinFlip(game: CoinFlipState, now: number): PublicCoinFlipState {
  const landed = game.stage === 'reveal' || game.stage === 'done';
  const results = landed ? game.results : game.results.slice(0, game.flip - 1);
  const key = game.stage === 'done' ? null : COIN_STAGE_SECONDS[game.stage];
  return {
    flip: game.flip,
    totalFlips: game.config.totalFlips,
    stage: game.stage,
    remainingMs: game.stageEndsAt === null ? null : Math.max(0, game.stageEndsAt - now),
    stageDurationMs: key ? Math.round(game.config[key] * 1000) : null,
    guessed: Object.keys(game.guesses),
    guesses: landed ? { ...game.guesses } : null,
    result: landed ? (game.results[game.flip - 1] ?? null) : null,
    results,
    correct: correctGuessers(game),
    scores: { ...game.scores },
  };
}

/** Phone action of the coin flip: a secret guess for the current flip. */
export interface CoinFlipAction {
  type: 'guess';
  flip: number;
  side: CoinSide;
}

/** Coin flip on the common game interface (the first game moved onto it). */
export const coinFlipModule: GameModule<CoinFlipState, PublicCoinFlipState, null> = {
  id: 'coin_flip',
  kind: 'ranked',
  minPlayers: 1,
  maxPlayers: 12,
  start: ({ playerIds, now }) => startCoinFlip(playerIds, now),
  onAction(state, playerId, action, ctx) {
    const a = action as Partial<CoinFlipAction> | null;
    if (!a || a.type !== 'guess') throw new CoinFlipError('BAD_SIDE');
    if (a.flip !== undefined && a.flip !== state.flip) throw new CoinFlipError('WRONG_STAGE');
    return guessCoin(state, playerId, a.side as CoinSide, ctx.now, ctx.rng, ctx.isConnected);
  },
  onTick: (state, ctx) => tickCoinFlip(state, ctx.now, ctx.rng),
  isDone: (state) => state.stage === 'done',
  outcome: (state) => ({ kind: 'ranked', ranking: coinFlipRanking(state) }),
  nextDeadline: (state) => state.stageEndsAt,
  publicView: (state, now) => toPublicCoinFlip(state, now),
  privateView: () => null,
  // Between flips (still guessing): leave now, ranked by the points so far.
  requestStop: (state) =>
    state.stage === 'guessing'
      ? { ...state, guesses: {}, stage: 'done', stageEndsAt: null }
      : { ...state, stopAfterRound: true },
};
