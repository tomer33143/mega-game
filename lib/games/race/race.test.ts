import { describe, expect, it } from 'vitest';
import {
  RACE_BOLT_REACH,
  RACE_BOOST,
  RACE_CAR_RADIUS,
  RACE_VERGE,
  RACE_COAST,
  RACE_GRIP_LOSS,
  RACE_TOP,
} from '@/lib/economy/config';
import { BTN_A, BTN_B, STEP_MS, type RtInput } from '@/lib/minigames/core';
import { seededRng } from '@/lib/random';
import type { BotLevel } from '@/lib/bots/brain';
import { raceBot } from './bot';
import {
  drawTracks,
  drive,
  keepIn,
  lapsOf,
  newRaceWorld,
  predict,
  racePoints,
  RaceWorld,
  speedCap,
  startRaceWorld,
  stepRace,
  track,
  type Car,
} from './engine';
import { raceModule, type RaceState } from './module';
import { buildTrack, getTrack, locate, pointAt, validateTrack } from './track';
import { TRACKS } from './tracks';

const T0 = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

const carOn = (trackId: string, s: number, lat = 0): Car => {
  const t = getTrack(trackId);
  const p = pointAt(t, s, lat);
  const w = newRaceWorld(['a'], 1);
  return { ...w.cars.a, x: p.x, y: p.y, dir: p.dir, at: Math.round(s / t.step) % t.pts.length };
};

/** Bots drive a game of one race (or more) straight on the engine, 100 ms per decision. */
function runBots(opts: {
  n: number;
  seed: number;
  level: BotLevel | BotLevel[];
  races?: number;
  tracks?: string[];
  loss?: number;
  inputs?: Array<Record<string, RtInput>>;
}) {
  const names = ids(opts.n);
  const rng = seededRng(opts.seed);
  const levelOf = (i: number) => (Array.isArray(opts.level) ? opts.level[i] : opts.level);
  let world = newRaceWorld(names, opts.seed);
  world = { ...world, races: opts.races ?? 1, tracks: opts.tracks ?? world.tracks };
  world = startRaceWorld(world, T0);
  let inputs: Record<string, RtInput> = {};
  const presses: Record<string, number> = Object.fromEntries(names.map((id) => [id, 0]));
  const log: Array<Record<string, RtInput>> = [];
  const times: Record<string, number> = {};
  let at = T0;
  let tick = 0;
  let dropped = 0;
  for (; tick < 30 * 1000 && world.moment !== 'done'; tick++) {
    at += STEP_MS;
    if (opts.inputs) inputs = opts.inputs[tick] ?? inputs;
    else if (tick % 3 === 0) {
      const state = {
        ...raceModule.start({ playerIds: names, now: T0, rng, finalGame: false }),
        phase: 'play',
        startedAt: T0,
        lastStepAt: at,
        inputs,
        world,
      } as RaceState;
      const pub = raceModule.publicView(state, at);
      names.forEach((id, i) => {
        const d = raceBot.decide(
          { level: levelOf(i), rng, now: at, traits: {} as never },
          { pub, me: raceModule.privateView(state, id, at) } as never,
          id,
        );
        const a = d?.action as { x: number; y: number; b: number; f: number } | undefined;
        if (a && a.f > presses[id]) presses[id] = Math.max(presses[id] + 1, a.f);
        if (opts.loss && rng() < opts.loss) return void dropped++;
        inputs = {
          ...inputs,
          [id]: { seq: tick, x: a?.x ?? 0, y: a?.y ?? 0, b: a?.b ?? 0, f: presses[id], at },
        };
      });
    }
    log.push(inputs);
    world = stepRace(world, inputs, at, T0);
    for (const c of Object.values(world.cars))
      if (c.finished !== null && world.moment === 'race' && !(c.id in times))
        times[c.id] = tick / 30 - 4;
  }
  return { world, log, seconds: tick / 30, times, dropped, presses };
}

