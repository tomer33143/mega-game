import {
  addPlayer,
  exitPlayer,
  audiencePayouts,
  AUDIENCE_BET_MAX,
  AUDIENCE_BET_MIN,
  AUDIENCE_BET_SECONDS,
  challengePayouts,
  refundSidePool,
  settleSidePool,
  stakeSide,
  appendLedger,
  BET_TIMER_SECONDS,
  BUY_IN_MAX,
  BUY_IN_MIN,
  BUY_IN_SECONDS,
  buyIn,
  cashOutTable,
  FINAL_GAME_BUY_IN_MULTIPLIER,
  GAME_VOTE_SECONDS,
  CHALLENGE_AMOUNTS,
  BettingRound,
  confirmBet,
  createEconomy,
  draftBet,
  EconomyError,
  EconomyState,
  FINAL_GAME_CAP_MULTIPLIER,
  getBettors,
  getEscrowed,
  injectChips,
  LATE_JOIN_MAX_CHIPS,
  LATE_JOIN_MIN_CHIPS,
  lockRound,
  openBettingRound,
  Ranking,
  refundRound,
  settleRankedRound,
  awardChips,
  awardTriviaPrize,
  houseBet,
  houseSettle,
  openHouseStakes,
  WHEEL_MEDIAN_BASE,
} from '@/lib/economy';
import { DummyPureState } from '@/lib/games/dummyPure';
import { getGameModule } from '@/lib/games/registry';
import { noteNight, type NightStats } from './night';
import { GameOutcome, HouseEffect } from '@/lib/games/types';
import { Rng } from '@/lib/random';
import {
  GAME_CATALOG,
  GameId,
  getPlayableGames,
  isBotId,
  peopleOnly,
  unavailableReason,
  wheelPick,
} from './games';
import {
  audiencePoolId,
  Challenge,
  challengePoolId,
  computeNearMiss,
  EveningExtras,
  emptyExtras,
  ExtrasResult,
  isInChallenge,
} from './extras';
import type { GameLengths } from './plan';
import { gamePot, momentBonuses, splitByPlace, splitPrizeWithFloor } from './prize';
import {
  canStake,
  moveTable,
  openTableWallets,
  stakeWallets,
  TableWallets,
  winRoom,
  winRooms,
} from './tableWallet';
import {
  awakeIn,
  closeFullGame,
  finishFull,
  fullAdvance,
  fullBoost,
  noteLength,
  cancelDuel,
  duelGameOver,
  FullEvening,
  fullNext,
  fullPicked,
  isDuelGame,
  tickFull,
} from './full';
import { isWheelEligible, median, pickWheelPrize, scaledWheelPrizes } from './wheel';

/**
 * Evening state machine (host only, pure):
 *
 *   lobby → choosing ─┬─ ranked: betting → reveal ─┬→ playing → results → [wheel] → choosing … → finished
 *                     ├─ pure:   buyin ────────────┤
 *                     └─ house / prize ────────────┘
 *
 * In `choosing` the host picks the next game (stage 4; `chooser: 'vote'` keeps
 * the stage 3 vote with the wheel for ties). Ranked games take
 * secret bets into a pot split by ranking; pure gambling games (poker) take a
 * buy-in from the wallet and cash out each player's final stack.
 *
 * Every timed phase stores an absolute `phaseEndsAt` on the host clock; the host
 * calls `tick()` a few times a second and the machine advances on deadlines.
 * The whole state is JSON so it is backed up to localStorage after every change.
 */
export type EveningPhase =
  | 'lobby'
  | 'choosing'
  | 'betting'
  | 'buyin'
  | 'reveal'
  | 'playing'
  | 'results'
  | 'wheel'
  /** Stage 20, the full evening: a duel around its game, and the break in the middle. */
  | 'duel'
  | 'halftime'
  | 'finished';

/** State of the running game: every game state carries its GameId as `kind`. */
export type AnyGameState = DummyPureState | { kind: string };

export interface EveningConfig {
  /**
   * Number of games in the evening (the last one doubles the stakes).
   * 0 = no limit: the evening runs until the host marks a last game or ends it.
   */
  totalGames: number;
  /**
   * No countdown between games: the vote closes when every connected player voted,
   * and the results stay until every connected player tapped "continue" (or the
   * host moves on). The TV uses this; tests and simulations keep the timers.
   */
  waitForPlayers?: boolean;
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
  /** How long the game wheel spins when it decides (tie, or nobody voted). */
  wheelPickSeconds: number;
  /** Buy-in phase of pure gambling games. */
  buyinSeconds: number;
  /** Pure games: how long spectators may place audience bets after the start. */
  pureAudienceSeconds: number;
  /** Override of the offered games (tests and simulations); default: every available game. */
  gamePool?: GameId[];
  /**
   * Who picks the next game: 'host' (stage 4, the TV) or 'vote' (stage 3: everyone
   * votes, the wheel breaks ties). Missing = 'vote', so old backups and tests keep it.
   */
  chooser?: 'host' | 'vote';
  /**
   * Stage 7.5: after the host picks, the rules of the game stay on the TV until the
   * host presses "start the game" (`hostStartGame`). Missing = no gate (tests, old backups).
   */
  rulesGate?: boolean;
}

export const DEFAULT_EVENING_CONFIG: EveningConfig = {
  totalGames: 5,
  choiceSeconds: GAME_VOTE_SECONDS,
  betSeconds: BET_TIMER_SECONDS,
  revealSeconds: 4,
  resultsSeconds: 8,
  wheelSeconds: 15,
  wheelResultSeconds: 12,
  pickedHoldSeconds: 2.5,
  wheelPickSeconds: 4.5,
  buyinSeconds: BUY_IN_SECONDS,
  pureAudienceSeconds: 30,
};

export const MIN_EVENING_GAMES = 1;
export const MAX_EVENING_GAMES = 10;

/** The vote on the next game (stage 3: everyone votes, the wheel breaks ties). */
export interface GameChoice {
  /** Every game of the build, in catalog order. */
  options: GameId[];
  /** Games that cannot be picked right now, with the reason shown on the card. */
  disabled: Partial<Record<GameId, string>>;
  /** playerId → game. A player may change the vote until the timer ends. */
  votes: Record<string, GameId>;
  picked: GameId | null;
  pickedBy: 'vote' | 'wheel' | 'host' | 'player' | null;
  /** The games the wheel chose between (a tie, or nobody voted). */
  wheelFrom: GameId[] | null;
  /** Stage 7.5: the picked game's rules are on the TV until the host starts it. */
  rules?: boolean;
  /** Stage 20: a vote on three cards; this one of `options` is closed until it is picked. */
  mystery?: GameId | null;
  /** Stage 20: the last place's power in this vote. A veto comes before the vote. */
  power?: { id: string; kind: 'double' | 'veto'; used?: boolean; removed?: GameId } | null;
  /** Stage 20: no vote, this player picks from every game. */
  picker?: { id: string; why: 'leader' | 'power' | 'crown' } | null;
  /** Stage 20: players who played their joker on this game. */
  jokers?: string[];
  /** Stage 20: "עוד פעם!", the same game again. */
  again?: boolean;
}

/** Seating of a pure gambling game (buy-in phase and while it runs). */
export interface PureTable {
  /** Escrow bucket of the table in the economy. */
  id: string;
  gameId: GameId;
  /** Players offered a seat (chips in the wallet, the richest when the table is full). */
  seated: string[];
  /** Players without a seat this game. */
  spectators: string[];
  /** Buy-in limits per seated player. */
  min: Record<string, number>;
  max: Record<string, number>;
  /** Slider values (not final). */
  drafts: Record<string, number>;
  /** Locked buy-ins (final). */
  confirmed: Record<string, number>;
  /** Chips actually bought in, once the buy-in closed. */
  buyIns: Record<string, number>;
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
  /** A pure gambling game: bets = buy-ins, payouts = final stacks. */
  pure?: boolean;
  /**
   * Stage 4: how the chips moved. 'house': bets = everything wagered against the
   * house, payouts = everything it paid back. 'prize': bets = 0, payouts = prize shares.
   */
  mode?: 'ranked' | 'pure' | 'house' | 'prize';
  /** Prize games: points per player. */
  scores?: Record<string, number>;
  /** Stage 20: what came on top of the pot (already inside `payouts`), per player. */
  bonuses?: Record<string, GameBonus>;
  /** Near misses, audience bets and challenges of this game (M6). */
  extras?: ExtrasResult;
}

/** Chips on top of the pot: beautiful moments, a joker, a bounty. */
export interface GameBonus {
  moment?: number;
  joker?: number;
  bounty?: number;
}

