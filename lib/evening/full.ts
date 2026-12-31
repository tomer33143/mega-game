import {
  awardChips,
  transferChips,
  DUEL_ASLEEP_SECONDS,
  DUEL_DRAW_SECONDS,
  DUEL_HEAD_BONUS,
  DUEL_INTRO_SECONDS,
  DUEL_PICK_SECONDS,
  DUEL_RESULT_SECONDS,
  DUEL_STAKES_SECONDS,
  FULL_BOUNTY,
  FULL_CARDS,
  FULL_DUEL_EVERY,
  FULL_DUEL_MIN_GAMES,
  FULL_KING_RESERVE_MINUTES,
  FULL_LAST_ROUND_LATE_MINUTES,
  FULL_LAST_ROUND_MINUTES,
  FULL_LAST_ROUND_POT,
  FULL_LEADER_EVERY,
  FULL_MINUTES_DEFAULT,
  FULL_MINUTES_MAX,
  FULL_MINUTES_MIN,
  FULL_MINUTES_STEP,
  FULL_MYSTERY_EVERY,
  FULL_MYSTERY_POT,
  FULL_POWER_EVERY,
  HALFTIME_SPINS,
  KING_INTRO_SECONDS,
  KING_WINS,
} from '@/lib/economy';
import { getGameModule } from '@/lib/games/registry';
import { GameOutcome } from '@/lib/games/types';
import { Rng, shuffle } from '@/lib/random';
import { NewsLine, newsAfter } from './announcer';
import { DuelState, kingDuel, newDuel, withOpponent } from './duel';
import {
  admitLateJoiners,
  AnyGameState,
  createEvening,
  disabledGames,
  EveningConfig,
  EveningError,
  EveningState,
  gamePool,
  getExtras,
  removeFromEvening,
  sec,
  settleExtras,
  startEvening,
  startNextSpin,
  TickContext,
  wheelFactor,
  withGame,
} from './evening';
import { GAME_CATALOG, GameId, isBotId, peopleOnly } from './games';
import {
  dueNow,
  fitsClock,
  gamesUntil,
  lastRoundPool,
  pickCards,
  PlayedGame,
  powerFor,
  rememberLength,
  standings,
} from './plan';

/**
 * Stage 20, the full evening ("ערב שלם", docs/evening.md): the TV runs the whole night by
 * the clock. Three cards and a vote, the game, the wheel, and by schedule a duel, the
 * leader's turn or halftime; at the end the king duel and the summary. This file is the
 * flow; the decisions are in `plan.ts` and `duel.ts`, and everything here is pure.
 */

export interface FullSettings {
  minutes: number;
  /** Bots play too: only games that have bots are offered. */
  bots: boolean;
}

export interface FullMark {
  at: number;
  /** What led to these wallets. */
  what: 'start' | 'game' | 'duel' | 'king' | 'end';
  gameId: GameId | null;
  wallets: Record<string, number>;
}

export interface DuelLog {
  kind: DuelState['kind'];
  a: string;
  b: string;
  winner: string | null;
  paid: number;
  /** The one who won had fewer chips when it began. */
  upset: boolean;
}

export interface FullEvening extends FullSettings {
  startedAt: number;
  endsAt: number;
  halfAt: number;
  halftimeDone: boolean;
  /** Votes and turns so far. */
  rounds: number;
  /** The round of the last mystery card, power and leader's turn; games before the last duel. */
  last: { mystery: number; power: number; leader: number; duel: number };
  played: PlayedGame[];
  /** Did not vote: out of the games until they tap "אני כאן". */
  asleep: string[];
  /** How many times each player was found asleep (for the titles). */
  sleeps: Record<string, number>;
  duelled: string[];
  jokers: string[];
  /** "עוד פעם!": who asks for it now, whether it was used, and the game to play again. */
  again: { votes: string[]; used: boolean; game: GameId | null };
  duel: DuelState | null;
  duels: DuelLog[];
  /** The winner of a duel for the crown: picks the next game. */
  crown: string | null;
  /** Halftime spins that wait. */
  spins: string[];
  history: FullMark[];
  /** What the announcer says now. */
  news: NewsLine[];
  redeal?: boolean;
  /** The last round before the king duel: it is on now, or it was played. */
  lastRound?: 'on' | 'done' | null;
  king: string | null;
}

type Awake = (playerId: string) => boolean;

const chipsOf = (s: EveningState, id: string) => s.economy.wallets[id] ?? 0;
const withFull = (s: EveningState, patch: Partial<FullEvening>): EveningState => ({
  ...s,
  full: { ...s.full!, ...patch },
});

