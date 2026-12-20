import { CLUE_AI_WAIT_SECONDS } from '@/lib/economy/config';

/**
 * Stage 10: meaning for the מבצע רמז bots. The TV installs a provider backed by a small
 * language model running in a worker (components/tv/clueAi.ts, public/ai/clue-worker.js);
 * it turns a word into a vector, and words close in meaning get close vectors ("מאכל" is
 * near פיצה, סושי and חומוס, far from תוכי). No API and no cost: the model runs in the TV's
 * browser.
 *
 * Tested on real Hebrew clues (stage 10): the model knows the strongest link well
 * (חורף → מעיל, זמן → שעון, תחבורה → רכבת) and little after it, and some words are
 * "hubs" that sit near everything (מחשב, ספר, שמש). So: each board word's closeness to
 * an everyday vocabulary (REF_WORDS) is taken off its score, and the bot leans on the
 * model only for strong standouts the word map does not know.
 *
 * The bot asks synchronously and never blocks: `meaning(texts)` answers
 *  - a similarity function once every text has a vector,
 *  - 'pending' while vectors are on their way (the bot waits a beat, the runner asks
 *    again every 400 ms), for at most CLUE_AI_WAIT_SECONDS from the first ask,
 *  - null with no model (tests, no network, a failed load): the bot uses the word map.
 */
export interface SemanticProvider {
  /** Ask for vectors (returns at once; repeated asks are free). */
  want(texts: string[]): void;
  vector(text: string): ArrayLike<number> | undefined;
  /** 'off': no model on this TV (failed to load). */
  state(): 'loading' | 'ready' | 'off';
  /** Milliseconds since `text` was first asked for (0 if never). */
  waited(text: string): number;
}

let provider: SemanticProvider | null = null;

export function setSemanticProvider(p: SemanticProvider | null): void {
  provider = p;
}

export const semanticKey = (t: string) => t.trim().replace(/׳/g, "'").replace(/-/g, ' ');

export type Similarity = (a: string, b: string) => number;

/** An everyday vocabulary for the hub correction (asked for with every board). */
export const REF_WORDS =
  'תפוח בננה לימון אבטיח ענב גזר בצל לחם גבינה חלב קפה עוגה גלידה סלט מרק סוס פרה אריה דוב קוף נחש דג נשר דבורה עכביש ירח כוכב חלל גשם שלג הר מדבר יער חוף עץ אבן זהב בית ארמון מגדל רחוב דלת חלון מטבח שולחן כיסא מיטה מנורה מקרר כוס סכין בקבוק קופסה חולצה נעל כובע טבעת תיק מכונית אוטובוס אופניים ספינה טלפון טלוויזיה מצלמה עט מכתב מפה מדליה שחמט פסנתר תוף שיר סרט ליצן מורה שוטר טבח זמר דרקון מלאך לב עין יד אהבה חלום פחד מלחמה בנק חנות כלא חרב פצצה פירמידה מתנה חנוכה צרפת יפן ירושלים חשמל מים נייר פטיש סבון'.split(
    ' ',
  );

export function meaning(texts: string[]): Similarity | 'pending' | null {
  const p = provider;
  if (!p || p.state() === 'off') return null;
  const keys = [...new Set([...texts, ...REF_WORDS].map(semanticKey))];
  const missing = keys.filter((k) => !p.vector(k));
  if (missing.length) {
    p.want(missing);
    const waited = Math.max(...missing.map((k) => p.waited(k)));
    return waited > CLUE_AI_WAIT_SECONDS * 1000 ? null : 'pending';
  }
  const dot = (x: ArrayLike<number>, y: ArrayLike<number>) => {
    let d = 0;
    for (let i = 0; i < x.length; i++) d += x[i] * y[i];
    return d;
  };
  const ref = REF_WORDS.map((w) => p.vector(semanticKey(w))!);
  const mean = new Float32Array(ref[0].length);
  for (const v of ref) for (let i = 0; i < mean.length; i++) mean[i] += v[i] / ref.length;
  // sim(clue, word): closeness, minus how close `word` is to everything (a hub).
  return (a, b) => {
    const x = p.vector(semanticKey(a));
    const y = p.vector(semanticKey(b));
    if (!x || !y) return 0;
    return dot(x, y) - dot(y, mean);
  };
}

