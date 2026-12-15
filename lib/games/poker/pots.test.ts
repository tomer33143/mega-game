import { describe, expect, it } from 'vitest';
import { buildPots, splitPot } from './pots';

describe('poker pots', () => {
  it('builds a main pot and side pots by contribution level', () => {
    const pots = buildPots([
      { id: 'a', total: 50, folded: false },
      { id: 'b', total: 200, folded: false },
      { id: 'c', total: 200, folded: false },
      { id: 'd', total: 30, folded: true },
    ]);
    expect(pots).toEqual([
      { amount: 30 * 4 + 20 * 3, eligible: ['a', 'b', 'c'] },
      { amount: 150 * 2, eligible: ['b', 'c'] },
    ]);
  });

  it('returns an uncalled bet in a pot only its owner can win', () => {
    const pots = buildPots([
      { id: 'a', total: 100, folded: false },
      { id: 'b', total: 300, folded: false },
    ]);
    expect(pots[1]).toEqual({ amount: 200, eligible: ['b'] });
  });

  it('splits evenly with odd chips to the first winner left of the button', () => {
    expect(splitPot(101, ['c', 'a'], ['a', 'b', 'c'])).toEqual({ a: 51, c: 50 });
    expect(splitPot(32, ['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual({ c: 11, a: 11, b: 10 });
  });
});
