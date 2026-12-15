import { describe, expect, it } from 'vitest';
import {
  audiencePayouts,
  challengePayouts,
  checkBalance,
  CHALLENGE_AMOUNTS,
  STARTING_CHIPS,
} from '@/lib/economy';
import { Rng } from '@/lib/random';
import {
  canAudienceBet,
  cancelGame,
  computeNearMiss,
  createEvening,
  EveningState,
  finishGame,
  generateDummyRanking,
  getExtras,
  placeAudienceBet,
  placeBet,
  respondChallenge,
  sendChallenge,
  spinWheel,
  startEvening,
  tick,
  toWalletState,
  updateStreaks,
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
const ctx = (rng: Rng) => ({ rng, isConnected: ALL });

function toPhase(s: EveningState, phase: EveningState['phase'], now: { t: number }, rng: Rng) {
  for (let i = 0; i < 20 && s.phase !== phase; i++) {
    now.t = Math.max(now.t, s.phaseEndsAt ?? now.t);
    s = tick(s, now.t, ctx(rng));
  }
  expect(s.phase).toBe(phase);
  return s;
}

function bettingEvening(ids = ['a', 'b', 'c', 'd'], seed = 1) {
  const rng = seeded(seed);
  const now = { t: T0 };
  let s = startEvening(createEvening(), ids, T0, rng, { gamePool: ['coin_flip'], totalGames: 3 });
  s = toPhase(s, 'betting', now, rng);
  return { s, rng, now };
}

describe('M6 pure helpers', () => {
  it('audience pool: winners share it by stake, remainder to the biggest stake', () => {
    const { payouts, refunded } = audiencePayouts(
      {
        x: { amount: 10, targetId: 'a' },
        y: { amount: 20, targetId: 'a' },
        z: { amount: 25, targetId: 'b' },
      },
      new Set(['a']),
    );
    expect(refunded).toBe(false);
    expect(payouts).toEqual({ x: 18, y: 37, z: 0 }); // 55·10/30 = 18.3, 55·20/30 = 36.6 (+1)
  });

  it('audience pool refunds when nobody is right or only one person bet', () => {
    expect(audiencePayouts({ x: { amount: 10, targetId: 'a' } }, new Set(['a']))).toEqual({
      payouts: { x: 10 },
      refunded: true,
    });
    expect(
      audiencePayouts(
        { x: { amount: 10, targetId: 'a' }, y: { amount: 30, targetId: 'b' } },
        new Set(['c']),
      ).payouts,
    ).toEqual({ x: 10, y: 30 });
  });

  it('challenge: better rank takes both stakes, tie refunds', () => {
    const rank = (r: Record<string, number>) => (id: string) => r[id] ?? 99;
    expect(challengePayouts('a', 'b', 50, rank({ a: 1, b: 0 }))).toEqual({
      payouts: { b: 100, a: 0 },
      winnerId: 'b',
    });
    expect(challengePayouts('a', 'b', 50, rank({ a: 2, b: 2 })).winnerId).toBeNull();
  });

  it('near miss: the first group right below the paid places', () => {
    const bets = { a: 10, b: 10, c: 10, d: 10 };
    expect(computeNearMiss(bets, [['a'], ['b'], ['c'], ['d']])).toEqual(['c']);
    // a tie straddling the cut shares the paid places; next group is the near miss
    expect(computeNearMiss(bets, [['a'], ['b', 'c'], ['d']])).toEqual(['d']);
    // non-bettors do not count
    expect(computeNearMiss({ a: 10, c: 10 }, [['x'], ['a'], ['y'], ['c']])).toEqual(['c']);
    expect(computeNearMiss({ a: 10 }, [['a']])).toEqual([]);
  });

  it('streaks grow on profit and reset otherwise', () => {
    const s1 = updateStreaks({}, ['a', 'b', 'c'], { a: 5, b: -5 });
    expect(s1).toEqual({ a: 1, b: 0, c: 0 });
    expect(updateStreaks(s1, ['a', 'b', 'c'], { a: 1, c: 3 })).toEqual({ a: 2, b: 0, c: 1 });
  });
});

describe('M6 head-to-head challenges', () => {
  it('accepting escrows both stakes; the better-ranked player takes them', () => {
    let { s, now } = bettingEvening();
    s = sendChallenge(s, 'a', 'b', 50);
    expect(getExtras(s).challenges[0]).toMatchObject({ status: 'pending' });
    s = respondChallenge(s, 'b', 'a>b', true, now.t);
    expect(s.economy.wallets.a).toBe(STARTING_CHIPS - 50);
    expect(s.economy.wallets.b).toBe(STARTING_CHIPS - 50);
    expect(checkBalance(s.economy).ok).toBe(true);
    for (const id of s.playerIds) s = placeBet(s, id, 0, true, now.t);
    s = toPhase(s, 'playing', now, seeded(2));
    s = finishGame(s, [['c'], ['b'], ['a'], ['d']], now.t);
    expect(s.economy.wallets.b).toBe(STARTING_CHIPS + 50);
    expect(s.economy.wallets.a).toBe(STARTING_CHIPS - 50);
    expect(s.lastResult!.extras!.challenges[0]).toMatchObject({ status: 'settled', winnerId: 'b' });
    expect(Object.keys(s.economy.escrow)).toHaveLength(0);
  });

  it('rules: one duel per player, valid stakes, unanswered ones expire, decline is free', () => {
    let { s, now, rng } = bettingEvening();
    expect(() => sendChallenge(s, 'a', 'a', 50)).toThrow('BAD_TARGET');
    expect(() => sendChallenge(s, 'a', 'b', 33)).toThrow('BAD_AMOUNT');
    s = sendChallenge(s, 'a', 'b', CHALLENGE_AMOUNTS[0]);
    expect(() => sendChallenge(s, 'a', 'c', 25)).toThrow('ALREADY_PLACED');
    s = sendChallenge(s, 'c', 'b', 25);
    s = sendChallenge(s, 'd', 'c', 25);
    s = respondChallenge(s, 'b', 'a>b', true, now.t);
    // b is now in a duel: c's challenge to b died
    expect(getExtras(s).challenges.find((c) => c.id === 'c>b')?.status).toBe('expired');
    s = respondChallenge(s, 'c', 'd>c', false, now.t);
    expect(s.economy.wallets.c).toBe(STARTING_CHIPS);
    s = sendChallenge(s, 'c', 'd', 100);
    s = toPhase(s, 'reveal', now, rng); // timer runs out
    expect(getExtras(s).challenges.find((c) => c.id === 'c>d')?.status).toBe('expired');
    expect(() => respondChallenge(s, 'd', 'c>d', true, now.t)).toThrow('WRONG_PHASE');
  });

  it('a cancelled game refunds the duel', () => {
    let { s, now } = bettingEvening();
    s = sendChallenge(s, 'a', 'b', 100);
    s = respondChallenge(s, 'b', 'a>b', true, now.t);
    s = cancelGame(s, now.t);
    expect(s.economy.wallets.a).toBe(STARTING_CHIPS);
    expect(s.economy.wallets.b).toBe(STARTING_CHIPS);
    expect(s.lastResult!.extras!.challenges[0].status).toBe('refunded');
  });
});

describe('M6 audience bets', () => {
  it('only non-bettors, only in the window after the reveal, 10..50, once', () => {
    let { s, now, rng } = bettingEvening();
    s = placeBet(s, 'a', 100, true, now.t);
    s = placeBet(s, 'b', 0, true, now.t);
    s = placeBet(s, 'c', 0, true, now.t);
    s = placeBet(s, 'd', 0, true, now.t); // all locked → reveal
    expect(s.phase).toBe('reveal');
    expect(canAudienceBet(s, 'a', now.t)).toBe(false); // bettor
    expect(() => placeAudienceBet(s, 'b', 'b', 10, now.t)).toThrow('BAD_TARGET');
    expect(() => placeAudienceBet(s, 'b', 'a', 60, now.t)).toThrow('BAD_AMOUNT');
    s = placeAudienceBet(s, 'b', 'a', 20, now.t);
    s = placeAudienceBet(s, 'c', 'd', 30, now.t);
    expect(() => placeAudienceBet(s, 'b', 'c', 20, now.t)).toThrow('CLOSED');
    s = toPhase(s, 'playing', now, rng);
    now.t += 30_000; // window closed
    expect(() => placeAudienceBet(s, 'd', 'a', 20, now.t)).toThrow('CLOSED');
    s = finishGame(s, [['a'], ['b'], ['c'], ['d']], now.t);
    const r = s.lastResult!.extras!.audience!;
    expect(r.payouts).toEqual({ b: 50, c: 0 });
    expect(s.economy.wallets.b).toBe(STARTING_CHIPS + 30);
    expect(s.economy.wallets.c).toBe(STARTING_CHIPS - 30);
    expect(checkBalance(s.economy).ok).toBe(true);
  });
});

describe('M6 acceptance: extras never break the economy', () => {
  it('random evenings with duels and audience bets stay balanced, with refreshes', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const rng = seeded(seed * 7);
      const now = { t: T0 };
      const ids = Array.from({ length: 2 + (seed % 7) }, (_, i) => `p${i}`);
      let s = startEvening(createEvening(), ids, T0, rng, {
        gamePool: ['coin_flip'],
        totalGames: 4,
      });
      const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
      const attempt = (f: () => EveningState) => {
        try {
          s = f();
        } catch {
          /* invalid random action: ignored, like the host does */
        }
      };

      for (let step = 0; step < 500 && s.phase !== 'finished'; step++) {
        if (rng() < 0.1) s = JSON.parse(JSON.stringify(s));
        if (s.phase === 'betting') {
          if (rng() < 0.5)
            attempt(() => sendChallenge(s, pick(ids), pick(ids), pick([...CHALLENGE_AMOUNTS])));
          const pending = getExtras(s).challenges.filter((c) => c.status === 'pending');
          if (pending.length && rng() < 0.6) {
            const c = pick(pending);
            attempt(() => respondChallenge(s, c.toId, c.id, rng() < 0.7, now.t));
          }
          const id = pick(ids);
          const w = toWalletState(s, id);
          if (w.lockedBet === null && w.maxBet > 0 && rng() < 0.4)
            attempt(() => placeBet(s, id, rng() < 0.4 ? 0 : w.minBet, true, now.t));
        }
        if (s.phase === 'reveal' || s.phase === 'playing') {
          if (rng() < 0.5)
            attempt(() =>
              placeAudienceBet(s, pick(ids), pick(ids), 10 + Math.floor(rng() * 41), now.t),
            );
        }
        if (s.phase === 'playing' && rng() < 0.3) {
          s =
            rng() < 0.1
              ? cancelGame(s, now.t)
              : finishGame(s, generateDummyRanking(ids, rng), now.t);
        }
        if (s.phase === 'wheel' && s.wheel.current?.status === 'waiting' && rng() < 0.5)
          s = spinWheel(s, s.wheel.current.playerId, now.t, rng);
        if (s.phase !== 'playing' && s.phaseEndsAt !== null && rng() < 0.5) {
          now.t = Math.max(now.t, s.phaseEndsAt);
          s = tick(s, now.t, ctx(rng));
        } else if (s.phase === 'reveal' || s.phase === 'playing') {
          now.t += 1000;
          if (s.phase === 'reveal' && s.phaseEndsAt !== null && now.t >= s.phaseEndsAt)
            s = tick(s, now.t, ctx(rng));
        }
        expect(checkBalance(s.economy).ok).toBe(true);
        expect(Object.values(s.economy.wallets).every((v) => v >= 0)).toBe(true);
      }
      expect(s.phase).toBe('finished');
      expect(Object.keys(s.economy.escrow)).toHaveLength(0);
    }
  });
});
