import {
  MINI_ASLEEP_MS,
  MINI_INPUT_STALE_MS,
  MINI_ROOM_STALE_MS,
  MINI_TICK_HZ,
} from '@/lib/economy/config';

/**
 * Stage 11: the shared core of the realtime mini games.
 *
 * A realtime game is a regular `GameModule` (same registry, economy, bots and exit
 * button). The difference is the clock: while a round runs, `onTick` advances the
 * world in fixed steps of 1/30 s up to `now` (`advanceFixed`), whatever the caller's
 * timer is. The TV calls it 30 times a second; the tests and the simulator call it
 * at every deadline (`nextDeadline` is the next step). Everything stays pure and
 * deterministic: the world carries its own random state (`rs`), so the same inputs
 * give the same world.
 *
 * Input is continuous, not events: a phone sends its joystick state (`RtInput`) 30
 * times a second; the newest by `seq` wins and an input older than 400 ms counts as
 * "let go". A tap is a counter (`f`, `u`) that only grows, so a lost packet never
 * loses a shot.
 */

export const STEP_MS = 1000 / MINI_TICK_HZ;
/** Far behind (a frozen tab, a pause the clock did not catch): skip time, don't spin. */
export const MAX_CATCH_UP_STEPS = 15;

/** Button bits. */
export const BTN_A = 1; // snake: boost (held); shooter: fire held (aiming)
export const BTN_B = 2; // shooter: ability held

export interface RtInput {
  /** Grows with every message from this phone; an older one is dropped. */
  seq: number;
  /** Joystick, −1..1 each (screen axes: x right, y down). */
  x: number;
  y: number;
  /** Held buttons (bits). */
  b: number;
  /** Aim stick (shooter: dragging out of the fire button), −1..1, 0 when none. */
  ax?: number;
  ay?: number;
  /** Shots asked for so far (shooter). */
  f?: number;
  /** Ability uses asked for so far (shooter). */
  u?: number;
  /** Came through the room, where messages are few: it holds for longer. */
  slow?: boolean;
  /** Host time it arrived (set by the host). */
  at: number;
}

export interface InputAction {
  type: 'input';
  seq: number;
  x: number;
  y: number;
  b?: number;
  ax?: number;
  ay?: number;
  f?: number;
  u?: number;
  slow?: boolean;
}

const clamp1 = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1, Math.min(1, n));
};
const count = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};

/**
 * Applies an input message to the inputs map: a newer `seq` wins. A phone that
 * reloaded starts again at 0, so after a second of silence a lower `seq` is taken.
 * Returns the same map when the message is dropped.
 */
export function acceptInput(
  inputs: Readonly<Record<string, RtInput>>,
  playerId: string,
  a: InputAction,
  now: number,
): Readonly<Record<string, RtInput>> {
  const seq = Number(a.seq);
  if (!Number.isFinite(seq)) return inputs;
  const prev = inputs[playerId];
  if (prev && seq <= prev.seq && now - prev.at < 1000) return inputs;
  const next: RtInput = {
    seq,
    x: clamp1(a.x),
    y: clamp1(a.y),
    b: Number(a.b) | 0,
    at: now,
  };
  const ax = clamp1(a.ax);
  const ay = clamp1(a.ay);
  if (ax || ay) {
    next.ax = ax;
    next.ay = ay;
  }
  const f = count(a.f);
  const u = count(a.u);
  if (f !== undefined) next.f = f;
  if (u !== undefined) next.u = u;
  if (a.slow) next.slow = true;
  return { ...inputs, [playerId]: next };
}

/** The input to use now: a stale one is let go (sticks centred, buttons up, counters kept). */
export function liveInput(input: RtInput | undefined, now: number): RtInput | null {
  if (!input) return null;
  if (now - input.at <= (input.slow ? MINI_ROOM_STALE_MS : MINI_INPUT_STALE_MS)) return input;
  return { seq: input.seq, x: 0, y: 0, b: 0, f: input.f, u: input.u, at: input.at };
}

/** No message at all for 5 s: asleep (shown on the TV; the snake keeps going straight). */
export const isAsleepInput = (input: RtInput | undefined, now: number, since: number): boolean =>
  now - (input?.at ?? since) > MINI_ASLEEP_MS;

export function isInputAction(a: unknown): a is InputAction {
  return !!a && typeof a === 'object' && (a as { type?: unknown }).type === 'input';
}

/**
 * Advances `world` in fixed steps from `lastStepAt` up to `now`. Returns the new world
 * and the new `lastStepAt`. Far behind, only the last few steps run (time is skipped).
 */
export function advanceFixed<W>(
  world: W,
  lastStepAt: number,
  now: number,
  step: (w: W, at: number) => W,
  until = Infinity,
): { world: W; lastStepAt: number } {
  let at = lastStepAt;
  // A deadline exactly on a step (lastStepAt + STEP_MS) must run that step: 1/30 s is
  // not exact in floating point, so allow for the rounding (host times near 1.7e12 keep only ~0.0002 ms).
  const due = Math.floor((Math.min(now, until) - at) / STEP_MS + 0.01);
  if (due <= 0) return { world, lastStepAt };
  if (due > MAX_CATCH_UP_STEPS) at += (due - MAX_CATCH_UP_STEPS) * STEP_MS;
  let w = world;
  for (let i = 0; i < Math.min(due, MAX_CATCH_UP_STEPS); i++) {
    at += STEP_MS;
    w = step(w, at);
  }
  return { world: w, lastStepAt: at };
}

