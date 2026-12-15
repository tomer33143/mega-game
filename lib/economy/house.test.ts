import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  awardTriviaPrize,
  checkBalance,
  createEconomy,
  houseBet,
  houseProfit,
  houseSettle,
  openHouseStakes,
  triviaMinted,
} from './index';

const T = 1_700_000_000_000;

describe('house economy', () => {
  const two = () => addPlayer(addPlayer(createEconomy(), 'a', T), 'b', T);

  it('a won bet is paid by the house, a lost one stays with it, all logged and balanced', () => {
    let s = houseBet(two(), 'h1:r1', 'a', 100, T);
    s = houseBet(s, 'h1:r1', 'b', 50, T);
    expect(s.wallets).toEqual({ a: 900, b: 950 });
    expect(openHouseStakes(s, 'h1:')).toHaveLength(2);
    s = houseSettle(s, 'h1:r1', 'a', 250, T); // won 1.5×
    s = houseSettle(s, 'h1:r1', 'b', 0, T); // lost
    expect(s.wallets).toEqual({ a: 1150, b: 950 });
    expect(s.escrow['h1:r1']).toBeUndefined();
    expect(houseProfit(s)).toBe(100 + 50 - 250);
    expect(checkBalance(s).ok).toBe(true);
    const types = s.ledger.map((e) => e.type);
    expect(types).toContain('house_bet');
    expect(types).toContain('house_take');
    expect(types).toContain('house_payout');
  });

  it('a push gives the stake back; settling twice or betting too much throws', () => {
    let s = houseBet(two(), 'r', 'a', 100, T);
    s = houseSettle(s, 'r', 'a', 100, T);
    expect(s.wallets.a).toBe(1000);
    expect(houseProfit(s)).toBe(0);
    expect(() => houseSettle(s, 'r', 'a', 100, T)).toThrow();
    expect(() => houseBet(s, 'r2', 'a', 5000, T)).toThrow();
    expect(() => houseBet(s, 'r2', 'a', 0, T)).toThrow();
  });

  it('random house sessions always stay balanced', () => {
    let s = two();
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let r = 0; r < 500; r++) {
      const id = rnd() < 0.5 ? 'a' : 'b';
      const wallet = s.wallets[id];
      if (wallet <= 0) continue;
      const bet = 1 + Math.floor(rnd() * Math.min(wallet, 200));
      s = houseBet(s, `r${r}`, id, bet, T);
      const roll = rnd();
      const payout = roll < 0.45 ? bet * 2 : roll < 0.5 ? bet : roll < 0.52 ? bet * 36 : 0;
      s = houseSettle(s, `r${r}`, id, payout, T);
      expect(checkBalance(s).ok).toBe(true);
    }
  });

  it('trivia prize mints logged chips', () => {
    const s = awardTriviaPrize(two(), { a: 300, b: 100 }, T);
    expect(s.wallets).toEqual({ a: 1300, b: 1100 });
    expect(triviaMinted(s)).toBe(400);
    expect(checkBalance(s).ok).toBe(true);
  });
});