describe('the ten tracks', () => {
  it.each(TRACKS.map((t) => [t.id, t] as const))('%s is fine to race on', (_, def) => {
    expect(validateTrack(def)).toEqual([]);
    const laps = lapsOf(getTrack(def.id));
    expect(laps).toBeGreaterThanOrEqual(4);
    expect(laps).toBeLessThanOrEqual(7);
  });
  it('are ten, with different names, and all four looks', () => {
    expect(TRACKS).toHaveLength(10);
    expect(new Set(TRACKS.map((t) => t.name)).size).toBe(10);
    expect(new Set(TRACKS.map((t) => t.theme)).size).toBe(4);
  });
  it('a bad track is caught: an eight, a long thin one, a bolt off the road', () => {
    const eight = TRACKS[0].centerline.map((_, i, a): [number, number] => {
      const u = (i / a.length) * Math.PI * 2;
      return [18 + 17 * Math.sin(u), 9 + 9 * Math.sin(2 * u)];
    });
    expect(validateTrack({ ...TRACKS[0], centerline: eight }).join()).toMatch(/apart/);
    const thin = TRACKS[0].centerline.map(([x, y]): [number, number] => [x * 1.4, y * 0.7]);
    expect(validateTrack({ ...TRACKS[0], centerline: thin }).join()).toMatch(/shape/);
    const bolt = { ...TRACKS[0], boltAt: [{ at: 0.1, offset: 2 }] };
    expect(validateTrack(bolt).join()).toMatch(/bolt/);
  });
  it('a draw has all ten, each once', () => {
    expect(new Set(drawTracks(5)).size).toBe(10);
  });
});

describe('driving', () => {
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const go = (
    c: Car,
    aim: number | null,
    pedals: { gas?: boolean; brake?: boolean },
    n: number,
  ) => {
    for (let i = 0; i < n; i++)
      drive(c, { aim, gas: !!pedals.gas, brake: !!pedals.brake }, getTrack('ring'));
  };

  it('turning costs a little speed, grass a lot, a boost lifts the ceiling', () => {
    expect(speedCap(0, false, false)).toBe(RACE_TOP);
    expect(speedCap(1, false, false)).toBeCloseTo(RACE_TOP * (1 - RACE_GRIP_LOSS));
    expect(speedCap(-1, false, false)).toBeCloseTo(RACE_TOP * (1 - RACE_GRIP_LOSS));
    expect(speedCap(0, true, false)).toBeCloseTo(RACE_TOP * 0.55);
    expect(speedCap(0, false, true)).toBeCloseTo(RACE_TOP * 1.6);
  });

  it('the car goes where the wheel points, whichever way it stood, by the short way', () => {
    for (let k = 0; k < 16; k++) {
      const c = carOn('ring', 0);
      c.speed = 6;
      // Away from the road, so nothing helps it there.
      const aim = c.dir + Math.PI / 2 + (k / 15) * Math.PI;
      const first = wrap(aim - c.dir);
      const was = c.dir;
      go(c, aim, {}, 1);
      if (Math.abs(first) < 3) expect(Math.sign(wrap(c.dir - was))).toBe(Math.sign(first));
      c.speed = 0;
      go(c, aim, {}, 30);
      expect(Math.abs(wrap(c.dir - aim))).toBeLessThan(0.05);
    }
  });

  it('gas goes, brake stops, neither rolls out, and a boost needs no gas', () => {
    const c = carOn('ring', 0);
    // Only the speed matters here: the car stays where it is, far from any wall.
    const still = (car: Car, aim: null, pedals: Parameters<typeof go>[2], n: number) => {
      const { x, y } = car;
      for (let i = 0; i < n; i++) {
        go(car, aim, pedals, 1);
        Object.assign(car, { x, y });
      }
    };
    still(c, null, { gas: true }, 40);
    expect(c.speed).toBeCloseTo(RACE_TOP, 1);
    still(c, null, {}, 30);
    expect(c.speed).toBeCloseTo(RACE_TOP - RACE_COAST, 1);
    still(c, null, { gas: true, brake: true }, 15);
    expect(c.speed).toBe(0);
    c.boost = 30;
    still(c, null, {}, 15);
    expect(c.speed).toBeGreaterThan(10);
  });

  it('slower turns tighter', () => {
    const turned = (speed: number) => {
      const c = carOn('ring', 0);
      c.speed = speed;
      const was = c.dir;
      go(c, was + Math.PI * 0.7, {}, 4);
      return Math.abs(wrap(c.dir - was));
    };
    expect(turned(4)).toBeGreaterThan(turned(12) * 1.5);
  });

  it('pointing roughly along the road is pulled to it, pointing away is not', () => {
    const c = carOn('ring', 5);
    const road = c.dir;
    go(c, road + 0.3, {}, 30);
    const off = Math.abs(wrap(c.dir - road));
    expect(off).toBeLessThan(0.27);
    const d = carOn('ring', 5);
    go(d, road + 1.6, {}, 30);
    expect(Math.abs(wrap(d.dir - road - 1.6))).toBeLessThan(0.02);
  });

  it('what the TV draws between steps ends exactly on the next step', () => {
    let w: RaceWorld = { ...startRaceWorld(newRaceWorld(['a'], 1), T0), moment: 'race' };
    for (let i = 1; i < 60; i++) {
      const at = T0 + i * STEP_MS;
      const input = {
        seq: i,
        x: Math.cos(i / 9),
        y: Math.sin(i / 9),
        b: i % 7 ? BTN_A : BTN_B,
        at,
      };
      const t = getTrack(w.tracks[0]);
      const mid = predict(w.cars.a, input, t, 1 / 60);
      const drawn = predict(w.cars.a, input, t, 1 / 30);
      const before = w.cars.a;
      w = stepRace(w, { a: input }, at, T0);
      expect(drawn.x).toBeCloseTo(w.cars.a.x, 6);
      expect(drawn.y).toBeCloseTo(w.cars.a.y, 6);
      expect(drawn.dir).toBeCloseTo(w.cars.a.dir, 6);
      expect(Math.hypot(mid.x - before.x, mid.y - before.y)).toBeLessThan(0.25);
    }
  });
});

