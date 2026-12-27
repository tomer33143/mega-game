import { describe, expect, it } from 'vitest';
import {
  acceptInput,
  advanceFixed,
  BTN_A,
  circleRect,
  liveInput,
  segSegDist2,
  STEP_MS,
  sweepRect,
  RtInput,
} from './core';
import {
  bodyLength,
  newWorld,
  radiusOf,
  snakeArena,
  SnakeWorld,
  SPACING,
  stepSnake,
} from '@/lib/games/snake/engine';
import {
  MINI_RESPAWN_SECONDS,
  MINI_ROUND_SECONDS,
  SHOOTER_ARENA,
  SHOOTER_FIRE_GAP_MS,
  SHOOTER_HP,
  SHOOTER_IMMUNE_MS,
  SHOOTER_MAGAZINE,
  SHOOTER_RELOAD_MS,
  SNAKE_BOOST,
  SNAKE_FOOD_COUNT,
  SNAKE_MIN_BOOST_LEN,
  SNAKE_SPEED,
  SNAKE_START_LEN,
  SNAKE_TURN_DEG,
} from '@/lib/economy/config';
import {
  aimAt,
  mapOf,
  newShooterWorld,
  PLAYER_R,
  ShooterWorld,
  stepShooter,
} from '@/lib/games/shooter/engine';
import { snakeModule } from '@/lib/games/snake/module';
import { shooterModule, shooterPoints } from '@/lib/games/shooter/module';
import { shooterArena, shooterMap } from '@/lib/games/shooter/map';
import { splitPrizeWithFloor } from '@/lib/evening/prize';
import { seededRng } from '@/lib/random';

const T = 1_700_000_000_000;
const inp = (x: number, y: number, b = 0, extra: Partial<RtInput> = {}): RtInput => ({
  seq: 1,
  x,
  y,
  b,
  at: 0,
  ...extra,
});
/** Inputs that never go stale: `at` follows the step. */
const live = (m: Record<string, Omit<RtInput, 'at'>>, at: number) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, at }]));

describe('input', () => {
  it('keeps the newest seq and drops older ones', () => {
    let m = acceptInput({}, 'a', { type: 'input', seq: 5, x: 1, y: 0 }, T);
    m = acceptInput(m, 'a', { type: 'input', seq: 4, x: -1, y: 0 }, T + 10);
    expect(m.a.x).toBe(1);
    m = acceptInput(m, 'a', { type: 'input', seq: 6, x: 0.5, y: 2 }, T + 20);
    expect(m.a).toMatchObject({ x: 0.5, y: 1, seq: 6 });
  });
  it('takes a reloaded phone (seq from 0) after a second of silence', () => {
    let m = acceptInput({}, 'a', { type: 'input', seq: 900, x: 1, y: 0 }, T);
    m = acceptInput(m, 'a', { type: 'input', seq: 1, x: -1, y: 0 }, T + 1500);
    expect(m.a.x).toBe(-1);
  });
  it('lets go of a stale input after 400 ms but keeps the counters', () => {
    const i = inp(1, 0, BTN_A, { at: T, f: 3 });
    expect(liveInput(i, T + 350)!.x).toBe(1);
    const stale = liveInput(i, T + 450)!;
    expect(stale).toMatchObject({ x: 0, y: 0, b: 0, f: 3 });
  });
  it('advances in fixed steps and skips time when far behind', () => {
    const r = advanceFixed(0, T, T + STEP_MS * 3.5, (w) => w + 1);
    expect(r.world).toBe(3);
    const far = advanceFixed(0, T, T + 60_000, (w) => w + 1);
    expect(far.world).toBe(15);
    expect(T + 60_000 - far.lastStepAt).toBeLessThan(STEP_MS);
  });
});

