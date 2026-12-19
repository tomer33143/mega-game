import type { BotContext } from './brain';
import { BOT_BET_MAX_SHARE, BOT_BET_MIN_SHARE, BOT_BET_WALLET_CAP } from '@/lib/economy/config';

/** A number in [0, 1) that stays the same for the same inputs (a bot's choice for a round). */
export function stable(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  // murmur3's finalizer: neighbouring inputs (round 7, round 8) land far apart.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const round10 = (x: number) => Math.round(x / 10) * 10;

/**
 * How much a bot bets against the house or in a ranked game: a share of the
 * wallet by aggression (2%–15%), inside the game's limits. The iron rule of the
 * casino bots: never the whole wallet in one hand, so a bot is not bankrupt
 * after round one and sitting out the evening. Null = sit this one out.
 */
export function houseBetSize(
  ctx: BotContext,
  min: number,
  max: number,
  balance: number,
): number | null {
  if (max <= 0 || balance < min || min > max) return null;
  const a = (ctx.traits.aggression + 1) / 2;
  const share = BOT_BET_MIN_SHARE + a * (BOT_BET_MAX_SHARE - BOT_BET_MIN_SHARE);
  const wobble = 0.75 + ctx.rng() * 0.5;
  let amount = round10(balance * share * wobble);
  amount = Math.max(min, Math.min(max, amount, Math.floor(balance * BOT_BET_WALLET_CAP)));
  if (amount < min) return min < balance ? min : null;
  if (amount >= balance) return null;
  return amount;
}
