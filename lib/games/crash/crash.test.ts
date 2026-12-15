import { describe, expect, it } from 'vitest';
import { checkBalance, CRASH_MAX_MULTIPLIER, houseProfit } from '@/lib/economy';
import { createEvening, gameAction, hostPickGame, startEvening, tick } from '@/lib/evening';
import { playEvening, refresh, seeded } from '@/lib/evening/simulate';
import { crashPayout, drawCrashPoint, msToReach, multiplierAt } from './engine';
import { crashModule, CrashState, startCrash } from './module';

const T0 = 1_700_000_000_000;
const ALL = () => true;

describe('crash math', () => {
  it('100,000 rounds: 3% explode at take-off, and cashing at any target returns ~97%', () => {
    const rng = seeded(11);
    const N = 100_000;
    const raws = Array.from({ length: N }, () => 0.97 / (1 - rng()));
    const instant = raws.filter((r) => r < 1).length / N;
    expect(instant).toBeGreaterThan(0.027);
    expect(instant).toBeLessThan(0.033);
    const points = Array.from({ length: N }, () => drawCrashPoint(rng));
    // Shown as 1.00×: the 3% that explode at once, plus ~1% that die before 1.01×.
    const atOne = points.filter((p) => p === 1).length / N;
    expect(atOne).toBeCloseTo(1 - 0.97 / 1.01, 2);
    for (const target of [1.5, 2, 3, 10]) {
      const back = points.reduce((sum, p) => sum + (p >= target ? target : 0), 0) / N;
      expect(back).toBeGreaterThan(0.95);
      expect(back).toBeLessThan(0.99);
    }
    // Staying in to the cap also returns ~97% (2% of rounds reach 50×).
    expect(Math.max(...points)).toBe(CRASH_MAX_MULTIPLIER);
  });

  it('the house edge holds for a mixed table over 100,000 rounds', () => {
    const rng = seeded(12);
    let staked = 0;
    let paid = 0;
    for (let i = 0; i < 100_000; i++) {
      const p = drawCrashPoint(rng);
      const target = [1.2, 1.5, 2, 5, 50][i % 5];
      staked += 100;
      paid += p >= target ? crashPayout(100, target) : 0;
    }
    const edge = 1 - paid / staked;
    expect(edge).toBeGreaterThan(0.015);
    expect(edge).toBeLessThan(0.045);
  });

  it('growth: 1.00× at take-off, 2× after ~9 s, 10× after ~29 s; msToReach is exact', () => {
    expect(multiplierAt(0)).toBe(1);
    expect(multiplierAt(8_800)).toBeGreaterThanOrEqual(2);
    expect(multiplierAt(8_600)).toBeLessThan(2);
    expect(multiplierAt(29_000)).toBeCloseTo(10, 1);
    for (const m of [1.01, 1.5, 2, 3.41, 10, 50]) {
      expect(multiplierAt(msToReach(m))).toBeGreaterThanOrEqual(m);
      expect(multiplierAt(msToReach(m) - 2)).toBeLessThan(m);
    }
    expect(crashPayout(100, 2.47)).toBe(247);
    expect(crashPayout(33, 1.5)).toBe(49);
  });
});

/** A round in flight with a known crash point. */
function flying(crashPoint: number) {
  const rng = seeded(1);
  const wallets = { a: 1000, b: 1000, c: 1000 };
  let s = startCrash(['a', 'b', 'c'], T0, rng, wallets);
  s = { ...s, crashPoint };
  const ctx = (now: number) => ({ now, rng, isConnected: ALL, wallets });
  s = crashModule.onAction(s, 'a', { type: 'bet', amount: 100 }, ctx(T0 + 100));
  s = crashModule.onAction(s, 'b', { type: 'bet', amount: 200, auto: 2 }, ctx(T0 + 200));
  s = crashModule.onAction(s, 'c', { type: 'bet', amount: 50 }, ctx(T0 + 300));
  expect(s.stage).toBe('launch'); // everyone bet: no need to wait
  const launchEnds = s.stageEndsAt;
  s = crashModule.onTick({ ...s, effects: [] }, ctx(launchEnds));
  // A 1.00× round explodes right at take-off.
  expect(s.stage).toBe(crashPoint === 1 ? 'crashed' : 'flying');
  return { s, ctx, launchEnds };
}

