import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  cancelGame,
  createEvening,
  placeAudienceBet,
  setBuyIn,
  startEvening,
  tick,
  toPublicEvening,
  toWalletState,
  voteGame,
} from './index';
import { playEvening, refresh, seeded } from './simulate';

const T0 = 1_700_000_000_000;
const ALL = () => true;

/** An evening at the buy-in of the dummy pure table. */
function atBuyIn(players: string[], seed = 1, wallets?: Record<string, number>) {
  const rng = seeded(seed);
  let s = startEvening(createEvening(), players, T0, rng, {
    totalGames: 3,
    gamePool: ['coin_flip', 'dummy_pure'],
  });
  if (wallets)
    s = { ...s, economy: { ...s.economy, wallets: { ...s.economy.wallets, ...wallets } } };
  for (const id of players) s = voteGame(s, id, 'dummy_pure', T0, rng);
  s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
  expect(s.phase).toBe('buyin');
  return { s, rng };
}

describe('pure games: buy-in → play → cash out', () => {
  it('M1 acceptance: coin flip and a pure table alternate all evening, balanced', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { final, history } = playEvening(['a', 'b', 'c', 'd', 'e'], 6, seed, {
        config: { gamePool: ['coin_flip', 'dummy_pure'] },
        vote: (_, s) => (s.gameNumber % 2 ? 'coin_flip' : 'dummy_pure'),
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      const results = history.filter((h) => h.phase === 'results').map((h) => h.lastResult!);
      const pure = results.filter((r) => r.pure && !r.refunded);
      expect(pure.length).toBeGreaterThan(0);
      for (const r of pure) {
        // Chips that left the table add up to what was bought in.
        const inTotal = Object.values(r.bets).reduce((a, b) => a + b, 0);
        const outTotal = Object.values(r.payouts).reduce((a, b) => a + b, 0);
        expect(outTotal).toBe(inTotal);
      }
      expect(final.economy.ledger.some((e) => e.type === 'buy_in')).toBe(true);
      expect(final.economy.ledger.some((e) => e.type === 'cash_out')).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
    }
  });

  it('survives a TV refresh at every single step', () => {
    const { final } = playEvening(['a', 'b', 'c'], 4, 9, {
      config: { gamePool: ['coin_flip', 'dummy_pure'] },
      vote: (_, s) => (s.gameNumber % 2 ? 'dummy_pure' : 'coin_flip'),
      refreshEveryStep: true,
    });
    expect(checkBalance(final.economy).ok).toBe(true);
  });

  it('buy-in limits: 100–400, the whole wallet below 100; broke players watch', () => {
    const { s } = atBuyIn(['a', 'b', 'c'], 1, { b: 60, c: 0 });
    expect(s.table?.seated).toEqual(['a', 'b']);
    expect(s.table?.spectators).toEqual(['c']);
    expect(toWalletState(s, 'a').buyIn).toMatchObject({ min: 100, max: 400 });
    expect(toWalletState(s, 'b').buyIn).toMatchObject({ min: 60, max: 60 });
    expect(toWalletState(s, 'c').buyIn).toBeNull();
    expect(() => setBuyIn(s, 'a', 401, true, T0, seeded(1))).toThrow('BAD_AMOUNT');
    expect(() => setBuyIn(s, 'a', 99, true, T0, seeded(1))).toThrow('BAD_AMOUNT');
    expect(() => setBuyIn(s, 'c', 100, true, T0, seeded(1))).toThrow('NOT_SEATED');
  });

  it('starts as soon as every connected seated player locked; drafts stay private', () => {
    let { s, rng } = atBuyIn(['a', 'b', 'c']);
    s = setBuyIn(s, 'a', 250, false, T0, rng);
    s = setBuyIn(s, 'a', 300, true, T0, rng);
    s = setBuyIn(s, 'b', 100, true, T0, rng);
    const pub = toPublicEvening(s, T0);
    expect(pub.table?.locked).toEqual({ a: true, b: true, c: false });
    expect(pub.table?.buyIns).toBeNull();
    expect(JSON.stringify(pub)).not.toContain('300');
    s = setBuyIn(s, 'c', 400, true, T0, rng);
    expect(s.phase).toBe('playing');
    expect(s.table?.buyIns).toEqual({ a: 300, b: 100, c: 400 });
    expect(s.economy.wallets).toEqual({ a: 700, b: 900, c: 600 });
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('at the deadline: draft or minimum for connected players, disconnected ones watch', () => {
    let { s, rng } = atBuyIn(['a', 'b', 'c']);
    s = setBuyIn(s, 'a', 222, false, T0, rng);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: (id) => id !== 'c' });
    expect(s.phase).toBe('playing');
    expect(s.table?.buyIns).toEqual({ a: 222, b: 100 });
    expect(s.table?.spectators).toEqual(['c']);
  });

  it('too few seats → the game is cancelled and nobody loses a chip', () => {
    let { s, rng } = atBuyIn(['a', 'b']);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: (id) => id === 'a' });
    expect(s.phase).toBe('results');
    expect(s.lastResult?.refunded).toBe(true);
    expect(s.economy.wallets).toEqual({ a: 1000, b: 1000 });
  });

  it('host cancel mid-game refunds every buy-in exactly', () => {
    let { s, rng } = atBuyIn(['a', 'b', 'c']);
    for (const [id, n] of [
      ['a', 150],
      ['b', 400],
      ['c', 100],
    ] as const)
      s = setBuyIn(s, id, n, true, T0, rng);
    expect(s.phase).toBe('playing');
    s = cancelGame(refresh(s), T0 + 1000);
    expect(s.economy.wallets).toEqual({ a: 1000, b: 1000, c: 1000 });
    expect(s.lastResult).toMatchObject({ refunded: true, pure: true });
    expect(Object.keys(s.economy.escrow)).toEqual([]);
  });

  it('spectators may bet on who ends with the biggest profit', () => {
    let { s, rng } = atBuyIn(['a', 'b', 'd'], 4);
    // d is offline when the buy-in closes: watches with a full wallet.
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: (id) => id !== 'd' });
    expect(s.phase).toBe('playing');
    expect(s.table?.spectators).toEqual(['d']);
    expect(() => placeAudienceBet(s, 'a', 'b', 20, s.phaseEndsAt ?? T0 + 20_000)).toThrow('CLOSED'); // seated players cannot
    const t = s.extras!.audienceClosesAt! - 1;
    s = placeAudienceBet(s, 'd', 'a', 50, t);
    expect(s.economy.wallets.d).toBe(950);
    expect(() => placeAudienceBet(s, 'd', 'b', 10, t)).toThrow('CLOSED'); // one bet each
    s = tick(s, t + 60_000, { rng, isConnected: ALL });
    expect(s.phase).toBe('results');
    const audience = s.lastResult!.extras!.audience!;
    expect(audience.bets.d).toEqual({ targetId: 'a', amount: 50 });
    expect(checkBalance(s.economy).ok).toBe(true);
  });
});
