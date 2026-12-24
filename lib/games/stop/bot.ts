import { BOT_STOP_ERROR } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type { PrivateStopState, PublicStopState } from '@/lib/protocol/stop';

/** Counts in its head, and drifts: usually a few percent off, by level and nature. */
export const stopBot: BotModule = {
  gameId: 'perfect_stop',
  decide(ctx, view) {
    const pub = view.pub as PublicStopState | null;
    const me = view.me as PrivateStopState | null;
    if (!pub || pub.stage !== 'wait' || !me || me.pressed) return null;
    // Two dice make a bell: mostly close, sometimes far.
    const bell = ctx.rng() + ctx.rng() - 1;
    const share = BOT_STOP_ERROR[ctx.level] * (1 - 0.25 * ctx.traits.speed);
    // An impatient one presses early, a careful one late.
    const lean = 0.25 * share * (ctx.traits.caution - ctx.traits.aggression);
    const ms = pub.target * 10 * (1 + bell * share * 1.6 + lean) + (ctx.rng() - 0.5) * 160;
    return {
      action: { type: 'stop', round: pub.round, t: null },
      delayMs: Math.max(60, pub.runAt + ms - ctx.now),
      why: `ספרתי עד ${(ms / 1000).toFixed(2)}`,
    };
  },
};
