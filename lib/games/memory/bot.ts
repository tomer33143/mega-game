import { BOT_MEMORY, MEMORY_BOT_FULL_PAIRS } from '@/lib/economy/config';
import type { BotLevel, BotModule } from '@/lib/bots/brain';
import { between } from '@/lib/bots/select';
import type { PublicMemoryState } from '@/lib/protocol/memory';
import { stepTowards } from './board';

/**
 * Stage 17: a computer that forgets. A bot that kept every card would win every game, so
 * it remembers a card only with some chance, rolled once when the card opened, and only
 * for some turns. The roll is a hash of (bot, how many cards were open before it), so the
 * same card is not remembered one moment and forgotten the next, and a bot keeps nothing
 * between decisions.
 */
export function hash01(...parts: Array<string | number>): number {
  let h = 2166136261;
  for (const ch of parts.join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** cell → symbol, as this bot remembers it now (cards still on the board). */
export function remembered(
  pub: PublicMemoryState,
  botId: string,
  level: BotLevel,
): Map<number, string> {
  const out = new Map<number, string>();
  const w = pub.world;
  if (!w) return out;
  const { keep, turns } = BOT_MEMORY[level];
  const span = turns * Math.min(1, pub.totalPairs / MEMORY_BOT_FULL_PAIRS);
  w.log.forEach((e, i) => {
    if (pub.owners[e.cell] !== null || w.turnNo - e.turn > span) return;
    if (hash01(botId, i) < keep) out.set(e.cell, e.symbol);
  });
  return out;
}

/** The card it wants now, and why. The same answer every time it is asked in one moment. */
export function wantedCell(
  pub: PublicMemoryState,
  botId: string,
  level: BotLevel,
): { cell: number; why: string } | null {
  const known = remembered(pub, botId, level);
  const free = pub.owners
    .map((o, i) => (o === null && i !== pub.hole && !pub.open.includes(i) ? i : -1))
    .filter((i) => i >= 0);
  if (!free.length) return null;
  const first = pub.open[0];
  if (first === undefined) {
    const seen = new Map<string, number>();
    for (const cell of free) {
      const symbol = known.get(cell);
      if (!symbol) continue;
      if (seen.has(symbol)) return { cell: seen.get(symbol)!, why: 'זוג שאני זוכר' };
      seen.set(symbol, cell);
    }
  } else {
    const face = pub.world?.faces[first];
    const mate = free.find((c) => known.get(c) === face);
    if (mate !== undefined) return { cell: mate, why: 'ראיתי את זה קודם' };
  }
  const fresh = free.filter((c) => !known.has(c));
  const from = fresh.length ? fresh : free;
  return {
    cell: from[Math.floor(hash01(botId, 'pick', pub.step, pub.world?.turnNo ?? 0) * from.length)],
    why: 'קלף חדש',
  };
}

export const memoryBot: BotModule = {
  gameId: 'memory',
  decide(ctx, view, botId) {
    const pub = view.pub as PublicMemoryState | null;
    if (!pub || pub.stage !== 'turn' || pub.turn !== botId || pub.auto) return null;
    const want = wantedCell(pub, botId, ctx.level);
    if (!want) return null;
    if (pub.cursor === want.cell)
      return {
        action: { type: 'pick', cell: want.cell },
        delayMs: between(ctx.rng, 350, 700),
        why: want.why,
      };
    // The cursor walks over the board, so the room sees it think.
    const think = pub.world?.moved ? 0 : pub.open.length ? 350 : 800;
    return {
      action: { type: 'move', to: stepTowards(pub.size, pub.cursor, want.cell) },
      delayMs: think + between(ctx.rng, 130, 260),
    };
  },
};
