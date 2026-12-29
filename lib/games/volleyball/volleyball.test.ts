import { describe, expect, it } from 'vitest';
import {
  MINI_TICK_HZ,
  VOLLEY_NET,
  VOLLEY_SCORE,
  VOLLEY_SERVE_SECONDS,
  VOLLEY_SLOW,
  VOLLEY_SPIKE,
} from '@/lib/economy/config';
import { driveBotsOnly } from '@/lib/bots/drive';
import { BTN_A, type RtInput, STEP_MS } from '@/lib/minigames/core';
import { setTeam } from '@/lib/minigames/teams';
import type { SoccerSide } from '@/lib/protocol/minigames';
import {
  attackFor,
  matchPoint,
  newVolleyWorld,
  slowness,
  startVolleyWorld,
  stepVolley,
  volleyCourt,
  Volleyer,
  volleyHint,
  volleyPoints,
  VolleyWorld,
  wins,
} from './engine';
import { volleyModule } from './module';

const T0 = 1_700_000_000_000;
const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
/** p0, p2… red; p1, p3… blue. */
function open(n = 4, seed = 3): VolleyWorld {
  let w = newVolleyWorld(names(n), T0, seed);
  names(n).forEach((id, i) => (w = setTeam(w, id, i % 2 ? 'blue' : 'red')));
  return startVolleyWorld(w, T0);
}
const put = (w: VolleyWorld, id: string, o: Partial<Volleyer>): VolleyWorld => ({
  ...w,
  players: { ...w.players, [id]: { ...w.players[id], ...o } },
});
type Say = Partial<Pick<RtInput, 'x' | 'y' | 'f' | 'u' | 'b'>>;
type Tell = Record<string, Say> | ((w: VolleyWorld) => Record<string, Say>);
function run(
  w: VolleyWorld,
  at: number,
  ticks: number,
  say: Tell = {},
  stop: (w: VolleyWorld) => boolean = () => false,
) {
  for (let i = 0; i < ticks && !stop(w); i++) {
    at += STEP_MS;
    const now = typeof say === 'function' ? say(w) : say;
    const inputs = Object.fromEntries(
      Object.keys(w.players).map((id) => [
        id,
        { seq: 1, x: 0, y: 0, b: 0, f: 0, u: 0, ...now[id], at } as RtInput,
      ]),
    );
    w = stepVolley(w, inputs, at, T0);
  }
  return [w, at] as const;
}
/** A lob coming down on red at (x, y) in `t` seconds. */
function lob(w: VolleyWorld, x: number, y: number, t = 1.2, o: Partial<VolleyWorld> = {}) {
  const z = 2;
  return {
    ...w,
    moment: 'rally' as const,
    server: null,
    side: 'red' as SoccerSide,
    touches: 0,
    flown: 10,
    ball: { x, y, z, vx: 0, vy: 0, vz: 7 * t - z / t, spike: false },
    land: { x, y, at: T0 + t * 1000 },
    launchedAt: T0,
    ...o,
  };
}

describe('the court and the score', () => {
  it('grows with the teams', () => {
    expect(volleyCourt(2).half).toBeLessThan(volleyCourt(4).half);
    expect(volleyCourt(11)).toEqual(volleyCourt(12));
  });
  it('two ahead, and never past the cap', () => {
    const { to, cap } = VOLLEY_SCORE;
    expect(wins(to, to - 2)).toBe(true);
    expect(wins(to, to - 1)).toBe(false);
    expect(wins(cap, cap - 1)).toBe(true);
    expect(matchPoint({ score: { red: to - 1, blue: 2 }, done: false })).toBe('red');
    expect(matchPoint({ score: { red: 1, blue: 2 }, done: false })).toBeNull();
  });
});

