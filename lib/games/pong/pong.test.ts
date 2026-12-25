import { describe, expect, it } from 'vitest';
import {
  PADDLE_RATIO,
  PONG_GONE_SECONDS,
  PONG_LIVES,
  PONG_SPEED_MAX,
  PONG_WALL_AFTER_SECONDS,
} from '@/lib/economy/config';
import { type RtInput, STEP_MS } from '@/lib/minigames/core';
import {
  landing,
  LINE,
  newPongWorld,
  padHalf,
  pongPoints,
  PongWorld,
  RADIUS,
  startPongWorld,
  stepPong,
  uFor,
} from './engine';

const T0 = 1_700_000_000_000;
const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const open = (n: number, seed = 7) =>
  startPongWorld(newPongWorld(names(n), T0, seed), T0, T0 + 1e7);

/** Runs steps; `who(w)` gives each stick, `silent` never sends. */
function run(
  w: PongWorld,
  at: number,
  steps: number,
  who: (w: PongWorld, id: string) => number = () => 0,
  silent: string[] = [],
  each?: (w: PongWorld, at: number) => boolean | void,
): [PongWorld, number] {
  for (let i = 0; i < steps; i++) {
    at += STEP_MS;
    const inputs: Record<string, RtInput> = {};
    for (const id of w.layout.ring)
      if (!silent.includes(id)) inputs[id] = { seq: i, x: who(w, id), y: 0, b: 0, at };
    w = stepPong(w, inputs, at);
    if (each?.(w, at)) break;
  }
  return [w, at];
}
/** A perfect player. */
const perfect = (w: PongWorld, id: string) => {
  const lane = w.layout.ring.indexOf(id);
  const hit = w.moment === 'play' ? landing(w.layout, w.ball) : null;
  if (hit?.lane !== lane) return 0;
  return Math.max(-1, Math.min(1, (uFor(w.layout, lane, hit.at) - w.players[id].u) * 10));
};

describe('the ball', () => {
  it('never goes through a paddle, at any speed and any number of players', () => {
    for (const n of [2, 3, 5, 8, 12])
      for (let seed = 1; seed <= 6; seed++) {
        let w = open(n, seed);
        w.heat = PONG_SPEED_MAX;
        let hits = 0;
        // Paddles are put under the ball just before it lands: it must come back.
        let at = T0;
        for (let i = 0; i < 1500; i++) {
          const hit = w.moment === 'play' ? landing(w.layout, w.ball) : null;
          if (hit && hit.seconds < 0.1) {
            const id = w.layout.ring[hit.lane];
            w = {
              ...w,
              players: {
                ...w.players,
                [id]: { ...w.players[id], u: uFor(w.layout, hit.lane, hit.at) },
              },
            };
          }
          const was = w.flight;
          [w, at] = run(w, at, 1);
          if (w.flight > was) hits += 1;
          expect(Math.hypot(w.ball.x, w.ball.y)).toBeLessThan(
            w.layout.shape === 'circle' ? LINE + 0.01 : RADIUS * 1.5,
          );
        }
        expect(hits).toBeGreaterThan(20);
        expect(w.layout.ring).toHaveLength(n);
        expect(Object.values(w.players).every((p) => p.lives === PONG_LIVES)).toBe(true);
      }
  });

  it('gets faster by 4% a hit, up to twice, and leaves within 55 degrees', () => {
    let last = 1;
    let flight = 0;
    const [w] = run(open(2), T0, 6000, perfect, [], (x) => {
      if (x.moment !== 'play' || x.flight === flight) return;
      flight = x.flight;
      expect(x.heat / last).toBeLessThan(1.0401);
      last = x.heat;
      const a = Math.abs(Math.atan2(x.ball.vy, Math.abs(x.ball.vx)));
      expect(a).toBeLessThan((56 * Math.PI) / 180);
    });
    expect(w.heat).toBe(PONG_SPEED_MAX);
  });

  it('is served to everybody once before anybody gets it again', () => {
    const w = open(6);
    const got: string[] = [];
    run(
      w,
      T0,
      4000,
      () => 0,
      [],
      (x) => {
        if (x.moment === 'aim' && x.momentAt !== (got as never)['at']) {
          (got as never)['at' as never] = x.momentAt as never;
          const hit = landing(x.layout, { x: 0, y: 0, vx: Math.cos(x.dir), vy: Math.sin(x.dir) })!;
          got.push(x.layout.ring[hit.lane]);
        }
        return got.length >= 5 || x.layout.ring.length < 6;
      },
    );
    expect(new Set(got).size).toBe(got.length);
  });
});

