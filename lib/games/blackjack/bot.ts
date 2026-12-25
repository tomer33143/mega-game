import type { BotContext, BotModule, BotView } from '@/lib/bots/brain';
import { thinkDelay } from '@/lib/bots/select';
import type { PrivateBlackjackState, PublicBlackjackState } from '@/lib/protocol/blackjack';
import { cardPoints, handTotal } from './rules';
import { houseBetSize } from '@/lib/bots/casino';

/**
 * Basic strategy (6 decks, dealer stands on soft 17, double after split, no
 * surrender), as the usual charts print it. Rows: the player's hand; columns:
 * the dealer's up card 2,3,4,5,6,7,8,9,10,A. H hit, S stand, D double (else
 * hit), Ds double (else stand), P split. No card counting, ever: the house edge
 * the economy is built on stays.
 */
const DEALER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
export const HARD: Record<number, string> = {
  8: 'H H H H H H H H H H',
  9: 'H D D D D H H H H H',
  10: 'D D D D D D D D H H',
  11: 'D D D D D D D D D H',
  12: 'H H S S S H H H H H',
  13: 'S S S S S H H H H H',
  14: 'S S S S S H H H H H',
  15: 'S S S S S H H H H H',
  16: 'S S S S S H H H H H',
  17: 'S S S S S S S S S S',
};
export const SOFT: Record<number, string> = {
  13: 'H H H D D H H H H H',
  14: 'H H H D D H H H H H',
  15: 'H H D D D H H H H H',
  16: 'H H D D D H H H H H',
  17: 'H D D D D H H H H H',
  18: 'Ds Ds Ds Ds Ds S S H H H',
  19: 'S S S S Ds S S S S S',
  20: 'S S S S S S S S S S',
};
/** Pairs by card points (11 = aces). Y split, N do not (fall back to the totals). */
export const PAIRS: Record<number, string> = {
  2: 'Y Y Y Y Y Y N N N N',
  3: 'Y Y Y Y Y Y N N N N',
  4: 'N N N Y Y N N N N N',
  5: 'N N N N N N N N N N',
  6: 'Y Y Y Y Y N N N N N',
  7: 'Y Y Y Y Y Y N N N N',
  8: 'Y Y Y Y Y Y Y Y Y Y',
  9: 'Y Y Y Y Y N Y Y N N',
  10: 'N N N N N N N N N N',
  11: 'Y Y Y Y Y Y Y Y Y Y',
};

const cell = (row: string, up: number) => row.split(' ')[DEALER.indexOf(up)];

export type BjMove = 'hit' | 'stand' | 'double' | 'split';

/** The chart's move for a hand (cards) against the dealer's up card points (2–11). */
export function basicStrategy(
  cards: string[],
  up: number,
  can: { double: boolean; split: boolean },
): BjMove {
  if (can.split && cards.length === 2 && cardPoints(cards[0]) === cardPoints(cards[1])) {
    if (cell(PAIRS[cardPoints(cards[0])], up) === 'Y') return 'split';
  }
  const { total, soft } = handTotal(cards);
  let code: string;
  if (soft && total >= 13 && total <= 20) code = cell(SOFT[total], up);
  else if (soft && total >= 21) code = 'S';
  else code = cell(HARD[Math.max(8, Math.min(17, total))], up);
  if (code === 'D') return can.double ? 'double' : 'hit';
  if (code === 'Ds') return can.double ? 'double' : 'stand';
  return code === 'S' ? 'stand' : 'hit';
}

export const blackjackBot: BotModule<PublicBlackjackState, PrivateBlackjackState> = {
  gameId: 'blackjack',
  decide(ctx: BotContext, view: BotView<PublicBlackjackState, PrivateBlackjackState>, id) {
    const { pub, me, wallet } = view;
    if (!me || !pub.eligible.includes(id)) return null;
    if (pub.stage === 'betting') {
      if (me.bet !== null || pub.skipped.includes(id)) return null;
      const amount = houseBetSize(ctx, me.min, me.max, view.evening.tables?.[id]?.stake ?? me.max);
      if (amount === null) return { action: { type: 'skip' }, delayMs: thinkDelay(ctx, 1500) };
      return { action: { type: 'bet', amount }, delayMs: thinkDelay(ctx, 1800, 0.5, 2500) };
    }
    if (pub.stage !== 'playing') return null;
    const seat = pub.seats[id];
    const h = seat?.hands[seat.active];
    const upCard = pub.dealer[0];
    if (!h || h.done || !upCard) return null;
    const up = cardPoints(upCard);
    const balance = view.evening.tables?.[id]?.stake ?? wallet?.balance ?? 0;
    const fresh = h.cards.length === 2 && !h.doubled;
    const splitAces = seat.hands.length > 1 && h.cards[0][0] === 'A';
    const can = {
      double: fresh && !splitAces && balance >= h.bet,
      split:
        fresh &&
        seat.hands.length === 1 &&
        cardPoints(h.cards[0]) === cardPoints(h.cards[1]) &&
        balance >= h.bet,
    };
    if (splitAces) return { action: { type: 'stand' }, delayMs: thinkDelay(ctx, 900) };
    const chart = basicStrategy(h.cards, up, can);
    let move: BjMove = chart;
    if (ctx.level === 'easy') {
      // The rough rule of the kitchen table: hit under 17.
      move = h.total < 17 ? 'hit' : 'stand';
      if (can.double && h.total === 11 && ctx.rng() < 0.5) move = 'double';
    } else if (ctx.level === 'normal' && ctx.rng() < 0.1) {
      // Off the chart now and then: the "feeling" move.
      move = h.total < 17 ? (chart === 'hit' ? 'stand' : 'hit') : chart;
      if (move === 'hit' && h.total >= 21) move = 'stand';
    }
    // A clear call is quick; a 16 against a 10 takes a breath.
    const hard = h.total >= 12 && h.total <= 16 ? 0.9 : 0.2;
    return {
      action: { type: move },
      delayMs: thinkDelay(ctx, 1000, hard, 2200),
      why: `${h.total}${h.soft ? ' רך' : ''} מול ${up}: ${chart}`,
    };
  },
};

/** Exposed for the "every cell" test. */
export const chartCells = () => {
  const out: Array<{ cards: string[]; up: number }> = [];
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'A'];
  for (const up of DEALER)
    for (let i = 0; i < ranks.length; i++)
      for (let j = i; j < ranks.length; j++)
        out.push({ cards: [`${ranks[i]}s`, `${ranks[j]}h`], up });
  return out;
};
