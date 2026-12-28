import { PEN, PEN_KEEPER, PEN_KICKS, PEN_MAX_ROUNDS, PEN_METER_MS } from '@/lib/economy/config';
import { StepRandom } from '@/lib/minigames/core';
import { other } from '@/lib/minigames/teams';
import type { PenResult, PenStage, SoccerSide } from '@/lib/protocol/minigames';

/**
 * The penalty shootout of a soccer match with extra time.
 *
 * One kick: `ready` (who against whom) → `power` (a meter runs up and down on the shooter's
 * phone, one tap stops it) → `aim` (a stick pushes the aim out from the middle of the goal;
 * letting go shoots, holding too long sends it wide) → `run` (the run-up) → `fly` → `result`.
 * The keeper marks a point in the goal any time before the ball is hit, and jumps there.
 *
 * Everything is in metres in the plane of the goal: x from its middle (right is plus, as the
 * shooter sees it), y from the grass. The keeper is a real body (`keeperPose`): what stops
 * the ball is what the TV draws, a little stretch of the hand toward the ball included, and
 * that stretch is shorter the harder the kick. Neither side's choice leaves the host
 * before the ball is hit.
 */

export const GOAL_HALF = 3.4;
export const GOAL_H = 2.4;
export const PEN_BALL_R = 0.13;
/** The frame: a ball whose centre is this close to it hits it. */
const FRAME = 0.1;
/** The aim starts here, low in the middle. */
export const AIM_START = { x: 0, y: 0.5 } as const;
export const AIM_LIMIT = { x: 5.4, top: 3.9, low: 0.14 } as const;

export interface Pt {
  x: number;
  y: number;
}

export interface PenKick {
  side: SoccerSide;
  shooter: string | null;
  keeper: string | null;
  result: PenResult;
}

export interface Pens {
  first: SoccerSide;
  order: Record<SoccerSide, string[]>;
  /** The kick being taken, from 0. */
  turn: number;
  stage: PenStage;
  stageAt: number;
  until: number;
  shooter: string | null;
  keeper: string | null;
  /** 0..1 once the meter was stopped. */
  power: number | null;
  /** Secrets until the ball is hit. */
  aim: Pt | null;
  dive: Pt | null;
  result: PenResult | null;
  kicks: PenKick[];
  score: Record<SoccerSide, number>;
  winner: SoccerSide | null;
  done: boolean;
}

/** The meter `ms` after it started: up and down at a steady speed, 0..1. */
export function powerAt(ms: number): number {
  const k = (Math.max(0, ms) % PEN_METER_MS) / PEN_METER_MS;
  return k < 0.5 ? k * 2 : 2 - k * 2;
}

/** The aim after the stick was held at (sx, sy) for `ms` (screen axes: y down). */
export function moveAim(aim: Pt, sx: number, sy: number, ms: number): Pt {
  const s = ms / 1000;
  return {
    x: Math.max(-AIM_LIMIT.x, Math.min(AIM_LIMIT.x, aim.x + sx * PEN.aimSpeedX * s)),
    y: Math.max(AIM_LIMIT.low, Math.min(AIM_LIMIT.top, aim.y - sy * PEN.aimSpeedY * s)),
  };
}