describe('the ball', () => {
  it('a serve goes up by itself in the end, clears the net, and lands on the other half', () => {
    for (let seed = 1; seed < 25; seed++) {
      let w = open(4, seed);
      let at = T0;
      const from = w.side;
      [w, at] = run(
        w,
        at,
        (VOLLEY_SERVE_SECONDS + 1) * MINI_TICK_HZ,
        {},
        (o) => o.moment === 'rally',
      );
      expect(w.moment).toBe('rally');
      let last = w.ball;
      let crossed = 0;
      [w, at] = run(
        w,
        at,
        120,
        (o) => {
          if (last.x * o.ball.x < 0) {
            crossed += 1;
            expect(o.ball.z).toBeGreaterThan(VOLLEY_NET);
          }
          last = o.ball;
          return {};
        },
        (o) => o.moment === 'point',
      );
      expect(crossed).toBe(1);
      // Nobody touched it: an ace for the server.
      expect(w.lastPoint).toMatchObject({ team: from, kind: 'ace' });
      expect(Math.abs(w.ball.x)).toBeLessThan(w.court.half);
    }
  });
  it('starts slower on the same arc, and is at full speed later in the match', () => {
    const w = open();
    expect(slowness(w, T0)).toBeCloseTo(1 + VOLLEY_SLOW.extra);
    expect(slowness(w, T0 + VOLLEY_SLOW.seconds * 1000)).toBe(1);
    const flight = (from: number) => {
      const o = { ...w, until: w.until - from };
      const say = { [w.server!]: { f: 1, x: 0.5, y: 0.5 } };
      const [s, at] = run(o, T0, 60, say, (x) => x.moment === 'rally');
      let top = 0;
      run(
        s,
        at,
        90,
        (x) => ((top = Math.max(top, x.ball.z)), {}),
        (x) => x.moment !== 'rally',
      );
      return { ms: s.land!.at - s.launchedAt, top };
    };
    const slow = flight(0);
    const fast = flight(VOLLEY_SLOW.seconds * 1000);
    expect(slow.ms / fast.ms).toBeGreaterThan(1.2);
    expect(slow.top).toBeCloseTo(fast.top, 0);
  });
  it('lands where and when the ring says', () => {
    let w = lob(open(), -3, 2, 1.3);
    let at = T0;
    [w, at] = run(w, at, 60, {}, (o) => o.moment === 'point');
    expect(Math.abs(at - (T0 + 1300))).toBeLessThan(70);
    expect(w.score.blue).toBe(1);
  });
});

describe('passing', () => {
  it('a press on time goes to the mate, with the stick forward over the net', () => {
    const w = put(lob(open(), -3, 2), 'p0', { x: -3.4, y: 2.3 });
    const press = (say: Say) =>
      run(
        w,
        T0,
        40,
        (o) => ({ p0: o.ball.vz < 2 ? { f: 1, ...say } : {} }),
        (o) => o.lastBy === 'p0',
      )[0];
    const a = press({});
    expect(a).toMatchObject({ side: 'red', touches: 1, forId: 'p2' });
    expect(a.land!.x).toBeLessThan(0);
    const b = press({ x: 1 });
    expect(b).toMatchObject({ side: 'blue', touches: 0 });
    expect(b.land!.x).toBeGreaterThan(0);
  });
  it('a thumb that stays down is enough, and nobody there is a point for them', () => {
    const w = put(lob(open(), -3, 2), 'p0', { x: -3.2, y: 2 });
    expect(run(w, T0, 40, { p0: { b: BTN_A } })[0].players.p0.act).toBe('set');
    expect(run(w, T0, 60, {})[0].score.blue).toBe(1);
  });
  it('the third touch always goes over', () => {
    const w = put(lob(open(), -3, 2, 1.2, { touches: 2 }), 'p0', { x: -3, y: 2 });
    expect(volleyHint(w, 'p0').big).toBe('over');
    expect(run(w, T0, 40, { p0: { b: BTN_A } }, (o) => o.lastBy === 'p0')[0].side).toBe('blue');
  });
  it('alone in a team: up for yourself, and down over the net', () => {
    let w = put(lob(open(2), -3, 2), 'p0', { x: -3, y: 2 });
    let at = T0;
    [w, at] = run(w, at, 40, { p0: { b: BTN_A } }, (o) => o.lastBy === 'p0');
    expect(w.forId).toBe('p0');
    [w, at] = run(
      w,
      at,
      60,
      (o) => ({
        p0: {
          x: Math.sign(o.land!.x - o.players.p0.x) * 0.9,
          y: Math.sign(o.land!.y - o.players.p0.y) * 0.5,
          u: attackFor(o, o.players.p0) && o.flown > 12 ? 1 : 0,
        },
      }),
      (o) => o.side === 'blue',
    );
    expect(w.sent).toBe('spike');
  });
});

