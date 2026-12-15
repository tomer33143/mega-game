import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { EveningState, toGamePrivate, toPublicEvening } from '@/lib/evening';
import { playEvening } from '@/lib/evening/simulate';
import { PokerState } from './engine';
import { revealedIds } from './module';

const POKER = { config: { gamePool: ['poker' as const, 'coin_flip' as const] } };
const asPoker = (s: EveningState) => (s.game?.kind === 'poker' ? (s.game as PokerState) : null);

describe('poker in the evening', () => {
  it('plays poker evenings to the end, balanced, with stats in the ledger', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { final, history } = playEvening(['a', 'b', 'c', 'd', 'e'], 3, seed, {
        ...POKER,
        vote: (_, s) => (s.gameNumber % 2 ? 'poker' : 'coin_flip'),
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
      const pokerResults = history
        .filter((h) => h.phase === 'results' && h.lastResult?.gameId === 'poker')
        .map((h) => h.lastResult!);
      expect(pokerResults.length).toBeGreaterThan(0);
      for (const r of pokerResults) {
        const inTotal = Object.values(r.bets).reduce((a, b) => a + b, 0);
        const outTotal = Object.values(r.payouts).reduce((a, b) => a + b, 0);
        expect(outTotal).toBe(inTotal);
      }
      const stats = final.economy.ledger.filter((e) => e.type === 'game_stat');
      expect(stats.length).toBeGreaterThan(0);
      expect(stats.every((e) => e.amount === 0 && e.meta?.gameId === 'poker')).toBe(true);
    }
  });

  it('a TV refresh at every step continues the very same hand', () => {
    const { final, history } = playEvening(['a', 'b', 'c'], 2, 11, {
      ...POKER,
      vote: () => 'poker',
      refreshEveryStep: true,
    });
    expect(checkBalance(final.economy).ok).toBe(true);
    expect(history.some((h) => (asPoker(h)?.handNo ?? 0) >= 2)).toBe(true);
  });

  it('secret cards never appear in the public state; each phone sees only its own', () => {
    const { history } = playEvening(['a', 'b', 'c', 'd'], 2, 5, {
      ...POKER,
      vote: () => 'poker',
    });
    let checked = 0;
    for (const s of history) {
      const game = asPoker(s);
      if (!game || s.phase !== 'playing') continue;
      const now = 1;
      const pub = JSON.stringify(toPublicEvening(s, now));
      const open = revealedIds(game);
      const hidden = [
        ...game.deck,
        ...game.seats.filter((x) => !open.has(x.id)).flatMap((x) => x.hole),
      ];
      for (const card of hidden) expect(pub).not.toContain(`"${card}"`);
      for (const seat of game.seats) {
        const mine = JSON.stringify(toGamePrivate(s, seat.id, now));
        for (const other of game.seats) {
          if (other.id === seat.id) continue;
          for (const card of other.hole) expect(mine).not.toContain(`"${card}"`);
        }
        for (const card of game.deck) expect(mine).not.toContain(`"${card}"`);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
  });
});
