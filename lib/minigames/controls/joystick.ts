/**
 * Stage 11: the floating joystick of the mini games, as pure functions (the phone's
 * touch handlers call them; `controls.test.ts` checks them).
 *
 * The stick appears where the thumb lands (anywhere in the left half). Pulling past
 * the radius drags the base along behind the thumb, so the stick never "sticks" at
 * the edge and the thumb never has to come back. Inside 15% of the radius it is 0
 * (a resting thumb does not walk); past that the output grows from 0 to 1.
 */

export const STICK_RADIUS_PX = 60;
export const STICK_DEAD_ZONE = 0.15;

export interface Stick {
  /** The base (where the thumb landed, dragged along when pulled far). */
  bx: number;
  by: number;
  /** The thumb. */
  tx: number;
  ty: number;
  /** Output, each −1..1, magnitude ≤ 1, already through the dead zone. */
  x: number;
  y: number;
}

export function stickStart(x: number, y: number): Stick {
  return { bx: x, by: y, tx: x, ty: y, x: 0, y: 0 };
}

export function stickMove(
  s: Stick,
  x: number,
  y: number,
  radius = STICK_RADIUS_PX,
  dead = STICK_DEAD_ZONE,
): Stick {
  let bx = s.bx;
  let by = s.by;
  let dx = x - bx;
  let dy = y - by;
  const d = Math.hypot(dx, dy);
  if (d > radius) {
    // Drag the base along: it stays exactly one radius behind the thumb.
    bx += dx * (1 - radius / d);
    by += dy * (1 - radius / d);
    dx = x - bx;
    dy = y - by;
  }
  const mag = Math.min(1, Math.hypot(dx, dy) / radius);
  if (mag <= dead) return { bx, by, tx: x, ty: y, x: 0, y: 0 };
  const out = (mag - dead) / (1 - dead);
  const k = out / (mag * radius);
  return { bx, by, tx: x, ty: y, x: dx * k, y: dy * k };
}

/** The thumb's position drawn on screen: never farther than the radius from the base. */
export function knobOffset(s: Stick, radius = STICK_RADIUS_PX): { x: number; y: number } {
  const dx = s.tx - s.bx;
  const dy = s.ty - s.by;
  const d = Math.hypot(dx, dy);
  if (d <= radius) return { x: dx, y: dy };
  return { x: (dx * radius) / d, y: (dy * radius) / d };
}

/**
 * The fire button's aim (shooter): a drag from the button aims, release fires. A tap
 * (less than a third of the radius) fires where the character faces.
 */
export function aimOf(
  startX: number,
  startY: number,
  x: number,
  y: number,
  radius = STICK_RADIUS_PX,
): { ax: number; ay: number; aiming: boolean } {
  const dx = x - startX;
  const dy = y - startY;
  const d = Math.hypot(dx, dy);
  if (d < radius / 3) return { ax: 0, ay: 0, aiming: false };
  return { ax: dx / d, ay: dy / d, aiming: true };
}
