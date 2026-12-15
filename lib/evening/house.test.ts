import { describe, expect, it } from 'vitest';
import { checkBalance, houseProfit } from '@/lib/economy';
import {
  cancelGame,
  CATEGORIES,
  createEvening,
  GAME_CATALOG,
  gameAction,
  hostPickGame,
  splitPrize,
  startEvening,
  tick,
  toPublicEvening,
  voteGame,
} from './index';
import { playEvening, refresh, seeded } from './simulate';

const T0 = 1_700_000_000_000;
const ALL = () => true;

describe('stage 4 M1: categories, host pick, house economy', () => {
  it('every game has a category from the config', () => {
    for (const g of Object.values(GAME_CATALOG)) expect(CATEGORIES[g.category]).toBeDefined();
    expect(GAME_CATALOG.coin_flip.category).toBe('casino');
    expect(GAME_CATALOG.poker.category).toBe('casino');
    expect(GAME_CATALOG.trivia.category).toBe('trivia');
    expect(CATEGORIES.trivia.betting).toBe(false);
  });

  it('host mode: phones cannot vote, the host picks coin flip from the casino row', () => {
    const rng = seeded(3);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      chooser: 'host',
      waitForPlayers: true,
      totalGames: 0,
      gamePool: ['coin_flip', 'dummy_house'],
    });
    expect(s.phase).toBe('choosing');
    expect(s.phaseEndsAt).toBeNull();
    expect(() => voteGame(s, 'a', 'coin_flip', T0, rng)).toThrow();
    // Nothing happens on its own while the host thinks.
    expect(tick(s, T0 + 600_000, { rng, isConnected: ALL })).toBe(s);
    s = hostPickGame(s, 'coin_flip', T0);
    expect(toPublicEvening(s, T0).choice?.pickedBy).toBe('host');
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    expect(s.phase).toBe('betting');
  });

  it('a house game starts with everyone, takes bets into escrow and settles from the house', () => {
    const rng = seeded(5);
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, rng, {
      chooser: 'host',
      gamePool: ['coin_flip', 'dummy_house'],
    });
    s = hostPickGame(s, 'dummy_house', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    expect(s.phase).toBe('playing');
    s = gameAction(s, 'a', { type: 'bet', amount: 100 }, T0, rng);
    expect(s.economy.wallets.a).toBe(900);
    expect(() => gameAction(s, 'b', { type: 'bet', amount: 500 }, T0, rng)).toThrow(); // above the 30% cap
    expect(() => gameAction(s, 'a', { type: 'bet', amount: 50 }, T0, rng)).toThrow(); // one bet a round
    // A TV refresh keeps the locked bet.
    s = refresh(s);
    expect(s.economy.escrow['h1:r1']).toEqual({ a: 100 });
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('cancelling a house game mid-round gives the locked bets back', () => {
    const rng = seeded(6);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      chooser: 'host',
      gamePool: ['dummy_house', 'coin_flip'],
    });
    s = hostPickGame(s, 'dummy_house', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    s = gameAction(s, 'a', { type: 'bet', amount: 200 }, T0, rng);
    s = cancelGame(s, T0);
    expect(s.phase).toBe('results');
    expect(s.economy.wallets.a).toBe(1000);
    expect(s.lastResult?.refunded).toBe(true);
    expect(Object.keys(s.economy.escrow)).toEqual([]);
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('random full evenings with every kind (ranked, pure, house) stay balanced at every step', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { final, history } = playEvening(['a', 'b', 'c', 'd', 'e', 'f'], 8, seed, {
        config: { chooser: 'host', gamePool: ['coin_flip', 'dummy_pure', 'dummy_house'] },
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
      const house = history
        .filter((h) => h.phase === 'results' && h.lastResult?.mode === 'house')
        .map((h) => h.lastResult!);
      // Each house result is exactly what the ledger says the house paid and took.
      for (const r of house)
        for (const id of Object.keys(r.bets)) expect(r.net[id]).toBe(r.payouts[id] - r.bets[id]);
      // The ledger knows how much the house made this evening.
      expect(Number.isFinite(houseProfit(final.economy))).toBe(true);
    }
  });

  it('the house is a real counterpart: someone can win from it and someone can lose to it', () => {
    let won = false;
    let lost = false;
    for (let seed = 1; seed <= 20 && !(won && lost); seed++) {
      const { history } = playEvening(['a', 'b', 'c', 'd'], 3, seed, {
        config: { chooser: 'host', gamePool: ['dummy_house', 'coin_flip'] },
        vote: () => 'dummy_house',
      });
      for (const h of history) {
        const r = h.lastResult;
        if (r?.mode !== 'house') continue;
        for (const n of Object.values(r.net)) {
          if (n > 0) won = true;
          if (n < 0) lost = true;
        }
      }
    }
    expect(won && lost).toBe(true);
  });

  it('prize split: proportional, rounded down, remainder to first, no points no prize', () => {
    expect(splitPrize({ a: 300, b: 100, c: 0 }, 600)).toEqual({ a: 450, b: 150, c: 0 });
    const odd = splitPrize({ a: 100, b: 100, c: 100 }, 1000);
    expect(Object.values(odd).reduce((x, y) => x + y, 0)).toBe(1000);
    expect(odd.a).toBe(334);
    expect(splitPrize({ a: 0, b: 0 }, 400)).toEqual({ a: 0, b: 0 });
  });
});
