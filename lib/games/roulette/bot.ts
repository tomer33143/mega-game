import type { BotModule } from '@/lib/bots/brain';
import { houseBetSize, stable } from '@/lib/bots/casino';
import { thinkDelay } from '@/lib/bots/select';
import { ROULETTE_CHIPS } from '@/lib/economy/config';
import type { PrivateRouletteState, PublicRouletteState } from '@/lib/protocol/roulette';
import { covered, pocketColor } from './table';

/**
 * Roulette has no skill: every bet returns 36/37. So the bot's aim is to feel
 * like a person at the table. A careful one plays red/black, even/odd, small and
 * steady; a bold one plays single numbers and corners, bigger. Every bot has a
 * lucky number it keeps coming back to (one line, and a character to tease).
 */
const OUTSIDE = [
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
  'dz:1',
  'dz:2',
  'dz:3',
  'col:1',
  'col:2',
  'col:3',
];

function boldKeys(lucky: number): string[] {
  const n = Math.max(1, Math.min(36, lucky || 17));
  const keys = [`n:${lucky}`];
  const corner = n % 3 === 0 ? n - 1 : n;
  if (corner <= 32 && covered(`co:${corner}`)) keys.push(`co:${corner}`);
  if (n <= 33 && covered(`sp:${n}-${n + 3}`)) keys.push(`sp:${n}-${n + 3}`);
  if (n % 3 !== 0 && covered(`sp:${n}-${n + 1}`)) keys.push(`sp:${n}-${n + 1}`);
  keys.push(pocketColor(n) === 'red' ? 'red' : 'black');
  return keys.filter((k) => covered(k));
}

export const rouletteBot: BotModule<PublicRouletteState, PrivateRouletteState> = {
  gameId: 'roulette',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (!me || pub.stage !== 'betting' || me.done || !pub.eligible.includes(id)) return null;
    const room = Math.min(me.max, me.wallet);
    // The round's budget, the same on every call of this round.
    const r = stable(id, pub.round, 'budget');
    const budget = houseBetSize({ ...ctx, rng: () => r }, me.min, me.max, me.wallet);
    if (budget === null || room < me.min)
      return { action: { type: 'done' }, delayMs: thinkDelay(ctx, 1500) };
    // Same as last round, now and then (people love the "repeat" button).
    const lastSum = Object.values(me.last).reduce((a, b) => a + b, 0);
    if (
      me.total === 0 &&
      lastSum >= me.min &&
      lastSum <= room &&
      stable(id, pub.round, 'rep') < 0.25
    )
      return { action: { type: 'repeat' }, delayMs: thinkDelay(ctx, 1500) };
    if (me.total >= budget) return { action: { type: 'done' }, delayMs: thinkDelay(ctx, 1200) };
    const chip = [...ROULETTE_CHIPS]
      .reverse()
      .find((c) => me.total + c <= Math.min(room, budget + 50) && me.total + c >= me.min);
    if (!chip) return { action: { type: 'done' }, delayMs: thinkDelay(ctx, 1200) };
    const bold = ctx.traits.aggression - ctx.traits.caution * 0.5 > 0;
    const pool = bold ? boldKeys(ctx.traits.lucky) : OUTSIDE;
    const favorite =
      stable(id, 'fav') < 0.5 ? pool[0] : pool[Math.floor(stable(id, 'fav2') * pool.length)];
    const key = ctx.rng() < 0.6 ? favorite : pool[Math.floor(ctx.rng() * pool.length)];
    return {
      action: { type: 'place', key, amount: chip },
      delayMs: thinkDelay(ctx, 900, 0.3, 1200),
      why: bold ? `מספר המזל ${ctx.traits.lucky}` : 'בטוח: מחוץ ללוח',
    };
  },
};
