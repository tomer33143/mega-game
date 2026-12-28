import {
  STOP_BULL,
  STOP_HIDE_SECONDS,
  STOP_LATE_SECONDS,
  STOP_LEAD_SECONDS,
  STOP_OVER_SECONDS,
  STOP_REVEAL,
  STOP_ROUNDS,
  DUEL_STOP_ROUNDS,
  STOP_TARGETS,
  STOP_TRUST_MS,
} from '@/lib/economy/config';
import {
  STOP_EFFECTS,
  type PrivateStopState,
  type PublicStopState,
  type StopAction,
  type StopEffect,
  type StopResult,
} from '@/lib/protocol/stop';
import { randomInt, shuffle, type Rng } from '@/lib/random';
import { drop, without } from '../leave';
import { sec } from '../roles/stage';
import type { GameModule, Stoppable } from '../types';

/**
 * Stage 18, "עצירה מושלמת": a timer rises, hides in under two seconds, and everyone
 * presses once when they feel the target has come.
 *
 *   lead → wait → reveal, four times → over
 *
 * The phone reports the moment of the touch on the TV's clock (`lib/net/hostClock.ts`), so
 * a slow network costs nobody a hundredth. Who pressed already is told to nobody.
 */
export interface StopState extends Stoppable {
  kind: 'perfect_stop';
  stage: PublicStopState['stage'];
  stageStartedAt: number;
  stageEndsAt: number;
  playerIds: string[];
  round: number;
  targets: number[];
  /** How the timer hides, per round (`effects` is a word the evening keeps for bets). */
  hides: StopEffect[];
  runAt: number;
  hiddenAt: number;
  /** Rounds in this game, when not the usual number. */
  rounds?: number;
  /** Hundredths from the start, per player who pressed in this round. Secret. */
  presses: Record<string, number>;
  results: StopResult[] | null;
  scores: Record<string, number>;
  off: Record<string, number>;
  bulls: Record<string, number>;
  /** Rounds that were revealed. */
  played: number;
  done: boolean;
}

function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}

/** The targets of one game, in order: a short one, then two medium and a long one, mixed. */
export function drawTargets(rng: Rng): number[] {
  const out: number[] = [];
  const draw = ([from, to]: readonly [number, number]) => {
    for (;;) {
      const t = from + randomInt(rng, to - from + 1);
      // 13.50 or 13.00 would be a gift.
      if (t % 50 === 0) continue;
      if (out.some((x) => Math.abs(x - t) < STOP_TARGETS.gap)) continue;
      out.push(t);
      return;
    }
  };
  draw(STOP_TARGETS.first);
  for (let i = 1; i < STOP_ROUNDS; i++)
    draw(i <= STOP_TARGETS.longCount ? STOP_TARGETS.long : STOP_TARGETS.medium);
  return [out[0], ...shuffle(out.slice(1), rng)];
}

/** Places, points and bulls of a round; `players` − place, and the bonus. */
export function judge(
  playerIds: readonly string[],
  presses: Readonly<Record<string, number>>,
  target: number,
): StopResult[] {
  const away = (id: string) => (id in presses ? Math.abs(presses[id] - target) : Infinity);
  return [...playerIds]
    .sort((a, b) => away(a) - away(b))
    .map((id) => {
      const time = presses[id] ?? null;
      const place = playerIds.filter((x) => away(x) < away(id)).length + 1;
      const bull = away(id) <= STOP_BULL.within;
      return {
        id,
        time,
        diff: time === null ? null : time - target,
        place,
        bull,
        points: time === null ? 0 : playerIds.length - place + (bull ? STOP_BULL.points : 0),
      };
    });
}

/** Fewer rounds in a duel of the full evening. */
const roundsOf = (s: StopState) => s.rounds ?? STOP_ROUNDS;
const targetOf = (s: StopState) => s.targets[s.round - 1];

function toRound(s: StopState, round: number, now: number, rng: Rng): StopState {
  const runAt = now + sec(STOP_LEAD_SECONDS);
  const [a, b] = STOP_HIDE_SECONDS;
  const hiddenAt = runAt + Math.round((a + rng() * (b - a)) * 1000);
  return {
    ...s,
    stage: 'lead',
    round,
    stageStartedAt: now,
    stageEndsAt: hiddenAt,
    runAt,
    hiddenAt,
    presses: {},
    results: null,
  };
}

function toReveal(s: StopState, now: number): StopState {
  const target = targetOf(s);
  const results = judge(s.playerIds, s.presses, target);
  const scores = { ...s.scores };
  const off = { ...s.off };
  const bulls = { ...s.bulls };
  for (const r of results) {
    scores[r.id] += r.points;
    // Not pressing is as far off as the whole wait.
    off[r.id] += r.diff === null ? target + STOP_LATE_SECONDS * 100 : Math.abs(r.diff);
    if (r.bull) bulls[r.id] += 1;
  }
  const wait = STOP_REVEAL.start + STOP_REVEAL.each * s.playerIds.length + STOP_REVEAL.after;
  return {
    ...s,
    stage: 'reveal',
    stageStartedAt: now,
    stageEndsAt: now + sec(wait),
    results,
    scores,
    off,
    bulls,
    played: s.played + 1,
  };
}