/** Phones that count: connected, not taken out of this game, and not asleep in a full evening. */
export function awakeIn(state: EveningState, isConnected: Awake): Awake {
  const benched = state.phase === 'playing' || state.phase === 'buyin' ? (state.benched ?? []) : [];
  const asleep = state.full?.asleep ?? [];
  if (!benched.length && !asleep.length) return isConnected;
  return (id) => isConnected(id) && !benched.includes(id) && !asleep.includes(id);
}

export function clampFullMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return FULL_MINUTES_DEFAULT;
  const step = Math.round(minutes / FULL_MINUTES_STEP) * FULL_MINUTES_STEP;
  return Math.min(FULL_MINUTES_MAX, Math.max(FULL_MINUTES_MIN, step));
}

/**
 * A full evening is a stretch of time inside a longer night: whoever is already playing
 * brings the chips they have, and new players get what a late joiner gets.
 */
function carryOn(
  state: EveningState,
  playerIds: string[],
  now: number,
  config: Partial<EveningConfig>,
): EveningState {
  if (state.phase !== 'finished' && (state.phase !== 'choosing' || state.choice?.picked))
    throw new EveningError('WRONG_PHASE');
  let s = state;
  for (const id of state.playerIds)
    if (isBotId(id) && !playerIds.includes(id)) s = removeFromEvening(s, id, now);
  s = admitLateJoiners(
    { ...s, pendingIds: playerIds.filter((id) => !s.playerIds.includes(id)) },
    now,
  );
  return {
    ...s,
    config: { ...s.config, ...config, totalGames: 0 },
    // The round that waited in the picker was never played.
    gameNumber: state.phase === 'choosing' ? s.gameNumber - 1 : s.gameNumber,
    wheel: createEvening().wheel,
    lastResult: null,
  };
}

export function startFullEvening(
  from: EveningState,
  playerIds: string[],
  now: number,
  rng: Rng,
  settings: FullSettings,
  config: Partial<EveningConfig> = {},
  isConnected: Awake = () => true,
): EveningState {
  const minutes = clampFullMinutes(settings.minutes);
  const s =
    from.phase === 'lobby'
      ? {
          ...startEvening(from, playerIds, now, rng, { ...config, totalGames: 0 }),
          gameNumber: 0,
        }
      : carryOn(from, playerIds, now, config);
  const full: FullEvening = {
    minutes,
    bots: settings.bots,
    startedAt: now,
    endsAt: now + minutes * 60_000,
    // The middle of the time for games (the end belongs to the king duel).
    halfAt: now + (minutes - FULL_KING_RESERVE_MINUTES) * 30_000,
    halftimeDone: false,
    rounds: 0,
    last: { mystery: 0, power: 0, leader: 0, duel: 0 },
    played: [],
    asleep: [],
    sleeps: {},
    duelled: [],
    jokers: [],
    again: { votes: [], used: false, game: null },
    duel: null,
    duels: [],
    crown: null,
    spins: [],
    history: [{ at: now, what: 'start', gameId: null, wallets: { ...s.economy.wallets } }],
    news: [],
    king: null,
  };
  const ready = { ...s, full, lengths: from.lengths };
  return deal(ready, now, rng, isConnected);
}

// --- Cards --------------------------------------------------------------------------------

/** A shop (scratch cards) has no end of its own and no winner: not in a full evening. */
const contests = (state: EveningState) => gamePool(state).filter((id) => !GAME_CATALOG[id].shop);

/** Games that can be played now by whoever is awake; `clock`: and that fit the time left. */
export function fullPool(
  state: EveningState,
  now: number,
  isConnected: Awake,
  clock = true,
): GameId[] {
  const full = state.full!;
  const options = contests(state);
  const disabled = disabledGames(state, options, awakeIn(state, isConnected));
  return options.filter(
    (id) =>
      !disabled[id] &&
      !(full.bots && (peopleOnly(id) || GAME_CATALOG[id].botsSupported === false)) &&
      (!clock || fitsClock(id, now, full.endsAt, state.lengths ?? {})),
  );
}

/** After this round there is no time for another: fewer than a full vote fit before it. */
export function isLastRound(state: EveningState, now: number, isConnected: Awake): boolean {
  const all = fullPool(state, now, isConnected, false).length;
  const fit = fullPool(state, now, isConnected).length;
  return fit < Math.max(1, Math.min(FULL_CARDS, all));
}

/** The king duel: the last round was played, or the evening is already too late for one. */
export function timeUp(state: EveningState, now: number): boolean {
  const full = state.full!;
  const late = now - gamesUntil(full.endsAt) > FULL_LAST_ROUND_LATE_MINUTES * 60_000;
  return full.lastRound === 'done' || late;
}

