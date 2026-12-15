import pool from './questions.he.json';

/**
 * The Hebrew question pool (stage 4): 498 questions, levels 1–3, three types.
 * `questions.test.ts` checks every entry (answer inside the range, 4 distinct
 * options, unique ids).
 */
export type TriviaLevel = 1 | 2 | 3;

interface Base {
  id: string;
  level: TriviaLevel;
  topic: string;
  q: string;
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
export type TriviaQuestion = McQuestion | TfQuestion | SliderQuestion;

export const QUESTION_POOL: ReadonlyArray<TriviaQuestion> = (
  pool as { questions: TriviaQuestion[] }
).questions;