const toOver = (s: StopState, now: number): StopState => ({
  ...s,
  stage: 'over',
  stageStartedAt: now,
  stageEndsAt: now + sec(STOP_OVER_SECONDS),
});

/** Everyone whose phone is awake has pressed (and at least one did). */
const allIn = (s: StopState, isConnected: (id: string) => boolean) =>
  Object.keys(s.presses).length > 0 &&
  s.playerIds.every((id) => id in s.presses || !isConnected(id));

export const stopModule: GameModule<StopState, PublicStopState, PrivateStopState> = {
  id: 'perfect_stop',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: 12,

  start({ playerIds, now, rng, duel }) {
    const zero = () => Object.fromEntries(playerIds.map((id) => [id, 0]));
    const s: StopState = {
      kind: 'perfect_stop',
      stage: 'lead',
      stageStartedAt: now,
      stageEndsAt: now,
      playerIds,
      round: 1,
      ...(duel ? { rounds: DUEL_STOP_ROUNDS } : {}),
      targets: drawTargets(rng),
      hides: shuffle(STOP_EFFECTS, rng),
      runAt: now,
      hiddenAt: now,
      presses: {},
      results: null,
      scores: zero(),
      off: zero(),
      bulls: zero(),
      played: 0,
      done: false,
    };
    return toRound(s, 1, now, rng);
  },

  onAction(s, playerId, raw, { now, isConnected }) {
    const a = raw as StopAction;
    if (a?.type !== 'stop') fail('BAD_ACTION');
    if (!s.playerIds.includes(playerId)) fail('NOT_PLAYING');
    if (a.round !== s.round) fail('STALE_ROUND');
    if (s.stage !== 'lead' && s.stage !== 'wait') fail('NOT_NOW');
    if (playerId in s.presses) fail('ALREADY');
    // The touch itself, when the phone knows the TV's time; an odd claim counts as now.
    const claimed = typeof a.t === 'number' && Number.isFinite(a.t) ? Math.round(a.t) : now;
    const at = claimed > now || claimed < now - STOP_TRUST_MS ? now : claimed;
    if (at < s.hiddenAt) fail('NOT_NOW');
    const st = {
      ...s,
      presses: { ...s.presses, [playerId]: Math.round((at - s.runAt) / 10) },
    };
    return allIn(st, isConnected) ? toReveal(st, now) : st;
  },

  onTick(s, { now, rng, isConnected }) {
    if (s.done) return s;
    switch (s.stage) {
      case 'lead':
        return now >= s.stageEndsAt
          ? {
              ...s,
              stage: 'wait',
              stageStartedAt: s.stageEndsAt,
              stageEndsAt: s.runAt + targetOf(s) * 10 + sec(STOP_LATE_SECONDS),
            }
          : s;
      case 'wait':
        return now >= s.stageEndsAt || allIn(s, isConnected) ? toReveal(s, now) : s;
      case 'reveal':
        if (now < s.stageEndsAt) return s;
        return s.round >= roundsOf(s) || s.stopAfterRound
          ? toOver(s, now)
          : toRound(s, s.round + 1, now, rng);
      case 'over':
        return now >= s.stageEndsAt ? { ...s, done: true } : s;
    }
  },

  leave(s, id, { now }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const st: StopState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      presses: without(s.presses, id),
      results: s.results && s.results.filter((r) => r.id !== id),
      scores: without(s.scores, id),
      off: without(s.off, id),
      bulls: without(s.bulls, id),
    };
    return st.playerIds.length < 2 ? toOver(st, now) : st;
  },

  isDone: (s) => s.done,

  outcome: (s) => ({
    kind: 'prize',
    // The sum of the misses only breaks ties: too small to be seen in a score.
    scores: Object.fromEntries(
      s.playerIds.map((id) => [id, s.scores[id] + 0.0004 * (1 - Math.min(1, s.off[id] / 1e5))]),
    ),
    share: s.played / roundsOf(s),
    stats: Object.fromEntries(
      s.playerIds.map((id) => [id, { points: s.scores[id], off: s.off[id], bulls: s.bulls[id] }]),
    ),
  }),

  nextDeadline: (s) => (s.done ? null : s.stageEndsAt),

  publicView: (s, now) => ({
    stage: s.stage,
    stageStartedAt: s.stageStartedAt,
    stageEndsAt: s.stageEndsAt,
    playerIds: s.playerIds,
    round: s.round,
    rounds: roundsOf(s),
    target: targetOf(s),
    effect: s.hides[(s.round - 1) % s.hides.length],
    runAt: s.runAt,
    hiddenAt: s.hiddenAt,
    results: s.results,
    scores: s.scores,
    off: s.off,
    stopAfterRound: !!s.stopAfterRound,
    now,
  }),

  privateView: (s, id) =>
    s.playerIds.includes(id) ? { round: s.round, pressed: id in s.presses } : null,

  /** Before anyone could press, or on the reveal: now. Else this round is played out. */
  requestStop(s, now) {
    const st = { ...s, stopAfterRound: true };
    if (s.stage === 'wait' || s.stage === 'over') return st;
    return s.played ? toOver(st, now) : { ...st, done: true };
  },
};
