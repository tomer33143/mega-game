import {
  CUPS_COVER_SECONDS,
  CUPS_GOLD_SECONDS,
  CUPS_LAST_CHANGE_SECONDS,
  CUPS_LOOK_SECONDS,
  CUPS_OVER_SECONDS,
  CUPS_PICK_SECONDS,
  CUPS_REST_SECONDS,
  CUPS_REVEAL_SECONDS,
  CUPS_ROUNDS,
} from '@/lib/economy/config';
import {
  CUP_COUNT,
  type CupMove,
  type CupsAction,
  type CupsResult,
  type PrivateCupsState,
  type PublicCupsState,
} from '@/lib/protocol/cups';
import { randomInt, type Rng } from '@/lib/random';
import { drop, without } from '../leave';
import { sec } from '../roles/stage';
import type { GameModule, Stoppable } from '../types';
import { drawMoves, follow, shuffleMs } from './moves';

/**
 * Stage 23, "הכוסות של הקוסם": a ball under one of five cups, a shuffle everybody watches
 * on the TV, and a choice on every phone.
 *
 *   show → shuffle → pick → reveal, five times → over
 *
 * The whole shuffle is drawn when the round begins, so the TV draws it from the clock
 * alone. Phones never get it (`world`), nor who chose what before the reveal.
 */
export interface CupsState extends Stoppable {
  kind: 'cups';
  stage: PublicCupsState['stage'];
  stageStartedAt: number;
  stageEndsAt: number;
  playerIds: string[];
  round: number;
  /** Where the ball starts in this round, and the moves. */
  start: number;
  moves: CupMove[];
  picks: Record<string, number>;
  results: CupsResult[] | null;
  scores: Record<string, number>;
  hits: Record<string, number>;
  /** Who found the golden ball. */
  gold: Record<string, number>;
  /** Rounds that were revealed. */
  played: number;
  done: boolean;
}

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

const isGold = (s: CupsState) => s.round === CUPS_ROUNDS.length;
const worth = (s: CupsState) => CUPS_ROUNDS[s.round - 1].points;
export const ballAt = (s: CupsState) => follow(s.start, s.moves);

const go = (s: CupsState, stage: CupsState['stage'], now: number, seconds: number): CupsState => ({
  ...s,
  stage,
  stageStartedAt: now,
  stageEndsAt: now + sec(seconds),
});

function toRound(s: CupsState, round: number, now: number, rng: Rng): CupsState {
  const start = randomInt(rng, CUP_COUNT);
  const st = { ...s, round, start, moves: drawMoves(round, start, rng), picks: {}, results: null };
  const look = CUPS_LOOK_SECONDS + (isGold(st) ? CUPS_GOLD_SECONDS : 0);
  return go(st, 'show', now, look + CUPS_COVER_SECONDS);
}

function toReveal(s: CupsState, now: number): CupsState {
  const answer = ballAt(s);
  const points = worth(s);
  const results = s.playerIds.map((id) => {
    const pick = s.picks[id] ?? null;
    const right = pick === answer;
    return { id, pick, right, points: right ? points : 0 };
  });
  const add = (map: Record<string, number>, by: (r: CupsResult) => number) =>
    Object.fromEntries(results.map((r) => [r.id, map[r.id] + by(r)]));
  return go(
    {
      ...s,
      results,
      scores: add(s.scores, (r) => r.points),
      hits: add(s.hits, (r) => (r.right ? 1 : 0)),
      gold: add(s.gold, (r) => (r.right && isGold(s) ? 1 : 0)),
      played: s.played + 1,
    },
    'reveal',
    now,
    CUPS_REVEAL_SECONDS,
  );
}

const toOver = (s: CupsState, now: number) => go(s, 'over', now, CUPS_OVER_SECONDS);

/** Everyone awake chose: a breath to change your mind, and the cups come up. */
function closeSoon(s: CupsState, now: number, isConnected: (id: string) => boolean): CupsState {
  if (s.stage !== 'pick' || !Object.keys(s.picks).length) return s;
  if (!s.playerIds.every((id) => id in s.picks || !isConnected(id))) return s;
  const end = now + sec(CUPS_LAST_CHANGE_SECONDS);
  return end < s.stageEndsAt ? { ...s, stageEndsAt: end } : s;
}