/** What this round is played with: everything that fits, or the games of the last round. */
function roundPool(state: EveningState, now: number, isConnected: Awake): GameId[] {
  if (state.full!.lastRound !== 'on') return fullPool(state, now, isConnected);
  const all = fullPool(state, now, isConnected, false);
  return lastRoundPool(all, now, state.full!.endsAt, state.lengths ?? {});
}

/** A new round: the crown's pick, the leader's turn, or three cards with whatever is due. */
function deal(prev: EveningState, now: number, rng: Rng, isConnected: Awake): EveningState {
  const joined = admitLateJoiners(prev, now);
  const again = !!joined.full!.redeal;
  const lastRound = isLastRound(joined, now, isConnected) ? 'on' : null;
  const state = withFull(joined, { redeal: false, lastRound });
  const full = state.full!;
  const rounds = full.rounds + (again ? 0 : 1);
  const awake = awakeIn(state, isConnected);
  const here = state.playerIds.filter(awake);
  const wallets = state.economy.wallets;
  const pool = roundPool(state, now, isConnected);
  const base: EveningState = {
    ...state,
    phase: 'choosing',
    gameNumber: state.gameNumber + (again ? 0 : 1),
    round: null,
    table: null,
    currentGame: null,
    game: null,
    boost: null,
    ready: null,
    benched: [],
    phaseEndsAt: state.config.waitForPlayers ? null : now + sec(state.config.choiceSeconds),
  };
  const choice = {
    options: pool,
    disabled: {},
    votes: {},
    picked: null,
    pickedBy: null,
    wheelFrom: null,
  };
  const picker = (id: string, why: 'leader' | 'power' | 'crown', last = full.last) =>
    withFull(
      { ...base, choice: { ...choice, picker: { id, why } } },
      { rounds, last, crown: null },
    );

  if (full.crown && here.includes(full.crown)) return picker(full.crown, 'crown');
  const order = standings(wallets, here, rng);
  if (order.length > 1 && dueNow(rounds - full.last.leader, FULL_LEADER_EVERY, rng))
    return picker(order[0], 'leader', { ...full.last, leader: rounds });
  const power = dueNow(rounds - full.last.power, FULL_POWER_EVERY, rng)
    ? powerFor(wallets, here, rng)
    : null;
  const last = { ...full.last, power: power ? rounds : full.last.power };
  if (power?.kind === 'pick') return picker(power.id, 'power', last);

  const cards = pickCards({ pool, played: full.played, lengths: state.lengths ?? {}, rng });
  const closed = shuffle(
    cards.filter((id) => GAME_CATALOG[id].kind === 'prize'),
    rng,
  )[0];
  const mystery =
    closed && !lastRound && dueNow(rounds - full.last.mystery, FULL_MYSTERY_EVERY, rng)
      ? closed
      : null;
  // A veto needs a card to spare.
  const usable = power && (power.kind === 'double' || cards.length > 2) ? power : null;
  return withFull(
    {
      ...base,
      choice: {
        ...choice,
        options: cards,
        mystery,
        power: usable && { id: usable.id, kind: usable.kind as 'double' | 'veto' },
      },
    },
    { rounds, crown: null, last: { ...last, mystery: mystery ? rounds : last.mystery } },
  );
}

/**
 * The vote closes: whoever did not vote is asleep, and cards that need more players than
 * voted are out (unless that leaves nothing).
 */
export function fullPicked(state: EveningState): EveningState {
  const choice = state.choice!;
  const full = state.full!;
  const voted = state.playerIds.filter((id) => id in choice.votes);
  if (!voted.length) return state;
  const missing = state.playerIds.filter((id) => !(id in choice.votes));
  const sleeps = { ...full.sleeps };
  for (const id of missing) if (!full.asleep.includes(id)) sleeps[id] = (sleeps[id] ?? 0) + 1;
  const next = withFull(state, { asleep: missing, sleeps });
  const disabled = disabledGames(next, choice.options, (id) => voted.includes(id));
  return { ...next, choice: { ...choice, disabled } };
}

/** What the full evening puts on the game that starts now. */
export function fullBoost(state: EveningState): EveningState {
  const { choice, full } = state;
  if (!full || !choice) return state;
  const jokers = choice.jokers ?? [];
  return {
    ...withFull(state, { jokers: [...full.jokers, ...jokers], news: [] }),
    boost: {
      ...(choice.mystery && choice.mystery === choice.picked ? { pot: FULL_MYSTERY_POT } : {}),
      ...(full.lastRound === 'on' ? { pot: FULL_LAST_ROUND_POT } : {}),
      ...(jokers.length ? { jokers } : {}),
      ...(choice.picker?.why === 'leader'
        ? { bounty: { on: choice.picker.id, chips: FULL_BOUNTY } }
        : {}),
    },
  };
}

