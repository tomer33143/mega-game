import {
  addPlayer,
  BANKRUPT_WHEEL_PRIZES,
  BET_TIMER_SECONDS,
  BettingRound,
  confirmBet,
  createEconomy,
  draftBet,
  EconomyError,
  EconomyState,
  FINAL_GAME_CAP_MULTIPLIER,
  getBettors,
  injectChips,
  lockRound,
  openBettingRound,
  Ranking,
  refundRound,
  settleRankedRound,
} from '@/lib/economy';
import {
  CoinFlipState,
  CoinSide,
  coinFlipRanking,
  guessCoin,
  startCoinFlip,
  tickCoinFlip,
} from '@/lib/games/coinFlip';
import { Rng } from '@/lib/random';
import { GAME_CATALOG, GameId, getPlayableGames, pickGameOptions } from './games';
import { isWheelEligible, pickWheelPrize } from './wheel';

/**
 * Evening state machine (host only, pure):
 *
 *   lobby → choosing → betting → reveal → playing → results → [wheel] → choosing … → finished
 *
 * Every timed phase stores an absolute `phaseEndsAt` on the host clock; the host
 * calls `tick()` a few times a second and the machine advances on deadlines.
 * The whole state is JSON so it is backed up to localStorage after every change.
 */
export type EveningPhase =
  'lobby' | 'choosing' | 'betting' | 'reveal' | 'playing' | 'results' | 'wheel' | 'finished';

export interface EveningConfig {
  /** Number of games in the evening (the last one doubles the stakes). */
  totalGames: number;
  choiceSeconds: number;
  betSeconds: number;
  revealSeconds: number;
  resultsSeconds: number;
  /** Time a bankrupt player has to pull the wheel before it auto-spins. */
  wheelSeconds: number;
  /** How long the wheel result stays on screen. */
  wheelResultSeconds: number;
  /** How long the picked game stays on screen before betting opens. */
  pickedHoldSeconds: number;
}

export const DEFAULT_EVENING_CONFIG: EveningConfig = {
  totalGames: 5,
  choiceSeconds: 12,
  betSeconds: BET_TIMER_SECONDS,
  revealSeconds: 4,
  resultsSeconds: 8,
  wheelSeconds: 15,
  wheelResultSeconds: 12,
  pickedHoldSeconds: 2.5,
};

export const MIN_EVENING_GAMES = 1;
export const MAX_EVENING_GAMES = 10;

export interface GameChoice {
  options: GameId[];
  /** Previous pot winner, or null when the wheel picks right away. */
  chooserId: string | null;
  picked: GameId | null;
  pickedBy: 'player' | 'wheel' | null;
}

export interface GameResult {
  gameNumber: number;
  gameId: GameId;
  ranking: string[][];
  bets: Record<string, number>;
  payouts: Record<string, number>;
  net: Record<string, number>;
  potTotal: number;
  potWinnerId: string | null;
  refunded: boolean;
}

export interface WheelSpin {
  playerId: string;
  status: 'waiting' | 'spun';
  prizeIndex: number | null;
  chips: number | null;
  /** How hard the player pulled (0..1). Cosmetic: only changes how many turns the wheel makes. */
  power: number | null;
}

export interface WheelState {
  spinsUsed: Record<string, number>;
  lastSpinGame: Record<string, number>;
  queue: string[];
  current: WheelSpin | null;
}

export interface EveningState {
  version: 1;
  phase: EveningPhase;
  config: EveningConfig;
  playerIds: string[];
  /** 1-based number of the current game; 0 before the first game. */
  gameNumber: number;
  phaseEndsAt: number | null;
  economy: EconomyState;
  round: BettingRound | null;
  choice: GameChoice | null;
  currentGame: GameId | null;
  lastResult: GameResult | null;
  lastPotWinnerId: string | null;
  wheel: WheelState;
  /** State of the running game (null for the dummy game). Backed up with the evening. */
  game: CoinFlipState | null;
}

export interface TickContext {
  rng: Rng;
  isConnected: (playerId: string) => boolean;
}

export class EveningError extends Error {
  constructor(
    public readonly code:
      | 'WRONG_PHASE'
      | 'NOT_CHOOSER'
      | 'BAD_OPTION'
      | 'ALREADY_PICKED'
      | 'NOT_YOUR_SPIN'
      | 'UNKNOWN_PLAYER'
      | 'NOT_ENOUGH_PLAYERS',
  ) {
    super(code);
    this.name = 'EveningError';
  }
}

const sec = (s: number) => Math.round(s * 1000);

