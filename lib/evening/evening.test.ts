import { describe, expect, it } from 'vitest';
import { checkBalance, STARTING_CHIPS } from '@/lib/economy';
import { Rng } from '@/lib/random';
import {
  catchUp,
  createEvening,
  EveningState,
  finishGame,
  generateDummyRanking,
  hostAdvance,
  isFinalGame,
  readyNext,
  toggleFinalGame,
  isWheelEligible,
  pickPotWinner,
  pickWheelPrize,
  placeBet,
  spinWheel,
  startEvening,
  tick,
  toPublicEvening,
  toWalletState,
  voteGame,
  wheelExpectedValue,
  hostPickGame,
} from './index';

const T0 = 1_700_000_000_000;

function seeded(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL = () => true;
const ctx = (rng: Rng, isConnected: (id: string) => boolean = ALL) => ({ rng, isConnected });

/** Simulates a TV refresh: state goes through localStorage (JSON) and back. */
const refresh = (s: EveningState): EveningState => JSON.parse(JSON.stringify(s));

function advanceUntil(
  s: EveningState,
  phase: EveningState['phase'],
  now: { t: number },
  rng: Rng,
): EveningState {
  for (let i = 0; i < 20 && s.phase !== phase; i++) {
    now.t = Math.max(now.t, s.phaseEndsAt ?? now.t);
    s = tick(s, now.t, ctx(rng));
  }
  expect(s.phase).toBe(phase);
  return s;
}

describe('evening start and game vote', () => {
  it('gives every player 1,000 and opens a vote on every available game', () => {
    const s = startEvening(createEvening(), ['a', 'b', 'c'], T0, seeded(1), {
      totalGames: 3,
      gamePool: ['coin_flip', 'poker'],
    });
    expect(s.phase).toBe('choosing');
    expect(s.gameNumber).toBe(1);
    expect(s.economy.wallets).toEqual({ a: 1000, b: 1000, c: 1000 });
    expect(s.choice?.options).toEqual(['coin_flip', 'poker']);
    expect(s.choice?.disabled).toEqual({});
    expect(s.choice?.picked).toBeNull();
    expect(s.phaseEndsAt).toBe(T0 + 15_000);
  });

  it('most votes wins; when everyone voted the count happens at once', () => {
    const rng = seeded(5);
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'poker'],
    });
    s = voteGame(s, 'a', 'poker', T0, rng);
    s = voteGame(s, 'a', 'coin_flip', T0, rng); // changed my mind
    s = voteGame(s, 'b', 'poker', T0, rng);
    expect(s.choice?.picked).toBeNull();
    expect(toPublicEvening(s, T0).choice?.options.map((o) => o.votes)).toEqual([1, 1]);
    s = voteGame(s, 'c', 'poker', T0, rng);
    expect(s.choice).toMatchObject({ picked: 'poker', pickedBy: 'vote', wheelFrom: null });
    expect(() => voteGame(s, 'a', 'coin_flip', T0, rng)).toThrow('ALREADY_PICKED');
  });

  it('a tie goes to the wheel between the tied games; no vote → wheel among all', () => {
    const rng = seeded(7);
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'poker'],
    });
    s = voteGame(s, 'a', 'poker', T0, rng);
    s = voteGame(s, 'b', 'coin_flip', T0, rng);
    const tied = tick(
      s,
      s.phaseEndsAt!,
      ctx(rng, (id) => id !== 'c'),
    );
    expect(tied.choice?.pickedBy).toBe('wheel');
    expect(tied.choice?.wheelFrom).toEqual(['coin_flip', 'poker']);

    const fresh = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'poker'],
    });
    const none = tick(fresh, fresh.phaseEndsAt!, ctx(rng));
    expect(none.choice?.pickedBy).toBe('wheel');
    expect(none.choice?.wheelFrom).toEqual(['coin_flip', 'poker']);
  });

  it('greys out poker without 2 players with chips, and blocks repeats with 3+ games', () => {
    const rng = seeded(3);
    const solo = startEvening(createEvening(), ['a'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'poker'],
    });
    expect(solo.choice?.disabled.poker).toMatch(/לפחות 2/);
    expect(() => voteGame(solo, 'a', 'poker', T0, rng)).toThrow('GAME_DISABLED');

    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'dummy_pure', 'poker'],
    });
    s = voteGame(s, 'a', 'coin_flip', now.t, rng);
    s = voteGame(s, 'b', 'coin_flip', now.t, rng);
    s = advanceUntil(s, 'betting', now, rng);
    s = placeBet(s, 'a', 100, true, now.t);
    s = placeBet(s, 'b', 100, true, now.t);
    s = advanceUntil(s, 'playing', now, rng);
    s = finishGame({ ...s, game: null }, [['a'], ['b']], now.t);
    s = advanceUntil(s, 'choosing', now, rng);
    // Stage 6.5: no repeat block, the same game can be picked twice in a row.
    expect(s.lastPlayed).toBe('coin_flip');
    expect(s.choice?.disabled.coin_flip).toBeUndefined();
    s = voteGame(s, 'a', 'coin_flip', now.t, rng);
    s = voteGame(s, 'b', 'coin_flip', now.t, rng);
    s = advanceUntil(s, 'betting', now, rng);
    expect(s.currentGame).toBe('coin_flip');
  });

  it('the picker counts only connected players (stage 6.5)', () => {
    const rng = seeded(11);
    let s = startEvening(createEvening(), ['a', 'b', 'c', 'd'], T0, rng, {
      totalGames: 3,
      gamePool: ['coin_flip', 'clue', 'poker'],
      chooser: 'host',
      waitForPlayers: true,
    });
    expect(s.choice?.disabled.clue).toBeUndefined();
    const sleepy = { rng, isConnected: (id: string) => id !== 'd' };
    s = tick(s, T0 + 100, sleepy);
    expect(s.choice?.disabled.clue).toBe('בלי בוטים: צריך לפחות 4 אנשים');
    expect(() => hostPickGame(s, 'clue', T0 + 200)).toThrow('GAME_DISABLED');
    s = tick(s, T0 + 300, ctx(rng));
    expect(s.choice?.disabled.clue).toBeUndefined();
  });
});

