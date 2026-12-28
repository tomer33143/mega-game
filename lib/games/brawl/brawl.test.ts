import { describe, expect, it } from 'vitest';
import {
  BRAWL_BUFFER_TICKS,
  BRAWL_DAMAGE,
  BRAWL_DASH,
  BRAWL_PUNCH,
  BRAWL_REACH,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import { playEvening } from '@/lib/evening/simulate';
import { assertBalanced } from '@/lib/economy';
import { driveBotsOnly } from '@/lib/bots/drive';
import { RtInput, STEP_MS } from '@/lib/minigames/core';
import { seededRng } from '@/lib/random';
import {
  Brawler,
  brawlRadius,
  BrawlWorld,
  freezeOf,
  inPunch,
  newBrawlWorld,
  punchPhase,
  pushOf,
  roundPoints,
  startBrawlWorld,
  stepBrawl,
  stunOf,
} from './engine';
import { brawlModule, type BrawlState } from './module';

const T = 1_700_000_000_000;
type In = Partial<Omit<RtInput, 'at' | 'seq'>>;

/** Players placed by hand, a fight already running. */
function ring(defs: Array<Partial<Brawler> & { id: string }>): BrawlWorld {
  const w = startBrawlWorld(
    newBrawlWorld(
      defs.map((d) => d.id),
      T,
      5,
    ),
    T,
  );
  for (const d of defs) w.players[d.id] = { ...w.players[d.id], x: 0, y: 0, dir: 0, ...d };
  return w;
}
/** Runs `n` ticks; `f(i)` gives everyone's input on tick i (1, 2, …). */
function run(
  w: BrawlWorld,
  n: number,
  f: (i: number, w: BrawlWorld) => Record<string, In> = () => ({}),
  each?: (w: BrawlWorld, i: number) => void,
): BrawlWorld {
  let s = w;
  for (let i = 1; i <= n; i++) {
    const at = T + (s.tick + 1) * STEP_MS;
    const inputs = Object.fromEntries(
      Object.entries(f(i, s)).map(([id, v]) => [id, { seq: i, x: 0, y: 0, b: 0, at, ...v }]),
    );
    s = stepBrawl(s, inputs, at, T);
    each?.(s, i);
  }
  return s;
}
const far = { id: 'z', x: 0, y: -12 };

describe('the arena', () => {
  it('shrinks on time, and every fight must end', () => {
    expect([0, 25, 70, 90].map(brawlRadius)).toEqual([14, 14, 6, 3]);
    expect(brawlRadius(47.5)).toBeCloseTo(10);
    expect(brawlRadius(95)).toBe(0);
  });
  it('everyone starts on a circle, evenly, facing the middle', () => {
    const ps = Object.values(newBrawlWorld(['a', 'b', 'c', 'd'], T, 9).players);
    const d = (p: Brawler, q: Brawler) => Math.hypot(p.x - q.x, p.y - q.y);
    expect(d(ps[0], ps[1])).toBeCloseTo(d(ps[2], ps[3]), 1);
    for (const p of ps) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(Math.hypot(ps[0].x, ps[0].y), 1);
      expect(p.x * Math.cos(p.dir) + p.y * Math.sin(p.dir)).toBeLessThan(0);
    }
  });
});

describe('moving', () => {
  it('7 units a second, quickly there and quickly stopped', () => {
    const w = run(ring([{ id: 'a', x: -10 }, far]), 30, () => ({ a: { x: 1 } }));
    expect(w.players.a.vx).toBeCloseTo(7, 1);
    expect(w.players.a.x).toBeGreaterThan(-3.9);
    const s = run(w, 4);
    expect(s.players.a.vx).toBeCloseTo(0, 1);
  });
  it('bodies never stay inside each other', () => {
    const w = run(ring([{ id: 'a', x: -3 }, { id: 'b', x: 3 }, far]), 40, () => ({
      a: { x: 1 },
      b: { x: -1 },
    }));
    expect(w.players.b.x - w.players.a.x).toBeGreaterThan(1.95);
  });
});

