import { describe, expect, it } from 'vitest';
import {
  SOCCER_DASH_COOLDOWN_MS,
  SOCCER_DASH_SPEED,
  SOCCER_KICK_SPEED,
  SOCCER_READY_SECONDS,
  SOCCER_SPEED,
  SOCCER_STEAL_COOLDOWN_MS,
  SOCCER_STEAL_SAFE_MS,
} from '@/lib/economy/config';
import { RtInput, STEP_MS, wrapAngle } from '@/lib/minigames/core';
import { HOST_ID } from '@/lib/games/clue/module';
import {
  Ball,
  BALL_R,
  evenTeams,
  Footballer,
  goalBottom,
  goalTop,
  HOLD_D,
  newSoccerWorld,
  PLAYER_R,
  placeForKickoff,
  setTeam,
  SoccerWorld,
  soccerPitch,
  soccerTeamsProblem,
  startSoccerWorld,
  STEAL_D,
  stepSoccer,
  teamOf,
} from './engine';
import { soccerModule, type SoccerState } from './module';
import { driveBotsOnly } from '@/lib/bots/drive';
import { seededRng } from '@/lib/random';

const T = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const input = (x: number, y: number, extra: Partial<RtInput> = {}): RtInput => ({
  seq: 1,
  x,
  y,
  b: 0,
  at: 0,
  ...extra,
});

/** A world in open play with players placed by hand, everyone else far away. */
function playWorld(n = 4): SoccerWorld {
  const w = newSoccerWorld(ids(n), T, 7);
  const players = Object.fromEntries(
    Object.entries(w.players).map(([id, f], i) => [
      id,
      { ...f, x: 100 + i * 60, y: 60, vx: 0, vy: 0 },
    ]),
  );
  return {
    ...w,
    players,
    ball: { ...w.ball, holder: null, last: null, prev: null },
    moment: 'play',
    momentUntil: 0,
  };
}

/** Runs `steps` fixed steps; `inp(at)` gives the inputs of each step (kept live). */
function run(
  w0: SoccerWorld,
  steps: number,
  inp: (at: number, w: SoccerWorld) => Record<string, Omit<RtInput, 'at'>>,
  from = T,
) {
  let w = w0;
  let at = from;
  for (let i = 0; i < steps; i++) {
    at += STEP_MS;
    const live = Object.fromEntries(
      Object.entries(inp(at, w)).map(([k, v]) => [k, { ...v, at } as RtInput]),
    );
    w = stepSoccer(w, live, at, T);
  }
  return { w, at };
}

describe('soccer pitch', () => {
  it('grows with the players, not linearly, keeps 2:1 and widens the goal', () => {
    const p4 = soccerPitch(4);
    const p6 = soccerPitch(6);
    const p8 = soccerPitch(8);
    const p10 = soccerPitch(10);
    expect(p4.w).toBe(1600);
    expect(p6.w).toBeGreaterThan(p4.w);
    expect(p10.w).toBeGreaterThan(p8.w);
    for (const p of [p4, p6, p8, p10]) expect(p.w / p.h).toBeCloseTo(2, 1);
    // Area per player goes down as it fills.
    const per = (p: { w: number; h: number }, n: number) => (p.w * p.h) / n;
    expect(per(p10, 10)).toBeLessThan(per(p4, 4));
    expect(p4.goal / p4.h).toBeCloseTo(0.18, 2);
    expect(p6.goal / p6.h).toBeCloseTo(0.2, 2);
    expect(p8.goal / p8.h).toBeCloseTo(0.22, 2);
    expect(p10.goal / p10.h).toBeCloseTo(0.24, 2);
  });

  it('is fixed when the round starts (a disconnect does not shrink it)', () => {
    const w = newSoccerWorld(ids(8), T, 1);
    expect(w.pitch).toEqual(soccerPitch(8));
  });
});

