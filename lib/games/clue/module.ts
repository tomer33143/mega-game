import {
  CLUE_BOARD_TURN_SECONDS,
  CLUE_CAPTAIN_SWAP_SECONDS,
  CLUE_OVER_SECONDS,
  CLUE_RECENT_WORDS,
  CLUE_VOTE_SECONDS,
} from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import type { PrivateClueState, PublicClueState } from '@/lib/protocol/clue';
import { GameModule, Stoppable } from '../types';
import { drop, without } from '@/lib/games/leave';
import WORDS from './words.he.json';

/**
 * Stage 5, "מבצע רמז": a team word game. Two teams (red, blue), each with one
 * commander who sees the secret key and agents who guess. 25 words: the
 * starting team has 9, the other 8, 7 bystanders and one bomb. The commander
 * gives one word and a number; the agents pick words by a majority vote
 * (more than half of the connected agents), up to the number + 1. A wrong team's
 * word or a bystander ends the turn; the bomb loses the game at once. First team
 * to uncover all its words wins.
 *
 * With only one team (3+ players) the team plays against the board: after each
 * of its turns the board flips one of its own cards, and wins when they are all
 * out first.
 *
 * The key never leaves the host before the end except to the two commanders.
 */

export type Team = 'red' | 'blue';
export type Cell = Team | 'neutral' | 'bomb';
export const HOST_ID = '__host__';

export interface ClueVote {
  /** A board index, or 'end' to end the turn. */
  target: number | 'end';
  by: string;
  votes: Record<string, boolean>;
  startedAt: number;
  endsAt: number;
}

export interface ClueTurn {
  team: Team;
  word: string;
  /** 0 or -1 (∞) = no limit. */
  count: number;
  by: string;
  /** Board indexes uncovered in this turn, in order. */
  picks: number[];
}

export interface ClueState extends Stoppable {
  kind: 'clue';
  playerIds: string[];
  stage: 'teams' | 'clue' | 'guess' | 'board' | 'over';
  stageStartedAt: number;
  stageEndsAt: number | null;
  teams: Record<string, Team>;
  captains: Record<Team, string | null>;
  words: string[];
  key: Cell[];
  revealed: boolean[];
  /** Who uncovered each card (index → team), for the colours of the TV. */
  revealedBy: Array<Team | 'board' | null>;
  starting: Team;
  turn: Team;
  /** One team against the board. */
  solo: Team | null;
  clue: ClueTurn | null;
  history: ClueTurn[];
  /** Guesses left in this turn (null = no limit). */
  guessesLeft: number | null;
  vote: ClueVote | null;
  winner: Team | null;
  winReason: 'words' | 'bomb' | 'board' | 'stopped' | null;
  /** The index that ended the game on the bomb. */
  bombAt: number | null;
  /** Stage 6.5: since when each team's commander has been asleep (host clock). */
  captainAway?: Partial<Record<Team, number>>;
  /** The last time the role moved to an awake agent (for the TV message). */
  captainSwap?: { team: Team; from: string; to: string; at: number } | null;
  done: boolean;
}

export class ClueError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const sec = (s: number) => Math.round(s * 1000);
const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red');

// --- words that were on recent boards (the TV keeps them in localStorage) ---------
export interface ClueHistory {
  load(): string[];
  save(words: string[]): void;
}
let history: ClueHistory | null = null;
export function setClueHistory(h: ClueHistory | null): void {
  history = h;
}

export const CLUE_WORDS: readonly string[] = WORDS as string[];

/** 25 words, avoiding the recent ones while the bank allows. */
export function pickWords(rng: Rng, recent: ReadonlySet<string> = new Set()): string[] {
  const fresh = CLUE_WORDS.filter((w) => !recent.has(w));
  const pool = fresh.length >= 25 ? fresh : [...CLUE_WORDS];
  return shuffle(pool, rng).slice(0, 25);
}

/** The secret key: 9 for the starting team, 8 for the other, 7 bystanders, 1 bomb. */
export function makeKey(rng: Rng, starting: Team): Cell[] {
  const cells: Cell[] = [
    ...Array<Cell>(9).fill(starting),
    ...Array<Cell>(8).fill(other(starting)),
    ...Array<Cell>(7).fill('neutral'),
    'bomb',
  ];
  return shuffle(cells, rng);
}