describe('at the net', () => {
  /** A pass on its way to p0, close to the net. */
  const pass = (n = 4) =>
    put(lob(open(n), -1.8, 2, 1.5, { touches: 1, lastBy: 'p2', forId: 'p0' }), 'p0', {
      x: -2.5,
      y: 2,
    });
  it('a jump under a pass, early or a little late, hits it down', () => {
    for (const wait of [0, 8, 14, 22]) {
      const w = pass();
      let k = 0;
      const [a] = run(
        w,
        T0,
        60,
        () => ({ p0: { u: k++ >= wait ? 1 : 0 } }),
        (o) => o.side === 'blue',
      );
      expect(a.sent).toBe('spike');
      expect(a.ball.spike).toBe(true);
      // Much quicker than a pass, and still over the net and inside.
      expect((a.land!.at - a.launchedAt) / 1000).toBeLessThan(0.9);
      expect(a.land!.x).toBeLessThan(a.court.half);
      expect(a.plays.at(-1)!.z).toBeLessThan(VOLLEY_SPIKE.height + 0.4);
    }
  });
  it('the point goes to the hitter, the assist to the one who passed', () => {
    let w = pass();
    let at = T0;
    [w, at] = run(w, at, 120, { p0: { u: 1 } }, (o) => o.moment === 'point');
    expect(w.lastPoint).toMatchObject({ kind: 'spike', by: 'p0', assist: 'p2', team: 'red' });
    expect(volleyPoints(w, 'p0')).toBeGreaterThan(volleyPoints(w, 'p2'));
  });
  it('hands up in the right lane send it back, in the wrong lane they do not', () => {
    const go = (y: number) => {
      const w = put(pass(), 'p1', { x: 0.9, y });
      return run(w, T0, 120, { p0: { u: 1 }, p1: { u: 1 } }, (o) => o.moment === 'point')[0];
    };
    expect(go(2)).toMatchObject({ lastPoint: { team: 'blue', kind: 'block', by: 'p1' } });
    expect(go(5)).toMatchObject({ lastPoint: { team: 'red', kind: 'spike' } });
  });
});

describe('a game', () => {
  it('goes on when the server leaves with the ball', () => {
    let s = volleyModule.start({
      playerIds: names(4),
      rng: () => 0.3,
      now: T0,
    } as unknown as Parameters<typeof volleyModule.start>[0]);
    let w = open(4);
    s = { ...s, phase: 'play', world: w, playerIds: names(4) };
    const gone = w.server!;
    w = volleyModule.leave!(s, gone, {
      now: T0,
      rng: () => 0.3,
      isConnected: () => true,
    } as unknown as Parameters<NonNullable<typeof volleyModule.leave>>[2]).world;
    expect(JSON.stringify(w)).not.toContain(`"${gone}"`);
    [w] = run(w, T0, 3);
    expect(w.players[w.server!]).toBeTruthy();
  });
  it('bots finish a set, hit and block, and a team of sharks beats an easy one', () => {
    let spikes = 0;
    let blocks = 0;
    for (const n of [2, 6]) {
      let last: VolleyWorld | null = null;
      const r = driveBotsOnly('volleyball', n, n, {
        levels: 'shark',
        onStep(s) {
          const g = s.game as { world?: VolleyWorld } | null;
          if (g?.world) last = g.world;
        },
      });
      expect(r.stuck).toBe(false);
      expect(r.simMs).toBeLessThan(480_000);
      const w = last as unknown as VolleyWorld;
      expect(w.winner).not.toBeNull();
      for (const p of Object.values(w.players)) {
        spikes += p.spikes;
        blocks += p.blocks;
      }
    }
    expect(spikes).toBeGreaterThan(8);
    expect(blocks).toBeGreaterThan(0);
  });
});
