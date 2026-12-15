import {
  AUDIENCE_BET_MAX,
  AUDIENCE_BET_MIN,
  BANKRUPT_WHEEL_PRIZES,
  CHALLENGE_AMOUNTS,
  getBetCap,
  getMinBet,
} from '@/lib/economy';
import { correctGuessers, CoinFlipState } from '@/lib/games/coinFlip';
import {
  PROTOCOL_VERSION,
  PublicCoinFlipState,
  PublicEveningState,
  PublicGameInfo,
  WalletStateMessage,
} from '@/lib/protocol';
import { EveningState, getExtras, lateJoinChips, wheelResultMs } from './evening';
import { GAME_CATALOG, GameId } from './games';

const PHASE_SECONDS_KEY: Partial<Record<EveningState['phase'], keyof EveningState['config']>> = {
  choosing: 'choiceSeconds',
  betting: 'betSeconds',
  reveal: 'revealSeconds',
  results: 'resultsSeconds',
};

function gameInfo(id: GameId): PublicGameInfo {
  const g = GAME_CATALOG[id];
  return { id: g.id, name: g.name, emoji: g.emoji };
}

/** Chips a player had before the current round's bet (what the cap is based on). */
export function getBetBase(state: EveningState, playerId: string): number {
  const wallet = state.economy.wallets[playerId] ?? 0;
  const roundId = state.round?.id;
  const escrowed = roundId ? (state.economy.escrow[roundId]?.[playerId] ?? 0) : 0;
  return wallet + escrowed;
}

/**
 * What everyone may see. While betting is open, wallets show the pre-round
 * amount and bets show only "choosing"/"locked", so nothing leaks before the reveal.
 */
export function toPublicEvening(state: EveningState, now: number): PublicEveningState {
  const bettingOpen = state.phase === 'betting';
  const wallets: Record<string, number> = {};
  for (const id of state.playerIds) {
    wallets[id] = bettingOpen ? getBetBase(state, id) : (state.economy.wallets[id] ?? 0);
  }

  const round = state.round;
  const showRound = round && ['betting', 'reveal', 'playing', 'results'].includes(state.phase);
  let betting: PublicEveningState['betting'] = null;
  if (round && showRound) {
    const status: Record<string, 'choosing' | 'locked'> = {};
    for (const id of state.playerIds) status[id] = id in round.locked ? 'locked' : 'choosing';
    const amounts = bettingOpen
      ? null
      : Object.fromEntries(state.playerIds.map((id) => [id, round.locked[id] ?? 0]));
    betting = {
      roundId: round.id,
      capMultiplier: round.capMultiplier,
      status,
      amounts,
      pot: amounts ? Object.values(amounts).reduce((a, b) => a + b, 0) : null,
    };
  }

  const secondsKey = PHASE_SECONDS_KEY[state.phase];
  let phaseDurationMs = secondsKey ? Math.round((state.config[secondsKey] as number) * 1000) : null;
  if (state.phase === 'choosing' && state.choice?.picked) {
    phaseDurationMs = Math.round(state.config.pickedHoldSeconds * 1000);
  }
  if (state.phase === 'wheel') {
    phaseDurationMs =
      state.wheel.current?.status === 'spun'
        ? wheelResultMs(state.config)
        : Math.round(state.config.wheelSeconds * 1000);
  }

  const r = state.lastResult;
  return {
    phase: state.phase,
    gameNumber: state.gameNumber,
    totalGames: state.config.totalGames,
    isFinalGame: state.gameNumber === state.config.totalGames,
    remainingMs: state.phaseEndsAt === null ? null : Math.max(0, state.phaseEndsAt - now),
    phaseDurationMs,
    wallets,
    pendingIds: state.pendingIds ?? [],
    lateJoinChips: lateJoinChips(state),
    currentGame: state.currentGame ? gameInfo(state.currentGame) : null,
    choice: state.choice
      ? {
          options: state.choice.options.map(gameInfo),
          chooserId: state.choice.chooserId,
          picked: state.choice.picked,
          pickedBy: state.choice.pickedBy,
        }
      : null,
    betting,
    result:
      r && ['results', 'wheel'].includes(state.phase)
        ? {
            gameNumber: r.gameNumber,
            game: gameInfo(r.gameId),
            ranking: r.ranking,
            bets: r.bets,
            payouts: r.payouts,
            net: r.net,
            potTotal: r.potTotal,
            potWinnerId: r.potWinnerId,
            refunded: r.refunded,
            extras: r.extras ?? null,
          }
        : null,
    wheel:
      state.phase === 'wheel'
        ? {
            queue: state.wheel.queue,
            current: state.wheel.current,
            prizes: BANKRUPT_WHEEL_PRIZES.map((p) => p.chips),
            chances: BANKRUPT_WHEEL_PRIZES.map((p) => p.chance),
          }
        : null,
    coinFlip: state.phase === 'playing' && state.game ? toPublicCoinFlip(state.game, now) : null,
    extras: toPublicExtras(state, now),
  };
}

function toPublicExtras(state: EveningState, now: number): PublicEveningState['extras'] {
  const x = getExtras(state);
  const inGame = ['betting', 'reveal', 'playing'].includes(state.phase);
  const open =
    (state.phase === 'reveal' || state.phase === 'playing') &&
    x.audienceClosesAt !== null &&
    now < x.audienceClosesAt;
  return {
    streaks: { ...x.streaks },
    challenges: inGame ? x.challenges.map((c) => ({ ...c })) : [],
    audience: {
      open,
      remainingMs: open && x.audienceClosesAt !== null ? x.audienceClosesAt - now : null,
      bets: inGame ? { ...x.audience } : {},
      min: AUDIENCE_BET_MIN,
      max: AUDIENCE_BET_MAX,
    },
    challengeAmounts: [...CHALLENGE_AMOUNTS],
  };
}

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

/** Private wallet view for one player. */
export function toWalletState(state: EveningState, playerId: string): WalletStateMessage {
  const round = state.phase === 'betting' ? state.round : null;
  const betBase = getBetBase(state, playerId);
  const multiplier = state.round?.capMultiplier ?? 1;
  return {
    v: PROTOCOL_VERSION,
    type: 'WALLET_STATE',
    playerId,
    balance: state.economy.wallets[playerId] ?? 0,
    roundId: state.round?.id ?? null,
    betBase,
    minBet: getMinBet(betBase),
    maxBet: getBetCap(betBase, multiplier),
    lockedBet: state.round && playerId in state.round.locked ? state.round.locked[playerId] : null,
    draft: round?.drafts[playerId] ?? null,
  };
}
