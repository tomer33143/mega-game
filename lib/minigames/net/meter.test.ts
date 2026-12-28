import { describe, expect, it } from 'vitest';
import { MINI_PING_MS } from '@/lib/economy/config';
import { LinkMeter } from './rtc';

/** Pings for `ms`; `way` gives how long each took, or null for a lost one. */
function after(ms: number, way: (i: number) => number | null, rtt = 20) {
  const m = new LinkMeter();
  for (let i = 0; i * MINI_PING_MS < ms; i++) {
    const w = way(i);
    // The TV's clock is far from the phone's.
    if (w !== null) m.hear(5_000_000 + i * MINI_PING_MS, i * MINI_PING_MS + w, rtt);
  }
  return m;
}

describe('weak wifi', () => {
  it('a good line is good, also with a lost ping now and then', () => {
    expect(after(8000, () => 5).weak(8000)).toBe(false);
    expect(after(8000, (i) => (i % 9 === 4 ? null : 5 + (i % 3) * 20)).weak(8000)).toBe(false);
  });
  it('many lost, many late, silence or a slow round trip are weak', () => {
    expect(after(9000, (i) => (i % 2 ? null : 5)).weak(9000)).toBe(true);
    expect(after(9000, (i) => (i % 2 ? 500 : 5)).weak(9000)).toBe(true);
    expect(after(6000, () => 5).weak(7300)).toBe(true);
    expect(after(8000, () => 5, 400).weak(8000)).toBe(true);
  });
  it('nothing is said about a line that was just opened, or never was', () => {
    expect(after(900, () => 5).weak(900)).toBe(false);
    expect(new LinkMeter().weak(99999)).toBe(false);
  });
});
