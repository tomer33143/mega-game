import {
  SOCCER_ACCEL,
  SOCCER_BALL_FRICTION,
  SOCCER_DIZZY_MS,
  SOCCER_GOAL_PAUSE_SECONDS,
  SOCCER_GOAL_SHARE,
  SOCCER_KICK_SPEED,
  SOCCER_KICKOFF_SECONDS,
  SOCCER_PASS_CONE_DEG,
  SOCCER_PASS_SPEED,
  SOCCER_PITCH,
  SOCCER_PITCH_GROWTH,
  SOCCER_PRESS_MS,
  SOCCER_REACH,
  SOCCER_SHORT_TEAM_BONUS,
  SOCCER_SHOVE_COOLDOWN_MS,
  SOCCER_SHOVE_KNOCK,
  SOCCER_SHOVE_SPEED,
  SOCCER_SPEED,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
  isAsleepInput,
  liveInput,
  RtInput,
  STEP_MS,
  StepRandom,
  wrapAngle,
} from '@/lib/minigames/core';
import type { SoccerSide } from '@/lib/protocol/minigames';

/**
 * Stage 12: soccer, top-down, two teams on one pitch that fits the screen.
 *
 * Nobody has to learn it: the joystick runs, one button kicks hard (or shoves when the
 * ball is far), one button passes. The ball is a body of its own: running into it
 * pushes it a little ahead (a dribble that neither sticks to the foot nor runs off),
 * a kick goes where the player faces, and a pass looks for a teammate within ±40° of
 * that and leads them. A press counts for a moment, so pressing just before reaching
 * the ball still kicks. A shove lunges; an opponent it hits is knocked back and dizzy
 * for a moment (he loses the ball). Red defends the left goal, blue the right.
 *
 * Every number lives in `lib/economy/config.ts` (`SOCCER_*`). Deterministic: the world
 * carries its random state (`rs`), used only to split the teams.
 */

export const PLAYER_R = 28;
export const BALL_R = 14;
/** Goal depth behind the line, and the posts. */
export const GOAL_DEPTH = 46;
export const POST_R = 7;
const STEP_S = STEP_MS / 1000;
/** Ball: bounce off walls and posts, off a player, and the slow roll that stops it. */
const WALL_BOUNCE = 0.7;
const PLAYER_BOUNCE = 0.35;
const ROLL_STOP = 24;
/** A press for a kick waits for the ball when the ball is this close (else it shoves). */
const KICK_WAIT_PAD = 70;
/** A goal's assist: the teammate who touched it before the scorer, this recently. */
const ASSIST_MS = 8000;

export interface Pitch {
  w: number;
  h: number;
  /** Goal mouth height. */
  goal: number;
}

export interface Footballer {
  id: string;
  seat: number;
  team: SoccerSide;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Facing, radians (follows the joystick, stays when it is let go). */
  dir: number;
  /** Kicks / passes asked for that were handled (the input's counters are compared). */
  fDone: number;
  uDone: number;
  /** A press waiting for the ball (host time it was pressed), 0 = none. */
  kickAt: number;
  passAt: number;
  shoveUntil: number;
  shoveReadyAt: number;
  dizzyUntil: number;
  goals: number;
  assists: number;
  ownGoals: number;
  kicks: number;
  asleep: boolean;
  /** Host time the player's input clock starts (for "asleep"). */
  born: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Distance rolled (the TV turns the pattern with it). */
  roll: number;
  /** The last two players to touch it (assists, own goals). */
  last: string | null;
  lastAt: number;
  prev: string | null;
  prevAt: number;
}

export type SoccerMoment = 'kickoff' | 'play' | 'goal';

export interface GoalEvent {
  at: number;
  /** The team the goal counts for. */
  team: SoccerSide;
  scorer: string | null;
  assist: string | null;
  own: boolean;
}

/** One goal for the summary at the end: `t` is ms since the kick-off of the round. */
export interface GoalLog {
  t: number;
  team: SoccerSide;
  scorer: string | null;
  assist: string | null;
  own: boolean;
}