/** Stage 20: what the full evening put on the running game. */
export interface GameBoost {
  /** The pot is this many times the usual one (the mystery card: 2). */
  pot?: number;
  /** Players whose own share of the pot is doubled. */
  jokers?: string[];
  /** Everyone who finishes above this player gets `chips`. */
  bounty?: { on: string; chips: number };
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
  /** Stage 20: every prize is multiplied by this (median chips ÷ 1,000, at least 1). */
  factor?: number;
  /** Stage 20: the spins of halftime. They do not count against the three of the evening. */
  bonus?: boolean;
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
  game: AnyGameState | null;
  /** House games: everyone's table wallet and win cap (stage 20). */
  tables?: TableWallets | null;
  /** Stage 20: what the full evening put on the running game. */
  boost?: GameBoost | null;
  /** Pure gambling games: the table (buy-ins). */
  table?: PureTable | null;
  /** The game played last (for "no repeat"). */
  lastPlayed?: GameId | null;
  /**
   * Who is in the running game. A phone that is asleep when the game starts only
   * watches (stage 9). Missing = everyone (old backups).
   */
  gamePlayers?: string[] | null;
  /** M6 extras. Optional so evenings backed up before M6 still restore. */
  extras?: EveningExtras;
  /** Players who joined mid-evening; they enter at the next betting phase. */
  pendingIds?: string[];
  /** The host marked this game number as the last one ("all or nothing"). */
  finalAt?: number | null;
  /** Players who tapped "continue" on the results of `game` (waitForPlayers mode). */
  ready?: { game: number; ids: string[] } | null;
  /** Games played, wins and the biggest win so far (`night.ts`). */
  night?: NightStats | null;
  /** Stage 20: when the running game was entered (host clock). */
  gameStartedAt?: number | null;
  /** Stage 20: how long the last games of each kind took here (kept by the TV). */
  lengths?: GameLengths;
  /** Stage 20: the host ended the running game early. */
  cut?: boolean;
  /** Stage 20: taken out of this game by the host ("להוציא מהמשחק הזה"). */
  benched?: string[];
  /** Stage 20: the full evening (`lib/evening/full.ts`), when one is on. */
  full?: FullEvening | null;
  /** Stage 7.5: the host paused the game ("עצור"): no clock moves, no action counts. */
  paused?: { at: number } | null;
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
      | 'BAD_ACTION'
      | 'ALREADY_PICKED'
      | 'NOT_YOUR_SPIN'
      | 'UNKNOWN_PLAYER'
      | 'NOT_ENOUGH_PLAYERS'
      | 'BAD_TARGET'
      | 'BAD_AMOUNT'
      | 'ALREADY_PLACED'
      | 'NOT_ALLOWED'
      | 'UNKNOWN_CHALLENGE'
      | 'GAME_DISABLED'
      | 'NOT_SEATED'
      | 'NOT_HOST_PICK'
      | 'CLOSED'
      | 'PAUSED',
  ) {
    super(code);
    this.name = 'EveningError';
  }
}

export const sec = (s: number) => Math.round(s * 1000);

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
    extras: emptyExtras(),
  };
}

export function getExtras(state: EveningState): EveningExtras {
  return state.extras ?? emptyExtras();
}

/** 0 stays 0 (no limit); anything else is clamped to the allowed range. */
export function clampTotalGames(n: number): number {
  if (n === 0) return 0;
  return Math.min(MAX_EVENING_GAMES, Math.max(MIN_EVENING_GAMES, Math.round(n)));
}

/** The game number that ends the evening, or null while there is no end yet. */
export function lastGameNumber(state: EveningState): number | null {
  if (state.finalAt) return state.finalAt;
  return state.config.totalGames > 0 ? state.config.totalGames : null;
}

export function isFinalGame(state: EveningState): boolean {
  return state.gameNumber > 0 && state.gameNumber === lastGameNumber(state);
}

/**
 * Host: "the next game is the last one" (all or nothing). While the vote for a game
 * is still open, that game becomes the last; otherwise the one after it.
 * Calling it again cancels.
 */
export function toggleFinalGame(state: EveningState): EveningState {
  if (state.phase === 'lobby' || state.phase === 'finished') return state;
  if (state.finalAt) return { ...state, finalAt: null };
  const target =
    state.phase === 'choosing' && !state.choice?.picked ? state.gameNumber : state.gameNumber + 1;
  return { ...state, finalAt: target };
}

const waiting = (state: EveningState) => !!state.config.waitForPlayers;

/** Results stay up until everyone continues (waitForPlayers) or for `resultsSeconds`. */
export function resultsDeadline(state: EveningState, now: number): number | null {
  return waiting(state) ? null : now + sec(state.config.resultsSeconds);
}

