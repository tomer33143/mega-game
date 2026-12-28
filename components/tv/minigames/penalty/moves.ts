import { PEN } from '@/lib/economy/config';
import { GOAL_HALF, keeperPose, PEN_BALL_R, type Pt } from '@/lib/games/soccer/penalty';
import type { PenResult } from '@/lib/protocol';
import { blend, v, type Pose, type V } from './figure';

/**
 * Where everybody and the ball are at any moment of a penalty: plain functions of time, so a
 * TV that was refreshed in the middle carries on from the very same picture.
 */

/** The penalty spot, metres from the goal line. */
export const SPOT_Z = 8.2;
const START = { x: -1.55, z: SPOT_Z + 3 };
const PLANT = { x: -0.34, z: SPOT_Z + 0.22 };

export interface Shot {
  aim: Pt;
  dive: Pt | null;
  result: PenResult;
}

const clamp = (k: number) => Math.max(0, Math.min(1, k));
export const ease = (k: number) => {
  const c = clamp(k);
  return c * c * (3 - 2 * c);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** When the ball is at the goal line, ms after the kick: a harder one sooner. */
export const arriveMs = (power: number) => mix(1150, 880, power);

/** The ball drops and bounces: its height `s` seconds after leaving `y` at speed `vy`. */
function drop(y: number, vy: number, s: number): number {
  const G = 9.8;
  let h = y;
  let u = vy;
  let left = s;
  for (let i = 0; i < 6; i++) {
    const land = (u + Math.sqrt(u * u + 2 * G * Math.max(0, h - PEN_BALL_R))) / G;
    if (left <= land) return h + u * left - (G / 2) * left * left;
    left -= land;
    u = (G * land - u) * 0.55;
    h = PEN_BALL_R;
  }
  return PEN_BALL_R;
}

/** Caught in the gloves, or only pushed away. */
export function caught(shot: Shot, power: number): boolean {
  if (shot.result !== 'save' || power > 0.75) return false;
  const { hand } = keeperPose(shot.dive, shot.aim, power);
  return Math.hypot(hand.x - shot.aim.x, hand.y - shot.aim.y) < 0.36;
}

/** The ball `ms` after the kick. */
export function ballAt(ms: number, shot: Shot, power: number): V {
  const { aim, result } = shot;
  const A = arriveMs(power);
  if (ms <= 0) return v(0, PEN_BALL_R, SPOT_Z);
  if (ms < A) {
    const t = ms / A;
    // Off the boot fast, and a little slow motion near the goal.
    const k = t * 0.42 + (1 - Math.pow(1 - t, 2.3)) * 0.58;
    const arc = Math.sin(Math.PI * k) * mix(0.55, 0.22, power);
    return v(
      aim.x * k + Math.sin(Math.PI * k) * aim.x * 0.09,
      mix(PEN_BALL_R, aim.y, k) + arc,
      SPOT_Z * (1 - k),
    );
  }
  const s = (ms - A) / 1000;
  const side = Math.sign(aim.x) || 1;
  if (result === 'goal') {
    const deep = 1 - Math.exp(-s * 8);
    return v(aim.x + side * 0.12 * deep, drop(aim.y, 0, Math.max(0, s - 0.12)), -1.45 * deep);
  }
  if (result === 'save') {
    if (caught(shot, power)) {
      const p = keeperAt(ms, shot, power, false);
      return p.handL
        .clone()
        .lerp(p.handR, 0.5)
        .add(v(0, 0, 0.16));
    }
    const slow = 1 - Math.exp(-s * 1.3);
    return v(aim.x + side * 2.6 * slow, drop(aim.y, 2.4, s), 0.3 + 4.2 * slow);
  }
  if (result === 'post') {
    const slow = 1 - Math.exp(-s * 1.1);
    return v(aim.x - side * 1.6 * slow, drop(aim.y, 1.6, s), 5.4 * slow);
  }
  // Wide: on into the boards and back a little.
  const far = 1 - Math.exp(-s * 3.4);
  return v(
    aim.x * (1 + 0.32 * far),
    Math.max(PEN_BALL_R, aim.y + far * 0.4 - s * s * 1.6),
    -4.3 * far,
  );
}

// --- the keeper -----------------------------------------------------------------------------

/** On his line, ready: light on his feet, hands out. */
function keeperIdle(now: number, tense: number): Pose {
  const x = Math.sin(now / 520) * 0.24 * (1 - tense * 0.6);
  const hop = Math.abs(Math.sin(now / 190)) * 0.05 * (1 - tense);
  const low = 0.06 + tense * 0.16;
  const wave = Math.sin(now / 240) * 0.1;
  return {
    pelvis: v(x, 0.92 - low + hop, 0.2),
    neck: v(x, 1.45 - low + hop, 0.32),
    head: v(x, 1.7 - low + hop, 0.37),
    handL: v(x + 0.68, 1.08 + wave - low, 0.55),
    handR: v(x - 0.68, 1.08 - wave - low, 0.55),
    footL: v(x + 0.32, 0.06 + hop, 0.2),
    footR: v(x - 0.32, 0.06 + hop, 0.2),
    face: v(0, 0, 1),
  };
}

/** The very body that `lib/games/soccer/penalty` counted, in depth. */
function keeperFull(shot: Shot, power: number): Pose {
  const p = keeperPose(shot.dive, shot.aim, power);
  const z = 0.26;
  const at = (q: Pt, dz = 0) => v(q.x, q.y, z + dz);
  const pelvis = at({ x: mix(p.shoulder.x, p.feet.x, 0.44), y: mix(p.shoulder.y, p.feet.y, 0.44) });
  // Across the body, for the two feet and hands.
  const ax = p.feet.x - p.head.x;
  const ay = p.feet.y - p.head.y;
  const l = Math.hypot(ax, ay) || 1;
  const nx = ay / l;
  const ny = -ax / l;
  const side = shot.aim.x >= 0 ? 1 : -1;
  const spread = mix(0.26, 0.17, p.k);
  // He looks at us: his left is on the right of the picture.
  return {
    pelvis,
    neck: at(p.shoulder),
    head: at(p.head, 0.06),
    handL: at({ x: p.hand.x + 0.1, y: Math.max(0.1, p.hand.y - 0.05 * side * p.k) }, 0.05),
    handR: at({ x: p.hand.x - 0.1, y: Math.max(0.1, p.hand.y + 0.05 * side * p.k) }, 0.05),
    footL: v(p.feet.x - nx * spread, Math.max(0.06, p.feet.y - ny * spread), z),
    footR: v(p.feet.x + nx * spread, Math.max(0.06, p.feet.y + ny * spread + 0.12 * p.k), z - 0.1),
    face: v(0, 0, 1),
  };
}

function lying(p: Pose, k: number): Pose {
  if (k < 0.35) return p;
  const flat = (q: V, y: number) => v(q.x, Math.min(q.y, y), q.z + 0.1);
  return {
    pelvis: flat(p.pelvis, 0.17),
    neck: flat(p.neck, 0.2),
    head: flat(p.head, 0.26),
    handL: flat(p.handL, 0.14),
    handR: flat(p.handR, 0.24),
    footL: flat(p.footL, 0.09),
    footR: flat(p.footR, 0.22),
    face: p.face,
  };
}

/** Arms up and jumping, at `x`, `z`, facing `dir` (±1 along z). */
export function party(now: number, x: number, z: number, dir: number): Pose {
  const hop = Math.abs(Math.sin(now / 170)) * 0.34;
  const w = Math.sin(now / 95) * 0.12;
  return {
    pelvis: v(x, 0.95 + hop, z),
    neck: v(x, 1.5 + hop, z),
    head: v(x, 1.76 + hop, z),
    handL: v(x + dir * 0.42 + w, 2.05 + hop, z + dir * 0.06),
    handR: v(x - dir * 0.42 + w, 2.05 + hop, z + dir * 0.06),
    footL: v(x + dir * 0.17, 0.06 + hop * 0.9, z),
    footR: v(x - dir * 0.17, 0.06 + hop * 0.75, z - dir * 0.16),
    face: v(Math.sin(now / 300) * 0.25, 0, dir),
  };
}

/** Hands on the head. */
function sorry(x: number, z: number, dir: number, now: number): Pose {
  const s = Math.sin(now / 500) * 0.02;
  return {
    pelvis: v(x, 0.93, z),
    neck: v(x + s, 1.44, z + dir * 0.07),
    head: v(x + s, 1.66, z + dir * 0.17),
    handL: v(x + dir * 0.13, 1.8, z + dir * 0.12),
    handR: v(x - dir * 0.13, 1.8, z + dir * 0.12),
    footL: v(x + dir * 0.17, 0.06, z),
    footR: v(x - dir * 0.17, 0.06, z),
    face: v(0, 0, dir),
  };
}

const JUMP_MS = 560;
/** The keeper `ms` after the kick (negative: before it). `cheer`: up again when he saved. */
export function keeperAt(
  ms: number,
  shot: Shot | null,
  power: number,
  cheer = true,
  now = 0,
): Pose {
  const tense = ease((ms + PEN.runMs) / PEN.runMs);
  const idle = keeperIdle(now, ms < 0 ? tense : 1);
  if (!shot || ms <= 0) return idle;
  const A = arriveMs(power);
  const full = keeperFull(shot, power);
  if (ms < A) {
    const k = clamp((ms - (A - JUMP_MS)) / JUMP_MS);
    // He sinks into the push-off, and flies.
    const push = Math.sin(Math.PI * clamp(k * 3.2)) * 0.13;
    const p = blend(idle, full, ease(Math.pow(k, 0.85)));
    p.pelvis.y -= push;
    p.neck.y -= push;
    p.head.y -= push;
    return p;
  }
  const { k } = keeperPose(shot.dive, shot.aim, power);
  const down = blend(full, lying(full, k), ease((ms - A) / 300));
  if (!cheer || shot.result === 'goal' || ms < A + 850) return down;
  const x = Math.max(-GOAL_HALF, Math.min(GOAL_HALF, full.pelvis.x));
  return blend(down, party(now, x, 0.9, 1), ease((ms - A - 850) / 380));
}

// --- the shooter ----------------------------------------------------------------------------

function shooterStand(now: number, bounce: number): Pose {
  const b = Math.abs(Math.sin(now / 230)) * 0.035 * bounce + Math.sin(now / 600) * 0.008;
  const { x, z } = START;
  return {
    pelvis: v(x, 0.94 + b, z),
    neck: v(x + 0.02, 1.48 + b, z - 0.05),
    head: v(x + 0.03, 1.74 + b, z - 0.08),
    handL: v(x - 0.36, 0.98 + b, z - 0.05),
    handR: v(x + 0.36, 0.98 + b, z - 0.05),
    footL: v(x - 0.16, 0.06, z - 0.1),
    footR: v(x + 0.16, 0.06 + b, z + 0.14),
    face: v(0.35, 0, -1).normalize(),
  };
}

function running(k: number): Pose {
  const g = k * k * 0.45 + k * 0.55;
  const x = mix(START.x, PLANT.x, g);
  const z = mix(START.z, PLANT.z, g);
  const a = k * Math.PI * 2 * 2.25 + Math.PI * 0.5;
  const s = Math.sin(a);
  const go = v(PLANT.x - START.x, 0, PLANT.z - START.z).normalize();
  const side = v(-go.z, 0, go.x);
  const hop = Math.abs(Math.cos(a)) * 0.07;
  const at = (f: number, r: number, y: number) =>
    v(x + go.x * f + side.x * r, y, z + go.z * f + side.z * r);
  return {
    pelvis: at(0, 0, 0.9 + hop),
    neck: at(0.17, 0, 1.42 + hop),
    head: at(0.24, 0, 1.68 + hop),
    handL: at(0.1 + s * 0.36, -0.3, 1.12 + s * 0.12),
    handR: at(0.1 - s * 0.36, 0.3, 1.12 - s * 0.12),
    footL: at(-s * 0.46, -0.1, 0.07 + Math.max(0, Math.cos(a)) * 0.3),
    footR: at(s * 0.46, 0.1, 0.07 + Math.max(0, -Math.cos(a)) * 0.3),
    face: go,
  };
}

/** The kick: -1 the leg is back, 0 on the ball, 1 followed through. */
function striking(k: number): Pose {
  const { x, z } = PLANT;
  const f = k < 0 ? mix(0, 0.62, -k) : 0;
  const t = Math.max(0, k);
  return {
    pelvis: v(x + 0.02, 0.9 + t * 0.03, z - t * 0.1),
    neck: v(x - 0.1 - t * 0.02, 1.42, z + 0.05 + t * 0.07),
    head: v(x - 0.1, 1.68, z - 0.04 + t * 0.04),
    handL: v(x - 0.66, 1.4 - t * 0.1, z - 0.2 + t * 0.35),
    handR: v(x + 0.44, 1.1 + f * 0.3, z + 0.35 - f * 0.4 - t * 0.5),
    footL: v(x - 0.02, 0.06, z),
    footR: v(mix(0.02, -0.1, t), 0.12 + f * 0.75 + t * 0.95, SPOT_Z + 0.14 + f * 1.05 - t * 0.85),
    face: v(0.18, 0, -1).normalize(),
  };
}

/** The shooter `ms` after the kick (negative: before it). */
export function shooterAt(
  ms: number,
  shot: Shot | null,
  power: number,
  now: number,
  eager: number,
): Pose {
  if (ms <= -PEN.runMs) return shooterStand(now, eager);
  if (ms < 0) {
    const k = 1 + ms / PEN.runMs;
    const run = blend(shooterStand(now, 0), running(k), ease(k * 6));
    // The last step: the leg goes back, and through the ball.
    if (k < 0.74) return run;
    const q = (k - 0.74) / 0.26;
    return blend(run, striking(q < 0.6 ? -1 : -1 + (q - 0.6) / 0.4), ease(q * 2.2));
  }
  const through = striking(Math.min(1, ms / 170));
  const A = arriveMs(power);
  const stand: Pose = {
    ...sorry(PLANT.x, PLANT.z - 0.15, -1, now),
    handL: v(PLANT.x - 0.4, 1.05, PLANT.z - 0.4),
    handR: v(PLANT.x + 0.4, 1.05, PLANT.z - 0.4),
  };
  const watch = blend(through, stand, ease((ms - 330) / 420));
  if (!shot || ms < A + 130) return watch;
  const k = ease((ms - A - 130) / 320);
  return blend(
    watch,
    shot.result === 'goal'
      ? party(now, PLANT.x, PLANT.z - 0.15, -1)
      : sorry(PLANT.x, PLANT.z - 0.15, -1, now),
    k,
  );
}