describe('the punch', () => {
  const deg = Math.PI / 180;
  it('reaches 2.7 units and 75 degrees, no more', () => {
    expect(inPunch(0, 0, 0, BRAWL_REACH, 0)).toBe(true);
    expect(inPunch(0, 0, 0, BRAWL_REACH + 0.1, 0)).toBe(false);
    expect(inPunch(0, 0, 0, 2 * Math.cos(75 * deg), 2 * Math.sin(75 * deg))).toBe(true);
    expect(inPunch(0, 0, 0, 2 * Math.cos(76 * deg), 2 * Math.sin(76 * deg))).toBe(false);
    expect(inPunch(0, 0, Math.PI, -2 * Math.cos(50 * deg), -2 * Math.sin(50 * deg))).toBe(true);
  });
  it('winds up, hits once, recovers', () => {
    const phases: string[] = [];
    const w = run(
      ring([{ id: 'a' }, { id: 'b', x: 2 }, far]),
      6,
      () => ({ a: { f: 1 } }),
      (s) => phases.push(punchPhase(s.players.a.punch)),
    );
    expect(phases.slice(0, BRAWL_PUNCH.windup)).toEqual(Array(BRAWL_PUNCH.windup).fill('windup'));
    expect(phases[BRAWL_PUNCH.windup]).toBe('active');
    expect(w.players.b.pct).toBe(BRAWL_DAMAGE);
    const later = run(w, 40, () => ({ a: { f: 1 } }));
    expect(later.players.b.pct).toBe(BRAWL_DAMAGE);
    expect(later.players.a.landed).toBe(1);
  });
  it('sends them straight away from the puncher, farther with more percent', () => {
    for (const [pct, want] of [
      [0, 4.2],
      [24, 6.2],
      [48, 8.2],
      [72, 10.3],
      [96, 12.3],
    ]) {
      const w = run(ring([{ id: 'a', x: -12.5 }, { id: 'b', x: -10.5, pct }, far]), 75, () => ({
        a: { f: 1 },
      }));
      expect(w.players.b.x + 10.5).toBeGreaterThan(want - 0.35);
      expect(w.players.b.x + 10.5).toBeLessThan(want + 0.2);
      expect(w.players.b.y).toBeCloseTo(0, 1);
    }
    expect(pushOf(50)).toBe(24);
    expect([stunOf(0), stunOf(80), stunOf(200)]).toEqual([8, 18, 25]);
    expect([freezeOf(0), freezeOf(100), freezeOf(200)]).toEqual([3, 5, 5]);
  });
  it('both can hit each other in the same tick', () => {
    const w = run(ring([{ id: 'a' }, { id: 'b', x: 2, dir: Math.PI }, far]), 5, () => ({
      a: { f: 1 },
      b: { f: 1 },
    }));
    expect([w.players.a.pct, w.players.b.pct]).toEqual([BRAWL_DAMAGE, BRAWL_DAMAGE]);
  });
  it('a hit freezes only the two of them', () => {
    let moved = 0;
    run(
      ring([{ id: 'a' }, { id: 'b', x: 2 }, { id: 'c', x: 5, y: 6 }]),
      8,
      () => ({ a: { f: 1 }, c: { x: 1 } }),
      (s, i) => {
        if (i === 3) moved = s.players.c.x;
        if (i > 3 && i < 7) {
          expect(s.players.b.x).toBeCloseTo(2);
          expect(s.players.c.x).toBeGreaterThan(moved);
          moved = s.players.c.x;
        }
      },
    );
  });
  it('a press waits only in the last ticks of the recovery', () => {
    const total = BRAWL_PUNCH.windup + BRAWL_PUNCH.active + BRAWL_PUNCH.recovery;
    const punches = (secondAt: number) => {
      let n = 0;
      let was = 0;
      run(
        ring([{ id: 'a' }, far]),
        40,
        (i) => ({ a: { f: i >= secondAt ? 2 : 1 } }),
        (s) => {
          if (s.players.a.punch === 1 && was !== 1) n++;
          was = s.players.a.punch;
        },
      );
      return n;
    };
    // The first punch takes `total` ticks, so the next may start on the one after.
    expect(punches(total + 1)).toBe(2);
    expect(punches(total + 1 - BRAWL_BUFFER_TICKS)).toBe(2);
    expect(punches(total - BRAWL_BUFFER_TICKS)).toBe(1);
  });
});

describe('a punch that helps itself', () => {
  const at = (x: number, y: number, more: Partial<Brawler> = {}, b = {}) =>
    ring([{ id: 'a', ...more }, { id: 'b', x, y, ...b }, far]);
  const one = (w: BrawlWorld) => run(w, 12, () => ({ a: { f: 1 } }));
  it('turns to somebody close, even right behind, and steps up to somebody farther', () => {
    expect(one(at(-2.2, 0)).players.b.pct).toBe(BRAWL_DAMAGE);
    expect(one(at(1, 4)).players.b.pct).toBe(BRAWL_DAMAGE);
    expect(one(at(4.4, 0)).players.b.pct).toBe(BRAWL_DAMAGE);
    // Too far, or far and behind: into the air.
    expect(one(at(6, 0)).players.b.pct).toBe(0);
    expect(one(at(-4.4, 0)).players.b.pct).toBe(0);
  });
  it('lands on somebody who runs across at full speed', () => {
    const w = run(at(3, -2), 12, () => ({ a: { f: 1 }, b: { y: 1 } }));
    expect(w.players.b.pct).toBe(BRAWL_DAMAGE);
  });
  it('the one in front comes before the one at the back', () => {
    const w = one(ring([{ id: 'a' }, { id: 'b', x: 2.6 }, { id: 'c', x: -2.4 }]));
    expect([w.players.b.pct, w.players.c.pct]).toEqual([BRAWL_DAMAGE, 0]);
  });
  it('never steps off the arena, whoever stands at the edge', () => {
    const w = one(at(13.9, 0, { x: 10.4 }));
    expect(w.players.a.alive).toBe(true);
    expect(w.players.a.x).toBeLessThan(13.3);
  });
  it('a held button punches again and again; a tap only once', () => {
    const count = (b: number) => {
      let n = 0;
      run(
        ring([{ id: 'a' }, far]),
        40,
        (i) => ({ a: { f: 1, b: i < 4 ? 1 : b } }),
        (s) => {
          if (s.players.a.punch === 1) n++;
        },
      );
      return n;
    };
    expect(count(0)).toBe(1);
    expect(count(1)).toBeGreaterThanOrEqual(3);
  });
});

