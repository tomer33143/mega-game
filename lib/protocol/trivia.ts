/** Trivia views (stage 4). The correct answer is public only from the reveal on. */
export type TriviaStage = 'level' | 'question' | 'reveal' | 'board' | 'final';
/** mc: option index; tf: true/false; slider/keypad: a number; order: item indexes in the chosen order. */
export type TriviaAnswerValue = number | boolean | number[];

/** A picture with the question (stage 4.5). */
export type PublicTriviaMedia =
  | { kind: 'flag'; code: string }
  | { kind: 'shape'; code: string }
  | { kind: 'israel_map'; lat: number; lng: number };

export interface PublicTriviaQuestion {
  /** The bank id (lets the host report a question; carries no answer). */
  id: string;
  type: 'mc' | 'tf' | 'slider' | 'order' | 'keypad';
  text: string;
  /** The question's category (shown above it in a mix). */
  category: string;
  topic: string;
  level: 1 | 2 | 3;
  /** Multiple choice: the 4 options in this game's (shuffled) order. */
  options: string[] | null;
  /** Slider range and unit. */
  min: number | null;
  max: number | null;
  unit: string | null;
  /** Order: the 4 items, shuffled (never already in the right order). */
  items: string[] | null;
  media: PublicTriviaMedia | null;
}

export interface PublicTriviaState {
  /** The game's category (`TriviaCategoryId`: its look, and "mix"). */
  category: string;
  stage: TriviaStage;
  /** 0-based question number. */
  index: number;
  total: number;
  level: 1 | 2 | 3;
  remainingMs: number | null;
  stageDurationMs: number | null;
  question: PublicTriviaQuestion | null;
  /** Who already answered the open question (not what). */
  answered: string[];
  /** Only from the reveal on. */
  reveal: {
    /** mc: option index; tf: true/false; slider/keypad: the number; order: item indexes in the right order. */
    correct: TriviaAnswerValue;
    answers: Record<string, TriviaAnswerValue>;
    points: Record<string, number>;
    /** Slider: the closest guess(es). */
    closest: string[];
  } | null;
  scores: Record<string, number>;
  /** Scores before the last question (for the animated leaderboard). */
  prevScores: Record<string, number>;
  playerIds: string[];
}

export interface PrivateTriviaState {
  index: number;
  stage: TriviaStage;
  /** My locked answer to the current question, or null. */
  answer: TriviaAnswerValue | null;
  /** On the reveal: my points for this question and whether I got it. */
  points: number | null;
  correct: boolean | null;
  score: number;
}
