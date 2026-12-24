import type { BotModule, Scored } from '@/lib/bots/brain';
import { stable } from '@/lib/bots/casino';
import { decideScored, thinkDelay } from '@/lib/bots/select';
import { CHEAT_ONE_DECK_SEATS, PRES_QUAD } from '@/lib/economy/config';
import type {
  PrivateCheatState,
  PrivatePresidentState,
  PrivateQueenState,
  PrivateYanivState,
  PublicCheatState,
  PublicPresidentState,
  PublicQueenState,
  PublicYanivState,
} from '@/lib/protocol/cards';
import { isJoker, rankOf, sortHand, suitOf, type Card } from './deck';
import { cardValue, handValue, readGroup } from '@/lib/games/yaniv/module';
import { isQueen } from '@/lib/games/queen/module';
import { isCutCard, power, readPlay, sortByPower } from '@/lib/games/president/module';

// ---------------------------------------------------------------------------
// יניב
// ---------------------------------------------------------------------------

/** Every legal group in a hand: singles, sets, and runs (a joker may fill a gap). */
export function yanivGroups(hand: Card[]): Card[][] {
  const out: Card[][] = [];
  const seen = new Set<string>();
  const add = (g: Card[]) => {
    const k = [...g].sort().join(',');
    if (!seen.has(k) && readGroup(g)) {
      seen.add(k);
      out.push(g);
    }
  };
  const jokers = hand.filter(isJoker);
  for (const c of hand) add([c]);
  for (let r = 1; r <= 13; r++) {
    const same = hand.filter((c) => !isJoker(c) && rankOf(c) === r);
    for (let n = 2; n <= same.length; n++) add(same.slice(0, n));
  }
  for (const suit of 'shdc') {
    const same = sortHand(hand.filter((c) => !isJoker(c) && suitOf(c) === suit));
    for (let i = 0; i < same.length; i++)
      for (let j = i; j < same.length; j++) {
        const run = same.slice(i, j + 1);
        add(run);
        for (let k = 1; k <= jokers.length; k++) add([...run, ...jokers.slice(0, k)]);
      }
  }
  return out;
}

export const yanivBot: BotModule<PublicYanivState, PrivateYanivState> = {
  gameId: 'yaniv',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (!me?.hand || pub.stage !== 'turn') return null;
    // A matching card from the stock may be slammed on: always worth it.
    if (me.slamCard && pub.slam?.by === id)
      return { action: { type: 'slam' }, delayMs: thinkDelay(ctx, 700, 0, 500), why: 'הדבקה' };
    if (!me.myTurn) return null;
    const hand = me.hand;
    const others = pub.seats.filter((s) => s.id !== id && !s.out);
    // "יניב!": the risk is an אסף from someone with less. Guess their hands from how
    // many cards they hold (a card is worth ~4 in a late hand, less with few cards).
    if (me.canYaniv) {
      const guess = Math.min(...others.map((s) => s.cards * (s.cards <= 2 ? 3.2 : 4)));
      const margin = ctx.level === 'shark' ? 1 : ctx.level === 'normal' ? 0 : -3;
      const brave = ctx.traits.aggression * 1.5;
      if (me.value <= 2 || me.value + margin < guess + brave || ctx.level === 'easy')
        return {
          action: { type: 'yaniv' },
          delayMs: thinkDelay(ctx, 1200, 0.4),
          why: `יניב על ${me.value}`,
        };
    }
    const top = pub.top?.cards ?? [];
    const takes: Array<{ take: 'stock' | 'first' | 'last'; card: Card | null }> = [
      { take: 'stock', card: null },
    ];
    if (top.length) {
      takes.push({ take: 'first', card: top[0] });
      if (top.length > 1) takes.push({ take: 'last', card: top[top.length - 1] });
    }
    const cands: Scored<unknown>[] = [];
    for (const g of yanivGroups(hand)) {
      const rest = hand.filter((c) => !g.includes(c));
      if (!rest.length) continue;
      for (const t of takes) {
        // Value left in hand after the turn; a known low card beats the stock's ~5.5.
        const add = t.card ? cardValue(t.card) : 5.5;
        // A taken card that pairs or runs with what is kept is worth more than its points.
        const helps =
          t.card && rest.some((c) => !isJoker(c) && rankOf(c) === rankOf(t.card!)) ? 4 : 0;
        const left = handValue(rest) + add - helps;
        cands.push({
          move: { type: 'play', cards: g, take: t.take },
          score: -left + g.length * 0.3,
        });
      }
    }
    if (!cands.length) return null;
    return decideScored(ctx, cands, 1200, 2200);
  },
};