/** A player tapped "continue" on the results screen. */
export function readyNext(
  state: EveningState,
  playerId: string,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  isConnected = awakeIn(state, isConnected);
  if (state.phase !== 'results' && state.phase !== 'halftime')
    throw new EveningError('WRONG_PHASE');
  if (!state.playerIds.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
  const prev = state.ready?.game === state.gameNumber ? state.ready.ids : [];
  if (prev.includes(playerId)) return state;
  const next = { ...state, ready: { game: state.gameNumber, ids: [...prev, playerId] } };
  return everyoneReady(next, isConnected) ? moveOn(next, now, rng, isConnected) : next;
}

function moveOn(state: EveningState, now: number, rng: Rng, isConnected: (id: string) => boolean) {
  return state.phase === 'halftime'
    ? fullNext(state, now, rng, isConnected)
    : afterResults(state, now, rng, isConnected);
}

function everyoneReady(state: EveningState, isConnected: (id: string) => boolean): boolean {
  const ids = state.ready?.game === state.gameNumber ? state.ready.ids : [];
  const online = state.playerIds.filter(isConnected);
  return online.length > 0 && online.every((id) => ids.includes(id));
}

function everyoneVoted(state: EveningState, isConnected: (id: string) => boolean): boolean {
  const votes = state.choice?.votes ?? {};
  const online = state.playerIds.filter(isConnected);
  return online.length > 0 && Object.keys(votes).length > 0 && online.every((id) => id in votes);
}

/**
 * Host: move on without waiting (close the vote now, or leave the results).
 * Does nothing in phases that run on their own.
 */
export function hostAdvance(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean = () => true,
): EveningState {
  isConnected = awakeIn(state, isConnected);
  const forced = fullAdvance(state, now, rng, isConnected);
  if (forced) return forced;
  if (state.phase === 'choosing' && state.choice && !state.choice.picked && !hostPicks(state))
    return resolveChoice(state, now, rng);
  if (state.phase === 'results' || state.phase === 'halftime')
    return moveOn(state, now, rng, isConnected);
  return state;
}

/**
 * The TV broke twice in a row on this screen: leave it. A running game is called off (every
 * bet goes back), a picked one is put back, and the results are passed.
 */
export function skipBroken(state: EveningState, now: number, rng: Rng): EveningState {
  let s = state.paused ? hostResume(state, now) : state;
  if (['betting', 'reveal', 'buyin', 'playing'].includes(s.phase)) s = cancelGame(s, now);
  if (s.phase === 'choosing' && s.choice?.rules) return hostUnpickGame(s);
  return hostAdvance(s, now, rng);
}

const hostPicks = (state: EveningState) => !state.full && state.config.chooser === 'host';

/**
 * Stage 4: the host picks the next game on the TV (mouse or keyboard). The pick
 * stays on screen for a moment, then the game starts.
 */
export function hostPickGame(state: EveningState, gameId: GameId, now: number): EveningState {
  if (state.phase !== 'choosing' || !state.choice) throw new EveningError('WRONG_PHASE');
  if (state.choice.picked) throw new EveningError('ALREADY_PICKED');
  if (!state.choice.options.includes(gameId)) throw new EveningError('BAD_OPTION');
  if (state.choice.disabled?.[gameId]) throw new EveningError('GAME_DISABLED');
  // Stage 7.5: with the rules gate the game waits for "start the game".
  const gate = !!state.config.rulesGate;
  return {
    ...state,
    choice: { ...state.choice, picked: gameId, pickedBy: 'host', wheelFrom: null, rules: gate },
    phaseEndsAt: gate ? null : now + sec(state.config.pickedHoldSeconds),
  };
}

/** Stage 7.5: the host read the rules out and pressed "start the game". */
export function hostStartGame(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  isConnected = awakeIn(state, isConnected);
  if (state.phase !== 'choosing' || !state.choice?.picked) throw new EveningError('WRONG_PHASE');
  if (!state.choice.rules) throw new EveningError('WRONG_PHASE');
  return enterGame({ ...state, choice: { ...state.choice, rules: false } }, now, rng, isConnected);
}

/** Stage 7.5: from the rules screen back to the picker (another game). */
export function hostUnpickGame(state: EveningState): EveningState {
  if (state.phase !== 'choosing' || !state.choice?.picked || !state.choice.rules || state.full)
    throw new EveningError('WRONG_PHASE');
  return {
    ...state,
    choice: { ...state.choice, picked: null, pickedBy: null, rules: false },
    phaseEndsAt: null,
  };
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
  void rng;
  return enterChoosing(
    { ...fresh, playerIds: [...playerIds], economy, lengths: state.lengths },
    now,
  );
}

/** The games offered by this evening (catalog, or the config override). */
export function gamePool(state: EveningState): GameId[] {
  // Each game once, even if a config lists it twice (a picker card per game).
  return Array.from(new Set(state.config.gamePool ?? getPlayableGames()));
}

/**
 * Which games cannot be picked right now and why. Stage 6.5: only players who are
 * connected count (a sleeping phone would make a game look open that then gets stuck).
 */
export function disabledGames(
  state: EveningState,
  options: GameId[],
  isConnected: (playerId: string) => boolean,
): Partial<Record<GameId, string>> {
  const awake = state.playerIds.filter((id) => isConnected(id));
  const withChips = awake.filter((id) => (state.economy.wallets[id] ?? 0) > 0).length;
  const disabled: Partial<Record<GameId, string>> = {};
  for (const id of options) {
    const reason = unavailableReason(id, {
      players: awake.length,
      withChips,
      people: awake.filter((p) => !isBotId(p)).length,
      // A bot still waiting to come in counts too: it enters when the game starts.
      bots: [...state.playerIds, ...(state.pendingIds ?? [])].filter(isBotId).length,
    });
    if (reason) disabled[id] = reason;
  }
  // Never leave nothing to pick: fall back to the games without a wallet requirement.
  if (options.every((id) => disabled[id])) {
    for (const id of options)
      if (
        ['ranked', 'prize'].includes(GAME_CATALOG[id].kind) &&
        GAME_CATALOG[id].botsSupported !== false
      )
        delete disabled[id];
  }
  return disabled;
}

/** While the host is picking: keep the greyed-out games in step with who is connected. */
function refreshChoice(
  state: EveningState,
  isConnected: (playerId: string) => boolean,
): EveningState {
  const choice = state.choice;
  if (state.phase !== 'choosing' || !choice || choice.picked) return state;
  const disabled = disabledGames(state, choice.options, isConnected);
  const before = choice.disabled ?? {};
  const same =
    Object.keys(disabled).length === Object.keys(before).length &&
    choice.options.every((id) => disabled[id] === before[id]);
  return same ? state : { ...state, choice: { ...choice, disabled } };
}

function enterChoosing(prev: EveningState, now: number): EveningState {
  const state = admitLateJoiners(prev, now);
  const options = gamePool(state);
  const disabled = disabledGames(state, options, () => true);
  return {
    ...state,
    phase: 'choosing',
    gameNumber: state.gameNumber + 1,
    round: null,
    table: null,
    currentGame: null,
    game: null,
    choice: { options, disabled, votes: {}, picked: null, pickedBy: null, wheelFrom: null },
    ready: null,
    benched: [],
    phaseEndsAt: waiting(state) ? null : now + sec(state.config.choiceSeconds),
  };
}

/** Timer ran out in host mode (simulations only; the TV waits): a random enabled game. */
function autoHostPick(state: EveningState, now: number, rng: Rng): EveningState {
  const enabled = enabledGames(state.choice!);
  return hostPickGame(state, wheelPick(rng, enabled.length ? enabled : state.choice!.options), now);
}

/** Games that can be picked right now. */
export function enabledGames(choice: GameChoice): GameId[] {
  const disabled = choice.disabled ?? {};
  return choice.options.filter((id) => !disabled[id]);
}

/** Count the votes: most votes wins; a tie (or no vote at all) goes to the wheel. */
function resolveChoice(prev: EveningState, now: number, rng: Rng): EveningState {
  const state = prev.full ? fullPicked(prev) : prev;
  const choice = state.choice!;
  const enabled = enabledGames(choice);
  const counts = new Map<GameId, number>();
  for (const [voter, gameId] of Object.entries(choice.votes ?? {})) {
    if (state.playerIds.includes(voter) && enabled.includes(gameId))
      counts.set(
        gameId,
        (counts.get(gameId) ?? 0) +
          (choice.power?.kind === 'double' && choice.power.id === voter ? 2 : 1),
      );
  }
  const top = Math.max(0, ...counts.values());
  const leaders = top > 0 ? enabled.filter((id) => counts.get(id) === top) : enabled;
  const pool = leaders.length ? leaders : choice.options;
  if (pool.length === 1) {
    return {
      ...state,
      choice: { ...choice, picked: pool[0], pickedBy: top > 0 ? 'vote' : 'wheel', wheelFrom: null },
      phaseEndsAt: now + sec(state.config.pickedHoldSeconds),
    };
  }
  return {
    ...state,
    choice: { ...choice, picked: wheelPick(rng, pool), pickedBy: 'wheel', wheelFrom: pool },
    phaseEndsAt: now + sec(state.config.wheelPickSeconds),
  };
}

/**
 * A vote for the next game from a phone. A player may change it until the
 * timer ends; when every connected player has voted, the count happens at once.
 */
export function voteGame(
  state: EveningState,
  playerId: string,
  gameId: GameId,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  // Whoever votes is awake, also without the "אני כאן" button.
  if (state.full?.asleep.includes(playerId))
    state = {
      ...state,
      full: { ...state.full, asleep: state.full.asleep.filter((id) => id !== playerId) },
    };
  isConnected = awakeIn(state, isConnected);
  if (state.phase !== 'choosing' || !state.choice) throw new EveningError('WRONG_PHASE');
  if (state.choice.picked) throw new EveningError('ALREADY_PICKED');
  if (hostPicks(state)) throw new EveningError('NOT_HOST_PICK');
  if (!state.playerIds.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
  if (state.choice.picker) throw new EveningError('NOT_CHOOSER');
  if (state.choice.power?.kind === 'veto' && !state.choice.power.used)
    throw new EveningError('CLOSED');
  if (!state.choice.options.includes(gameId)) throw new EveningError('BAD_OPTION');
  if (state.choice.disabled?.[gameId]) throw new EveningError('GAME_DISABLED');
  const votes = { ...(state.choice.votes ?? {}), [playerId]: gameId };
  const next = { ...state, choice: { ...state.choice, votes } };
  const everyone = state.playerIds.every((id) => !isConnected(id) || id in votes);
  return everyone ? resolveChoice(next, now, rng) : next;
}

/** Wallet for a mid-evening joiner: the table average, between the min and the cap. */
export function lateJoinChips(state: EveningState): number {
  // Chips in a running pot still count, so the number does not jump during a game.
  const wallets = state.playerIds.map(
    (id) => (state.economy.wallets[id] ?? 0) + getEscrowed(state.economy, id),
  );
  const avg = wallets.length ? wallets.reduce((a, b) => a + b, 0) / wallets.length : 0;
  return Math.max(LATE_JOIN_MIN_CHIPS, Math.min(LATE_JOIN_MAX_CHIPS, Math.round(avg)));
}

/** A new player joined the room while the evening runs: queue them for the next game. */
export function queueLateJoin(state: EveningState, playerId: string): EveningState {
  if (state.phase === 'lobby') return state;
  const pending = state.pendingIds ?? [];
  if (state.playerIds.includes(playerId) || pending.includes(playerId)) return state;
  return { ...state, pendingIds: [...pending, playerId] };
}

/**
 * Stage 10: may a bot or a person be taken out of the evening now? Only when no game runs: the lobby, the picker
 * before a game is picked, and the podium. (Nothing of it is in escrow then.)
 */
export function canRemovePlayer(state: EveningState): boolean {
  return (
    state.phase === 'lobby' ||
    state.phase === 'finished' ||
    state.phase === 'results' ||
    (state.phase === 'choosing' && !state.choice?.picked)
  );
}

/**
 * A bot, or a person the TV removed, leaves the evening. Their wallet goes out through `bot_exit`
 * (lib/economy), so the balance holds. Throws WRONG_PHASE while a game runs.
 */
export function removeFromEvening(
  state: EveningState,
  playerId: string,
  now: number,
): EveningState {
  if (!canRemovePlayer(state)) throw new EveningError('WRONG_PHASE');
  let next = dropLateJoin(state, playerId);
  if (!next.playerIds.includes(playerId)) return next;
  const economy =
    playerId in next.economy.wallets ? exitPlayer(next.economy, playerId, now) : next.economy;
  const votes = { ...(next.choice?.votes ?? {}) };
  delete votes[playerId];
  next = {
    ...next,
    economy,
    playerIds: next.playerIds.filter((id) => id !== playerId),
    choice: next.choice ? { ...next.choice, votes } : next.choice,
    ready: next.ready
      ? { ...next.ready, ids: next.ready.ids.filter((id) => id !== playerId) }
      : next.ready,
    wheel: {
      ...next.wheel,
      queue: next.wheel.queue.filter((id) => id !== playerId),
    },
  };
  return next.full ? leaveFull(next, playerId) : next;
}

/** A full evening forgets them, and whoever is first (or last) now chooses in their place. */
function leaveFull(state: EveningState, playerId: string): EveningState {
  const full = state.full!;
  const rest = (ids: readonly string[]) => ids.filter((id) => id !== playerId);
  const { wallets } = state.economy;
  const order = [...state.playerIds].sort((a, b) => (wallets[b] ?? 0) - (wallets[a] ?? 0));
  const { choice } = state;
  const picker = choice?.picker;
  const heir = picker?.why === 'power' ? order[order.length - 1] : order[0];
  return {
    ...state,
    choice: choice && {
      ...choice,
      ...(picker?.id === playerId && heir ? { picker: { ...picker, id: heir } } : {}),
      ...(choice.power?.id === playerId ? { power: null } : {}),
    },
    full: {
      ...full,
      asleep: rest(full.asleep),
      spins: rest(full.spins),
      again: { ...full.again, votes: rest(full.again.votes) },
      crown: full.crown === playerId ? null : full.crown,
    },
  };
}

/** A queued player left the room before entering. */
export function dropLateJoin(state: EveningState, playerId: string): EveningState {
  if (!state.pendingIds?.includes(playerId)) return state;
  return { ...state, pendingIds: state.pendingIds.filter((id) => id !== playerId) };
}

export function admitLateJoiners(state: EveningState, now: number): EveningState {
  const pending = state.pendingIds ?? [];
  if (pending.length === 0) return state;
  const chips = lateJoinChips(state);
  let economy = state.economy;
  const playerIds = [...state.playerIds];
  for (const id of pending) {
    if (id in economy.wallets) continue;
    economy = addPlayer(economy, id, now, chips);
    playerIds.push(id);
  }
  return { ...state, economy, playerIds, pendingIds: [] };
}

export function enterGame(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  const gameId = state.choice!.picked!;
  const kind = GAME_CATALOG[gameId].kind;
  state = { ...fullBoost(state), gameStartedAt: now, benched: [], cut: false };
  if (kind === 'house' || kind === 'prize') return enterDirectGame(state, now, rng, isConnected);
  return kind === 'pure' ? enterBuyIn(state, now) : enterBetting(state, now);
}

// --- Stage 4: house games (against the house) and prize games (trivia) ---------

/** Escrow bucket of a house game's round: unique per evening game. */
export const houseRoundId = (gameNumber: number, round: string) => `h${gameNumber}:${round}`;
const housePrefix = (gameNumber: number) => `h${gameNumber}:`;

/** Stage 20: too few are awake for the picked game: new cards, as if it was never picked. */
function cancelEntry(state: EveningState, now: number): EveningState {
  return {
    ...state,
    choice: { ...state.choice!, picked: null, pickedBy: null, rules: false, votes: {} },
    phaseEndsAt: now,
    full: { ...state.full!, redeal: true },
  };
}

/**
 * House and prize games start right away with everyone: no evening-level bets
 * and no buy-in. House games take their bets round by round inside the game.
 */
function enterDirectGame(
  prev: EveningState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  const state = admitLateJoiners(prev, now);
  const gameId = state.choice!.picked!;
  const mod = getGameModule(gameId);
  // Stage 9: a phone asleep at the start only watches. If that leaves too few for the
  // game (someone dozed off on the rules screen), everyone plays as before.
  // Stage 10: a game for people only (Black Queen): the bots watch.
  const allowed = peopleOnly(gameId)
    ? state.playerIds.filter((id) => !isBotId(id))
    : state.playerIds;
  const awake = allowed.filter((id) => isConnected(id));
  // Stage 20: in a full evening who did not vote never gets in.
  if (state.full && awake.length < (mod?.minPlayers ?? 1)) return cancelEntry(state, now);
  const seats = awake.length > 0 && awake.length >= (mod?.minPlayers ?? 1) ? awake : allowed;
  const base: EveningState = {
    ...state,
    phase: 'playing',
    phaseEndsAt: null,
    currentGame: gameId,
    lastPlayed: gameId,
    round: null,
    table: null,
    extras: { ...getExtras(state), challenges: [], audience: {}, audienceClosesAt: null },
    game: null,
    gamePlayers: seats,
    tables:
      mod?.kind === 'house' && !GAME_CATALOG[gameId].shop
        ? openTableWallets(seats, state.economy.wallets)
        : null,
  };
  if (!mod) return finishDirectGame(base, { kind: 'house' }, now);
  const game = mod.start({
    playerIds: seats,
    now,
    rng,
    finalGame: false,
    full: !!state.full,
    ...houseStakes(base),
  });
  return withGame(base, game, now);
}

/** What a game may see of the chips: in a house game only the table wallets. */
function houseStakes(state: EveningState) {
  return {
    wallets: stakeWallets(state.tables ?? undefined) ?? { ...state.economy.wallets },
    winRoom: winRooms(state.tables ?? undefined),
  };
}

/** Nobody at a house table can bet any more (all lost or all at the cap), and nothing is open. */
function houseTableDone(state: EveningState): boolean {
  return (
    !!state.tables &&
    Object.values(state.tables).every((t) => canStake(t) <= 0) &&
    openHouseStakes(state.economy, housePrefix(state.gameNumber)).length === 0
  );
}

/**
 * Puts a new game state in place: applies the chip moves a house game asked for
 * (bets into escrow, settlements from the house; any invalid move throws and the
 * whole action is rejected), then finishes the game when it is done.
 */
export function withGame(state: EveningState, game: AnyGameState, now: number): EveningState {
  const effects = (game as { effects?: HouseEffect[] }).effects;
  let next: EveningState = state;
  if (effects && effects.length > 0) {
    let economy = state.economy;
    const gameId = state.currentGame;
    for (const e of effects) {
      if (e.op === 'buy_in') {
        const table = next.table;
        if (!table || !(e.playerId in table.buyIns)) throw new EveningError('NOT_SEATED');
        economy = buyIn(economy, table.id, e.playerId, e.amount, now);
        const buyIns = { ...table.buyIns, [e.playerId]: table.buyIns[e.playerId] + e.amount };
        next = { ...next, table: { ...table, buyIns } };
        continue;
      }
      const roundId = houseRoundId(state.gameNumber, e.round);
      const meta = { gameId, gameNumber: state.gameNumber, ...e.meta };
      const seat = next.tables?.[e.playerId];
      // Never past the win cap, whatever the game says (the games clamp what they show too).
      const amount = e.op === 'settle' && seat ? Math.min(e.amount, winRoom(seat)) : e.amount;
      economy =
        e.op === 'bet'
          ? houseBet(economy, roundId, e.playerId, amount, now, meta)
          : houseSettle(economy, roundId, e.playerId, amount, now, meta);
      if (next.tables)
        next = {
          ...next,
          tables: moveTable(next.tables, e.playerId, e.op === 'bet' ? -amount : amount),
        };
    }
    next = { ...next, economy };
    game = { ...game, effects: [] } as unknown as AnyGameState;
  }
  next = { ...next, game };
  const mod = getGameModule(game.kind);
  return mod && mod.isDone(game) ? finishWithOutcome(next, mod.outcome(game), now) : next;
}

/** What each player wagered against the house in this game, and what came back. */
function houseTotals(state: EveningState): {
  bets: Record<string, number>;
  payouts: Record<string, number>;
} {
  const prefix = housePrefix(state.gameNumber);
  const bets: Record<string, number> = {};
  const payouts: Record<string, number> = {};
  for (const e of state.economy.ledger) {
    if (!e.roundId?.startsWith(prefix)) continue;
    if (e.type === 'house_bet') {
      bets[e.playerId] = (bets[e.playerId] ?? 0) + e.amount;
      payouts[e.playerId] = payouts[e.playerId] ?? 0;
    } else if (e.type === 'house_payout')
      payouts[e.playerId] = (payouts[e.playerId] ?? 0) + e.amount;
  }
  return { bets, payouts };
}

/** Any stake still locked when a house game ends (or is cancelled) goes back. */
function refundOpenHouseStakes(state: EveningState, now: number): EveningState['economy'] {
  let economy = state.economy;
  for (const { roundId, playerId, stake } of openHouseStakes(
    economy,
    housePrefix(state.gameNumber),
  ))
    economy = houseSettle(economy, roundId, playerId, stake, now, {
      gameId: state.currentGame,
      refund: true,
    });
  return economy;
}

/** Every game ends here, played or called off: the bounty, and the schedule of a full evening. */
function closeGame(done: EveningState, now: number): EveningState {
  const paid = payBounty(done, now);
  const s = noteLength(
    { ...paid, boost: null, tables: null, night: noteNight(paid.night, paid.lastResult) },
    now,
  );
  return s.full ? closeFullGame(s, now) : s;
}

/** Stage 20: everyone who finished above the player with the bounty is paid for it. */
function payBounty(state: EveningState, now: number): EveningState {
  const { boost, lastResult: r } = state;
  if (!boost?.bounty || !r || r.refunded) return state;
  const { on, chips } = boost.bounty;
  const at = r.ranking.findIndex((g) => g.includes(on));
  // Sat out against the house: they ended on 0, and whoever won chips is above them.
  const above =
    at >= 0
      ? r.ranking.slice(0, at).flat()
      : r.mode === 'house'
        ? Object.keys(r.net).filter((id) => r.net[id] > 0)
        : [];
  if (!above.length) return state;
  const meta = { gameNumber: state.gameNumber, on };
  const shares = Object.fromEntries(above.map((id) => [id, chips]));
  const bonuses = { ...r.bonuses };
  const payouts = { ...r.payouts };
  const net = { ...r.net };
  for (const id of above) {
    bonuses[id] = { ...bonuses[id], bounty: chips };
    payouts[id] = (payouts[id] ?? 0) + chips;
    net[id] = (net[id] ?? 0) + chips;
  }
  return {
    ...state,
    economy: awardChips(state.economy, 'bounty', shares, now, meta),
    lastResult: { ...r, bonuses, payouts, net },
  };
}

function finishDirectGame(
  state: EveningState,
  outcome: Extract<GameOutcome, { kind: 'house' | 'prize' }>,
  now: number,
): EveningState {
  if (state.phase !== 'playing') throw new EveningError('WRONG_PHASE');
  let economy = state.economy;
  let bets: Record<string, number>;
  let payouts: Record<string, number>;
  let scores: Record<string, number> | undefined;
  let ranking: string[][];
  const bonuses: Record<string, GameBonus> = {};
  if (outcome.kind === 'house') {
    economy = refundOpenHouseStakes(state, now);
    ({ bets, payouts } = houseTotals({ ...state, economy }));
    ranking = rankByNet(
      Object.fromEntries(Object.keys(bets).map((id) => [id, payouts[id] - bets[id]])),
    );
  } else {
    // Taken out of the game by the host: no part of the pot.
    scores = Object.fromEntries(
      Object.entries(outcome.scores).filter(([id]) => !state.benched?.includes(id)),
    );
    const participants = Object.keys(scores);
    // Leaving early (stage 4.5) shrinks the prize to the share of questions asked.
    const share = Math.min(1, Math.max(0, outcome.share ?? 1));
    const pot = state.boost?.pot ?? 1;
    const total =
      pot *
      (outcome.prizePerPlayer !== undefined
        ? outcome.prizePerPlayer * participants.length
        : gamePot(state.currentGame!, participants.length));
    const prize = Math.floor(total * share + 1e-6);
    payouts = outcome.amounts
      ? Object.fromEntries(participants.map((id) => [id, (outcome.amounts![id] ?? 0) * pot]))
      : outcome.split === 'side'
        ? splitPrizeWithFloor(scores, prize, outcome.floorShare ?? 0)
        : splitByPlace(scores, prize);
    const meta = { gameId: state.currentGame, gameNumber: state.gameNumber };
    economy = awardTriviaPrize(economy, payouts, now, meta);
    const moments = momentBonuses(state.currentGame!, outcome.stats);
    const jokers = Object.fromEntries(
      (state.boost?.jokers ?? []).filter((id) => payouts[id] > 0).map((id) => [id, payouts[id]]),
    );
    economy = awardChips(economy, 'moment_bonus', moments, now, meta);
    economy = awardTriviaPrize(economy, jokers, now, { ...meta, joker: true });
    for (const id of participants) {
      if (moments[id]) bonuses[id] = { ...bonuses[id], moment: moments[id] };
      if (jokers[id]) bonuses[id] = { ...bonuses[id], joker: jokers[id] };
      payouts[id] += (moments[id] ?? 0) + (jokers[id] ?? 0);
    }
    bets = Object.fromEntries(participants.map((id) => [id, 0]));
    ranking = rankByNet(scores);
  }
  if (outcome.stats) {
    economy = appendLedger(
      economy,
      Object.entries(outcome.stats).map(([playerId, meta]) => ({
        type: 'game_stat' as const,
        playerId,
        amount: 0,
        roundId: `g${state.gameNumber}`,
        meta: { gameId: state.currentGame, ...meta },
      })),
      now,
    );
  }
  const net = Object.fromEntries(Object.keys(bets).map((id) => [id, payouts[id] - bets[id]]));
  const best = ranking[0]?.filter((id) => net[id] > 0) ?? [];
  const potWinnerId = best.length ? best.reduce((a, b) => (net[b] > net[a] ? b : a)) : null;
  const extras = getExtras(state);
  return closeGame(
    {
      ...state,
      economy,
      extras: {
        ...extras,
        audienceClosesAt: null,
      },
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
      lastPotWinnerId: potWinnerId,
      lastResult: {
        gameNumber: state.gameNumber,
        gameId: state.currentGame!,
        ranking,
        bets,
        payouts,
        net,
        potTotal: Object.values(payouts).reduce((a, b) => a + b, 0),
        potWinnerId,
        refunded: false,
        mode: outcome.kind,
        scores,
        ...(Object.keys(bonuses).length ? { bonuses } : {}),
        extras: { nearMiss: [], audience: null, challenges: [] },
      },
    },
    now,
  );
}

/** Host cancels a house or prize game: open bets go back, no prize. */
function cancelDirectGame(state: EveningState, now: number): EveningState {
  const economy = refundOpenHouseStakes(state, now);
  const { bets, payouts } = houseTotals({ ...state, economy });
  const kind = state.currentGame ? GAME_CATALOG[state.currentGame].kind : 'house';
  return closeGame(
    {
      ...state,
      economy,
      game: null,
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
      lastResult: {
        gameNumber: state.gameNumber,
        gameId: state.currentGame!,
        ranking: [],
        bets,
        payouts,
        net: Object.fromEntries(Object.keys(bets).map((id) => [id, payouts[id] - bets[id]])),
        potTotal: 0,
        potWinnerId: null,
        refunded: true,
        mode: kind === 'prize' ? 'prize' : 'house',
        extras: { nearMiss: [], audience: null, challenges: [] },
      },
    },
    now,
  );
}

function enterBetting(prev: EveningState, now: number): EveningState {
  const state = admitLateJoiners(prev, now);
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
    lastPlayed: gameId,
    economy,
    round,
    extras: { ...getExtras(state), challenges: [], audience: {}, audienceClosesAt: null },
    phaseEndsAt: now + sec(state.config.betSeconds),
  };
}

export const tableIdOf = (gameNumber: number) => `t${gameNumber}`;

/**
 * Pure gambling game: everyone with chips is offered a seat (the richest when
 * the table is full) and picks a buy-in. The rest watch.
 */
function enterBuyIn(prev: EveningState, now: number): EveningState {
  const state = admitLateJoiners(prev, now);
  const gameId = state.choice!.picked!;
  const mod = getGameModule(gameId);
  const maxSeats = mod?.maxPlayers ?? 10;
  const wallets = state.economy.wallets;
  const withChips = state.playerIds.filter(
    (id) => (wallets[id] ?? 0) > 0 && !state.full?.asleep.includes(id),
  );
  const chosen = new Set([...withChips].sort((a, b) => wallets[b] - wallets[a]).slice(0, maxSeats));
  const seated = state.playerIds.filter((id) => chosen.has(id));
  const mult = isFinalGame(state) ? FINAL_GAME_BUY_IN_MULTIPLIER : 1;
  const min: Record<string, number> = {};
  const max: Record<string, number> = {};
  for (const id of seated) {
    min[id] = Math.min(BUY_IN_MIN * mult, wallets[id]);
    max[id] = Math.min(BUY_IN_MAX * mult, wallets[id]);
  }
  const next: EveningState = {
    ...state,
    phase: 'buyin',
    currentGame: gameId,
    lastPlayed: gameId,
    round: null,
    table: {
      id: tableIdOf(state.gameNumber),
      gameId,
      seated,
      spectators: state.playerIds.filter((id) => !chosen.has(id)),
      min,
      max,
      drafts: {},
      confirmed: {},
      buyIns: {},
    },
    extras: { ...getExtras(state), challenges: [], audience: {}, audienceClosesAt: null },
    phaseEndsAt: now + sec(state.config.buyinSeconds),
  };
  if (seated.length < (mod?.minPlayers ?? 2)) return cancelGame(next, now);
  return next;
}

/**
 * A buy-in from a phone: `confirm: false` moves the slider, `confirm: true`
 * locks it. When every connected seated player has locked, the game starts.
 */
export function setBuyIn(
  state: EveningState,
  playerId: string,
  amount: number,
  confirm: boolean,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  isConnected = awakeIn(state, isConnected);
  if (state.paused) throw new EveningError('PAUSED');
  const table = state.table;
  if (state.phase !== 'buyin' || !table) throw new EveningError('WRONG_PHASE');
  if (!table.seated.includes(playerId)) throw new EveningError('NOT_SEATED');
  if (playerId in table.confirmed) throw new EveningError('ALREADY_PLACED');
  if (!Number.isInteger(amount) || amount < table.min[playerId] || amount > table.max[playerId])
    throw new EveningError('BAD_AMOUNT');
  const nextTable = confirm
    ? { ...table, confirmed: { ...table.confirmed, [playerId]: amount } }
    : { ...table, drafts: { ...table.drafts, [playerId]: amount } };
  const next = { ...state, table: nextTable };
  const everyone = nextTable.seated.every((id) => !isConnected(id) || id in nextTable.confirmed);
  return confirm && everyone ? closeBuyIn(next, now, rng, isConnected) : next;
}

/**
 * End of the buy-in: locked amounts count; a connected player who did not lock
 * enters with the slider value (or the minimum); a disconnected one watches.
 */
export function closeBuyIn(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean,
): EveningState {
  const table = state.table;
  if (state.phase !== 'buyin' || !table) throw new EveningError('WRONG_PHASE');
  let economy = state.economy;
  const buyIns: Record<string, number> = {};
  for (const id of table.seated) {
    const wanted =
      table.confirmed[id] ?? (isConnected(id) ? (table.drafts[id] ?? table.min[id]) : 0);
    // A duel accepted meanwhile may have spent some of the wallet.
    const amount = Math.min(wanted, economy.wallets[id] ?? 0);
    if (amount <= 0) continue;
    economy = buyIn(economy, table.id, id, amount, now);
    buyIns[id] = amount;
  }
  const seated = table.seated.filter((id) => id in buyIns);
  const spectators = state.playerIds.filter((id) => !seated.includes(id));
  const nextTable: PureTable = { ...table, buyIns, seated, spectators };
  const mod = getGameModule(table.gameId);
  const next: EveningState = { ...state, economy, table: nextTable };
  if (!mod || seated.length < mod.minPlayers) return cancelGame(next, now);
  const extras = getExtras(state);
  return {
    ...next,
    phase: 'playing',
    phaseEndsAt: null,
    gamePlayers: seated,
    game: mod.start({
      playerIds: seated,
      now,
      rng,
      stacks: { ...buyIns },
      finalGame: isFinalGame(state),
    }),
    extras: {
      ...extras,
      challenges: extras.challenges.map((c) =>
        c.status === 'pending' ? { ...c, status: 'expired' as const } : c,
      ),
      audienceClosesAt: now + sec(state.config.pureAudienceSeconds),
    },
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
  isConnected = awakeIn(state, isConnected);
  if (state.paused) throw new EveningError('PAUSED');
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
  isConnected = awakeIn(state, isConnected);
  if (state.phase !== 'betting' || !state.round) throw new EveningError('WRONG_PHASE');
  const { state: economy, round } = lockRound(state.economy, state.round, now, isConnected);
  const extras = getExtras(state);
  return {
    ...state,
    economy,
    round,
    extras: {
      ...extras,
      // Unanswered challenges die with the bet timer.
      challenges: extras.challenges.map((c) =>
        c.status === 'pending' ? { ...c, status: 'expired' as const } : c,
      ),
      audienceClosesAt: now + sec(state.config.revealSeconds) + sec(AUDIENCE_BET_SECONDS),
    },
    phase: 'reveal',
    phaseEndsAt: now + sec(state.config.revealSeconds),
  };
}

/**
 * A phone action for the running game (any game on the common interface).
 * Throws the game's own error (with a `code`) when it is not allowed.
 */
export function gameAction(
  state: EveningState,
  playerId: string,
  action: unknown,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  isConnected = awakeIn(state, isConnected);
  if (state.benched?.includes(playerId)) throw new EveningError('NOT_ALLOWED');
  if (state.paused) throw new EveningError('PAUSED');
  if (state.phase !== 'playing' || !state.game) throw new EveningError('WRONG_PHASE');
  const mod = getGameModule(state.game.kind);
  if (!mod) throw new EveningError('WRONG_PHASE');
  const game = mod.onAction(state.game, playerId, action, {
    now,
    rng,
    isConnected,
    ...houseStakes(state),
  });
  if (game === state.game) return state;
  return withGame(state, game, now);
}

/** A game reported its outcome: settle the pot (ranked) or cash out the table (pure). */
export function finishWithOutcome(
  state: EveningState,
  outcome: GameOutcome,
  now: number,
): EveningState {
  if (isDuelGame(state)) return duelGameOver(state, outcome, now);
  if (outcome.kind === 'house' || outcome.kind === 'prize')
    return finishDirectGame(state, outcome, now);
  return outcome.kind === 'ranked'
    ? finishGame(state, outcome.ranking, now)
    : finishPureGame(state, outcome.stacks, now, outcome.stats);
}

// --- M6 extras: head-to-head challenges & audience bets ----------------------

/** Player `fromId` challenges `toId` for `amount` chips (betting phase only). */
export function sendChallenge(
  state: EveningState,
  fromId: string,
  toId: string,
  amount: number,
): EveningState {
  if (state.phase !== 'betting' && state.phase !== 'buyin') throw new EveningError('WRONG_PHASE');
  if (!state.playerIds.includes(fromId)) throw new EveningError('UNKNOWN_PLAYER');
  if (fromId === toId || !state.playerIds.includes(toId)) throw new EveningError('BAD_TARGET');
  if (!CHALLENGE_AMOUNTS.includes(amount)) throw new EveningError('BAD_AMOUNT');
  const extras = getExtras(state);
  if (isInChallenge(extras.challenges, fromId)) throw new EveningError('ALREADY_PLACED');
  if (
    extras.challenges.some((c) => c.status === 'accepted' && (c.fromId === toId || c.toId === toId))
  )
    throw new EveningError('NOT_ALLOWED');
  const wallets = state.economy.wallets;
  if ((wallets[fromId] ?? 0) < amount || (wallets[toId] ?? 0) < amount)
    throw new EveningError('BAD_AMOUNT');
  const challenge: Challenge = {
    id: `${fromId}>${toId}`,
    fromId,
    toId,
    amount,
    status: 'pending',
    winnerId: null,
  };
  return { ...state, extras: { ...extras, challenges: [...extras.challenges, challenge] } };
}

/** The challenged player answers. Accepting puts both stakes in escrow. */
export function respondChallenge(
  state: EveningState,
  playerId: string,
  challengeId: string,
  accept: boolean,
  now: number,
): EveningState {
  if (state.phase !== 'betting' && state.phase !== 'buyin') throw new EveningError('WRONG_PHASE');
  const extras = getExtras(state);
  const c = extras.challenges.find((x) => x.id === challengeId);
  if (!c || c.toId !== playerId || c.status !== 'pending')
    throw new EveningError('UNKNOWN_CHALLENGE');
  const setStatus = (list: Challenge[], status: Challenge['status']) =>
    list.map((x) => (x.id === c.id ? { ...x, status } : x));

  if (!accept)
    return {
      ...state,
      extras: { ...extras, challenges: setStatus(extras.challenges, 'declined') },
    };

  const wallets = state.economy.wallets;
  const busy = extras.challenges.some(
    (x) =>
      x.status === 'accepted' && [x.fromId, x.toId].some((id) => id === c.fromId || id === c.toId),
  );
  if (busy || (wallets[c.fromId] ?? 0) < c.amount || (wallets[c.toId] ?? 0) < c.amount) {
    // Someone spent the chips (or is already in a duel): the challenge falls through.
    return {
      ...state,
      extras: { ...extras, challenges: setStatus(extras.challenges, 'declined') },
    };
  }
  const pool = challengePoolId(state.gameNumber, c);
  let economy = stakeSide(state.economy, pool, c.fromId, c.amount, 'challenge', now, {
    challenge: c.id,
  });
  economy = stakeSide(economy, pool, c.toId, c.amount, 'challenge', now, { challenge: c.id });
  // One duel per player per game: other open challenges of these two die.
  const challenges = setStatus(extras.challenges, 'accepted').map((x) =>
    x.status === 'pending' &&
    x.id !== c.id &&
    [x.fromId, x.toId].some((id) => id === c.fromId || id === c.toId)
      ? { ...x, status: 'expired' as const }
      : x,
  );
  return { ...state, economy, extras: { ...extras, challenges } };
}

/** Can this player place an audience bet right now? */
export function canAudienceBet(state: EveningState, playerId: string, now: number): boolean {
  const extras = getExtras(state);
  if (state.phase === 'duel') {
    const d = state.full?.duel;
    return (
      !!d?.b &&
      extras.audienceClosesAt !== null &&
      now < extras.audienceClosesAt &&
      playerId !== d.a &&
      playerId !== d.b &&
      state.playerIds.includes(playerId) &&
      !(playerId in extras.audience) &&
      (state.economy.wallets[playerId] ?? 0) >= AUDIENCE_BET_MIN
    );
  }
  return (
    (state.phase === 'reveal' || state.phase === 'playing') &&
    extras.audienceClosesAt !== null &&
    now < extras.audienceClosesAt &&
    state.playerIds.includes(playerId) &&
    !(playerId in extras.audience) &&
    (state.round?.locked[playerId] ?? 0) === 0 &&
    !(state.table && playerId in state.table.buyIns) &&
    (state.economy.wallets[playerId] ?? 0) >= AUDIENCE_BET_MIN
  );
}

/** A player who did not bet on the game bets a little on who will win it. */
export function placeAudienceBet(
  state: EveningState,
  playerId: string,
  targetId: string,
  amount: number,
  now: number,
): EveningState {
  if (state.paused) throw new EveningError('PAUSED');
  if (!canAudienceBet(state, playerId, now)) throw new EveningError('CLOSED');
  if (targetId === playerId || !state.playerIds.includes(targetId))
    throw new EveningError('BAD_TARGET');
  if (
    state.phase === 'duel' &&
    targetId !== state.full?.duel?.a &&
    targetId !== state.full?.duel?.b
  )
    throw new EveningError('BAD_TARGET');
  const max = Math.min(AUDIENCE_BET_MAX, state.economy.wallets[playerId] ?? 0);
  if (!Number.isInteger(amount) || amount < AUDIENCE_BET_MIN || amount > max)
    throw new EveningError('BAD_AMOUNT');
  const extras = getExtras(state);
  const economy = stakeSide(
    state.economy,
    audiencePoolId(state.gameNumber),
    playerId,
    amount,
    'audience',
    now,
    { targetId },
  );
  return {
    ...state,
    economy,
    extras: { ...extras, audience: { ...extras.audience, [playerId]: { targetId, amount } } },
  };
}

/** Pays (or refunds) every side stake of the current game. */
export function settleExtras(
  state: EveningState,
  ranking: Ranking | null,
  now: number,
): {
  economy: EveningState['economy'];
  challenges: Challenge[];
  audience: ExtrasResult['audience'];
} {
  const extras = getExtras(state);
  let economy = state.economy;
  const groupOf = new Map<string, number>();
  ranking?.forEach((g, i) => g.forEach((id) => groupOf.set(id, i)));
  const rankOf = (id: string) => groupOf.get(id) ?? Number.MAX_SAFE_INTEGER;

  const challenges = extras.challenges.map((c) => {
    if (c.status !== 'accepted') return c;
    const pool = challengePoolId(state.gameNumber, c);
    if (!ranking) {
      economy = refundSidePool(economy, pool, 'challenge', now);
      return { ...c, status: 'refunded' as const };
    }
    const { payouts, winnerId } = challengePayouts(c.fromId, c.toId, c.amount, rankOf);
    economy = settleSidePool(economy, pool, payouts, 'challenge', now);
    return { ...c, status: winnerId ? ('settled' as const) : ('refunded' as const), winnerId };
  });

  let audience: ExtrasResult['audience'] = null;
  const bets = extras.audience;
  if (Object.keys(bets).length > 0) {
    const pool = audiencePoolId(state.gameNumber);
    if (!ranking || ranking.length === 0) {
      economy = refundSidePool(economy, pool, 'audience', now);
      audience = {
        bets,
        payouts: Object.fromEntries(Object.entries(bets).map(([id, b]) => [id, b.amount])),
        refunded: true,
      };
    } else {
      const { payouts, refunded } = audiencePayouts(bets, new Set(ranking[0]));
      economy = settleSidePool(economy, pool, payouts, 'audience', now);
      audience = { bets, payouts, refunded };
    }
  }
  return { economy, challenges, audience };
}

/** The game reports its final ranking (all players, bettors or not). */
export function finishGame(state: EveningState, ranking: Ranking, now: number): EveningState {
  if (state.phase !== 'playing' || !state.round) throw new EveningError('WRONG_PHASE');
  const settled = settleRankedRound(state.economy, state.round, ranking, now);
  const bets = getBettors(state.round);
  const potWinnerId = pickPotWinner(settled.result.payouts, ranking);
  const side = settleExtras({ ...state, economy: settled.state }, ranking, now);
  const extras = getExtras(state);
  return closeGame(
    {
      ...state,
      economy: side.economy,
      round: settled.round,
      extras: {
        ...extras,
        challenges: side.challenges,
        audienceClosesAt: null,
      },
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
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
        extras: {
          nearMiss: computeNearMiss(bets, ranking),
          audience: side.audience,
          challenges: side.challenges,
        },
      },
    },
    now,
  );
}

/** Ranking by profit, ties grouped (pure games: who "won" the table). */
export function rankByNet(net: Readonly<Record<string, number>>): string[][] {
  const byNet = new Map<number, string[]>();
  for (const [id, n] of Object.entries(net)) byNet.set(n, [...(byNet.get(n) ?? []), id]);
  return [...byNet.entries()].sort((a, b) => b[0] - a[0]).map(([, g]) => g);
}

/**
 * A pure gambling game ended: each seated player's final stack goes back to the
 * wallet through cashOutTable (which throws if the chips do not add up).
 * Audience bets and duels are decided by profit.
 */
export function finishPureGame(
  state: EveningState,
  stacks: Readonly<Record<string, number>>,
  now: number,
  stats?: Record<string, Record<string, number>>,
): EveningState {
  const table = state.table;
  if (state.phase !== 'playing' || !table) throw new EveningError('WRONG_PHASE');
  let economy = cashOutTable(state.economy, table.id, stacks, now);
  if (stats) {
    economy = appendLedger(
      economy,
      Object.entries(stats).map(([playerId, meta]) => ({
        type: 'game_stat' as const,
        playerId,
        amount: 0,
        roundId: table.id,
        meta: { gameId: table.gameId, ...meta },
      })),
      now,
    );
  }
  const bets = { ...table.buyIns };
  const payouts = Object.fromEntries(Object.keys(bets).map((id) => [id, stacks[id] ?? 0]));
  const net = Object.fromEntries(Object.keys(bets).map((id) => [id, payouts[id] - bets[id]]));
  const ranking = rankByNet(net);
  const best = ranking[0]?.filter((id) => net[id] > 0) ?? [];
  const potWinnerId = best.length ? best.reduce((a, b) => (payouts[b] > payouts[a] ? b : a)) : null;
  const side = settleExtras({ ...state, economy }, ranking, now);
  const extras = getExtras(state);
  return closeGame(
    {
      ...state,
      economy: side.economy,
      extras: {
        ...extras,
        challenges: side.challenges,
        audienceClosesAt: null,
      },
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
      lastPotWinnerId: potWinnerId,
      lastResult: {
        gameNumber: state.gameNumber,
        gameId: state.currentGame!,
        ranking,
        bets,
        payouts,
        net,
        potTotal: Object.values(bets).reduce((a, b) => a + b, 0),
        potWinnerId,
        refunded: false,
        pure: true,
        mode: 'pure',
        extras: { nearMiss: [], audience: side.audience, challenges: side.challenges },
      },
    },
    now,
  );
}

/** Host aborts the running game: every bet (or buy-in) is refunded. */
export function cancelGame(state: EveningState, now: number): EveningState {
  const kind = state.currentGame ? GAME_CATALOG[state.currentGame].kind : null;
  if (state.phase === 'playing' && (kind === 'house' || kind === 'prize'))
    return cancelDirectGame(state, now);
  if (state.table && ['buyin', 'playing'].includes(state.phase)) return cancelPureGame(state, now);
  if (!state.round || !['betting', 'reveal', 'playing'].includes(state.phase)) {
    throw new EveningError('WRONG_PHASE');
  }

  let { economy, round } = state;
  if (round.status === 'open')
    ({ state: economy, round } = lockRound(economy, round, now, () => false));
  const refunded = refundRound(economy, round, now);
  const side = settleExtras({ ...state, economy: refunded.state }, null, now);
  return closeGame(
    {
      ...state,
      economy: side.economy,
      round: refunded.round,
      extras: {
        ...getExtras(state),
        challenges: side.challenges.map((c) =>
          c.status === 'pending' ? { ...c, status: 'expired' as const } : c,
        ),
        audienceClosesAt: null,
      },
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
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
        extras: { nearMiss: [], audience: side.audience, challenges: side.challenges },
      },
    },
    now,
  );
}

