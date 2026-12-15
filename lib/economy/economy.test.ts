import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  buildPotLayers,
  buyIn,
  canEnterPureGame,
  cashOutTable,
  checkBalance,
  confirmBet,
  createEconomy,
  distributeRankedPot,
  draftBet,
  EconomyError,
  EconomyState,
  FINAL_GAME_CAP_MULTIPLIER,
  getBalance,
  getBetCap,
  getMinBet,
  injectChips,
  lockRound,
  openBettingRound,
  refundRound,
  settleRankedRound,
  splitLayer,
  STARTING_CHIPS,
  validateBet,
} from './index';

const NOW = 1_700_000_000_000;

function economyWith(ids: string[]): EconomyState {
  return ids.reduce((s, id) => addPlayer(s, id, NOW), createEconomy());
}

function sum(record: Record<string, number>): number {
  return Object.values(record).reduce((a, b) => a + b, 0);
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(EconomyError);
    expect((e as EconomyError).code).toBe(code);
    return;
  }
  throw new Error(`expected EconomyError ${code}`);
}

describe('M1.1 wallets and caps', () => {
  it('starts every player with 1,000 chips and logs the grant', () => {
    const s = economyWith(['a', 'b']);
    expect(getBalance(s, 'a')).toBe(STARTING_CHIPS);
    expect(s.ledger.filter((e) => e.type === 'grant')).toHaveLength(2);
    expect(checkBalance(s).ok).toBe(true);
    expectCode(() => addPlayer(s, 'a', NOW), 'PLAYER_EXISTS');
  });

  it('applies the dynamic cap table', () => {
    expect(getBetCap(1000)).toBe(300); // >600 → 30%
    expect(getBetCap(601)).toBe(180);
    expect(getBetCap(600)).toBe(300); // 200–600 → 50%
    expect(getBetCap(200)).toBe(100);
    expect(getBetCap(199)).toBe(199); // <200 → all-in
    expect(getBetCap(0)).toBe(0);
  });

  it('stage 4: the final game no longer raises the cap', () => {
    expect(FINAL_GAME_CAP_MULTIPLIER).toBe(1);
    expect(getBetCap(1000, FINAL_GAME_CAP_MULTIPLIER)).toBe(300);
    expect(getBetCap(500, 2)).toBe(500);
  });

  it('min bet is 10, or the whole wallet below 10', () => {
    expect(getMinBet(1000)).toBe(10);
    expect(getMinBet(7)).toBe(7);
    expect(getMinBet(0)).toBe(0);
  });

  it('validates amount, player, eligibility and game kind', () => {
    const s = economyWith(['a', 'b']);
    const round = openBettingRound(s, 'r1', { eligible: ['a'] });
    expect(validateBet(s, round, 'a', 100)).toEqual({ ok: true });
    expect(validateBet(s, round, 'a', 0)).toEqual({ ok: true });
    expect(validateBet(s, round, 'a', 5)).toEqual({ ok: false, reason: 'BELOW_MIN_BET' });
    expect(validateBet(s, round, 'a', 301)).toEqual({ ok: false, reason: 'ABOVE_CAP' });
    expect(validateBet(s, round, 'a', 10.5)).toEqual({ ok: false, reason: 'INVALID_AMOUNT' });
    expect(validateBet(s, round, 'b', 100)).toEqual({ ok: false, reason: 'NOT_ELIGIBLE' });
    expect(validateBet(s, round, 'zz', 100)).toEqual({ ok: false, reason: 'UNKNOWN_PLAYER' });
    expectCode(() => openBettingRound(s, 'r2', { kind: 'pure' }), 'WRONG_GAME_KIND');
  });
});

