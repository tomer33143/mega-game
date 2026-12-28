import {
  TRIVIA_ANSWER_SECONDS,
  TRIVIA_BOARD_SECONDS,
  TRIVIA_FINAL_SECONDS,
  TRIVIA_KEYPAD_SECONDS,
  TRIVIA_LEVEL_INTRO_SECONDS,
  TRIVIA_ORDER_SECONDS,
  TRIVIA_REVEAL_SECONDS,
  TRIVIA_SLIDER_SECONDS,
} from '@/lib/economy/config';
import type {
  PrivateTriviaState,
  PublicTriviaState,
  TriviaAnswerValue,
  TriviaStage,
} from '@/lib/protocol/trivia';
import { Rng, shuffle } from '@/lib/random';
import { drop, without } from '../leave';
import { GameModule, GameTickContext } from '../types';
import { TRIVIA_CATEGORIES, TriviaCategoryId } from './categories';
import { TriviaLevel, TriviaMedia, TriviaQuestion, TriviaSourceId } from './questions';
import { answerPoints, orderShare, sliderShare } from './scoring';
import {
  pickCategoryQuestions,
  pickMathQuestions,
  pickMixQuestions,
  PickedQuestion,
} from './select';

/**
 * Trivia (stage 4; a game per category from stage 4.5): 10 questions, easy → hard, no betting. Everyone
 * plays (also players with no chips). Points by level, a speed bonus for a
 * correct answer, partial points for a close slider guess. At the end the
 * evening splits the prize by score (outcome kind 'prize').
 */
export class TriviaError extends Error {
  constructor(
    public readonly code: 'WRONG_STEP' | 'ALREADY_ANSWERED' | 'BAD_ANSWER' | 'NOT_PLAYING',
  ) {
    super(code);
    this.name = 'TriviaError';
  }
}

/** A question as played: multiple-choice options shuffled for this game. */
export interface PlayedQuestion {
  id: string;
  type: TriviaQuestion['type'];
  level: TriviaLevel;
  topic: string;
  text: string;
  /** The bank (or the math generator) it came from: shown above the question in a mix. */
  category: TriviaSourceId;
  options: string[] | null;
  /**
   * mc: index of the right option; tf: boolean; slider/keypad: number;
   * order: the shown items' indexes in the right order. Secret until the reveal.
   */
  correct: TriviaAnswerValue;
  min: number | null;
  max: number | null;
  unit: string | null;
  /** Order: the items as shown (shuffled). */
  items: string[] | null;
  media: TriviaMedia | null;
  /** Answer time when not the type's default (math, hard level). */
  seconds?: number;
}

export interface TriviaAnswer {
  value: TriviaAnswerValue;
  at: number;
}

export interface TriviaState {
  kind: 'trivia';
  /** Stage 4.5: the category of this game (older backups: general). */
  category?: TriviaCategoryId;
  /** Seed of the generated questions (math, and math in a mix): kept with the backup. */
  seed?: number;
  playerIds: string[];
  questions: PlayedQuestion[];
  index: number;
  stage: TriviaStage;
  stageStartedAt: number;
  stageEndsAt: number;
  /** Answers to the current question. */
  answers: Record<string, TriviaAnswer>;
  /** Points of the current question (from the reveal on). */
  points: Record<string, number>;
  scores: Record<string, number>;
  prevScores: Record<string, number>;
  correctCount: Record<string, number>;
  done: boolean;
  /** Stage 4.5: the host asked to leave after the current question's reveal. */
  stopAfterRound?: boolean;
  /** Questions actually asked when the game ended early (the prize shrinks to match). */
  asked?: number;
}

/** Where the host keeps the ids of questions asked in earlier evenings (localStorage). */
export interface TriviaHistory {
  load(): string[];
  save(ids: string[]): void;
  /** Stage 4.5 M6: questions the host reported. Treated as asked (they come last). */
  reported?(): string[];
}
let history: TriviaHistory | null = null;
/** The TV registers its localStorage history; tests run without one. */
export function setTriviaHistory(h: TriviaHistory | null): void {
  history = h;
}

/**
 * A question as played: multiple-choice options shuffled (the bank always has
 * the right answer first), order items shuffled so they are never already in
 * the right order.
 */
