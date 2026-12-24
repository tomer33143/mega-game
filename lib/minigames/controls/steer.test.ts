import { describe, expect, it } from 'vitest';
import { RACE_STEER_PX } from '@/lib/economy/config';
import { steerOf } from './steer';

describe('the steering strip', () => {
  it('is still in the middle, smooth outward and full at the end', () => {
    expect(steerOf(0)).toBe(0);
    expect(steerOf(RACE_STEER_PX * 0.05)).toBe(0);
    expect(steerOf(RACE_STEER_PX * 0.07)).toBeGreaterThan(0);
    expect(steerOf(RACE_STEER_PX * 0.07)).toBeLessThan(0.03);
    expect(steerOf(RACE_STEER_PX)).toBe(1);
    expect(steerOf(-RACE_STEER_PX * 3)).toBe(-1);
    expect(steerOf(-40)).toBeCloseTo(-steerOf(40));
  });
});
