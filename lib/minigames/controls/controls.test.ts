import { describe, expect, it } from 'vitest';
import {
  aimOf,
  knobOffset,
  SOCCER_STICK,
  stickMove,
  stickStart,
  STICK_RADIUS_PX,
} from './joystick';
import { packInput, unpackInput } from '../net/rtc';

describe('joystick', () => {
  it('starts where the thumb lands, at rest', () => {
    const s = stickStart(100, 200);
    expect(s).toMatchObject({ bx: 100, by: 200, x: 0, y: 0 });
  });
  it('ignores the dead zone and reaches 1 at the radius', () => {
    const s = stickStart(0, 0);
    expect(stickMove(s, 8, 0).x).toBe(0);
    expect(stickMove(s, STICK_RADIUS_PX, 0).x).toBeCloseTo(1);
    const half = stickMove(s, STICK_RADIUS_PX * 0.575, 0).x;
    expect(half).toBeCloseTo(0.5, 2);
  });
  it('soccer: a short move is already full speed, and never more than 1', () => {
    const s = stickStart(0, 0);
    expect(stickMove(s, SOCCER_STICK.radius * 0.7, 0, SOCCER_STICK).x).toBeCloseTo(1);
    const d = stickMove(s, 40, 40, SOCCER_STICK);
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
    expect(stickMove(s, 4, 0, SOCCER_STICK).x).toBe(0);
  });
  it('drags the base along when pulled past the radius', () => {
    let s = stickStart(0, 0);
    s = stickMove(s, 200, 0);
    expect(s.bx).toBeCloseTo(200 - STICK_RADIUS_PX);
    expect(s.x).toBeCloseTo(1);
    // Coming back a little moves the stick at once (no dead travel back to the old base).
    s = stickMove(s, 170, 0);
    expect(s.x).toBeLessThan(0.6);
    expect(knobOffset(stickMove(stickStart(0, 0), 0, 500)).y).toBe(STICK_RADIUS_PX);
  });
  it('a tap on fire does not aim; a drag does', () => {
    expect(aimOf(0, 0, 5, 5).aiming).toBe(false);
    const a = aimOf(0, 0, 0, -50);
    expect(a.aiming).toBe(true);
    expect(a.ay).toBeCloseTo(-1);
  });
});

describe('link packing', () => {
  it('round-trips a joystick message', () => {
    const raw = JSON.parse(
      packInput({ seq: 12, x: 0.5, y: -0.25, b: 1, ax: 0.8, ay: -0.6, f: 3, u: 1 }),
    );
    expect(unpackInput(raw)).toEqual({
      type: 'input',
      seq: 12,
      x: 0.5,
      y: -0.25,
      b: 1,
      ax: 0.8,
      ay: -0.6,
      f: 3,
      u: 1,
    });
    expect(unpackInput(['x'])).toBeNull();
  });
});
