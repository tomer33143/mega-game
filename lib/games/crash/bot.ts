import type { BotModule } from '@/lib/bots/brain';
import { houseBetSize } from '@/lib/bots/casino';
import { between, thinkDelay } from '@/lib/bots/select';
import { CRASH_MAX_MULTIPLIER } from '@/lib/economy/config';
import type { PrivateCrashState, PublicCrashState } from '@/lib/protocol/crash';

/**
 * Crash has one decision: where to cash out. The target is drawn from a range by
 * personality (careful 1.3–1.8, middle 1.8–3, bold 3–10, now and then more).
 * On purpose even the shark does not play "optimal": against a 3% edge there is
 * no winning line, and a bot that always takes 1.01 is dull. Crash is about
 * watching someone lose out of greed, and a bot should do that sometimes.
 */
export function crashTarget(aggression: number, caution: number, rng: () => number): number {
  const lean = aggression - caution * 0.6;
  let t: number;
  if (lean < -0.3) t = between(rng, 1.3, 1.8);
  else if (lean < 0.35) t = between(rng, 1.8, 3);
  else t = rng() < 0.15 ? between(rng, 10, 25) : between(rng, 3, 10);
  return Math.min(CRASH_MAX_MULTIPLIER, Math.round(t * 100) / 100);
}

export const crashBot: BotModule<PublicCrashState, PrivateCrashState> = {
  gameId: 'crash',
  decide(ctx, view, id) {
    const { pub, me, wallet } = view;
    if (!me || !pub.eligible.includes(id)) return null;
    if ((pub.stage === 'betting' || pub.stage === 'launch') && me.bet === null) {
      if (pub.stage === 'launch') return null; // the countdown is for phones on their way
      const amount = houseBetSize(ctx, me.min, me.max, view.evening.tables?.[id]?.stake ?? me.max);
      if (amount === null) return null;
      const auto = crashTarget(ctx.traits.aggression, ctx.traits.caution, ctx.rng);
      return {
        action: { type: 'bet', amount, auto },
        delayMs: thinkDelay(ctx, 1500, 0.4, 2500),
        why: `יעד ${auto}×`,
      };
    }
    return null;
  },
};