describe('M1.2 pot distribution (examples from the plan)', () => {
  it('8 bettors, pot of 1,000 → 400 / 300 / 200 / 100', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const bets = Object.fromEntries(ids.map((id) => [id, 125]));
    const { payouts } = distributeRankedPot(
      bets,
      ids.map((id) => [id]),
    );
    expect(payouts).toEqual({ a: 400, b: 300, c: 200, d: 100, e: 0, f: 0, g: 0, h: 0 });
  });

  it('single bettor gets their bet back', () => {
    expect(distributeRankedPot({ a: 250 }, [['b'], ['a']]).payouts).toEqual({ a: 250 });
  });

  it('2–3 bettors: winner takes all', () => {
    expect(distributeRankedPot({ a: 50, b: 50 }, [['b'], ['a']]).payouts).toEqual({ a: 0, b: 100 });
    expect(distributeRankedPot({ a: 50, b: 50, c: 50 }, [['c'], ['a'], ['b']]).payouts).toEqual({
      a: 0,
      b: 0,
      c: 150,
    });
  });

  it('builds side-pot layers from different bet sizes', () => {
    const layers = buildPotLayers({ a: 100, b: 100, c: 300, d: 300, e: 0 });
    expect(layers).toEqual([
      { perPlayer: 100, total: 400, participants: ['a', 'b', 'c', 'd'] },
      { perPlayer: 200, total: 400, participants: ['c', 'd'] },
    ]);
  });

  it('side pots: a small bettor cannot win the chips above their level', () => {
    // Layer 1 (400, 4 players, k=2 → 2:1): a=266+1, c=133. Layer 2 (400, c & d): c wins all.
    const { payouts, layers } = distributeRankedPot({ a: 100, b: 100, c: 300, d: 300 }, [
      ['a'],
      ['c'],
      ['b'],
      ['d'],
    ]);
    expect(layers[0].payouts).toEqual({ a: 267, b: 0, c: 133, d: 0 });
    expect(layers[1].payouts).toEqual({ c: 400, d: 0 });
    expect(payouts).toEqual({ a: 267, b: 0, c: 533, d: 0 });
  });

  it('tie for first shares the prizes of both places', () => {
    const { payouts } = distributeRankedPot({ a: 100, b: 100, c: 100, d: 100 }, [
      ['a', 'b'],
      ['c'],
      ['d'],
    ]);
    expect(payouts).toEqual({ a: 200, b: 200, c: 0, d: 0 });
  });

  it('multi-way tie straddling the paid cutoff shares only the paid places', () => {
    // 6 × 100, k=3 weights 3/2/1. c,d,e occupy places 3–5 → share place 3 (100) → 33 each, 1 left to a.
    const bets = { a: 100, b: 100, c: 100, d: 100, e: 100, f: 100 };
    const { payouts } = distributeRankedPot(bets, [['a'], ['b'], ['c', 'd', 'e'], ['f']]);
    expect(payouts).toEqual({ a: 301, b: 200, c: 33, d: 33, e: 33, f: 0 });
  });

  it('everyone tied gets their bet back', () => {
    const { payouts } = distributeRankedPot({ a: 40, b: 40, c: 40 }, [['a', 'b', 'c']]);
    expect(payouts).toEqual({ a: 40, b: 40, c: 40 });
  });

  it('remainder goes to first place', () => {
    // 5 × 13 = 65, k=2 → 43.33 / 21.67 → 43 / 21, remainder 1 → first.
    const bets = { a: 13, b: 13, c: 13, d: 13, e: 13 };
    const { payouts } = distributeRankedPot(bets, [['a'], ['b'], ['c'], ['d'], ['e']]);
    expect(payouts).toEqual({ a: 44, b: 21, c: 0, d: 0, e: 0 });
  });

  it('remainder inside a tied first place is spread round-robin', () => {
    expect(splitLayer(101, ['a', 'b', 'c'], [['a', 'b'], ['c']])).toEqual({ a: 51, b: 50, c: 0 });
  });

  it('bettors missing from the ranking are tied for last', () => {
    const { payouts } = distributeRankedPot({ a: 100, b: 100, c: 100, d: 100 }, [['b'], ['a']]);
    expect(payouts).toEqual({ a: 133, b: 267, c: 0, d: 0 });
  });

  it('being in the top half does not guarantee profit', () => {
    // 8 bettors, a bets 300 and finishes 4th (still top half): 80 from the main
    // layer + its own 200 back from the solo side layer = 280 → net −20.
    const bets = { a: 300, b: 100, c: 100, d: 100, e: 100, f: 100, g: 100, h: 100 };
    const { net } = distributeRankedPot(bets, [
      ['b'],
      ['c'],
      ['d'],
      ['a'],
      ['e'],
      ['f'],
      ['g'],
      ['h'],
    ]);
    expect(net.a).toBe(-20);
  });
});

