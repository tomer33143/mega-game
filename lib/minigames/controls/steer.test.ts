import { describe, expect, it } from 'vitest';
import { stickMove, stickStart } from './joystick';
import { padAt, RACE_WHEEL, wheelAim } from './steer';

describe('the race wheel', () => {
  it('points where the thumb went, always in full, and nowhere before it moved', () => {
    expect(wheelAim(stickStart(100, 100))).toBeNull();
    expect(wheelAim(stickMove(stickStart(100, 100), 108, 100, RACE_WHEEL))).toBeNull();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const far of [16, 40, 90]) {
        const s = stickStart(200, 200);
        const at = [200 + Math.cos(a) * far, 200 + Math.sin(a) * far] as const;
        const v = wheelAim(stickMove(s, ...at, RACE_WHEEL))!;
        expect(v.x).toBeCloseTo(Math.cos(a), 5);
        expect(v.y).toBeCloseTo(Math.sin(a), 5);
      }
    }
  });
});

describe('the pedals', () => {
  it('gas on the right, brake on the left, boost above, and no gap between them', () => {
    expect(padAt(0.8, 0.8)).toBe('gas');
    expect(padAt(0.15, 0.8)).toBe('brake');
    expect(padAt(0.5, 0.15)).toBe('boost');
    for (let x = 0; x <= 1; x += 0.05)
      for (let y = 0; y <= 1; y += 0.05) expect(padAt(x, y)).toMatch(/gas|brake|boost/);
  });
  it('a thumb on a border does not flicker', () => {
    expect(padAt(0.42, 0.8, 'gas')).toBe('gas');
    expect(padAt(0.42, 0.8, 'brake')).toBe('brake');
    expect(padAt(0.8, 0.42, 'gas')).toBe('gas');
    expect(padAt(0.8, 0.42, 'boost')).toBe('boost');
  });
});
