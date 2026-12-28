import {
  PADDLE_RATIO,
  PADDLE_SECONDS,
  PONG_AIM_SECONDS,
  PONG_ANGLE_DEG,
  PONG_CROSS_SECONDS,
  PONG_FINAL_SECONDS,
  PONG_GONE_SECONDS,
  PONG_LIVES,
  PONG_MISS_SECONDS,
  PONG_MORPH_SECONDS,
  PONG_SPEED_MAX,
  PONG_SPEED_UP,
  PONG_WALL_AFTER_SECONDS,
  PONG_WIN_BONUS,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import { liveInput, type RtInput, STEP_MS, StepRandom, wrapAngle } from '@/lib/minigames/core';
import type { MiniHit, PongLayout, PongMoment } from '@/lib/protocol/minigames';

/**
 * Stage 18: pong for a whole room. Everyone guards an arc of one circle with a paddle;
 * three balls missed and the arc is gone, the circle closes up, and the last two finish
 * it in a square. Screen axes (x right, y down), so a growing angle is clockwise.
 *
 * The ball's path is followed to the exact point where it meets the wall's line in every
 * step, so no speed can carry it through a paddle. Where it met the paddle decides where
 * it goes: the middle sends it straight across, the ends aside.
 */

const TAU = Math.PI * 2;
export const RADIUS = 10;
export const BALL_R = 0.36;
/** The paddle stands this far into the arena. */
export const PAD_T = 0.55;
/** The posts between two lanes: smaller when the lanes are. */
export const postR = (lanes: number) => Math.min(0.34, ((TAU * RADIUS) / lanes) * 0.035);
/** The ball's centre meets the paddles on this line (circle and square alike). */
export const LINE = RADIUS - PAD_T - BALL_R;
const STEP_S = STEP_MS / 1000;
const BASE_SPEED = (RADIUS * 2) / PONG_CROSS_SECONDS;
const MAX_ANGLE = (PONG_ANGLE_DEG * Math.PI) / 180;
/** Straight balls wander a little, or two still paddles would play for ever. */
const WOBBLE = 0.07;

export interface PongPlayer {
  id: string;
  seat: number;
  lives: number;
  u: number;
  wall: boolean;
  /** The last time its phone was heard (host time). */
  heard: number;
  place: number | null;
}

export interface PongWorld {
  rs: number;
  players: Record<string, PongPlayer>;
  layout: PongLayout;
  before: PongLayout | null;
  moment: PongMoment;
  momentAt: number;
  momentUntil: number;
  ball: { x: number; y: number; vx: number; vy: number; past: string | null };
  heat: number;
  dir: number;
  flight: number;
  flightAt: number;
  /** Whom the next serves go to: everyone once, in a random order. */
  bag: string[];
  hits: MiniHit[];
  endsAt: number;
}

// --- where things are -------------------------------------------------------------------

/** Half a paddle, as an angle (circle) or a length (square). */
export const padHalf = (l: PongLayout) =>
  l.shape === 'circle' ? ((TAU / l.ring.length) * PADDLE_RATIO) / 2 : RADIUS * PADDLE_RATIO;

/** How far the paddle's middle goes from the lane's, to each side. */
export const reach = (l: PongLayout) =>
  l.shape === 'circle'
    ? TAU / l.ring.length / 2 - postR(l.ring.length) / RADIUS - padHalf(l)
    : RADIUS - padHalf(l);

/** The middle of lane `i` (an angle on the circle). */
export const laneMid = (l: PongLayout, i: number) =>
  l.shape === 'circle' ? l.rot + ((i + 0.5) * TAU) / l.ring.length : i === 0 ? 0 : Math.PI;

/** The paddle's middle: an angle on the circle, a height in the square. */
export const padAt = (l: PongLayout, i: number, u: number) =>
  l.shape === 'circle' ? laneMid(l, i) + u * reach(l) : u * reach(l);

/** The paddle place whose middle meets a ball landing at `at` (angle / height), −1..1. */
export function uFor(l: PongLayout, i: number, at: number): number {
  const off = l.shape === 'circle' ? wrapAngle(at - laneMid(l, i)) : at;
  return Math.max(-1, Math.min(1, off / reach(l)));
}

export const laneAt = (l: PongLayout, angle: number) => {
  const n = l.ring.length;
  const a = (((angle - l.rot) % TAU) + TAU) % TAU;
  return Math.min(n - 1, Math.floor((a / TAU) * n));
};

/** Where the ball will meet the paddles' line: the lane, and the place on it. */
export function landing(
  l: PongLayout,
  b: { x: number; y: number; vx: number; vy: number },
): { lane: number; at: number; seconds: number } | null {
  const v = Math.hypot(b.vx, b.vy);
  if (v < 0.01) return null;
  if (l.shape === 'circle') {
    const t = circleExit(b.x, b.y, b.vx, b.vy);
    if (t === null) return null;
    const at = Math.atan2(b.y + b.vy * t, b.x + b.vx * t);
    return { lane: laneAt(l, at), at, seconds: t };
  }
  const t = ((b.vx > 0 ? LINE : -LINE) - b.x) / b.vx;
  // Off the two neutral walls: fold the height back.
  const top = RADIUS - BALL_R;
  let y = (((b.y + b.vy * t + top) % (4 * top)) + 4 * top) % (4 * top);
  if (y > 2 * top) y = 4 * top - y;
  return { lane: b.vx > 0 ? 0 : 1, at: y - top, seconds: Math.max(0, t) };
}

/** Time until a point moving from inside reaches the paddles' circle. */
function circleExit(x: number, y: number, vx: number, vy: number): number | null {
  const a = vx * vx + vy * vy;
  const b = x * vx + y * vy;
  const c = x * x + y * y - LINE * LINE;
  if (a < 1e-9 || c > 0) return null;
  return (-b + Math.sqrt(b * b - a * c)) / a;
}

// --- the world ----------------------------------------------------------------------------

export function newPongWorld(ids: string[], now: number, seed: number): PongWorld {
  const ring = [...ids];
  return {
    rs: seed,
    players: Object.fromEntries(
      ids.map((id, seat) => [
        id,
        { id, seat, lives: PONG_LIVES, u: 0, wall: false, heard: now, place: null },
      ]),
    ),
    layout:
      ids.length <= 2
        ? { shape: 'square', ring, rot: 0 }
        : { shape: 'circle', ring, rot: -Math.PI / 2 - Math.PI / ids.length },
    before: null,
    moment: 'aim',
    momentAt: now,
    momentUntil: now,
    ball: { x: 0, y: 0, vx: 0, vy: 0, past: null },
    heat: 1,
    dir: 0,
    flight: 0,
    flightAt: now,
    bag: [],
    hits: [],
    endsAt: now,
  };
}

export function startPongWorld(world: PongWorld, at: number, endsAt: number): PongWorld {
  const w = clone(world);
  for (const p of Object.values(w.players)) p.heard = at;
  w.endsAt = endsAt;
  if (w.layout.ring.length < 2) finish(w, at);
  else aim(w, at);
  return w;
}

const clone = (w: PongWorld): PongWorld => ({
  ...w,
  players: Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, { ...p }])),
  layout: { ...w.layout, ring: [...w.layout.ring] },
  ball: { ...w.ball },
  bag: [...w.bag],
});