/** Inside the goal, on its frame, or outside. */
export function whereAt(p: Pt): 'in' | 'post' | 'out' {
  const ax = Math.abs(p.x);
  if (ax > GOAL_HALF + FRAME || p.y > GOAL_H + FRAME) return 'out';
  return ax > GOAL_HALF - FRAME || p.y > GOAL_H - FRAME ? 'post' : 'in';
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export interface KeeperPose {
  hand: Pt;
  head: Pt;
  shoulder: Pt;
  feet: Pt;
  /** 0 standing … 1 a full dive. */
  k: number;
}

/** The keeper's body the moment the ball arrives, for a jump to `dive`. */
export function keeperPose(dive: Pt | null, ball: Pt, power: number): KeeperPose {
  // Nothing marked: he stays in the middle.
  const to = dive ?? { x: 0, y: 1.1 };
  const stretch = mix(PEN_KEEPER.stretchWeak, PEN_KEEPER.stretchHard, power);
  const dx = ball.x - to.x;
  const dy = ball.y - to.y;
  const d = Math.hypot(dx, dy);
  const s = d > 0 ? Math.min(1, stretch / d) : 0;
  const hand = {
    x: Math.max(-GOAL_HALF, Math.min(GOAL_HALF, to.x + dx * s)),
    y: Math.max(0.12, Math.min(GOAL_H, to.y + dy * s)),
  };
  const k = smooth(0.5, 1.7, Math.abs(hand.x));
  // From the hands back to where he jumped from.
  const bx = hand.x * 0.25 - hand.x;
  const by = 0.6 - hand.y;
  const bl = Math.hypot(bx, by) || 1;
  const back = (len: number) => ({
    x: hand.x + (bx / bl) * len,
    y: Math.max(0.14, hand.y + (by / bl) * len),
  });
  const at = (sx: number, sy: number, len: number) => {
    const b = back(len);
    return { x: mix(hand.x * sx, b.x, k), y: mix(sy, b.y, k) };
  };
  return {
    hand,
    head: at(0.75, 1.72, 0.55),
    shoulder: at(0.75, 1.42, 0.72),
    feet: at(0.55, 0.05, 2.15),
    k,
  };
}

function gap(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** Does this body stop a ball that arrives at `ball`? */
export function stops(pose: KeeperPose, ball: Pt): boolean {
  return (
    Math.hypot(ball.x - pose.hand.x, ball.y - pose.hand.y) < PEN_KEEPER.hand + PEN_BALL_R ||
    gap(ball, pose.hand, pose.shoulder) < PEN_KEEPER.arm + PEN_BALL_R ||
    gap(ball, pose.head, pose.feet) < PEN_KEEPER.body + PEN_BALL_R
  );
}

export function resolveKick(aim: Pt, power: number, dive: Pt | null): PenResult {
  const w = whereAt(aim);
  if (w !== 'in') return w === 'out' ? 'miss' : 'post';
  return stops(keeperPose(dive, aim, power), aim) ? 'save' : 'goal';
}

// --- the shootout ---------------------------------------------------------------------------

const sideOf = (p: Pick<Pens, 'first'>, turn: number): SoccerSide =>
  turn % 2 ? other(p.first) : p.first;

/** Someone else each time, in order; the keeper is never the one who kicks right after. */
function cast(p: Pens): Pens {
  const side = sideOf(p, p.turn);
  const round = Math.floor(p.turn / 2);
  const mine = p.order[side];
  const theirs = p.order[other(side)];
  return {
    ...p,
    shooter: mine[round % mine.length] ?? null,
    keeper: theirs[(round + 1 + (p.turn % 2)) % theirs.length] ?? null,
  };
}

const enter = (p: Pens, stage: PenStage, at: number, ms: number): Pens => ({
  ...p,
  stage,
  stageAt: at,
  until: at + ms,
});

const freshKick = (p: Pens, at: number): Pens =>
  enter(
    { ...cast(p), power: null, aim: null, dive: null, result: null },
    'ready',
    at,
    p.turn ? PEN.readyMs : PEN.firstReadyMs,
  );

export function startPens(order: Record<SoccerSide, string[]>, at: number, rand: StepRandom): Pens {
  const shuffle = (a: string[]) => {
    const l = [...a];
    for (let i = l.length - 1; i > 0; i--) {
      const j = rand.int(i + 1);
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  const red = shuffle(order.red);
  const blue = shuffle(order.blue);
  return freshKick(
    {
      first: rand.r() < 0.5 ? 'red' : 'blue',
      order: { red, blue },
      turn: 0,
      stage: 'ready',
      stageAt: at,
      until: at,
      shooter: null,
      keeper: null,
      power: null,
      aim: null,
      dive: null,
      result: null,
      kicks: [],
      score: { red: 0, blue: 0 },
      winner: null,
      done: false,
    },
    at,
  );
}

/** Who has won already (nobody can catch up), 'draw' at the very end, or null: go on. */
export function decided(p: Pick<Pens, 'kicks' | 'score'>): SoccerSide | 'draw' | null {
  const taken = { red: 0, blue: 0 };
  for (const k of p.kicks) taken[k.side] += 1;
  const { red, blue } = p.score;
  if (taken.red <= PEN_KICKS && taken.blue <= PEN_KICKS) {
    if (red > blue + (PEN_KICKS - taken.blue)) return 'red';
    if (blue > red + (PEN_KICKS - taken.red)) return 'blue';
  }
  if (taken.red < PEN_KICKS || taken.blue < PEN_KICKS || taken.red !== taken.blue) return null;
  if (red !== blue) return red > blue ? 'red' : 'blue';
  return taken.red >= PEN_MAX_ROUNDS ? 'draw' : null;
}

/** One step. `idle`: the shooter's phone is asleep (no point in waiting long). */
export function stepPens(p0: Pens, at: number, rs: StepRandom, idle: boolean): Pens {
  let p = p0;
  if (p.done) return p;
  const late = idle && (p.stage === 'power' || p.stage === 'aim');
  if (at < (late ? Math.min(p.until, p.stageAt + PEN.asleepMs) : p.until)) return p;
  switch (p.stage) {
    case 'ready':
      return enter(p, 'power', at, PEN.powerMs + PEN.graceMs);
    case 'power':
      // Never pressed: a weak one.
      return enter({ ...p, power: 0.3 }, 'aim', at, PEN.aimMs + PEN.graceMs);
    case 'aim':
      return enter(
        { ...p, aim: { x: rs.range(-1.6, 1.6), y: rs.range(0.3, 1.2) } },
        'run',
        at,
        PEN.runMs,
      );
    case 'run':
      return enter({ ...p, result: resolveKick(p.aim!, p.power!, p.dive) }, 'fly', at, PEN.flyMs);
    case 'fly': {
      const side = sideOf(p, p.turn);
      const result = p.result!;
      p = {
        ...p,
        kicks: [...p.kicks, { side, shooter: p.shooter, keeper: p.keeper, result }],
        score: result === 'goal' ? { ...p.score, [side]: p.score[side] + 1 } : p.score,
      };
      const end = decided(p);
      if (end) p = { ...p, winner: end === 'draw' ? null : end };
      return enter(p, 'result', at, end ? PEN.lastResultMs : PEN.resultMs);
    }
    case 'result':
      if (decided(p)) return { ...p, done: true };
      return freshKick({ ...p, turn: p.turn + 1 }, at);
  }
}

const bad = (code: string) => Object.assign(new Error(code), { code });
const num = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad('BAD_ACTION');
  return n;
};

/** A phone's part in the kick: `stop` the meter, `shoot`, or `dive` (as often as it likes). */
export function penAction(p: Pens, playerId: string, action: unknown, now: number): Pens {
  const a = action as { type?: string; turn?: number; t?: number; x?: number; y?: number };
  if (a?.type !== 'stop' && a?.type !== 'shoot' && a?.type !== 'dive') throw bad('BAD_ACTION');
  if (a.turn !== p.turn) throw bad('STALE');
  if (a.type === 'dive') {
    if (playerId !== p.keeper) throw bad('NOT_YOUR_TURN');
    if (p.stage === 'fly' || p.stage === 'result') throw bad('TOO_LATE');
    const x = Math.max(-GOAL_HALF, Math.min(GOAL_HALF, num(a.x)));
    const y = Math.max(0.12, Math.min(GOAL_H, num(a.y)));
    return { ...p, dive: { x, y } };
  }
  if (playerId !== p.shooter) throw bad('NOT_YOUR_TURN');
  if (a.type === 'stop') {
    if (p.stage !== 'power') throw bad('TOO_LATE');
    // The phone's own clock says where the needle stood (no delay), within reason.
    const mine = now - p.stageAt;
    const t = num(a.t);
    const power = powerAt(Math.abs(t - mine) > PEN.clockSlackMs ? mine : t);
    return enter({ ...p, power }, 'aim', now, PEN.aimMs + PEN.graceMs);
  }
  if (p.stage !== 'aim') throw bad('TOO_LATE');
  const aim = {
    x: Math.max(-AIM_LIMIT.x, Math.min(AIM_LIMIT.x, num(a.x))),
    y: Math.max(AIM_LIMIT.low, Math.min(AIM_LIMIT.top, num(a.y))),
  };
  return enter({ ...p, aim }, 'run', now, PEN.runMs);
}

/** Taken out in the middle: the lists without them, and their kick starts over with another. */
export function leavePens(p: Pens, id: string, at: number): Pens {
  const order = {
    red: p.order.red.filter((x) => x !== id),
    blue: p.order.blue.filter((x) => x !== id),
  };
  const gone = (x: string | null) => (x === id ? null : x);
  const next: Pens = {
    ...p,
    order,
    kicks: p.kicks.map((k) => ({ ...k, shooter: gone(k.shooter), keeper: gone(k.keeper) })),
  };
  if (p.shooter !== id && p.keeper !== id) return next;
  if (p.stage === 'fly' || p.stage === 'result' || !order.red.length || !order.blue.length)
    return { ...next, shooter: gone(p.shooter), keeper: gone(p.keeper) };
  return freshKick(next, at);
}
