import type { BotContext, BotModule } from '@/lib/bots/brain';
import { stable } from '@/lib/bots/casino';
import { between, thinkDelay } from '@/lib/bots/select';
import {
  BOT_GRAB_MISTAKE,
  BOT_GRAB_REACTION_MS,
  BOT_REACTION_FLOOR_MS,
  BOT_TRIPLES_FLOOR_MS,
  BOT_TRIPLES_MISS,
  BOT_TRIPLES_SEARCH_S,
  BOT_TRIPLES_WRONG,
} from '@/lib/economy/config';
import type { PrivateGrabState, PublicGrabState } from '@/lib/protocol/grab';
import type { PrivateTriplesState, PublicTriplesState } from '@/lib/protocol/triples';
import { cardsMatch, grabCard } from './grab/module';
import { findSetsOnBoard, isValidSet } from './triples/module';

/**
 * Speed games are where a computer wins outright: it sees the whole board in no
 * time. So the bot simulates the search, not just a slow answer: how long it
 * "looks" is drawn from the board (more cards = longer, more sets = shorter),
 * its level, its speed and luck. A human who is really fast always wins.
 */

/** Search time on a triples board, in ms (never under the floor). */
export function triplesSearchMs(ctx: BotContext, cards: number, sets: number): number {
  const [lo, hi] = BOT_TRIPLES_SEARCH_S[ctx.level];
  const base = between(ctx.rng, lo, hi) * 1000;
  const board = cards / 12;
  const many = 1 / Math.sqrt(Math.max(1, sets));
  const speed = 1.25 - ctx.traits.speed * 0.5;
  return Math.max(BOT_TRIPLES_FLOOR_MS, Math.round(base * board * many * speed));
}

export const triplesBot: BotModule<PublicTriplesState, PrivateTriplesState> = {
  gameId: 'triples',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (pub.stage !== 'play' || !pub.playerIds.includes(id)) return null;
    const locked = me?.lockedUntil ?? pub.lockedUntil[id] ?? 0;
    if (locked > ctx.now) return null;
    const sets = findSetsOnBoard(pub.board);
    // Now and then the bot stares right past an easy set everyone else sees.
    const miss = stable(id, pub.boardVersion, 'miss') < BOT_TRIPLES_MISS[ctx.level];
    const ms = triplesSearchMs(ctx, pub.board.length, sets.length) * (miss ? 3 : 1);
    // …and now and then it shouts a "set" that is not one, and takes the usual penalty.
    if (!sets.length || stable(id, pub.boardVersion, 'wrong') < BOT_TRIPLES_WRONG[ctx.level]) {
      const b = pub.board;
      for (let t = 0; t < 30 && b.length >= 3; t++) {
        const i = Math.floor(ctx.rng() * b.length);
        const j = Math.floor(ctx.rng() * b.length);
        const k = Math.floor(ctx.rng() * b.length);
        if (i !== j && j !== k && i !== k && !isValidSet(b[i], b[j], b[k]))
          return {
            action: { type: 'claim', cards: [b[i], b[j], b[k]], v: pub.boardVersion },
            delayMs: ms,
            why: 'טעות',
          };
      }
      return null;
    }
    const set = sets[Math.floor(ctx.rng() * sets.length)];
    return {
      action: { type: 'claim', cards: set, v: pub.boardVersion },
      delayMs: ms,
      why: `${sets.length} שלישיות על הלוח`,
    };
  },
};

/** Reaction to a card, from the moment it became visible to everyone. */
export function grabReactionMs(ctx: BotContext): number {
  const [lo, hi] = BOT_GRAB_REACTION_MS[ctx.level];
  const span = hi - lo;
  const base = lo + span * (1 - ctx.traits.speed) * 0.7 + span * 0.3 * ctx.rng();
  const noise = (ctx.rng() - 0.5) * 80;
  return Math.max(BOT_REACTION_FLOOR_MS, Math.round(base + noise));
}

export const grabBot: BotModule<PublicGrabState, PrivateGrabState> = {
  gameId: 'grab',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (pub.stage !== 'play' || pub.asleep.includes(id)) return null;
    const mine = pub.seats.find((s) => s.id === id);
    if (!mine) return null;
    // The clock runs from the flip everyone saw, not from when the bot noticed.
    const seenAt = pub.lastDraw?.at ?? ctx.now;
    const sinceFlip = Math.max(0, ctx.now - seenAt);
    const react = (ms: number) => Math.max(0, ms - sinceFlip);
    const live = pub.seats.filter((s) => s.top !== null && !pub.asleep.includes(s.id));
    const duel =
      mine.top !== null && live.some((s) => s.id !== id && cardsMatch(mine.top!, s.top!, pub.mode));
    const key = `${pub.draws}:${pub.grab?.at ?? 0}`;
    if (pub.freeUntil !== null || duel) {
      // Not every duel is noticed in time (the slow ones lose it).
      if (stable(id, key, 'see') < (ctx.level === 'easy' ? 0.25 : 0.08)) return null;
      return {
        action: { type: 'grab' },
        delayMs: react(grabReactionMs(ctx)),
        why: duel ? 'דו-קרב' : 'חצים פנימה',
      };
    }
    // A false grab: same color, different symbol (what makes a person jump too).
    if (mine.top !== null && pub.lastDraw) {
      const m = grabCard(mine.top);
      const near = live.some((s) => {
        if (s.id === id) return false;
        const o = grabCard(s.top!);
        return m.type === 'symbol' && o.type === 'symbol' && o.color === m.color;
      });
      if (near && stable(id, key, 'oops') < BOT_GRAB_MISTAKE[ctx.level])
        return {
          action: { type: 'grab' },
          delayMs: react(grabReactionMs(ctx) + 120),
          why: 'טעות!',
        };
    }
    if (
      pub.turn === id &&
      me?.myTurn &&
      pub.outAt === null &&
      pub.freeUntil === null &&
      (me.hand ?? 0) > 0
    )
      return { action: { type: 'draw' }, delayMs: thinkDelay(ctx, 900, 0.3, 900), why: 'תורי' };
    return null;
  },
};