describe('pot winner', () => {
  it('is the best-ranked bettor, not the biggest payout', () => {
    // b finished 2nd but gets 500 back from its solo side layer; a won the shared layer.
    expect(pickPotWinner({ a: 200, b: 500, c: 0 }, [['a'], ['b'], ['c']])).toBe('a');
  });
  it('inside a tie the bigger payout wins; nobody paid → null', () => {
    expect(pickPotWinner({ a: 86, b: 128 }, [['a', 'b']])).toBe('b');
    expect(pickPotWinner({ a: 0, b: 0 }, [['a'], ['b']])).toBeNull();
  });
});

describe('betting phase', () => {
  function bettingState(rng: Rng, totalGames = 3) {
    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames,
    });
    s = advanceUntil(s, 'betting', now, rng);
    return { s, now };
  }

  it('auto-locks drafts of connected players; disconnected unlocked players are "not betting"', () => {
    const rng = seeded(9);
    let { s, now } = bettingState(rng);
    s = placeBet(s, 'a', 200, false, now.t);
    s = placeBet(s, 'b', 150, false, now.t);
    s = tick(
      s,
      s.phaseEndsAt!,
      ctx(rng, (id) => id !== 'b'),
    );
    expect(s.phase).toBe('reveal');
    expect(s.round?.locked).toEqual({ a: 200 });
    expect(s.economy.wallets.b).toBe(1000);
  });

  it('a locked bet survives a disconnect and a TV refresh', () => {
    const rng = seeded(11);
    let { s, now } = bettingState(rng);
    s = placeBet(s, 'a', 300, true, now.t, ALL);
    s = refresh(s);
    expect(() => placeBet(s, 'a', 10, false, now.t)).toThrow('ALREADY_CONFIRMED');
    s = tick(
      s,
      s.phaseEndsAt!,
      ctx(rng, () => false),
    );
    expect(s.round?.locked.a).toBe(300);
    expect(s.economy.wallets.a).toBe(700);
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('does not leak amounts before the reveal', () => {
    const rng = seeded(13);
    let { s, now } = bettingState(rng);
    s = placeBet(s, 'a', 250, true, now.t, () => true);
    const pub = toPublicEvening(s, now.t);
    expect(pub.wallets.a).toBe(1000);
    expect(pub.betting?.status).toEqual({ a: 'locked', b: 'choosing', c: 'choosing' });
    expect(pub.betting?.amounts).toBeNull();
    expect(JSON.stringify(pub)).not.toContain('250');
    // …but the player's own private wallet knows.
    expect(toWalletState(s, 'a')).toMatchObject({
      balance: 750,
      lockedBet: 250,
      betBase: 1000,
      maxBet: 300,
    });

    s = tick(s, s.phaseEndsAt!, ctx(rng));
    const revealed = toPublicEvening(s, s.phaseEndsAt!);
    expect(revealed.betting?.amounts).toEqual({ a: 250, b: 0, c: 0 });
    expect(revealed.betting?.pot).toBe(250);
  });

  it('stage 4: the final game no longer doubles the cap', () => {
    const rng = seeded(17);
    const { s } = bettingState(rng, 1);
    expect(s.round?.capMultiplier).toBe(1);
    expect(toWalletState(s, 'a').maxBet).toBe(300);
    expect(toPublicEvening(s, T0).isFinalGame).toBe(true);
  });
});