/** May this player double their own prize in the game that is about to start? */
export function canJoker(state: EveningState, playerId: string): boolean {
  const { choice, full } = state;
  return (
    !!full &&
    state.phase === 'choosing' &&
    !!choice?.picked &&
    GAME_CATALOG[choice.picked].kind === 'prize' &&
    choice.mystery !== choice.picked &&
    state.playerIds.includes(playerId) &&
    !full.asleep.includes(playerId) &&
    !full.jokers.includes(playerId) &&
    !choice.jokers?.includes(playerId)
  );
}

/** May the players ask for the last game again? */
export function canAgain(state: EveningState, now: number): boolean {
  const { full, lastResult } = state;
  return (
    !!full &&
    state.phase === 'results' &&
    !full.again.used &&
    !full.lastRound &&
    !!lastResult &&
    !lastResult.refunded &&
    fitsClock(lastResult.gameId, now, full.endsAt, state.lengths ?? {})
  );
}

// --- Between games ------------------------------------------------------------------------

/** A game ended (not a duel): the log, the length, the news. */
export function closeFullGame(state: EveningState, now: number): EveningState {
  const r = state.lastResult;
  if (!r) return state;
  const full = state.full!;
  if (r.refunded) return withFull(state, { news: [], again: { ...full.again, votes: [] } });
  return mark(
    withFull(state, {
      played: [...full.played, { id: r.gameId, at: now }],
      lastRound: full.lastRound ? 'done' : null,
      again: { ...full.again, votes: [] },
    }),
    'game',
    r.gameId,
    now,
  );
}

/** Real lengths, in every evening: how long the game took, unless it was cut short. */
export function noteLength(state: EveningState, now: number): EveningState {
  const { lastResult: r, gameStartedAt: at, cut } = state;
  const next = { ...state, gameStartedAt: null, cut: false };
  if (!r || r.refunded || cut || !at) return next;
  return { ...next, lengths: rememberLength(state.lengths ?? {}, r.gameId, now - at) };
}

function mark(
  state: EveningState,
  what: FullMark['what'],
  gameId: GameId | null,
  now: number,
): EveningState {
  const full = state.full!;
  const before = full.history[full.history.length - 1]?.wallets ?? {};
  const wallets = { ...state.economy.wallets };
  return withFull(state, {
    history: [...full.history, { at: now, what, gameId, wallets }],
    news: newsAfter(before, wallets, state.playerIds),
  });
}

/** What comes after the results, the wheel, a duel or halftime. */
export function fullNext(
  prev: EveningState,
  now: number,
  rng: Rng,
  isConnected: Awake,
): EveningState {
  const state: EveningState = {
    ...prev,
    wheel: { ...prev.wheel, queue: [], current: null },
    game: null,
    currentGame: null,
    choice: null,
    round: null,
    phaseEndsAt: null,
  };
  const full = state.full!;
  if (full.spins.length)
    return startNextSpin(
      {
        ...withFull(state, { spins: [] }),
        phase: 'wheel',
        wheel: { ...state.wheel, queue: full.spins, factor: wheelFactor(state), bonus: true },
      },
      now,
    );
  if (full.again.game) {
    const id = full.again.game;
    const s = deal(
      withFull(state, { again: { ...full.again, game: null } }),
      now,
      rng,
      isConnected,
    );
    return {
      ...withFull(s, { last: full.last, crown: full.crown }),
      choice: {
        options: [id],
        disabled: {},
        votes: {},
        picked: id,
        pickedBy: 'vote',
        wheelFrom: null,
        again: true,
      },
      phaseEndsAt: now + sec(state.config.pickedHoldSeconds),
    };
  }
  const awake = awakeIn(state, isConnected);
  const here = state.playerIds.filter(awake);
  if (timeUp(state, now)) {
    const king = full.duels.some((d) => d.kind === 'king')
      ? null
      : kingDuel(here, state.economy.wallets, contests(state), rng);
    return king ? openDuel(state, king, now) : finishFull(state, now, rng);
  }
  if (!full.halftimeDone && now >= full.halfAt && full.played.length > 0)
    return halftime(state, here, now);
  if (
    duelDue(full, rng) &&
    now + (5 + FULL_LAST_ROUND_MINUTES) * 60_000 <= gamesUntil(full.endsAt)
  ) {
    const duel = newDuel({
      ids: here,
      duelled: full.duelled,
      wallets: state.economy.wallets,
      pool: contests(state),
      rng,
    });
    if (duel) return openDuel(state, duel, now);
  }
  return deal(state, now, rng, isConnected);
}

