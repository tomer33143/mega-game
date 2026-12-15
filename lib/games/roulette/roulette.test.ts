import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { createEvening, gameAction, hostPickGame, startEvening, tick } from '@/lib/evening';
import { playEvening, refresh, seeded } from '@/lib/evening/simulate';
import { betReturn, covered, pocketColor, WHEEL_ORDER } from './table';
import { rouletteModule, RouletteState, startRoulette } from './module';

const T0 = 1_700_000_000_000;
const ALL = () => true;

const EVERY_BET = [
  ...Array.from({ length: 37 }, (_, n) => `n:${n}`),
  'sp:1-2',
  'sp:2-3',
  'sp:17-20',
  'sp:33-36',
  'co:1',
  'co:32',
  'dz:1',
  'dz:3',
  'col:1',
  'col:3',
  'red',
  'black',
  'even',
  'odd',
  'low',
  'high',
];

describe('roulette table', () => {
  it('the wheel has 37 pockets; 18 red, 18 black, one zero', () => {
    expect(new Set(WHEEL_ORDER).size).toBe(37);
    const colors = WHEEL_ORDER.map(pocketColor);
    expect(colors.filter((c) => c === 'red')).toHaveLength(18);
    expect(colors.filter((c) => c === 'green')).toHaveLength(1);
  });

  it('pays 35 / 17 / 8 / 2 / 1 to one, and every bet returns exactly 36/37 (edge 2.7%)', () => {
    expect(betReturn('n:17', 10, 17)).toBe(360);
    expect(betReturn('sp:17-20', 10, 20)).toBe(180);
    expect(betReturn('co:17', 10, 21)).toBe(90);
    expect(betReturn('dz:2', 10, 13)).toBe(30);
    expect(betReturn('col:1', 10, 34)).toBe(30);
    expect(betReturn('red', 10, 1)).toBe(20);
    expect(betReturn('red', 10, 0)).toBe(0);
    for (const key of EVERY_BET) {
      let back = 0;
      for (let r = 0; r <= 36; r++) back += betReturn(key, 37, r);
      expect(back / 37, key).toBe(36);
    }
  });

  it('rejects impossible bets', () => {
    for (const bad of [
      'sp:3-4',
      'sp:1-3',
      'sp:0-1',
      'co:3',
      'co:33',
      'n:37',
      'dz:4',
      'x',
      'n:-1',
      'n:1.5',
    ])
      expect(covered(bad), bad).toBeNull();
  });

  it('100,000 crypto-style draws of a mixed table keep the edge near 2.7%', () => {
    const rng = seeded(21);
    let staked = 0;
    let back = 0;
    for (let i = 0; i < 100_000; i++) {
      const r = Math.floor(rng() * 37);
      const key = EVERY_BET[i % EVERY_BET.length];
      staked += 10;
      back += betReturn(key, 10, r);
    }
    const edge = 1 - back / staked;
    expect(edge).toBeGreaterThan(0.005);
    expect(edge).toBeLessThan(0.05);
  });
});

