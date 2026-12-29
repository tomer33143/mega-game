import { describe, expect, it } from 'vitest';
import {
  FLAG_CROSS_SECONDS,
  FLAG_HOME_R,
  FLAG_MISS_LOCK_MS,
  FLAG_PRESS_MS,
  FLAG_REACH,
  FLAG_SECONDS,
  FLAG_SHELTER_MS,
} from '@/lib/economy/config';
import { type RtInput, STEP_MS } from '@/lib/minigames/core';
import { setTeam, soccerTeamsProblem, teamOf } from '@/lib/minigames/teams';
import {
  flagBushes,
  flagPitch,
  flagPoints,
  FlagPlayer,
  flagSpeed,
  helpedSide,
  shortBy,
  FlagWorld,
  newFlagWorld,
  startFlagWorld,
  stepFlag,
} from './engine';
import { flagModule } from './module';
import { seededRng } from '@/lib/random';

const T0 = 1_700_000_000_000;
const names = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
/** p0, p2… red; p1, p3… blue. */
function open(n = 4): FlagWorld {
  let w = newFlagWorld(names(n), T0, 3);
  names(n).forEach((id, i) => (w = setTeam(w, id, i % 2 ? 'blue' : 'red')));
  w = startFlagWorld(w, T0);
  // Nothing in the way.
  return { ...w, bushes: [] };
}
const put = (w: FlagWorld, id: string, o: Partial<FlagPlayer>): FlagWorld => ({
  ...w,
  players: { ...w.players, [id]: { ...w.players[id], ...o } },
});
type Say = Partial<Pick<RtInput, 'x' | 'y' | 'f' | 'u'>>;
function run(w: FlagWorld, at: number, ms: number, say: Record<string, Say> = {}) {
  const until = at + ms;
  while (at < until - 0.5) {
    at += STEP_MS;
    const inputs = Object.fromEntries(
      Object.keys(w.players).map((id) => [
        id,
        { seq: 1, x: 0, y: 0, b: 0, f: 0, u: 0, ...say[id], at } as RtInput,
      ]),
    );
    w = stepFlag(w, inputs, at, T0);
  }
  return [w, at] as const;
}
const kinds = (w: FlagWorld) => w.events.map((e) => e.kind);

describe('the pitch', () => {
  it('40, 57 and 80 player radii wide for 4, 8 and 16, the same 5 seconds across', () => {
    expect([4, 8, 16].map((n) => Math.round(flagPitch(n).w))).toEqual([40, 57, 80]);
    expect([4, 8, 16].map((n) => flagBushes(n).length)).toEqual([2, 4, 6]);
    for (const n of [4, 8, 16]) {
      const { w, h } = flagPitch(n);
      // At 1920 across, a player is 20 px and up.
      expect(1840 / w).toBeGreaterThan(20);
      expect(w / flagSpeed(w)).toBeCloseTo(FLAG_CROSS_SECONDS);
      const all = flagBushes(n);
      for (const b of all)
        expect(all.some((o) => Math.abs(o.x + b.x - w) + Math.abs(o.y + b.y - h) < 1e-6)).toBe(
          true,
        );
    }
  });
  it('the teams come out fair', () => {
    for (const n of [4, 5, 7, 12]) {
      const w = newFlagWorld(names(n), T0, n);
      expect(soccerTeamsProblem(w)).toBeNull();
      expect(teamOf(w, 'red').length + teamOf(w, 'blue').length).toBe(n);
    }
  });
});

