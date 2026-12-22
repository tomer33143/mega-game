import { Rng } from '@/lib/random';
import wordsFile from './banks/words.he.json';
import questionsFile from './banks/questions.he.json';

/** Stage 13: the content of the two detective games (format in `banks/FORMAT.md`). */
export interface ImpostorWord {
  id: string;
  word: string;
  /** What the impostor gets instead: a sibling of the word, never the word. */
  hint: string;
  topic: string;
}

export type AnswerKind = 'number' | 'text' | 'person' | 'scale';
export const ANSWER_KINDS: AnswerKind[] = ['number', 'text', 'person', 'scale'];

export interface QuestionPair {
  id: string;
  topic: string;
  answerKind: AnswerKind;
  main: string;
  impostor: string;
}

export const WORDS = wordsFile.words as ImpostorWord[];
export const QUESTIONS = questionsFile.pairs as QuestionPair[];

const MIN_WORDS_PER_TOPIC = 20;
const clean = (s: unknown): s is string => typeof s === 'string' && !!s && s === s.trim();
const repeats = (list: string[]) => list.filter((x, i) => list.indexOf(x) !== i);

/** Every problem in a word bank (empty = good). */
export function validateWords(words: ImpostorWord[]): string[] {
  const bad: string[] = [];
  const inTopic = new Set(words.map((w) => `${w.topic}:${w.word}`));
  for (const w of words) {
    if (!clean(w.id) || !clean(w.word) || !clean(w.hint) || !clean(w.topic)) {
      bad.push(`${w.id}: empty field or edge spaces`);
      continue;
    }
    if (w.word.includes(w.hint) || w.hint.includes(w.word))
      bad.push(`${w.id}: "${w.word}" and its hint "${w.hint}" contain each other`);
    // A hint is a far association, not another thing of the same kind (dog → bone, not cat).
    if (inTopic.has(`${w.topic}:${w.hint}`))
      bad.push(`${w.id}: "${w.hint}" is another word of the same topic`);
    if (w.hint.split(/\s+/).length > 2) bad.push(`${w.id}: the hint is too long`);
  }
  repeats(words.map((w) => w.word)).forEach((w) => bad.push(`word twice: ${w}`));
  repeats(words.map((w) => w.id)).forEach((id) => bad.push(`id twice: ${id}`));
  for (const topic of new Set(words.map((w) => w.topic)))
    if (words.filter((w) => w.topic === topic).length < MIN_WORDS_PER_TOPIC)
      bad.push(`topic too small: ${topic}`);
  return bad;
}

/** Every problem in a question bank (empty = good). */
export function validateQuestions(pairs: QuestionPair[]): string[] {
  const bad: string[] = [];
  for (const p of pairs) {
    if (!clean(p.id) || !clean(p.topic) || !clean(p.main) || !clean(p.impostor)) {
      bad.push(`${p.id}: empty field or edge spaces`);
      continue;
    }
    if (!ANSWER_KINDS.includes(p.answerKind)) bad.push(`${p.id}: bad answerKind`);
    if (!p.main.endsWith('?') || !p.impostor.endsWith('?')) bad.push(`${p.id}: no question mark`);
  }
  repeats(pairs.flatMap((p) => [p.main, p.impostor])).forEach((q) =>
    bad.push(`question twice: ${q}`),
  );
  repeats(pairs.map((p) => p.id)).forEach((id) => bad.push(`id twice: ${id}`));
  return bad;
}

/** Ids already used this evening; the TV plugs in storage and clears it when it ends. */
export interface UsedStore {
  load: () => string[];
  save: (ids: string[]) => void;
}
let store: UsedStore | null = null;
export const setImpostorUsed = (s: UsedStore | null): void => {
  store = s;
};

/** A random item not used yet this evening (all used: anything goes, and we start over). */
export function drawUnused<T extends { id: string }>(items: T[], rng: Rng): T {
  const used = store?.load() ?? [];
  const fresh = items.filter((x) => !used.includes(x.id));
  const pool = fresh.length ? fresh : items;
  const pick = pool[Math.floor(rng() * pool.length)];
  const ids = new Set(items.map((x) => x.id));
  store?.save([...(fresh.length ? used : used.filter((id) => !ids.has(id))), pick.id]);
  return pick;
}