describe('M1.2 betting round life cycle', () => {
  it('locks bets: no change, no cancel after confirmation', () => {
    let s = economyWith(['a', 'b']);
    let round = openBettingRound(s, 'r1');
    round = draftBet(s, round, 'a', 50);
    round = draftBet(s, round, 'a', 120); // drafts may change freely
    ({ state: s, round } = confirmBet(s, round, 'a', 120, NOW));
    expect(getBalance(s, 'a')).toBe(880);
    expect(s.escrow.r1.a).toBe(120);
    expectCode(() => draftBet(s, round, 'a', 10), 'ALREADY_CONFIRMED');
    expectCode(() => confirmBet(s, round, 'a', 0, NOW), 'ALREADY_CONFIRMED');

    ({ state: s, round } = lockRound(s, round, NOW));
    expect(round.status).toBe('locked');
    expectCode(() => draftBet(s, round, 'b', 10), 'ROUND_LOCKED');
  });

  it('timer end: auto-locks connected drafts, drops disconnected ones', () => {
    let s = economyWith(['a', 'b', 'c']);
    let round = openBettingRound(s, 'r1');
    round = draftBet(s, round, 'a', 100);
    round = draftBet(s, round, 'b', 100);
    ({ state: s, round } = confirmBet(s, round, 'c', 100, NOW));
    ({ state: s, round } = lockRound(s, round, NOW, (id) => id !== 'b'));
    expect(round.locked).toEqual({ a: 100, c: 100 });
    expect(getBalance(s, 'b')).toBe(1000);
  });

  it('a confirmed bet survives a disconnect at lock time', () => {
    let s = economyWith(['a', 'b']);
    let round = openBettingRound(s, 'r1');
    ({ state: s, round } = confirmBet(s, round, 'a', 200, NOW));
    ({ state: s, round } = lockRound(s, round, NOW, () => false));
    expect(round.locked).toEqual({ a: 200 });
  });

  it('settles by ranking, credits wallets, closes escrow, stays balanced', () => {
    let s = economyWith(['a', 'b', 'c', 'd', 'x']);
    let round = openBettingRound(s, 'r1');
    for (const id of ['a', 'b', 'c', 'd'])
      ({ state: s, round } = confirmBet(s, round, id, 100, NOW));
    ({ state: s, round } = lockRound(s, round, NOW));
    const settled = settleRankedRound(s, round, [['x'], ['d'], ['c'], ['b'], ['a']], NOW);
    s = settled.state;
    // x did not bet: it won the game but does not touch the pot.
    expect(getBalance(s, 'x')).toBe(1000);
    expect(getBalance(s, 'd')).toBe(900 + 267);
    expect(getBalance(s, 'c')).toBe(900 + 133);
    expect(s.escrow.r1).toBeUndefined();
    expect(settled.round.status).toBe('settled');
    expect(s.ledger.filter((e) => e.type === 'payout')).toHaveLength(4);
    expect(checkBalance(s)).toEqual({ ok: true, expected: 5000, actual: 5000 });
    expectCode(() => settleRankedRound(s, settled.round, [], NOW), 'ROUND_NOT_LOCKED');
  });

  it('refund returns every stake', () => {
    let s = economyWith(['a', 'b']);
    let round = openBettingRound(s, 'r1');
    ({ state: s, round } = confirmBet(s, round, 'a', 150, NOW));
    ({ state: s, round } = lockRound(s, round, NOW));
    ({ state: s, round } = refundRound(s, round, NOW));
    expect(getBalance(s, 'a')).toBe(1000);
    expect(round.status).toBe('refunded');
  });
});