// --- Deterministic random kept in the world ----------------------------------------

/** mulberry32 on a state number; returns [value in 0..1, next state]. */
export function rnd(state: number): [number, number] {
  const a = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

/** A tiny mutable wrapper for one step: `r()` draws and advances `rs`. */
export class StepRandom {
  constructor(public rs: number) {}
  r(): number {
    const [v, n] = rnd(this.rs);
    this.rs = n;
    return v;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.r();
  }
  int(n: number): number {
    return Math.floor(this.r() * n);
  }
}

// --- Geometry -------------------------------------------------------------------------

export interface Vec {
  x: number;
  y: number;
}

export const dist2 = (ax: number, ay: number, bx: number, by: number) =>
  (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

/** Squared distance from point p to segment a–b. */
export function pointSegDist2(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return dist2(px, py, ax + t * dx, ay + t * dy);
}

/** Squared distance between segments p1–p2 and q1–q2 (0 when they cross). */
export function segSegDist2(
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  q1x: number,
  q1y: number,
  q2x: number,
  q2y: number,
): number {
  if (segmentsCross(p1x, p1y, p2x, p2y, q1x, q1y, q2x, q2y)) return 0;
  return Math.min(
    pointSegDist2(p1x, p1y, q1x, q1y, q2x, q2y),
    pointSegDist2(p2x, p2y, q1x, q1y, q2x, q2y),
    pointSegDist2(q1x, q1y, p1x, p1y, p2x, p2y),
    pointSegDist2(q2x, q2y, p1x, p1y, p2x, p2y),
  );
}

function segmentsCross(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

/** An axis-aligned box (walls, cover). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Does a circle overlap a box? */
export function circleRect(cx: number, cy: number, r: number, b: Rect): boolean {
  const nx = Math.max(b.x, Math.min(cx, b.x + b.w));
  const ny = Math.max(b.y, Math.min(cy, b.y + b.h));
  return dist2(cx, cy, nx, ny) < r * r;
}

/**
 * Where segment a→b first enters box `r` grown by `pad` (a moving circle of radius
 * `pad`): the fraction 0..1 along the segment and the wall's normal; null if never.
 */
export function sweepRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: Rect,
  pad: number,
): { t: number; nx: number; ny: number } | null {
  const x0 = r.x - pad;
  const x1 = r.x + r.w + pad;
  const y0 = r.y - pad;
  const y1 = r.y + r.h + pad;
  const dx = bx - ax;
  const dy = by - ay;
  let tmin = 0;
  let tmax = 1;
  let nx = 0;
  let ny = 0;
  if (Math.abs(dx) < 1e-9) {
    if (ax < x0 || ax > x1) return null;
  } else {
    let t1 = (x0 - ax) / dx;
    let t2 = (x1 - ax) / dx;
    let n = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = n;
      ny = 0;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (Math.abs(dy) < 1e-9) {
    if (ay < y0 || ay > y1) return null;
  } else {
    let t1 = (y0 - ay) / dy;
    let t2 = (y1 - ay) / dy;
    let n = -1;
    if (t1 > t2) {
      [t1, t2] = [t2, t1];
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = n;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  // Starting inside: no entry (the caller pushes out separately).
  if (tmin === 0 && nx === 0 && ny === 0) return null;
  return { t: tmin, nx, ny };
}

/** Angle helpers. */
export const wrapAngle = (a: number) => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};
/** Turns `from` toward `to` by at most `max` radians. */
export function turnToward(from: number, to: number, max: number): number {
  const d = wrapAngle(to - from);
  return wrapAngle(from + Math.max(-max, Math.min(max, d)));
}

// --- Uniform grid for broad-phase collision ----------------------------------------------

/**
 * Items (segments, circles) bucketed by cell. Built fresh every step: cheap with a
 * few thousand items, and nothing to keep in sync.
 */
export class Grid<T> {
  private cells = new Map<number, T[]>();
  constructor(private cell: number) {}
  private key(cx: number, cy: number) {
    return cx * 100003 + cy;
  }
  insertBox(x0: number, y0: number, x1: number, y1: number, item: T) {
    const c = this.cell;
    const ax = Math.floor(Math.min(x0, x1) / c);
    const bx = Math.floor(Math.max(x0, x1) / c);
    const ay = Math.floor(Math.min(y0, y1) / c);
    const by = Math.floor(Math.max(y0, y1) / c);
    for (let i = ax; i <= bx; i++)
      for (let j = ay; j <= by; j++) {
        const k = this.key(i, j);
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
  }
  /** Every item in the cells the box touches (an item may come more than once). */
  query(x0: number, y0: number, x1: number, y1: number, out: T[] = []): T[] {
    const c = this.cell;
    const ax = Math.floor(Math.min(x0, x1) / c);
    const bx = Math.floor(Math.max(x0, x1) / c);
    const ay = Math.floor(Math.min(y0, y1) / c);
    const by = Math.floor(Math.max(y0, y1) / c);
    for (let i = ax; i <= bx; i++)
      for (let j = ay; j <= by; j++) {
        const list = this.cells.get(this.key(i, j));
        if (list) for (const it of list) out.push(it);
      }
    return out;
  }
}

/** Round numbers for the world (smaller backups and broadcasts, same play). */
export const r1 = (v: number) => Math.round(v * 10) / 10;