describe('the dash', () => {
  it('5 units, and again exactly 45 ticks later', () => {
    const starts: number[] = [];
    let u = 0;
    let end = 0;
    run(
      ring([{ id: 'a', x: -6, dashCool: 0 }, far]),
      50,
      () => ({ a: { u: ++u } }),
      (s, i) => {
        if (s.players.a.dashCool === BRAWL_DASH.cooldown) starts.push(i);
        if (i === 6) end = s.players.a.x;
      },
    );
    expect(end).toBeCloseTo(-6 + BRAWL_DASH.units, 1);
    expect(starts).toEqual([1, 1 + BRAWL_DASH.cooldown]);
  });
  it('no punch in it, and at once after it', () => {
    let first = 0;
    run(
      ring([{ id: 'a', x: -6 }, far]),
      20,
      (i) => ({ a: { u: 1, f: i } }),
      (s, i) => {
        if (!first && s.players.a.punch) first = i;
      },
    );
    expect(first).toBe(1 + BRAWL_DASH.ticks + BRAWL_DASH.recovery);
  });
});

describe('falling and points', () => {
  it('points: place and knockouts', () => {
    expect(roundPoints(8, 1, 0)).toBe(7);
    expect(roundPoints(8, 8, 0)).toBe(0);
    expect(roundPoints(8, 3, 2)).toBe(11);
  });
  it('the last to hit gets the knockout; a fall alone gives nobody anything', () => {
    let w = ring([
      { id: 'a', x: 11 },
      { id: 'b', x: 13, pct: 60 },
      { id: 'c', x: -13.5 },
      { id: 'd' },
    ]);
    w = run(w, 60, () => ({ a: { f: 1 }, c: { x: -1 } }));
    expect(w.players.b.alive).toBe(false);
    expect(w.players.a.kos).toBe(1);
    expect(w.events.find((e) => e.victim === 'c')!.killer).toBeNull();
    expect(w.players.c.place).toBe(4);
    expect(w.players.b.place).toBe(3);
  });
  it('two over the edge together share the place, the round ends and pays', () => {
    let w = ring([{ id: 'a', x: 13.9 }, { id: 'b', x: -13.9 }, { id: 'c' }]);
    w = run(w, 6, () => ({ a: { x: 1 }, b: { x: -1 } }));
    expect([w.players.a.place, w.players.b.place, w.players.c.place]).toEqual([2.5, 2.5, 1]);
    expect(w.moment).toBe('table');
    expect([w.players.a.points, w.players.b.points, w.players.c.points]).toEqual([0.5, 0.5, 2]);
  });
  it('everybody together: nobody won, all share', () => {
    const w = run(
      ring([
        { id: 'a', x: 13.9 },
        { id: 'b', x: -13.9 },
      ]),
      6,
      () => ({
        a: { x: 1 },
        b: { x: -1 },
      }),
    );
    expect([w.players.a.points, w.players.b.points]).toEqual([0.5, 0.5]);
  });
});

/** Random presses for everyone, changing every few ticks. */
const randomInputs = (ids: string[], seed: number) => {
  const rng = seededRng(seed);
  const cur: Record<string, In> = {};
  const c: Record<string, [number, number]> = {};
  return () => {
    for (const id of ids) {
      c[id] ??= [0, 0];
      if (!cur[id] || rng() < 0.15) {
        const a = rng() * Math.PI * 2;
        cur[id] = { x: Math.cos(a), y: Math.sin(a) };
      }
      if (rng() < 0.12) c[id][0]++;
      if (rng() < 0.03) c[id][1]++;
      cur[id] = { ...cur[id], f: c[id][0], u: c[id][1] };
    }
    return { ...cur };
  };
};