describe('M1.2 pure gambling tables', () => {
  it('buy-in in, remaining stacks out, nothing created', () => {
    let s = economyWith(['a', 'b', 'c']);
    s = buyIn(s, 't1', 'a', 200, NOW);
    s = buyIn(s, 't1', 'b', 300, NOW);
    expect(getBalance(s, 'a')).toBe(800);
    expectCode(() => cashOutTable(s, 't1', { a: 600, b: 0 }, NOW), 'BAD_SETTLEMENT');
    expectCode(() => cashOutTable(s, 't1', { a: 500, c: 0 }, NOW), 'BAD_SETTLEMENT');
    s = cashOutTable(s, 't1', { a: 450, b: 50 }, NOW);
    expect(getBalance(s, 'a')).toBe(1250);
    expect(getBalance(s, 'b')).toBe(750);
    expect(s.escrow.t1).toBeUndefined();
    expect(checkBalance(s).ok).toBe(true);
  });

  it('bankrupt players cannot enter', () => {
    let s = economyWith(['a', 'b']);
    s = buyIn(s, 't1', 'a', 1000, NOW);
    s = buyIn(s, 't1', 'b', 100, NOW);
    s = cashOutTable(s, 't1', { a: 0, b: 1100 }, NOW);
    expect(canEnterPureGame(s, 'a')).toBe(false);
    expectCode(() => buyIn(s, 't2', 'a', 10, NOW), 'INSUFFICIENT_FUNDS');
  });
});