export function startClue(playerIds: string[], now: number, rng: Rng): ClueState {
  const recent = new Set(history?.load() ?? []);
  const words = pickWords(rng, recent);
  history?.save([...recent, ...words].slice(-CLUE_RECENT_WORDS));
  const starting: Team = rng() < 0.5 ? 'red' : 'blue';
  return {
    kind: 'clue',
    playerIds: [...playerIds],
    stage: 'teams',
    stageStartedAt: now,
    stageEndsAt: null,
    teams: {},
    captains: { red: null, blue: null },
    words,
    key: makeKey(rng, starting),
    revealed: Array(25).fill(false),
    revealedBy: Array(25).fill(null),
    starting,
    turn: starting,
    solo: null,
    clue: null,
    history: [],
    guessesLeft: null,
    vote: null,
    winner: null,
    winReason: null,
    bombAt: null,
    done: false,
  };
}

export const membersOf = (s: ClueState, team: Team) =>
  s.playerIds.filter((id) => s.teams[id] === team);

/** Agents of a team (everyone but the commander). */
export const agentsOf = (s: ClueState, team: Team) =>
  membersOf(s, team).filter((id) => s.captains[team] !== id);

/**
 * Can the game start? Two teams, each with a commander and at least one agent.
 * (A game against the board only happens when a whole team drops out mid-game.)
 */
export function teamsProblem(s: ClueState): string | null {
  const red = membersOf(s, 'red').length;
  const blue = membersOf(s, 'blue').length;
  if (red === 0 && blue === 0) return 'עוד אף אחד לא בחר קבוצה';
  if (red === 0 || blue === 0) return 'כולם באותה קבוצה, צריך להתחלק לשתיים';
  for (const t of ['red', 'blue'] as Team[]) {
    const name = t === 'red' ? 'כתומה' : 'סגולה';
    if (s.captains[t] === null) return `לקבוצה ה${name} אין מפקד/ת`;
    if (agentsOf(s, t).length < 1) return `לקבוצה ה${name} צריך עוד סוכן/ת`;
  }
  return null;
}

/** The words a team still has to find. */
export function left(s: ClueState, team: Team): number {
  return s.key.filter((c, i) => c === team && !s.revealed[i]).length;
}

