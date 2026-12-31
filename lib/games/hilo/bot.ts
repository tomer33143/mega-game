import type { BotModule } from '@/lib/bots/brain';
import { between, thinkDelay } from '@/lib/bots/select';
import type { HiloDir, PrivateHiloState, PublicHiloState } from '@/lib/protocol/hilo';
import { rankValue } from '../poker/cards';

/** How likely the next card is higher and lower, by the cards everyone can see. */
export function hiloOdds(open: ReadonlyArray<string>): { up: number; down: number } {
  const top = rankValue(open[open.length - 1]);
  let up = 0;
  let down = 0;
  for (let v = 2; v <= 14; v++) {
    const left = 4 - open.filter((c) => rankValue(c) === v).length;
    if (v > top) up += left;
    else if (v < top) down += left;
  }
  const all = 52 - open.length;
  return { up: up / all, down: down / all };
}

const round10 = (n: number) => Math.round(n / 10) * 10;

/**
 * Counts what is left in the deck. The shark bets by how sure it is; the easy one goes by a
 * feeling, and sometimes against the odds. Never everything on one card, except on an ace or
 * a two.
 */
export const hiloBot: BotModule<PublicHiloState, PrivateHiloState> = {
  gameId: 'hilo',
  decide(ctx, view, id) {
    const { pub, me } = view;
    const { rng, level, traits } = ctx;
    if (pub.stage === 'buyin') {
      if (!me || me.max <= 0 || pub.seats[id] || pub.skipped.includes(id)) return null;
      const share = Math.min(1, Math.max(0.3, 0.7 + traits.aggression * 0.3));
      const amount = Math.max(me.min, Math.min(me.max, round10(me.max * share)));
      return {
        action: { type: 'buy', amount },
        delayMs: thinkDelay(ctx, 2500, 0.4, 1500),
        why: `נכנס עם ${amount}`,
      };
    }
    const seat = pub.seats[id];
    if (pub.stage !== 'guess' || !seat || seat.out || pub.ready.includes(id)) return null;
    const odds = hiloOdds(pub.cards.filter((c): c is string => !!c));
    let dir: HiloDir = odds.up >= odds.down ? 'up' : 'down';
    if (level === 'easy' && rng() < 0.2) dir = dir === 'up' ? 'down' : 'up';
    const p = odds[dir];
    const sure = Math.max(0, (p - 0.5) * 2);
    const base =
      level === 'shark' ? sure : level === 'normal' ? sure * between(rng, 0.6, 1.2) : rng() * 0.7;
    const share = Math.min(p > 0.9 ? 1 : 0.75, base * (1 + traits.aggression * 0.25));
    const amount = Math.min(seat.chips, Math.max(0, round10(seat.chips * share)));
    return {
      action: { type: 'guess', open: pub.open, dir, amount },
      delayMs: thinkDelay(ctx, 2600, 0.5, 2500),
      why: `${dir === 'up' ? 'גבוה' : 'נמוך'} ${Math.round(p * 100)}%, ${amount}`,
    };
  },
};