/** Follows the road at a fixed distance from its middle, whatever the physics say. */
function rail(trackId: string, lat: number, laps: number) {
  const t = getTrack(trackId);
  const c = carOn(trackId, t.length - 2);
  c.progress = -2;
  for (let s = 0; s <= t.length * laps + 3; s += 0.6) {
    const i = locate(t, pointAt(t, s - 2).x, pointAt(t, s - 2).y).i;
    const most = (lat < 0 ? t.wall.left : t.wall.right)[i];
    Object.assign(c, pointAt(t, t.length - 2 + s, Math.max(-most, Math.min(most, lat))));
    keepIn(c, t);
    track(c, t);
  }
  return c;
}

describe('laps and walls', () => {
  it('back and forth over the finish 50 times is no lap', () => {
    const t = getTrack('ring');
    const c = carOn('ring', t.length - 1);
    c.progress = -1;
    for (let i = 0; i < 50; i++)
      for (const s of [1, t.length - 1]) {
        Object.assign(c, pointAt(t, s));
        track(c, t);
      }
    expect(c.laps).toBe(0);
    expect(Math.abs(c.progress + 1)).toBeLessThan(0.5);
  });

  it.each(TRACKS.map((t) => t.id))('%s: every lap counts, from wall to wall', (id) => {
    for (const lat of [-9, -3, -2, -1, 0, 1, 2, 3, 9])
      expect([lat, rail(id, lat, 2).laps]).toEqual([lat, 2]);
  });

  it.each(TRACKS.map((t) => t.id))('%s: no way through a wall, however wildly one drives', (id) => {
    const t = getTrack(id);
    const rng = seededRng(5);
    let far = 0;
    let jump = 0;
    let out = 0;
    for (let k = 0; k < 12; k++) {
      const c = carOn(id, rng() * t.length);
      c.progress = locate(t, c.x, c.y).s;
      let aim = c.dir;
      for (let i = 0; i < 900; i++) {
        if (i % 25 === 0) aim = rng() * Math.PI * 2;
        if (i % 90 === 0) c.boost = 45;
        const was = c.progress;
        drive(c, { aim, gas: true, brake: false }, t);
        track(c, t);
        // The nearest road of all is its own: it never got to another stretch.
        const gap = Math.abs(locate(t, c.x, c.y).i - c.at);
        far = Math.max(far, Math.min(gap, t.pts.length - gap));
        jump = Math.max(jump, Math.abs(c.progress - was));
        out = Math.max(out, locate(t, c.x, c.y, c.at).dist - t.def.width / 2);
      }
    }
    expect(far).toBeLessThanOrEqual(16);
    expect(jump).toBeLessThan(5);
    expect(out).toBeLessThan(RACE_VERGE);
  });

  it('a wall slows, and more so head on; along it one still gets on', () => {
    const t = getTrack('ring');
    const run = (off: number) => {
      const c = carOn('ring', 2, t.wall.right[5] - RACE_CAR_RADIUS);
      c.speed = 10;
      const s = locate(t, c.x, c.y).s;
      for (let i = 0; i < 15; i++) {
        c.dir = pointAt(t, locate(t, c.x, c.y).s).dir + off;
        drive(c, { aim: null, gas: true, brake: false }, t);
      }
      expect(c.wall).toBe(true);
      return locate(t, c.x, c.y).s - s;
    };
    expect(run(0.3)).toBeGreaterThan(2);
    expect(run(0.3)).toBeGreaterThan(run(1.2) * 1.5);
  });

  it.each(TRACKS.map((t) => t.id))('%s: every bolt can be taken, with a full store too', (id) => {
    const t = getTrack(id);
    t.bolts.forEach((b, i) => {
      for (const side of [-1.3, -0.7, 0, 0.7, 1.3])
        for (const speed of [3, 12, 20])
          for (const charges of [0, RACE_BOOST.max]) {
            let w: RaceWorld = { ...startRaceWorld(newRaceWorld(['a'], 1), T0), moment: 'race' };
            w = { ...w, tracks: [id, ...w.tracks], bolts: t.bolts.map(() => 0) };
            // One step that passes beside the bolt at this distance, any speed.
            const way = pointAt(t, b.s, 0).dir;
            const x = b.x - Math.sin(way) * side - (Math.cos(way) * speed) / 60;
            const y = b.y + Math.cos(way) * side - (Math.sin(way) * speed) / 60;
            const at = locate(t, b.x, b.y).i;
            w = { ...w, cars: { a: { ...w.cars.a, x, y, dir: way, at, speed, charges } } };
            w = stepRace(w, {}, T0 + STEP_MS, T0);
            // Out there may be a wall: then it cannot pass that far out at all.
            if (Math.abs(b.lat + side) > t.def.width / 2 + 0.3) continue;
            expect([i, side, speed, w.bolts[i] > 0]).toEqual([i, side, speed, true]);
            expect(w.cars.a.charges).toBe(Math.min(RACE_BOOST.max, charges + 1));
          }
    });
    expect(RACE_BOLT_REACH).toBeGreaterThan(1.3);
  });
});

