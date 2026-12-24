import { BOT_DOUBLE_MISTAKE, BOT_DOUBLE_SECONDS } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type { PrivateDoubleState, PublicDoubleState } from '@/lib/protocol/double';
import { cardSymbols, shared } from './deck';

/** Looks for 2–6 seconds, by its level and nature, and now and then sees wrong. */
export const doubleBot: BotModule = {
  gameId: 'double',
  decide(ctx, view, botId) {
    const pub = view.pub as PublicDoubleState | null;
    const me = view.me as PrivateDoubleState | null;
    if (!pub || pub.stage !== 'play' || !me || me.found || pub.center === null) return null;
    if (pub.tiebreak && !pub.tiebreak.includes(botId)) return null;
    const mine = pub.hands[botId];
    const right = shared(pub.order, pub.symbols, mine, pub.center);
    const others = cardSymbols(pub.order, pub.symbols, mine).filter((s) => s !== right);
    const wrong = ctx.rng() < BOT_DOUBLE_MISTAKE;
    const symbol = wrong ? others[Math.floor(ctx.rng() * others.length)] : right;
    const [a, b] = BOT_DOUBLE_SECONDS[ctx.level];
    // Mostly luck (some cards are kind), a third of it the bot's own quickness.
    const slow = 0.68 * ctx.rng() + 0.32 * (1 - ctx.traits.speed);
    const look = (a + slow * (b - a)) * 1000;
    // A locked bot goes on looking, like a person would, and presses when it may.
    const from = Math.max(pub.openAt + look, (me.lockedUntil ?? 0) + 300 + ctx.rng() * 900);
    return {
      action: { type: 'tap', round: pub.round, symbol, t: null },
      delayMs: Math.max(80, from - ctx.now),
      why: wrong ? 'נדמה לי שראיתי' : 'מצאתי את המשותף',
    };
  },
};
