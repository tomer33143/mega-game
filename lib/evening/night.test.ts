import { describe, expect, it } from 'vitest';
import type { GameResult } from './evening';
import { mostWins, newLeader, nextAbove, nightMoves, noteNight } from './night';

const result = (over: Partial<GameResult>): GameResult => ({
  gameNumber: 1,
  gameId: 'snake',
  ranking: [['a'], ['b']],
  bets: {},
  payouts: {},
  net: { a: 200, b: 100 },
  potTotal: 300,
  potWinnerId: 'a',
  refunded: false,
  ...over,
});

describe('the night so far', () => {
  it('counts games, wins and the biggest win', () => {
    let n = noteNight(null, result({}));
    n = noteNight(
      n,
      result({ gameNumber: 2, gameId: 'poker', net: { a: -300, b: 300 }, ranking: [['b'], ['a']] }),
    );
    n = noteNight(n, result({ gameNumber: 3 }));
    expect(n.played).toEqual({ snake: 2, poker: 1 });
    expect(n.wins).toEqual({ a: 2, b: 1 });
    expect(n.best).toEqual({ id: 'b', chips: 300, gameId: 'poker', game: 2 });
    expect(mostWins(n)).toEqual({ id: 'a', wins: 2 });
  });

  it('ignores a game that was called off, and a first place without a profit', () => {
    const n = noteNight(null, result({ refunded: true }));
    expect(n.played).toEqual({});
    expect(noteNight(n, result({ net: { a: -10, b: -20 } })).wins).toEqual({});
  });

  it('knows who climbed, who took the lead and who is next above', () => {
    const wallets = { a: 1200, b: 1100, c: 1000 };
    const net = { a: 300, b: 0, c: 0 };
    expect(nightMoves(wallets, net)).toEqual({
      a: { place: 1, up: 2 },
      b: { place: 2, up: -1 },
      c: { place: 3, up: -1 },
    });
    expect(newLeader(wallets, net)).toBe('a');
    expect(newLeader(wallets, { a: 10 })).toBeNull();
    expect(nextAbove(wallets, 'c')).toEqual({ id: 'b', chips: 101 });
    expect(nextAbove(wallets, 'a')).toBeNull();
  });

  it('nobody falls out of a tie they all shared', () => {
    const start = nightMoves({ a: 1300, b: 1200, c: 1000 }, { a: 300, b: 200, c: 0 });
    expect(Object.values(start).map((m) => m.up)).toEqual([0, 0, 0]);
    // b and c shared places 2-3; b passes a, and a lands behind both of them.
    const later = nightMoves({ a: 900, b: 1500, c: 1000 }, { a: -300, b: 500, c: 0 });
    expect(later).toEqual({
      a: { place: 3, up: -2 },
      b: { place: 1, up: 1 },
      c: { place: 2, up: 0 },
    });
  });
});
