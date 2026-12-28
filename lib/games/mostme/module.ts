import type { Rng } from '@/lib/random';
import { shuffle } from '@/lib/random';
import {
  MOST_ME_ANSWER_MAX_CHARS,
  MOST_ME_ASLEEP_SECONDS,
  MOST_ME_FIRST_SECONDS,
  MOST_ME_MAX_ROUNDS,
  MOST_ME_NAMES_SECONDS,
  MOST_ME_OVER_SECONDS,
  MOST_ME_REVEAL_SECONDS,
  MOST_ME_SKIP_SECONDS,
  MOST_ME_STEP_SECONDS,
} from '@/lib/economy/config';
import type { PrivateMostMeState, PublicMostMeState } from '@/lib/protocol/mostme';
import { drop, without } from '../leave';
import { turnOrder } from '../roles/secret';
import { HOST_ID, sec } from '../roles/stage';
import { plain } from '../sketch/words';
import type { GameModule, Stoppable } from '../types';
import { drawQuestion, type MostMeQuestion } from './bank';

/**
 * הכי אני. In turn everyone gets a question about themselves, and does not answer it: the
 * others write what fits them best. The answers come up on the TV one by one with numbers and
 * without names, the player it is about picks the number that is most them, and only then
 * everyone sees who wrote what. The picked answer is worth a point.
 *
 *   setup → [write → show → pick → reveal (or skip)] × players × rounds → over
 */
export interface MostMeState extends Stoppable {
  kind: 'most_me';
  stage: PublicMostMeState['stage'];
  playerIds: string[];
  order: string[];
  rounds: number;
  turn: number;
  question: MostMeQuestion | null;
  other: string | null;
  answers: Record<string, string>;
  /** Shuffled; the same answer from two people is one option. `n` never changes. */
  options: Array<{ n: number; text: string; by: string[] }>;
  /** How many of them are on the TV already. */
  shown: number;
  picked: number | null;
  /** Reveal: the names are out. */
  named: boolean;
  scores: Record<string, number>;
  endsAt: number | null;
  /** Since when we wait only for phones that are asleep. */
  asleepAt: number | null;
  done: boolean;
}

export class MostMeError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'MostMeError';
  }
}

type Awake = (id: string) => boolean;

const subjectOf = (s: MostMeState) => s.order[s.turn % s.order.length];
const total = (s: MostMeState) => s.rounds * s.order.length;
const writers = (s: MostMeState) => drop(s.playerIds, subjectOf(s));

/** An answer as it is kept and shown, or null when there is nothing in it. */
export function cleanMostMe(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, ' ');
  return text && [...text].length <= MOST_ME_ANSWER_MAX_CHARS ? text : null;
}

/** The numbered answers: mixed, and the same answer only once. */
export function makeOptions(answers: Record<string, string>, rng: Rng): MostMeState['options'] {
  const same = new Map<string, { text: string; by: string[] }>();
  for (const [id, text] of Object.entries(answers)) {
    // Only marks or emoji: compared as it is.
    const key = plain(text) || text;
    const had = same.get(key);
    if (had) had.by.push(id);
    else same.set(key, { text, by: [id] });
  }
  return shuffle([...same.values()], rng).map((o, i) => ({ ...o, n: i + 1 }));
}

function ask(s: MostMeState, rng: Rng): MostMeState {
  const question = drawQuestion(s.question?.topic ?? null, rng);
  const rest = writers(s);
  return {
    ...s,
    stage: 'write',
    question,
    other: question.text.includes('{other}') ? rest[Math.floor(rng() * rest.length)] : null,
    answers: {},
    options: [],
    shown: 0,
    picked: null,
    named: false,
    asleepAt: null,
    endsAt: null,
  };
}

const finish = (s: MostMeState, now: number): MostMeState => ({
  ...s,
  stage: 'over',
  endsAt: now + sec(MOST_ME_OVER_SECONDS),
});

const skip = (s: MostMeState, now: number): MostMeState => ({
  ...s,
  stage: 'skip',
  asleepAt: null,
  endsAt: now + sec(MOST_ME_SKIP_SECONDS),
});

/**
 * The next turn of someone who is in the game and awake. Nobody loses anything when their
 * turn is passed over: a question about me never gives me points.
 */
function moveOn(s: MostMeState, now: number, rng: Rng, awake: Awake): MostMeState {
  const anyone = s.playerIds.some(awake);
  const here = (id: string) => s.playerIds.includes(id) && (!anyone || awake(id));
  let turn = s.turn + 1;
  while (turn < total(s) && !here(s.order[turn % s.order.length])) turn++;
  return s.stopAfterRound || turn >= total(s) ? finish(s, now) : ask({ ...s, turn }, rng);
}

