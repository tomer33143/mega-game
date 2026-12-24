import type { Stick, StickFeel } from './joystick';

/**
 * The race's wheel, pure. It says where to go, not how much: any pull past the small dead
 * middle is a full answer, so only the direction counts. The long radius keeps the angle
 * steady under a trembling thumb.
 */
export const RACE_WHEEL: StickFeel = { radius: 50, dead: 0.26, full: 0.27 };

/** The direction of the pull, one long; null while the thumb is still in the middle. */
export function wheelAim(s: Stick): { x: number; y: number } | null {
  const d = Math.hypot(s.x, s.y);
  return d > 0 ? { x: s.x / d, y: s.y / d } : null;
}

export type Pad = 'gas' | 'brake' | 'boost';

/**
 * Which pedal a thumb is on, by where it is in the right half (0..1 each way): the boost
 * above, the brake on the left, the gas on the right. There are no gaps between them, so a
 * thumb that is a little off still presses the nearest. `now` keeps a thumb that rests on
 * a border from flickering between two.
 */
export function padAt(x: number, y: number, now: Pad | null = null): Pad {
  const edge = (at: number, stay: boolean) => at + (stay ? 0.04 : -0.04) * (now ? 1 : 0);
  if (y < edge(0.42, now === 'boost')) return 'boost';
  return x < edge(0.42, now === 'brake') ? 'brake' : 'gas';
}