// ---------------------------------------------------------------------------
// מלכה שחורה
// ---------------------------------------------------------------------------

export const queenBot: BotModule<PublicQueenState, PrivateQueenState> = {
  gameId: 'queen',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (!me?.hand) return null;
    if (pub.stage === 'offer' && me.mustOffer && pub.from === id) {
      const hand = me.hand.filter((c) => !(me.myOffer ?? []).includes(c));
      if (!hand.length) return null;
      const queen = hand.find(isQueen);
      // The queen goes first, usually. A careful/sharp bot sometimes hides it as the
      // second card, since people learn that the first one is the queen.
      const offered = me.myOffer?.length ?? 0;
      const hide = ctx.level !== 'easy' && offered === 0 && stable(id, pub.passes, 'hide') < 0.35;
      if (queen && !hide)
        return { action: { type: 'offer', card: queen }, delayMs: thinkDelay(ctx, 1300) };
      const count = (r: number) => me.hand!.filter((c) => rankOf(c) === r).length;
      // Otherwise the card that helps least: of the rarest rank (far from a quad).
      const card =
        [...hand]
          .filter((c) => !isQueen(c) || hand.length === 1)
          .sort((a, b) => count(rankOf(a)) - count(rankOf(b)))[0] ?? hand[0];
      return { action: { type: 'offer', card }, delayMs: thinkDelay(ctx, 1300, 0.4) };
    }
    if (pub.stage === 'take' && me.mayTake && pub.to === id) {
      const n = pub.offered;
      if (pub.forced) return { action: { type: 'take', pick: 3 }, delayMs: thinkDelay(ctx, 900) };
      // Face down, so it is a read of the passer: the first card is the queen more
      // often than not. Asking for one more is a gamble too (the third must be taken).
      const r = stable(id, pub.passes, n, 'take');
      if (n === 1)
        return r < (ctx.level === 'easy' ? 0.6 : 0.3)
          ? { action: { type: 'take', pick: 1 }, delayMs: thinkDelay(ctx, 1500, 0.6) }
          : { action: { type: 'more' }, delayMs: thinkDelay(ctx, 1500, 0.6) };
      if (n === 2)
        return r < 0.8
          ? {
              action: { type: 'take', pick: ctx.level === 'easy' ? 1 + Math.floor(r * 2.4) : 2 },
              delayMs: thinkDelay(ctx, 1500, 0.6),
            }
          : { action: { type: 'more' }, delayMs: thinkDelay(ctx, 1500, 0.6) };
      return {
        action: { type: 'take', pick: 1 + Math.floor(r * n) },
        delayMs: thinkDelay(ctx, 1200),
      };
    }
    return null;
  },
};

// ---------------------------------------------------------------------------
// צ'יט
// ---------------------------------------------------------------------------