const go = (w: PongWorld, moment: PongMoment, at: number, seconds: number) => {
  w.moment = moment;
  w.momentAt = at;
  w.momentUntil = at + seconds * 1000;
};

/** A new ball in the middle, and an arrow at whoever's turn it is to get it. */
function aim(w: PongWorld, at: number) {
  const r = new StepRandom(w.rs);
  w.bag = w.bag.filter((id) => w.layout.ring.includes(id));
  if (!w.bag.length) {
    w.bag = [...w.layout.ring];
    for (let i = w.bag.length - 1; i > 0; i--) {
      const j = r.int(i + 1);
      [w.bag[i], w.bag[j]] = [w.bag[j], w.bag[i]];
    }
  }
  const lane = w.layout.ring.indexOf(w.bag.shift()!);
  const wide = w.layout.shape === 'circle' ? (TAU / w.layout.ring.length) * 0.6 : 0.9;
  w.dir = wrapAngle(laneMid(w.layout, lane) + (r.r() - 0.5) * wide);
  w.rs = r.rs;
  w.ball = { x: 0, y: 0, vx: 0, vy: 0, past: null };
  w.heat = 1;
  w.before = null;
  go(w, 'aim', at, PONG_AIM_SECONDS);
}

const note = (w: PongWorld, h: Partial<MiniHit>, at: number) => {
  w.hits = [
    ...w.hits.filter((x) => at - x.at < 1500),
    { at, by: '', to: '', x: w.ball.x, y: w.ball.y, power: w.heat, ...h },
  ];
};

