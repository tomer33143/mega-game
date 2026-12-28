import {
  SOCCER_ACCEL,
  SOCCER_BALL_FRICTION,
  SOCCER_BREAK_SECONDS,
  SOCCER_CLOCK_STOP_MIN_MS,
  SOCCER_BUFFER_MS,
  SOCCER_CARRY_SPEED,
  SOCCER_DASH_COOLDOWN_MS,
  SOCCER_DASH_MS,
  SOCCER_DASH_SPEED,
  MINI_ROUND_SECONDS,
  SOCCER_EXTRA_SECONDS,
  SOCCER_GOAL_PAUSE_SECONDS,
  SOCCER_GOAL_SHARE,
  SOCCER_HOLD_TURN,
  SOCCER_KICK_REGRAB_MS,
  SOCCER_KICK_SETTLE_MS,
  SOCCER_KICK_SPEED,
  SOCCER_KICKOFF_SECONDS,
  SOCCER_LAST_SHOT_MS,
  SOCCER_PITCH,
  SOCCER_PITCH_GROWTH,
  SOCCER_PRESS_MS,
  SOCCER_REACH,
  SOCCER_ROBBED_MS,
  SOCCER_ROBBED_SPEED,
  SOCCER_SHORT_TEAM_BONUS,
  SOCCER_SPEED,
  SOCCER_STEAL_COOLDOWN_MS,
  SOCCER_STEAL_SAFE_MS,
  SOCCER_TRAP_SPEED,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import { other, splitTeams, teamOf } from '@/lib/minigames/teams';
import {
  isAsleepInput,
  liveInput,
  RtInput,
  STEP_MS,
  StepRandom,
  wrapAngle,
} from '@/lib/minigames/core';
import type { SoccerMode, SoccerMoment, SoccerPart, SoccerSide } from '@/lib/protocol/minigames';
import { Pens, startPens, stepPens } from './penalty';

/**
 * Stage 12: soccer, top-down, two teams on one pitch that fits the screen.
 *
 * Nobody has to learn it: the joystick runs, and two buttons do the rest. The ball
 * sticks to whoever touches it and always sits in front of them (it swings round when
 * they turn). With the ball, button A kicks it exactly where the player faces (a pass
 * is a kick toward a teammate); without it, A steals the ball from an opponent close
 * by, or takes a loose one in reach. Button B dashes forward, with a short cool down.
 * A teammate stops any kick; an opponent stops a slow one, a fast one bounces off him.
 * Red defends the left goal, blue the right.
 *
 * A goal is only a free ball whose path crosses the goal line between the posts: a
 * ball held by a player never leaves the pitch, and a ball that goes over the line
 * anywhere else comes back onto the pitch.
 *
 * A match lasts three minutes. In the mode "plus" a draw goes on to one more minute, and a
 * draw after that to penalties (`./penalty`).
 *
 * Every number lives in `lib/economy/config.ts` (`SOCCER_*`). Deterministic: the world
 * carries its random state (`rs`), used only to split the teams.
 */

export {
  evenTeams,
  other,
  setTeam,
  soccerTeamsProblem,
  splitTeams,
  teamOf,
} from '@/lib/minigames/teams';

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
/** A held ball sits this far from the player's centre, just touching. */
export const HOLD_D = PLAYER_R + BALL_R + 2;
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
  /** Presses of A (kick / steal) and B (dash) handled (the input's counters are compared). */
  fDone: number;
  uDone: number;
  /** The last press of A / B still waiting for its turn (host time, 0 = none). */
  askA?: number;
  askB?: number;
  /** A steal press still looking for the ball (host time it was pressed), 0 = none. */
  stealAt: number;
  stealReadyAt: number;
  dashUntil: number;
  dashReadyAt: number;
  /** Robbed a moment ago: runs slower and cannot take the ball. */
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
  /** Who has it at their feet (null: it rolls free). */
  holder: string | null;
  /** Where round the holder it sits (radians; follows his facing, a little behind). */
  holdDir: number;
  /** When the holder got it (a press of A right after does not kick). */
  gotAt: number;
  /** The holder keeps it until then (just got it). */
  safeUntil: number;
  /** Behind a goal line inside a net (it went in between the posts). */
  net: boolean;
  /** The last kick: who and when (the kicker cannot take it back at once). */
  kickBy: string | null;
  kickedAt: number;
  /** The last two players to touch it (assists, own goals). */
  last: string | null;
  lastAt: number;
  prev: string | null;
  prevAt: number;
}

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
  /** Scored in extra time. */
  extra?: boolean;
}

