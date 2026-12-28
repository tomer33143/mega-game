import { describe, expect, it } from 'vitest';
import {
  MINI_ROUND_SECONDS,
  PEN,
  PEN_KICKS,
  PEN_MAX_ROUNDS,
  PEN_METER_MS,
  SOCCER_BREAK_SECONDS,
  SOCCER_EXTRA_SECONDS,
} from '@/lib/economy/config';
import { HOST_ID } from '@/lib/games/clue/module';
import { STEP_MS, StepRandom } from '@/lib/minigames/core';
import { driveBotsOnly } from '@/lib/bots/drive';
import { seededRng } from '@/lib/random';
import { penaltyAim, penaltyDive, penaltyPower } from './bot';
import { newSoccerWorld, startSoccerWorld, stepSoccer, winnerOf, type SoccerWorld } from './engine';
import { soccerModule, type SoccerState } from './module';
import {
  AIM_START,
  decided,
  GOAL_H,
  GOAL_HALF,
  keeperPose,
  leavePens,
  moveAim,
  penAction,
  Pens,
  powerAt,
  resolveKick,
  startPens,
  stepPens,
} from './penalty';

const T = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

/** The share of goals, saves and misses over many kicks. */
function rates(aimSd: number, powerSd: number, seed = 1, n = 20000) {
  const rng = seededRng(seed);
  const c = { goal: 0, save: 0, post: 0, miss: 0 };
  for (let i = 0; i < n; i++)
    c[resolveKick(penaltyAim(rng, aimSd), penaltyPower(rng, powerSd), penaltyDive(rng))] += 1;
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v / n])) as typeof c;
}

describe('one penalty', () => {
  it('60-70% of ordinary kicks go in', () => {
    const r = rates(0.42, 0.2);
    if (process.env.TUNING_REPORT) {
      console.log('normal', r);
      console.log('easy', rates(0.55, 0.35), 'shark', rates(0.32, 0.12));
      for (const p of [0.1, 0.4, 0.7, 1]) {
        const rng = seededRng(5);
        let g = 0;
        for (let i = 0; i < 8000; i++)
          g += +(resolveKick(penaltyAim(rng, 0.42), p, penaltyDive(rng)) === 'goal');
        console.log('power', p, g / 8000);
      }
    }
    expect(r.goal).toBeGreaterThan(0.6);
    expect(r.goal).toBeLessThan(0.7);
    expect(r.save).toBeGreaterThan(0.15);
    expect(r.miss + r.post).toBeGreaterThan(0.03);
  });

  it('a harder kick goes in more', () => {
    const at = (power: number) => {
      const rng = seededRng(3);
      let g = 0;
      for (let i = 0; i < 8000; i++)
        g += +(resolveKick(penaltyAim(rng, 0.4), power, penaltyDive(rng)) === 'goal');
      return g / 8000;
    };
    expect(at(1)).toBeGreaterThan(at(0.5) + 0.03);
    expect(at(0.5)).toBeGreaterThan(at(0) + 0.02);
  });

  it('the keeper stops what hits his body, and not a ball on the other side', () => {
    expect(resolveKick({ x: 2.2, y: 0.9 }, 1, { x: 2.2, y: 0.9 })).toBe('save');
    expect(resolveKick({ x: -2.2, y: 0.9 }, 0, { x: 2.2, y: 0.9 })).toBe('goal');
    // He stays in the middle when nothing was marked.
    expect(resolveKick({ x: 0, y: 1 }, 1, null)).toBe('save');
    expect(resolveKick({ x: 2.6, y: 0.4 }, 1, null)).toBe('goal');
    // His chest, not only his hands.
    const pose = keeperPose({ x: 2.6, y: 1.2 }, { x: 0, y: 0 }, 1);
    const chest = { x: (pose.head.x + pose.feet.x) / 2, y: (pose.head.y + pose.feet.y) / 2 };
    expect(resolveKick(chest, 1, { x: 2.6, y: 1.2 })).toBe('save');
  });

  it('holding the stick too long sends it out: sideways and up', () => {
    expect(resolveKick(moveAim(AIM_START, 1, 0, 600), 1, null)).toBe('goal');
    expect(resolveKick(moveAim(AIM_START, 1, 0, 1000), 1, null)).toBe('miss');
    expect(resolveKick(moveAim(AIM_START, -1, 0, 1000), 1, null)).toBe('miss');
    expect(resolveKick(moveAim(AIM_START, 0, -1, 1000), 1, null)).toBe('miss');
    expect(resolveKick({ x: GOAL_HALF, y: 1 }, 1, null)).toBe('post');
    expect(resolveKick({ x: 0, y: GOAL_H }, 1, null)).toBe('post');
  });

  it('the meter runs up and down', () => {
    expect(powerAt(0)).toBe(0);
    expect(powerAt(PEN_METER_MS / 2)).toBe(1);
    expect(powerAt(PEN_METER_MS)).toBe(0);
    expect(powerAt(PEN_METER_MS * 2.25)).toBeCloseTo(0.5);
  });
});