describe('races of bots', () => {
  it.each(TRACKS.map((t) => t.id))('%s: eight sharks all get home, in about a minute', (id) => {
    const r = runBots({ n: 8, seed: 3, level: 'shark', tracks: [id] });
    const laps = lapsOf(getTrack(id));
    if (process.env.RACE_REPORT)
      console.log(
        id,
        laps,
        'laps',
        Object.values(r.times)
          .map((s) => s.toFixed(1))
          .join(' '),
      );
    expect(r.world.moment).toBe('done');
    expect(Object.values(r.world.cars).filter((c) => c.laps >= laps).length).toBeGreaterThan(5);
    const best = Math.min(...Object.values(r.times));
    expect(best).toBeGreaterThan(35);
    expect(best).toBeLessThan(75);
    expect(
      Object.values(r.world.cars)
        .map((c) => c.finished)
        .sort(),
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('many races, any level and number of cars: every one ends', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const n = 2 + (seed % 7);
      const r = runBots({ n, seed, level: (['easy', 'normal', 'shark'] as const)[seed % 3] });
      expect(r.world.moment).toBe('done');
      expect(r.world.ended).toBe(1);
      const sum = Object.values(r.world.cars).reduce((a, c) => a + c.points, 0);
      expect(sum).toBe((n * (n - 1)) / 2 + 2);
    }
  });

  it('the levels are levels: a shark is home before an easy bot', () => {
    let ahead = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = runBots({ n: 2, seed, level: ['shark', 'easy'] });
      if (r.world.cars.p1.wins) ahead++;
    }
    expect(ahead).toBeGreaterThanOrEqual(5);
  });

  it('the same inputs give the same race (a replay from the log)', () => {
    const a = runBots({ n: 5, seed: 9, level: 'normal' });
    const b = runBots({ n: 5, seed: 9, level: 'normal', inputs: a.log });
    expect(b.world).toEqual(a.world);
  });

  it('10% of the messages lost: it still ends, and no press of boost is lost', () => {
    const r = runBots({ n: 6, seed: 4, level: 'normal', loss: 0.1 });
    expect(r.dropped).toBeGreaterThan(100);
    expect(r.world.moment).toBe('done');
    // A press goes out in a lost message; the counter in the next one brings it.
    let w: RaceWorld = { ...startRaceWorld(newRaceWorld(['a'], 1), T0), moment: 'race' };
    w = { ...w, cars: { a: { ...w.cars.a, charges: 2 } } };
    const input = (f: number, at: number) => ({ a: { seq: at, x: 0, y: 0, b: 0, f, at } });
    w = stepRace(w, input(0, T0 + 33), T0 + 33, T0);
    w = stepRace(w, input(2, T0 + 99), T0 + 99, T0);
    expect(w.cars.a.charges).toBe(0);
    expect(w.cars.a.boost).toBeGreaterThan(RACE_BOOST.seconds * 30);
  });

  it('nobody touches a phone: the race ends by the clock', () => {
    let w = startRaceWorld({ ...newRaceWorld(ids(3), 2), races: 1 }, T0);
    let i = 0;
    for (; i < 6000 && w.moment !== 'done'; i++) w = stepRace(w, {}, T0 + i * STEP_MS, T0);
    expect(w.moment).toBe('done');
    expect(i / 30).toBeLessThan(170);
  });
});

