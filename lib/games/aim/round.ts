import type { Rng } from '@/lib/random';
import {
  AIM_ASLEEP_SECONDS,
  AIM_CLUE_MAX_CHARS,
  AIM_CLUE_MAX_WORDS,
  AIM_CLUE_SECONDS,
  AIM_GUESS_SECONDS,
  AIM_MAX_ROUNDS,
  AIM_OVER_SECONDS,
  AIM_REVEAL_SECONDS,
  AIM_REVEAL_STEPS_SECONDS,
  AIM_SETUP_SECONDS,
  AIM_SKIP_SECONDS,
  AIM_TABLE_SECONDS,
} from '@/lib/economy/config';
import type { PrivateAimState, PublicAimState } from '@/lib/protocol/aim';
import { turnOrder } from '../roles/secret';
import { HOST_ID, sec } from '../roles/stage';
import { drop, without } from '../leave';
import type { GameModule, Stoppable } from '../types';
import { autoRounds, Band, guessScore, isHit } from './score';

/**
 * Stage 15, the turn both aim games share. One player sees a hidden target and gives a
 * clue; everyone else aims at once, in secret; then all is shown together.
 *
 *   setup → [clue → guess → reveal (or skip) → … → table] × rounds → over
 *
 * A target and a guess are whole numbers; each game says what they mean (`AimSpec`).
 */
export interface AimState extends Stoppable {
  kind: string;
  stage: PublicAimState['stage'];
  playerIds: string[];
  order: string[];
  rounds: number;
  turn: number;
  target: number;
  scale: PublicAimState['scale'];
  clue: string | null;
  guesses: Record<string, number>;
  closed: {
    at: number;
    step: number;
    points: Record<string, number>;
    hits: number;
  } | null;
  scores: Record<string, number>;
  /** For the evening's log. */
  stats: Record<string, { bullseyes: number; hits: number; clueHits: number }>;
  endsAt: number | null;
  /** Since when the clue giver's phone is asleep. */
  asleepAt: number | null;
  done: boolean;
}

export interface AimSpec {
  id: 'wavelength' | 'colour_cue';
  /** A new target (and what it is on). */
  draw(rng: Rng): { target: number; scale: PublicAimState['scale'] };
  /** The guess as it is kept, or null when it is not a place on the board. */
  readGuess(raw: unknown): number | null;
  distance(guess: number, target: number): number;
  bands: ReadonlyArray<Band>;
  /** The clue giver's points, from what the guessers got. */
  clueScore(points: readonly number[]): number;
}

export class AimError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'AimError';
  }
}

/** The clue as it is kept, or null: up to three words and 24 characters. */
export function cleanClue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, ' ');
  return text &&
    [...text].length <= AIM_CLUE_MAX_CHARS &&
    text.split(' ').length <= AIM_CLUE_MAX_WORDS &&
    /[\p{L}\p{N}]/u.test(text)
    ? text
    : null;
}

type Connected = (id: string) => boolean;