describe('soccer teams', () => {
  it('splits fairly, people spread over both teams before bots', () => {
    const w = newSoccerWorld(['a', 'b', 'bot_1', 'bot_2', 'bot_3', 'bot_4'], T, 3);
    const red = teamOf(w, 'red');
    const blue = teamOf(w, 'blue');
    expect(red.length).toBe(3);
    expect(blue.length).toBe(3);
    expect(red.filter((id) => !id.startsWith('bot_')).length).toBe(1);
    expect(soccerTeamsProblem(w)).toBeNull();
  });

  it('blocks two apart or one empty, and evens out', () => {
    let w = newSoccerWorld(ids(4), T, 3);
    for (const id of ids(4)) w = setTeam(w, id, 'red');
    expect(soccerTeamsProblem(w)).toMatch(/באותה קבוצה/);
    w = setTeam(w, 'p0', 'blue');
    expect(soccerTeamsProblem(w)).toMatch(/לא הוגן/);
    const fixed = evenTeams(w);
    expect(soccerTeamsProblem(fixed)).toBeNull();
    expect(teamOf(fixed, 'red').length).toBe(2);
  });

  it('a phone picks a side, anyone (the TV too) can split, only while getting ready', () => {
    const ctx = { now: T, rng: seededRng(4), playerIds: ids(4), isConnected: () => true };
    let s = soccerModule.start(ctx as never);
    const before = s.world.players.p0.team;
    const to = before === 'red' ? 'blue' : 'red';
    s = soccerModule.onAction(s, 'p0', { type: 'team', team: to }, ctx as never);
    expect(s.world.players.p0.team).toBe(to);
    s = soccerModule.onAction(s, HOST_ID, { type: 'split' }, ctx as never);
    expect(soccerTeamsProblem(s.world)).toBeNull();
    expect(() =>
      soccerModule.onAction(s, HOST_ID, { type: 'team', team: 'red' }, ctx as never),
    ).toThrow();
  });

  it('the countdown waits for fair teams, and time running out evens them', () => {
    const on = () => true;
    const ctx = { now: T, rng: seededRng(5), playerIds: ids(4), isConnected: on };
    let s = soccerModule.start(ctx as never);
    for (const id of ids(4)) {
      s = soccerModule.onAction(s, id, { type: 'team', team: 'red' }, ctx as never);
      s = soccerModule.onAction(s, id, { type: 'ready' }, ctx as never);
    }
    s = soccerModule.onTick(s, { ...ctx, now: T + 1000 } as never);
    expect(s.phase).toBe('ready');
    s = soccerModule.onTick(s, { ...ctx, now: T + SOCCER_READY_SECONDS * 1000 + 1 } as never);
    expect(s.phase).toBe('countdown');
    expect(soccerTeamsProblem(s.world)).toBeNull();
  });

  it('needs 4 players and takes 10', () => {
    expect(soccerModule.minPlayers).toBe(4);
    expect(soccerModule.maxPlayers).toBe(10);
    const ctx = { now: T, rng: seededRng(5), playerIds: ids(12), isConnected: () => true };
    expect(soccerModule.start(ctx as never).playerIds.length).toBe(10);
  });
});

const put = (w: SoccerWorld, id: string, f: Partial<Footballer>): SoccerWorld => ({
  ...w,
  players: { ...w.players, [id]: { ...w.players[id], ...f } },
});
const loose = (w: SoccerWorld, b: Partial<Ball>): SoccerWorld => ({
  ...w,
  ball: { ...w.ball, holder: null, net: false, kickBy: null, vx: 0, vy: 0, ...b },
});
const held = (w: SoccerWorld, id: string, extra: Partial<Ball> = {}): SoccerWorld => {
  const f = w.players[id];
  return {
    ...w,
    ball: {
      ...w.ball,
      holder: id,
      holdDir: f.dir,
      safeUntil: 0,
      net: false,
      x: f.x + Math.cos(f.dir) * HOLD_D,
      y: f.y + Math.sin(f.dir) * HOLD_D,
      vx: 0,
      vy: 0,
      ...extra,
    },
  };
};
const mateOf = (w: SoccerWorld, id: string) =>
  Object.values(w.players).find((f) => f.id !== id && f.team === w.players[id].team)!;
const foesOf = (w: SoccerWorld, id: string) =>
  Object.values(w.players).filter((f) => f.team !== w.players[id].team);

