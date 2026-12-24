/**
 * Stage 2, M7: end-to-end scenarios over the real coin-flip game (see simulate.ts:
 * every step is checked for balance).
 */
import { describe, expect, it } from 'vitest';
import { STARTING_CHIPS } from '@/lib/economy';
import { seededRng } from '@/lib/random';
import {
  createEvening,
  hostPickGame,
  hostStartGame,
  lateJoinChips,
  placeBet,
  queueLateJoin,
  startEvening,
  tick,
  toPublicEvening,
} from './index';
import { granted, ids, injected, playEvening, refresh, totalChips } from './simulate';

describe('M7: full evenings', () => {
  it('6 phones, 5 coin-flip games: every chip accounted for, escrow empty at the end', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { final, history } = playEvening(ids(6), 5, seed);
      expect(final.gameNumber).toBe(5);
      expect(history.filter((h) => h.phase === 'results' && h.lastResult).length).toBeGreaterThan(
        0,
      );
      expect(totalChips(final)).toBe(6 * STARTING_CHIPS + injected(final));
      expect(
        Object.values(final.economy.escrow).every((p) => Object.values(p).every((v) => v === 0)),
      ).toBe(true);
    }
  });

  it('10 phones, 6 games: balanced and nobody below zero', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const { final, history } = playEvening(ids(10), 6, seed);
      for (const h of history)
        for (const w of Object.values(h.economy.wallets)) expect(w).toBeGreaterThanOrEqual(0);
      expect(totalChips(final)).toBe(granted(final) + injected(final));
      // Stage 4: no "all or nothing" doubling in the last game.
      const finalBetting = history.find((h) => h.phase === 'betting' && h.gameNumber === 6)!;
      expect(finalBetting.round!.capMultiplier).toBe(1);
    }
  });

  it('a TV refresh after every step changes nothing (same seed → same evening)', () => {
    const plain = playEvening(ids(6), 4, 42);
    const refreshed = playEvening(ids(6), 4, 42, { refreshEveryStep: true });
    expect(refreshed.final.economy.wallets).toEqual(plain.final.economy.wallets);
    expect(refreshed.final.economy.ledger).toEqual(plain.final.economy.ledger);
  });
});

