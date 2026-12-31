import { describe, expect, it } from 'vitest';
import { SCRATCH_IDLE_SECONDS } from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { fullPool } from '@/lib/evening/full';
import { createEvening, hostEndGameNow, startFullEvening, type EveningState } from '@/lib/evening';
import { ids, playEvening, seeded } from '@/lib/evening/simulate';
import {
  cardOf,
  digsLeft,
  finishTicket,
  FRUITS,
  LEDGES,
  printTicket,
  SCRATCH_CARDS,
  type Ticket,
} from './cards';
import { scratchModule as mod, stepOn, type ScratchState } from './module';

const T0 = 1_700_000_000_000;
const ctx = (now = T0, wallets: Record<string, number> = { a: 1000, b: 1000 }) => ({
  now,
  rng: seeded(5),
  isConnected: () => true,
  wallets,
});
const open = () => mod.start({ playerIds: ['a', 'b'], now: T0, rng: seeded(1), finalGame: false });
const act = (s: ScratchState, id: string, action: unknown, c = ctx()) => ({
  ...mod.onAction(s, id, action, c),
});
const buy = (s: ScratchState, id: string, i: number) =>
  act({ ...s, at: { ...s.at, [id]: i } }, id, { type: 'buy', card: SCRATCH_CARDS[i].id });

describe('the cards', () => {
  it('give back about nine tenths of the price', () => {
    const N = 120_000;
    const rng = seeded(77);
    const report: string[] = [];
    for (const card of SCRATCH_CARDS) {
      let sum = 0;
      let any = 0;
      let top = 0;
      for (let i = 0; i < N; i++) {
        let t = printTicket(card, 1, rng);
        if (card.id === 'climb') {
          // The way to play that pays the most is still less than the price: try each stop.
          const stop = (i % LEDGES.length) + 1;
          const fall = t.tiles.findIndex((x) => x.k === 'slide');
          const held = fall < 0 || fall >= stop;
          t = { ...t, prize: held ? LEDGES[stop - 1] : 0 };
        } else t = finishTicket(t);
        sum += t.prize!;
        if (t.prize! > 0) any++;
        top = Math.max(top, t.prize!);
      }
      const back = sum / N / card.price;
      report.push(`${card.id} ${back.toFixed(3)} wins ${(any / N).toFixed(2)} top ${top}`);
      expect(back, card.id).toBeGreaterThan(0.8);
      expect(back, card.id).toBeLessThan(0.99);
      expect(top, card.id).toBeGreaterThanOrEqual(card.top);
    }
    if (process.env.TUNING_REPORT) console.log(report.join('\n'));
  });

  it('the dearer the card, the bigger its prize', () => {
    for (let i = 1; i < SCRATCH_CARDS.length; i++) {
      expect(SCRATCH_CARDS[i].price).toBeGreaterThan(SCRATCH_CARDS[i - 1].price);
      expect(SCRATCH_CARDS[i].top).toBeGreaterThan(SCRATCH_CARDS[i - 1].top);
    }
  });

  it('fruit: at most one winning three', () => {
    const rng = seeded(9);
    for (let i = 0; i < 3000; i++) {
      const t = finishTicket(printTicket(cardOf('fruit'), 1, rng));
      const count = FRUITS.map((_, f) => t.tiles.filter((x) => x.v === f).length);
      expect(t.tiles).toHaveLength(9);
      const threes = count.filter((n) => n >= 3);
      expect(threes.length).toBe(t.prize ? 1 : 0);
      expect(Math.max(...count)).toBeLessThanOrEqual(3);
    }
  });

  it('island: five digs, and the compass gives one more', () => {
    const base = printTicket(cardOf('island'), 1, seeded(4));
    const compass = base.tiles.findIndex((x) => x.k === 'compass');
    const others = base.tiles.map((_, i) => i).filter((i) => i !== compass);
    const plain = { ...base, picked: others.slice(0, 5), opened: others.slice(0, 5) };
    expect(cardOf('island').complete(plain)).toBe(true);
    const lucky = { ...base, picked: [compass, ...others.slice(0, 4)] };
    expect(digsLeft(lucky)).toBe(1);
  });

  it('a card left in the hand is finished for its owner', () => {
    const rng = seeded(21);
    for (const card of SCRATCH_CARDS)
      for (let i = 0; i < 200; i++) {
        const t = finishTicket(printTicket(card, 1, rng));
        expect(t.prize).toBeGreaterThanOrEqual(0);
        if (card.id === 'climb') expect(t.prize).toBe(card.price);
        else expect(card.complete(t)).toBe(true);
      }
  });
});

