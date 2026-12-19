import type { BotModule } from '@/lib/bots/brain';
import { thinkDelay } from '@/lib/bots/select';
import type { PublicCoinFlipState } from '@/lib/protocol';

/**
 * Coin flip: the side is pure chance, nothing to be clever about. (The bet size
 * is the evening's betting phase, lib/bots/evening.ts.) The runner sends the
 * guess as a `COIN_GUESS`, exactly like the phone.
 */
export const coinFlipBot: BotModule<PublicCoinFlipState, null, { side: 'heads' | 'tails' }> = {
  gameId: 'coin_flip',
  decide(ctx, view, id) {
    const c = view.evening.coinFlip;
    if (!c || c.stage !== 'guessing' || c.guessed.includes(id) || !(id in c.scores)) return null;
    return {
      action: { side: ctx.rng() < 0.5 ? 'heads' : 'tails' },
      delayMs: thinkDelay(ctx, 1200, 0.3, 2500),
    };
  },
};