describe('roulette rounds', () => {
  const wallets = { a: 1000, b: 100 };
  const ctx = (now: number) => ({ now, rng: seeded(3), isConnected: ALL, wallets });

  it('several bets a round, capped on the sum; clear and repeat', () => {
    let s = startRoulette(['a', 'b'], T0, wallets);
    s = rouletteModule.onAction(s, 'a', { type: 'place', key: 'red', amount: 100 }, ctx(T0));
    s = rouletteModule.onAction(s, 'a', { type: 'place', key: 'n:7', amount: 100 }, ctx(T0));
    s = rouletteModule.onAction(s, 'a', { type: 'place', key: 'n:7', amount: 100 }, ctx(T0));
    expect(s.bets.a).toEqual({ red: 100, 'n:7': 200 });
    // Cap 30% of 1,000 = 300.
    expect(() =>
      rouletteModule.onAction(s, 'a', { type: 'place', key: 'odd', amount: 10 }, ctx(T0)),
    ).toThrow();
    expect(() =>
      rouletteModule.onAction(s, 'a', { type: 'place', key: 'odd', amount: 30 }, ctx(T0)),
    ).toThrow(); // not a chip
    expect(() =>
      rouletteModule.onAction(s, 'a', { type: 'place', key: 'sp:3-4', amount: 10 }, ctx(T0)),
    ).toThrow();
    s = rouletteModule.onAction(s, 'a', { type: 'remove', key: 'red' }, ctx(T0));
    expect(s.bets.a).toEqual({ 'n:7': 200 });
    s = rouletteModule.onAction(s, 'a', { type: 'clear' }, ctx(T0));
    expect(s.bets.a).toBeUndefined();
    expect(() => rouletteModule.onAction(s, 'a', { type: 'repeat' }, ctx(T0))).toThrow();
  });

  it('locks into escrow at the spin, pays at the result, and "repeat" brings last round back', () => {
    let s = startRoulette(['a', 'b'], T0, wallets);
    s = rouletteModule.onAction(s, 'a', { type: 'place', key: 'dz:1', amount: 50 }, ctx(T0));
    s = rouletteModule.onAction(s, 'b', { type: 'place', key: 'n:0', amount: 10 }, ctx(T0));
    s = rouletteModule.onAction(s, 'a', { type: 'done' }, ctx(T0 + 1));
    s = rouletteModule.onAction(s, 'b', { type: 'done' }, ctx(T0 + 2));
    expect(s.stage).toBe('spinning'); // everyone is done
    expect(s.effects?.map((e) => [e.op, e.playerId, e.amount])).toEqual([
      ['bet', 'a', 50],
      ['bet', 'b', 10],
    ]);
    // The number is not drawn yet, and never public while spinning.
    expect(s.result).toBeNull();
    expect(rouletteModule.publicView(s, T0 + 3).result).toBeNull();
    s = rouletteModule.onTick({ ...s, effects: [] }, ctx(s.stageEndsAt));
    expect(s.stage).toBe('result');
    const r = s.result!;
    const settles = Object.fromEntries(s.effects!.map((e) => [e.playerId, e.amount]));
    expect(settles.a).toBe(betReturn('dz:1', 50, r));
    expect(settles.b).toBe(betReturn('n:0', 10, r));
    expect(rouletteModule.publicView(s, s.stageStartedAt).result).toBe(r);
    s = rouletteModule.onTick({ ...s, effects: [] }, ctx(s.stageEndsAt));
    expect(s.round).toBe(2);
    s = rouletteModule.onAction(s, 'a', { type: 'repeat' }, ctx(s.stageStartedAt));
    expect(s.bets.a).toEqual({ 'dz:1': 50 });
  });
});

describe('roulette in the evening', () => {
  it('a TV refresh mid-round keeps the board and the escrow, and the evening balances', () => {
    const rng = seeded(8);
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, rng, {
      chooser: 'host',
      gamePool: ['roulette', 'coin_flip'],
    });
    s = hostPickGame(s, 'roulette', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    const now = s.phaseEndsAt ?? T0 + 5000;
    s = gameAction(s, 'a', { type: 'place', key: 'red', amount: 100 }, now, rng);
    s = gameAction(s, 'b', { type: 'place', key: 'n:17', amount: 25 }, now, rng);
    s = refresh(s);
    expect((s.game as RouletteState).bets.a).toEqual({ red: 100 });
    // Spin starts at the deadline; a refresh while it spins keeps the locked bets.
    let t = now;
    while ((s.game as RouletteState).stage === 'betting') {
      t += 1000;
      s = tick(s, t, { rng, isConnected: (id) => id !== 'a' }); // a disconnected: bet still stands
    }
    expect(s.economy.wallets.a).toBe(900);
    s = refresh(s);
    while (s.phase === 'playing' && (s.game as RouletteState).round === 1) {
      t += 1000;
      s = tick(s, t, { rng, isConnected: ALL });
    }
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('full evenings with roulette stay balanced', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { final } = playEvening(['a', 'b', 'c', 'd', 'e'], 3, seed, {
        config: { chooser: 'host', gamePool: ['roulette', 'crash', 'trivia'] },
        vote: (_, s) => (s.gameNumber === 2 ? 'crash' : 'roulette'),
        refreshEveryStep: seed % 2 === 0,
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
    }
  });
});