describe('soccer ball', () => {
  it('sticks: touching a loose ball takes it, and it stays in front while running and turning', () => {
    let w = put(loose(playWorld(), { x: 400, y: 400 }), 'p0', { x: 300, y: 400, dir: 0 });
    let r = run(w, 20, () => ({ p0: input(1, 0) }));
    expect(r.w.ball.holder).toBe('p0');
    w = r.w;
    let at = r.at;
    for (const [x, y] of [
      [1, 0],
      [0, 1],
      [-0.7, -0.7],
    ]) {
      r = run(w, 30, () => ({ p0: input(x, y) }), at);
      w = r.w;
      at = r.at;
      const f = w.players.p0;
      expect(w.ball.holder).toBe('p0');
      expect(Math.hypot(w.ball.x - f.x, w.ball.y - f.y)).toBeCloseTo(HOLD_D, 0);
      const a = Math.atan2(w.ball.y - f.y, w.ball.x - f.x);
      expect(Math.abs(wrapAngle(a - Math.atan2(y, x)))).toBeLessThan(0.05);
    }
  });

  it('a kick goes hard, exactly where the player faces', () => {
    for (const dir of [0, 0.7, 2.5, -1.9]) {
      const w = held(put(playWorld(), 'p0', { x: 800, y: 400, dir }), 'p0');
      const r = run(w, 1, () => ({ p0: input(Math.cos(dir), Math.sin(dir), { f: 1 }) }));
      expect(r.w.ball.holder).toBeNull();
      expect(r.w.players.p0.kicks).toBe(1);
      expect(Math.abs(wrapAngle(Math.atan2(r.w.ball.vy, r.w.ball.vx) - dir))).toBeLessThan(1e-9);
      expect(Math.hypot(r.w.ball.vx, r.w.ball.vy)).toBeGreaterThan(SOCCER_KICK_SPEED * 0.9);
      // The kicker does not take it straight back.
      const r2 = run(r.w, 3, () => ({ p0: input(Math.cos(dir), Math.sin(dir)) }), r.at);
      expect(r2.w.ball.holder).toBeNull();
    }
  });

  it('A without the ball steals from an opponent in reach, not right after he got it', () => {
    let w = playWorld(4);
    const [foe, foe2] = foesOf(w, 'p0');
    w = put(w, foe.id, { x: 800, y: 400, dir: 0 });
    w = put(w, 'p0', { x: 905, y: 400, dir: Math.PI });
    w = put(w, foe2.id, { x: 1300, y: 700 });
    w = held(w, foe.id);
    // Too far (just out of reach): nothing, and a miss cools down.
    let r = run(put(w, 'p0', { x: 800 + HOLD_D + STEAL_D + 10 }), 12, () => ({
      p0: input(0, 0, { f: 1 }),
    }));
    expect(r.w.ball.holder).toBe(foe.id);
    expect(r.w.players.p0.stealReadyAt).toBeGreaterThan(r.at);
    // In reach: the ball is mine, he staggers, a puff on the TV.
    r = run(w, 1, () => ({ p0: input(0, 0, { f: 1 }) }));
    expect(r.w.ball.holder).toBe('p0');
    expect(r.w.players[foe.id].dizzyUntil).toBeGreaterThan(r.at);
    expect(r.w.bumps).toHaveLength(1);
    // His teammate right there cannot take it back at once...
    let w2 = put(r.w, foe2.id, { x: r.w.ball.x - 50, y: r.w.ball.y + 20 });
    const t0 = r.at;
    r = run(w2, 3, () => ({ [foe2.id]: input(0, 0, { f: 1 }) }), t0);
    expect(r.w.ball.holder).toBe('p0');
    // ...but a little later he can.
    w2 = put(r.w, foe2.id, { x: r.w.ball.x - 50, y: r.w.ball.y + 20 });
    const later = t0 + SOCCER_STEAL_SAFE_MS + SOCCER_STEAL_COOLDOWN_MS + 100;
    r = run(w2, 2, () => ({ [foe2.id]: input(0, 0, { f: 2 }) }), later);
    expect(r.w.ball.holder).toBe(foe2.id);
  });

  it('a press just as the ball arrives takes it, it does not kick it off the wrong way', () => {
    // Facing away from where the ball comes from, pressing A while it rolls in.
    const w = put(loose(playWorld(), { x: 520, y: 400, vx: -400 }), 'p0', {
      x: 400,
      y: 400,
      dir: Math.PI,
    });
    let presses = 0;
    const r = run(w, 25, () => ({ p0: input(0, 0, { f: Math.min(8, ++presses) }) }));
    expect(r.w.ball.holder).toBe('p0');
    expect(r.w.players.p0.kicks).toBe(0);
  });

  it('A next to a teammate with the ball does nothing', () => {
    let w = playWorld(4);
    const mate = mateOf(w, 'p0');
    w = held(put(put(w, mate.id, { x: 800, y: 400, dir: 0 }), 'p0', { x: 900, y: 400 }), mate.id);
    const r = run(w, 3, () => ({ p0: input(0, 0, { f: 1 }) }));
    expect(r.w.ball.holder).toBe(mate.id);
  });

  it('dash: a burst forward, a short cool down, also with the ball', () => {
    let w = put(playWorld(), 'p0', { x: 400, y: 400, dir: 0 });
    let r = run(w, 1, () => ({ p0: input(1, 0, { u: 1 }) }));
    expect(r.w.players.p0.vx).toBeCloseTo(SOCCER_DASH_SPEED, 5);
    const dashed = run(w, 9, () => ({ p0: input(1, 0, { u: 1 }) })).w.players.p0.x - 400;
    const ran = run(w, 9, () => ({ p0: input(1, 0) })).w.players.p0.x - 400;
    expect(dashed).toBeGreaterThan(ran * 1.5);
    // Again at once: nothing (cool down); after it: a dash.
    const again = run(r.w, 1, () => ({ p0: input(1, 0, { u: 2 }) }), r.at + 400);
    expect(again.w.players.p0.dashUntil).toBe(r.w.players.p0.dashUntil);
    const later = run(
      r.w,
      1,
      () => ({ p0: input(1, 0, { u: 3 }) }),
      r.at + SOCCER_DASH_COOLDOWN_MS,
    );
    expect(later.w.players.p0.dashUntil).toBeGreaterThan(r.w.players.p0.dashUntil);
    // With the ball: it stays at the feet.
    w = held(w, 'p0');
    r = run(w, 6, () => ({ p0: input(1, 0, { u: 1 }) }));
    expect(r.w.ball.holder).toBe('p0');
    expect(r.w.players.p0.x - 400).toBeGreaterThan(ran * 0.6 * 1.5);
  });

  it('answers the stick at once: near full speed in a tenth of a second, also turning round', () => {
    let w = playWorld();
    w = { ...w, players: { ...w.players, p0: { ...w.players.p0, x: 700, y: 400 } } };
    let r = run(w, 3, () => ({ p0: input(1, 0) }));
    expect(r.w.players.p0.vx).toBeGreaterThan(SOCCER_SPEED * 0.9);
    r = run(r.w, 6, () => ({ p0: input(-1, 0) }), r.at);
    expect(r.w.players.p0.vx).toBeLessThan(-SOCCER_SPEED * 0.9);
    // Never faster than the running speed.
    expect(Math.abs(r.w.players.p0.vx)).toBeLessThanOrEqual(SOCCER_SPEED * 1.07);
  });

  it('a robbed player slows down but is never frozen', () => {
    let w = playWorld();
    const f = { ...w.players.p0, x: 700, y: 400, dizzyUntil: T + 5000 };
    w = { ...w, players: { ...w.players, p0: f } };
    const r = run(w, 15, () => ({ p0: input(0, 1) }));
    expect(r.w.players.p0.y).toBeGreaterThan(440);
    expect(r.w.players.p0.vy).toBeLessThan(SOCCER_SPEED * 0.7);
    expect(r.w.players.p0.dir).toBeCloseTo(Math.PI / 2);
  });

  it('a dash pressed a moment before the cool down ends still comes; much earlier it does not', () => {
    const dash = (readyIn: number) => {
      let w = playWorld();
      const f = { ...w.players.p0, x: 700, y: 400, dashReadyAt: T + readyIn };
      w = { ...w, players: { ...w.players, p0: f } };
      return run(w, 14, () => ({ p0: input(1, 0, { u: 1 }) })).w.players.p0.dashUntil > 0;
    };
    expect(dash(200)).toBe(true);
    expect(dash(420)).toBe(false);
  });

  it('a teammate stops a hard kick; an opponent blocks a hard one and stops a slow one', () => {
    const base = playWorld(4);
    const mate = mateOf(base, 'p0');
    const [foe] = foesOf(base, 'p0');
    const park = (w: SoccerWorld) => {
      const players = { ...w.players };
      for (const id of Object.keys(players))
        if (id !== 'p0') players[id] = { ...players[id], x: 1500, y: 60 + players[id].seat * 70 };
      return { ...w, players };
    };
    // To a teammate: he stops it (a pass), and it counts as a pass for an assist.
    let w = held(
      put(put(park(base), 'p0', { x: 400, y: 400, dir: 0 }), mate.id, { x: 700, y: 400 }),
      'p0',
    );
    let r = run(w, 30, (at) => ({ p0: input(at === T + STEP_MS ? 1 : 0, 0, { f: 1 }) }));
    expect(r.w.ball.holder).toBe(mate.id);
    expect(r.w.ball.prev).toBe('p0');
    // At an opponent close by, hard: it bounces off him.
    w = held(
      put(put(park(base), 'p0', { x: 400, y: 400, dir: 0 }), foe.id, { x: 600, y: 400 }),
      'p0',
    );
    r = run(w, 12, () => ({ p0: input(0, 0, { f: 1 }) }));
    expect(r.w.ball.holder).toBeNull();
    expect(r.w.ball.vx).toBeLessThan(0);
    // A slow ball at him: he stops it.
    w = loose(put(park(base), foe.id, { x: 600, y: 400 }), {
      x: 450,
      y: 400,
      vx: 300,
      kickBy: 'p0',
      kickedAt: T,
    });
    r = run(w, 30, () => ({}));
    expect(r.w.ball.holder).toBe(foe.id);
  });
});

