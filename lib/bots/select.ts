import type { Rng } from '@/lib/random';
import {
  BOT_TEMP_EASY,
  BOT_TEMP_NORMAL,
  BOT_THINK_CAP_MS,
  BOT_THINK_JITTER,
} from '@/lib/economy/config';
import type { BotContext, BotLevel, Scored } from './brain';

const TEMP: Record<BotLevel, number> = {
  easy: BOT_TEMP_EASY,
  normal: BOT_TEMP_NORMAL,
  shark: 0,
};

/**
 * One brain, three levels: a softmax over the scores, with a temperature by
 * level. Scores are normalized to the spread of the list, so a brain can score
 * in any unit. Shark: always the best. Normal: mostly the best, sometimes the
 * second. Easy: close to a random legal move.
 */
export function pickScored<T>(cands: Scored<T>[], level: BotLevel, rng: Rng): Scored<T> {
  if (!cands.length) throw new Error('pick: no candidates');
  let best = cands[0];
  let lo = cands[0].score;
  for (const c of cands) {
    if (c.score > best.score) best = c;
    if (c.score < lo) lo = c.score;
  }
  const t = TEMP[level];
  const range = best.score - lo;
  if (t <= 0 || range <= 0 || cands.length === 1) return best;
  const w = cands.map((c) => Math.exp((c.score - best.score) / range / t));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cands.length; i++) {
    r -= w[i];
    if (r <= 0) return cands[i];
  }
  return cands[cands.length - 1];
}

export function pick<T>(cands: Scored<T>[], level: BotLevel, rng: Rng): T {
  return pickScored(cands, level, rng).move;
}

/**
 * How close the two best moves are, 0 (obvious) .. 1 (a toss-up). A close call
 * takes longer to think about, a fold on 7-2 is instant.
 */
export function difficulty<T>(cands: Scored<T>[]): number {
  if (cands.length < 2) return 0;
  const s = cands.map((c) => c.score).sort((a, b) => b - a);
  const range = s[0] - s[s.length - 1];
  if (range <= 0) return 1;
  return 1 - Math.min(1, (s[0] - s[1]) / range);
}

/** delay = base + difficulty × scale + jitter, never instant, capped for turn games. */
export function thinkDelay(
  ctx: BotContext,
  baseMs: number,
  diff = 0.5,
  scaleMs = 2000,
  capMs = BOT_THINK_CAP_MS,
): number {
  const raw = baseMs + diff * scaleMs;
  const jitter = 1 + (ctx.rng() * 2 - 1) * BOT_THINK_JITTER;
  return Math.round(Math.min(capMs, Math.max(350, raw * jitter)));
}

/** Pick and time in one go: the move plus how long to think about it. */
export function decideScored<T>(
  ctx: BotContext,
  cands: Scored<T>[],
  baseMs: number,
  scaleMs = 2000,
): { action: T; delayMs: number; why?: string } {
  const c = pickScored(cands, ctx.level, ctx.rng);
  return {
    action: c.move,
    delayMs: thinkDelay(ctx, baseMs, difficulty(cands), scaleMs),
    why: c.why,
  };
}

/** A number around `mid`, ±`spread`, from the bot's rng. */
export const around = (rng: Rng, mid: number, spread: number) => mid + (rng() * 2 - 1) * spread;

/** Uniform in [a, b]. */
export const between = (rng: Rng, a: number, b: number) => a + rng() * (b - a);