describe('catching', () => {
  const mid = flagPitch(4).w / 2;
  it('only in your own half', () => {
    let w = put(open(), 'p0', { x: mid - 3, y: 3 });
    w = put(w, 'p1', { x: mid - 2, y: 3 });
    const [a] = run(w, T0, 200, { p0: { f: 1 } });
    expect(a.players.p1.outUntil).not.toBeNull();
    expect(a.players.p0.catches).toBe(1);
    // The same two over the line: p0 is the guest now, and cannot catch.
    let v = put(open(), 'p0', { x: mid + 2, y: 3 });
    v = put(v, 'p1', { x: mid + 3, y: 3 });
    const [b] = run(v, T0, 400, { p0: { f: 1 } });
    expect(b.players.p1.outUntil).toBeNull();
    // One on each side: nobody is in the other's half.
    let s = put(open(), 'p0', { x: mid - 0.5, y: 3 });
    s = put(s, 'p1', { x: mid + 0.5, y: 3 });
    const [c] = run(s, T0, 400, { p0: { f: 1 }, p1: { f: 1 } });
    expect(c.players.p0.outUntil).toBeNull();
    expect(c.players.p1.outUntil).toBeNull();
  });
  it('a miss rests the hand for a moment, and a press meanwhile is not swallowed', () => {
    let w = put(open(), 'p0', { x: 14, y: 3 });
    let at = T0;
    [w, at] = run(w, at, FLAG_PRESS_MS + 60, { p0: { f: 1 } });
    expect(kinds(w)).toContain('miss');
    w = put(w, 'p1', { x: 14 + FLAG_REACH - 0.5, y: 3 });
    [w, at] = run(w, at, FLAG_MISS_LOCK_MS / 2, { p0: { f: 2 } });
    expect(w.players.p1.outUntil).toBeNull();
    [w, at] = run(w, at, FLAG_MISS_LOCK_MS, { p0: { f: 2 } });
    expect(w.players.p1.outUntil).not.toBeNull();
  });
  it('back after 5 seconds with four players and 7 with eight, at the back of the own half', () => {
    for (const [n, s] of [
      [4, 5],
      [8, 7],
    ]) {
      let w = put(open(n), 'p0', { x: 14, y: 3 });
      w = put(w, 'p1', { x: 15, y: 3 });
      let at = T0;
      [w, at] = run(w, at, 100, { p0: { f: 1 } });
      expect(w.players.p1.outUntil! - T0).toBeGreaterThan(s * 1000 - 1);
      expect(w.players.p1.x).toBeGreaterThan(w.pitch.w * 0.9);
      [w, at] = run(w, at, s * 1000 - 200);
      expect(w.players.p1.outUntil).not.toBeNull();
      [w, at] = run(w, at, 300);
      expect(w.players.p1.outUntil).toBeNull();
    }
  });
  it('a dash does not save anybody', () => {
    let w = put(open(), 'p0', { x: 14, y: 3 });
    w = put(w, 'p1', { x: 15, y: 3, dir: Math.PI / 2 });
    [w] = run(w, T0, 60, { p0: { f: 1 }, p1: { u: 1, y: 1 } });
    expect(w.players.p1.outUntil).not.toBeNull();
  });
});

describe('a team that is short of a player', () => {
  it('runs faster and comes back sooner, and equal teams get nothing', () => {
    expect(helpedSide(open(4))).toBeNull();
    const w = open(5);
    expect(helpedSide(w)).toBe('blue');
    const far = (o: FlagWorld, id: string, x: number) =>
      Math.abs(run(put(o, id, { y: 3 }), T0, 600, { [id]: { x } })[0].players[id].vx);
    const red = far(w, 'p0', -1);
    expect(far(w, 'p1', 1) / red).toBeGreaterThan(1.08);
    expect(far(w, 'p1', 1) / red).toBeLessThan(1.2);
    // Caught, each side by the other.
    const out = (hunter: string, prey: string, x: number) => {
      const o = put(put(w, hunter, { x, y: 3 }), prey, { x: x + 1, y: 3 });
      return run(o, T0, 100, { [hunter]: { f: 1 } })[0].players[prey].outUntil! - T0;
    };
    expect(out('p0', 'p1', 14)).toBeLessThan(out('p1', 'p0', w.pitch.w - 14) * 0.7);
  });
  it('somebody asleep does not count, and the smaller the gap the smaller the help', () => {
    expect(helpedSide(put(open(4), 'p0', { asleep: true }))).toBe('red');
    expect(shortBy(open(11), 'blue')).toBeLessThan(shortBy(open(7), 'blue'));
  });
});

describe('the home circle', () => {
  it('its own defenders stay out', () => {
    let w = open();
    const f = w.flags.red;
    w = put(w, 'p0', { x: f.x + 8, y: f.y });
    [w] = run(w, T0, 3000, { p0: { x: -1 } });
    const p = w.players.p0;
    expect(Math.hypot(p.x - f.x, p.y - f.y)).toBeGreaterThan(FLAG_HOME_R);
  });
  it('protects an attacker for 3 seconds, and hopping out and in does not renew it', () => {
    let w = open();
    const f = w.flags.red;
    w = put(w, 'p1', { x: f.x + FLAG_HOME_R - 1, y: f.y });
    w = put(w, 'p0', { x: f.x + FLAG_HOME_R + 1, y: f.y });
    let at = T0;
    [w, at] = run(w, at, 1500, { p0: { f: 1 } });
    expect(w.players.p1.outUntil).toBeNull();
    [w, at] = run(w, at, FLAG_SHELTER_MS - 1500 + 100);
    [w, at] = run(w, at, 200, { p0: { f: 2 } });
    expect(w.players.p1.outUntil).not.toBeNull();

    let v = put(open(), 'p1', { x: f.x + FLAG_HOME_R - 0.3, y: f.y });
    at = T0;
    [v, at] = run(v, at, 1000);
    [v, at] = run(v, at, 300, { p1: { x: 1 } });
    expect(v.players.p1.inSince).toBeNull();
    [v, at] = run(v, at, 400, { p1: { x: -1 } });
    expect(v.players.p1.inSince! + FLAG_SHELTER_MS).toBeLessThanOrEqual(at);
  });
});