/** Takes players out of the ring; they share the place. Then the arena closes up. */
function takeOut(w: PongWorld, ids: string[], at: number) {
  const ring = w.layout.ring.filter((id) => !ids.includes(id));
  for (const id of ids) {
    w.players[id].place = ring.length + 1;
    w.players[id].lives = 0;
  }
  const old = w.layout;
  if (ring.length < 2) {
    for (const id of ring) w.players[id].place = 1;
    w.before = old;
    w.layout = { ...old, ring: old.ring };
    go(w, 'end', at, PONG_MORPH_SECONDS);
    return;
  }
  const mids = ring.map((id) => laneMid(old, old.ring.indexOf(id)));
  w.before = old;
  w.ball = { x: 0, y: 0, vx: 0, vy: 0, past: null };
  if (ring.length === 2) {
    // Whoever is more to the right on the screen goes right.
    if (Math.cos(mids[0]) < Math.cos(mids[1])) ring.reverse();
    w.layout = { shape: 'square', ring, rot: 0 };
    // With the hearts they have left (asked for): surviving well is worth something.
    for (const id of ring) w.players[id].u = 0;
    go(w, 'final', at, PONG_FINAL_SECONDS);
    return;
  }
  // The new arcs are turned so that, all together, everyone moves the least.
  const step = TAU / ring.length;
  const moved = ring.map((_, i) => wrapAngle(mids[i] - (i + 0.5) * step - mids[0]));
  const rot = mids[0] + moved.reduce((a, b) => a + b, 0) / ring.length;
  w.layout = { shape: 'circle', ring, rot: wrapAngle(rot) };
  go(w, 'morph', at, PONG_MORPH_SECONDS);
}

/** Taken out by the host: the arena closes up, and the places behind them move up. */
export function leavePong(world: PongWorld, id: string, at: number, playing: boolean): PongWorld {
  if (!playing)
    return newPongWorld(
      Object.keys(world.players).filter((x) => x !== id),
      at,
      world.rs,
    );
  const w = clone(world);
  const ring = w.layout.ring;
  const place = placeOf(w, id);
  if (ring.includes(id)) {
    if (ring.length > 2) takeOut(w, [id], at);
    else {
      // The last one standing.
      w.layout = { ...w.layout, ring: ring.filter((x) => x !== id) };
      w.before = null;
      for (const left of w.layout.ring) w.players[left].place = 1;
      go(w, 'done', at, 0);
    }
  }
  delete w.players[id];
  for (const p of Object.values(w.players))
    if (p.place !== null && p.place > 1 && p.place >= place) p.place -= 1;
  return w;
}

/** The time is up: hearts decide among whoever is left. */
function finish(w: PongWorld, at: number) {
  for (const id of w.layout.ring)
    w.players[id].place ??=
      1 + w.layout.ring.filter((o) => w.players[o].lives > w.players[id].lives).length;
  go(w, 'done', at, 0);
}

export function stepPong(
  world: PongWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
): PongWorld {
  if (world.moment === 'done') return world;
  const w = clone(world);
  const l = w.layout;
  const from: Record<string, number> = {};
  const gone: string[] = [];
  for (const id of l.ring) {
    const p = w.players[id];
    const raw = inputs[id];
    if (raw && raw.at > p.heard) p.heard = raw.at;
    const bot = isBotId(id);
    const silent = bot ? 0 : (at - p.heard) / 1000;
    p.wall = silent > PONG_WALL_AFTER_SECONDS;
    if (silent > PONG_WALL_AFTER_SECONDS + PONG_GONE_SECONDS) gone.push(id);
    from[id] = p.u;
    if (w.moment === 'final' || w.moment === 'end') continue;
    const x = (bot ? raw : liveInput(raw, at))?.x ?? 0;
    p.u = Math.max(-1, Math.min(1, p.u + (x * 2 * STEP_S) / PADDLE_SECONDS));
  }
  if (gone.length && (w.moment === 'aim' || w.moment === 'play' || w.moment === 'miss')) {
    takeOut(w, gone, at);
    return w;
  }
  if (at >= w.endsAt - STEP_MS) {
    finish(w, at);
    return w;
  }

  switch (w.moment) {
    case 'aim':
      if (at < w.momentUntil) break;
      w.ball = {
        x: 0,
        y: 0,
        vx: Math.cos(w.dir) * BASE_SPEED,
        vy: Math.sin(w.dir) * BASE_SPEED,
        past: null,
      };
      w.flight += 1;
      w.flightAt = at;
      go(w, 'play', at, 0);
      break;
    case 'play':
      moveBall(w, from, at);
      break;
    case 'miss': {
      w.ball.x += w.ball.vx * STEP_S;
      w.ball.y += w.ball.vy * STEP_S;
      if (at < w.momentUntil) break;
      const out = l.ring.filter((id) => w.players[id].lives <= 0);
      if (out.length) takeOut(w, out, at);
      else aim(w, at);
      break;
    }
    case 'morph':
    case 'final':
      if (at >= w.momentUntil) aim(w, at);
      break;
    case 'end':
      if (at >= w.momentUntil) go(w, 'done', at, 0);
      break;
  }
  return w;
}

