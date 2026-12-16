import general from './banks/general.he.json';
import geography from './banks/geography.he.json';
import history from './banks/history.he.json';
import bible from './banks/bible.he.json';
import israel from './banks/israel.he.json';
import sports from './banks/sports.he.json';

/**
 * Trivia questions (stage 4, banks per category from stage 4.5). Each bank is
 * `lib/games/trivia/banks/{category}.he.json` (format: `banks/FORMAT.md`);
 * `trivia.test.ts` checks every entry.
 */
export type TriviaLevel = 1 | 2 | 3;

/** A picture that goes with the question (stage 4.5). */
export type TriviaMedia =
  | { kind: 'flag'; code: string }
  | { kind: 'shape'; code: string }
  | { kind: 'israel_map'; lat: number; lng: number };

interface Base {
  id: string;
  level: TriviaLevel;
  topic: string;
  q: string;
  media?: TriviaMedia;
  /** Questions with the same fact ask the same thing: never two in one game. */
  fact?: string;
  /** Time-dependent (check once a year). */
  asOf?: string;
}
export interface McQuestion extends Base {
  type: 'mc';
  answer: string;
  wrong: string[];
}
export interface TfQuestion extends Base {
  type: 'tf';
  answer: boolean;
}
export interface SliderQuestion extends Base {
  type: 'slider';
  answer: number;
  min: number;
  max: number;
  unit: string;
}
/** Put 4 items in chronological order. `answer` is the right order. */
export interface OrderQuestion extends Base {
  type: 'order';
  answer: string[];
}
/** Type the exact number (math). */
export interface KeypadQuestion extends Base {
  type: 'keypad';
  answer: number;
  unit?: string;
}
export type TriviaQuestion =
  McQuestion | TfQuestion | SliderQuestion | OrderQuestion | KeypadQuestion;
export type TriviaQuestionType = TriviaQuestion['type'];

/** The categories that have a question bank. */
export type TriviaBankId = 'general' | 'geography' | 'history' | 'bible' | 'israel' | 'sports';
/** Where a question comes from: a bank, or the math generator (stage 4.5). */
export type TriviaSourceId = TriviaBankId | 'math';

const qs = (bank: unknown) => (bank as { questions: TriviaQuestion[] }).questions;

export const TRIVIA_BANKS: Readonly<Record<TriviaBankId, ReadonlyArray<TriviaQuestion>>> = {
  general: qs(general),
  geography: qs(geography),
  history: qs(history),
  bible: qs(bible),
  israel: qs(israel),
  sports: qs(sports),
};

/** The general bank (stage 4). */
export const QUESTION_POOL: ReadonlyArray<TriviaQuestion> = TRIVIA_BANKS.general;