describe('from a circle to a square', () => {
  it('a paddle is the same share of the lane for every number of players', () => {
    for (const n of [3, 6, 12])
      expect((padHalf(open(n).layout) * 2) / ((2 * Math.PI) / n)).toBeCloseTo(PADDLE_RATIO);
    expect((padHalf(open(2).layout) * 2) / (RADIUS * 2)).toBeCloseTo(PADDLE_RATIO);
  });

  it('three misses and out, the order is kept, and two are left in a square with the hearts they had', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const order = names(5);
      let ring = 5;
      let sawFinal = false;
      let hearts: Record<string, number> = {};
      const [w] = run(
        open(5, seed),
        T0,
        40000,
        () => 0,
        [],
        (x) => {
          if (x.layout.ring.length < ring) {
            expect(x.layout.ring).toHaveLength(ring - 1);
            ring = x.layout.ring.length;
            if (ring > 2)
              expect(x.layout.ring).toEqual(order.filter((id) => x.layout.ring.includes(id)));
            else {
              sawFinal = true;
              expect(x.moment).toBe('final');
              expect(x.layout.shape).toBe('square');
              for (const id of x.layout.ring) {
                expect(x.players[id].lives).toBe(hearts[id]);
                expect(x.players[id].lives).toBeGreaterThan(0);
              }
            }
          }
          hearts = Object.fromEntries(Object.values(x.players).map((p) => [p.id, p.lives]));
          return x.moment === 'done';
        },
      );
      expect(w.moment).toBe('done');
      expect(sawFinal).toBe(true);
      const places = Object.values(w.players).map((p) => p.place);
      expect([...places].sort()).toEqual([1, 2, 3, 4, 5]);
      const winner = Object.values(w.players).find((p) => p.place === 1)!;
      expect(pongPoints(w, winner.id)).toBe(6);
      expect(names(5).reduce((s, id) => s + pongPoints(w, id), 0)).toBe(12);
    }
  });

  it('two players start in the square, right and left', () => {
    const w = open(2);
    expect(w.layout).toMatchObject({ shape: 'square', ring: ['p0', 'p1'] });
  });
});

describe('a phone that went silent', () => {
  it('its arc is a wall; back in time it plays on with the same hearts', () => {
    let [w, at] = run(open(4), T0, 30 * (PONG_WALL_AFTER_SECONDS + 8), perfect, ['p1']);
    expect(w.players.p1.wall).toBe(true);
    expect(w.players.p1.lives).toBe(PONG_LIVES);
    [w, at] = run(w, at, 5, perfect);
    expect(w.players.p1).toMatchObject({ wall: false, lives: PONG_LIVES, place: null });
  });
  it('after 20 seconds more it is out', () => {
    const steps = 30 * (PONG_WALL_AFTER_SECONDS + PONG_GONE_SECONDS + 2);
    const [w] = run(open(4), T0, steps, perfect, ['p1']);
    expect(w.players.p1.place).toBe(4);
    expect(w.layout.ring).not.toContain('p1');
  });
  it('everybody gone: it ends, and they share the first place', () => {
    const [w] = run(open(3), T0, 30 * 30, () => 0, names(3));
    expect(w.moment).toBe('done');
    expect(names(3).map((id) => w.players[id].place)).toEqual([1, 1, 1]);
  });
});