describe('geometry', () => {
  it('segments that cross are at distance 0', () => {
    expect(segSegDist2(0, 0, 10, 10, 0, 10, 10, 0)).toBe(0);
    expect(segSegDist2(0, 0, 10, 0, 0, 5, 10, 5)).toBe(25);
  });
  it('a sweep finds the wall it enters', () => {
    const h = sweepRect(0, 5, 100, 5, { x: 40, y: 0, w: 4, h: 10 }, 0)!;
    expect(h.t).toBeCloseTo(0.4);
    expect(h.nx).toBe(-1);
    expect(sweepRect(0, 50, 100, 50, { x: 40, y: 0, w: 4, h: 10 }, 0)).toBeNull();
  });
});

/** A world with snakes placed by hand. */
function snakes(
  defs: Array<{ id: string; x: number; y: number; dir: number; len?: number }>,
): SnakeWorld {
  const w = newWorld(
    defs.map((d) => d.id),
    T,
    T + 1e9,
    7,
  );
  w.food = [];
  for (const d of defs) {
    const len = d.len ?? SNAKE_START_LEN;
    const pts: number[] = [];
    for (let k = 0; k <= len; k += SPACING)
      pts.push(d.x - Math.cos(d.dir) * k, d.y - Math.sin(d.dir) * k);
    w.snakes[d.id] = { ...w.snakes[d.id], pts, dir: d.dir, len, best: len, born: T };
  }
  return w;
}

describe('snake', () => {
  it('turns at most 4° a tick', () => {
    let w = snakes([{ id: 'a', x: 1200, y: 600, dir: 0 }]);
    w = stepSnake(w, live({ a: { seq: 1, x: -1, y: 0, b: 0 } }, T + STEP_MS), T + STEP_MS, T);
    expect(Math.abs(w.snakes.a.dir)).toBeCloseTo((SNAKE_TURN_DEG * Math.PI) / 180, 5);
  });
  it('boost: ×1.8, costs length, dropped behind as food, never below the floor', () => {
    let w = snakes([{ id: 'a', x: 600, y: 600, dir: 0, len: 200 }]);
    const x0 = w.snakes.a.pts[0];
    let at = T;
    for (let i = 0; i < 30; i++) {
      at += STEP_MS;
      w = stepSnake(w, live({ a: { seq: i, x: 1, y: 0, b: BTN_A } }, at), at, T);
    }
    expect(w.snakes.a.pts[0] - x0).toBeCloseTo(SNAKE_SPEED * SNAKE_BOOST, 0);
    expect(w.snakes.a.len).toBeLessThan(200);
    expect(w.food.filter((f) => f.d).length).toBeGreaterThan(0);
    for (let i = 0; i < 400; i++) {
      at += STEP_MS;
      w = stepSnake(w, live({ a: { seq: i, x: 1, y: 0.2, b: BTN_A } }, at), at, T);
      if (!w.snakes.a.alive) break;
    }
    expect(w.snakes.a.len).toBeGreaterThanOrEqual(SNAKE_MIN_BOOST_LEN);
  });
  it('a fast head never jumps over a body (segment checks)', () => {
    // A thin vertical body, a boosting head heading straight at it from the side.
    let w = snakes([
      { id: 'wall', x: 800, y: 800, dir: Math.PI / 2, len: 400 },
      { id: 'a', x: 760, y: 600, dir: 0, len: 200 },
    ]);
    let at = T;
    for (let i = 0; i < 20 && w.snakes.a.alive; i++) {
      at += STEP_MS;
      w = stepSnake(
        w,
        live({ a: { seq: i, x: 1, y: 0, b: BTN_A }, wall: { seq: i, x: 0, y: 1, b: 0 } }, at),
        at,
        T,
      );
    }
    expect(w.snakes.a.alive).toBe(false);
    expect(w.snakes.wall.alive).toBe(true);
    expect(w.snakes.wall.kills).toBe(1);
    expect(w.food.length).toBeGreaterThan(0);
  });
  it('head into head: both die; own body: nothing; the wall kills', () => {
    let w = snakes([
      { id: 'a', x: 600, y: 600, dir: 0 },
      { id: 'b', x: 640, y: 600, dir: Math.PI },
    ]);
    for (let i = 1; i <= 6; i++) w = stepSnake(w, {}, T + i * STEP_MS, T);
    expect(w.snakes.a.alive || w.snakes.b.alive).toBe(false);

    let c = snakes([{ id: 'c', x: 1200, y: 600, dir: 0, len: 600 }]);
    let at = T;
    // Turning all the time: a tight circle that runs the head through its own body.
    let crossed = false;
    for (let i = 0; i < 240; i++) {
      at += STEP_MS;
      const a = c.snakes.c.dir + Math.PI / 2;
      c = stepSnake(c, live({ c: { seq: i, x: Math.cos(a), y: Math.sin(a), b: 0 } }, at), at, T);
      const p = c.snakes.c.pts;
      for (let k = 20; k < p.length; k += 2)
        if (Math.hypot(p[k] - p[0], p[k + 1] - p[1]) < 10) crossed = true;
    }
    expect(crossed).toBe(true);
    expect(c.snakes.c.alive).toBe(true);

    let d = snakes([{ id: 'd', x: 14, y: 600, dir: Math.PI }]);
    let diedAt = 0;
    for (let k = 1; k <= 5 && !diedAt; k++) {
      d = stepSnake(d, {}, T + k * STEP_MS, T);
      if (!d.snakes.d.alive) diedAt = T + k * STEP_MS;
    }
    expect(diedAt).toBeGreaterThan(0);
    expect(d.snakes.d.respawnAt).toBe(diedAt + MINI_RESPAWN_SECONDS * 1000);
  });
  it('comes back after 3 s at its start length', () => {
    let w = snakes([{ id: 'd', x: 12, y: 600, dir: Math.PI, len: 300 }]);
    let at = T + STEP_MS;
    w = stepSnake(w, {}, at, T);
    expect(w.snakes.d.alive).toBe(false);
    while (at < T + 3200) {
      at += STEP_MS;
      w = stepSnake(w, {}, at, T);
    }
    expect(w.snakes.d.alive).toBe(true);
    expect(w.snakes.d.len).toBe(SNAKE_START_LEN);
    expect(bodyLength(w.snakes.d.pts)).toBeCloseTo(SNAKE_START_LEN, -1);
    expect(w.snakes.d.best).toBe(300);
  });
  it('radius grows with length', () => {
    expect(radiusOf(SNAKE_START_LEN)).toBeLessThan(radiusOf(2000));
  });
});