/** About once in 4–5 games, never in the first two. */
function duelDue(full: FullEvening, rng: Rng): boolean {
  const games = full.played.length;
  const since = games - full.last.duel;
  if (games < FULL_DUEL_MIN_GAMES || since < FULL_DUEL_EVERY - 1) return false;
  return since >= FULL_DUEL_EVERY || rng() < 1 / 2;
}

function halftime(state: EveningState, here: string[], now: number): EveningState {
  const count = HALFTIME_SPINS.find((h) => here.length <= h.players)?.spins ?? 1;
  const spins = standings(state.economy.wallets, here)
    .reverse()
    .slice(0, Math.min(count, here.length - 1));
  return {
    ...withFull(state, { halftimeDone: true, spins }),
    phase: 'halftime',
    ready: null,
    phaseEndsAt: state.config.waitForPlayers ? null : now + sec(state.config.resultsSeconds),
  };
}

export function finishFull(state: EveningState, now: number, rng: Rng = () => 0): EveningState {
  const s = mark(state, 'end', null, now);
  return {
    ...withFull(s, {
      king: standings(s.economy.wallets, s.playerIds, rng)[0] ?? null,
      duel: null,
      news: [],
    }),
    phase: 'finished',
    phaseEndsAt: null,
    round: null,
    choice: null,
    game: null,
    ready: null,
  };
}

// --- Duels --------------------------------------------------------------------------------

export const isDuelGame = (state: EveningState): boolean =>
  state.phase === 'playing' && state.full?.duel?.step === 'play';

const setDuel = (s: EveningState, patch: Partial<DuelState>): EveningState =>
  withFull(s, { duel: { ...s.full!.duel!, ...patch } });

function openDuel(state: EveningState, duel: DuelState, now: number): EveningState {
  const seconds = duel.kind === 'king' ? KING_INTRO_SECONDS : DUEL_INTRO_SECONDS;
  return {
    ...withFull(state, { duel, news: [] }),
    phase: 'duel',
    boost: null,
    benched: [],
    ready: null,
    phaseEndsAt: now + sec(seconds),
  };
}

/** The next bets of the others open; each game of a duel is a game number of its own. */
function openStakes(state: EveningState, seconds: number, now: number): EveningState {
  const d = state.full!.duel!;
  const s: EveningState = {
    ...state,
    gameNumber: state.gameNumber + 1,
    extras: {
      ...getExtras(state),
      challenges: [],
      audience: {},
      audienceClosesAt: now + sec(seconds),
    },
    phaseEndsAt: now + sec(seconds),
  };
  return state.playerIds.length > 2 || d.step === 'draw'
    ? s
    : { ...s, phaseEndsAt: now + sec(Math.min(seconds, 5)) };
}

const toGamePick = (s: EveningState, picker: string, now: number): EveningState => ({
  ...setDuel(s, { step: 'game', picker }),
  phaseEndsAt: now + sec(DUEL_PICK_SECONDS),
});

function toDraw(state: EveningState, now: number, rng: Rng): EveningState {
  const d = state.full!.duel!;
  const fresh = d.options.filter((id) => !d.games.includes(id));
  const id = shuffle(fresh.length ? fresh : d.options, rng)[0];
  const s = setDuel(state, { step: 'draw', picker: null, games: [...d.games, id] });
  // The blind duel starts right after the wheel: the others bet while it turns.
  return d.kind === 'blind'
    ? openStakes(s, DUEL_DRAW_SECONDS, now)
    : { ...s, phaseEndsAt: now + sec(DUEL_DRAW_SECONDS) };
}

function pickOpponent(s: EveningState, b: string, now: number, rng: Rng): EveningState {
  const next = withFull(s, { duel: withOpponent(s.full!.duel!, b, s.economy.wallets) });
  return s.full!.duel!.kind === 'blind'
    ? toDraw(next, now, rng)
    : toGamePick(next, s.full!.duel!.a, now);
}

function pickDuelGame(s: EveningState, id: GameId, now: number): EveningState {
  const games = [...s.full!.duel!.games, id];
  return openStakes(setDuel(s, { step: 'stakes', picker: null, games }), DUEL_STAKES_SECONDS, now);
}

function playDuel(state: EveningState, now: number, rng: Rng): EveningState {
  const d = state.full!.duel!;
  const gameId = d.games[d.games.length - 1];
  const mod = getGameModule(gameId);
  if (!mod) return cancelDuel(state, now);
  const playerIds = [d.a, d.b!];
  const game = mod.start({ playerIds, now, rng, finalGame: false, duel: true }) as AnyGameState;
  const s: EveningState = {
    ...setDuel(state, { step: 'play', scores: null }),
    phase: 'playing',
    phaseEndsAt: null,
    currentGame: gameId,
    round: null,
    table: null,
    tables: null,
    gamePlayers: playerIds,
    benched: [],
    extras: { ...getExtras(state), audienceClosesAt: null },
  };
  return withGame({ ...s, game }, game, now);
}

