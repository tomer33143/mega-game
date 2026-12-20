import { CLUE_AI_WAIT_SECONDS } from '@/lib/economy/config';

/**
 * Stage 10: meaning for the מבצע רמז bots. The TV installs a provider backed by a small
 * language model running in a worker (components/tv/clueAi.ts, public/ai/clue-worker.js);
 * it turns a word into a vector, and words close in meaning get close vectors ("מאכל" is
 * near פיצה, סושי and חומוס, far from תוכי). No API and no cost: the model runs in the TV's
 * browser.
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

export function meaning(texts: string[]): Similarity | 'pending' | null {
  const p = provider;
  if (!p || p.state() === 'off') return null;
  const keys = [...new Set(texts.map(semanticKey))];
  const missing = keys.filter((k) => !p.vector(k));
  if (missing.length) {
    p.want(missing);
    const waited = Math.max(...missing.map((k) => p.waited(k)));
    return waited > CLUE_AI_WAIT_SECONDS * 1000 ? null : 'pending';
  }
  return (a, b) => {
    const x = p.vector(semanticKey(a));
    const y = p.vector(semanticKey(b));
    if (!x || !y) return 0;
    let dot = 0;
    for (let i = 0; i < x.length; i++) dot += x[i] * y[i];
    return dot;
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