export function createEvening(config: Partial<EveningConfig> = {}): EveningState {
  return {
    version: 1,
    phase: 'lobby',
    config: { ...DEFAULT_EVENING_CONFIG, ...config },
    playerIds: [],
    gameNumber: 0,
    phaseEndsAt: null,
    economy: createEconomy(),
    round: null,
    choice: null,
    currentGame: null,
    lastResult: null,
    lastPotWinnerId: null,
    game: null,
    wheel: { spinsUsed: {}, lastSpinGame: {}, queue: [], current: null },
  };
}

export function clampTotalGames(n: number): number {
  return Math.min(MAX_EVENING_GAMES, Math.max(MIN_EVENING_GAMES, Math.round(n)));
}

export function isFinalGame(state: EveningState): boolean {
  return state.gameNumber > 0 && state.gameNumber === state.config.totalGames;
}

/** Lobby → first game choice. Every player gets a fresh 1,000-chip wallet. */
export function startEvening(
  state: EveningState,
  playerIds: string[],
  now: number,
  rng: Rng,
  config: Partial<EveningConfig> = {},
): EveningState {
  if (state.phase !== 'lobby') throw new EveningError('WRONG_PHASE');
  if (playerIds.length === 0) throw new EveningError('NOT_ENOUGH_PLAYERS');
  const fresh = createEvening({ ...state.config, ...config });
  fresh.config.totalGames = clampTotalGames(fresh.config.totalGames);
  let economy = fresh.economy;
  for (const id of playerIds) economy = addPlayer(economy, id, now);
  return enterChoosing({ ...fresh, playerIds: [...playerIds], economy }, now, rng);
}

function enterChoosing(state: EveningState, now: number, rng: Rng): EveningState {
  const options = pickGameOptions(rng, getPlayableGames());
  const chooserId =
    state.lastPotWinnerId && state.playerIds.includes(state.lastPotWinnerId)
      ? state.lastPotWinnerId
      : null;
  const next: EveningState = {
    ...state,
    phase: 'choosing',
    gameNumber: state.gameNumber + 1,
    round: null,
    currentGame: null,
    game: null,
    choice: { options, chooserId, picked: null, pickedBy: null },
    phaseEndsAt: now + sec(state.config.choiceSeconds),
  };
  // No previous pot winner (first game, or nobody bet): the wheel decides now.
  return chooserId ? next : wheelPicksGame(next, now, rng);
}

function wheelPicksGame(state: EveningState, now: number, rng: Rng): EveningState {
  const choice = state.choice!;
  const picked = choice.options[Math.floor(rng() * choice.options.length)];
  return {
    ...state,
    choice: { ...choice, picked, pickedBy: 'wheel' },
    phaseEndsAt: now + sec(state.config.pickedHoldSeconds),
  };
}

/** The previous pot winner picks one of the offered games. */
export function chooseGame(
  state: EveningState,
  playerId: string,
  gameId: GameId,
  now: number,
): EveningState {
  if (state.phase !== 'choosing' || !state.choice) throw new EveningError('WRONG_PHASE');
  if (state.choice.picked) throw new EveningError('ALREADY_PICKED');
  if (state.choice.chooserId !== playerId) throw new EveningError('NOT_CHOOSER');
  if (!state.choice.options.includes(gameId)) throw new EveningError('BAD_OPTION');
  return {
    ...state,
    choice: { ...state.choice, picked: gameId, pickedBy: 'player' },
    phaseEndsAt: now + sec(state.config.pickedHoldSeconds),
  };
}

function enterBetting(state: EveningState, now: number): EveningState {
  const gameId = state.choice!.picked!;
  let round = openBettingRound(state.economy, `g${state.gameNumber}`, {
    kind: GAME_CATALOG[gameId].kind,
    capMultiplier: isFinalGame(state) ? FINAL_GAME_CAP_MULTIPLIER : 1,
    eligible: state.playerIds,
  });
  // Bankrupt players cannot bet: they play for free and are "not betting".
  let economy = state.economy;
  for (const id of state.playerIds) {
    if ((economy.wallets[id] ?? 0) === 0)
      ({ state: economy, round } = confirmBet(economy, round, id, 0, now));
  }
  return {
    ...state,
    phase: 'betting',
    currentGame: gameId,
    economy,
    round,
    phaseEndsAt: now + sec(state.config.betSeconds),
  };
}

/**
 * A bet from a phone. `confirm: false` updates the slider draft; `confirm: true`
 * is the hold-to-lock (final). Throws EconomyError on an invalid bet.
 * When every connected player has locked, betting closes early.
 */
