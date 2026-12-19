import type { BotContext, BotModule } from '@/lib/bots/brain';
import { knowledgeIn } from '@/lib/bots/personality';
import { between } from '@/lib/bots/select';
import { stable } from '@/lib/bots/casino';
import { BOT_TRIVIA_MIN_MS, BOT_TRIVIA_LEVEL_STEP } from '@/lib/economy/config';
import type {
  PrivateTriviaState,
  PublicTriviaQuestion,
  PublicTriviaState,
  TriviaAnswerValue,
} from '@/lib/protocol/trivia';

/**
 * Trivia is the opposite problem of every other game: the answer is right
 * there in the question. A bot that read it would score 10 of 10. So the bot
 * does not check whether it knows; it rolls whether it knows, once, from its
 * knowledge in the category and the question's level. The answer (the game's
 * `hint`) only builds the actual answer:
 *
 * | type    | knows         | does not know                                   |
 * | mc / tf | the answer    | a guess (no peeking: the hint is not called)    |
 * | slider  | exactly       | a draw around it, wider the less it knows       |
 * | order   | the order     | a few random swaps, more the less it knows      |
 * | keypad  | exactly       | a near miss                                     |
 *
 * The bot never learns: no memory past what the game already tracks.
 */
export function knowChance(k: number, level: 1 | 2 | 3): number {
  return Math.max(0.03, Math.min(0.98, k + (2 - level) * BOT_TRIVIA_LEVEL_STEP));
}

function guessAnswer(
  q: PublicTriviaQuestion,
  knows: boolean,
  k: number,
  ctx: BotContext,
  hint: () => unknown,
): TriviaAnswerValue {
  const rng = ctx.rng;
  switch (q.type) {
    case 'mc':
      return knows ? (hint() as number) : Math.floor(rng() * (q.options?.length ?? 4));
    case 'tf':
      return knows ? (hint() as boolean) : rng() < 0.5;
    case 'order': {
      const right = [...(hint() as number[])];
      if (knows) return right;
      const swaps = 1 + Math.floor((1 - k) * 3 * rng());
      for (let i = 0; i < swaps; i++) {
        const a = Math.floor(rng() * right.length);
        const b = Math.floor(rng() * right.length);
        [right[a], right[b]] = [right[b], right[a]];
      }
      return right;
    }
    case 'keypad': {
      const right = hint() as number;
      if (knows) return right;
      const off = Math.max(1, Math.round(Math.abs(right) * (0.02 + (1 - k) * 0.2) * rng()));
      return right + (rng() < 0.5 ? -off : off);
    }
    default: {
      const right = hint() as number;
      const lo = q.min ?? 0;
      const hi = q.max ?? 100;
      if (knows) return Math.round(right);
      const spread = (hi - lo) * (0.05 + (1 - k) * 0.35);
      const v = Math.round(right + (rng() * 2 - 1) * spread);
      return Math.max(lo, Math.min(hi, v));
    }
  }
}

export const triviaBot: BotModule<PublicTriviaState, PrivateTriviaState> = {
  gameId: 'trivia',
  decide(ctx, view, id) {
    const { pub, me } = view;
    const q = pub.question;
    if (pub.stage !== 'question' || !q || !pub.playerIds.includes(id)) return null;
    if (pub.answered.includes(id) || (me && me.answer !== null)) return null;
    if (!view.hint) return null;
    const k = knowledgeIn(ctx.traits, q.category);
    // One roll per question (the same if the decision is made again).
    const knows = stable(id, q.id, 'knows') < knowChance(k, q.level);
    const value = guessAnswer(q, knows, k, ctx, view.hint);
    // Never under 1.2 s (nobody reads that fast); right answers come faster than
    // guesses; the window overlaps people's, so the bot is not always first.
    const left = pub.remainingMs ?? pub.stageDurationMs ?? 15000;
    const slow = 1 - ctx.traits.speed;
    const ms = knows
      ? between(ctx.rng, 1.6 + slow * 2.5, 4 + slow * 5) * 1000
      : between(ctx.rng, 4 + slow * 3, 9 + slow * 6) * 1000;
    const delayMs = Math.max(BOT_TRIVIA_MIN_MS, Math.min(ms, left - 900));
    if (left - 900 < BOT_TRIVIA_MIN_MS) return null;
    return {
      action: { type: 'answer', index: pub.index, value },
      delayMs,
      why: knows ? 'יודע/ת' : 'מנחש/ת',
    };
  },
};
