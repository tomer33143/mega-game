import { describe, expect, it } from 'vitest';
import { HILO_BUY_IN_FLOOR, HILO_CARDS } from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { hostEndGameNow, type EveningState } from '@/lib/evening';
import { ids, playEvening, seeded } from '@/lib/evening/simulate';
import { hiloOdds } from './bot';
import { hiloLimits, hiloModule as mod, type HiloState } from './module';

const T0 = 1_700_000_000_000;
const ctx = (now: number, extra = {}) => ({
  now,
  rng: seeded(1),
  isConnected: () => true,
  wallets: { a: 250, b: 250 },
  winRoom: { a: 1000, b: 1000 },
  ...extra,
});
const act = (s: HiloState, id: string, action: unknown, extra = {}) =>
  mod.onAction(s, id, action, ctx(s.stageStartedAt + 100, extra));
const wait = (s: HiloState, extra = {}) => mod.onTick(s, ctx(s.stageEndsAt, extra));

/** A game where these cards come, with both players in. */
function table(cards: string[], buy: Record<string, number> = { a: 100, b: 50 }) {
  let s = mod.start({
    playerIds: ['a', 'b'],
    now: T0,
    rng: seeded(3),
    finalGame: false,
    wallets: { a: 250, b: 250 },
  });
  s = { ...s, cards };
  for (const [id, amount] of Object.entries(buy)) s = act(s, id, { type: 'buy', amount });
  return s;
}
const CARDS = ['7s', '9d', '9h', '2c', 'As', 'Kd', '5h'];