export function playQuestion(
  q: TriviaQuestion,
  rng: Rng,
  bank: TriviaSourceId = 'general',
  seconds?: number,
): PlayedQuestion {
  const base = {
    id: q.id,
    type: q.type,
    level: q.level,
    topic: q.topic,
    text: q.q,
    category: bank,
    options: null,
    min: null,
    max: null,
    unit: null,
    items: null,
    media: q.media ? { ...q.media } : null,
    ...(seconds ? { seconds } : {}),
  };
  switch (q.type) {
    case 'mc': {
      const options = shuffle([q.answer, ...q.wrong], rng);
      return { ...base, options, correct: options.indexOf(q.answer) };
    }
    case 'tf':
      return { ...base, correct: q.answer };
    case 'slider':
      return { ...base, correct: q.answer, min: q.min, max: q.max, unit: q.unit };
    case 'keypad':
      return { ...base, correct: q.answer, unit: q.unit ?? null };
    case 'order': {
      let items = shuffle([...q.answer], rng);
      for (let i = 0; i < 20 && items.every((x, k) => x === q.answer[k]); i++)
        items = shuffle([...q.answer], rng);
      if (items.every((x, k) => x === q.answer[k])) items = [...items.slice(1), items[0]];
      return { ...base, items, correct: q.answer.map((x) => items.indexOf(x)) };
    }
  }
}

const sec = (s: number) => Math.round(s * 1000);
const DEFAULT_SECONDS: Record<PlayedQuestion['type'], number> = {
  mc: TRIVIA_ANSWER_SECONDS,
  tf: TRIVIA_ANSWER_SECONDS,
  slider: TRIVIA_SLIDER_SECONDS,
  order: TRIVIA_ORDER_SECONDS,
  keypad: TRIVIA_KEYPAD_SECONDS,
};
const answerMs = (q: PlayedQuestion) => sec(q.seconds ?? DEFAULT_SECONDS[q.type]);
/** A level screen opens the game and every change of level (before questions 4 and 8). */
const opensLevel = (s: TriviaState, i: number) =>
  i === 0 || s.questions[i].level !== s.questions[i - 1].level;

function at(s: TriviaState, stage: TriviaStage, now: number, ms: number): TriviaState {
  return { ...s, stage, stageStartedAt: now, stageEndsAt: now + ms };
}

function openQuestion(s: TriviaState, now: number): TriviaState {
  return { ...at(s, 'question', now, answerMs(s.questions[s.index])), answers: {}, points: {} };
}

/** The share of the points an answer earns (1 = fully right). */
export function answerShare(q: PlayedQuestion, value: TriviaAnswerValue): number {
  switch (q.type) {
    case 'slider':
      return sliderShare(value as number, q.correct as number, q.min!, q.max!);
    case 'order':
      return orderShare(value as number[], q.correct as number[]);
    default:
      return value === q.correct ? 1 : 0;
  }
}

export function isRight(q: PlayedQuestion, value: TriviaAnswerValue): boolean {
  return answerShare(q, value) === 1;
}

function closeQuestion(s: TriviaState, now: number): TriviaState {
  const q = s.questions[s.index];
  const total = s.stageEndsAt - s.stageStartedAt;
  const points: Record<string, number> = {};
  const scores = { ...s.scores };
  const correctCount = { ...s.correctCount };
  for (const id of s.playerIds) {
    const a = s.answers[id];
    if (!a) {
      points[id] = 0;
      continue;
    }
    const share = answerShare(q, a.value);
    const left = total > 0 ? (s.stageEndsAt - a.at) / total : 0;
    points[id] = answerPoints(q.level, share, left);
    scores[id] = (scores[id] ?? 0) + points[id];
    if (share === 1) correctCount[id] = (correctCount[id] ?? 0) + 1;
  }
  return {
    ...at(s, 'reveal', now, sec(TRIVIA_REVEAL_SECONDS)),
    points,
    prevScores: { ...s.scores },
    scores,
    correctCount,
  };
}

/** Everyone still connected has answered: no need to wait for the clock. */
function everyoneAnswered(s: TriviaState, isConnected: (id: string) => boolean): boolean {
  const online = s.playerIds.filter(isConnected);
  return online.length > 0 && online.every((id) => id in s.answers);
}