describe('the same inputs make the same fight', () => {
  it('replays from the log', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const next = randomInputs(ids, 4);
    const log: Array<Record<string, In>> = [];
    const start = startBrawlWorld(newBrawlWorld(ids, T, 77), T);
    const one = run(start, 900, () => {
      log.push(next());
      return log[log.length - 1];
    });
    const two = run(start, 900, (i) => log[i - 1]);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  });
  it('a tenth of the messages lost: not one punch lost', () => {
    const rng = seededRng(12);
    let sent = 0;
    let got: In = { f: 0 };
    let done = 0;
    let was = 0;
    run(
      ring([{ id: 'a' }, far]),
      600,
      (i) => {
        if (i % 20 === 0 && i < 580) sent++;
        if (rng() > 0.1) got = { f: sent };
        return { a: got };
      },
      (s) => {
        if (s.players.a.punch === 1 && was !== 1) done++;
        was = s.players.a.punch;
      },
    );
    expect(done).toBe(sent);
  });
  it('a thousand rounds of random presses all end in time', () => {
    for (let k = 0; k < 1000; k++) {
      const ids = Array.from({ length: 2 + (k % 7) }, (_, i) => `p${i}`);
      let w = startBrawlWorld(newBrawlWorld(ids, T, k), T);
      const next = randomInputs(ids, k + 1);
      while (w.moment === 'fight') w = run(w, 1, next);
      expect(w.tick).toBeLessThanOrEqual(95 * MINI_TICK_HZ);
      const total = Object.values(w.players).reduce((s, p) => s + p.gained - 3 * p.kos, 0);
      expect(total).toBeCloseTo((ids.length * (ids.length - 1)) / 2);
    }
  });
});

describe('the whole game', () => {
  const ctx = (now: number) => ({ now, rng: seededRng(1), isConnected: () => true });
  it('five rounds, and then it ends by itself; whoever sleeps keeps the points', () => {
    let s = brawlModule.start({
      playerIds: ['a', 'b', 'c'],
      now: T,
      rng: seededRng(2),
      finalGame: false,
    });
    for (const id of ['a', 'b', 'c']) s = brawlModule.onAction(s, id, { type: 'ready' }, ctx(T));
    let now = T;
    let i = 0;
    const rounds = new Set<number>();
    let outLater = false;
    while (!brawlModule.isDone(s) && i < 30_000) {
      now = brawlModule.nextDeadline(s)!;
      i++;
      // c puts the phone down after the first round.
      for (const id of s.world.round === 1 ? ['a', 'b', 'c'] : ['a', 'b'])
        s = brawlModule.onAction(
          s,
          id,
          { type: 'input', seq: i, x: id === 'a' ? 1 : 0, y: 0 },
          ctx(now),
        );
      s = brawlModule.onTick(s, ctx(now));
      rounds.add(s.world.round);
      if (s.world.round === 3 && !s.world.players.c.inRound) outLater = true;
    }
    expect([...rounds]).toEqual([1, 2, 3, 4, 5]);
    expect(outLater).toBe(true);
    expect(s.world.players.c.points).toBeGreaterThan(0);
    expect(brawlModule.outcome(s)).toMatchObject({ kind: 'prize', share: 1 });
  });
  it('leaving in the middle pays by the rounds that ended', () => {
    let s = brawlModule.start({
      playerIds: ['a', 'b'],
      now: T,
      rng: seededRng(2),
      finalGame: false,
    });
    s = { ...s, phase: 'play', startedAt: T, world: { ...s.world, finished: 2 } };
    expect(brawlModule.outcome(brawlModule.requestStop!(s, T + 5000))).toMatchObject({
      share: 0.4,
    });
  });
  it('eight bots play five rounds, with knockouts, and sharks beat the easy ones', () => {
    let last = null as BrawlState | null;
    const r = driveBotsOnly('brawl', 8, 21, {
      levels: ['easy', 'shark'],
      onStep: (s) => {
        if (s.currentGame === 'brawl' && s.game) last = s.game as BrawlState;
      },
    });
    expect(r.stuck).toBe(false);
    expect(r.illegal).toEqual([]);
    assertBalanced(r.final.economy);
    const ps = Object.values(last!.world.players);
    const sum = (odd: number) =>
      ps.filter((p) => p.seat % 2 === odd).reduce((s, p) => s + p.points, 0);
    expect(ps.reduce((s, p) => s + p.totalKos, 0)).toBeGreaterThan(15);
    expect(sum(1)).toBeGreaterThan(sum(0));
  });
  it('a balanced evening', () => {
    const { history } = playEvening(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 1, 8, {
      config: { chooser: 'host', gamePool: ['brawl', 'dummy', 'crash'] },
      vote: () => 'brawl',
      bet: () => 50,
    });
    const last = history[history.length - 1];
    assertBalanced(last.economy);
    expect(history.some((h) => h.phase === 'results')).toBe(true);
  });
});