describe('the shop', () => {
  it('four arrows on two rows of three, the first card on the right', () => {
    expect(stepOn(0, 'left')).toBe(1);
    expect(stepOn(0, 'right')).toBe(0);
    expect(stepOn(1, 'right')).toBe(0);
    expect(stepOn(2, 'left')).toBe(2);
    expect(stepOn(2, 'down')).toBe(5);
    expect(stepOn(5, 'down')).toBe(5);
    expect(stepOn(5, 'up')).toBe(2);
    expect(() => stepOn(0, 'jump')).toThrow('BAD_ACTION');
  });

  it('the price on the button is the price paid', () => {
    const s = act(open(), 'a', { type: 'move', dir: 'left' });
    expect(s.at.a).toBe(1);
    expect(() => act(s, 'a', { type: 'buy', card: 'fruit' })).toThrow('WRONG_STEP');
    const poor = ctx(T0, { a: 20, b: 0 });
    expect(() => act(s, 'a', { type: 'buy', card: 'dice' }, poor)).toThrow('INSUFFICIENT_FUNDS');
    const bought = act(s, 'a', { type: 'buy', card: 'dice' });
    expect(bought.effects).toEqual([
      expect.objectContaining({ op: 'bet', playerId: 'a', amount: 25 }),
    ]);
    // One card at a time.
    expect(() => act(bought, 'a', { type: 'buy', card: 'dice' })).toThrow('WRONG_STEP');
    expect(() => act(bought, 'a', { type: 'move', dir: 'up' })).toThrow('WRONG_STEP');
    expect(() => act(bought, 'a', { type: 'done' })).toThrow('WRONG_STEP');
  });

  it('pays only when all of it is scratched, and says nothing before', () => {
    let s: ScratchState = { ...buy(open(), 'a', 0), effects: [] };
    const no = s.tickets.a.no;
    for (let i = 0; i < 9; i++) {
      expect(s.effects).toEqual([]);
      const pub = mod.publicView(s, T0).players[0].ticket!;
      expect(pub.tiles.filter(Boolean)).toHaveLength(i);
      expect(pub.prize).toBeNull();
      s = act(s, 'a', { type: 'open', no, i });
    }
    expect(s.effects).toEqual([
      expect.objectContaining({ op: 'settle', playerId: 'a', amount: s.tickets.a.prize }),
    ]);
    expect(s.wins).toHaveLength(1);
    expect(s.wins[0].prize).toBe(s.tickets.a.prize);
  });

  it('where one chooses, the phone does not know either', () => {
    let s = buy(open(), 'a', 2);
    const { no } = s.tickets.a;
    const seen = () => mod.privateView(s, 'a', T0)!.ticket!;
    expect(seen().tiles.every((x) => x === null)).toBe(true);
    expect(() => act(s, 'a', { type: 'open', no, i: 3 })).toThrow('WRONG_STEP');
    s = act(s, 'a', { type: 'pick', no, i: 3 });
    expect(seen().tiles.filter(Boolean)).toHaveLength(1);
    // Chosen but not scratched: not on the TV yet.
    expect(mod.publicView(s, T0).players[0].ticket!.tiles.every((x) => x === null)).toBe(true);
    s = act(s, 'a', { type: 'open', no, i: 3 });
    expect(mod.publicView(s, T0).players[0].ticket!.tiles[3]).not.toBeNull();
    expect(() => act(s, 'a', { type: 'take', no })).toThrow('WRONG_STEP');
  });

  it('climb: take the chips, or fall with everything', () => {
    let s = buy(open(), 'a', 3);
    const t: Ticket = {
      ...s.tickets.a,
      tiles: [
        { k: 'ledge', v: 110 },
        { k: 'ledge', v: 160 },
        ...Array(4).fill({ k: 'slide', v: 0 }),
      ],
    };
    s = { ...s, tickets: { a: t } };
    const step = (x: ScratchState, i: number) =>
      act(act(x, 'a', { type: 'pick', no: t.no, i }), 'a', { type: 'open', no: t.no, i });
    expect(() => act(s, 'a', { type: 'take', no: t.no })).toThrow('WRONG_STEP');
    expect(() => step(s, 1)).toThrow('WRONG_STEP');
    const two = step(step(s, 0), 1);
    expect(act(two, 'a', { type: 'take', no: t.no }).tickets.a.prize).toBe(160);
    expect(step(two, 2).tickets.a.prize).toBe(0);
  });

  it('palace: one door on each floor, from the ground up', () => {
    let s = buy(open(), 'a', 5);
    const { no } = s.tickets.a;
    const step = (i: number) =>
      act(act(s, 'a', { type: 'pick', no, i }), 'a', { type: 'open', no, i });
    expect(() => step(4)).toThrow('WRONG_STEP');
    s = step(1);
    expect(() => step(2)).toThrow('WRONG_STEP');
    s = step(3);
    s = step(8);
    expect(s.tickets.a.prize).not.toBeNull();
  });

  it('a chosen place opens by itself when the phone falls silent', () => {
    let s = buy(open(), 'a', 3);
    s = act(s, 'a', { type: 'pick', no: s.tickets.a.no, i: 0 });
    const at = mod.nextDeadline(s)!;
    expect(at).toBeLessThan(s.closesAt);
    s = mod.onTick(s, ctx(at));
    expect(s.tickets.a.opened).toEqual([0]);
  });

  it('closes when everyone is done, and by itself when nobody is there', () => {
    let s = act(open(), 'a', { type: 'done' });
    expect(mod.onTick(s, ctx()).done).toBe(false);
    s = act(s, 'b', { type: 'done' });
    s = mod.onTick(mod.onTick(s, ctx()), ctx());
    expect(s.done).toBe(true);

    let idle = buy(open(), 'a', 1);
    idle = mod.onTick({ ...idle, effects: [] }, ctx(T0 + SCRATCH_IDLE_SECONDS * 1000 + 1));
    expect(idle.stage).toBe('closing');
    expect(idle.tickets.a.prize).not.toBeNull();
    expect(idle.effects).toHaveLength(1);
    expect(mod.onTick({ ...idle, effects: [] }, ctx(idle.closesAt)).done).toBe(true);
  });

  it('whole evenings stay balanced, also when closed in the middle of a card', () => {
    let ended = 0;
    let steps = 0;
    for (let seed = 1; seed <= 10; seed++)
      expect(
        checkBalance(
          playEvening(ids(5), 1, seed, {
            config: { gamePool: ['scratch'], chooser: 'host' },
            refreshEveryStep: true,
            onStep: (s: EveningState, now) => {
              const g = s.game as unknown as ScratchState | null;
              if (s.phase !== 'playing' || seed % 2 || g?.kind !== 'scratch') return s;
              const busy = Object.values(g.tickets).some((t) => t.prize === null);
              if (!busy || ++steps % 25) return s;
              ended++;
              return hostEndGameNow(s, now);
            },
          }).final.economy,
        ).ok,
      ).toBe(true);
    expect(ended).toBeGreaterThan(1);
  });

  it('is never a card of a full evening', () => {
    const s = startFullEvening(createEvening(), ids(4), T0, seeded(2), {
      minutes: 60,
      bots: false,
    });
    const pool = fullPool(s, T0, () => true, false);
    expect(pool).toContain('hilo');
    expect(pool).not.toContain('scratch');
  });
});