function advance(s: TriviaState, ctx: GameTickContext): TriviaState {
  const { now } = ctx;
  switch (s.stage) {
    case 'level':
      return now >= s.stageEndsAt ? openQuestion(s, now) : s;
    case 'question':
      return now >= s.stageEndsAt || everyoneAnswered(s, ctx.isConnected)
        ? closeQuestion(s, now)
        : s;
    case 'reveal':
      return now >= s.stageEndsAt ? at(s, 'board', now, sec(TRIVIA_BOARD_SECONDS)) : s;
    case 'board': {
      if (now < s.stageEndsAt) return s;
      const next = s.index + 1;
      if (s.stopAfterRound && next < s.questions.length)
        return at({ ...s, asked: next }, 'final', now, sec(TRIVIA_FINAL_SECONDS));
      if (next >= s.questions.length) return at(s, 'final', now, sec(TRIVIA_FINAL_SECONDS));
      const moved = { ...s, index: next, answers: {}, points: {} };
      return opensLevel(moved, next)
        ? at(moved, 'level', now, sec(TRIVIA_LEVEL_INTRO_SECONDS))
        : openQuestion(moved, now);
    }
    case 'final':
      return now >= s.stageEndsAt ? { ...s, done: true } : s;
  }
}

function validAnswer(q: PlayedQuestion, value: unknown): value is TriviaAnswerValue {
  if (q.type === 'mc')
    return Number.isInteger(value) && (value as number) >= 0 && (value as number) < 4;
  if (q.type === 'tf') return typeof value === 'boolean';
  if (q.type === 'keypad')
    return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 1e9;
  if (q.type === 'order') {
    const n = q.items!.length;
    return (
      Array.isArray(value) &&
      value.length === n &&
      value.every((x) => Number.isInteger(x) && x >= 0 && x < n) &&
      new Set(value).size === n
    );
  }
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= (q.min as number) &&
    value <= (q.max as number)
  );
}

/** The questions of one game of a category. */
export function pickFor(
  category: TriviaCategoryId,
  rng: Rng,
  asked: ReadonlySet<string>,
  seed: number,
): PickedQuestion[] {
  if (category === 'mix') return pickMixQuestions(rng, asked, undefined, undefined, seed);
  if (category === 'math') return pickMathQuestions(seed, asked);
  return pickCategoryQuestions(rng, category, asked);
}

export function startTrivia(
  playerIds: string[],
  now: number,
  rng: Rng,
  asked: ReadonlySet<string> = new Set(),
  category: TriviaCategoryId = 'general',
  picked?: PickedQuestion[],
): TriviaState {
  const seed = Math.floor(rng() * 2 ** 31);
  const chosen = picked ?? pickFor(category, rng, asked, seed);
  const questions = chosen.map((p) => playQuestion(p.q, rng, p.bank, p.seconds));
  const zero = Object.fromEntries(playerIds.map((id) => [id, 0]));
  return {
    kind: 'trivia',
    category,
    seed,
    playerIds: [...playerIds],
    questions,
    index: 0,
    stage: 'level',
    stageStartedAt: now,
    stageEndsAt: now + sec(TRIVIA_LEVEL_INTRO_SECONDS),
    answers: {},
    points: {},
    scores: { ...zero },
    prevScores: { ...zero },
    correctCount: { ...zero },
    done: false,
  };
}

/**
 * The trivia module of one category. All of them share the state (`kind:
 * 'trivia'`), the screens and the asked-questions history (ids are unique
 * across banks, and a bank starts over on its own when it runs out).
 */
export function makeTriviaModule(
  category: TriviaCategoryId,
): GameModule<TriviaState, PublicTriviaState, PrivateTriviaState> {
  return {
    ...triviaBase,
    id: TRIVIA_CATEGORIES[category].gameId,
    start: ({ playerIds, now, rng }) => {
      const asked = new Set([...(history?.load() ?? []), ...(history?.reported?.() ?? [])]);
      const s = startTrivia(playerIds, now, rng, asked, category);
      history?.save([...asked, ...s.questions.map((q) => q.id)]);
      return s;
    },
  };
}

