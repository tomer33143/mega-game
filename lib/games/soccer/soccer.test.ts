import { describe, expect, it } from 'vitest';
import {
  SOCCER_DIZZY_MS,
  SOCCER_KICK_SPEED,
  SOCCER_READY_SECONDS,
  SOCCER_SPEED,
} from '@/lib/economy/config';
import { RtInput, STEP_MS } from '@/lib/minigames/core';
import { HOST_ID } from '@/lib/games/clue/module';
import {
  BALL_R,
  evenTeams,
  goalBottom,
  goalTop,
  newSoccerWorld,
  passTarget,
  PLAYER_R,
  placeForKickoff,
  setTeam,
  SoccerWorld,
  soccerPitch,
  soccerTeamsProblem,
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
  return { ...w, players, moment: 'play', momentUntil: 0 };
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

describe('soccer ball', () => {
  it('dribble: running into the ball pushes it a little ahead, never glued, never far', () => {
    let w = playWorld();
    w = {
      ...w,
      players: { ...w.players, p0: { ...w.players.p0, x: 300, y: 400, dir: 0 } },
      ball: { ...w.ball, x: 360, y: 400, vx: 0, vy: 0 },
    };
    let maxGap = 0;
    let minGap = Infinity;
    let at = T;
    for (let i = 0; i < 90; i++) {
      const r = run(w, 1, () => ({ p0: input(1, 0) }), at);
      w = r.w;
      at = r.at;
      if (i > 20) {
        const gap = Math.hypot(w.ball.x - w.players.p0.x, w.ball.y - w.players.p0.y);
        maxGap = Math.max(maxGap, gap);
        minGap = Math.min(minGap, gap);
      }
    }
    // It went with the player (3 s of running) and stayed close.
    expect(w.ball.x).toBeGreaterThan(800);
    expect(maxGap).toBeLessThan(PLAYER_R + BALL_R + 90);
    expect(minGap).toBeGreaterThanOrEqual(PLAYER_R + BALL_R - 0.5);
    expect(Math.hypot(w.ball.vx, w.ball.vy)).toBeLessThan(SOCCER_SPEED * 1.7);
  });

  it('a kick goes hard where the player faces; a press just before the ball still kicks', () => {
    let w = playWorld();
    w = {
      ...w,
      players: { ...w.players, p0: { ...w.players.p0, x: 300, y: 400, dir: 0, vx: SOCCER_SPEED } },
      ball: { ...w.ball, x: 400, y: 400, vx: 0, vy: 0 },
    };
    // Press while still 50 past reach, running at it: it kicks on arrival.
    const r = run(w, 8, () => ({ p0: input(1, 0, { f: 1 }) }));
    const sp = Math.hypot(r.w.ball.vx, r.w.ball.vy);
    expect(r.w.players.p0.kicks).toBe(1);
    expect(sp).toBeGreaterThan(SOCCER_KICK_SPEED * 0.8);
    expect(Math.abs(Math.atan2(r.w.ball.vy, r.w.ball.vx))).toBeLessThan(0.15);
  });

  it('a pass finds the teammate aimed at roughly, not one aimed away from', () => {
    let w = playWorld(4);
    const p0 = w.players.p0;
    const mate = Object.values(w.players).find((f) => f.id !== 'p0' && f.team === p0.team)!;
    const foes = Object.values(w.players).filter((f) => f.team !== p0.team);
    const players = {
      ...w.players,
      p0: { ...p0, x: 300, y: 400, dir: 0.3 },
      [mate.id]: { ...mate, x: 700, y: 520, vx: 0, vy: 0 },
      [foes[0].id]: { ...foes[0], x: 1000, y: 100 },
      [foes[1].id]: { ...foes[1], x: 1000, y: 700 },
    };
    w = { ...w, players, ball: { ...w.ball, x: 300 + PLAYER_R + BALL_R + 2, y: 400 } };
    expect(passTarget(w, w.players.p0)?.id).toBe(mate.id);
    const away = { ...w.players.p0, dir: -Math.PI / 2 };
    expect(passTarget(w, away)).toBeNull();
    // The pass itself rolls to the mate.
    const r = run(w, 1, () => ({ p0: input(0, 0, { u: 1 }) }));
    const a = Math.atan2(r.w.ball.vy, r.w.ball.vx);
    expect(Math.abs(a - Math.atan2(520 - 400, 700 - 300))).toBeLessThan(0.08);
  });

  it('a shove knocks an opponent back and leaves him dizzy (he loses the ball)', () => {
    let w = playWorld(4);
    const p0 = w.players.p0;
    const foe = Object.values(w.players).find((f) => f.team !== p0.team)!;
    w = {
      ...w,
      players: {
        ...w.players,
        p0: { ...p0, x: 300, y: 400, dir: 0 },
        [foe.id]: { ...foe, x: 360, y: 400 },
      },
      ball: { ...w.ball, x: 900, y: 600 },
    };
    const r = run(w, 6, () => ({ p0: input(1, 0, { f: 1 }), [foe.id]: input(-1, 0) }));
    const hit = r.w.players[foe.id];
    expect(hit.dizzyUntil).toBeGreaterThan(r.at);
    expect(hit.dizzyUntil - r.at).toBeLessThanOrEqual(SOCCER_DIZZY_MS);
    expect(hit.x).toBeGreaterThan(360);
    expect(r.w.bumps.length).toBe(1);
  });
});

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
    // A player running along the end line beside the goal, pushing the ball into the line,
    // then down toward the mouth: the ball stays on the pitch, never a goal.
    for (const [x, y, dir] of [
      [P.w - 30, top - 90, 1],
      [30, bottom + 90, -1],
      [P.w - 30, bottom + 90, 1],
      [30, top - 90, -1],
    ] as const) {
      const players = { ...w.players };
      for (const id of Object.keys(players)) players[id] = { ...players[id], x: P.w / 2, y: 40 };
      players[red] = { ...players[red], x: x - dir * 30, y };
      r = run({ ...w, players, ball: { ...w.ball, x, y, vx: 0, vy: 0 } }, 150, (_at, cur) => {
        const b = cur.ball;
        // Push into the end line and slide toward the middle of the goal.
        return {
          [red]: { seq: 1, x: dir, y: b.y < P.h / 2 ? 0.8 : -0.8, b: 0, f: 0, u: 0 },
        };
      });
      expect(r.w.score.red + r.w.score.blue).toBe(0);
      expect(r.w.log ?? []).toHaveLength(0);
    }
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
