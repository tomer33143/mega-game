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
 * computer, no API, no cost; components/tv/clueAi.ts). It does what a person does:
 *  - `rank`: given a clue and the cards, score the cards it is most likely about (0–10);
 *  - `clues`: given the commander's words, the other team's, the bystanders and the bomb,
 *    think of clues that link several of ours.
 * It answers at once: the result, 'pending' (the model is thinking; the bot waits, the
 * runner asks again every 400 ms), or null (no model on this TV, an error, or longer than
 * CLUE_LLM_WAIT_SECONDS): the bot falls back to the word map and the embeddings.
 * Results are kept per key, so each clue is thought about once.
 */
export type ThinkRequest =
  | { kind: 'rank'; clue: string; count: number; words: string[] }
  | {
      kind: 'clues';
      ours: string[];
      theirs: string[];
      neutral: string[];
      bomb: string[];
      max: number;
    };

export interface RankedWord {
  word: string;
  score: number;
}

export interface ClueIdea {
  clue: string;
  targets: string[];
}

export interface Thinker {
  ask(key: string, req: ThinkRequest): unknown;
}

let thinker: Thinker | null = null;

export function setThinker(t: Thinker | null): void {
  thinker = t;
}

/** The words the model ties to the clue, most likely first (score 0–10). */
export function rankByAi(
  key: string,
  clue: string,
  count: number,
  words: string[],
): RankedWord[] | 'pending' | null {
  if (!thinker) return null;
  const r = thinker.ask(`rank:${key}`, { kind: 'rank', clue, count, words });
  if (r === 'pending' || r === null || r === undefined) return (r ?? null) as 'pending' | null;
  return Array.isArray(r) ? (r as RankedWord[]) : null;
}

export function cluesByAi(
  key: string,
  req: Omit<Extract<ThinkRequest, { kind: 'clues' }>, 'kind'>,
): ClueIdea[] | 'pending' | null {
  if (!thinker) return null;
  const r = thinker.ask(`clues:${key}`, { kind: 'clues', ...req });
  if (r === 'pending' || r === null || r === undefined) return (r ?? null) as 'pending' | null;
  return Array.isArray(r) ? (r as ClueIdea[]) : null;
}

/** The prompts, kept here (pure) so they are tested and the TV only sends them. */
export function rankPrompt(clue: string, count: number, words: string[]): string {
  const n = count > 0 ? count : 3;
  return [
    'We are playing Codenames in Hebrew. You are a guesser.',
    `The spymaster's clue is "${clue}" for ${count > 0 ? count : 'several'} word(s).`,
    `Cards on the table: ${words.join(', ')}.`,
    'Think like a clever person: meanings, general knowledge, culture, famous phrases and',
    'names, what things do or where they are, and out-of-the-box links.',
    `Return the ${Math.min(words.length, n + 3)} cards the spymaster most likely meant, best`,
    'first, each with a score 0-10 of how sure you are. Use the cards exactly as written.',
  ].join('\n');
}

export function cluesPrompt(req: Omit<Extract<ThinkRequest, { kind: 'clues' }>, 'kind'>): string {
  return [
    'We are playing Codenames in Hebrew. You are the spymaster.',
    `Your team's words: ${req.ours.join(', ')}.`,
    `The other team's words (avoid): ${req.theirs.join(', ') || '-'}.`,
    `Bystanders (better avoid): ${req.neutral.join(', ') || '-'}.`,
    `The bomb (must never be guessed): ${req.bomb.join(', ') || '-'}.`,
    'Think of 5 different clues. A clue is ONE Hebrew word, not on the table and not a form',
    `of a table word, that links 2 to ${req.max} of your words through meaning, general`,
    'knowledge, culture or a famous phrase, so a clever Israeli would find exactly them and',
    'not the other words, above all not the bomb. Prefer clues that link more words safely.',
    'For each clue list the words of yours it points at, exactly as written.',
  ].join('\n');
}

/** JSON schemas for Ollama's structured output. */
export const RANK_SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { word: { type: 'string' }, score: { type: 'number' } },
        required: ['word', 'score'],
      },
    },
  },
  required: ['cards'],
};

export const CLUES_SCHEMA = {
  type: 'object',
  properties: {
    clues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          clue: { type: 'string' },
          targets: { type: 'array', items: { type: 'string' } },
        },
        required: ['clue', 'targets'],
      },
    },
  },
  required: ['clues'],
};

/** Reads the model's answer back, keeping only words that are really on the table. */
export function parseRank(raw: unknown, words: string[]): RankedWord[] | null {
  const cards = (raw as { cards?: unknown })?.cards;
  if (!Array.isArray(cards)) return null;
  const byKey = new Map(words.map((w) => [semanticKey(w), w]));
  const out: RankedWord[] = [];
  for (const c of cards) {
    const w = byKey.get(semanticKey(String((c as RankedWord)?.word ?? '')));
    const score = Number((c as RankedWord)?.score);
    if (!w || !Number.isFinite(score) || out.some((x) => x.word === w)) continue;
    out.push({ word: w, score: Math.max(0, Math.min(10, score)) });
  }
  return out.length ? out : null;
}

export function parseClues(raw: unknown, ours: string[]): ClueIdea[] | null {
  const list = (raw as { clues?: unknown })?.clues;
  if (!Array.isArray(list)) return null;
  const byKey = new Map(ours.map((w) => [semanticKey(w), w]));
  const out: ClueIdea[] = [];
  for (const c of list) {
    const clue = String((c as ClueIdea)?.clue ?? '').trim();
    const targets = Array.isArray((c as ClueIdea)?.targets)
      ? [
          ...new Set(
            (c as ClueIdea).targets
              .map((t) => byKey.get(semanticKey(String(t))))
              .filter((t): t is string => !!t),
          ),
        ]
      : [];
    if (!clue || !/^[\u0590-\u05FF'"׳״-]+$/.test(clue) || !targets.length) continue;
    out.push({ clue, targets });
  }
  return out.length ? out : null;
}
