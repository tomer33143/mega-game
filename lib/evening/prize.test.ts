import { describe, expect, it } from 'vitest';
import { gameLength, GAME_MINUTES, potPerPlayer } from '@/lib/economy';
import { GAME_CATALOG } from './games';
import { gamePot, momentBonuses, splitByPlace } from './prize';
import { canStake, isCapped, moveTable, openTableWallet, winRoom } from './tableWallet';
import { scaledWheelPrizes, wheelExpectedValue } from './wheel';
import { seededRng } from '@/lib/random';

const split = (scores: number[], total: number) =>
  Object.values(splitByPlace(Object.fromEntries(scores.map((s, i) => [`p${i}`, s])), total));

describe('the pot (stage 20)', () => {
  it('goes by the length of the game', () => {
    expect([1, 4, 5, 10, 11, 20].map(gameLength)).toEqual([
      'short',
      'short',
      'medium',
      'medium',
      'long',
      'long',
    ]);
    expect([4, 7, 15].map(potPerPlayer)).toEqual([100, 200, 300]);
    expect(gamePot('trivia', 4)).toBe(800);
  });
  it('every game people can play has an estimate', () => {
    for (const g of Object.values(GAME_CATALOG))
      if (g.available) expect(GAME_MINUTES[g.id], g.id).toBeGreaterThan(0);
  });
  it('four players in a medium game: the example of the plan', () => {
    expect(split([40, 30, 20, 10], 800)).toEqual([304, 206, 157, 133]);
  });
  it('ties add up the weights of their places', () => {
    const [a, b, c] = split([5, 5, 1], 600);
    expect(b).toBe(60 + Math.floor((420 * 80) / 200));
    expect(a).toBeGreaterThanOrEqual(b);
    expect(a + b + c).toBe(600);
    expect(split([0, 0, 0, 0], 800)).toEqual([200, 200, 200, 200]);
  });
  it('beyond eighth place everyone weighs the same, and nothing is lost', () => {
    const out = split([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], 2400);
    expect(new Set(out.slice(7)).size).toBe(1);
    const rng = seededRng(5);
    for (let i = 0; i < 500; i++) {
      const total = Math.floor(rng() * 3000);
      const n = 1 + Math.floor(rng() * 12);
      const got = split(
        Array.from({ length: n }, () => Math.floor(rng() * 6)),
        total,
      );
      expect(got.reduce((x, y) => x + y, 0)).toBe(total);
      expect(Math.min(...got)).toBeGreaterThanOrEqual(0);
    }
  });
  it('beautiful moments: 25 each, up to 100', () => {
    expect(
      momentBonuses('perfect_stop', { a: { bulls: 2 }, b: { bulls: 0 }, c: { bulls: 9 } }),
    ).toEqual({ a: 50, c: 100 });
    expect(momentBonuses('trivia', { a: { triviaCorrect: 5 } })).toEqual({});
  });
});

describe('the table wallet (stage 20)', () => {
  it('is 25% of the chips, at least 100, or everything they have', () => {
    expect([1000, 400, 300, 60, 0].map((w) => openTableWallet(w).start)).toEqual([
      250, 100, 100, 60, 0,
    ]);
  });
  it('the win cap is four table wallets, never above 1,500', () => {
    expect(openTableWallet(1000).cap).toBe(1000);
    expect(openTableWallet(4000).cap).toBe(1500);
  });
  it('keeps count of what may still be bet and won', () => {
    let t = { a: openTableWallet(1000) };
    t = moveTable(t, 'a', -250) as typeof t;
    expect(canStake(t.a)).toBe(0);
    expect(winRoom(t.a)).toBe(1250);
    t = moveTable(t, 'a', 1250) as typeof t;
    expect(isCapped(t.a)).toBe(true);
    expect(canStake(t.a)).toBe(0);
  });
});

describe("the losers' wheel grows with the room", () => {
  it('same prizes at 1,000 or less, times the median above it', () => {
    expect(scaledWheelPrizes(0.5).map((p) => p.chips)).toEqual([0, 25, 50, 100, 200, 400]);
    expect(scaledWheelPrizes(2.5).map((p) => p.chips)).toEqual([0, 65, 125, 250, 500, 1000]);
    expect(wheelExpectedValue(scaledWheelPrizes(3))).toBeCloseTo(198);
  });
});