/** A game of a duel ended: who took it, and is the duel decided? */
export function duelGameOver(state: EveningState, outcome: GameOutcome, now: number): EveningState {
  const d = state.full!.duel!;
  const b = d.b!;
  const scores = outcome.kind === 'prize' ? outcome.scores : {};
  const diff = (scores[d.a] ?? 0) - (scores[b] ?? 0);
  // A tie: the king duel must have a winner, so a draw decides; any other one is off.
  const winner = diff > 0 ? d.a : diff < 0 ? b : d.kind === 'king' ? (d.coin ? d.a : b) : null;
  const loser = winner === d.a ? b : d.a;
  const extras = settleExtras(state, winner ? [[winner], [loser]] : null, now);
  let s: EveningState = {
    ...state,
    economy: extras.economy,
    extras: { ...getExtras(state), audience: {}, audienceClosesAt: null },
    phase: 'duel',
    game: null,
    currentGame: null,
  };
  s = setDuel(s, {
    scores,
    drawn: !diff,
    audience: extras.audience,
    winners: winner ? [...d.winners, winner] : d.winners,
    wins: winner ? { ...d.wins, [winner]: (d.wins[winner] ?? 0) + 1 } : d.wins,
  });
  if (d.kind === 'king' && winner && s.full!.duel!.wins[winner] < KING_WINS)
    return { ...setDuel(s, { step: 'between' }), phaseEndsAt: now + sec(DUEL_RESULT_SECONDS) };
  return closeDuel(s, winner, now);
}

function closeDuel(state: EveningState, winner: string | null, now: number): EveningState {
  const full = state.full!;
  const d = full.duel!;
  const b = d.b!;
  const loser = winner === d.a ? b : d.a;
  const meta = { gameNumber: state.gameNumber, duel: d.kind };
  let economy = state.economy;
  const paid = winner ? Math.min(d.amount, chipsOf(state, loser)) : 0;
  if (winner && paid) economy = transferChips(economy, loser, winner, paid, now, meta);
  const bonus = d.kind === 'head' && winner === d.a ? DUEL_HEAD_BONUS : 0;
  if (bonus) economy = awardChips(economy, 'duel_bonus', { [d.a]: bonus }, now, meta);
  const log: DuelLog = {
    kind: d.kind,
    a: d.a,
    b,
    winner,
    paid,
    upset: !!winner && chipsOf(state, winner) < chipsOf(state, loser),
  };
  const s = withFull(
    { ...state, economy, phase: 'duel', phaseEndsAt: now + sec(DUEL_RESULT_SECONDS) },
    {
      duel: { ...d, step: 'done', picker: null, winner, paid, bonus },
      duels: [...full.duels, log],
      duelled: d.kind === 'king' ? full.duelled : [...full.duelled, d.a, b],
      crown: d.kind === 'crown' ? winner : full.crown,
      last: { ...full.last, duel: full.played.length },
    },
  );
  return mark(s, d.kind === 'king' ? 'king' : 'duel', d.games[d.games.length - 1] ?? null, now);
}

/** Someone fell asleep, or the host stopped it: no chips move, and the bets go back. */
export function cancelDuel(state: EveningState, now: number): EveningState {
  const full = state.full!;
  const extras = settleExtras(state, null, now);
  return withFull(
    {
      ...state,
      economy: extras.economy,
      extras: { ...getExtras(state), audience: {}, audienceClosesAt: null },
      phase: 'duel',
      game: null,
      currentGame: null,
      phaseEndsAt: now + sec(DUEL_RESULT_SECONDS),
    },
    {
      duel: {
        ...full.duel!,
        step: 'done',
        picker: null,
        winner: null,
        cancelled: true,
        audience: extras.audience,
      },
      last: { ...full.last, duel: full.played.length },
      // A king duel that was called off is not started again.
      duels:
        full.duel!.kind === 'king'
          ? [
              ...full.duels,
              {
                kind: 'king',
                a: full.duel!.a,
                b: full.duel!.b!,
                winner: null,
                paid: 0,
                upset: false,
              },
            ]
          : full.duels,
    },
  );
}