/** Ball invariants of every step: a held ball on the pitch; behind a line only in a net. */
function checkBall(w: SoccerWorld) {
  const P = w.pitch;
  const b = w.ball;
  if (b.holder) {
    expect(b.x).toBeGreaterThanOrEqual(BALL_R - 1e-6);
    expect(b.x).toBeLessThanOrEqual(P.w - BALL_R + 1e-6);
  }
  if (b.x < 0 || b.x > P.w) {
    expect(b.y).toBeGreaterThan(goalTop(P));
    expect(b.y).toBeLessThan(goalBottom(P));
  }
}

/** A goal in `next` must come from a loose ball right in front of the mouth in `prev`. */
function checkGoal(prev: SoccerWorld, next: SoccerWorld) {
  const goals = (w: SoccerWorld) => w.score.red + w.score.blue;
  if (goals(next) === goals(prev)) return false;
  const P = prev.pitch;
  // A kick this step leaves from in front of the kicker: measure from him then.
  const h = prev.ball.holder ? prev.players[prev.ball.holder] : null;
  const b = h ?? prev.ball;
  const pad = SOCCER_KICK_SPEED / 30 + 2 + (h ? HOLD_D : 0);
  expect(Math.min(Math.abs(b.x), Math.abs(P.w - b.x))).toBeLessThan(pad);
  expect(b.y).toBeGreaterThan(goalTop(P) - pad);
  expect(b.y).toBeLessThan(goalBottom(P) + pad);
  return true;
}