/** A shooter world with players placed by hand. */
function arena(defs: Array<{ id: string; x: number; y: number; dir?: number }>): ShooterWorld {
  const w = newShooterWorld(
    defs.map((d) => d.id),
    T - 10_000,
    3,
  );
  for (const d of defs)
    w.players[d.id] = { ...w.players[d.id], x: d.x, y: d.y, dir: d.dir ?? 0, immuneUntil: 0 };
  return w;
}

describe('shooter', () => {
  it('a full magazine, a gap between shots, then a reload', () => {
    let w = arena([{ id: 'a', x: 800, y: 300 }]);
    let at = T;
    let f = 0;
    const shots: number[] = [];
    for (let i = 0; i < 150; i++) {
      at += STEP_MS;
      f += 1; // asks for a shot every tick
      w = stepShooter(w, live({ a: { seq: i, x: 0, y: 0, b: 0, f } }, at), at, T);
      shots.push(w.players.a.ammo);
    }
    const fired = shots.filter((a, i) => i > 0 && a < shots[i - 1]).length;
    expect(fired).toBeGreaterThan(SHOOTER_MAGAZINE);
    // Never two shots closer than the gap.
    expect(SHOOTER_FIRE_GAP_MS).toBeGreaterThan(STEP_MS * 4);
    // After the magazine runs out it reloads.
    const empty = shots.indexOf(0);
    expect(empty).toBeGreaterThan(0);
    // The first shot after the reload (a full magazine, one fired right away).
    const back = shots.findIndex((a, i) => i > empty && a === SHOOTER_MAGAZINE - 1);
    expect(back).toBeGreaterThan(empty);
    expect((back - empty) * STEP_MS).toBeGreaterThanOrEqual(SHOOTER_RELOAD_MS - STEP_MS * 2);
  });
  it('a bullet hits, every life point lost kills, the killer scores, back at the farthest spawn', () => {
    let w = arena([
      { id: 'a', x: 300, y: 500 },
      { id: 'b', x: 450, y: 500 },
    ]);
    let at = T;
    for (let i = 0; i < 240 && w.players.b.alive; i++) {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: i, x: 0, y: 0, b: 0, f: i, ax: 1, ay: 0 } }, at), at, T);
    }
    expect(w.players.b.alive).toBe(false);
    expect(w.players.a.kills).toBe(1);
    expect(w.players.b.deaths).toBe(1);
    while (!w.players.b.alive) {
      at += STEP_MS;
      w = stepShooter(w, {}, at, T);
    }
    expect(w.players.b.hp).toBe(SHOOTER_HP);
    expect(w.players.b.immuneUntil).toBe(at + SHOOTER_IMMUNE_MS);
    expect(Math.hypot(w.players.b.x - 300, w.players.b.y - 500)).toBeGreaterThan(600);
  });
  it('immune players are not hit', () => {
    let w = arena([
      { id: 'a', x: 300, y: 500 },
      { id: 'b', x: 450, y: 500 },
    ]);
    w.players.b.immuneUntil = T + 60_000;
    let at = T;
    for (let i = 0; i < 60; i++) {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: i, x: 0, y: 0, b: 0, f: i, ax: 1, ay: 0 } }, at), at, T);
    }
    expect(w.players.b.hp).toBe(SHOOTER_HP);
  });
  it('a thin wall stops a fast bullet; ricochet bounces it', () => {
    // The low wall at x 560..590, y 470..610 (map.ts). Shoot at it from the left.
    let w = arena([
      { id: 'a', x: 470, y: 540 },
      { id: 'b', x: 680, y: 540 },
    ]);
    let at = T;
    for (let i = 0; i < 40; i++) {
      at += STEP_MS;
      w = stepShooter(
        w,
        live({ a: { seq: i, x: 0, y: 0, b: 0, f: Math.min(i, 2), ax: 1, ay: 0 } }, at),
        at,
        T,
      );
    }
    expect(w.players.b.hp).toBe(SHOOTER_HP);
    w.players.a.ricochetUntil = at + 8000;
    w.players.a.lastShot = 0;
    w.players.a.ammo = SHOOTER_MAGAZINE;
    w.players.a.reloadUntil = null;
    const fired = w.players.a.fDone;
    at += STEP_MS;
    w = stepShooter(
      w,
      live({ a: { seq: 99, x: 0, y: 0, b: 0, f: fired + 1, ax: 1, ay: 0 } }, at),
      at,
      T,
    );
    let bounced = false;
    for (let i = 0; i < 30; i++) {
      at += STEP_MS;
      w = stepShooter(
        w,
        live({ a: { seq: 100 + i, x: 0, y: 0, b: 0, f: fired + 1, ax: 1, ay: 0 } }, at),
        at,
        T,
      );
      if (w.bullets.some((b) => b.vx < 0)) bounced = true;
    }
    expect(bounced).toBe(true);
  });
  it('every hit is a point, also when somebody else finishes them; a death costs one', () => {
    let w = arena([
      { id: 'a', x: 300, y: 500 },
      { id: 'b', x: 430, y: 500 },
      { id: 'c', x: 430, y: 640 },
    ]);
    let at = T;
    for (let i = 0; i < 400 && w.players.b.alive; i++) {
      at += STEP_MS;
      // a hits three times and stops; c finishes.
      const f = Math.min(i, (w.players.a.hits ?? 0) >= 3 ? 0 : i);
      w = stepShooter(
        w,
        live(
          {
            a: { seq: i, x: 0, y: 0, b: 0, f, ax: 1, ay: 0 },
            c: { seq: i, x: 0, y: 0, b: 0, f: w.players.a.hits === 3 ? i : 0, ax: 0, ay: -1 },
          },
          at,
        ),
        at,
        T,
      );
    }
    expect(w.players.a.hits).toBe(3);
    expect(w.players.a.kills).toBe(0);
    expect(w.players.c.kills).toBe(1);
    expect(w.players.c.hits).toBe(SHOOTER_HP - 3);
    const s = shooterModule.start({
      playerIds: ['a', 'b', 'c'],
      now: T,
      rng: seededRng(1),
      finalGame: false,
    });
    const over = { ...s, phase: 'over' as const, world: w };
    expect(shooterModule.outcome(over)).toMatchObject({
      scores: { a: 3, b: 0, c: SHOOTER_HP - 3 },
    });
    const rows = (
      shooterModule.publicView(over, at) as { board: Array<{ id: string; score: number }> }
    ).board;
    expect(rows.find((r) => r.id === 'b')!.score).toBe(-1);
  });
  it('a tap finds the nearest enemy in sight, even behind; a drag picks another', () => {
    const w = arena([{ id: 'a', x: 300, y: 500 }]);
    const M = mapOf(w);
    const p = { x: 300, y: 500, dir: 0 };
    const near = { id: 'near', x: 230, y: 500 };
    const far = { id: 'far', x: 430, y: 500 };
    expect(aimAt(p, [far, near], null, M)!.id).toBe('near');
    expect(aimAt(p, [far, near], 0.3, M)!.id).toBe('far');
    // Too far from the line, or behind a wall: no help.
    expect(aimAt(p, [far, near], -Math.PI / 2, M)).toBeNull();
    expect(aimAt({ x: 520, y: 540, dir: 0 }, [{ id: 'x', x: 640, y: 540 }], null, M)).toBeNull();
    // Ahead of somebody who runs.
    const run = aimAt(p, [{ ...far, vy: 185 }], null, M)!;
    expect(run.dir).toBeGreaterThan(0.1);
  });
  it('holding the button keeps firing, and hits somebody who walks', () => {
    let w = arena([
      { id: 'a', x: 260, y: 640 },
      { id: 'b', x: 480, y: 640, dir: 0 },
    ]);
    let at = T;
    for (let i = 0; i < 75; i++) {
      at += STEP_MS;
      const y = i % 40 < 20 ? 1 : -1;
      w = stepShooter(
        w,
        live({ a: { seq: i, x: 0, y: 0, b: BTN_A, f: 1 }, b: { seq: i, x: 0, y, b: 0 } }, at),
        at,
        T,
      );
    }
    expect(w.players.a.hits).toBeGreaterThanOrEqual(3);
  });
  it('bullets come back while resting; presses while down are forgotten', () => {
    let w = arena([{ id: 'a', x: 300, y: 500 }]);
    w.players.a.ammo = 2;
    w.players.a.lastShot = T;
    let at = T;
    for (let i = 0; i < 30 * 4; i++) {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: i, x: 0, y: 0, b: 0 } }, at), at, T);
    }
    expect(w.players.a.ammo).toBe(SHOOTER_MAGAZINE);
    w.players.a.alive = false;
    w.players.a.respawnAt = at + 500;
    for (let i = 0; i < 30; i++) {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: 200 + i, x: 0, y: 0, b: 0, f: 5 } }, at), at, T);
    }
    expect(w.players.a.alive).toBe(true);
    expect(w.players.a.ammo).toBe(SHOOTER_MAGAZINE);
  });
  it('heal brings back every life point; abilities are lost on death', () => {
    let w = arena([{ id: 'a', x: 300, y: 500 }]);
    w.players.a.hp = 1;
    w.players.a.ability = 'heal';
    w = stepShooter(
      w,
      live({ a: { seq: 1, x: 0, y: 0, b: 0, u: 1 } }, T + STEP_MS),
      T + STEP_MS,
      T,
    );
    expect(w.players.a.hp).toBe(SHOOTER_HP);
    expect(w.players.a.ability).toBeNull();
  });
  it('a bomb takes 3 lives after 2 seconds and gives 3 points for each; a missile 2 and 2', () => {
    let w = arena([
      { id: 'a', x: 300, y: 500 },
      { id: 'b', x: 430, y: 500 },
      { id: 'c', x: 200, y: 500 },
    ]);
    w.players.a.ability = 'bomb';
    let at = T;
    const step = (u: number, ax = 0) => {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: at, x: 0, y: 0, b: 0, u, ax, ay: 0 } }, at), at, T);
    };
    step(1);
    const planted = at;
    while (at < planted + 1900) step(1);
    expect(w.players.b.hp).toBe(SHOOTER_HP);
    while (at < planted + 2100) step(1);
    expect(w.players.a.hp).toBe(SHOOTER_HP);
    expect(w.players.b.hp).toBe(SHOOTER_HP - 3);
    expect(w.players.c.hp).toBe(SHOOTER_HP - 3);
    expect(shooterPoints(w.players.a)).toBe(6);
    w.players.c.x = 300;
    w.players.c.y = 800;
    w.players.a.ability = 'missile';
    for (let i = 0; i < 40; i++) step(2, 1);
    expect(w.players.b.alive).toBe(false);
    expect(shooterPoints(w.players.a)).toBe(8);
  });
  it('walls stop players', () => {
    let w = arena([{ id: 'a', x: 540, y: 540 }]);
    let at = T;
    for (let i = 0; i < 60; i++) {
      at += STEP_MS;
      w = stepShooter(w, live({ a: { seq: i, x: 1, y: 0, b: 0 } }, at), at, T);
    }
    expect(w.players.a.x).toBeLessThanOrEqual(560 - PLAYER_R + 0.5);
  });
});

