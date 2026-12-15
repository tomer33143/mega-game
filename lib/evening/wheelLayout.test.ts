import { describe, expect, it } from 'vitest';
import { BANKRUPT_WHEEL_PRIZES } from '@/lib/economy';
import {
  buildWheelSegments,
  segmentAtPointer,
  wheelEase,
  wheelTargetRotation,
} from './wheelLayout';

const chances = BANKRUPT_WHEEL_PRIZES.map((p) => p.chance);

describe('bankrupt wheel layout', () => {
  it('slice areas match the real odds exactly and cover the circle', () => {
    const segs = buildWheelSegments(chances);
    const total = segs.reduce((a, s) => a + s.size, 0);
    expect(total).toBeCloseTo(360, 6);
    chances.forEach((c, i) => {
      const area = segs.filter((s) => s.prizeIndex === i).reduce((a, s) => a + s.size, 0);
      expect(area / 360).toBeCloseTo(c, 6);
    });
    // the 2% jackpot is a single thin slice; "nothing" is split up
    expect(segs.filter((s) => s.prizeIndex === 5)).toHaveLength(1);
    expect(segs.filter((s) => s.prizeIndex === 0).length).toBeGreaterThan(3);
  });

  it('spreads equal prizes apart', () => {
    const segs = buildWheelSegments(chances);
    let sameNeighbours = 0;
    segs.forEach((s, i) => {
      if (segs[(i + 1) % segs.length].prizeIndex === s.prizeIndex) sameNeighbours++;
    });
    expect(sameNeighbours).toBeLessThanOrEqual(1);
  });

  it('always lands on the drawn prize, for any seed and pull strength', () => {
    const segs = buildWheelSegments(chances);
    for (let prize = 0; prize < chances.length; prize++) {
      for (let n = 0; n < 50; n++) {
        const power = (n % 11) / 10;
        const rot = wheelTargetRotation(segs, prize, `p${n}:g${prize}`, power);
        expect(segs[segmentAtPointer(segs, rot)].prizeIndex).toBe(prize);
        expect(rot).toBeGreaterThanOrEqual(5 * 360);
        expect(rot).toBeLessThan(10 * 360);
      }
    }
  });

  it('a harder pull spins more turns, and TV/phone agree on the same seed', () => {
    const segs = buildWheelSegments(chances);
    const soft = wheelTargetRotation(segs, 2, 'same', 0);
    const hard = wheelTargetRotation(segs, 2, 'same', 1);
    expect(hard - soft).toBe(4 * 360);
    expect(wheelTargetRotation(segs, 2, 'same', 0.3)).toBe(
      wheelTargetRotation(segs, 2, 'same', 0.3),
    );
  });

  it('easing starts at 0, ends at 1 and keeps moving forward', () => {
    expect(wheelEase(0)).toBe(0);
    expect(wheelEase(1)).toBe(1);
    let prev = -1;
    for (let t = 0; t <= 1; t += 0.05) {
      expect(wheelEase(t)).toBeGreaterThan(prev);
      prev = wheelEase(t);
    }
  });
});