describe('a person can drive it', () => {
  /** Always on the gas, points a bit ahead along the road, 250 ms late and 10 degrees off. */
  const person = (id: string, brakes: boolean) => {
    const t = getTrack(id);
    const rng = seededRng(7);
    let w: RaceWorld = startRaceWorld({ ...newRaceWorld(['a'], 1), races: 1, tracks: [id] }, T0);
    const late: Array<{ x: number; y: number; b: number }> = [];
    let grass = 0;
    let ticks = 0;
    let wobble = 0;
    for (let i = 1; i < 30 * 160 && w.moment !== 'table'; i++) {
      const c = w.cars.a;
      if (i % 8 === 0) wobble = (rng() * 2 - 1) * 0.18;
      const s = c.progress + t.length;
      const goal = pointAt(t, s + 2 + c.speed * 0.42);
      const aim = Math.atan2(goal.y - c.y, goal.x - c.x) + wobble;
      const sharp = Math.abs(Math.atan2(Math.sin(aim - c.dir), Math.cos(aim - c.dir)));
      const b = brakes && sharp > 0.6 && c.speed > 9 ? BTN_B : BTN_A;
      late.push({ x: Math.cos(aim), y: Math.sin(aim), b });
      const at = T0 + i * STEP_MS;
      const go = late.length > 8 ? late.shift()! : { x: 0, y: 0, b: 0 };
      w = stepRace(w, { a: { seq: i, ...go, f: 0, at } }, at, T0);
      if (w.moment !== 'race') continue;
      ticks++;
      if (w.cars.a.grass) grass++;
    }
    return { laps: w.cars.a.laps, seconds: ticks / 30, grass: grass / ticks };
  };
  it.each(TRACKS.map((t) => t.id))('%s: late and a little off, still home on the road', (id) => {
    for (const brakes of [false, true]) {
      const r = person(id, brakes);
      if (process.env.RACE_REPORT)
        console.log(id, brakes, r.seconds.toFixed(1), (r.grass * 100).toFixed(0) + '% grass');
      expect(r.laps).toBe(lapsOf(getTrack(id)));
      expect(r.seconds).toBeLessThan(100);
      expect(r.grass).toBeLessThan(0.25);
    }
  });
});

describe('the game around it', () => {
  it('points: 9, 6, 5, 4, 3, 2, 1, 0 for eight', () => {
    expect(ids(8).map((_, i) => racePoints(i + 1, 8))).toEqual([9, 6, 5, 4, 3, 2, 1, 0]);
  });
  it('only the TV picks how many races, and only 1, 3 or 5', () => {
    const ctx = { now: T0, rng: seededRng(1), isConnected: () => true };
    const s = raceModule.start({ playerIds: ids(2), finalGame: false, ...ctx });
    expect(() => raceModule.onAction(s, 'p1', { type: 'races', races: 5 }, ctx)).toThrow();
    expect(() => raceModule.onAction(s, '__host__', { type: 'races', races: 4 }, ctx)).toThrow();
    const picked = raceModule.onAction(s, '__host__', { type: 'races', races: 5 }, ctx);
    expect(picked.world.races).toBe(5);
    expect(raceModule.outcome(picked)).toMatchObject({ split: 'rank', prizePerPlayer: 200 });
  });
  it('the live table does not flicker when two cars drive side by side', () => {
    let w: RaceWorld = { ...startRaceWorld(newRaceWorld(['a', 'b'], 1), T0), moment: 'race' };
    const t = buildTrack(TRACKS.find((d) => d.id === w.tracks[0])!);
    let swaps = 0;
    for (let i = 1; i < 90; i++) {
      const s = 5 + i * 0.3;
      const put = (id: string, ds: number, lat: number): Car => {
        const p = pointAt(t, s + ds, lat);
        return { ...w.cars[id], x: p.x, y: p.y, dir: p.dir, speed: 0 };
      };
      const lead = i % 2 ? 0.2 : -0.2;
      w = { ...w, cars: { a: put('a', lead, -1), b: put('b', -lead, 1) } };
      const before = w.order.join();
      w = stepRace(w, {}, T0 + i * STEP_MS, T0 + i * STEP_MS);
      if (w.order.join() !== before) swaps++;
    }
    expect(swaps).toBeLessThanOrEqual(1);
  });
});