export interface SoccerWorld {
  rs: number;
  pitch: Pitch;
  players: Record<string, Footballer>;
  ball: Ball;
  score: Record<SoccerSide, number>;
  moment: SoccerMoment;
  /** When the goal celebration or the kick-off freeze ends. */
  momentUntil: number;
  /** The team kicking off next. */
  kickoff: SoccerSide;
  events: GoalEvent[];
  /** Every goal of the match (optional: older backups). */
  log?: GoalLog[];
  /** Host time of the last kick (the TV plays a thump). */
  kickAt: number;
  /** Shoves that hit (a puff on the TV). */
  bumps: Array<{ at: number; x: number; y: number }>;
}

// --- the pitch --------------------------------------------------------------------------

/** The pitch for `n` players: bigger with more, not linearly; the goal grows faster. */
export function soccerPitch(n: number): Pitch {
  const k = Math.pow(Math.max(4, n) / 4, SOCCER_PITCH_GROWTH);
  const w = Math.round(SOCCER_PITCH.w * k);
  const h = Math.round(SOCCER_PITCH.h * k);
  const share = Math.min(
    SOCCER_GOAL_SHARE.max,
    SOCCER_GOAL_SHARE.min + SOCCER_GOAL_SHARE.perPlayer * Math.max(0, n - 4),
  );
  return { w, h, goal: Math.round(h * share) };
}

export const goalTop = (p: Pitch) => p.h / 2 - p.goal / 2;
export const goalBottom = (p: Pitch) => p.h / 2 + p.goal / 2;
/** The goal a team defends: red the left (x = 0), blue the right (x = w). */
export const ownGoalX = (p: Pitch, team: SoccerSide) => (team === 'red' ? 0 : p.w);
export const other = (t: SoccerSide): SoccerSide => (t === 'red' ? 'blue' : 'red');

/** Kick-off spots in a team's own half: x as a share of the width from its goal, y of the height. */
const FORMATIONS: Array<Array<[number, number]>> = [
  [],
  [[0.34, 0.5]],
  [
    [0.2, 0.5],
    [0.4, 0.5],
  ],
  [
    [0.17, 0.5],
    [0.37, 0.27],
    [0.37, 0.73],
  ],
  [
    [0.14, 0.5],
    [0.29, 0.26],
    [0.29, 0.74],
    [0.4, 0.5],
  ],
  [
    [0.11, 0.5],
    [0.26, 0.3],
    [0.26, 0.7],
    [0.4, 0.2],
    [0.4, 0.8],
  ],
];

function formation(n: number): Array<[number, number]> {
  if (n <= 5) return FORMATIONS[n];
  // More than 5 a side never happens (10 at most), but stay safe.
  return Array.from({ length: n }, (_, i) => [0.12 + (0.3 * (i % 3)) / 2, (i + 1) / (n + 1)]);
}

/** Everyone back to their spots; the ball in the centre; `team` kicks off. */
export function placeForKickoff(world: SoccerWorld, team: SoccerSide): SoccerWorld {
  const p = world.pitch;
  const players = { ...world.players };
  for (const side of ['red', 'blue'] as const) {
    const mine = Object.values(players)
      .filter((f) => f.team === side)
      .sort((a, b) => a.seat - b.seat);
    const spots = formation(mine.length);
    mine.forEach((f, i) => {
      let [fx, fy] = spots[i] ?? [0.3, 0.5];
      // The kick-off team's most forward player stands at the ball.
      if (side === team && i === mine.length - 1) {
        fx = 0.5 - (PLAYER_R + BALL_R + 6) / p.w;
        fy = 0.5;
      }
      const x = side === 'red' ? fx * p.w : p.w - fx * p.w;
      players[f.id] = {
        ...f,
        x,
        y: fy * p.h,
        vx: 0,
        vy: 0,
        dir: side === 'red' ? 0 : Math.PI,
        kickAt: 0,
        passAt: 0,
        shoveUntil: 0,
        dizzyUntil: 0,
      };
    });
  }
  return {
    ...world,
    players,
    ball: {
      ...world.ball,
      x: p.w / 2,
      y: p.h / 2,
      vx: 0,
      vy: 0,
      last: null,
      lastAt: 0,
      prev: null,
      prevAt: 0,
    },
    kickoff: team,
  };
}