describe('M1.3 ledger and balance check', () => {
  it('wheel injections are the only explained way to add chips', () => {
    let s = economyWith(['a']);
    s = injectChips(s, 'a', 100, NOW, { slice: 3 });
    expect(checkBalance(s)).toEqual({ ok: true, expected: 1100, actual: 1100 });
    expect(s.ledger.map((e) => e.type)).toEqual(['grant', 'wheel_spin', 'wheel_injection']);
    s = injectChips(s, 'a', 0, NOW);
    expect(s.ledger.at(-1)?.type).toBe('wheel_spin');
  });

  it('detects chips that appear without a ledger entry', () => {
    const s = economyWith(['a']);
    const tampered = { ...s, wallets: { a: 1001 } };
    expect(checkBalance(tampered)).toEqual({ ok: false, expected: 1000, actual: 1001 });
  });

  it('every entry has a sequence, time, player, amount and type', () => {
    let s = economyWith(['a', 'b']);
    let round = openBettingRound(s, 'r1');
    ({ state: s, round } = confirmBet(s, round, 'a', 100, NOW + 5));
    for (const e of s.ledger) {
      expect(e).toMatchObject({
        seq: expect.any(Number),
        ts: expect.any(Number),
        playerId: expect.any(String),
      });
    }
    expect(s.ledger.at(-1)).toMatchObject({
      type: 'bet_lock',
      playerId: 'a',
      amount: 100,
      roundId: 'r1',
      ts: NOW + 5,
    });
    expect(new Set(s.ledger.map((e) => e.seq)).size).toBe(s.ledger.length);
  });

  it('state survives a JSON round-trip (localStorage backup)', () => {
    let s = economyWith(['a', 'b']);
    let round = openBettingRound(s, 'r1');
    ({ state: s, round } = confirmBet(s, round, 'a', 100, NOW));
    const restored = JSON.parse(JSON.stringify({ s, round }));
    const out = lockRound(restored.s, restored.round, NOW);
    expect(out.round.locked).toEqual({ a: 100 });
    expect(checkBalance(out.state).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// M1.4 property tests: seeded PRNG so failures are reproducible.
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomRanking(ids: string[], rnd: () => number): string[][] {
  const shuffled = [...ids].sort(() => rnd() - 0.5);
  const groups: string[][] = [];
  for (const id of shuffled) {
    if (groups.length > 0 && rnd() < 0.35) groups[groups.length - 1].push(id);
    else groups.push([id]);
  }
  return groups;
}

describe('M1.4 property tests', () => {
  it('pot distribution conserves chips and respects layers, for any bets and ranking', () => {
    const rnd = mulberry32(42);
    for (let iter = 0; iter < 3000; iter++) {
      const n = 1 + Math.floor(rnd() * 12);
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const bets: Record<string, number> = {};
      for (const id of ids) {
        const r = rnd();
        bets[id] =
          r < 0.2 ? 0 : r < 0.5 ? 10 + Math.floor(rnd() * 5) * 10 : 1 + Math.floor(rnd() * 600);
      }
      const ranking = randomRanking(ids, rnd);
      const { payouts, layers, potTotal } = distributeRankedPot(bets, ranking);

      // Conservation: everything in the pot comes out, nothing more.
      expect(sum(payouts)).toBe(potTotal);
      expect(potTotal).toBe(sum(bets));
      for (const layer of layers) {
        expect(sum(layer.payouts)).toBe(layer.total);
        for (const [id, amount] of Object.entries(layer.payouts)) {
          expect(Number.isInteger(amount) && amount >= 0).toBe(true);
          expect(layer.participants).toContain(id);
        }
      }
      for (const id of Object.keys(payouts)) {
        // Never lose more than you put in; never win from layers above your bet.
        expect(payouts[id]).toBeGreaterThanOrEqual(0);
        const reachable = layers
          .filter((l) => l.participants.includes(id))
          .reduce((a, l) => a + l.total, 0);
        expect(payouts[id]).toBeLessThanOrEqual(reachable);
        // Non-bettors never appear.
        expect(bets[id]).toBeGreaterThan(0);
      }
      // A strictly better rank never earns less within a layer.
      for (const layer of layers) {
        const order = ranking.flat().filter((id) => layer.participants.includes(id));
        const groupOf = new Map<string, number>();
        ranking.forEach((g, gi) => g.forEach((id) => groupOf.set(id, gi)));
        for (let i = 0; i < order.length; i++) {
          for (let j = i + 1; j < order.length; j++) {
            if (groupOf.get(order[i])! < groupOf.get(order[j])!) {
              expect(layer.payouts[order[i]]).toBeGreaterThanOrEqual(layer.payouts[order[j]]);
            }
          }
        }
      }
    }
  });

  it('a whole random evening stays balanced after every operation', () => {
    const rnd = mulberry32(7);
    for (let evening = 0; evening < 60; evening++) {
      const n = 2 + Math.floor(rnd() * 9);
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      let s = economyWith(ids);
      let injected = 0;

      for (let game = 0; game < 6; game++) {
        const roundId = `e${evening}g${game}`;
        let round = openBettingRound(s, roundId, {
          capMultiplier: game === 5 ? FINAL_GAME_CAP_MULTIPLIER : 1,
        });
        for (const id of ids) {
          const bal = getBalance(s, id);
          const cap = getBetCap(bal, round.capMultiplier);
          if (cap === 0 || rnd() < 0.25) continue;
          const min = getMinBet(bal);
          const amount = min + Math.floor(rnd() * (cap - min + 1));
          if (rnd() < 0.5) ({ state: s, round } = confirmBet(s, round, id, amount, NOW));
          else round = draftBet(s, round, id, amount);
          expect(checkBalance(s).ok).toBe(true);
        }
        ({ state: s, round } = lockRound(s, round, NOW, () => rnd() < 0.8));
        if (rnd() < 0.05) ({ state: s } = refundRound(s, round, NOW));
        else ({ state: s } = settleRankedRound(s, round, randomRanking(ids, rnd), NOW));
        expect(checkBalance(s).ok).toBe(true);

        // Bankrupt wheel injection between games.
        for (const id of ids) {
          if (getBalance(s, id) === 0) {
            const prize = [0, 25, 50, 100, 200, 400][Math.floor(rnd() * 6)];
            s = injectChips(s, id, prize, NOW);
            injected += prize;
          }
        }
      }
      expect(Object.keys(s.escrow)).toHaveLength(0);
      expect(sum(s.wallets)).toBe(n * STARTING_CHIPS + injected);
    }
  });
});
