import type { BotModule } from '@/lib/bots/brain';
import { stable } from '@/lib/bots/casino';
import { thinkDelay } from '@/lib/bots/select';
import type { PrivateScratchState, PublicScratchState } from '@/lib/protocol/scratch';
import { cardOf, digsLeft, PALACE_DOORS, SCRATCH_CARDS } from './cards';

/** A bot in the shop never puts more than this part of its chips on one card. */
const MAX_SHARE = 0.12;

/**
 * There is nothing to be clever about: it buys a few cards it can afford (a bold one buys
 * more and dearer), scratches them, and leaves. On the mountain a careful bot takes early.
 */
export const scratchBot: BotModule<PublicScratchState, PrivateScratchState> = {
  gameId: 'scratch',
  decide(ctx, view, id) {
    const { pub, me } = view;
    const { traits, rng } = ctx;
    const mine = pub.players.find((p) => p.id === id);
    if (pub.stage !== 'open' || !mine || mine.done) return null;
    const act = (action: unknown, base = 500, why?: string) => ({
      action,
      delayMs: thinkDelay(ctx, base, 0.2, 700),
      why,
    });

    const t = me?.ticket;
    if (t && t.prize === null) {
      const waiting = t.picked.find((i) => !t.opened.includes(i));
      if (waiting !== undefined) return act({ type: 'open', no: t.no, i: waiting }, 700);
      const closed = t.tiles.map((_, i) => i).filter((i) => !t.opened.includes(i));
      if (!cardOf(t.card).choice) return act({ type: 'open', no: t.no, i: closed[0] }, 350);
      if (t.card === 'climb') {
        const steps = t.opened.length;
        const nerve = 1 + stable(id, t.no) * 3 + traits.aggression - traits.caution * 0.6;
        if (steps > 0 && steps >= nerve) return act({ type: 'take', no: t.no }, 900, 'לוקח');
        return act({ type: 'pick', no: t.no, i: steps }, 1200);
      }
      const from =
        t.card === 'palace'
          ? closed.filter((i) => Math.floor(i / PALACE_DOORS) === t.picked.length)
          : digsLeft(t) > 0
            ? closed
            : [];
      if (!from.length) return null;
      return act({ type: 'pick', no: t.no, i: from[Math.floor(rng() * from.length)] }, 800);
    }

    const balance = view.evening.wallets[id] ?? 0;
    const want = 2 + Math.floor((traits.aggression + 1) * 1.6);
    const can = SCRATCH_CARDS.filter((c) => c.price <= Math.max(10, balance * MAX_SHARE));
    if (mine.cards >= want || balance < 10) return act({ type: 'done' }, 2200, 'מספיק להיום');
    const goal = SCRATCH_CARDS.indexOf(can[Math.floor(stable(id, mine.cards) * can.length)]);
    if (mine.at === goal)
      return act({ type: 'buy', card: SCRATCH_CARDS[goal].id }, mine.ticket ? 2600 : 900);
    const [row, col] = [Math.floor(mine.at / 3), mine.at % 3];
    const dir =
      Math.floor(goal / 3) !== row
        ? Math.floor(goal / 3) > row
          ? 'down'
          : 'up'
        : goal % 3 > col
          ? 'left'
          : 'right';
    return act({ type: 'move', dir }, mine.ticket ? 2600 : 450);
  },
};