// --- teams ------------------------------------------------------------------------------

export const teamOf = (world: SoccerWorld, side: SoccerSide) =>
  Object.values(world.players)
    .filter((f) => f.team === side)
    .sort((a, b) => a.seat - b.seat)
    .map((f) => f.id);

/** null when the teams may start: neither empty, at most one apart. */
export function soccerTeamsProblem(world: SoccerWorld): string | null {
  const r = teamOf(world, 'red').length;
  const b = teamOf(world, 'blue').length;
  if (!r || !b) return 'כולם באותה קבוצה, צריך להתחלק לשתיים';
  if (Math.abs(r - b) >= 2)
    return `${Math.max(r, b)} מול ${Math.min(r, b)} זה לא הוגן: מישהו/י עובר/ת לקבוצה ה${r > b ? 'כחולה' : 'אדומה'}`;
  return null;
}

/**
 * A random fair split: people spread evenly over the two teams first, then bots fill
 * the smaller team (so two people never end up alone against a team of bots).
 */
export function splitTeams(world: SoccerWorld): SoccerWorld {
  const rand = new StepRandom(world.rs);
  const ids = Object.keys(world.players).sort();
  const shuffle = (a: string[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = rand.int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const people = shuffle(ids.filter((id) => !isBotId(id)));
  const bots = shuffle(ids.filter(isBotId));
  const count = { red: 0, blue: 0 };
  const players = { ...world.players };
  let next: SoccerSide = rand.r() < 0.5 ? 'red' : 'blue';
  for (const id of [...people, ...bots]) {
    const side: SoccerSide =
      count.red === count.blue ? next : count.red < count.blue ? 'red' : 'blue';
    if (count.red === count.blue) next = other(next);
    count[side] += 1;
    players[id] = { ...players[id], team: side };
  }
  return { ...world, rs: rand.rs, players };
}

/** Evens out unfair teams before the kick-off: bots move first, then the last seats. */
export function evenTeams(world: SoccerWorld): SoccerWorld {
  if (!soccerTeamsProblem(world)) return world;
  const players = { ...world.players };
  const size = (s: SoccerSide) => Object.values(players).filter((f) => f.team === s).length;
  for (let guard = 0; guard < 20; guard++) {
    const r = size('red');
    const b = size('blue');
    if (r && b && Math.abs(r - b) <= 1) break;
    const big: SoccerSide = r > b ? 'red' : 'blue';
    const move = Object.values(players)
      .filter((f) => f.team === big)
      .sort((a, c) => Number(isBotId(c.id)) - Number(isBotId(a.id)) || c.seat - a.seat)[0];
    if (!move) break;
    players[move.id] = { ...move, team: other(big) };
  }
  return { ...world, players };
}

export function setTeam(world: SoccerWorld, id: string, team: SoccerSide): SoccerWorld {
  const f = world.players[id];
  if (!f || f.team === team) return world;
  return { ...world, players: { ...world.players, [id]: { ...f, team } } };
}

// --- the world ----------------------------------------------------------------------------

export function newSoccerWorld(ids: string[], at: number, seed: number): SoccerWorld {
  const pitch = soccerPitch(ids.length);
  const players: Record<string, Footballer> = {};
  ids.forEach((id, seat) => {
    players[id] = {
      id,
      seat,
      team: 'red',
      x: pitch.w / 2,
      y: pitch.h / 2,
      vx: 0,
      vy: 0,
      dir: 0,
      fDone: 0,
      uDone: 0,
      kickAt: 0,
      passAt: 0,
      shoveUntil: 0,
      shoveReadyAt: 0,
      dizzyUntil: 0,
      goals: 0,
      assists: 0,
      ownGoals: 0,
      kicks: 0,
      asleep: false,
      born: at,
    };
  });
  const world: SoccerWorld = {
    rs: seed | 0,
    pitch,
    players,
    ball: {
      x: pitch.w / 2,
      y: pitch.h / 2,
      vx: 0,
      vy: 0,
      roll: 0,
      last: null,
      lastAt: 0,
      prev: null,
      prevAt: 0,
    },
    score: { red: 0, blue: 0 },
    moment: 'kickoff',
    momentUntil: 0,
    kickoff: 'red',
    events: [],
    log: [],
    kickAt: 0,
    bumps: [],
  };
  return placeForKickoff(splitTeams(world), 'red');
}

/** The round starts: places for the kick-off (red first), the freeze runs from `at`. */
export function startSoccerWorld(world: SoccerWorld, at: number): SoccerWorld {
  const placed = placeForKickoff(world, 'red');
  const players = Object.fromEntries(
    Object.entries(placed.players).map(([id, f]) => [id, { ...f, born: at }]),
  );
  return { ...placed, players, moment: 'kickoff', momentUntil: at + SOCCER_KICKOFF_SECONDS * 1000 };
}

// --- one step -----------------------------------------------------------------------------

function touch(ball: Ball, id: string, at: number) {
  if (ball.last !== id) {
    ball.prev = ball.last;
    ball.prevAt = ball.lastAt;
  }
  ball.last = id;
  ball.lastAt = at;
}

const reachOf = () => PLAYER_R + BALL_R + SOCCER_REACH;

/** The teammate a pass from `f` (facing `f.dir`) goes to, or null. */
export function passTarget(world: SoccerWorld, f: Footballer): Footballer | null {
  const cone = (SOCCER_PASS_CONE_DEG * Math.PI) / 180;
  let best: Footballer | null = null;
  let bestScore = Infinity;
  for (const m of Object.values(world.players)) {
    if (m.id === f.id || m.team !== f.team) continue;
    const dx = m.x - world.ball.x;
    const dy = m.y - world.ball.y;
    const d = Math.hypot(dx, dy);
    if (d < 40) continue;
    const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - f.dir));
    if (off > cone) continue;
    const score = off * 3 + d / 400;
    if (score < bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function kickBall(world: SoccerWorld, f: Footballer, at: number) {
  const ball = world.ball;
  ball.vx = Math.cos(f.dir) * SOCCER_KICK_SPEED + f.vx * 0.25;
  ball.vy = Math.sin(f.dir) * SOCCER_KICK_SPEED + f.vy * 0.25;
  touch(ball, f.id, at);
  f.kicks += 1;
  world.kickAt = at;
}

function passBall(world: SoccerWorld, f: Footballer, at: number) {
  const ball = world.ball;
  const mate = passTarget(world, f);
  if (mate) {
    let tx = mate.x;
    let ty = mate.y;
    const d0 = Math.hypot(tx - ball.x, ty - ball.y);
    const speed = Math.max(SOCCER_PASS_SPEED.min, Math.min(SOCCER_PASS_SPEED.max, d0 * 1.15 + 200));
    // Lead the run: where the mate will be when the ball gets there (roughly).
    const t = Math.min(1.2, d0 / speed);
    tx += mate.vx * t;
    ty += mate.vy * t;
    const a = Math.atan2(ty - ball.y, tx - ball.x);
    const d = Math.hypot(tx - ball.x, ty - ball.y);
    // The ball slows on the way: a bit more for longer passes.
    const v = Math.max(SOCCER_PASS_SPEED.min, Math.min(SOCCER_PASS_SPEED.max, d * 1.15 + 200));
    ball.vx = Math.cos(a) * v;
    ball.vy = Math.sin(a) * v;
  } else {
    const v = (SOCCER_PASS_SPEED.min + SOCCER_PASS_SPEED.max) / 2;
    ball.vx = Math.cos(f.dir) * v;
    ball.vy = Math.sin(f.dir) * v;
  }
  touch(ball, f.id, at);
  world.kickAt = at;
}

/**
 * One fixed step. `startedAt` is when the round started (an input clock for players who
 * never sent anything).
 */
export function stepSoccer(
  world0: SoccerWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  startedAt: number,
): SoccerWorld {
  const world: SoccerWorld = {
    ...world0,
    players: Object.fromEntries(Object.entries(world0.players).map(([k, f]) => [k, { ...f }])),
    ball: { ...world0.ball },
    score: { ...world0.score },
    events: world0.events.filter((e) => at - e.at < 12000),
    bumps: world0.bumps.filter((b) => at - b.at < 1000),
  };
  const P = world.pitch;
  const ball = world.ball;

  // The goal celebration is over: back for the kick-off.
  if (world.moment === 'goal' && at >= world.momentUntil) {
    const placed = placeForKickoff(world, world.kickoff);
    Object.assign(world, placed, {
      moment: 'kickoff' as const,
      momentUntil: at + SOCCER_KICKOFF_SECONDS * 1000,
    });
    world.players = Object.fromEntries(
      Object.entries(placed.players).map(([k, f]) => [k, { ...f }]),
    );
    world.ball = { ...placed.ball };
    return world;
  }
  const frozen = world.moment === 'kickoff' && at < world.momentUntil;
  if (world.moment === 'kickoff' && !frozen) world.moment = 'play';

  const all = Object.values(world.players);
  const size = { red: 0, blue: 0 };
  for (const f of all) size[f.team] += 1;

  // --- players: input, running, presses -----------------------------------------------
  for (const f of all) {
    const raw = inputs[f.id];
    const inp = isBotId(f.id) ? (raw ?? null) : liveInput(raw, at);
    f.asleep = !isBotId(f.id) && isAsleepInput(raw, at, Math.max(startedAt, f.born));
    const dizzy = at < f.dizzyUntil;
    let jx = inp && !dizzy ? inp.x : 0;
    let jy = inp && !dizzy ? inp.y : 0;
    const mag = Math.hypot(jx, jy);
    if (mag > 1) {
      jx /= mag;
      jy /= mag;
    }
    if (mag > 0.2 && !dizzy) f.dir = Math.atan2(jy, jx);

    // Presses: counters that only grow.
    if (inp) {
      const fc = inp.f ?? f.fDone;
      if (fc > f.fDone) {
        f.fDone = fc;
        if (!dizzy) {
          const d = Math.hypot(ball.x - f.x, ball.y - f.y);
          if (d <= reachOf() + KICK_WAIT_PAD || frozen) f.kickAt = at;
          else if (at >= f.shoveReadyAt) {
            f.shoveUntil = at + 220;
            f.shoveReadyAt = at + SOCCER_SHOVE_COOLDOWN_MS;
          }
        }
      }
      const uc = inp.u ?? f.uDone;
      if (uc > f.uDone) {
        f.uDone = uc;
        if (!dizzy) f.passAt = at;
      }
    }
    if (f.kickAt && at - f.kickAt > SOCCER_PRESS_MS && !frozen) f.kickAt = 0;
    if (f.passAt && at - f.passAt > SOCCER_PRESS_MS && !frozen) f.passAt = 0;

    if (frozen) {
      f.vx = 0;
      f.vy = 0;
      continue;
    }
    if (at < f.shoveUntil) {
      f.vx = Math.cos(f.dir) * SOCCER_SHOVE_SPEED;
      f.vy = Math.sin(f.dir) * SOCCER_SHOVE_SPEED;
    } else {
      const short = size[f.team] < size[other(f.team)] ? 1 + SOCCER_SHORT_TEAM_BONUS : 1;
      const tx = jx * SOCCER_SPEED * short;
      const ty = jy * SOCCER_SPEED * short;
      const dx = tx - f.vx;
      const dy = ty - f.vy;
      const dl = Math.hypot(dx, dy);
      const maxDv = (dizzy ? SOCCER_ACCEL * 0.4 : SOCCER_ACCEL) * STEP_S;
      if (dl <= maxDv) {
        f.vx = tx;
        f.vy = ty;
      } else {
        f.vx += (dx / dl) * maxDv;
        f.vy += (dy / dl) * maxDv;
      }
    }
    f.x += f.vx * STEP_S;
    f.y += f.vy * STEP_S;
    f.x = Math.max(PLAYER_R, Math.min(P.w - PLAYER_R, f.x));
    f.y = Math.max(PLAYER_R, Math.min(P.h - PLAYER_R, f.y));
  }

  // --- players bump each other; a shove knocks an opponent back ----------------------------
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER_R * 2;
      if (d >= min || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      for (const [s, t, sign] of [
        [a, b, 1],
        [b, a, -1],
      ] as const) {
        if (at < s.shoveUntil && s.team !== t.team && at >= t.dizzyUntil) {
          t.vx = nx * sign * SOCCER_SHOVE_KNOCK;
          t.vy = ny * sign * SOCCER_SHOVE_KNOCK;
          t.dizzyUntil = at + SOCCER_DIZZY_MS;
          t.kickAt = 0;
          t.passAt = 0;
          s.shoveUntil = 0;
          s.vx *= 0.3;
          s.vy *= 0.3;
          world.bumps.push({ at, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        }
      }
    }
  for (const f of all) {
    f.x = Math.max(PLAYER_R, Math.min(P.w - PLAYER_R, f.x));
    f.y = Math.max(PLAYER_R, Math.min(P.h - PLAYER_R, f.y));
  }

  if (frozen) return world;

  // --- the ball -------------------------------------------------------------------------
  // Kicks and passes first (seat order, so the same inputs give the same world).
  for (const f of all.slice().sort((a, b) => a.seat - b.seat)) {
    if (!f.kickAt && !f.passAt) continue;
    const d = Math.hypot(ball.x - f.x, ball.y - f.y);
    if (d > reachOf()) continue;
    if (f.kickAt) kickBall(world, f, at);
    else passBall(world, f, at);
    f.kickAt = 0;
    f.passAt = 0;
    // Out of the foot, so the kicker does not touch it again right away.
    const a = Math.atan2(ball.vy, ball.vx);
    ball.x = f.x + Math.cos(a) * (PLAYER_R + BALL_R + 1);
    ball.y = f.y + Math.sin(a) * (PLAYER_R + BALL_R + 1);
    break;
  }

  // Roll, with friction, against players, posts and walls.
  const sp = Math.hypot(ball.vx, ball.vy);
  if (sp > 0) {
    const k = Math.pow(SOCCER_BALL_FRICTION, STEP_S);
    let ns = sp * k - ROLL_STOP * STEP_S;
    if (ns < 2) ns = 0;
    ball.vx = (ball.vx / sp) * ns;
    ball.vy = (ball.vy / sp) * ns;
  }
  // Where the ball was before this step: it may only go behind a goal line through the mouth.
  const x0 = ball.x;
  const y0 = ball.y;
  ball.x += ball.vx * STEP_S;
  ball.y += ball.vy * STEP_S;
  ball.roll += Math.hypot(ball.vx, ball.vy) * STEP_S;

  for (const f of all) {
    const dx = ball.x - f.x;
    const dy = ball.y - f.y;
    const d = Math.hypot(dx, dy);
    const min = PLAYER_R + BALL_R;
    if (d >= min) continue;
    const nx = d > 0 ? dx / d : Math.cos(f.dir);
    const ny = d > 0 ? dy / d : Math.sin(f.dir);
    ball.x = f.x + nx * min;
    ball.y = f.y + ny * min;
    const rvn = (ball.vx - f.vx) * nx + (ball.vy - f.vy) * ny;
    if (rvn < 0) {
      ball.vx -= (1 + PLAYER_BOUNCE) * rvn * nx;
      ball.vy -= (1 + PLAYER_BOUNCE) * rvn * ny;
    }
    if (at >= f.dizzyUntil) touch(ball, f.id, at);
  }

  bounceBall(world, x0, y0);

  // --- a goal ---------------------------------------------------------------------------
  if (world.moment === 'play') {
    const inMouth = ball.y > goalTop(P) && ball.y < goalBottom(P);
    const side: SoccerSide | null =
      inMouth && ball.x < -BALL_R ? 'blue' : inMouth && ball.x > P.w + BALL_R ? 'red' : null;
    if (side) {
      world.score[side] += 1;
      const by = ball.last ? world.players[ball.last] : null;
      const own = !!by && by.team !== side;
      let assist: string | null = null;
      if (by && !own) {
        by.goals += 1;
        const prev = ball.prev ? world.players[ball.prev] : null;
        if (prev && prev.team === side && prev.id !== by.id && at - ball.prevAt < ASSIST_MS) {
          prev.assists += 1;
          assist = prev.id;
        }
      } else if (by) by.ownGoals += 1;
      world.events = [...world.events, { at, team: side, scorer: by?.id ?? null, assist, own }];
      world.log = [
        ...(world.log ?? []),
        { t: Math.max(0, at - startedAt), team: side, scorer: by?.id ?? null, assist, own },
      ];
      world.moment = 'goal';
      world.momentUntil = at + SOCCER_GOAL_PAUSE_SECONDS * 1000;
      world.kickoff = other(side);
    }
  }
  return world;
}

/** The ball off the touchlines, the goal lines (outside the mouth), the posts and the nets. */
function bounceBall(world: SoccerWorld, x0: number, y0: number) {
  const P = world.pitch;
  const b = world.ball;
  const top = goalTop(P);
  const bottom = goalBottom(P);
  // Behind a goal line counts as "in the net" only if the ball was already in it, or its
  // path this step crossed the line between the posts. Anything else (a player dribbling
  // along the end line pushes it past the line beside the goal, a fast ball cutting the
  // corner) is outside the goal: it comes back onto the pitch, and it is never a goal.
  const throughMouth = (line: number) => {
    if (x0 === b.x) return false;
    const y = y0 + ((b.y - y0) * (line - x0)) / (b.x - x0);
    return y > top && y < bottom;
  };
  const inNetLeft = b.x < 0 && (x0 < 0 || throughMouth(0));
  const inNetRight = b.x > P.w && (x0 > P.w || throughMouth(P.w));
  if (inNetLeft || inNetRight) {
    // Inside a goal: the net's sides and back hold it, and it dies quickly.
    const back = inNetLeft ? -GOAL_DEPTH + BALL_R : P.w + GOAL_DEPTH - BALL_R;
    if (inNetLeft ? b.x < back : b.x > back) {
      b.x = back;
      b.vx = -b.vx * 0.2;
    }
    if (b.y < top + BALL_R) {
      b.y = top + BALL_R;
      b.vy = Math.abs(b.vy) * 0.3;
    }
    if (b.y > bottom - BALL_R) {
      b.y = bottom - BALL_R;
      b.vy = -Math.abs(b.vy) * 0.3;
    }
    b.vx *= 0.9;
    b.vy *= 0.9;
  } else {
    if (b.y < BALL_R) {
      b.y = BALL_R;
      b.vy = Math.abs(b.vy) * WALL_BOUNCE;
    } else if (b.y > P.h - BALL_R) {
      b.y = P.h - BALL_R;
      b.vy = -Math.abs(b.vy) * WALL_BOUNCE;
    }
    const mouth = b.y > top && b.y < bottom;
    if (b.x < 0 || b.x > P.w) {
      // Past the line beside the goal (see above): back onto the pitch.
      b.x = b.x < 0 ? BALL_R : P.w - BALL_R;
      b.vx = (b.x < P.w / 2 ? 1 : -1) * Math.abs(b.vx) * WALL_BOUNCE;
    } else if (!mouth) {
      if (b.x < BALL_R) {
        b.x = BALL_R;
        b.vx = Math.abs(b.vx) * WALL_BOUNCE;
      } else if (b.x > P.w - BALL_R) {
        b.x = P.w - BALL_R;
        b.vx = -Math.abs(b.vx) * WALL_BOUNCE;
      }
    }
  }
  // Posts.
  for (const px of [0, P.w])
    for (const py of [top, bottom]) {
      const dx = b.x - px;
      const dy = b.y - py;
      const d = Math.hypot(dx, dy);
      const min = POST_R + BALL_R;
      if (d >= min || d === 0) continue;
      const nx = dx / d;
      const ny = dy / d;
      b.x = px + nx * min;
      b.y = py + ny * min;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= (1 + WALL_BOUNCE) * vn * nx;
        b.vy -= (1 + WALL_BOUNCE) * vn * ny;
      }
    }
}

/** The team that won (null: a draw). */
export const winnerOf = (world: SoccerWorld): SoccerSide | null =>
  world.score.red > world.score.blue ? 'red' : world.score.blue > world.score.red ? 'blue' : null;
