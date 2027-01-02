import type { TriviaMedia, TriviaQuestion, TriviaQuestionType, TriviaSourceId } from './questions';

/**
 * Trivia categories (stage 4.5). Every category is its own game in the catalog,
 * on the same engine: a question bank, a look (emoji, colour) and how many
 * questions of each special type a game has (the rest are multiple choice).
 * Adding a category = a bank file in `banks/` + a line here + a catalog line
 * in `lib/evening/games.ts`.
 */
export type TriviaCategoryId = TriviaSourceId | 'mix';

export interface TriviaCategory {
  id: TriviaCategoryId;
  /** Its game id in `GAME_CATALOG`. */
  gameId: string;
  name: string;
  emoji: string;
  /** Neon colour of the category (picker card, studio lights, labels). */
  color: string;
  /** Special question types per game of 10 (the rest multiple choice). */
  types: Partial<Record<Exclude<TriviaQuestionType, 'mc'>, number>>;
}

export const TRIVIA_CATEGORIES: Readonly<Record<TriviaCategoryId, TriviaCategory>> = {
  general: {
    id: 'general',
    gameId: 'trivia',
    name: 'טריוויה כללית',
    emoji: '🧠',
    color: '#00f0ff',
    types: { slider: 2, tf: 2, order: 1 },
  },
  geography: {
    id: 'geography',
    gameId: 'trivia_geography',
    name: 'גאוגרפיה',
    emoji: '🌍',
    color: '#1de9b6',
    types: { slider: 1, tf: 2 },
  },
  history: {
    id: 'history',
    gameId: 'trivia_history',
    name: 'היסטוריה',
    emoji: '🏛️',
    color: '#d19a5b',
    types: { slider: 2, tf: 1, order: 2 },
  },
  bible: {
    id: 'bible',
    gameId: 'trivia_bible',
    name: 'תנ״ך',
    emoji: '📜',
    color: '#e3b34a',
    types: { slider: 1, tf: 2, order: 1 },
  },
  israel: {
    id: 'israel',
    gameId: 'trivia_israel',
    name: 'ישראל',
    emoji: '🕎',
    color: '#4d9bff',
    types: { slider: 1, tf: 2, order: 1 },
  },
  sports: {
    id: 'sports',
    gameId: 'trivia_sports',
    name: 'ספורט',
    emoji: '⚽',
    color: '#39e75f',
    types: { slider: 1, tf: 2, order: 1 },
  },
  math: {
    id: 'math',
    gameId: 'trivia_math',
    name: 'מתמטיקה',
    emoji: '➗',
    color: '#b14dff',
    // Made by the generator (lib/games/trivia/math.ts): keypad answers, some multiple choice.
    types: {},
  },
  mix: {
    id: 'mix',
    gameId: 'trivia_mix',
    name: 'מיקס',
    emoji: '🎲',
    color: '#ff4fd8',
    types: { slider: 1, tf: 2, order: 1 },
  },
};

/** Question sources in the order they show (also what a mix draws from). */
export const TRIVIA_BANK_ORDER: TriviaSourceId[] = [
  'general',
  'geography',
  'history',
  'bible',
  'israel',
  'sports',
  'math',
];

/**
 * Picture kinds the screens can draw. A question whose picture cannot be drawn
 * yet is never asked (it would make no sense without it).
 */
/** All three kinds are drawn since stage 4.5 M4 (components/trivia/TriviaMedia). */
export const ALL_MEDIA_KINDS: Array<TriviaMedia['kind']> = ['flag', 'shape', 'israel_map'];
const MEDIA_READY = new Set<TriviaMedia['kind']>(ALL_MEDIA_KINDS);
export function setMediaReady(kinds: Array<TriviaMedia['kind']>): void {
  MEDIA_READY.clear();
  kinds.forEach((k) => MEDIA_READY.add(k));
}
export const mediaReady = (q: TriviaQuestion) => !q.media || MEDIA_READY.has(q.media.kind);