const sides = (n: number) => ({ red: ids(n), blue: ids(n).map((x) => `b${x}`) });

/** Plays a shootout; `result` decides each kick. */
function shootout(n: number, goal: (turn: number) => boolean) {
  const rs = new StepRandom(5);
  let p = startPens(sides(n), T, rs);
  let at = T;
  const seen: Pens[] = [];
  for (let i = 0; i < 100000 && !p.done; i++) {
    at += STEP_MS;
    if (p.stage === 'power')
      p = penAction(p, p.shooter!, { type: 'stop', turn: p.turn, t: 500 }, at);
    if (p.stage === 'aim') {
      seen.push(p);
      const x = goal(p.turn) ? 2 : 5;
      p = penAction(p, p.shooter!, { type: 'shoot', turn: p.turn, x, y: 0.4 }, at);
    }
    p = stepPens(p, at, rs, false);
  }
  return { p, seen, at };
}

describe('the shootout', () => {
  it('another shooter and another keeper each time, never the same person twice at once', () => {
    for (const n of [2, 3, 4, 5]) {
      const { seen } = shootout(n, (t) => t < 14);
      for (let i = 0; i + 2 < seen.length; i++) {
        expect(seen[i].shooter).not.toBe(seen[i + 2].shooter);
        expect(seen[i].keeper).not.toBe(seen[i + 2].keeper);
        // The keeper is not the one who kicks next for his team.
        expect(seen[i].keeper).not.toBe(seen[i + 1].shooter);
      }
      const first = seen.slice(0, n * 2).map((p) => p.shooter);
      expect(new Set(first).size).toBe(n * 2);
    }
  });

  it('ends as soon as nobody can catch up, and goes on one by one after a draw', () => {
    const early = shootout(3, (t) => t % 2 === 0).p;
    expect(early.kicks.length).toBeLessThan(PEN_KICKS * 2);
    expect(early.winner).toBe(early.first);
    const sudden = shootout(3, (t) => t !== 13).p;
    expect(sudden.kicks.length).toBe(14);
    expect(sudden.winner).toBe(sudden.first);
    // Never forever.
    const long = shootout(2, () => true).p;
    expect(long.kicks.length).toBe(PEN_MAX_ROUNDS * 2);
    expect(long.winner).toBeNull();
    expect(decided(long)).toBe('draw');
  });

  it('only the shooter and the keeper of this kick count, each in time', () => {
    const rs = new StepRandom(2);
    let p = startPens(sides(3), T, rs);
    const at = T + PEN.firstReadyMs + 50;
    p = penAction(p, p.keeper!, { type: 'dive', turn: 0, x: 2, y: 1 }, T + 100);
    expect(p.dive).toEqual({ x: 2, y: 1 });
    p = stepPens(p, at, rs, false);
    expect(p.stage).toBe('power');
    expect(() => penAction(p, p.keeper!, { type: 'stop', turn: 0, t: 1 }, at)).toThrow();
    expect(() => penAction(p, p.shooter!, { type: 'stop', turn: 1, t: 1 }, at)).toThrow();
    expect(() => penAction(p, p.shooter!, { type: 'shoot', turn: 0, x: 0, y: 1 }, at)).toThrow();
    // The phone's needle counts, not the moment the message came.
    p = penAction(p, p.shooter!, { type: 'stop', turn: 0, t: PEN_METER_MS / 2 }, at + 700);
    expect(p.power).toBe(1);
    p = penAction(p, p.shooter!, { type: 'shoot', turn: 0, x: 2, y: 0.8 }, at + 900);
    // Until the ball is hit the keeper may still change his mind.
    p = penAction(p, p.keeper!, { type: 'dive', turn: 0, x: -2, y: 1 }, at + 1000);
    p = stepPens(p, at + 900 + PEN.runMs, rs, false);
    expect(p.stage).toBe('fly');
    expect(p.result).toBe('goal');
    expect(() => penAction(p, p.keeper!, { type: 'dive', turn: 0, x: 2, y: 1 }, at)).toThrow();
  });

  it('a phone that does nothing holds nobody up, and one asleep even less', () => {
    const run = (idle: boolean) => {
      const rs = new StepRandom(9);
      let p = startPens(sides(2), T, rs);
      let at = T;
      while (!p.kicks.length) p = stepPens(p, (at += STEP_MS), rs, idle);
      return at - T;
    };
    expect(run(false)).toBeLessThan(20_000);
    expect(run(true)).toBeLessThan(11_000);
  });

  it('taking someone out brings another in', () => {
    const rs = new StepRandom(9);
    const p = startPens(sides(3), T, rs);
    const q = leavePens(p, p.shooter!, T + 500);
    expect(q.shooter).not.toBe(p.shooter);
    expect(q.shooter).toBeTruthy();
    expect(JSON.stringify(q)).not.toContain(`"${p.shooter}"`);
  });
});

