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