export interface SoccerWorld {
  rs: number;
  /** Chosen on the TV before the start (`picked`). */
  mode?: SoccerMode;
  picked?: boolean;
  part?: SoccerPart;
  /** When the clock of this part runs out (0 or missing: it does not run). */
  until?: number;
  /** Ms of the first three minutes played (what an early exit pays by). */
  playedMs?: number;
  pens?: Pens | null;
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

/** Everyone back to their spots; the ball in the centre at the feet of `team`'s forward. */
export function placeForKickoff(world: SoccerWorld, team: SoccerSide): SoccerWorld {
  const p = world.pitch;
  const players = { ...world.players };
  let taker: string | null = null;
  for (const side of ['red', 'blue'] as const) {
    const mine = Object.values(players)
      .filter((f) => f.team === side)
      .sort((a, b) => a.seat - b.seat);
    const spots = formation(mine.length);
    mine.forEach((f, i) => {
      let [fx, fy] = spots[i] ?? [0.3, 0.5];
      // The kick-off team's most forward player stands at the ball, which is his.
      if (side === team && i === mine.length - 1) {
        fx = 0.5 - HOLD_D / p.w;
        fy = 0.5;
        taker = f.id;
      }
      const x = side === 'red' ? fx * p.w : p.w - fx * p.w;
      players[f.id] = {
        ...f,
        x,
        y: fy * p.h,
        vx: 0,
        vy: 0,
        dir: side === 'red' ? 0 : Math.PI,
        stealAt: 0,
        askA: 0,
        askB: 0,
        dashUntil: 0,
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
      holder: taker,
      holdDir: team === 'red' ? 0 : Math.PI,
      gotAt: 0,
      safeUntil: 0,
      net: false,
      kickBy: null,
      kickedAt: 0,
      last: taker,
      lastAt: 0,
      prev: null,
      prevAt: 0,
    },
    kickoff: team,
  };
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
      stealAt: 0,
      stealReadyAt: 0,
      dashUntil: 0,
      dashReadyAt: 0,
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
      holder: null,
      holdDir: 0,
      gotAt: 0,
      safeUntil: 0,
      net: false,
      kickBy: null,
      kickedAt: 0,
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
    mode: 'regular',
    picked: false,
    part: 'main',
    until: 0,
    playedMs: 0,
    pens: null,
  };
  return placeForKickoff(splitTeams(world), 'red');
}

/** The round starts: places for the kick-off (red first), the freeze runs from `at`. */
export function startSoccerWorld(world: SoccerWorld, at: number): SoccerWorld {
  const placed = placeForKickoff(world, 'red');
  const players = Object.fromEntries(
    Object.entries(placed.players).map(([id, f]) => [id, { ...f, born: at }]),
  );
  return {
    ...placed,
    players,
    part: 'main',
    until: at + MAIN_MS,
    playedMs: 0,
    pens: null,
    moment: 'kickoff',
    momentUntil: at + SOCCER_KICKOFF_SECONDS * 1000,
  };
}

const MAIN_MS = MINI_ROUND_SECONDS * 1000;
const EXTRA_MS = SOCCER_EXTRA_SECONDS * 1000;

/** The clock ran out: the end, or (a draw in a match "plus") on to the next part. */
function timeUp(world: SoccerWorld, at: number): SoccerWorld {
  const draw = world.score.red === world.score.blue;
  const more = draw && world.mode === 'plus';
  return {
    ...world,
    until: 0,
    playedMs: MAIN_MS,
    moment: more ? 'break' : 'end',
    momentUntil: more ? at + SOCCER_BREAK_SECONDS * 1000 : 0,
  };
}

/** After the sign: the extra minute, or the shootout. */
function nextPart(world: SoccerWorld, at: number): SoccerWorld {
  if (world.part === 'extra') {
    const rand = new StepRandom(world.rs);
    const pens = startPens({ red: teamOf(world, 'red'), blue: teamOf(world, 'blue') }, at, rand);
    return { ...world, rs: rand.rs, part: 'pens', moment: 'pens', momentUntil: 0, pens };
  }
  const freeze = SOCCER_KICKOFF_SECONDS * 1000;
  return {
    ...placeForKickoff(world, 'blue'),
    part: 'extra',
    until: at + freeze + EXTRA_MS,
    moment: 'kickoff',
    momentUntil: at + freeze,
  };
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

/** A free ball this close to a player's centre touches him. */
const TOUCH_D = PLAYER_R + BALL_R + 2;
/** A steal reaches the ball this far from the player's centre. */
export const STEAL_D = PLAYER_R + BALL_R + SOCCER_REACH;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The held ball to its place in front of `f`, kept on the pitch: when the spot is over a
 * line (a player facing the end line or a touchline) he is held back instead, so a held
 * ball never leaves the pitch and never goes into a goal.
 */
function placeHeld(world: SoccerWorld, f: Footballer) {
  const P = world.pitch;
  const ball = world.ball;
  const cx = Math.cos(ball.holdDir) * HOLD_D;
  const cy = Math.sin(ball.holdDir) * HOLD_D;
  const over = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? hi - v : 0);
  const sx = over(f.x + cx, BALL_R, P.w - BALL_R);
  const sy = over(f.y + cy, BALL_R, P.h - BALL_R);
  if (sx || sy) {
    f.x = clamp(f.x + sx, PLAYER_R, P.w - PLAYER_R);
    f.y = clamp(f.y + sy, PLAYER_R, P.h - PLAYER_R);
  }
  const bx = clamp(f.x + cx, BALL_R, P.w - BALL_R);
  const by = clamp(f.y + cy, BALL_R, P.h - BALL_R);
  ball.roll += Math.hypot(bx - ball.x, by - ball.y);
  ball.x = bx;
  ball.y = by;
  ball.vx = f.vx;
  ball.vy = f.vy;
  ball.net = false;
}

function grab(world: SoccerWorld, f: Footballer, at: number) {
  const ball = world.ball;
  ball.holder = f.id;
  ball.holdDir = Math.atan2(ball.y - f.y, ball.x - f.x);
  ball.gotAt = at;
  ball.safeUntil = at + SOCCER_STEAL_SAFE_MS;
  touch(ball, f.id, at);
  placeHeld(world, f);
}

/** May `f` take the loose ball now? */
function canTake(world: SoccerWorld, f: Footballer, at: number): boolean {
  const ball = world.ball;
  if (ball.net || world.moment !== 'play' || at < f.dizzyUntil) return false;
  return !(ball.kickBy === f.id && at - ball.kickedAt < SOCCER_KICK_REGRAB_MS);
}

/** A kick: exactly where the player faces. */
function kick(world: SoccerWorld, f: Footballer, at: number) {
  const ball = world.ball;
  ball.holdDir = f.dir;
  placeHeld(world, f);
  ball.vx = Math.cos(f.dir) * SOCCER_KICK_SPEED;
  ball.vy = Math.sin(f.dir) * SOCCER_KICK_SPEED;
  ball.holder = null;
  ball.kickBy = f.id;
  ball.kickedAt = at;
  touch(ball, f.id, at);
  f.kicks += 1;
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

  if (world.moment === 'end') return world0;
  if (world.moment === 'break') return at >= world.momentUntil ? nextPart(world, at) : world0;
  if (world.moment === 'pens' && world.pens) {
    for (const f of Object.values(world.players)) {
      const raw = inputs[f.id];
      f.asleep = !isBotId(f.id) && isAsleepInput(raw, at, Math.max(startedAt, f.born));
    }
    const rand = new StepRandom(world.rs);
    const shooter = world.pens.shooter ? world.players[world.pens.shooter] : null;
    world.pens = stepPens(world.pens, at, rand, !shooter || shooter.asleep);
    world.rs = rand.rs;
    if (world.pens.done) world.moment = 'end';
    return world;
  }
  const out = !!world.until && at >= world.until;
  if (world.part !== 'extra' && world.until)
    world.playedMs = Math.max(0, Math.min(MAIN_MS, MAIN_MS - (world.until - at)));
  if (out && (world.moment !== 'goal' || at >= world.momentUntil)) {
    // A shot already in the air may still land.
    const b = world.ball;
    const flying =
      world.moment === 'play' &&
      !b.holder &&
      at - b.kickedAt < SOCCER_LAST_SHOT_MS &&
      at - world.until! < SOCCER_LAST_SHOT_MS;
    if (!flying) return timeUp(world, at);
  }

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
  const live = world.moment === 'play';

  const all = Object.values(world.players);
  const bySeat = all.slice().sort((a, b) => a.seat - b.seat);
  const size = { red: 0, blue: 0 };
  for (const f of all) size[f.team] += 1;
  const kicks: Footballer[] = [];

  // --- players: input, presses, running -----------------------------------------------
  for (const f of all) {
    const raw = inputs[f.id];
    const inp = isBotId(f.id) ? (raw ?? null) : liveInput(raw, at);
    f.asleep = !isBotId(f.id) && isAsleepInput(raw, at, Math.max(startedAt, f.born));
    const dizzy = at < f.dizzyUntil;
    let jx = inp ? inp.x : 0;
    let jy = inp ? inp.y : 0;
    const mag = Math.hypot(jx, jy);
    if (mag > 1) {
      jx /= mag;
      jy /= mag;
    }
    if (mag > 0.2) f.dir = Math.atan2(jy, jx);

    // Presses: counters that only grow. A: kick with the ball, steal without. B: dash.
    if (inp) {
      const fc = inp.f ?? f.fDone;
      if (fc > f.fDone) {
        f.fDone = fc;
        f.askA = at;
      }
      const uc = inp.u ?? f.uDone;
      if (uc > f.uDone) {
        f.uDone = uc;
        f.askB = at;
      }
    }
    // A press a moment too early (cooling down, staggering, just before the kick-off)
    // is not lost: it waits a little for its turn.
    if (f.askA && at - f.askA > SOCCER_BUFFER_MS) f.askA = 0;
    if (f.askB && at - f.askB > SOCCER_BUFFER_MS) f.askB = 0;
    if (f.askA && live && !dizzy) {
      if (ball.holder === f.id) {
        // Pressed before the ball came or just as it did: that was a steal, not a kick.
        if (f.askA - (ball.gotAt ?? 0) >= SOCCER_KICK_SETTLE_MS) kicks.push(f);
        f.askA = 0;
      } else if (at >= f.stealReadyAt) {
        f.stealAt = at;
        f.askA = 0;
      }
    }
    if (f.askB && !frozen && !dizzy && at >= f.dashReadyAt) {
      f.askB = 0;
      f.dashUntil = at + SOCCER_DASH_MS;
      f.dashReadyAt = at + SOCCER_DASH_COOLDOWN_MS;
    }
    // A steal that found nothing in time: a short cool down (no button mashing).
    if (f.stealAt && at - f.stealAt > SOCCER_PRESS_MS) {
      f.stealAt = 0;
      f.stealReadyAt = at + SOCCER_STEAL_COOLDOWN_MS;
    }

    if (frozen) {
      f.vx = 0;
      f.vy = 0;
      continue;
    }
    const carry = ball.holder === f.id ? SOCCER_CARRY_SPEED : dizzy ? SOCCER_ROBBED_SPEED : 1;
    if (at < f.dashUntil) {
      f.vx = Math.cos(f.dir) * SOCCER_DASH_SPEED * carry;
      f.vy = Math.sin(f.dir) * SOCCER_DASH_SPEED * carry;
    } else {
      const short = size[f.team] < size[other(f.team)] ? 1 + SOCCER_SHORT_TEAM_BONUS : 1;
      const tx = jx * SOCCER_SPEED * short * carry;
      const ty = jy * SOCCER_SPEED * short * carry;
      const dx = tx - f.vx;
      const dy = ty - f.vy;
      const dl = Math.hypot(dx, dy);
      const maxDv = SOCCER_ACCEL * STEP_S;
      if (dl <= maxDv) {
        f.vx = tx;
        f.vy = ty;
      } else {
        f.vx += (dx / dl) * maxDv;
        f.vy += (dy / dl) * maxDv;
      }
    }
    f.x = clamp(f.x + f.vx * STEP_S, PLAYER_R, P.w - PLAYER_R);
    f.y = clamp(f.y + f.vy * STEP_S, PLAYER_R, P.h - PLAYER_R);
  }

  // --- players bump each other ------------------------------------------------------------
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER_R * 2;
      if (d >= min || d === 0) continue;
      const push = (min - d) / 2;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
  for (const f of all) {
    f.x = clamp(f.x, PLAYER_R, P.w - PLAYER_R);
    f.y = clamp(f.y, PLAYER_R, P.h - PLAYER_R);
  }

  // --- the ball at someone's feet ------------------------------------------------------------
  if (ball.holder && !world.players[ball.holder]) ball.holder = null;
  const holder = ball.holder ? world.players[ball.holder] : null;
  if (holder) {
    if (frozen) ball.holdDir = holder.dir;
    else {
      const turn = SOCCER_HOLD_TURN * STEP_S;
      ball.holdDir = wrapAngle(
        ball.holdDir + clamp(wrapAngle(holder.dir - ball.holdDir), -turn, turn),
      );
    }
    placeHeld(world, holder);
    // The ball is part of the holder: everyone else steps off it.
    for (const o of all) {
      if (o === holder) continue;
      const dx = o.x - ball.x;
      const dy = o.y - ball.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER_R + BALL_R;
      if (d >= min || d === 0) continue;
      o.x = clamp(ball.x + (dx / d) * min, PLAYER_R, P.w - PLAYER_R);
      o.y = clamp(ball.y + (dy / d) * min, PLAYER_R, P.h - PLAYER_R);
    }
  }
  if (frozen) return world;

  // A kick (only the holder can, and only one).
  for (const f of kicks)
    if (ball.holder === f.id) {
      kick(world, f, at);
      break;
    }

  // Steals, in seat order (the same inputs give the same world).
  for (const f of bySeat) {
    if (!f.stealAt || at < f.dizzyUntil) continue;
    if (Math.hypot(ball.x - f.x, ball.y - f.y) > STEAL_D) continue;
    const h = ball.holder ? world.players[ball.holder] : null;
    if (h) {
      if (h.team === f.team) {
        f.stealAt = 0;
        continue;
      }
      // Just got it: the press keeps trying for its moment.
      if (at < ball.safeUntil) continue;
      h.dizzyUntil = at + SOCCER_ROBBED_MS;
      h.vx *= 0.3;
      h.vy *= 0.3;
      h.dashUntil = 0;
      world.bumps.push({ at, x: ball.x, y: ball.y });
      f.stealAt = 0;
      grab(world, f, at);
      break;
    }
    if (canTake(world, f, at)) {
      f.stealAt = 0;
      grab(world, f, at);
      break;
    }
  }
  if (ball.holder) return world;

  // --- the free ball ----------------------------------------------------------------------
  const sp = Math.hypot(ball.vx, ball.vy);
  if (sp > 0) {
    const k = Math.pow(SOCCER_BALL_FRICTION, STEP_S);
    let ns = sp * k - ROLL_STOP * STEP_S;
    if (ns < 2) ns = 0;
    ball.vx = (ball.vx / sp) * ns;
    ball.vy = (ball.vy / sp) * ns;
  }
  // Where the ball was before this step: it only goes behind a goal line through the mouth.
  const wasNet = ball.net;
  const x0 = ball.x;
  const y0 = ball.y;
  ball.x += ball.vx * STEP_S;
  ball.y += ball.vy * STEP_S;
  ball.roll += Math.hypot(ball.vx, ball.vy) * STEP_S;
  bounceBall(world, x0, y0, wasNet);

  // Players: the nearest who may takes it; anyone else it hits, it bounces off.
  if (!ball.net) {
    const speed = Math.hypot(ball.vx, ball.vy);
    const kicker = ball.kickBy ? world.players[ball.kickBy] : null;
    let taker: Footballer | null = null;
    let takerD = Infinity;
    for (const f of bySeat) {
      const d = Math.hypot(ball.x - f.x, ball.y - f.y);
      if (d >= TOUCH_D || !canTake(world, f, at)) continue;
      // A teammate stops any kick; an opponent only a slow one (a hard shot is blocked).
      const blocked = !!kicker && kicker.team !== f.team && speed > SOCCER_TRAP_SPEED;
      if (!blocked && d < takerD) {
        taker = f;
        takerD = d;
      }
    }
    if (taker) grab(world, taker, at);
    else {
      const x1 = ball.x;
      const y1 = ball.y;
      let hit = false;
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
        hit = true;
      }
      // Pushed by a player: the same rule again (behind a line only through the mouth).
      if (hit) bounceBall(world, x1, y1, false);
    }
  }

  // --- a goal: the ball has just gone into a net ------------------------------------------
  if (live && ball.net && !wasNet) {
    const side: SoccerSide = ball.x < 0 ? 'blue' : 'red';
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
      {
        t:
          world.part === 'extra'
            ? MAIN_MS + EXTRA_MS - Math.min(EXTRA_MS, Math.max(0, (world.until ?? at) - at))
            : Math.max(0, Math.min(MAIN_MS, MAIN_MS - ((world.until || startedAt + MAIN_MS) - at))),
        team: side,
        scorer: by?.id ?? null,
        assist,
        own,
        ...(world.part === 'extra' ? { extra: true } : {}),
      },
    ];
    world.moment = 'goal';
    world.momentUntil = at + SOCCER_GOAL_PAUSE_SECONDS * 1000;
    world.kickoff = other(side);
    // The clock stands still until the ball is played again.
    if (world.until && world.until - at > SOCCER_CLOCK_STOP_MIN_MS)
      world.until += (SOCCER_GOAL_PAUSE_SECONDS + SOCCER_KICKOFF_SECONDS) * 1000;
  }
  return world;
}