export const cheatBot: BotModule<PublicCheatState, PrivateCheatState> = {
  gameId: 'cheat',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (!me?.hand) return null;
    const decks = pub.seats.length > CHEAT_ONE_DECK_SEATS ? 2 : 1;
    if (pub.stage !== 'turn' || !me.myTurn) return null;
    // Stage 10: only on its own turn, on the play right before it.
    const last = pub.plays[pub.plays.length - 1];
    if (pub.lastCard) {
      // A last card: calling costs nothing (wrong, and they win anyway), so call it.
      const pass = ctx.level === 'easy' && stable(id, last?.at ?? 0, 'pass') < 0.2;
      return {
        action: { type: pass ? 'pass' : 'call' },
        delayMs: thinkDelay(ctx, 1500, 0.5),
        why: pass ? 'מאמין/ה' : 'קלף אחרון: צ׳יט!',
      };
    }
    if (me.canCall && last && last.by !== id) {
      // What the bot holds of the declared rank says a lot: 4 claimed while it holds 2 = a lie.
      const held = me.hand.filter((c) => rankOf(c) === last.rank).length;
      const maxOthers = decks * 4 - held;
      const by = pub.seats.find((s) => s.id === last.by);
      let pLie = 0.3 + (last.count - 1) * 0.18 + held * 0.12;
      if (last.count > maxOthers) pLie = 1;
      if (by && by.cards <= 2) pLie += 0.15; // close to the end: more reason to lie
      pLie -= ctx.traits.caution * 0.08;
      // The pile it would take when wrong makes a call cost more.
      const threshold = 0.42 + Math.min(0.2, pub.pile * 0.01);
      const roll = stable(id, last.by, last.at, 'call');
      const want =
        pLie >= 1 ||
        (ctx.level === 'easy'
          ? roll < 0.2 + pLie * 0.3
          : ctx.level === 'normal'
            ? pLie > threshold
              ? roll < 0.9
              : roll < 0.12
            : pLie > threshold);
      if (want)
        return {
          action: { type: 'call' },
          delayMs: thinkDelay(ctx, pLie >= 1 ? 900 : 1800, 0.5),
          why: `${Math.round(Math.min(1, pLie) * 100)}% שקר`,
        };
    }
    const hand = me.hand;
    const cands: Scored<unknown>[] = [];
    for (const rank of pub.allowed) {
      const honest = hand.filter((c) => rankOf(c) === rank).slice(0, 4);
      if (honest.length)
        cands.push({ move: { type: 'play', cards: honest, rank }, score: 10 + honest.length });
    }
    // A lie: junk cards (the ranks the bot holds least of), declared as an allowed rank.
    const count = (r: number) => hand.filter((c) => rankOf(c) === r).length;
    const junk = [...hand].sort((a, b) => count(rankOf(a)) - count(rankOf(b)));
    const risk = (k: number) => 0.3 + 0.12 * (k - 1) + (hand.length <= k ? 0.3 : 0);
    for (const rank of pub.allowed)
      for (const k of [1, 2]) {
        if (junk.length < k) continue;
        const caught = risk(k) - ctx.traits.aggression * 0.08;
        cands.push({
          move: { type: 'play', cards: junk.slice(0, k), rank },
          score: k * 1.2 - caught * (pub.pile + k) * 0.5,
          why: 'בלוף',
        });
      }
    if (pub.stock > 0) cands.push({ move: { type: 'draw' }, score: -1.5 });
    if (!cands.length) return null;
    return decideScored(ctx, cands, 1300, 2000);
  },
};

// ---------------------------------------------------------------------------
// פרזידנט
// ---------------------------------------------------------------------------

/** The plain groups (no 2s/jokers) of a hand by power, lowest first. */
function plainGroups(hand: Card[]): Map<number, Card[]> {
  const by = new Map<number, Card[]>();
  for (const c of sortByPower(hand))
    if (!isCutCard(c)) by.set(power(c), [...(by.get(power(c)) ?? []), c]);
  return by;
}