/** Cancel a pure game: every buy-in goes back exactly as it was. */
function cancelPureGame(state: EveningState, now: number): EveningState {
  const table = state.table!;
  let economy = state.economy;
  if (economy.escrow[table.id]) economy = cashOutTable(economy, table.id, table.buyIns, now);
  const side = settleExtras({ ...state, economy }, null, now);
  const bets = { ...table.buyIns };
  return closeGame(
    {
      ...state,
      economy: side.economy,
      game: null,
      extras: {
        ...getExtras(state),
        challenges: side.challenges.map((c) =>
          c.status === 'pending' ? { ...c, status: 'expired' as const } : c,
        ),
        audienceClosesAt: null,
      },
      phase: 'results',
      phaseEndsAt: resultsDeadline(state, now),
      lastResult: {
        gameNumber: state.gameNumber,
        gameId: state.currentGame!,
        ranking: [],
        bets,
        payouts: bets,
        net: Object.fromEntries(Object.keys(bets).map((id) => [id, 0])),
        potTotal: 0,
        potWinnerId: null,
        refunded: true,
        pure: true,
        extras: { nearMiss: [], audience: side.audience, challenges: side.challenges },
      },
    },
    now,
  );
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

function afterResults(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean = () => true,
): EveningState {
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
      const factor = wheelFactor(state);
      return startNextSpin(
        { ...state, phase: 'wheel', wheel: { ...state.wheel, queue, factor, bonus: false } },
        now,
      );
    }
  }
  return nextGameOrFinish(state, now, rng, isConnected);
}