export const cupsModule: GameModule<CupsState, PublicCupsState, PrivateCupsState> = {
  id: 'cups',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: 12,

  start({ playerIds, now, rng }) {
    const zero = () => Object.fromEntries(playerIds.map((id) => [id, 0]));
    const s: CupsState = {
      kind: 'cups',
      stage: 'show',
      stageStartedAt: now,
      stageEndsAt: now,
      playerIds,
      round: 1,
      start: 0,
      moves: [],
      picks: {},
      results: null,
      scores: zero(),
      hits: zero(),
      gold: zero(),
      played: 0,
      done: false,
    };
    return toRound(s, 1, now, rng);
  },

  onAction(s, playerId, raw, { now, isConnected }) {
    const a = raw as CupsAction;
    if (a?.type !== 'pick') fail('BAD_ACTION');
    if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
    if (a.round !== s.round) fail('STALE_ROUND');
    if (s.stage !== 'pick') fail('NOT_NOW');
    if (!Number.isInteger(a.cup) || a.cup < 0 || a.cup >= CUP_COUNT) fail('BAD_ACTION');
    return closeSoon({ ...s, picks: { ...s.picks, [playerId]: a.cup } }, now, isConnected);
  },

  onTick(s, { now, rng, isConnected }) {
    if (s.done) return s;
    if (now < s.stageEndsAt) return closeSoon(s, now, isConnected);
    switch (s.stage) {
      case 'show':
        return go(s, 'shuffle', s.stageEndsAt, shuffleMs(s.moves) / 1000 + CUPS_REST_SECONDS);
      case 'shuffle':
        return go(s, 'pick', now, CUPS_PICK_SECONDS);
      case 'pick':
        return toReveal(s, now);
      case 'reveal':
        return isGold(s) || s.stopAfterRound ? toOver(s, now) : toRound(s, s.round + 1, now, rng);
      case 'over':
        return { ...s, done: true };
    }
  },

  leave(s, id, { now }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const st: CupsState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      picks: without(s.picks, id),
      results: s.results && s.results.filter((r) => r.id !== id),
      scores: without(s.scores, id),
      hits: without(s.hits, id),
      gold: without(s.gold, id),
    };
    return st.playerIds.length < 2 ? toOver(st, now) : st;
  },

  isDone: (s) => s.done,

  outcome: (s) => ({
    kind: 'prize',
    scores: s.scores,
    share: s.played / CUPS_ROUNDS.length,
    stats: Object.fromEntries(
      s.playerIds.map((id) => [id, { points: s.scores[id], hits: s.hits[id], gold: s.gold[id] }]),
    ),
  }),

  nextDeadline: (s) => (s.done ? null : s.stageEndsAt),

  publicView: (s, now) => ({
    stage: s.stage,
    stageStartedAt: s.stageStartedAt,
    stageEndsAt: s.stageEndsAt,
    playerIds: s.playerIds,
    round: s.round,
    rounds: CUPS_ROUNDS.length,
    points: worth(s),
    gold: isGold(s),
    picked: Object.keys(s.picks),
    answer: s.results ? ballAt(s) : null,
    results: s.results,
    scores: s.scores,
    hits: s.hits,
    stopAfterRound: !!s.stopAfterRound,
    now,
    world: { start: s.start, moves: s.moves },
  }),

  privateView: (s, id) =>
    s.playerIds.includes(id) ? { round: s.round, pick: s.picks[id] ?? null } : null,

  /** While the ball is still shown, or on the reveal: now. Else the round is played out. */
  requestStop(s, now) {
    const st = { ...s, stopAfterRound: true };
    if (s.stage === 'shuffle' || s.stage === 'pick' || s.stage === 'over') return st;
    return s.played ? toOver(st, now) : { ...st, done: true };
  },
};