/** A match that is a draw all the way (nobody moves), to its end. */
function idleMatch(mode: 'regular' | 'plus') {
  let w: SoccerWorld = { ...newSoccerWorld(ids(4), T, 3), mode, picked: true };
  w = startSoccerWorld(w, T);
  const moments: string[] = [];
  let at = T;
  for (let i = 0; i < 40000 && w.moment !== 'end'; i++) {
    at += STEP_MS;
    w = stepSoccer(w, {}, at, T);
    const m = `${w.part}:${w.moment}`;
    if (moments[moments.length - 1] !== m) moments.push(m);
  }
  return { w, moments, ms: at - T };
}

describe('extra time and penalties', () => {
  it('a regular match may end in a draw after three minutes', () => {
    const { w, ms } = idleMatch('regular');
    expect(ms / 1000).toBeCloseTo(MINI_ROUND_SECONDS, 0);
    expect(winnerOf(w)).toBeNull();
    expect(w.pens).toBeNull();
  });

  it('plus: a draw goes to a minute more, and then to penalties', () => {
    const { w, moments } = idleMatch('plus');
    expect(moments.join(' ')).toMatch(
      /main:play main:break extra:kickoff extra:play extra:break pens:pens pens:end/,
    );
    expect(w.pens!.kicks.length).toBeGreaterThanOrEqual(6);
  });

  it('plus: a winner after three minutes ends it, and a goal in extra time counts', () => {
    let w: SoccerWorld = { ...newSoccerWorld(ids(4), T, 3), mode: 'plus', picked: true };
    w = { ...startSoccerWorld(w, T), score: { red: 1, blue: 0 } };
    let at = T + MINI_ROUND_SECONDS * 1000 + 40;
    w = stepSoccer({ ...w, moment: 'play' }, {}, at, T);
    expect(w.moment).toBe('end');

    w = { ...startSoccerWorld(w, T), moment: 'play', score: { red: 1, blue: 1 } };
    w = stepSoccer(w, {}, at, T);
    expect(w.moment).toBe('break');
    at += SOCCER_BREAK_SECONDS * 1000 + 40;
    w = stepSoccer(w, {}, at, T);
    expect(w.until! - at).toBeGreaterThan(SOCCER_EXTRA_SECONDS * 1000);
    w = {
      ...w,
      moment: 'play',
      ball: { ...w.ball, holder: null, x: w.pitch.w - 5, y: w.pitch.h / 2, vx: 900, vy: 0 },
    };
    w = stepSoccer(w, {}, at + STEP_MS, T);
    expect(w.score.red).toBe(2);
    expect(w.log![w.log!.length - 1].extra).toBe(true);
    expect(w.log![w.log!.length - 1].t).toBeGreaterThanOrEqual(MINI_ROUND_SECONDS * 1000);
    w = stepSoccer(w, {}, w.until! + 5000, T);
    expect(w.moment).toBe('end');
    expect(winnerOf(w)).toBe('red');
  });

  it('a shot in the air when the time runs out may still land', () => {
    let w: SoccerWorld = { ...newSoccerWorld(ids(4), T, 3), mode: 'regular', picked: true };
    w = { ...startSoccerWorld(w, T), moment: 'play' };
    const at = w.until!;
    w = {
      ...w,
      ball: {
        ...w.ball,
        holder: null,
        x: w.pitch.w - 60,
        y: w.pitch.h / 2,
        vx: 900,
        kickedAt: at - 200,
      },
      players: Object.fromEntries(Object.entries(w.players).map(([k, f]) => [k, { ...f, x: 60 }])),
    };
    for (let i = 1; i < 5; i++) w = stepSoccer(w, {}, at + i * STEP_MS, T);
    expect(w.score.red).toBe(1);
  });

  it('only the TV picks the match, and it waits for that', () => {
    const ctx = { now: T, rng: seededRng(4), playerIds: ids(4), isConnected: () => true };
    let s = soccerModule.start(ctx as never);
    for (const id of ids(4)) s = soccerModule.onAction(s, id, { type: 'ready' }, ctx as never);
    s = soccerModule.onTick(s, { ...ctx, now: T + 500 } as never);
    expect(s.phase).toBe('ready');
    expect(() =>
      soccerModule.onAction(s, 'p0', { type: 'mode', mode: 'plus' }, ctx as never),
    ).toThrow();
    s = soccerModule.onAction(s, HOST_ID, { type: 'mode', mode: 'plus' }, ctx as never);
    s = soccerModule.onTick(s, { ...ctx, now: T + 600 } as never);
    expect(s.phase).toBe('countdown');
  });

  it('nothing in the views tells where, before the ball is hit', () => {
    const ctx = { now: T, rng: seededRng(4), playerIds: ids(4), isConnected: () => true };
    const s = soccerModule.start(ctx as never) as SoccerState;
    const rs = new StepRandom(1);
    let p = startPens({ red: ['p0', 'p1'], blue: ['p2', 'p3'] }, T, rs);
    p = penAction(p, p.keeper!, { type: 'dive', turn: 0, x: 1.2345, y: 0.9876 }, T);
    p = { ...p, stage: 'run', power: 1, aim: { x: 2.3456, y: 1.5432 } };
    const g: SoccerState = {
      ...s,
      phase: 'play',
      world: { ...s.world, moment: 'pens', part: 'pens', pens: p },
    };
    const text = JSON.stringify([
      soccerModule.publicView(g, T),
      ...ids(4).map((id) => soccerModule.privateView(g, id, T)),
    ]);
    for (const secret of ['1.2345', '0.9876', '2.3456', '1.5432'])
      expect(text).not.toContain(secret);
  });

  it('bots play a shootout to its end', () => {
    let kicks = 0;
    let goals = 0;
    let shots = 0;
    for (let seed = 1; seed <= 3; seed++) {
      let last: SoccerState | null = null;
      const r = driveBotsOnly('soccer', 4, seed, {
        onStep: (e) => {
          const g = e.game as unknown as SoccerState | null;
          if (g?.kind !== 'soccer') return;
          last = g;
          // Straight to the last seconds of extra time, all square.
          if (g.phase === 'play' && g.world.part === 'main' && g.world.moment === 'play') {
            g.world.part = 'extra';
            g.world.mode = 'plus';
            g.world.until = g.lastStepAt + 100;
          }
        },
      });
      expect(r.illegal).toEqual([]);
      expect(r.stuck).toBe(false);
      const p = (last as SoccerState | null)!.world.pens!;
      expect(p.done).toBe(true);
      kicks += p.kicks.length;
      goals += p.kicks.filter((k) => k.result === 'goal').length;
      shots += 1;
    }
    expect(shots).toBe(3);
    expect(goals).toBeGreaterThan(0);
    expect(goals).toBeLessThan(kicks);
  }, 60000);
});