/** Stage 20: the wheel keeps up with the room: the median player's chips ÷ 1,000, at least 1. */
export function wheelFactor(state: EveningState): number {
  const chips = state.playerIds.map((id) => state.economy.wallets[id] ?? 0);
  return Math.max(1, median(chips) / WHEEL_MEDIAN_BASE);
}

export function startNextSpin(state: EveningState, now: number): EveningState {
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
  const chips = scaledWheelPrizes(state.wheel.factor)[prizeIndex].chips;
  const economy = injectChips(state.economy, playerId, chips, now, {
    prizeIndex,
    gameNumber: state.gameNumber,
  });
  return {
    ...state,
    economy,
    wheel: {
      ...state.wheel,
      ...(state.wheel.bonus
        ? {}
        : {
            spinsUsed: {
              ...state.wheel.spinsUsed,
              [playerId]: (state.wheel.spinsUsed[playerId] ?? 0) + 1,
            },
            lastSpinGame: { ...state.wheel.lastSpinGame, [playerId]: state.gameNumber },
          }),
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

function nextGameOrFinish(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean,
): EveningState {
  const cleared: EveningState = { ...state, wheel: { ...state.wheel, queue: [], current: null } };
  if (state.full) return fullNext(cleared, now, rng, isConnected);
  const last = lastGameNumber(state);
  if (last !== null && state.gameNumber >= last) {
    return { ...cleared, phase: 'finished', phaseEndsAt: null, round: null, choice: null };
  }
  void rng;
  return enterChoosing(cleared, now);
}

/** Advances the machine on deadlines. Safe to call as often as you like. */
export function tick(state: EveningState, now: number, ctx: TickContext): EveningState {
  // Stage 7.5: a paused evening stands still until the host resumes it.
  if (state.paused) return state;
  ctx = { ...ctx, isConnected: awakeIn(state, ctx.isConnected) };
  if (state.full) {
    const next = tickFull(state, now, ctx);
    if (next !== state) return next;
  }
  if (state.phase === 'choosing' && state.full) state = admitLateJoiners(state, now);
  else if (state.phase === 'choosing') {
    // Whoever joined mid-evening is in as soon as nobody is playing: they count for the
    // games that need more players, before one is picked.
    state = refreshChoice(admitLateJoiners(state, now), ctx.isConnected);
  }
  if (state.phase === 'playing' && state.game) {
    const mod = getGameModule(state.game.kind);
    if (!mod) return state;
    let game = mod.onTick(state.game, {
      now,
      rng: ctx.rng,
      isConnected: ctx.isConnected,
      ...houseStakes(state),
    });
    if (
      houseTableDone(state) &&
      mod.requestStop &&
      !(game as { stopAfterRound?: boolean }).stopAfterRound &&
      !(game as { effects?: unknown[] }).effects?.length &&
      !mod.isDone(game)
    )
      game = mod.requestStop(game, now);
    if (game === state.game) return state;
    return withGame(state, game, now);
  }
  // Waiting mode: the vote and the results move on as soon as everyone online is done
  // (also when the last player who had not answered disconnects).
  if (waiting(state) && state.phaseEndsAt === null) {
    if (state.phase === 'choosing' && state.choice && !state.choice.picked)
      return !hostPicks(state) && everyoneVoted(state, ctx.isConnected)
        ? resolveChoice(state, now, ctx.rng)
        : state;
    if (state.phase === 'results')
      return everyoneReady(state, ctx.isConnected)
        ? afterResults(state, now, ctx.rng, ctx.isConnected)
        : state;
  }
  if (state.phaseEndsAt === null || now < state.phaseEndsAt) return state;
  switch (state.phase) {
    case 'choosing':
      if (state.choice?.picked) return enterGame(state, now, ctx.rng, ctx.isConnected);
      return hostPicks(state)
        ? autoHostPick(state, now, ctx.rng)
        : resolveChoice(state, now, ctx.rng);
    case 'betting':
      return lockBets(state, now, ctx.isConnected);
    case 'buyin':
      return closeBuyIn(state, now, ctx.rng, ctx.isConnected);
    case 'reveal': {
      // The game itself now runs until it reports its outcome.
      const mod = state.currentGame ? getGameModule(state.currentGame) : null;
      // Stage 9: an asleep phone that did not bet only watches (a bettor always plays).
      const bets = state.round?.locked ?? {};
      const inGame = state.playerIds.filter((id) => ctx.isConnected(id) || (bets[id] ?? 0) > 0);
      const playing = inGame.length >= (mod?.minPlayers ?? 1) ? inGame : state.playerIds;
      return {
        ...state,
        phase: 'playing',
        phaseEndsAt: null,
        gamePlayers: playing,
        game: mod
          ? mod.start({
              playerIds: playing,
              now,
              rng: ctx.rng,
              finalGame: isFinalGame(state),
            })
          : null,
      };
    }
    case 'results':
      return afterResults(state, now, ctx.rng, ctx.isConnected);
    case 'wheel': {
      const current = state.wheel.current;
      if (current?.status === 'waiting') return spinWheel(state, current.playerId, now, ctx.rng);
      const queue = state.wheel.queue.slice(1);
      const next = { ...state, wheel: { ...state.wheel, queue, current: null } };
      return queue.length > 0
        ? startNextSpin(next, now)
        : nextGameOrFinish(next, now, ctx.rng, ctx.isConnected);
    }
    default:
      return state;
  }
}

/** Next deadline of the evening or of the running game (host clock), or null. */
export function nextDeadline(state: EveningState): number | null {
  if (state.paused) return null;
  if (state.phase === 'playing' && state.game) {
    return getGameModule(state.game.kind)?.nextDeadline(state.game) ?? null;
  }
  return state.phaseEndsAt;
}

/** Run `tick` until nothing changes (used after a TV refresh with stale deadlines). */
export function catchUp(state: EveningState, now: number, ctx: TickContext): EveningState {
  let current = state;
  for (let i = 0; i < 400; i++) {
    const next = tick(current, now, ctx);
    if (next === current) return current;
    current = next;
  }
  return current;
}

/**
 * Stage 4: the host ends the evening whenever they like ("סיום ערב"). A running
 * game is cancelled first (every bet goes back), then the podium.
 */
export function finishEvening(state: EveningState, now: number): EveningState {
  if (state.phase === 'lobby' || state.phase === 'finished') return state;
  let s: EveningState = state.paused ? hostResume(state, now) : state;
  if (s.full?.duel && ['duel', 'playing'].includes(s.phase)) s = cancelDuel(s, now);
  if (['betting', 'buyin', 'reveal', 'playing'].includes(s.phase)) {
    try {
      s = cancelGame(s, now);
    } catch {
      // Nothing to refund (e.g. the dummy ranked game before bets).
    }
  }
  if (s.full) return finishFull(s, now);
  return {
    ...s,
    phase: 'finished',
    phaseEndsAt: null,
    round: null,
    choice: null,
    game: null,
    wheel: { ...s.wheel, queue: [], current: null },
  };
}

/** Stage 20: a game the host ended early says nothing about how long it takes. */
const cutShort = (state: EveningState): EveningState =>
  state.cut ? state : { ...state, cut: true };

/**
 * "להוציא מהמשחק הזה": from now until the next game this game goes on without them. No
 * turn, no seat, no waiting (`GameModule.leave`). An open bet against the house goes back,
 * a poker stack is cashed out at the end, and in a duel the other one wins.
 */
export function benchPlayer(
  prev: EveningState,
  playerId: string,
  now: number,
  rng: Rng,
  isConnected: (playerId: string) => boolean = () => true,
): EveningState {
  if (prev.phase !== 'playing' && prev.phase !== 'buyin') throw new EveningError('WRONG_PHASE');
  if (prev.paused) throw new EveningError('PAUSED');
  if (!prev.playerIds.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
  if (prev.benched?.includes(playerId)) return prev;
  if (isDuelGame(prev)) {
    const other = prev.gamePlayers?.find((id) => id !== playerId);
    if (!other || !prev.gamePlayers!.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
    return duelGameOver(prev, { kind: 'prize', scores: { [other]: 1, [playerId]: 0 } }, now);
  }
  const state: EveningState = {
    ...prev,
    benched: [...(prev.benched ?? []), playerId],
    gamePlayers: prev.gamePlayers && prev.gamePlayers.filter((id) => id !== playerId),
  };
  const awake = awakeIn(state, isConnected);
  if (state.phase === 'buyin') {
    const table = state.table!;
    if (!table.seated.includes(playerId)) return state;
    const { [playerId]: _draft, ...drafts } = table.drafts;
    const { [playerId]: _locked, ...confirmed } = table.confirmed;
    const seated = table.seated.filter((id) => id !== playerId);
    const spectators = [...table.spectators, playerId];
    const next = { ...state, table: { ...table, seated, spectators, drafts, confirmed } };
    if (seated.length < (getGameModule(table.gameId)?.minPlayers ?? 2))
      return cancelGame(next, now);
    const everyone = seated.every((id) => !awake(id) || id in confirmed);
    return everyone ? closeBuyIn(next, now, rng, awake) : next;
  }
  const mod = state.game ? getGameModule(state.game.kind) : null;
  if (!state.game || !mod?.leave) return state;
  const game = mod.leave(state.game, playerId, {
    now,
    rng,
    isConnected: awake,
    ...houseStakes(state),
  });
  if (game === state.game) return state;
  // Too few left: how long it took says nothing about this game.
  return withGame(mod.isDone(game) ? cutShort(state) : state, game, now);
}

/**
 * Stage 4.5, the host's "exit the game" button.
 * - Before play (betting, reveal, buy-in): the game is cancelled now and every bet goes back.
 * - Between rounds of a running game: it ends now, results as usual.
 * - In the middle of a round: the round finishes and pays as usual, then the game
 *   ends ("last round"). Pressing again before that cancels the exit.
 * A game without `requestStop` (test dummies) is cancelled with refunds.
 */
export function hostExitGame(prev: EveningState, now: number): EveningState {
  if (prev.full?.duel && ['duel', 'playing'].includes(prev.phase)) return cancelDuel(prev, now);
  const state = cutShort(prev);
  if (['betting', 'reveal', 'buyin'].includes(state.phase)) return cancelGame(state, now);
  if (state.phase !== 'playing' || !state.game) throw new EveningError('WRONG_PHASE');
  const game = state.game as AnyGameState & { stopAfterRound?: boolean; asked?: number };
  const mod = getGameModule(game.kind);
  if (!mod?.requestStop) return cancelGame(state, now);
  if (game.stopAfterRound) {
    // Already ending on its own (trivia jumped to the final board): nothing to undo.
    if (game.asked !== undefined) return state;
    return { ...state, game: { ...game, stopAfterRound: false } as unknown as AnyGameState };
  }
  return withGame(state, mod.requestStop(game as never, now) as AnyGameState, now);
}

/** True while the running game will end after the current round (the "last round" bar). */
export function isExitPending(state: EveningState): boolean {
  return (
    state.phase === 'playing' &&
    !!(state.game as { stopAfterRound?: boolean } | null)?.stopAfterRound
  );
}

/** After the podium: free games again, and everyone keeps their chips. */
export function continueEvening(state: EveningState, now: number): EveningState {
  if (state.phase !== 'finished') throw new EveningError('WRONG_PHASE');
  return enterChoosing(
    { ...state, full: null, lastResult: null, wheel: createEvening().wheel },
    now,
  );
}

/**
 * Ends the evening and returns to the lobby. Wallets do not carry over: the
 * next evening starts everyone at 1,000 again.
 */
export function resetToLobby(state: EveningState): EveningState {
  return { ...createEvening(state.config), lengths: state.lengths };
}

export { EconomyError };

// --- Stage 7.5: the host's stop button --------------------------------------------

/** Phases in which "עצור" (pause) is offered: a game is being set up or played. */
export function canPause(state: EveningState): boolean {
  // Stage 20: "הפסקה" in a full evening, whatever is on the screen.
  if (state.full) return !['lobby', 'finished'].includes(state.phase);
  return ['betting', 'reveal', 'buyin', 'playing'].includes(state.phase);
}

/** "⏸ עצור": the clock stops for the evening and the game; phones show a pause screen. */
export function hostPause(state: EveningState, now: number): EveningState {
  if (state.paused) return state;
  if (!canPause(state)) throw new EveningError('WRONG_PHASE');
  return { ...state, paused: { at: now } };
}

/** Host-clock times (ms since 1970) inside a state: everything between 2001 and 2286. */
const isClockTime = (v: number) => v > 1e12 && v < 1e13;

/** Moves every host-clock time in `value` by `delta` ms (deadlines, starts, "at"s). */
export function shiftClock<T>(value: T, delta: number): T {
  const fix = (v: unknown): unknown => {
    if (typeof v === 'number') return isClockTime(v) ? v + delta : v;
    if (Array.isArray(v)) return v.map(fix);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, fix(x)]),
      );
    return v;
  };
  return fix(value) as T;
}

/**
 * "▶ המשך": every deadline of the evening and the game moves on by the length of
 * the pause, so each timer resumes exactly where it stopped. The ledger keeps its
 * real times.
 */
export function hostResume(state: EveningState, now: number): EveningState {
  if (!state.paused) return state;
  const delta = Math.max(0, now - state.paused.at);
  const { economy, config, ...rest } = state;
  const shifted = shiftClock({ ...rest, paused: null }, delta);
  return { ...shifted, economy, config } as EveningState;
}

/**
 * "⏹ סיום המשחק עכשיו" (from the pause screen): the game ends right away, with no
 * waiting for the round. What was won so far stays won:
 * - before play (bets, buy-in): cancelled, everything goes back;
 * - prize games: the prize by the scores so far (trivia: the share of questions asked);
 * - house games: settled rounds stay, open bets go back;
 * - poker: each player keeps their stack, and this hand's bets go back;
 * - a ranked game mid-play : cancelled, the bets go back.
 */
export function hostEndGameNow(state: EveningState, now: number): EveningState {
  const open: EveningState = state.paused ? hostResume(state, now) : state;
  if (open.full?.duel && ['duel', 'playing'].includes(open.phase)) return cancelDuel(open, now);
  const s = cutShort(open);
  if (['betting', 'reveal', 'buyin'].includes(s.phase)) return cancelGame(s, now);
  if (s.phase !== 'playing') throw new EveningError('WRONG_PHASE');
  const mod = s.game ? getGameModule(s.game.kind) : null;
  if (!mod || !s.game) return cancelGame(s, now);
  try {
    if (mod.closeNow) {
      const paid = withGame(s, mod.closeNow(s.game, now) as AnyGameState, now);
      return paid.phase === 'playing'
        ? finishWithOutcome(paid, mod.outcome(paid.game!), now)
        : paid;
    }
    const stopped = (mod.requestStop ? mod.requestStop(s.game, now) : s.game) as AnyGameState;
    const outcome = mod.outcome(stopped);
    if (outcome.kind === 'ranked') return cancelGame(s, now);
    return finishWithOutcome({ ...s, game: stopped }, outcome, now);
  } catch {
    return cancelGame(s, now);
  }
}

/**
 * A backup from an older version may be in the middle of a game that is no longer in the
 * catalog (the coin flip, until stage 20): it is called off, the bets go back, and the
 * evening goes on from the picker.
 */
export function repairEvening(state: EveningState, now: number): EveningState {
  const gone = (id: string | null | undefined) => !!id && !(id in GAME_CATALOG);
  if (state.phase === 'lobby' || state.phase === 'finished')
    return gone(state.lastResult?.gameId) ? { ...state, lastResult: null } : state;
  const bad =
    gone(state.currentGame) ||
    gone(state.game?.kind) ||
    gone(state.lastResult?.gameId) ||
    gone(state.lastPlayed) ||
    !!state.choice?.options.some(gone);
  if (!bad) return state;
  let s: EveningState = state.paused ? hostResume(state, now) : state;
  const running = gone(s.currentGame) || gone(s.game?.kind);
  if (running) {
    s = { ...s, currentGame: 'dummy', game: null };
    if (['betting', 'reveal', 'playing'].includes(s.phase)) s = cancelGame(s, now);
  }
  s = {
    ...s,
    lastPlayed: gone(s.lastPlayed) ? null : s.lastPlayed,
    lastResult: running || gone(s.lastResult?.gameId) ? null : s.lastResult,
  };
  // A game that is still in the catalog plays on; everything else goes back to the picker.
  return ['betting', 'buyin', 'reveal', 'playing'].includes(s.phase) ? s : enterChoosing(s, now);
}
