import { describe, expect, it } from 'vitest';
import { STOP_LATE_SECONDS, STOP_ROUNDS, STOP_TARGETS } from '@/lib/economy/config';
import { bestOffset, roundTrip } from '@/lib/net/hostClock';
import { STOP_EFFECTS } from '@/lib/protocol/stop';
import { seededRng } from '@/lib/random';
import { drawTargets, judge, stopModule, type StopState } from './module';

const T0 = 1_700_000_000_000;
const ids = ['a', 'b', 'c', 'd'];
const ctx = (now: number, off: string[] = []) => ({
  now,
  rng: seededRng(now % 997),
  isConnected: (id: string) => !off.includes(id),
});
const start = (players = ids) =>
  stopModule.start({ playerIds: players, now: T0, rng: seededRng(5), finalGame: false });
const toWait = (s: StopState) => stopModule.onTick(s, ctx(s.hiddenAt));
const press = (s: StopState, id: string, off: number, late = 30) => {
  const t = s.runAt + (s.targets[s.round - 1] + off) * 10;
  return stopModule.onAction(s, id, { type: 'stop', round: s.round, t }, ctx(t + late));
};

describe('the targets', () => {
  it('a short one first, one over 20 seconds, never over 30, never a round number', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const t = drawTargets(seededRng(seed));
      expect(t).toHaveLength(STOP_ROUNDS);
      expect(t[0]).toBeGreaterThanOrEqual(400);
      expect(t[0]).toBeLessThanOrEqual(800);
      expect(t.filter((x) => x > 2000)).toHaveLength(STOP_TARGETS.longCount);
      expect(t.every((x) => x >= 400 && x <= 3000 && x % 50 !== 0)).toBe(true);
    }
  });
  it('a different way to hide in every round', () => {
    expect(new Set(start().hides).size).toBe(STOP_EFFECTS.length);
    expect(STOP_EFFECTS.length).toBeGreaterThanOrEqual(STOP_ROUNDS);
  });
});

describe('the clock of the TV', () => {
  const sample = (sent: number, up: number, down: number, ahead: number, held = 0) => ({
    sent,
    heard: sent + up + ahead,
    answered: sent + up + held + ahead,
    got: sent + up + held + down,
  });
  it('the fastest answer wins, and waiting in a batch costs nothing', () => {
    const list = [
      sample(0, 40, 300, 5000),
      sample(400, 21, 19, 5000, 120),
      sample(800, 220, 60, 5000),
    ];
    expect(roundTrip(list[1])).toBe(40);
    expect(bestOffset(list)).toBe(5001);
    expect(bestOffset([])).toBeNull();
  });
});

describe('a round', () => {
  it('nobody can press while the timer is still seen', () => {
    const s = start();
    expect(() =>
      stopModule.onAction(s, 'a', { type: 'stop', round: 1, t: s.runAt + 500 }, ctx(s.runAt + 510)),
    ).toThrow('NOT_NOW');
  });
  it('the touch counts, not the arrival; an old or a future claim does not', () => {
    const s = toWait(start());
    const target = s.targets[0];
    expect(press(s, 'a', 7, 900).presses.a).toBe(target + 7);
    const now = s.runAt + target * 10;
    const claim = (t: number | null) =>
      stopModule.onAction(s, 'a', { type: 'stop', round: 1, t }, ctx(now)).presses.a;
    expect(claim(now - 1501)).toBe(target);
    expect(claim(now + 200)).toBe(target);
    expect(claim(null)).toBe(target);
  });
  it('once each, closes when everyone awake pressed, and tells nobody before', () => {
    let s = press(toWait(start()), 'a', 3);
    expect(() => press(s, 'a', 9)).toThrow('ALREADY');
    s = press(s, 'b', -40);
    const pub = stopModule.publicView(s, T0);
    expect(JSON.stringify(pub)).not.toMatch(/presses|pressed/);
    expect(pub.results).toBeNull();
    expect(stopModule.privateView(s, 'a', T0)).toEqual({ round: 1, pressed: true });
    expect(stopModule.privateView(s, 'c', T0)?.pressed).toBe(false);
    s = press(s, 'c', 200);
    expect(s.stage).toBe('wait');
    expect(stopModule.onTick(s, ctx(s.runAt + 9000, ['d'])).stage).toBe('reveal');
  });
  it('closes 8 seconds after the target; no press is no points', () => {
    let s = press(toWait(start()), 'a', 100);
    const end = s.runAt + s.targets[0] * 10 + STOP_LATE_SECONDS * 1000;
    expect(stopModule.onTick(s, ctx(end - 1)).stage).toBe('wait');
    s = stopModule.onTick(s, ctx(end));
    expect(s.scores).toEqual({ a: 3, b: 0, c: 0, d: 0 });
  });
});

describe('points', () => {
  it('players minus place, a bull adds two, a tie shares the place', () => {
    const r = judge(ids, { a: 1305, b: 1290, c: 1310, d: 1200 }, 1300);
    expect(r.map((x) => [x.id, x.place, x.points, x.bull])).toEqual([
      ['a', 1, 5, true],
      ['b', 2, 4, true],
      ['c', 2, 4, true],
      ['d', 4, 0, false],
    ]);
  });
  it('the final tie goes to the smaller sum of misses, too small to be seen', () => {
    const s = {
      ...start(),
      scores: { a: 9, b: 9, c: 2, d: 9 },
      off: { a: 90, b: 80, c: 5, d: 90 },
    };
    const o = stopModule.outcome({ ...s, played: STOP_ROUNDS });
    if (o.kind !== 'prize') throw new Error();
    expect(o.scores.b).toBeGreaterThan(o.scores.a);
    expect(o.scores.a).toBe(o.scores.d);
    expect(o.scores.b.toLocaleString('he-IL')).toBe('9');
  });
});

it('leaving early: this round is played out, the prize is for the rounds that were', () => {
  let s = stopModule.requestStop!(start(), T0 + 10);
  expect(s.done).toBe(true);
  s = stopModule.requestStop!(toWait(start()), T0 + 9000);
  expect(s.stage).toBe('wait');
  for (const id of ids) s = press(s, id, 5);
  s = stopModule.onTick(s, ctx(s.stageEndsAt));
  expect(s.stage).toBe('over');
  const o = stopModule.outcome(s);
  expect(o.kind === 'prize' && o.share).toBe(1 / STOP_ROUNDS);
});
