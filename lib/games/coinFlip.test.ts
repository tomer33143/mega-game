import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  catchUp,
  voteGame,
  coinGuess,
  createEvening,
  EveningState,
  placeBet,
  startEvening,
  tick,
  toPublicEvening,
} from '@/lib/evening';
import { toPublicCoinFlip } from '@/lib/games/coinFlipModule';
import { Rng } from '@/lib/random';
import {
  coinFlipRanking,
  CoinFlipState,
  correctGuessers,
  guessCoin,
  startCoinFlip,
  tickCoinFlip,
  tossCoin,
} from './coinFlip';

const T0 = 1_700_000_000_000;
const HEADS: Rng = () => 0.1;
const TAILS: Rng = () => 0.9;

function seeded(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Advance the game to its next stage. */
function next(g: CoinFlipState, rng: Rng): CoinFlipState {
  return tickCoinFlip(g, g.stageEndsAt!, rng);
}

describe('coin flip game', () => {
  it('3 flips, secret guesses, a point per correct guess', () => {
    let g = startCoinFlip(['a', 'b', 'c'], T0);
    expect(g).toMatchObject({ flip: 1, stage: 'guessing' });

    g = guessCoin(g, 'a', 'heads', T0, HEADS);
    g = guessCoin(g, 'b', 'tails', T0, HEADS);
    expect(() => guessCoin(g, 'a', 'tails', T0, HEADS)).toThrow('ALREADY_GUESSED');
    g = guessCoin(g, 'c', 'heads', T0, HEADS); // everyone guessed → toss right away
    expect(g.stage).toBe('flipping');
    expect(g.results).toEqual(['heads']);

    g = next(g, HEADS);
    expect(g.stage).toBe('reveal');
    expect(g.scores).toEqual({ a: 1, b: 0, c: 1 });
    expect(correctGuessers(g).sort()).toEqual(['a', 'c']);

    // Flips 2 and 3: nobody guesses in time → toss at the deadline, no points.
    g = next(g, HEADS);
    expect(g).toMatchObject({ flip: 2, stage: 'guessing', guesses: {} });
    g = guessCoin(g, 'b', 'tails', T0, TAILS, (id) => id === 'b');
    expect(g.stage).toBe('flipping'); // only b is connected
    g = next(next(g, TAILS), TAILS); // reveal → flip 3
    g = next(next(next(g, HEADS), HEADS), HEADS); // guess timeout → flip → reveal → done
    expect(g.stage).toBe('done');
    expect(g.results).toEqual(['heads', 'tails', 'heads']);
    expect(g.scores).toEqual({ a: 1, b: 1, c: 1 });
    expect(coinFlipRanking(g)).toEqual([['a', 'b', 'c']]);
    expect(g.history).toHaveLength(3);
  });

  it('ranks by points with ties grouped', () => {
    const g: CoinFlipState = {
      ...startCoinFlip(['a', 'b', 'c', 'd'], T0),
      scores: { a: 1, b: 3, c: 1, d: 0 },
    };
    expect(coinFlipRanking(g)).toEqual([['b'], ['a', 'c'], ['d']]);
  });

  it('the toss is fair with a uniform rng', () => {
    const rng = seeded(1);
    let heads = 0;
    for (let i = 0; i < 10000; i++) if (tossCoin(rng) === 'heads') heads++;
    expect(heads / 10000).toBeCloseTo(0.5, 1);
  });

  it('keeps guesses and the result secret until the coin lands', () => {
    let g = startCoinFlip(['a', 'b'], T0);
    g = guessCoin(g, 'a', 'tails', T0, TAILS);
    let pub = toPublicCoinFlip(g, T0);
    expect(pub.guessed).toEqual(['a']);
    expect(pub.guesses).toBeNull();
    g = guessCoin(g, 'b', 'heads', T0, TAILS);
    pub = toPublicCoinFlip(g, T0);
    expect(pub.stage).toBe('flipping');
    expect(pub.result).toBeNull();
    expect(pub.results).toEqual([]);
    expect(JSON.stringify(pub)).not.toContain('tails');
    g = next(g, TAILS);
    pub = toPublicCoinFlip(g, g.stageEndsAt!);
    expect(pub).toMatchObject({ stage: 'reveal', result: 'tails', correct: ['a'] });
    expect(pub.guesses).toEqual({ a: 'tails', b: 'heads' });
  });
});

describe('coin flip inside the evening', () => {
  it('runs from bets to pot distribution, surviving a TV refresh mid-game', () => {
    const rng = seeded(5);
    let now = T0;
    let s: EveningState = startEvening(createEvening(), ['a', 'b', 'c', 'd'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames: 1,
    });
    const ctx = { rng, isConnected: () => true };
    for (const id of ['a', 'b', 'c', 'd']) s = voteGame(s, id, 'coin_flip', now, rng);
    s = catchUp(s, (now = s.phaseEndsAt!), ctx);
    expect(s.phase).toBe('betting');
    expect(s.currentGame).toBe('coin_flip');
    for (const id of ['a', 'b', 'c', 'd']) s = placeBet(s, id, 100, true, now);
    s = tick(s, (now = s.phaseEndsAt!), ctx);
    expect(s.phase).toBe('playing');
    expect((s.game as CoinFlipState).stage).toBe('guessing');

    for (let flip = 1; flip <= 3; flip++) {
      s = coinGuess(s, 'a', 'heads', now, rng);
      s = coinGuess(s, 'b', 'tails', now, rng);
      s = JSON.parse(JSON.stringify(s)); // TV refresh with guesses in flight
      s = coinGuess(s, 'c', 'heads', now, rng);
      s = coinGuess(s, 'd', 'tails', now, rng);
      expect((s.game as CoinFlipState).stage).toBe('flipping');
      expect(toPublicEvening(s, now).coinFlip?.guessed).toHaveLength(4);
      s = tick(s, (now = (s.game as CoinFlipState).stageEndsAt!), ctx); // reveal
      s = tick(s, (now = (s.game as CoinFlipState).stageEndsAt!), ctx); // next flip or done → results
    }

    expect(s.phase).toBe('results');
    const r = s.lastResult!;
    expect(r.gameId).toBe('coin_flip');
    // a & c always guess the same, b & d the opposite: two tie groups of 2.
    expect(r.ranking).toHaveLength(2);
    expect(r.potTotal).toBe(400);
    const winners = r.ranking[0];
    for (const id of winners) expect(r.payouts[id]).toBe(200);
    expect(checkBalance(s.economy).ok).toBe(true);
  });
});