describe('crash round', () => {
  it('manual cash-out pays bet × multiplier on the host clock; auto pays exactly its target', () => {
    let { s, ctx } = flying(3.41);
    const at = s.flyStart + msToReach(1.5) + 10;
    s = crashModule.onAction(s, 'a', { type: 'cashout' }, ctx(at));
    expect(s.cashed.a.mult).toBe(multiplierAt(at - s.flyStart));
    expect(s.cashed.a.payout).toBe(crashPayout(100, s.cashed.a.mult));
    // The host ticks late (after 2.5×): the auto still pays at 2.00×.
    s = crashModule.onTick(s, ctx(s.flyStart + msToReach(2.5)));
    expect(s.cashed.b).toEqual({ mult: 2, payout: 400 });
    // Explosion at 3.41×: c loses.
    s = crashModule.onTick(s, ctx(s.stageEndsAt));
    expect(s.stage).toBe('crashed');
    expect(s.history).toEqual([3.41]);
    const settles = s.effects!.filter((e) => e.op === 'settle');
    expect(settles.find((e) => e.playerId === 'c')?.amount).toBe(0);
  });

  it('a "קח!" at or after the explosion is always rejected', () => {
    const { s, ctx } = flying(1.8);
    expect(() => crashModule.onAction(s, 'a', { type: 'cashout' }, ctx(s.stageEndsAt))).toThrow();
    expect(() =>
      crashModule.onAction(s, 'a', { type: 'cashout' }, ctx(s.stageEndsAt + 5000)),
    ).toThrow();
    const ok = crashModule.onAction(s, 'a', { type: 'cashout' }, ctx(s.stageEndsAt - 50));
    expect(ok.cashed.a.mult).toBeLessThan(1.8);
  });

  it('an auto target above the crash point loses; one below wins even if nobody ticks in time', () => {
    let { s, ctx } = flying(1.9);
    s = crashModule.onTick(s, ctx(s.flyStart + 60_000)); // TV was frozen for a minute
    expect(s.stage).toBe('crashed');
    expect(s.cashed.b).toBeUndefined(); // b wanted 2.00×
    const { s: s2, ctx: ctx2 } = flying(2.0);
    const after = crashModule.onTick(s2, ctx2(s2.flyStart + 60_000));
    expect(after.cashed.b).toEqual({ mult: 2, payout: 400 }); // reaching 2.00× counts
  });

  it('the 50× cap pays everyone still in; a 1.00× round crashes at take-off', () => {
    let { s, ctx } = flying(50);
    s = crashModule.onTick(s, ctx(s.stageEndsAt));
    expect(s.cashed.a).toEqual({ mult: 50, payout: 5000 });
    expect(s.cashed.c).toEqual({ mult: 50, payout: 2500 });
    const { s: z, ctx: zc, launchEnds } = flying(1);
    expect(z.history).toEqual([1]);
    expect(Object.keys(z.cashed)).toEqual([]);
    expect(() => crashModule.onAction(z, 'a', { type: 'cashout' }, zc(launchEnds))).toThrow();
  });

  it('the crash point never shows in the public or private view before the explosion', () => {
    const { s } = flying(7.77);
    for (const st of [s, { ...s, stage: 'betting' as const }, { ...s, stage: 'launch' as const }]) {
      const pub = crashModule.publicView(st, s.flyStart + 1000);
      expect(pub.crashedAt).toBeNull();
      expect(JSON.stringify(pub)).not.toContain('7.77');
      expect(JSON.stringify(crashModule.privateView(st, 'a', 0))).not.toContain('7.77');
    }
  });

  it('bets respect the cap and the wallet; one bet a round', () => {
    const rng = seeded(2);
    const wallets = { a: 1000, b: 150 };
    const s = startCrash(['a', 'b'], T0, rng, wallets);
    const ctx = { now: T0, rng, isConnected: ALL, wallets };
    expect(() => crashModule.onAction(s, 'a', { type: 'bet', amount: 301 }, ctx)).toThrow();
    expect(() => crashModule.onAction(s, 'a', { type: 'bet', amount: 5 }, ctx)).toThrow();
    const ok = crashModule.onAction(s, 'b', { type: 'bet', amount: 150 }, ctx); // all-in under 200
    expect(ok.bets.b).toBe(150);
    expect(() => crashModule.onAction(ok, 'b', { type: 'bet', amount: 10 }, ctx)).toThrow();
  });
});