describe('higher or lower', () => {
  it('one stay at the table: chips in once, and only up to the limit', () => {
    let s = table(CARDS, { a: 100 });
    expect(s.stage).toBe('buyin');
    expect(() => act(s, 'a', { type: 'buy', amount: 10 })).toThrow('ALREADY_BET');
    expect(() => act(s, 'b', { type: 'buy', amount: 126 })).toThrow('ABOVE_CAP');
    s = act(s, 'b', { type: 'buy', amount: 125 });
    // Everyone is in: no waiting for the clock.
    expect(s.stage).toBe('deal');
    expect(() => act(s, 'a', { type: 'buy', amount: 10 })).toThrow('WRONG_STEP');
    expect(hiloLimits(1000)).toEqual({ min: 10, max: 500 });
    expect(hiloLimits(120).max).toBe(HILO_BUY_IN_FLOOR);
    expect(hiloLimits(6)).toEqual({ min: 6, max: 6 });
  });

  it('right doubles, wrong loses, the same card loses for everyone', () => {
    let s = wait(table(CARDS));
    expect(s.stage).toBe('guess');
    s = act(s, 'a', { type: 'guess', dir: 'up', amount: 60 });
    s = act(s, 'b', { type: 'guess', dir: 'down', amount: 20 });
    expect(s.stage).toBe('lock');
    s = wait(s);
    expect(s.stage).toBe('reveal');
    expect(s.seats.a).toMatchObject({ chips: 160, strikes: 0, out: null });
    expect(s.seats.b).toMatchObject({ chips: 30, strikes: 1, out: null });
    // Nine and nine again.
    s = wait(s);
    s = act(s, 'a', { type: 'guess', dir: 'up', amount: 10 });
    s = act(s, 'b', { type: 'guess', dir: 'down', amount: 0 });
    s = wait(s);
    expect(s.seats.a).toMatchObject({ chips: 150, strikes: 1 });
    // Nothing on it, and still the second strike: out, and the chips are safe.
    expect(s.seats.b).toMatchObject({ chips: 30, strikes: 2, out: 'strikes' });
    s = wait(s);
    expect(() => act(s, 'b', { type: 'guess', dir: 'up', amount: 5 })).toThrow('NOT_PLAYING');
    expect(() => act(s, 'a', { type: 'guess', dir: 'up', amount: 151 })).toThrow(
      'INSUFFICIENT_FUNDS',
    );
    // Only the one who still plays is waited for.
    s = act(s, 'a', { type: 'guess', dir: 'down', amount: 150 });
    expect(s.stage).toBe('lock');
    s = wait(s);
    expect(s.seats.a.chips).toBe(300);
  });

  it('plays all six cards, then pays everyone once', () => {
    let s = wait(table(CARDS));
    const dirs = ['up', 'up', 'down', 'up', 'down', 'down'];
    for (const dir of dirs) {
      s = act(s, 'a', { type: 'guess', dir, amount: 0 });
      s = act(s, 'b', { type: 'guess', dir, amount: 10 });
      s = wait(wait(s));
    }
    expect(s.stage).toBe('over');
    expect(s.open).toBe(HILO_CARDS);
    expect(s.effects!.filter((e) => e.op === 'settle')).toEqual([
      expect.objectContaining({ playerId: 'a', amount: 100 }),
      expect.objectContaining({ playerId: 'b', amount: 50 + 50 - 10 }),
    ]);
  });

  it('ends early when nobody can guess any more', () => {
    let s = wait(table(CARDS, { a: 100, b: 50 }));
    s = act(s, 'a', { type: 'guess', dir: 'down', amount: 100 });
    s = act(s, 'b', { type: 'guess', dir: 'down', amount: 50 });
    s = wait(s);
    expect(s.seats.a.out).toBe('broke');
    expect(wait(s).stage).toBe('over');
  });

  it('no answer is a strike, a phone that fell asleep is not', () => {
    let s = wait(table(CARDS));
    const isConnected = (id: string) => id !== 'b';
    s = wait(wait(s, { isConnected }), { isConnected });
    expect(s.results!.a).toMatchObject({ dir: null, right: false, bet: 0 });
    expect(s.seats.a.strikes).toBe(1);
    expect(s.seats.b.strikes).toBe(0);
  });

  it('stops at the win cap with the chips safe', () => {
    let s = mod.start({
      playerIds: ['a'],
      now: T0,
      rng: seeded(3),
      finalGame: false,
      wallets: { a: 250 },
    });
    s = { ...s, cards: ['2s', '9d', 'Ah', '2c', 'As', 'Kd', '5h'] };
    s = act(s, 'a', { type: 'buy', amount: 100 }, { winRoom: { a: 50 } });
    s = act(wait(s), 'a', { type: 'guess', dir: 'up', amount: 100 });
    s = wait(s);
    expect(s.seats.a).toMatchObject({ chips: 150, out: 'cap' });
    expect(wait(s).stage).toBe('over');
  });

  it('a closed card never leaves the TV', () => {
    let s = table(CARDS);
    for (let i = 0; i < 40 && !s.done; i++) {
      const pub = mod.publicView(s, s.stageStartedAt);
      const text = JSON.stringify([pub, mod.privateView(s, 'a', s.stageStartedAt)]);
      const known = s.stage === 'deal' ? 1 : s.open;
      s.cards.slice(known).forEach((c) => expect(text).not.toContain(`"${c}"`));
      // What the others chose is a secret until everyone is locked.
      if (s.stage === 'guess' && !s.seats.b.out) {
        s = act(s, 'a', { type: 'guess', dir: 'up', amount: 7 });
        expect(mod.publicView(s, 0).guesses).toBeNull();
        expect(mod.publicView(s, 0).ready).toEqual(['a']);
      }
      s = wait(s);
    }
    expect(s.done).toBe(true);
  });

  it('counts the deck: an ace can only go down', () => {
    expect(hiloOdds(['As']).up).toBe(0);
    const o = hiloOdds(['8s']);
    expect(o.up).toBeCloseTo(24 / 51);
    expect(o.down).toBeCloseTo(24 / 51);
  });

  it('whole evenings stay balanced; ending now pays the chips as they are', () => {
    let ended = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { final } = playEvening(ids(6), 2, seed, {
        config: { gamePool: ['hilo'], chooser: 'host' },
        connected: (id, s) => !(id === 'p2' && s.gameNumber === 2),
        refreshEveryStep: true,
        onStep: (s: EveningState, now) => {
          const g = s.game as unknown as HiloState | null;
          if (seed % 3 || s.phase !== 'playing' || g?.stage !== 'guess' || g.open < 3) return s;
          const chips = Object.fromEntries(Object.entries(g.seats).map(([id, x]) => [id, x.chips]));
          const next = hostEndGameNow(s, now);
          for (const [id, n] of Object.entries(chips)) expect(next.lastResult!.payouts[id]).toBe(n);
          ended++;
          return next;
        },
      });
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(
        Object.values(final.economy.escrow)
          .flatMap(Object.values)
          .every((v) => !v),
      ).toBe(true);
    }
    expect(ended).toBeGreaterThan(2);
  });

  it('taking out somebody who only watches does not end it for the one who plays', () => {
    let s = mod.start({
      playerIds: ['a', 'b'],
      now: T0,
      rng: seeded(3),
      finalGame: false,
      wallets: { a: 250, b: 250 },
    });
    s = act(act(s, 'a', { type: 'skip' }), 'b', { type: 'buy', amount: 50 });
    expect(s.stage).toBe('deal');
    s = mod.leave!(s, 'a', ctx(T0));
    expect(s.done).toBe(false);
  });
});