/** The ball off the touchlines, the goal lines (outside the mouth), the posts and the nets. */
function bounceBall(world: SoccerWorld, x0: number, y0: number, wasNet: boolean) {
  const P = world.pitch;
  const b = world.ball;
  const top = goalTop(P);
  const bottom = goalBottom(P);
  // Behind a goal line counts as "in the net" only if the ball was in that net at the end
  // of the last step, or its path this step crossed the line between the posts. Anything
  // else (a fast ball cutting the corner, a ball pushed over the line beside the goal) is
  // outside the goal: it comes back onto the pitch, and it is never a goal.
  const throughMouth = (line: number) => {
    if ((line === 0 ? x0 < 0 : x0 > line) || x0 === b.x) return false;
    const y = y0 + ((b.y - y0) * (line - x0)) / (b.x - x0);
    return y > top && y < bottom;
  };
  const inNetLeft = b.x < 0 && ((wasNet && x0 < 0) || throughMouth(0));
  const inNetRight = b.x > P.w && ((wasNet && x0 > P.w) || throughMouth(P.w));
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
  b.net = (inNetLeft && b.x < 0) || (inNetRight && b.x > P.w);
}

/** The team that won, on penalties too (null: a draw). */
export const winnerOf = (world: SoccerWorld): SoccerSide | null =>
  world.pens?.winner ??
  (world.score.red > world.score.blue ? 'red' : world.score.blue > world.score.red ? 'blue' : null);