describe('bankrupt wheel rules', () => {
  it('expected value is 66, as the plan asks', () => {
    expect(wheelExpectedValue()).toBeCloseTo(66, 2);
  });

  it('prize picking follows the weights', () => {
    const rng = seeded(21);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 20000; i++) counts[pickWheelPrize(rng)]++;
    expect(counts[0] / 20000).toBeCloseTo(0.25, 1);
    expect(counts[5] / 20000).toBeCloseTo(0.03, 1);
  });

  it('eligibility: bankrupt only, max 3, one per between-games window', () => {
    expect(
      isWheelEligible({ balance: 0, spinsUsed: 0, lastSpinGame: undefined, gameNumber: 2 }),
    ).toBe(true);
    expect(
      isWheelEligible({ balance: 5, spinsUsed: 0, lastSpinGame: undefined, gameNumber: 2 }),
    ).toBe(false);
    expect(isWheelEligible({ balance: 0, spinsUsed: 3, lastSpinGame: 1, gameNumber: 4 })).toBe(
      false,
    );
    expect(isWheelEligible({ balance: 0, spinsUsed: 1, lastSpinGame: 2, gameNumber: 2 })).toBe(
      false,
    );
    expect(isWheelEligible({ balance: 0, spinsUsed: 1, lastSpinGame: 2, gameNumber: 3 })).toBe(
      true,
    );
  });

  it('a bankrupt player spins, gets the prize, and the injection is logged', () => {
    const rng = seeded(23);
    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames: 10,
    });
    // Force 'a' to bankruptcy over a few all-in games.
    for (let g = 0; g < 10 && s.economy.wallets.a > 0; g++) {
      s = advanceUntil(s, 'betting', now, rng);
      const cap = toWalletState(s, 'a').maxBet;
      // b must cover a's whole bet, or a's excess is a solo side layer returned to a.
      s = placeBet(s, 'b', Math.min(cap, toWalletState(s, 'b').maxBet), true, now.t, ALL);
      if (cap > 0) s = placeBet(s, 'a', cap, true, now.t);
      s = advanceUntil(s, 'playing', now, rng);
      s = finishGame(s, [['b'], ['a']], now.t);
      if (s.economy.wallets.a === 0) break;
      s = advanceUntil(s, 'choosing', now, rng);
    }
    expect(s.economy.wallets.a).toBe(0);
    s = advanceUntil(s, 'wheel', now, rng);
    expect(s.wheel.current).toMatchObject({ playerId: 'a', status: 'waiting' });
    expect(() => spinWheel(s, 'b', now.t, rng)).toThrow('NOT_YOUR_SPIN');
    s = spinWheel(s, 'a', now.t, rng);
    const chips = s.wheel.current!.chips!;
    expect(s.economy.wallets.a).toBe(chips);
    expect(s.economy.ledger.at(-1)?.type).toBe(chips > 0 ? 'wheel_injection' : 'wheel_spin');
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('auto-spins when the player does not pull in time', () => {
    const rng = seeded(29);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames: 3,
    });
    s = {
      ...s,
      phase: 'wheel',
      economy: { ...s.economy, wallets: { a: 0, b: 2000 } },
      wheel: {
        ...s.wheel,
        queue: ['a'],
        current: { playerId: 'a', status: 'waiting', prizeIndex: null, chips: null, power: null },
      },
      phaseEndsAt: T0 + 1000,
    };
    s = tick(s, T0 + 1000, ctx(rng));
    expect(s.wheel.current?.status).toBe('spun');
    expect(s.wheel.spinsUsed.a).toBe(1);
  });

  it('keeps the pull strength (clamped, cosmetic) and leaves time for the spin animation', () => {
    const rng = seeded(31);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames: 3,
    });
    s = {
      ...s,
      phase: 'wheel',
      config: { ...s.config, wheelResultSeconds: 5 }, // an old saved config
      economy: { ...s.economy, wallets: { a: 0, b: 2000 } },
      wheel: {
        ...s.wheel,
        queue: ['a'],
        current: { playerId: 'a', status: 'waiting', prizeIndex: null, chips: null, power: null },
      },
      phaseEndsAt: T0 + 15000,
    };
    const strong = spinWheel(s, 'a', T0, seeded(5), 7);
    expect(strong.wheel.current?.power).toBe(1);
    expect(strong.phaseEndsAt! - T0).toBeGreaterThanOrEqual(12000);
    // the pull never changes the prize: same rng → same prize, any power
    const soft = spinWheel(s, 'a', T0, seeded(5), 0);
    expect(soft.wheel.current?.prizeIndex).toBe(strong.wheel.current?.prizeIndex);
    expect(spinWheel(s, 'a', T0, seeded(5), Number.NaN).wheel.current?.power).toBe(0.5);
  });
});