function moveBall(w: PongWorld, from: Record<string, number>, at: number) {
  const b = w.ball;
  const l = w.layout;
  let left = STEP_S;
  for (let i = 0; i < 6 && left > 1e-6; i++) {
    if (b.past) {
      b.x += b.vx * left;
      b.y += b.vy * left;
      const depth = l.shape === 'circle' ? Math.hypot(b.x, b.y) : Math.abs(b.x);
      if (depth > RADIUS + BALL_R) {
        const p = w.players[b.past];
        p.lives -= 1;
        note(w, { to: p.id }, at);
        go(w, 'miss', at, PONG_MISS_SECONDS);
      }
      return;
    }
    // The next thing it meets: the paddles' line, or a neutral wall of the square.
    let t: number;
    let wall = false;
    if (l.shape === 'circle') t = circleExit(b.x, b.y, b.vx, b.vy) ?? 0;
    else {
      t = Math.max(0, ((b.vx > 0 ? LINE : -LINE) - b.x) / b.vx);
      const edge = RADIUS - BALL_R;
      const ty = b.vy ? Math.max(0, ((b.vy > 0 ? edge : -edge) - b.y) / b.vy) : Infinity;
      if (ty < t) {
        t = ty;
        wall = true;
      }
    }
    if (t > left) {
      b.x += b.vx * left;
      b.y += b.vy * left;
      return;
    }
    b.x += b.vx * t;
    b.y += b.vy * t;
    left -= t;
    if (wall) {
      b.vy = -b.vy;
      note(w, {}, at);
      continue;
    }
    meetLane(w, from, at);
  }
}

/** The ball is on the paddles' line: a paddle, a post, a silent phone's wall, or past. */
function meetLane(w: PongWorld, from: Record<string, number>, at: number) {
  const b = w.ball;
  const l = w.layout;
  const circle = l.shape === 'circle';
  const theta = Math.atan2(b.y, b.x);
  const lane = circle ? laneAt(l, theta) : b.vx > 0 ? 0 : 1;
  const p = w.players[l.ring[lane]];
  const place = circle ? theta : b.y;
  // The way in, and along the wall toward + (clockwise; in the square, down).
  const inn = circle
    ? { x: -Math.cos(theta), y: -Math.sin(theta) }
    : { x: lane === 0 ? -1 : 1, y: 0 };
  const along = circle ? { x: -Math.sin(theta), y: Math.cos(theta) } : { x: 0, y: 1 };
  const send = (angle: number) => {
    const a = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle));
    const v = BASE_SPEED * w.heat;
    b.vx = (inn.x * Math.cos(a) + along.x * Math.sin(a)) * v;
    b.vy = (inn.y * Math.cos(a) + along.y * Math.sin(a)) * v;
    // Just inside the line, so that the next meeting is a new one.
    b.x += inn.x * 1e-4;
    b.y += inn.y * 1e-4;
    w.flight += 1;
    w.flightAt = at;
  };
  const mirror = () =>
    send(Math.atan2(b.vx * along.x + b.vy * along.y, -(b.vx * inn.x + b.vy * inn.y)));

  const grace = circle ? (BALL_R * 0.8) / LINE : BALL_R * 0.8;
  const half = padHalf(l) + grace;
  const off = (u: number) =>
    circle ? wrapAngle(place - padAt(l, lane, u)) : place - padAt(l, lane, u);
  // A paddle covers everything it swept in this step.
  const d0 = off(from[p.id] ?? p.u);
  const d1 = off(p.u);
  if (!p.wall && (Math.abs(d0) <= half || Math.abs(d1) <= half || d0 * d1 < 0)) {
    const r = new StepRandom(w.rs);
    const o = Math.max(-1, Math.min(1, d1 / half));
    w.heat = Math.min(PONG_SPEED_MAX, w.heat * PONG_SPEED_UP);
    send(o * MAX_ANGLE + (r.r() - 0.5) * 2 * WOBBLE);
    w.rs = r.rs;
    note(w, { by: p.id }, at);
    return;
  }
  const toPost = circle
    ? TAU / l.ring.length / 2 - Math.abs(wrapAngle(theta - laneMid(l, lane)))
    : Infinity;
  if (p.wall || toPost * LINE <= postR(l.ring.length) + BALL_R * 0.35) {
    mirror();
    note(w, {}, at);
    return;
  }
  b.past = p.id;
}

// --- the result ------------------------------------------------------------------------

/** Everyone's place now: who is out keeps it, the rest go by hearts. */
export function placeOf(w: PongWorld, id: string): number {
  const p = w.players[id];
  if (!p) return Object.keys(w.players).length;
  if (p.place) return p.place;
  return 1 + w.layout.ring.filter((o) => w.players[o].lives > p.lives).length;
}

export function pongPoints(w: PongWorld, id: string): number {
  const place = placeOf(w, id);
  return Object.keys(w.players).length - place + (place === 1 ? PONG_WIN_BONUS : 0);
}