/**
 * How much each word stands out for a clue among the words on the board: a z-score of
 * the similarity (the model's raw numbers are all close together; what matters is
 * which words are nearer than the rest).
 */
export function standout(sim: Similarity, clue: string, words: string[]): number[] {
  const raw = words.map((w) => sim(clue, w));
  const mean = raw.reduce((a, b) => a + b, 0) / Math.max(1, raw.length);
  const sd = Math.sqrt(raw.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, raw.length));
  return raw.map((r) => (sd > 1e-6 ? (r - mean) / sd : 0));
}

// --- Stage 10: a language model that thinks (Ollama on the TV's computer) ------------------

/**
 * The heavy reader: a local language model (gemma3:4b through Ollama on the TV's own
 * computer, no API, no cost; components/tv/clueAi.ts). Tested on Hebrew boards: it is good
 * at what a guesser does (given a clue, which cards) when asked in Hebrew with the cards
 * shuffled (it otherwise leans on the table order); a "thought" first did not help and
 * doubled the time; making up clues or associations itself it does badly and slowly (a few
 * tokens a second on a processor that also runs the TV). So it only guesses: the agent
 * asks it for the clue, and the commander asks it to guess each candidate clue.
 * The table comes first in the prompt and the clue last, so Ollama reuses the table part.
 *
 * It answers at once: the result, 'pending' (the model is thinking; the bot waits, the
 * runner asks again every 400 ms), or null (no model on this TV, an error, or longer than
 * CLUE_LLM_WAIT_SECONDS): the bot falls back to the word map and the embeddings.
 */
export interface ThinkRequest {
  kind: 'rank';
  clue: string;
  count: number;
  words: string[];
  prompt: string;
}

export interface RankedWord {
  word: string;
  score: number;
}

export interface Thinker {
  ask(key: string, req: ThinkRequest): unknown;
}

let thinker: Thinker | null = null;

export function setThinker(t: Thinker | null): void {
  thinker = t;
}

export const hasThinker = (): boolean => thinker !== null;

/** A fixed shuffle (the same key, the same order), so the model does not lean on order. */
export function shuffled<T>(xs: T[], key: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const out = xs.slice();
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function rankPrompt(clue: string, count: number, words: string[]): string {
  const n = count > 0 ? count : 3;
  const many = count > 0 ? `ל-${count} קלפים` : 'לכמה קלפים';
  return [
    'משחק "שם קוד" בעברית. אתה מנחש.',
    `הקלפים על השולחן: ${shuffled(words, words.join(',')).join(', ')}.`,
    `הרמז: "${clue}" ${many}. חשוב על משמעויות, ידע כללי וביטויים.`,
    `כתוב ב-cards את ${Math.min(words.length, n + 2)} הקלפים שהכי קשורים לרמז, הכי קשור ראשון, בדיוק כמו שהם כתובים.`,
  ].join('\n');
}

/** The cards the model ties to the clue, most likely first (score 10, 8.5, 7, ...). */
export function rankByAi(
  _who: string,
  clue: string,
  count: number,
  words: string[],
): RankedWord[] | 'pending' | null {
  if (!thinker) return null;
  const prompt = rankPrompt(clue, count, words);
  // Keyed by the question itself: the commander's check of a clue and the agents' reading
  // of the same clue on the same table are one question, asked once.
  const r = thinker.ask(`rank:${clue}|${prompt}`, { kind: 'rank', clue, count, words, prompt });
  if (r === 'pending' || r === null || r === undefined) return (r ?? null) as 'pending' | null;
  return Array.isArray(r) ? (r as RankedWord[]) : null;
}

/** JSON schema for Ollama's structured output. */
export const RANK_SCHEMA = {
  type: 'object',
  properties: { cards: { type: 'array', items: { type: 'string' } } },
  required: ['cards'],
};

/** Reads the model's answer back, keeping only cards that are really on the table. */
export function parseRank(raw: unknown, words: string[]): RankedWord[] | null {
  const cards = (raw as { cards?: unknown })?.cards;
  if (!Array.isArray(cards)) return null;
  const byKey = new Map(words.map((w) => [semanticKey(w), w]));
  const out: RankedWord[] = [];
  for (const c of cards) {
    const w = byKey.get(semanticKey(String(c ?? '')));
    if (!w || out.some((x) => x.word === w)) continue;
    out.push({ word: w, score: Math.max(1, 10 - out.length * 1.5) });
  }
  return out.length ? out : null;
}
