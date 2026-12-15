import { describe, expect, it } from 'vitest';
import { currentLeaders, winOdds } from './odds';

describe('poker win odds', () => {
  it('a finished board is 100% for the winner', () => {
    const odds = winOdds({ a: ['As', 'Ah'], b: ['Kd', 'Kc'] }, ['2s', '7d', '9c', 'Jh', '3s']);
    expect(odds.a).toBe(1);
    expect(odds.b).toBe(0);
  });

  it('a dead tie is split', () => {
    const odds = winOdds({ a: ['2s', '3h'], b: ['2d', '3c'] }, ['As', 'Kd', 'Qc', 'Jh', 'Ts']);
    expect(odds.a).toBeCloseTo(0.5);
    expect(odds.b).toBeCloseTo(0.5);
  });

  it('on the turn, a set beats one pair most of the time and odds add up to 1', () => {
    const odds = winOdds({ a: ['9s', '9h'], b: ['Ad', 'Kc'] }, ['9c', 'Ah', '4d', '2s']);
    expect(odds.a).toBeGreaterThan(0.9);
    expect(odds.a + odds.b).toBeCloseTo(1);
  });

  it('pre-flop aces are a big favourite over a low hand (sampled)', () => {
    const odds = winOdds({ a: ['As', 'Ah'], b: ['7d', '2c'] }, []);
    expect(odds.a).toBeGreaterThan(0.8);
    expect(odds.a + odds.b).toBeCloseTo(1);
  });

  it('current leader on the flop', () => {
    expect(currentLeaders({ a: ['Qs', 'Qh'], b: ['Kd', '2c'] }, ['Kc', '7h', '3d'])).toEqual(['b']);
  });
});