describe('the flag', () => {
  const steal = () => {
    let w = open();
    const f = w.flags.blue;
    w = put(w, 'p0', { x: f.x - 1, y: f.y });
    return run(w, T0, 100, { p0: { f: 1 } });
  };
  it('is a point the moment it crosses the middle, and goes back home', () => {
    let [w, at] = steal();
    expect(w.flags.blue.holder).toBe('p0');
    let before = w;
    while (!w.score.red && at < T0 + 10_000) {
      before = w;
      [w, at] = run(w, at, STEP_MS, { p0: { x: -1, f: 1 } });
    }
    expect(w.score).toEqual({ red: 1, blue: 0 });
    expect(before.players.p0.x).toBeGreaterThanOrEqual(w.pitch.w / 2);
    expect(w.players.p0.x).toBeLessThan(w.pitch.w / 2);
    expect(w.flags.blue.holder).toBeNull();
    expect(flagPoints(w, 'p0')).toBe(5 + 3);
    expect(flagPoints(w, 'p2')).toBe(3);
  });
  it('a caught runner loses it at once', () => {
    let [w, at] = steal();
    w = put(w, 'p0', { x: 28, y: 3, inSince: null });
    w = put(w, 'p1', { x: 29, y: 3 });
    [w, at] = run(w, at, 100, { p1: { f: 1 }, p0: { f: 1 } });
    expect(w.flags.blue.holder).toBeNull();
    expect(kinds(w)).toContain('saved');
    expect(w.players.p1.catches).toBe(1);
  });
  it('is taken by running into it, with no button', () => {
    let w = open();
    const f = w.flags.blue;
    w = put(w, 'p0', { x: f.x - 6, y: f.y });
    [w] = run(w, T0, 1200, { p0: { x: 1 } });
    expect(w.flags.blue.holder).toBe('p0');
  });
  it('three flags end it; a tie plays on until the next one, and then it is a draw', () => {
    let [w, at] = steal();
    w = { ...w, score: { red: 2, blue: 2 } };
    w = put(w, 'p0', { x: w.pitch.w / 2 + 0.2 });
    [w, at] = run(w, at, 200, { p0: { x: -1, f: 1 } });
    expect(w).toMatchObject({ done: true, winner: 'red' });

    let t = { ...open(), until: T0 + 1000 };
    [t, at] = run(t, T0, 1100);
    expect(t).toMatchObject({ done: false, golden: true });
    expect(t.until - at).toBeGreaterThan(85_000);
    t = { ...t, until: at + 500 };
    [t, at] = run(t, at, 600);
    expect(t).toMatchObject({ done: true, winner: null });
    expect(FLAG_SECONDS).toBe(240);
  });
});

it('a whole round of the module: ready, countdown, play, over; the phones never get the world', () => {
  const rng = seededRng(4);
  const c = (now: number) => ({ now, rng, isConnected: () => true });
  let s = flagModule.start({ playerIds: names(4), now: T0, rng, finalGame: false });
  s = flagModule.onAction(s, 'p0', { type: 'split' }, c(T0));
  for (const id of names(4)) s = flagModule.onAction(s, id, { type: 'ready' }, c(T0));
  s = flagModule.onTick(s, c(T0 + 10));
  expect(s.phase).toBe('countdown');
  s = flagModule.onTick(s, c(s.countdownEnds + 200));
  expect(s.phase).toBe('play');
  expect(flagModule.publicView(s, T0).teams).toHaveProperty('p0');
  s = { ...s, world: { ...s.world, done: true, winner: 'red' } };
  s = flagModule.onTick(s, c(s.lastStepAt + 100));
  expect(s.phase).toBe('over');
  const o = flagModule.outcome(s);
  expect(o.kind === 'prize' && o.share).toBe(1);
});

it('while the others get ready, a phone that is in runs around its own half', () => {
  const rng = seededRng(4);
  const c = (now: number) => ({ now, rng, isConnected: () => true });
  let s = flagModule.start({ playerIds: names(4), now: T0, rng, finalGame: false });
  s = flagModule.onAction(s, 'p0', { type: 'ready' }, c(T0));
  const was = s.world.players.p0;
  const x = was.team === 'red' ? 1 : -1;
  for (let i = 1; i <= 60; i++) {
    const now = T0 + i * 50;
    s = flagModule.onAction(s, 'p0', { type: 'input', seq: i, x, y: 0, b: 0, f: 0, u: 0 }, c(now));
    s = flagModule.onTick(s, c(now));
  }
  expect(s.phase).toBe('ready');
  const p = s.world.players.p0;
  expect(Math.abs(p.x - was.x)).toBeGreaterThan(1);
  expect(Math.abs(p.x - s.world.pitch.w / 2)).toBeLessThan(2);
  expect(p.x < s.world.pitch.w / 2).toBe(was.team === 'red');
});