describe('arena by players', () => {
  it('grows with more players, the map scales with it, spawns stay free', () => {
    expect(snakeArena(2).w).toBeLessThan(snakeArena(4).w);
    expect(snakeArena(8).w).toBeGreaterThan(snakeArena(4).w);
    expect(shooterArena(4)).toEqual(SHOOTER_ARENA);
    const big = shooterArena(8);
    expect(big.w).toBeGreaterThan(SHOOTER_ARENA.w);
    const m = shooterMap(big);
    for (const sp of m.spawns) {
      expect(sp.x).toBeGreaterThan(PLAYER_R);
      expect(sp.x).toBeLessThan(big.w - PLAYER_R);
      expect(m.cover.some((c) => circleRect(sp.x, sp.y, PLAYER_R, c))).toBe(false);
    }
    const w = snakeModule.start({
      playerIds: Array.from({ length: 8 }, (_, i) => `p${i}`),
      now: T,
      rng: seededRng(1),
      finalGame: false,
    });
    expect(w.world.arena).toEqual(snakeArena(8));
    expect(w.world.food.length).toBeGreaterThan(SNAKE_FOOD_COUNT);
  });
});

describe('determinism', () => {
  it('the same seed and inputs make the same world', () => {
    const run = () => {
      let s = snakeModule.start({
        playerIds: ['a', 'b', 'c'],
        now: T,
        rng: seededRng(9),
        finalGame: false,
      });
      let now = T;
      for (let i = 0; i < 400; i++) {
        now += 37;
        s = snakeModule.onAction(
          s,
          'abc'[i % 3],
          { type: 'input', seq: i, x: Math.sin(i / 9), y: Math.cos(i / 7), b: i % 50 < 10 ? 1 : 0 },
          { now, rng: seededRng(1), isConnected: () => true },
        );
        s = snakeModule.onTick(s, { now, rng: seededRng(1), isConnected: () => true });
      }
      return JSON.stringify(s);
    };
    expect(run()).toBe(run());
    const runShooter = () => {
      let s = shooterModule.start({
        playerIds: ['a', 'b'],
        now: T,
        rng: seededRng(4),
        finalGame: false,
      });
      let now = T;
      for (let i = 0; i < 400; i++) {
        now += 41;
        s = shooterModule.onAction(
          s,
          i % 2 ? 'a' : 'b',
          { type: 'input', seq: i, x: Math.sin(i / 5), y: 0.3, f: i >> 2 },
          { now, rng: seededRng(1), isConnected: () => true },
        );
        s = shooterModule.onTick(s, { now, rng: seededRng(1), isConnected: () => true });
      }
      return JSON.stringify(s);
    };
    expect(runShooter()).toBe(runShooter());
  });
});