describe('soccer goals', () => {
  it('a ball over the right goal line between the posts is red’s, with the assist, then a kick-off', () => {
    let w = playWorld(4);
    const reds = teamOf(w, 'red');
    const [scorer, helper] = reds;
    const P = w.pitch;
    w = {
      ...w,
      ball: {
        ...w.ball,
        x: P.w - 40,
        y: P.h / 2,
        vx: 900,
        vy: 0,
        last: scorer,
        lastAt: T,
        prev: helper,
        prevAt: T - 1000,
      },
    };
    let r = run(w, 10, () => ({}));
    expect(r.w.score.red).toBe(1);
    expect(r.w.players[scorer].goals).toBe(1);
    expect(r.w.players[helper].assists).toBe(1);
    expect(r.w.moment).toBe('goal');
    expect(r.w.kickoff).toBe('blue');
    // The end summary keeps it, with the time since the round started.
    expect(r.w.log).toHaveLength(1);
    expect(r.w.log![0]).toMatchObject({ team: 'red', scorer, assist: helper, own: false });
    expect(r.w.log![0].t).toBeGreaterThanOrEqual(0);
    // After the celebration everyone is back and the ball is in the middle.
    r = run(r.w, 100, () => ({}), r.at);
    expect(r.w.moment).not.toBe('goal');
    expect(r.w.score.red).toBe(1);
    expect(Math.abs(r.w.ball.x - P.w / 2)).toBeLessThan(1);
    expect(r.w.log).toHaveLength(1);
  });

  it('off the post or wide is no goal; an own goal counts for the other team', () => {
    let w = playWorld(4);
    const P = w.pitch;
    const blue = teamOf(w, 'blue')[0];
    // Wide of the post: bounces back.
    let r = run(
      { ...w, ball: { ...w.ball, x: P.w - 40, y: goalTop(P) - 40, vx: 900, vy: 0 } },
      20,
      () => ({}),
    );
    expect(r.w.score.red).toBe(0);
    expect(r.w.ball.vx).toBeLessThan(0);
    // A blue player puts it in his own (right) goal.
    w = {
      ...w,
      ball: {
        ...w.ball,
        x: P.w - 40,
        y: (goalTop(P) + goalBottom(P)) / 2,
        vx: 900,
        vy: 0,
        last: blue,
        lastAt: T,
      },
    };
    r = run(w, 10, () => ({}));
    expect(r.w.score.red).toBe(1);
    expect(r.w.players[blue].ownGoals).toBe(1);
    expect(r.w.players[blue].goals).toBe(0);
    expect(r.w.events[0].own).toBe(true);
  });

  it('only a ball that really goes in between the posts is a goal', () => {
    const w = playWorld(4);
    const P = w.pitch;
    const top = goalTop(P);
    const bottom = goalBottom(P);
    const red = teamOf(w, 'red')[0];
    // A fast ball cutting the corner: over the line beside the post, heading for the mouth.
    let r = run(
      {
        ...w,
        ball: { ...w.ball, x: P.w - 20, y: top - 40, vx: 900, vy: 900, last: red, lastAt: T },
      },
      30,
      () => ({}),
    );
    expect(r.w.score.red + r.w.score.blue).toBe(0);
    expect(r.w.ball.x).toBeLessThanOrEqual(P.w);
    // A player with the ball runs along the end line beside the goal, into the line, then
    // toward the middle of the goal: the ball stays on the pitch, never a goal.
    for (const [x, y, dir] of [
      [P.w - 60, top - 120, 1],
      [60, bottom + 120, -1],
      [P.w - 60, bottom + 120, 1],
      [60, top - 120, -1],
    ] as const) {
      const players = { ...w.players };
      for (const id of Object.keys(players)) players[id] = { ...players[id], x: P.w / 2, y: 40 };
      players[red] = { ...players[red], x, y, dir: dir > 0 ? 0 : Math.PI };
      const start = held({ ...w, players }, red);
      let prev = start;
      r = run(start, 150, (_at, cur) => {
        checkBall(cur);
        expect(checkGoal(prev, cur)).toBe(false);
        prev = cur;
        return {
          [red]: { seq: 1, x: dir, y: cur.ball.y < P.h / 2 ? 0.8 : -0.8, b: 0, f: 0, u: 0 },
        };
      });
      expect(r.w.ball.holder).toBe(red);
      expect(r.w.score.red + r.w.score.blue).toBe(0);
    }
  });

  it('a kick from any edge or corner, facing anywhere, is a goal only if it really flies in', () => {
    const base = playWorld(4);
    const P = base.pitch;
    const kicker = 'p0';
    const spots: Array<[number, number]> = [];
    for (const x of [PLAYER_R, 70, 140, P.w / 2, P.w - 140, P.w - 70, P.w - PLAYER_R])
      for (const y of [
        PLAYER_R,
        70,
        goalTop(P) - 40,
        P.h / 2,
        goalBottom(P) + 40,
        P.h - 70,
        P.h - PLAYER_R,
      ])
        spots.push([x, y]);
    let goals = 0;
    for (const [x, y] of spots)
      for (let k = 0; k < 16; k++) {
        const dir = (k / 16) * Math.PI * 2 - Math.PI;
        const players = { ...base.players };
        for (const id of Object.keys(players))
          if (id !== kicker)
            players[id] = { ...players[id], x: P.w / 2 + players[id].seat * 60, y: P.h - 30 };
        players[kicker] = { ...players[kicker], x, y, dir };
        let w = held({ ...base, players }, kicker);
        // A few steps to settle (the player steps back off a line), then a kick and a dash.
        w = run(w, 3, () => ({ [kicker]: input(Math.cos(dir), Math.sin(dir)) })).w;
        let prev = w;
        const r = run(
          w,
          50,
          (at, cur) => {
            checkBall(cur);
            if (checkGoal(prev, cur)) goals += 1;
            prev = cur;
            return { [kicker]: input(Math.cos(dir) * 0.3, Math.sin(dir) * 0.3, { f: 1, u: 1 }) };
          },
          T + 3 * STEP_MS,
        );
        checkBall(r.w);
        checkGoal(prev, r.w);
      }
    // Some of them were real shots at the goal (from in front of it).
    expect(goals).toBeGreaterThan(0);
  });

  it('chaos: button-mashing players all over the pitch, a goal only ever from right in front', () => {
    let goals = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rng = seededRng(seed);
      const n = 4 + (seed % 4) * 2;
      let w = startSoccerWorld(newSoccerWorld(ids(n), T, seed), T);
      const P = w.pitch;
      const aim: Record<string, { x: number; y: number }> = {};
      const presses: Record<string, { f: number; u: number }> = {};
      let at = T;
      for (let i = 0; i < 30 * 50; i++) {
        at += STEP_MS;
        const live: Record<string, RtInput> = {};
        for (const id of Object.keys(w.players)) {
          const f = w.players[id];
          presses[id] ??= { f: 0, u: 0 };
          if (!aim[id] || rng() < 0.03) {
            const r = rng();
            // Mostly the ball; often a corner or an edge; sometimes anywhere.
            aim[id] =
              r < 0.5
                ? { x: -1, y: -1 }
                : r < 0.8
                  ? { x: rng() < 0.5 ? 0 : P.w, y: rng() < 0.5 ? 0 : P.h }
                  : { x: rng() * P.w, y: rng() < 0.5 ? 0 : P.h };
          }
          const t = aim[id].x < 0 ? w.ball : aim[id];
          const a = Math.atan2(t.y - f.y, t.x - f.x) + (rng() - 0.5) * 1.2;
          if (rng() < 0.06) presses[id].f += 1;
          if (rng() < 0.03) presses[id].u += 1;
          live[id] = { seq: i + 1, x: Math.cos(a), y: Math.sin(a), b: 0, at, ...presses[id] };
        }
        const next = stepSoccer(w, live, at, T);
        checkBall(next);
        if (checkGoal(w, next)) goals += 1;
        w = next;
      }
    }
    expect(goals).toBeGreaterThan(0);
  });

  it('kick-off: frozen, opponents in their own half', () => {
    const w = placeForKickoff(newSoccerWorld(ids(10), T, 2), 'blue');
    for (const f of Object.values(w.players)) {
      if (f.team === 'red') expect(f.x).toBeLessThan(w.pitch.w / 2);
      else expect(f.x).toBeGreaterThan(w.pitch.w / 2);
    }
  });
});