/** One side's phone is gone for too long. */
function watchSides(state: EveningState, now: number, isConnected: Awake): EveningState {
  const d = state.full!.duel!;
  if (d.step === 'done') return state;
  const goneAt = { ...d.goneAt };
  let changed = false;
  for (const id of [d.a, d.b]) {
    if (!id) continue;
    const gone = !isConnected(id);
    if (gone && !goneAt[id]) goneAt[id] = now;
    else if (!gone && goneAt[id]) delete goneAt[id];
    else continue;
    changed = true;
  }
  if (Object.values(goneAt).some((at) => now - at >= sec(DUEL_ASLEEP_SECONDS)))
    return cancelDuel(state, now);
  return changed ? setDuel(state, { goneAt }) : state;
}

function tickDuel(state: EveningState, now: number, ctx: TickContext): EveningState {
  const { rng, isConnected } = ctx;
  const d = state.full!.duel!;
  if (state.phaseEndsAt === null || now < state.phaseEndsAt) return state;
  switch (d.step) {
    case 'intro':
      if (d.kind === 'king') return toGamePick(state, d.a, now);
      if (d.kind === 'rob') return pickOpponent(state, d.candidates[0], now, rng);
      return {
        ...setDuel(state, { step: 'opponent', picker: d.a }),
        phaseEndsAt: now + sec(DUEL_PICK_SECONDS),
      };
    case 'opponent':
      return pickOpponent(state, shuffle(d.candidates, rng)[0], now, rng);
    case 'game': {
      const left = d.options.filter((id) => !d.games.includes(id));
      return pickDuelGame(state, shuffle(left.length ? left : d.options, rng)[0], now);
    }
    case 'draw':
      if (d.kind === 'blind') return playDuel(state, now, rng);
      return openStakes(setDuel(state, { step: 'stakes' }), DUEL_STAKES_SECONDS, now);
    case 'stakes':
      return playDuel(setDuel(state, { coin: rng() < 1 / 2 }), now, rng);
    case 'between':
      return d.games.length === 1 ? toGamePick(state, d.b!, now) : toDraw(state, now, rng);
    case 'done': {
      const s = withFull(state, { duel: null });
      return d.kind === 'king' ? finishFull(s, now, rng) : fullNext(s, now, rng, isConnected);
    }
    default:
      return state;
  }
}

// --- Clock and actions --------------------------------------------------------------------

/** What the evening does on its own. Returns the same state when nothing is due. */
export function tickFull(state: EveningState, now: number, ctx: TickContext): EveningState {
  const full = state.full!;
  if (full.duel && (state.phase === 'duel' || state.phase === 'playing')) {
    const watched = watchSides(state, now, ctx.isConnected);
    if (watched !== state) return watched;
    return state.phase === 'duel' ? tickDuel(state, now, ctx) : state;
  }
  if (state.phase === 'halftime' && state.phaseEndsAt !== null && now >= state.phaseEndsAt)
    return fullNext(state, now, ctx.rng, ctx.isConnected);
  if (state.phase !== 'choosing' || !state.choice) return state;
  if (full.redeal) return deal(state, now, ctx.rng, ctx.isConnected);
  const { choice } = state;
  if (choice.picked) {
    // The rules (and the jokers) wait for the host, except for a game they just played.
    if (!state.config.rulesGate || choice.rules || choice.again) return state;
    if (state.phaseEndsAt === null || now < state.phaseEndsAt) return state;
    return { ...state, choice: { ...choice, rules: true }, phaseEndsAt: null };
  }
  if (state.phaseEndsAt === null || now < state.phaseEndsAt) return state;
  // With timers (simulations): nobody picked in time.
  if (choice.picker) return toCards(state, now, ctx.rng, ctx.isConnected);
  if (vetoOpen(state)) return spendVeto(state, null);
  return state;
}

export const vetoOpen = (state: EveningState): boolean =>
  state.choice?.power?.kind === 'veto' && !state.choice.power.used;

function spendVeto(state: EveningState, id: GameId | null): EveningState {
  const choice = state.choice!;
  return {
    ...state,
    choice: {
      ...choice,
      options: choice.options.filter((x) => x !== id),
      mystery: choice.mystery === id ? null : choice.mystery,
      power: { ...choice.power!, used: true, ...(id ? { removed: id } : {}) },
    },
  };
}

/** The one whose turn it is does not pick: three cards for everyone instead. */
function toCards(state: EveningState, now: number, rng: Rng, isConnected: Awake): EveningState {
  const pool = roundPool(state, now, isConnected);
  const options = pickCards({
    pool,
    played: state.full!.played,
    lengths: state.lengths ?? {},
    rng,
  });
  return {
    ...state,
    choice: { ...state.choice!, options, picker: null, disabled: {} },
    phaseEndsAt: state.config.waitForPlayers ? null : now + sec(state.config.choiceSeconds),
  };
}

/** Votes it takes to close a vote without the others. */
export function votesToClose(state: EveningState): number {
  return Math.min(2, state.playerIds.length);
}