export function makeAimModule(
  spec: AimSpec,
): GameModule<AimState, PublicAimState, PrivateAimState> {
  const giverOf = (s: AimState) => s.order[s.turn % s.order.length];
  const total = (s: AimState) => s.rounds * s.order.length;
  const guessersOf = (s: AimState) => s.playerIds.filter((id) => id !== giverOf(s));

  const openTurn = (s: AimState, turn: number, now: number, rng: Rng): AimState => ({
    ...s,
    ...spec.draw(rng),
    stage: 'clue',
    turn,
    clue: null,
    guesses: {},
    closed: null,
    asleepAt: null,
    endsAt: now + sec(AIM_CLUE_SECONDS),
  });

  const finish = (s: AimState, now: number): AimState => ({
    ...s,
    stage: 'over',
    endsAt: now + sec(AIM_OVER_SECONDS),
  });

  /** The next turn of someone who is still in the game (their place in `order` stays). */
  function nextTurn(s: AimState): number {
    let turn = s.turn + 1;
    while (turn < total(s) && !s.playerIds.includes(s.order[turn % s.order.length])) turn++;
    return turn;
  }
  const roundOf = (s: AimState, turn: number) => Math.floor(turn / s.order.length) + 1;

  /** After a turn: the next one, the table between rounds, or the end. */
  function moveOn(s: AimState, now: number, rng: Rng): AimState {
    const turn = nextTurn(s);
    if (s.stopAfterRound || turn >= total(s)) return finish(s, now);
    if (s.stage !== 'table' && roundOf(s, turn) > roundOf(s, s.turn))
      return { ...s, stage: 'table', endsAt: now + sec(AIM_TABLE_SECONDS) };
    return openTurn(s, turn, now, rng);
  }

  function reveal(s: AimState, now: number): AimState {
    const giver = giverOf(s);
    const ids = Object.keys(s.guesses);
    const points = Object.fromEntries(
      ids.map((id) => [id, guessScore(spec.distance(s.guesses[id], s.target), spec.bands)]),
    );
    const all = Object.values(points);
    const hits = all.filter(isHit).length;
    points[giver] = spec.clueScore(all);
    const stats = { ...s.stats };
    for (const id of ids)
      stats[id] = {
        ...stats[id],
        bullseyes: stats[id].bullseyes + (points[id] === spec.bands[0].points ? 1 : 0),
        hits: stats[id].hits + (isHit(points[id]) ? 1 : 0),
      };
    stats[giver] = { ...stats[giver], clueHits: stats[giver].clueHits + hits };
    return {
      ...s,
      stage: 'reveal',
      closed: { at: now, step: 0, points, hits },
      scores: Object.fromEntries(s.playerIds.map((id) => [id, s.scores[id] + (points[id] ?? 0)])),
      stats,
      endsAt: now + sec(AIM_REVEAL_STEPS_SECONDS[0]),
    };
  }

  /** Everyone awake locked (and someone did). */
  const allLocked = (s: AimState, isConnected: Connected) =>
    Object.keys(s.guesses).length > 0 &&
    guessersOf(s).every((id) => id in s.guesses || !isConnected(id));

  return {
    id: spec.id,
    kind: 'prize',
    minPlayers: 4,
    maxPlayers: 12,

    start: ({ playerIds, now, rng }) => ({
      kind: spec.id,
      stage: 'setup',
      playerIds: [...playerIds],
      order: turnOrder(playerIds, rng),
      rounds: autoRounds(playerIds.length),
      turn: 0,
      target: 0,
      scale: null,
      clue: null,
      guesses: {},
      closed: null,
      scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
      stats: Object.fromEntries(
        playerIds.map((id) => [id, { bullseyes: 0, hits: 0, clueHits: 0 }]),
      ),
      endsAt: now + sec(AIM_SETUP_SECONDS),
      asleepAt: null,
      done: false,
    }),

    onAction(s, playerId, action, { now, rng, isConnected }) {
      const a = (action ?? {}) as { type?: string; [k: string]: unknown };
      if (playerId === HOST_ID) {
        if (a.type === 'rounds' && s.stage === 'setup') {
          const n = a.rounds;
          if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > AIM_MAX_ROUNDS)
            throw new AimError('BAD_ROUNDS');
          return { ...s, rounds: n };
        }
        // "Next": the turn it names, so a double press does not skip one.
        if (a.type === 'next' && a.turn === s.turn) {
          if (s.stage === 'setup') return openTurn(s, 0, now, rng);
          if (s.stage === 'table' || (s.stage === 'reveal' && s.closed!.step >= 2))
            return moveOn(s, now, rng);
        }
        throw new AimError('BAD_ACTION');
      }
      if (!s.playerIds.includes(playerId)) throw new AimError('NOT_PLAYING');
      if (a.turn !== s.turn) throw new AimError('STALE');
      if (a.type === 'clue') {
        if (playerId !== giverOf(s)) throw new AimError('NOT_YOUR_TURN');
        // Sent once: there is no editing a clue others already saw.
        if (s.stage !== 'clue') throw new AimError('WRONG_STAGE');
        const clue = cleanClue(a.text);
        if (!clue) throw new AimError('BAD_CLUE');
        return { ...s, stage: 'guess', clue, endsAt: now + sec(AIM_GUESS_SECONDS) };
      }
      if (a.type === 'guess') {
        if (s.stage !== 'guess') throw new AimError('WRONG_STAGE');
        if (playerId === giverOf(s)) throw new AimError('NOT_A_GUESSER');
        if (playerId in s.guesses) throw new AimError('LOCKED');
        const guess = spec.readGuess(a.guess);
        if (guess === null) throw new AimError('BAD_GUESS');
        const next = { ...s, guesses: { ...s.guesses, [playerId]: guess } };
        return allLocked(next, isConnected) ? reveal(next, now) : next;
      }
      throw new AimError('BAD_ACTION');
    },

    onTick(s, { now, rng, isConnected }) {
      const due = s.endsAt !== null && now >= s.endsAt;
      switch (s.stage) {
        case 'setup':
          return due ? openTurn(s, 0, now, rng) : s;
        case 'clue': {
          // Nobody is there at all: wait, do not run through everyone's turn.
          if (!s.playerIds.some(isConnected)) return s;
          const asleep = !isConnected(giverOf(s));
          if (due || (asleep && s.asleepAt !== null && now >= s.asleepAt + sec(AIM_ASLEEP_SECONDS)))
            return { ...s, stage: 'skip', endsAt: now + sec(AIM_SKIP_SECONDS) };
          if (asleep === (s.asleepAt !== null)) return s;
          return { ...s, asleepAt: asleep ? now : null };
        }
        case 'guess':
          return due || allLocked(s, isConnected) ? reveal(s, now) : s;
        case 'reveal': {
          if (!due) return s;
          const c = s.closed!;
          if (c.step >= AIM_REVEAL_STEPS_SECONDS.length) return moveOn(s, now, rng);
          const step = c.step + 1;
          const next = AIM_REVEAL_STEPS_SECONDS[step] ?? AIM_REVEAL_SECONDS;
          return { ...s, closed: { ...c, step }, endsAt: c.at + sec(next) };
        }
        case 'skip':
        case 'table':
          return due ? moveOn(s, now, rng) : s;
        case 'over':
          return due && !s.done ? { ...s, done: true } : s;
      }
    },

    leave(s, id, { now, rng }) {
      if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
      const c = s.closed;
      const st: AimState = {
        ...s,
        playerIds: drop(s.playerIds, id),
        order: s.stage === 'setup' ? drop(s.order, id) : s.order,
        guesses: without(s.guesses, id),
        closed: c && { ...c, points: without(c.points, id) },
        scores: without(s.scores, id),
        stats: without(s.stats, id),
      };
      if (st.playerIds.length < 2)
        return s.stage === 'setup' ? { ...st, done: true } : finish(st, now);
      // Their own turn goes with them.
      const theirs = s.stage !== 'setup' && s.stage !== 'table' && giverOf(s) === id;
      return theirs ? moveOn(st, now, rng) : st;
    },

    isDone: (s) => s.done,

    outcome(s) {
      // Ended early: the prize is the share of the turns that were played.
      const played =
        s.stage === 'setup' ? 0 : s.turn + (['clue', 'guess'].includes(s.stage) ? 0 : 1);
      return {
        kind: 'prize',
        scores: { ...s.scores },
        share: Math.min(1, played / total(s)),
        stats: s.stats,
      };
    },

    nextDeadline: (s) => (s.done ? null : s.endsAt),

    publicView(s, now) {
      const c = s.closed;
      const points = c && c.step >= 2 ? c.points : null;
      return {
        stage: s.stage,
        now,
        endsAt: s.endsAt,
        playerIds: s.playerIds,
        order: s.order.filter((id) => s.playerIds.includes(id)),
        rounds: s.rounds,
        roundOptions: Array.from({ length: AIM_MAX_ROUNDS }, (_, i) => i + 1),
        turn: s.turn,
        totalTurns: total(s),
        round: roundOf(s, s.turn),
        giver: giverOf(s),
        next: nextTurn(s) < total(s) ? s.order[nextTurn(s) % s.order.length] : null,
        scale: s.scale,
        clue: s.clue,
        guessers: guessersOf(s),
        locked: Object.keys(s.guesses),
        reveal: c && {
          step: c.step,
          guesses: s.guesses,
          target: c.step >= 1 ? s.target : null,
          points,
          hits: points ? c.hits : null,
        },
        scores:
          c && !points
            ? Object.fromEntries(s.playerIds.map((id) => [id, s.scores[id] - (c.points[id] ?? 0)]))
            : s.scores,
        stopAfterRound: !!s.stopAfterRound,
      };
    },

    privateView(s, playerId) {
      if (!s.playerIds.includes(playerId)) return null;
      const mine = playerId === giverOf(s) && (s.stage === 'clue' || s.stage === 'guess');
      return { target: mine ? s.target : null, myGuess: s.guesses[playerId] ?? null };
    },

    requestStop(s, now) {
      // A turn in play is finished first; between turns there is nothing to finish.
      if (s.stage === 'setup' || s.stage === 'over') return { ...s, done: true };
      if (s.stage === 'table') return finish(s, now);
      return { ...s, stopAfterRound: true };
    },
  };
}
