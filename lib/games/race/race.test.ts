import { describe, expect, it } from 'vitest';
import { RACE_BOOST, RACE_GATES, RACE_TOP } from '@/lib/economy/config';
import { STEP_MS, type RtInput } from '@/lib/minigames/core';
import { seededRng } from '@/lib/random';
import type { BotLevel } from '@/lib/bots/brain';
import { raceBot } from './bot';
import {
  drawTracks,
  drive,
  lapsOf,
  newRaceWorld,
  racePoints,
  RaceWorld,
  speedCap,
  startRaceWorld,
  stepRace,
  track,
  type Car,
} from './engine';
import { raceModule, type RaceState } from './module';
import { buildTrack, crosses, getTrack, pointAt, validateTrack } from './track';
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
        const a = d?.action as { x: number; y: number; f: number } | undefined;
        if (a && a.f > presses[id]) presses[id] = Math.max(presses[id] + 1, a.f);
        if (opts.loss && rng() < opts.loss) return void dropped++;
        inputs = {
          ...inputs,
          [id]: { seq: tick, x: a?.x ?? 0, y: a?.y ?? 0, b: 0, f: presses[id], at },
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
  it('steering costs speed, grass costs speed, a boost lifts only the ceiling', () => {
    expect(speedCap(0, false, false)).toBe(RACE_TOP);
    expect(speedCap(1, false, false)).toBeCloseTo(RACE_TOP * 0.45);
    expect(speedCap(-1, false, false)).toBeCloseTo(RACE_TOP * 0.45);
    expect(speedCap(0, true, false)).toBeCloseTo(RACE_TOP * 0.55);
    // A boost at full lock is still slower than no boost on a straight.
    expect(speedCap(1, false, true)).toBeLessThan(RACE_TOP);
  });
  it('a car goes where it points and reaches full speed in 1.5 s', () => {
    const t = getTrack('ring');
    const c = carOn('ring', 0);
    c.speed = 0;
    for (let i = 0; i < 45; i++) drive(c, 0, 0, t);
    expect(c.speed).toBeCloseTo(RACE_TOP, 1);
  });
});

/** Follows the middle of the road at a fixed distance from it, whatever the physics say. */
function rail(trackId: string, lat: number, laps: number) {
  const t = getTrack(trackId);
  const c = carOn(trackId, t.length - 2, lat);
  c.nextGate = 1;
  let gates = 0;
  const step = 0.6;
  const n = Math.ceil((t.length * laps + 3) / step);
  for (let i = 1; i <= n; i++) {
    const p = pointAt(t, t.length - 2 + i * step, lat);
    const [px, py, before] = [c.x, c.y, c.nextGate];
    c.x = p.x;
    c.y = p.y;
    c.dir = p.dir;
    track(c, px, py, t);
    if (c.nextGate !== before) gates++;
  }
  return { c, gates };
}

describe('laps', () => {
  it('back and forth over the finish 50 times is no lap', () => {
    const t = getTrack('ring');
    const c = carOn('ring', t.length - 1);
    for (let i = 0; i < 50; i++)
      for (const s of [1, t.length - 1]) {
        const p = pointAt(t, s);
        const [px, py] = [c.x, c.y];
        c.x = p.x;
        c.y = p.y;
        track(c, px, py, t);
      }
    expect(c.laps).toBe(0);
    expect(c.progress).toBeLessThan(2);
  });

  it.each(TRACKS.map((t) => t.id))('%s: every clean lap counts, at every offset', (id) => {
    const half = getTrack(id).def.width / 2;
    // From grass to grass (the gates reach 0.8 of the width to each side).
    for (const k of [-1.35, -1, -0.5, 0, 0.5, 1, 1.35]) {
      const { c, gates } = rail(id, half * k, 2);
      expect([k, c.laps, gates]).toEqual([k, 2, 2 * RACE_GATES]);
      expect(c.missed).toBe(false);
    }
  });

  it('a shortcut that skips a gate is not a lap, and gives no progress', () => {
    const t = getTrack('ring');
    const c = carOn('ring', t.length - 1);
    const go = (s: number) => {
      const p = pointAt(t, s);
      const [px, py] = [c.x, c.y];
      c.x = p.x;
      c.y = p.y;
      c.at = Math.round(s / t.step) % t.pts.length;
      track(c, px, py, t);
    };
    for (let s = 0; s < t.length * 0.3; s += 0.5) go(s);
    expect(c.nextGate).toBe(3);
    // Straight over the infield to the other side.
    const at = c.progress;
    go(t.length * 0.7);
    go(t.length * 0.72);
    expect(c.missed).toBe(true);
    expect(c.nextGate).toBeLessThanOrEqual(4);
    expect(c.progress).toBeLessThan(t.gates[4].s + 0.01);
    expect(c.progress).toBeGreaterThanOrEqual(at);
    for (let s = t.length * 0.72; s < t.length + 3; s += 0.5) go(s % t.length);
    expect(c.laps).toBe(0);
  });

  it('a gate only counts forward', () => {
    const g = getTrack('ring').gates[2];
    const mid = { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 };
    const p = { x: mid.x - g.tx, y: mid.y - g.ty };
    const q = { x: mid.x + g.tx, y: mid.y + g.ty };
    expect(crosses(p, q, g)).toBe(true);
    expect(crosses(q, p, g)).toBe(false);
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