export const presidentBot: BotModule<PublicPresidentState, PrivatePresidentState> = {
  gameId: 'president',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (!me) return null;
    if (pub.stage === 'exchange' && me.swap && me.swap.step !== 'done') {
      const sw = me.swap;
      if (sw.role === 'top') {
        if (sw.step === 'give') {
          // Give back what hurts least: the lowest plain cards.
          const cards = sortByPower(me.hand.filter((c) => !isCutCard(c))).slice(0, sw.need);
          const fill = sortByPower(me.hand).filter((c) => !cards.includes(c));
          while (cards.length < sw.need && fill.length) cards.push(fill.shift()!);
          return { action: { type: 'give', cards }, delayMs: thinkDelay(ctx, 1500) };
        }
        if (sw.mode === 'panel') {
          // Ask from the top down: joker, 2, A… A miss moves one step down; a hit asks again.
          const last = sw.ask;
          const p = !last ? 16 : last.ok ? last.power : last.power - 1;
          return {
            action: { type: 'ask', power: Math.max(4, p) },
            delayMs: thinkDelay(ctx, 900, 0.2, 800),
          };
        }
        if (sw.offer) {
          const good = power(sw.offer) >= (ctx.level === 'easy' ? 9 : 12) || sw.vetoed.length >= 4;
          return { action: { type: good ? 'accept' : 'veto' }, delayMs: thinkDelay(ctx, 1100) };
        }
        return null;
      }
      // The bottom, in the offer/veto mode: offer the weakest card not vetoed yet.
      if (sw.mode === 'veto' && !sw.offer) {
        const pool = sortByPower(me.hand.filter((c) => !sw.vetoed.includes(c)));
        if (pool.length)
          return { action: { type: 'offer', card: pool[0] }, delayMs: thinkDelay(ctx, 1300) };
      }
      return null;
    }
    if (pub.stage !== 'turn' || !me.myTurn) return null;
    const hand = me.hand;
    const groups = plainGroups(hand);
    const cuts = sortByPower(hand.filter(isCutCard));
    const cands: Scored<unknown>[] = [];
    const lead = !pub.top;
    const n = pub.top?.cards.length ?? 0;
    const few = hand.length <= 4;
    for (const [p, cards] of groups) {
      if (lead) {
        // Leading: shed the low groups whole (a pair of 4s is one turn, not two).
        // Four of a kind cuts, so the bot leads again.
        const quad = cards.length >= PRES_QUAD ? 4 : 0;
        cands.push({ move: { type: 'play', cards }, score: 20 - p + cards.length * 1.5 + quad });
      } else if (p >= pub.top!.power && cards.length >= n && readPlay(cards.slice(0, n))) {
        // Breaking a bigger group costs a little. The same value (stage 10) skips the
        // next player: a cheap play, worth a bit more.
        const same = p === pub.top!.power;
        // Completing four of one value cuts the pile: worth breaking a group for.
        const quad = same && pub.sameCount + n >= PRES_QUAD ? 8 : 0;
        cands.push({
          move: { type: 'play', cards: cards.slice(0, n) },
          score: 18 - p - (cards.length - n) * 2 + (same ? 2 : 0) + quad,
        });
      }
    }
    // A cut (2 or joker) clears the pile and leads again. Never as the last card
    // (finishing on a 2 makes you the asshole), so keep one plain card behind.
    const hasPlain = hand.some((c) => !isCutCard(c));
    if (cuts.length && (hasPlain || lead)) {
      const worth = (lead ? 2 : 8) + (few ? 6 : 0) + (pub.pileCount >= 4 ? 3 : 0);
      cands.push({ move: { type: 'play', cards: [cuts[0]] }, score: worth - (lead ? 10 : 0) });
    }
    if (!lead && me.canPass) cands.push({ move: { type: 'pass' }, score: 6 - (few ? 3 : 0) });
    // Only moves the host would take: the phone's `playable` is the truth.
    const ok = cands.filter((c) => {
      const m = c.move as { type: string; cards?: Card[] };
      return m.type === 'pass' || (m.cards ?? []).every((x) => me.playable.includes(x));
    });
    if (!ok.length)
      return me.canPass ? { action: { type: 'pass' }, delayMs: thinkDelay(ctx, 800) } : null;
    return decideScored(ctx, ok, 1200, 2000);
  },
};