describe('soccer prize', () => {
  it('the winners get the most, goals and assists add, deterministic', () => {
    const play = () => {
      const ctx = { now: T, rng: seededRng(9), playerIds: ids(4), isConnected: () => true };
      let s = soccerModule.start(ctx as never);
      for (const id of ids(4)) s = soccerModule.onAction(s, id, { type: 'ready' }, ctx as never);
      let now = T;
      const reds = teamOf(s.world, 'red');
      for (let i = 0; i < 30 * 60; i++) {
        now += STEP_MS;
        // Every red player runs right at full speed, kicking.
        for (const id of reds)
          s = soccerModule.onAction(
            s,
            id,
            {
              type: 'input',
              seq: i + 1,
              x: 1,
              y: (s.world.ball.y - s.world.players[id].y) / 300,
              f: i,
            },
            { ...ctx, now } as never,
          );
        s = soccerModule.onTick(s, { ...ctx, now } as never);
      }
      return s;
    };
    const a = play();
    const b = play();
    expect(a.world.score).toEqual(b.world.score);
    const out = soccerModule.outcome(a) as { scores: Record<string, number> };
    const reds = teamOf(a.world, 'red');
    const blues = teamOf(a.world, 'blue');
    if (a.world.score.red > a.world.score.blue)
      expect(Math.min(...reds.map((id) => out.scores[id]))).toBeGreaterThan(
        Math.max(...blues.map((id) => out.scores[id])),
      );
    for (const s of Object.values(out.scores)) expect(s).toBeGreaterThanOrEqual(0);
  });
});

describe('soccer bots', () => {
  it('a bots-only match has goals, kicks and passes, and no illegal moves', () => {
    let last: SoccerState | null = null;
    const r = driveBotsOnly('soccer', 6, 2, {
      onStep: (s) => {
        if ((s.game as { kind?: string } | null)?.kind === 'soccer')
          last = s.game as unknown as SoccerState;
      },
    });
    expect(r.illegal).toEqual([]);
    expect(r.stuck).toBe(false);
    const w = (last as SoccerState | null)!.world;
    expect(w.score.red + w.score.blue).toBeGreaterThan(0);
    expect(Object.values(w.players).some((f) => f.kicks > 0)).toBe(true);
  }, 60000);
});