const triviaBase: GameModule<TriviaState, PublicTriviaState, PrivateTriviaState> = {
  id: 'trivia',
  kind: 'prize',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now, rng }) => startTrivia(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => {
    const a = action as { type?: string; index?: number; value?: unknown };
    if (a?.type !== 'answer') throw new TriviaError('BAD_ANSWER');
    if (!s.playerIds.includes(playerId)) throw new TriviaError('NOT_PLAYING');
    if (s.stage !== 'question' || a.index !== s.index || ctx.now >= s.stageEndsAt)
      throw new TriviaError('WRONG_STEP');
    if (playerId in s.answers) throw new TriviaError('ALREADY_ANSWERED');
    const q = s.questions[s.index];
    if (!validAnswer(q, a.value)) throw new TriviaError('BAD_ANSWER');
    const next = { ...s, answers: { ...s.answers, [playerId]: { value: a.value, at: ctx.now } } };
    return everyoneAnswered(next, ctx.isConnected) ? closeQuestion(next, ctx.now) : next;
  },
  onTick: (s, ctx) => {
    let cur = s;
    for (let i = 0; i < 8 && !cur.done; i++) {
      const next = advance(cur, ctx);
      if (next === cur) break;
      cur = next;
    }
    return cur;
  },
  leave: (s, id) => {
    if (s.done || s.stage === 'final' || !s.playerIds.includes(id)) return s;
    const playerIds = drop(s.playerIds, id);
    return {
      ...s,
      playerIds,
      answers: without(s.answers, id),
      points: without(s.points, id),
      scores: without(s.scores, id),
      prevScores: without(s.prevScores, id),
      correctCount: without(s.correctCount, id),
      // (An empty studio: nobody to ask.)
      done: playerIds.length === 0,
    };
  },
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: { ...s.scores },
    share: s.asked === undefined ? 1 : s.asked / s.questions.length,
    stats: Object.fromEntries(
      s.playerIds.map((id) => [
        id,
        { triviaScore: s.scores[id] ?? 0, triviaCorrect: s.correctCount[id] ?? 0 },
      ]),
    ),
  }),
  nextDeadline: (s) => (s.done ? null : s.stageEndsAt),
  publicView: (s, now) => {
    const q = s.questions[s.index];
    const showQuestion = s.stage !== 'level' && s.stage !== 'final';
    const revealed = s.stage === 'reveal' || s.stage === 'board';
    const answers = Object.fromEntries(Object.entries(s.answers).map(([id, a]) => [id, a.value]));
    let closest: string[] = [];
    if (revealed && (q.type === 'slider' || q.type === 'keypad')) {
      const offs = Object.entries(answers).map(
        ([id, v]) => [id, Math.abs((v as number) - (q.correct as number))] as const,
      );
      const best = Math.min(...offs.map(([, d]) => d));
      closest = offs.filter(([, d]) => d === best).map(([id]) => id);
    }
    return {
      category: s.category ?? 'general',
      stage: s.stage,
      index: s.index,
      total: s.questions.length,
      level: q.level,
      remainingMs: Math.max(0, s.stageEndsAt - now),
      stageDurationMs: s.stageEndsAt - s.stageStartedAt,
      question: showQuestion
        ? {
            id: q.id,
            type: q.type,
            text: q.text,
            topic: q.topic,
            category: q.category ?? 'general',
            level: q.level,
            options: q.options ? [...q.options] : null,
            min: q.min,
            max: q.max,
            unit: q.unit,
            items: q.items ? [...q.items] : null,
            media: q.media ? { ...q.media } : null,
          }
        : null,
      answered: Object.keys(s.answers),
      reveal: revealed
        ? {
            correct: Array.isArray(q.correct) ? [...q.correct] : q.correct,
            answers,
            points: { ...s.points },
            closest,
          }
        : null,
      scores: { ...s.scores },
      prevScores: { ...s.prevScores },
      playerIds: [...s.playerIds],
    };
  },
  // Between questions (a level card or the board): straight to the final board.
  // During a question: it closes and is revealed as usual, then the final board.
  requestStop: (s, now) => {
    if (s.stage === 'final') return s;
    if (s.stage === 'level')
      return at(
        { ...s, asked: s.index, stopAfterRound: true },
        'final',
        now,
        sec(TRIVIA_FINAL_SECONDS),
      );
    if (s.stage === 'board')
      return s.index + 1 >= s.questions.length
        ? s
        : at(
            { ...s, asked: s.index + 1, stopAfterRound: true },
            'final',
            now,
            sec(TRIVIA_FINAL_SECONDS),
          );
    return { ...s, stopAfterRound: true };
  },
  privateView: (s, playerId) => {
    if (!s.playerIds.includes(playerId)) return null;
    const q = s.questions[s.index];
    const mine = s.answers[playerId]?.value ?? null;
    const revealed = s.stage === 'reveal' || s.stage === 'board';
    return {
      index: s.index,
      stage: s.stage,
      answer: mine,
      points: revealed ? (s.points[playerId] ?? 0) : null,
      correct: revealed
        ? q.type === 'slider' || q.type === 'order'
          ? mine !== null && (s.points[playerId] ?? 0) > 0
          : mine !== null && isRight(q, mine)
        : null,
      score: s.scores[playerId] ?? 0,
    };
  },
};

/** General trivia (game id 'trivia', stage 4). */
export const triviaModule = makeTriviaModule('general');