const normalize = (w: string) =>
  w
    .trim()
    .replace(/[֑-ׇ]/g, '')
    .replace(/["'״׳]/g, '')
    .toLowerCase();

/** Why a clue word is not allowed, or null. */
export function clueProblem(s: ClueState, word: string): string | null {
  const w = normalize(word);
  if (!w) return 'EMPTY_CLUE';
  if (/\s/.test(w)) return 'ONE_WORD';
  if (w.length > 24) return 'TOO_LONG';
  if (/[0-9]/.test(w)) return 'NO_NUMBERS';
  for (let i = 0; i < s.words.length; i++) {
    if (s.revealed[i]) continue;
    const b = normalize(s.words[i]);
    if (w === b) return 'ON_BOARD';
  }
  return null;
}

function beginTurn(s: ClueState, team: Team, now: number): ClueState {
  return {
    ...s,
    stage: 'clue',
    turn: team,
    clue: null,
    vote: null,
    guessesLeft: null,
    stageStartedAt: now,
    stageEndsAt: null,
  };
}

function finish(
  s: ClueState,
  winner: Team | null,
  reason: ClueState['winReason'],
  now: number,
): ClueState {
  return {
    ...s,
    stage: 'over',
    vote: null,
    winner,
    winReason: reason,
    stageStartedAt: now,
    stageEndsAt: now + sec(CLUE_OVER_SECONDS),
  };
}

/** The turn passes: to the other team, or to the board when one team plays alone. */
function endTurn(s: ClueState, now: number): ClueState {
  const history = s.clue ? [...s.history, s.clue] : s.history;
  const next: ClueState = { ...s, history, clue: null, vote: null, guessesLeft: null };
  if (s.stopAfterRound) return finish(next, null, 'stopped', now);
  if (s.solo)
    return {
      ...next,
      stage: 'board',
      turn: other(s.solo),
      stageStartedAt: now,
      stageEndsAt: now + sec(CLUE_BOARD_TURN_SECONDS),
    };
  return beginTurn(next, other(s.turn), now);
}

/** A card is uncovered by `team` (or the board). */
function reveal(s: ClueState, index: number, by: Team | 'board', now: number): ClueState {
  const revealed = [...s.revealed];
  revealed[index] = true;
  const revealedBy = [...s.revealedBy];
  revealedBy[index] = by;
  const cell = s.key[index];
  let next: ClueState = { ...s, revealed, revealedBy, vote: null };
  if (by !== 'board' && next.clue)
    next = { ...next, clue: { ...next.clue, picks: [...next.clue.picks, index] } };
  if (cell === 'bomb') {
    const history = next.clue ? [...next.history, next.clue] : next.history;
    return {
      ...finish({ ...next, history, clue: null }, other(s.turn), 'bomb', now),
      bombAt: index,
    };
  }
  // Someone's last word: that team wins (even when the other side uncovered it).
  for (const t of ['red', 'blue'] as Team[]) {
    if (left(next, t) === 0) {
      const history = next.clue ? [...next.history, next.clue] : next.history;
      const reason = s.solo && t !== s.solo ? 'board' : 'words';
      return finish({ ...next, history, clue: null }, t, reason, now);
    }
  }
  if (by === 'board') return beginTurn(next, s.solo!, now);
  if (cell !== s.turn) return endTurn(next, now);
  const guessesLeft = next.guessesLeft === null ? null : next.guessesLeft - 1;
  if (guessesLeft !== null && guessesLeft <= 0) return endTurn({ ...next, guessesLeft }, now);
  return { ...next, guessesLeft };
}

/** Agents who count for the majority right now (connected; all of them when none is). */
export function voters(s: ClueState, isConnected: (id: string) => boolean): string[] {
  const agents = agentsOf(s, s.turn);
  const on = agents.filter(isConnected);
  return on.length ? on : agents;
}

/** Settles the open vote when a majority is reached either way. */
function settleVote(s: ClueState, isConnected: (id: string) => boolean, now: number): ClueState {
  const v = s.vote;
  if (!v) return s;
  const who = voters(s, isConnected);
  const yes = who.filter((id) => v.votes[id] === true).length;
  const no = who.filter((id) => v.votes[id] === false).length;
  if (yes * 2 > who.length) {
    if (v.target === 'end') return endTurn(s, now);
    return reveal(s, v.target, s.turn, now);
  }
  // Rejected once "yes" can no longer pass half.
  if ((who.length - no) * 2 <= who.length) return { ...s, vote: null };
  return s;
}

/** The board's own card in a game against the board. */
function boardFlip(s: ClueState, rng: Rng, now: number): ClueState {
  const team = other(s.solo!);
  const mine = s.key.map((c, i) => (c === team && !s.revealed[i] ? i : -1)).filter((i) => i >= 0);
  if (!mine.length) return beginTurn(s, s.solo!, now);
  return reveal(s, mine[Math.floor(rng() * mine.length)], 'board', now);
}

function startPlay(s: ClueState, now: number): ClueState {
  const problem = teamsProblem(s);
  if (problem) throw new ClueError('TEAMS_NOT_READY');
  // Players who did not pick a team watch.
  return beginTurn({ ...s, solo: null }, s.starting, now);
}

/**
 * A whole team dropped out mid-game: the other team goes on against the board,
 * which plays the missing team's words. Never on entry, only mid-game.
 */
function goSolo(s: ClueState, isConnected: (id: string) => boolean, now: number): ClueState {
  if (s.solo || (s.stage !== 'clue' && s.stage !== 'guess')) return s;
  const gone = (t: Team) => membersOf(s, t).every((id) => !isConnected(id));
  const here = (t: Team) => membersOf(s, t).some(isConnected);
  const out = (['red', 'blue'] as Team[]).find((t) => gone(t) && here(other(t)));
  if (!out) return s;
  const solo = other(out);
  if (s.turn === out) return endTurn({ ...s, solo }, now);
  return { ...s, solo };
}

export function clueAction(
  s: ClueState,
  playerId: string,
  action: unknown,
  now: number,
  isConnected: (id: string) => boolean,
): ClueState {
  const a = (action ?? {}) as {
    type?: string;
    team?: Team | null;
    captain?: boolean;
    word?: string;
    count?: number;
    target?: number | 'end';
    yes?: boolean;
  };
  if (s.done || s.stage === 'over') throw new ClueError('GAME_OVER');
  const isHost = playerId === HOST_ID;
  if (!isHost && !s.playerIds.includes(playerId)) throw new ClueError('NOT_PLAYING');

  switch (a.type) {
    case 'team': {
      if (s.stage !== 'teams') throw new ClueError('WRONG_STEP');
      const teams = { ...s.teams };
      const captains = { ...s.captains };
      for (const t of ['red', 'blue'] as Team[]) if (captains[t] === playerId) captains[t] = null;
      if (a.team !== 'red' && a.team !== 'blue') {
        delete teams[playerId];
        return { ...s, teams, captains };
      }
      teams[playerId] = a.team;
      if (a.captain) {
        if (captains[a.team] && captains[a.team] !== playerId) throw new ClueError('CAPTAIN_TAKEN');
        captains[a.team] = playerId;
      }
      return { ...s, teams, captains };
    }
    case 'start': {
      if (s.stage !== 'teams') throw new ClueError('WRONG_STEP');
      if (!isHost && !s.teams[playerId]) throw new ClueError('NOT_IN_TEAM');
      return startPlay(s, now);
    }
    case 'captain': {
      // Take over a team whose commander dropped out.
      if (s.stage === 'teams') throw new ClueError('WRONG_STEP');
      const t = s.teams[playerId];
      if (!t) throw new ClueError('NOT_IN_TEAM');
      const cur = s.captains[t];
      if (cur === playerId) return s;
      if (cur && isConnected(cur)) throw new ClueError('CAPTAIN_TAKEN');
      if (agentsOf(s, t).length < 2) throw new ClueError('LAST_AGENT');
      const captains = { ...s.captains, [t]: playerId };
      const vote =
        s.vote && t === s.turn
          ? {
              ...s.vote,
              votes: Object.fromEntries(
                Object.entries(s.vote.votes).filter(([id]) => id !== playerId),
              ),
            }
          : s.vote;
      return { ...s, captains, vote };
    }
    case 'clue': {
      if (s.stage !== 'clue') throw new ClueError('WRONG_STEP');
      if (s.captains[s.turn] !== playerId) throw new ClueError('NOT_YOUR_TURN');
      const word = (a.word ?? '').trim();
      const problem = clueProblem(s, word);
      if (problem) throw new ClueError(problem);
      const count = Number(a.count);
      if (!Number.isInteger(count) || count < -1 || count > 9) throw new ClueError('BAD_COUNT');
      return {
        ...s,
        stage: 'guess',
        clue: { team: s.turn, word, count, by: playerId, picks: [] },
        guessesLeft: count >= 1 ? count + 1 : null,
        vote: null,
        stageStartedAt: now,
        stageEndsAt: null,
      };
    }
    case 'propose': {
      if (s.stage !== 'guess' || !s.clue) throw new ClueError('WRONG_STEP');
      if (!agentsOf(s, s.turn).includes(playerId)) throw new ClueError('NOT_YOUR_TURN');
      if (s.vote) throw new ClueError('VOTE_OPEN');
      const target = a.target;
      if (target === 'end') {
        if (s.clue.picks.length === 0) throw new ClueError('GUESS_FIRST');
      } else if (
        typeof target !== 'number' ||
        !Number.isInteger(target) ||
        target < 0 ||
        target > 24 ||
        s.revealed[target]
      )
        throw new ClueError('BAD_TARGET');
      const next: ClueState = {
        ...s,
        vote: {
          target,
          by: playerId,
          votes: { [playerId]: true },
          startedAt: now,
          endsAt: now + sec(CLUE_VOTE_SECONDS),
        },
      };
      return settleVote(next, isConnected, now);
    }
    case 'vote': {
      if (s.stage !== 'guess' || !s.vote) throw new ClueError('NO_VOTE');
      if (!agentsOf(s, s.turn).includes(playerId)) throw new ClueError('NOT_YOUR_TURN');
      if (typeof a.yes !== 'boolean') throw new ClueError('BAD_VOTE');
      const next = { ...s, vote: { ...s.vote, votes: { ...s.vote.votes, [playerId]: a.yes } } };
      return settleVote(next, isConnected, now);
    }
    case 'cancel': {
      // The one who proposed takes it back.
      if (!s.vote || s.vote.by !== playerId) throw new ClueError('NO_VOTE');
      return { ...s, vote: null };
    }
    default:
      throw new ClueError('BAD_ACTION');
  }
}

/**
 * Stage 6.5: a commander whose phone is asleep would hold the whole team. After
 * CLUE_CAPTAIN_SWAP_SECONDS the role goes to an awake agent of the same team.
 */
function swapSleepingCaptains(
  s: ClueState,
  isConnected: (id: string) => boolean,
  now: number,
): ClueState {
  if (s.stage !== 'clue' && s.stage !== 'guess') return s;
  let next = s;
  for (const team of ['red', 'blue'] as Team[]) {
    const cap = next.captains[team];
    const away = next.captainAway?.[team];
    if (!cap || isConnected(cap)) {
      if (away !== undefined) {
        const captainAway = { ...next.captainAway };
        delete captainAway[team];
        next = { ...next, captainAway };
      }
      continue;
    }
    if (away === undefined) {
      next = { ...next, captainAway: { ...next.captainAway, [team]: now } };
      continue;
    }
    if (now < away + sec(CLUE_CAPTAIN_SWAP_SECONDS)) continue;
    const to = agentsOf(next, team).find(isConnected);
    if (!to) continue;
    const captainAway = { ...next.captainAway };
    delete captainAway[team];
    next = {
      ...next,
      captains: { ...next.captains, [team]: to },
      captainAway,
      captainSwap: { team, from: cap, to, at: now },
    };
  }
  return next;
}

export function clueTick(
  s: ClueState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean,
): ClueState {
  if (s.done) return s;
  if (s.stage === 'over')
    return s.stageEndsAt !== null && now >= s.stageEndsAt ? { ...s, done: true } : s;
  if (s.stage === 'board' && s.stageEndsAt !== null && now >= s.stageEndsAt)
    return boardFlip(s, rng, now);
  const alone = goSolo(s, isConnected, now);
  if (alone !== s) return alone;
  s = swapSleepingCaptains(s, isConnected, now);
  if (s.vote) {
    // A voter who dropped out may have been the one missing: settle again.
    const settled = settleVote(s, isConnected, now);
    if (settled !== s) return settled;
    if (now >= s.vote.endsAt) return { ...s, vote: null };
  }
  return s;
}

/**
 * Taken out by the host. A commander hands the role on; a team that can not play any more
 * (fewer than two) is played by the board, and with both like that the game ends.
 */
export function clueLeave(
  s: ClueState,
  id: string,
  now: number,
  isConnected: (id: string) => boolean,
): ClueState {
  if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
  const team = s.teams[id] as Team | undefined;
  const captains = { ...s.captains };
  if (team && captains[team] === id) captains[team] = null;
  let next: ClueState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    teams: without(s.teams, id),
    captains,
    vote: s.vote && s.vote.by !== id ? { ...s.vote, votes: without(s.vote.votes, id) } : null,
  };
  if (s.stage === 'teams') return next.playerIds.length < 4 ? { ...next, done: true } : next;
  if (!team) return next;
  const mates = membersOf(next, team);
  if (mates.length < 2) {
    if (s.solo === other(team)) return next;
    if (s.solo === team || membersOf(next, other(team)).length < 2)
      return finish(next, null, 'stopped', now);
    next = { ...next, solo: other(team) };
    return s.turn === team ? endTurn(next, now) : next;
  }
  if (next.captains[team] === null) {
    const to = mates.find(isConnected) ?? mates[0];
    next = {
      ...next,
      captains: { ...next.captains, [team]: to },
      captainAway: { ...next.captainAway, [team]: undefined },
      captainSwap: { team, from: id, to, at: now },
      vote: next.vote && { ...next.vote, votes: without(next.vote.votes, to) },
    };
    // A vote opened by the new commander is no longer a vote of the agents.
    if (next.vote?.by === to) next = { ...next, vote: null };
  }
  return next;
}

export function clueRequestStop(s: ClueState, now: number): ClueState {
  if (s.stage === 'over' || s.done) return s;
  // Before the first clue nothing is in play: stop now.
  if (s.stage === 'teams' || (s.stage === 'clue' && s.history.length === 0))
    return finish(s, null, 'stopped', now);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

export function cluePublic(s: ClueState, now: number): PublicClueState {
  const over = s.stage === 'over';
  const v = s.vote;
  return {
    stage: s.stage,
    words: [...s.words],
    revealed: s.key.map((c, i) => (s.revealed[i] || over ? c : null)),
    revealedBy: [...s.revealedBy],
    teams: { ...s.teams },
    captains: { ...s.captains },
    starting: s.starting,
    turn: s.turn,
    solo: s.solo,
    clue: s.clue ? { ...s.clue, picks: [...s.clue.picks] } : null,
    history: s.history.map((h) => ({ ...h, picks: [...h.picks] })),
    guessesLeft: s.guessesLeft,
    left: { red: left(s, 'red'), blue: left(s, 'blue') },
    vote: v
      ? {
          target: v.target,
          by: v.by,
          yes: Object.entries(v.votes)
            .filter(([, y]) => y)
            .map(([id]) => id),
          no: Object.entries(v.votes)
            .filter(([, y]) => !y)
            .map(([id]) => id),
          remainingMs: Math.max(0, v.endsAt - now),
        }
      : null,
    teamsProblem: s.stage === 'teams' ? teamsProblem(s) : null,
    winner: s.winner,
    winReason: s.winReason,
    bombAt: s.bombAt,
    captainSwap: s.captainSwap ?? null,
    stopAfterRound: !!s.stopAfterRound,
    remainingMs: s.stageEndsAt === null ? null : Math.max(0, s.stageEndsAt - now),
  };
}

export function cluePrivate(s: ClueState, playerId: string): PrivateClueState | null {
  if (!s.playerIds.includes(playerId)) return null;
  const team = s.teams[playerId] ?? null;
  const captain = team !== null && s.captains[team] === playerId && s.stage !== 'teams';
  return {
    team,
    captain,
    // The key goes only to a commander, and only once the game is on.
    key: captain ? [...s.key] : null,
    myVote: s.vote && playerId in s.vote.votes ? s.vote.votes[playerId] : null,
  };
}

export const clueModule: GameModule<ClueState, PublicClueState, PrivateClueState> = {
  id: 'clue',
  kind: 'prize',
  minPlayers: 3,
  maxPlayers: 12,
  start: ({ playerIds, now, rng }) => startClue(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => clueAction(s, playerId, action, ctx.now, ctx.isConnected),
  onTick: (s, ctx) => clueTick(s, ctx.now, ctx.rng, ctx.isConnected),
  leave: (s, id, ctx) => clueLeave(s, id, ctx.now, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => {
    const inGame = s.playerIds.filter((id) => s.teams[id]);
    return {
      kind: 'prize',
      scores: Object.fromEntries(
        inGame.map((id) => [id, s.winner && s.teams[id] === s.winner ? 1 : 0]),
      ),
      split: 'side',
      stats: Object.fromEntries(
        inGame.map((id) => [
          id,
          {
            clueWon: s.winner && s.teams[id] === s.winner ? 1 : 0,
            clueCaptain: s.captains[s.teams[id]] === id ? 1 : 0,
          },
        ]),
      ),
    };
  },
  // The commander swap (stage 6.5) is left out on purpose: it depends on who is
  // connected, so the live tick handles it (a deadline that cannot fire would loop).
  nextDeadline: (s) =>
    s.done ? null : s.vote ? Math.min(s.vote.endsAt, s.stageEndsAt ?? Infinity) : s.stageEndsAt,
  publicView: cluePublic,
  privateView: (s, id) => cluePrivate(s, id),
  requestStop: clueRequestStop,
};