describe('crash in the evening', () => {
  it('a locked bet survives a disconnect and a TV refresh mid-flight; the auto still cashes', () => {
    const rng = seeded(4);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      chooser: 'host',
      gamePool: ['coin_flip', 'crash'],
    });
    s = hostPickGame(s, 'crash', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    expect(s.phase).toBe('playing');
    const now = T0 + 3000;
    s = gameAction(s, 'a', { type: 'bet', amount: 100, auto: 1.2 }, now, rng);
    s = gameAction(s, 'b', { type: 'bet', amount: 100 }, now, rng);
    expect(s.economy.wallets.a).toBe(900);
    const g = s.game as CrashState;
    // Force a crash point above the auto target for the test.
    s = { ...s, game: { ...g, crashPoint: 4 } as CrashState };
    s = refresh(s); // TV refresh
    const bOffline = (id: string) => id !== 'b';
    let t = now;
    for (let i = 0; i < 50 && (s.game as CrashState).round === 1; i++) {
      t += 500;
      s = tick(s, t, { rng, isConnected: bOffline });
      if (i === 10) s = refresh(s);
    }
    expect(s.economy.wallets.a).toBe(900 + 120);
    expect(s.economy.wallets.b).toBe(900); // stayed in and lost
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('full evenings with crash stay balanced; the ledger knows the house result', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { final, history } = playEvening(['a', 'b', 'c', 'd', 'e', 'f'], 3, seed, {
        config: { chooser: 'host', gamePool: ['crash', 'coin_flip', 'trivia'] },
        vote: (_, s) => (s.gameNumber === 2 ? 'trivia' : 'crash'),
        refreshEveryStep: seed % 3 === 0,
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
      const crashResults = history.filter(
        (h) => h.phase === 'results' && h.lastResult?.gameId === 'crash',
      );
      expect(crashResults.length).toBeGreaterThan(0);
      expect(Number.isInteger(houseProfit(final.economy))).toBe(true);
    }
  });
});

describe('crash late bets', () => {
  it('a bet still lands in the launch countdown, but not once it flies', () => {
    const rng = seeded(5);
    const wallets = { a: 1000, b: 1000 };
    const bOff = (id: string) => id !== 'b';
    let s = startCrash(['a', 'b'], T0, rng, wallets);
    s = crashModule.onAction(
      s,
      'a',
      { type: 'bet', amount: 50 },
      { now: T0, rng, isConnected: bOff, wallets },
    );
    expect(s.stage).toBe('launch'); // b looked offline
    s = crashModule.onAction(
      s,
      'b',
      { type: 'bet', amount: 60 },
      { now: T0 + 500, rng, isConnected: bOff, wallets },
    );
    expect(s.bets.b).toBe(60);
    expect(s.stage).toBe('launch');
    s = crashModule.onTick(
      { ...s, effects: [] },
      { now: s.stageEndsAt, rng, isConnected: ALL, wallets },
    );
    if (s.stage === 'flying')
      expect(() =>
        crashModule.onAction(
          s,
          'b',
          { type: 'bet', amount: 60 },
          { now: s.flyStart + 10, rng, isConnected: ALL, wallets },
        ),
      ).toThrow();
  });
});