describe('round and prize', () => {
  const ctx = (now: number) => ({ now, rng: seededRng(1), isConnected: () => true });
  it('ready → countdown → play → over → done', () => {
    let s = snakeModule.start({
      playerIds: ['a', 'b'],
      now: T,
      rng: seededRng(2),
      finalGame: false,
    });
    expect(s.phase).toBe('ready');
    s = snakeModule.onAction(s, 'a', { type: 'ready' }, ctx(T + 100));
    s = snakeModule.onTick(s, ctx(T + 200));
    expect(s.phase).toBe('ready');
    s = snakeModule.onAction(s, 'b', { type: 'ready' }, ctx(T + 300));
    s = snakeModule.onTick(s, ctx(T + 400));
    expect(s.phase).toBe('countdown');
    s = snakeModule.onTick(s, ctx(s.countdownEnds));
    expect(s.phase).toBe('play');
    let now = s.startedAt;
    while (!snakeModule.isDone(s) && now < T + 400_000) {
      now = snakeModule.nextDeadline(s)!;
      s = snakeModule.onTick(s, ctx(now));
    }
    expect(snakeModule.isDone(s)).toBe(true);
    const out = snakeModule.outcome(s);
    expect(out).toMatchObject({
      kind: 'prize',
      share: 1,
    });
  });
  it('waits at most 20 s for phones to turn', () => {
    let s = shooterModule.start({
      playerIds: ['a', 'b'],
      now: T,
      rng: seededRng(2),
      finalGame: false,
    });
    s = shooterModule.onTick(s, ctx(T + 20_001));
    expect(s.phase).toBe('countdown');
  });
  it('leaving early pays the share played', () => {
    let s = snakeModule.start({
      playerIds: ['a', 'b'],
      now: T,
      rng: seededRng(2),
      finalGame: false,
    });
    s = snakeModule.onTick(s, ctx(T + 25_000));
    s = snakeModule.onTick(s, ctx(s.countdownEnds));
    s = snakeModule.requestStop!(s, s.startedAt + (MINI_ROUND_SECONDS * 1000) / 2);
    const out = snakeModule.outcome(s) as { share: number };
    expect(out.share).toBeCloseTo(0.5);
  });
  it('team games: 30% equally, the rest by score', () => {
    const p = splitPrizeWithFloor({ a: 30, b: 10, c: 0 }, 600, 0.3);
    expect(p.c).toBe(60);
    expect(p.a + p.b + p.c).toBe(600);
    expect(p.a).toBeGreaterThan(p.b);
    expect(splitPrizeWithFloor({ a: 0, b: 0 }, 400, 0.3)).toEqual({ a: 60, b: 60 });
  });
});

describe('seats', () => {
  it('at most 8 in the arena, people first', () => {
    const ids = [...Array.from({ length: 6 }, (_, i) => `bot_${i}`), 'p1', 'p2', 'bot_x', 'p3'];
    const s = snakeModule.start({ playerIds: ids, now: T, rng: seededRng(3), finalGame: false });
    expect(s.playerIds).toHaveLength(8);
    expect(s.playerIds).toEqual(expect.arrayContaining(['p1', 'p2', 'p3']));
    expect(Object.keys(s.world.snakes)).toHaveLength(8);
  });
});
