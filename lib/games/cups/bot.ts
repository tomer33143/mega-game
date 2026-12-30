import type { BotModule } from '@/lib/bots/brain';
import { BOT_CUPS_RIGHT, BOT_CUPS_THINK_MS } from '@/lib/economy/config';
import { CUP_COUNT, type PrivateCupsState, type PublicCupsState } from '@/lib/protocol/cups';
import { randomInt } from '@/lib/random';
import { follow } from './moves';

/**
 * Watches the same shuffle as everyone in the room, and loses the ball as people do: the
 * faster the round, the more often. Whoever lost it guesses.
 */
export const cupsBot: BotModule = {
  gameId: 'cups',
  decide(ctx, view) {
    const pub = view.pub as PublicCupsState | null;
    const me = view.me as PrivateCupsState | null;
    if (!pub || pub.stage !== 'pick' || !pub.world || !me || me.pick !== null) return null;
    const chance = BOT_CUPS_RIGHT[ctx.level][pub.round - 1] ?? 0.2;
    const sure = ctx.rng() < chance;
    const cup = sure ? follow(pub.world.start, pub.world.moves) : randomInt(ctx.rng, CUP_COUNT);
    const [from, to] = BOT_CUPS_THINK_MS;
    const slow = (sure ? 1 : 1.5) * (1.2 - 0.4 * ctx.traits.speed);
    return {
      action: { type: 'pick', round: pub.round, cup },
      delayMs: Math.round((from + ctx.rng() * (to - from)) * slow),
      why: sure ? `עקבתי: כוס ${cup + 1}` : `איבדתי את הכדור, מנחש ${cup + 1}`,
    };
  },
};