describe('M2 acceptance: a full evening with a random-ranking dummy game', () => {
  it('money splits correctly across many evenings, with refreshes mid-evening', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seeded(seed);
      const now = { t: T0 };
      const ids = Array.from({ length: 2 + (seed % 9) }, (_, i) => `p${i}`);
      const totalGames = 3 + (seed % 4);
      let s = startEvening(createEvening(), ids, T0, rng, { gamePool: ['coin_flip'], totalGames });
      let injected = 0;
      let games = 0;

      for (let step = 0; step < 400 && s.phase !== 'finished'; step++) {
        if (rng() < 0.15) s = refresh(s); // TV refresh: state restored from backup

        if (s.phase === 'betting') {
          for (const id of ids) {
            const w = toWalletState(s, id);
            if (w.lockedBet !== null || w.maxBet === 0 || rng() < 0.3) continue;
            const amount = w.minBet + Math.floor(rng() * (w.maxBet - w.minBet + 1));
            s = placeBet(s, id, amount, rng() < 0.6, now.t, ALL);
            if (s.phase !== 'betting') break;
          }
        }
        if (s.phase === 'playing') {
          s = finishGame(s, generateDummyRanking(ids, rng), now.t);
          games++;
          const r = s.lastResult!;
          expect(Object.values(r.payouts).reduce((a, b) => a + b, 0)).toBe(r.potTotal);
        }
        if (s.phase === 'wheel' && s.wheel.current?.status === 'waiting' && rng() < 0.5) {
          const before = s.economy.wallets[s.wheel.current.playerId];
          s = spinWheel(s, s.wheel.current.playerId, now.t, rng);
          injected += s.economy.wallets[s.wheel.current!.playerId] - before;
        }
        if (s.phase !== 'playing' && s.phaseEndsAt !== null) {
          now.t = Math.max(now.t, s.phaseEndsAt);
          const before = s;
          s = tick(
            s,
            now.t,
            ctx(rng, () => rng() < 0.9),
          );
          if (
            before.phase === 'wheel' &&
            before.wheel.current?.status === 'waiting' &&
            s.wheel.current?.status === 'spun'
          ) {
            injected += s.wheel.current.chips!;
          }
        }
        expect(checkBalance(s.economy).ok).toBe(true);
      }

      expect(s.phase).toBe('finished');
      expect(games).toBe(totalGames);
      expect(Object.keys(s.economy.escrow)).toHaveLength(0);
      const total = Object.values(s.economy.wallets).reduce((a, b) => a + b, 0);
      expect(total).toBe(ids.length * STARTING_CHIPS + injected);
    }
  });

  it('catchUp moves a restored state past stale deadlines', () => {
    const rng = seeded(31);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      gamePool: ['coin_flip'],
      totalGames: 2,
    });
    s = voteGame(s, 'a', 'coin_flip', T0, rng);
    s = voteGame(s, 'b', 'coin_flip', T0, rng);
    const late = T0 + 10 * 60_000;
    s = catchUp(refresh(s), late, ctx(rng));
    // The stale "picked" hold expires; betting then opens with a full fresh timer.
    expect(s.phase).toBe('betting');
    expect(s.phaseEndsAt).toBe(late + s.config.betSeconds * 1000);
  });
});