const show = (s: MostMeState, now: number, rng: Rng): MostMeState => ({
  ...s,
  stage: 'show',
  options: makeOptions(s.answers, rng),
  shown: 0,
  asleepAt: null,
  endsAt: now + sec(MOST_ME_FIRST_SECONDS),
});

function pick(s: MostMeState, n: unknown, now: number): MostMeState {
  const option = s.options.find((o) => o.n === n);
  if (!option) throw new MostMeError('BAD_PICK');
  const scores = { ...s.scores };
  for (const id of option.by) scores[id] += 1;
  return {
    ...s,
    stage: 'reveal',
    picked: option.n,
    named: false,
    scores,
    asleepAt: null,
    endsAt: now + sec(MOST_ME_NAMES_SECONDS),
  };
}

/** Nobody awake still owes an answer. */
const allWrote = (s: MostMeState, awake: Awake) =>
  Object.keys(s.answers).length > 0 && writers(s).every((id) => id in s.answers || !awake(id));

/** A single answer is no choice: wait a little for whoever fell asleep. */
const enough = (s: MostMeState) => Object.keys(s.answers).length >= 2;

export const mostMeModule: GameModule<MostMeState, PublicMostMeState, PrivateMostMeState> = {
  id: 'most_me',
  kind: 'prize',
  minPlayers: 3,
  maxPlayers: 12,

  start: ({ playerIds, rng }) => ({
    kind: 'most_me',
    stage: 'setup',
    playerIds: [...playerIds],
    order: turnOrder(playerIds, rng),
    rounds: playerIds.length > 5 ? 1 : 2,
    turn: 0,
    question: null,
    other: null,
    answers: {},
    options: [],
    shown: 0,
    picked: null,
    named: false,
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    endsAt: null,
    asleepAt: null,
    done: false,
  }),

  onAction(s, playerId, action, { now, rng, isConnected }) {
    const a = (action ?? {}) as { type?: string; [k: string]: unknown };
    if (playerId === HOST_ID) {
      if (a.type === 'rounds' && s.stage === 'setup') {
        const n = a.rounds;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MOST_ME_MAX_ROUNDS)
          throw new MostMeError('BAD_ROUNDS');
        return { ...s, rounds: n };
      }
      // Two quick presses must not jump over a screen.
      if (a.turn !== s.turn || a.stage !== s.stage) throw new MostMeError('STALE');
      if (a.type === 'next') {
        if (s.stage === 'setup') return ask(s, rng);
        if (s.stage === 'write' && Object.keys(s.answers).length) return show(s, now, rng);
        if (s.stage === 'reveal' && s.named) return moveOn(s, now, rng, isConnected);
      }
      if (a.type === 'swap' && s.stage === 'write' && !Object.keys(s.answers).length)
        return ask(s, rng);
      if (a.type === 'skip' && (s.stage === 'write' || s.stage === 'pick')) return skip(s, now);
      throw new MostMeError('BAD_ACTION');
    }
    if (!s.playerIds.includes(playerId)) throw new MostMeError('NOT_PLAYING');
    if (a.turn !== s.turn) throw new MostMeError('STALE');
    const mine = playerId === subjectOf(s);
    if (a.type === 'answer') {
      if (s.stage !== 'write') throw new MostMeError('WRONG_STAGE');
      if (mine) throw new MostMeError('ABOUT_YOU');
      const text = cleanMostMe(a.text);
      if (!text) throw new MostMeError('BAD_ANSWER');
      const next = { ...s, answers: { ...s.answers, [playerId]: text } };
      return allWrote(next, isConnected) && enough(next) ? show(next, now, rng) : next;
    }
    if (a.type === 'pick') {
      if (s.stage !== 'pick') throw new MostMeError('WRONG_STAGE');
      if (!mine) throw new MostMeError('NOT_YOUR_TURN');
      return pick(s, a.n, now);
    }
    throw new MostMeError('BAD_ACTION');
  },

  onTick(s, { now, rng, isConnected }) {
    const due = s.endsAt !== null && now >= s.endsAt;
    switch (s.stage) {
      case 'setup':
        return s;
      case 'write':
      case 'pick': {
        // Nobody is there at all: wait, do not run through everyone's turn.
        if (!s.playerIds.some(isConnected)) return s;
        const writing = s.stage === 'write';
        if (writing && allWrote(s, isConnected) && enough(s)) return show(s, now, rng);
        const asleep = writing ? allWrote(s, isConnected) : !isConnected(subjectOf(s));
        if (asleep && s.asleepAt !== null && now >= s.asleepAt + sec(MOST_ME_ASLEEP_SECONDS))
          return writing ? show(s, now, rng) : skip(s, now);
        if (asleep === (s.asleepAt !== null)) return s;
        return { ...s, asleepAt: asleep ? now : null };
      }
      case 'show':
        if (!due) return s;
        return s.shown < s.options.length
          ? { ...s, shown: s.shown + 1, endsAt: now + sec(MOST_ME_STEP_SECONDS) }
          : { ...s, stage: 'pick', endsAt: null };
      case 'reveal':
        if (!due) return s;
        return s.named
          ? moveOn(s, now, rng, isConnected)
          : {
              ...s,
              named: true,
              endsAt: now + sec(MOST_ME_REVEAL_SECONDS - MOST_ME_NAMES_SECONDS),
            };
      case 'skip':
        return due ? moveOn(s, now, rng, isConnected) : s;
      case 'over':
        return due && !s.done ? { ...s, done: true } : s;
    }
  },

  leave(s, id, { now, rng, isConnected }) {
    if (s.done || s.stage === 'over' || !s.playerIds.includes(id)) return s;
    const wasAbout = subjectOf(s) === id;
    const gone = s.options.findIndex((o) => o.by.length === 1 && o.by[0] === id);
    const options = s.options
      .filter((_, i) => i !== gone)
      .map((o) => ({ ...o, by: drop(o.by, id) }));
    const st: MostMeState = {
      ...s,
      playerIds: drop(s.playerIds, id),
      order: s.stage === 'setup' ? drop(s.order, id) : s.order,
      answers: without(s.answers, id),
      options,
      shown: gone >= 0 && gone < s.shown ? s.shown - 1 : s.shown,
      scores: without(s.scores, id),
    };
    if (s.stage === 'setup') return st.playerIds.length < 3 ? { ...st, done: true } : st;
    // Two people left: whoever writes always wins the point.
    if (st.playerIds.length < 3) return finish(st, now);
    if (wasAbout) return moveOn(st, now, rng, isConnected);
    if (s.stage === 'reveal' || s.stage === 'skip')
      return s.other === id ? { ...st, other: null } : st;
    // The question was about them too, or nothing is left to pick from.
    if (s.other === id || (s.stage !== 'write' && !options.length)) return ask(st, rng);
    return st;
  },

  isDone: (s) => s.done,

  outcome(s) {
    // Ended early: the prize is the share of the turns that were played.
    const played =
      s.stage === 'setup' ? 0 : s.turn + (['reveal', 'over'].includes(s.stage) ? 1 : 0);
    return {
      kind: 'prize',
      scores: { ...s.scores },
      share: Math.min(1, played / total(s)),
    };
  },

  nextDeadline: (s) =>
    s.done
      ? null
      : (s.endsAt ?? (s.asleepAt === null ? null : s.asleepAt + sec(MOST_ME_ASLEEP_SECONDS))),

  publicView(s, now) {
    const up = s.stage === 'show' ? s.options.slice(0, s.shown) : s.options;
    return {
      stage: s.stage,
      now,
      endsAt: s.endsAt,
      playerIds: s.playerIds,
      order: s.order.filter((id) => s.playerIds.includes(id)),
      rounds: s.rounds,
      roundOptions: Array.from({ length: MOST_ME_MAX_ROUNDS }, (_, i) => i + 1),
      round: Math.min(s.rounds, Math.floor(s.turn / s.order.length) + 1),
      turn: s.turn,
      totalTurns: total(s),
      subject: subjectOf(s),
      question: s.question?.text ?? null,
      other: s.other,
      answered: s.stage === 'write' ? s.playerIds.filter((id) => id in s.answers) : [],
      options: up.map((o) => ({
        n: o.n,
        text: o.text,
        by: s.stage === 'reveal' && s.named ? o.by : null,
      })),
      optionCount: s.options.length,
      picked: s.picked,
      scores: s.stage === 'reveal' && !s.named ? before(s) : s.scores,
      stopAfterRound: !!s.stopAfterRound,
    };
  },

  privateView: (s, playerId) =>
    s.playerIds.includes(playerId) ? { myAnswer: s.answers[playerId] ?? null } : null,

  requestStop(s, now) {
    // Once the answers are up the turn is finished first.
    if (s.stage === 'setup' || s.stage === 'over') return { ...s, done: true };
    if (s.stage === 'show' || s.stage === 'pick') return { ...s, stopAfterRound: true };
    return finish(s, now);
  },
};

/** The table without the point that was just won: it would name the writer too early. */
function before(s: MostMeState): Record<string, number> {
  const scores = { ...s.scores };
  for (const id of s.options.find((o) => o.n === s.picked)?.by ?? []) scores[id] -= 1;
  return scores;
}
