import {
  TRIVIA_ANSWER_SECONDS,
  TRIVIA_BOARD_SECONDS,
  TRIVIA_FINAL_SECONDS,
  TRIVIA_LEVEL_INTRO_SECONDS,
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
import { GameModule, GameTickContext } from '../types';
import { TriviaLevel, TriviaQuestion } from './questions';
import { answerPoints, sliderShare } from './scoring';
import { pickQuestions } from './select';

/**
 * General trivia (stage 4): 10 questions, easy → hard, no betting. Everyone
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
  options: string[] | null;
  /** mc: index of the right option; tf: boolean; slider: number. Secret until the reveal. */
  correct: TriviaAnswerValue;
  min: number | null;
  max: number | null;
  unit: string | null;
}

export interface TriviaAnswer {
  value: TriviaAnswerValue;
  at: number;
}

export interface TriviaState {
  kind: 'trivia';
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
}
let history: TriviaHistory | null = null;
/** The TV registers its localStorage history; tests run without one. */
export function setTriviaHistory(h: TriviaHistory | null): void {
  history = h;
}

export function playQuestion(q: TriviaQuestion, rng: Rng): PlayedQuestion {
  const base = { id: q.id, type: q.type, level: q.level, topic: q.topic, text: q.q };
  if (q.type === 'mc') {
    const options = shuffle([q.answer, ...q.wrong], rng);
    return {
      ...base,
      options,
      correct: options.indexOf(q.answer),
      min: null,
      max: null,
      unit: null,
    };
  }
  if (q.type === 'tf')
    return { ...base, options: null, correct: q.answer, min: null, max: null, unit: null };
  return { ...base, options: null, correct: q.answer, min: q.min, max: q.max, unit: q.unit };
}

const sec = (s: number) => Math.round(s * 1000);
const answerMs = (q: PlayedQuestion) =>
  sec(q.type === 'slider' ? TRIVIA_SLIDER_SECONDS : TRIVIA_ANSWER_SECONDS);
/** A level screen opens the game and every change of level (before questions 4 and 8). */
const opensLevel = (s: TriviaState, i: number) =>
  i === 0 || s.questions[i].level !== s.questions[i - 1].level;

function at(s: TriviaState, stage: TriviaStage, now: number, ms: number): TriviaState {
  return { ...s, stage, stageStartedAt: now, stageEndsAt: now + ms };
}

function openQuestion(s: TriviaState, now: number): TriviaState {
  return { ...at(s, 'question', now, answerMs(s.questions[s.index])), answers: {}, points: {} };
}

export function isRight(q: PlayedQuestion, value: TriviaAnswerValue): boolean {
  return value === q.correct;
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
    const share =
      q.type === 'slider'
        ? sliderShare(a.value as number, q.correct as number, q.min!, q.max!)
        : isRight(q, a.value)
          ? 1
          : 0;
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
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= (q.min as number) &&
    value <= (q.max as number)
  );
}

export function startTrivia(
  playerIds: string[],
  now: number,
  rng: Rng,
  asked: ReadonlySet<string> = new Set(),
): TriviaState {
  const questions = pickQuestions(rng, asked).map((q) => playQuestion(q, rng));
  const zero = Object.fromEntries(playerIds.map((id) => [id, 0]));
  return {
    kind: 'trivia',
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

export const triviaModule: GameModule<TriviaState, PublicTriviaState, PrivateTriviaState> = {
  id: 'trivia',
  kind: 'prize',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now, rng }) => {
    const asked = new Set(history?.load() ?? []);
    const s = startTrivia(playerIds, now, rng, asked);
    history?.save([...asked, ...s.questions.map((q) => q.id)]);
    return s;
  },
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
    if (revealed && q.type === 'slider') {
      const offs = Object.entries(answers).map(
        ([id, v]) => [id, Math.abs((v as number) - (q.correct as number))] as const,
      );
      const best = Math.min(...offs.map(([, d]) => d));
      closest = offs.filter(([, d]) => d === best).map(([id]) => id);
    }
    return {
      stage: s.stage,
      index: s.index,
      total: s.questions.length,
      level: q.level,
      remainingMs: Math.max(0, s.stageEndsAt - now),
      stageDurationMs: s.stageEndsAt - s.stageStartedAt,
      question: showQuestion
        ? {
            type: q.type,
            text: q.text,
            topic: q.topic,
            level: q.level,
            options: q.options ? [...q.options] : null,
            min: q.min,
            max: q.max,
            unit: q.unit,
          }
        : null,
      answered: Object.keys(s.answers),
      reveal: revealed ? { correct: q.correct, answers, points: { ...s.points }, closest } : null,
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
        ? q.type === 'slider'
          ? mine !== null && (s.points[playerId] ?? 0) > 0
          : mine !== null && isRight(q, mine)
        : null,
      score: s.scores[playerId] ?? 0,
    };
  },
};
