import { SKETCH_GUESS_MAX_CHARS, SKETCH_LEVELS } from '@/lib/economy/config';
import type { Rng } from '@/lib/random';
import { drawUnused } from '../impostor/bank';
import file from './banks/words.he.json';

/** Stage 18: the words to draw (format in `banks/FORMAT.md`) and how a guess is read. */

export interface SketchWord {
  id: string;
  word: string;
  /** Other spellings and names that count as right. */
  accept: string[];
  level: 1 | 2 | 3;
}

export const SKETCH_WORDS = file.words as SketchWord[];

const FINALS: Record<string, string> = { ם: 'מ', ן: 'נ', ץ: 'צ', ף: 'פ', ך: 'כ' };

/** The words of a text, without niqqud, final letters, hyphens or other marks. */
const parts = (s: string): string[] =>
  s
    .normalize('NFC')
    .replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, '')
    .toLowerCase()
    .replace(/[םןץףך]/g, (c) => FINALS[c])
    .replace(/[-\u2010-\u2015\u05be_]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);

export const plain = (s: string): string => parts(s).join('');
/** Also without a "the" (ה) before any word of three letters and up. */
const bare = (s: string): string =>
  parts(s)
    .map((w) => (w.length > 2 && w[0] === 'ה' ? w.slice(1) : w))
    .join('');

/** At most one letter added, dropped or changed. */
export function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let x = a.length - 1;
  let y = b.length - 1;
  while (x >= i && y >= i && a[x] === b[y]) {
    x--;
    y--;
  }
  return x - i < 1 && y - i < 1;
}

export type Verdict = 'right' | 'close' | 'wrong';

/** "Close" is never shown to anybody but the guesser: one letter off, or the word is inside. */
export function judge(guess: string, w: Pick<SketchWord, 'word' | 'accept'>): Verdict {
  const all = [w.word, ...w.accept];
  const g = plain(guess);
  const gb = bare(guess);
  if (all.some((a) => plain(a) === g || bare(a) === gb)) return 'right';
  const said = parts(guess).flatMap((p) => [p, p.replace(/^ה/, '')]);
  const close = all.some((a) => {
    const p = plain(a);
    if (p.length < 3) return said.includes(p);
    return g.includes(p) || nearly(g, p) || nearly(gb, bare(a));
  });
  return close ? 'close' : 'wrong';
}

/** A guess as it is kept and shown, or null when there is nothing in it. */
export function cleanGuess(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/\s+/g, ' ');
  return [...text].length <= SKETCH_GUESS_MAX_CHARS && plain(text) ? text : null;
}

/** A word nobody drew this evening; the easy ones come up more. */
export function drawWord(rng: Rng, words: SketchWord[] = SKETCH_WORDS): SketchWord {
  let r = rng();
  const level = ([1, 2, 3] as const).find((l) => (r -= SKETCH_LEVELS[l]) < 0) ?? 1;
  return drawUnused(
    words.filter((w) => w.level === level),
    rng,
  );
}

/** Every problem in the bank (empty = good). */
export function validateSketchWords(words: SketchWord[]): string[] {
  const bad: string[] = [];
  const ids = new Set<string>();
  const seen = new Map<string, string>();
  for (const w of words) {
    if (!/^w\d{3}$/.test(w.id) || ids.has(w.id)) bad.push(`${w.id}: bad or repeated id`);
    ids.add(w.id);
    if (![1, 2, 3].includes(w.level)) bad.push(`${w.id}: bad level`);
    if (!w.word || w.word !== w.word.trim()) bad.push(`${w.id}: empty or edge spaces`);
    if ([...w.word].length > SKETCH_GUESS_MAX_CHARS) bad.push(`${w.id}: longer than a guess`);
    if (seen.has(plain(w.word))) bad.push(`word twice: ${w.word}`);
    seen.set(plain(w.word), w.id);
    const forms = [w.word, ...w.accept].map(plain);
    if (new Set(forms).size !== forms.length) bad.push(`${w.id}: the same spelling twice`);
    if (forms.some((f) => f.length < 2)) bad.push(`${w.id}: too short`);
  }
  return bad;
}