/**
 * The host's "go on" while something waits for a phone: skips a picker, an unused veto or a
 * step of a duel. Null = nothing special here, the usual rule of the phase applies.
 */
export function fullAdvance(
  state: EveningState,
  now: number,
  rng: Rng,
  isConnected: Awake,
): EveningState | null {
  if (!state.full) return null;
  if (state.phase === 'duel')
    return tickDuel({ ...state, phaseEndsAt: now }, now, { rng, isConnected });
  if (state.phase !== 'choosing' || !state.choice || state.choice.picked) return null;
  if (state.choice.picker) return toCards(state, now, rng, isConnected);
  if (vetoOpen(state)) return spendVeto(state, null);
  return Object.keys(state.choice.votes).length < votesToClose(state) ? state : null;
}

export type FullAction =
  /** "אני כאן": in again from the next game. */
  | { type: 'here' }
  | { type: 'veto'; game: string }
  | { type: 'pick'; game: string }
  | { type: 'joker' }
  | { type: 'again' }
  | { type: 'opponent'; id: string }
  | { type: 'duel_game'; game: string };

/** What a phone sees instead of the name of the closed card. */
export const MYSTERY_CARD = 'mystery';

/** The game behind a card of the vote (the closed one has no name). */
export const cardOf = (state: EveningState, id: string): GameId =>
  id === MYSTERY_CARD && state.choice?.mystery ? state.choice.mystery : (id as GameId);

/** Everything a phone can do in a full evening besides voting and playing. */
export function fullAction(
  state: EveningState,
  playerId: string,
  action: FullAction,
  now: number,
  rng: Rng,
  isConnected: Awake = () => true,
): EveningState {
  const { full, choice } = state;
  if (!full) throw new EveningError('WRONG_PHASE');
  if (state.paused) throw new EveningError('PAUSED');
  if (!state.playerIds.includes(playerId)) throw new EveningError('UNKNOWN_PLAYER');
  const d = full.duel;
  switch (action?.type) {
    case 'here':
      return full.asleep.includes(playerId)
        ? withFull(state, { asleep: full.asleep.filter((id) => id !== playerId) })
        : state;
    case 'veto': {
      const id = cardOf(state, action.game);
      if (state.phase !== 'choosing' || !vetoOpen(state)) throw new EveningError('WRONG_PHASE');
      if (choice!.power!.id !== playerId) throw new EveningError('NOT_CHOOSER');
      if (!choice!.options.includes(id)) throw new EveningError('BAD_OPTION');
      return spendVeto(state, id);
    }
    case 'pick': {
      if (state.phase !== 'choosing' || !choice?.picker || choice.picked)
        throw new EveningError('WRONG_PHASE');
      if (choice.picker.id !== playerId) throw new EveningError('NOT_CHOOSER');
      const id = action.game as GameId;
      if (!choice.options.includes(id)) throw new EveningError('BAD_OPTION');
      return {
        ...state,
        choice: { ...choice, picked: id, pickedBy: 'player' },
        phaseEndsAt: now + sec(state.config.pickedHoldSeconds),
      };
    }
    case 'joker':
      if (!canJoker(state, playerId)) throw new EveningError('NOT_ALLOWED');
      return { ...state, choice: { ...choice!, jokers: [...(choice!.jokers ?? []), playerId] } };
    case 'again': {
      if (!canAgain(state, now) || isBotId(playerId)) throw new EveningError('NOT_ALLOWED');
      const votes = Array.from(new Set([...full.again.votes, playerId]));
      const people = state.playerIds.filter(
        (id) => !isBotId(id) && awakeIn(state, isConnected)(id),
      );
      const enough = people.filter((id) => votes.includes(id)).length * 2 > people.length;
      return withFull(state, {
        again: enough
          ? { votes, used: true, game: state.lastResult!.gameId }
          : { ...full.again, votes },
      });
    }
    case 'opponent':
      if (state.phase !== 'duel' || d?.step !== 'opponent') throw new EveningError('WRONG_PHASE');
      if (d.a !== playerId) throw new EveningError('NOT_CHOOSER');
      if (!d.candidates.includes(action.id)) throw new EveningError('BAD_OPTION');
      return pickOpponent(state, action.id, now, rng);
    case 'duel_game': {
      if (state.phase !== 'duel' || d?.step !== 'game') throw new EveningError('WRONG_PHASE');
      if (d.picker !== playerId) throw new EveningError('NOT_CHOOSER');
      const id = action.game as GameId;
      if (!d.options.includes(id) || d.games.includes(id)) throw new EveningError('BAD_OPTION');
      return pickDuelGame(state, id, now);
    }
    default:
      throw new EveningError('BAD_ACTION');
  }
}