export function placeBet(
  state: EveningState,
  playerId: string,
  amount: number,
  confirm: boolean,
  now: number,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  if (state.phase !== 'betting' || !state.round) throw new EveningError('WRONG_PHASE');
  if (!state.playerIds.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
  if (!confirm) return { ...state, round: draftBet(state.economy, state.round, playerId, amount) };

  const { state: economy, round } = confirmBet(state.economy, state.round, playerId, amount, now);
  const next = { ...state, economy, round };
  const everyoneLocked = state.playerIds.every((id) => !isConnected(id) || id in round.locked);
  return everyoneLocked ? lockBets(next, now, isConnected) : next;
}

/** End of the bet timer: lock the round and reveal everything at once. */
export function lockBets(
  state: EveningState,
  now: number,
  isConnected: (playerId: string) => boolean,
): EveningState {
  if (state.phase !== 'betting' || !state.round) throw new EveningError('WRONG_PHASE');
  const { state: economy, round } = lockRound(state.economy, state.round, now, isConnected);
  return {
    ...state,
    economy,
    round,
    phase: 'reveal',
    phaseEndsAt: now + sec(state.config.revealSeconds),
  };
}

/** A coin-flip guess from a phone (secret, final). */
export function coinGuess(
  state: EveningState,
  playerId: string,
  side: CoinSide,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  if (state.phase !== 'playing' || !state.game) throw new EveningError('WRONG_PHASE');
  return { ...state, game: guessCoin(state.game, playerId, side, now, rng, isConnected) };
}

/** The game reports its final ranking (all players, bettors or not). */
export function finishGame(state: EveningState, ranking: Ranking, now: number): EveningState {
  if (state.phase !== 'playing' || !state.round) throw new EveningError('WRONG_PHASE');
  const settled = settleRankedRound(state.economy, state.round, ranking, now);
  const bets = getBettors(state.round);
  const potWinnerId = pickPotWinner(settled.result.payouts, ranking);
  return {
    ...state,
    economy: settled.state,
    round: settled.round,
    phase: 'results',
    phaseEndsAt: now + sec(state.config.resultsSeconds),
    lastPotWinnerId: potWinnerId,
    lastResult: {
      gameNumber: state.gameNumber,
      gameId: state.currentGame!,
      ranking: ranking.map((g) => [...g]),
      bets,
      payouts: settled.result.payouts,
      net: settled.result.net,
      potTotal: settled.result.potTotal,
      potWinnerId,
      refunded: false,
    },
  };
}

/** Host aborts the running game: every bet is refunded. */
export function cancelGame(state: EveningState, now: number): EveningState {
  if (!state.round || !['betting', 'reveal', 'playing'].includes(state.phase)) {
    throw new EveningError('WRONG_PHASE');
  }
  let { economy, round } = state;
  if (round.status === 'open')
    ({ state: economy, round } = lockRound(economy, round, now, () => false));
  const refunded = refundRound(economy, round, now);
  return {
    ...state,
    economy: refunded.state,
    round: refunded.round,
    phase: 'results',
    phaseEndsAt: now + sec(state.config.resultsSeconds),
    lastResult: {
      gameNumber: state.gameNumber,
      gameId: state.currentGame!,
      ranking: [],
      bets: getBettors(round),
      payouts: getBettors(round),
      net: Object.fromEntries(Object.keys(getBettors(round)).map((id) => [id, 0])),
      potTotal: 0,
      potWinnerId: null,
      refunded: true,
    },
  };
}

/**
 * The pot winner (who picks the next game) is the best-ranked bettor who got
 * something back. Inside a tie, the bigger payout wins, then ranking order.
 * A bigger payout alone does not make a winner: a 2nd-place big bettor may
 * just be getting their own side layer back.
 */
export function pickPotWinner(payouts: Record<string, number>, ranking: Ranking): string | null {
  const bettors = Object.keys(payouts);
  const groups = [
    ...ranking.map((g) => [...g]),
    bettors.filter((id) => !ranking.flat().includes(id)),
  ];
  for (const group of groups) {
    const candidates = group.filter((id) => (payouts[id] ?? 0) > 0);
    if (candidates.length === 0) continue;
    return candidates.reduce((best, id) => (payouts[id] > payouts[best] ? id : best));
  }
  return null;
}

function afterResults(state: EveningState, now: number, rng: Rng): EveningState {
  if (!isFinalGame(state)) {
    const queue = state.playerIds.filter((id) =>
      isWheelEligible({
        balance: state.economy.wallets[id] ?? 0,
        spinsUsed: state.wheel.spinsUsed[id] ?? 0,
        lastSpinGame: state.wheel.lastSpinGame[id],
        gameNumber: state.gameNumber,
      }),
    );
    if (queue.length > 0) {
      return startNextSpin({ ...state, phase: 'wheel', wheel: { ...state.wheel, queue } }, now);
    }
  }
  return nextGameOrFinish(state, now, rng);
}

function startNextSpin(state: EveningState, now: number): EveningState {
  const [playerId] = state.wheel.queue;
  return {
    ...state,
    wheel: {
      ...state.wheel,
      current: { playerId, status: 'waiting', prizeIndex: null, chips: null, power: null },
    },
    phaseEndsAt: now + sec(state.config.wheelSeconds),
  };
}

/**
 * How long the wheel result phase lasts: long enough for the ~7s spin plus a
 * moment to enjoy the prize, even for configs saved before the spin existed.
 */
export function wheelResultMs(config: EveningConfig): number {
  return Math.max(12, config.wheelResultSeconds) * 1000;
}

/** A bankrupt player pulls the wheel (or the host auto-spins at the deadline). */
export function spinWheel(
  state: EveningState,
  playerId: string,
  now: number,
  rng: Rng,
  power = 0.5,
): EveningState {
  if (state.phase !== 'wheel') throw new EveningError('WRONG_PHASE');
  const current = state.wheel.current;
  if (!current || current.playerId !== playerId || current.status !== 'waiting') {
    throw new EveningError('NOT_YOUR_SPIN');
  }
  const prizeIndex = pickWheelPrize(rng);
  const chips = BANKRUPT_WHEEL_PRIZES[prizeIndex].chips;
  const economy = injectChips(state.economy, playerId, chips, now, {
    prizeIndex,
    gameNumber: state.gameNumber,
  });
  return {
    ...state,
    economy,
    wheel: {
      ...state.wheel,
      spinsUsed: {
        ...state.wheel.spinsUsed,
        [playerId]: (state.wheel.spinsUsed[playerId] ?? 0) + 1,
      },
      lastSpinGame: { ...state.wheel.lastSpinGame, [playerId]: state.gameNumber },
      current: {
        playerId,
        status: 'spun',
        prizeIndex,
        chips,
        power: Number.isFinite(power) ? Math.min(1, Math.max(0, power)) : 0.5,
      },
    },
    phaseEndsAt: now + wheelResultMs(state.config),
  };
}

function nextGameOrFinish(state: EveningState, now: number, rng: Rng): EveningState {
  const cleared: EveningState = { ...state, wheel: { ...state.wheel, queue: [], current: null } };
  if (state.gameNumber >= state.config.totalGames) {
    return { ...cleared, phase: 'finished', phaseEndsAt: null, round: null, choice: null };
  }
  return enterChoosing(cleared, now, rng);
}

/** Advances the machine on deadlines. Safe to call as often as you like. */
export function tick(state: EveningState, now: number, ctx: TickContext): EveningState {
  if (state.phase === 'playing' && state.game) {
    const game = tickCoinFlip(state.game, now, ctx.rng);
    if (game.stage === 'done') return finishGame({ ...state, game }, coinFlipRanking(game), now);
    return game === state.game ? state : { ...state, game };
  }
  if (state.phaseEndsAt === null || now < state.phaseEndsAt) return state;
  switch (state.phase) {
    case 'choosing':
      return state.choice?.picked ? enterBetting(state, now) : wheelPicksGame(state, now, ctx.rng);
    case 'betting':
      return lockBets(state, now, ctx.isConnected);
    case 'reveal':
      // The game itself now runs until it reports a ranking (finishGame).
      return {
        ...state,
        phase: 'playing',
        phaseEndsAt: null,
        game: state.currentGame === 'coin_flip' ? startCoinFlip(state.playerIds, now) : null,
      };
    case 'results':
      return afterResults(state, now, ctx.rng);
    case 'wheel': {
      const current = state.wheel.current;
      if (current?.status === 'waiting') return spinWheel(state, current.playerId, now, ctx.rng);
      const queue = state.wheel.queue.slice(1);
      const next = { ...state, wheel: { ...state.wheel, queue, current: null } };
      return queue.length > 0 ? startNextSpin(next, now) : nextGameOrFinish(next, now, ctx.rng);
    }
    default:
      return state;
  }
}

/** Run `tick` until nothing changes (used after a TV refresh with stale deadlines). */
export function catchUp(state: EveningState, now: number, ctx: TickContext): EveningState {
  let current = state;
  for (let i = 0; i < 50; i++) {
    const next = tick(current, now, ctx);
    if (next === current) return current;
    current = next;
  }
  return current;
}

/**
 * Ends the evening and returns to the lobby. Wallets do not carry over: the
 * next evening starts everyone at 1,000 again.
 */
export function resetToLobby(state: EveningState): EveningState {
  return createEvening(state.config);
}

export { EconomyError };