describe('no game limit, no timer between games (waitForPlayers)', () => {
  const play = (s: EveningState, now: { t: number }, rng: Rng) => {
    s = advanceUntil(s, 'betting', now, rng);
    s = placeBet(s, 'a', 10, true, now.t);
    s = placeBet(s, 'b', 10, true, now.t);
    s = advanceUntil(s, 'playing', now, rng);
    const ranking = s.gameNumber % 2 ? [['a'], ['b']] : [['b'], ['a']];
    return finishGame({ ...s, game: null }, ranking, now.t);
  };

  it('the vote and the results wait for everyone; the evening never ends by itself', () => {
    const rng = seeded(11);
    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      totalGames: 0,
      waitForPlayers: true,
      gamePool: ['coin_flip'],
    });
    expect(s.phase).toBe('choosing');
    expect(s.phaseEndsAt).toBeNull();
    // An hour later, still waiting for the vote.
    expect(tick(s, T0 + 3_600_000, ctx(rng)).phase).toBe('choosing');
    for (let game = 1; game <= 12; game++) {
      s = voteGame(s, 'a', 'coin_flip', now.t, rng);
      s = voteGame(s, 'b', 'coin_flip', now.t, rng);
      s = play(s, now, rng);
      expect(s.phase).toBe('results');
      expect(s.phaseEndsAt).toBeNull();
      expect(tick(s, now.t + 3_600_000, ctx(rng)).phase).toBe('results');
      s = readyNext(s, 'a', now.t, rng);
      expect(s.phase).toBe('results');
      s = readyNext(s, 'b', now.t, rng);
      expect(['choosing', 'wheel']).toContain(s.phase);
      s = advanceUntil(s, 'choosing', now, rng);
      expect(s.gameNumber).toBe(game + 1);
      expect(checkBalance(s.economy).ok).toBe(true);
    }
  });

  it('a disconnected player is not waited for; the host can move on anyway', () => {
    const rng = seeded(12);
    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      totalGames: 0,
      waitForPlayers: true,
      gamePool: ['coin_flip'],
    });
    s = voteGame(s, 'a', 'coin_flip', now.t, rng);
    // b dropped: the next tick counts the vote.
    s = tick(
      s,
      now.t,
      ctx(rng, (id) => id === 'a'),
    );
    expect(s.choice?.picked).toBe('coin_flip');
    s = play(s, now, rng);
    s = hostAdvance(s, now.t, rng);
    expect(s.phase).not.toBe('results');
  });

  it('"the next game is the last one" ends the evening after that game', () => {
    const rng = seeded(13);
    const now = { t: T0 };
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      totalGames: 0,
      waitForPlayers: true,
      gamePool: ['coin_flip'],
    });
    // Marked while the vote of game 1 is open: game 1 is the last.
    s = toggleFinalGame(s);
    expect(s.finalAt).toBe(1);
    expect(isFinalGame(s)).toBe(true);
    expect(toPublicEvening(s, now.t).finalAt).toBe(1);
    s = toggleFinalGame(s);
    expect(s.finalAt).toBeNull();
    s = toggleFinalGame(s);
    s = voteGame(s, 'a', 'coin_flip', now.t, rng);
    s = voteGame(s, 'b', 'coin_flip', now.t, rng);
    s = play(s, now, rng);
    s = readyNext(s, 'a', now.t, rng);
    s = readyNext(s, 'b', now.t, rng);
    expect(s.phase).toBe('finished');
  });
});