describe('M7: scenarios from the plan', () => {
  it('disconnect during betting: an unlocked player is "not betting", a locked bet stays', () => {
    // p1 locks 100 then drops; p2 drags the slider to 100 without locking, then drops.
    let gone = false;
    const { history } = playEvening(ids(6), 1, 3, {
      bet: (id) => (id === 'p2' ? null : 100),
      connected: (id) => !(gone && (id === 'p1' || id === 'p2')),
      onStep: (s) => {
        if (s.phase === 'betting' && !gone && s.round && 'p1' in s.round.locked) {
          s = placeBet(s, 'p2', 100, false, s.phaseEndsAt! - 5000);
          expect(s.round!.drafts.p2).toBe(100);
          gone = true;
        }
        return s;
      },
    });
    const result = history.find((h) => h.phase === 'results')!.lastResult!;
    expect(result.bets.p1).toBe(100);
    expect(result.bets.p2 ?? 0).toBe(0);
  });

  it('TV refresh right after the lock: the reveal shows the same locked bets', () => {
    let checked = false;
    playEvening(ids(6), 1, 8, {
      bet: (id) => Number(id.slice(1)) * 20,
      onStep: (s) => {
        if (s.phase === 'reveal' && !checked) {
          checked = true;
          const before = toPublicEvening(s, s.phaseEndsAt! - 1).betting!.amounts;
          const after = toPublicEvening(refresh(s), s.phaseEndsAt! - 1).betting!.amounts;
          expect(after).toEqual(before);
          expect(before).toEqual({ p1: 20, p2: 40, p3: 60, p4: 80, p5: 100, p6: 120 });
        }
        return s;
      },
    });
    expect(checked).toBe(true);
  });

  it('full bankruptcy: an all-in loser hits 0, spins the wheel, and is back in the game', () => {
    // p1 bets the maximum every game and never guesses (0 points, always last).
    const { final, history } = playEvening(ids(6), 10, 11, {
      bet: () => 'max', // everyone bets big, so p1 really loses what they put in
      guess: (id) => (id === 'p1' ? null : Number(id.slice(1)) % 2 ? 'heads' : 'tails'),
    });
    expect(history.some((h) => h.economy.wallets.p1 === 0)).toBe(true);
    expect(history.some((h) => h.phase === 'wheel' && h.wheel.current?.playerId === 'p1')).toBe(
      true,
    );
    const spins = final.economy.ledger.filter(
      (e) => e.type === 'wheel_spin' && e.playerId === 'p1',
    );
    expect(spins.length).toBeGreaterThan(0);
    expect(final.wheel.spinsUsed.p1).toBe(spins.length);
    expect(spins.length).toBeLessThanOrEqual(3);
    // After the wheel p1 is in the next game again (bets if the wheel paid out).
    const afterWheel = history.findIndex((h) => h.phase === 'wheel');
    expect(
      history.slice(afterWheel).some((h) => h.phase === 'betting' && h.playerIds.includes('p1')),
    ).toBe(true);
    // Wheel chips are the only chips added beyond the grants.
    expect(totalChips(final)).toBe(granted(final) + injected(final));
  });

  it('a player who joins mid-evening waits for the next game, then plays with the table average', () => {
    let queuedAt = -1;
    let expectChips = 0;
    const { final, history } = playEvening(ids(5), 4, 21, {
      onStep: (s) => {
        if (queuedAt < 0 && s.phase === 'playing' && s.gameNumber === 2) {
          queuedAt = s.gameNumber;
          const q = queueLateJoin(s, 'late');
          expect(q.pendingIds).toEqual(['late']);
          expect('late' in q.economy.wallets).toBe(false); // not during this game
          return q;
        }
        if (s.pendingIds?.length && s.phase !== 'betting') expectChips = lateJoinChips(s);
        return s;
      },
    });
    const firstBetting = history.find(
      (h) => h.phase === 'betting' && h.playerIds.includes('late'),
    )!;
    expect(firstBetting.gameNumber).toBe(3);
    expect(
      firstBetting.economy.ledger.find((e) => e.type === 'grant' && e.playerId === 'late')!.amount,
    ).toBe(expectChips);
    expect(expectChips).toBeLessThanOrEqual(STARTING_CHIPS);
    expect(final.lastResult!.ranking.flat()).toContain('late');
    expect(totalChips(final)).toBe(granted(final) + injected(final));
  });

  it('players who join while the host is picking open the games that need more players', () => {
    const all = () => true;
    const ctx = { rng: seededRng(3), isConnected: all };
    let s = startEvening(createEvening(), ids(2), 1000, ctx.rng, {
      totalGames: 0,
      waitForPlayers: true,
      chooser: 'host',
      rulesGate: true,
    });
    s = tick(s, 1100, ctx);
    expect(s.choice!.disabled!.soccer).toBeTruthy();
    s = queueLateJoin(queueLateJoin(s, 'late1'), 'late2');
    s = tick(s, 1200, ctx);
    expect(s.playerIds).toEqual([...ids(2), 'late1', 'late2']);
    expect(s.pendingIds).toEqual([]);
    expect(s.economy.wallets.late1).toBe(STARTING_CHIPS);
    expect(s.choice!.disabled!.soccer).toBeUndefined();
    s = hostStartGame(hostPickGame(s, 'soccer', 1300), 1400, ctx.rng, all);
    expect((s.game as unknown as { playerIds: string[] }).playerIds).toHaveLength(4);
    expect(totalChips(s)).toBe(granted(s) + injected(s));
  });

  it('multi-way tie: everyone guesses the same → all tied, every bet comes back', () => {
    const { history } = playEvening(ids(6), 1, 5, { bet: () => 100, guess: () => 'heads' });
    const r = history.find((h) => h.phase === 'results')!.lastResult!;
    expect(r.ranking).toHaveLength(1);
    for (const id of ids(6)) expect(r.payouts[id]).toBe(100);
  });

  it('three-way tie on top among 6 bettors shares the 3 paid places equally', () => {
    // p1–p3 always right, p4–p6 always wrong → k = 3, top group of 3 shares places 1–3.
    const { history } = playEvening(ids(6), 1, 6, {
      bet: () => 100,
      // Over 3 flips one trio scores h, the other 3 − h, so one trio is always on top.
      guess: (id) => (Number(id.slice(1)) <= 3 ? 'heads' : 'tails'),
    });
    const r = history.find((h) => h.phase === 'results')!.lastResult!;
    expect(r.ranking).toHaveLength(2);
    const top = r.ranking[0];
    expect(top).toHaveLength(3);
    for (const id of top) expect(r.payouts[id]).toBe(200);
  });

  it('single bettor gets the bet back', () => {
    const { history } = playEvening(ids(6), 1, 9, { bet: (id) => (id === 'p4' ? 150 : null) });
    const r = history.find((h) => h.phase === 'results')!.lastResult!;
    expect(r.bets).toEqual({ p4: 150 });
    expect(r.payouts.p4).toBe(150);
  });
});
