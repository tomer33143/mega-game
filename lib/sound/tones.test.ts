import { describe, expect, it } from 'vitest';
import {
  GAME_TRANSITIONS,
  ROUND_TICK,
  SAMPLE_RATE,
  arpeggio,
  renderSamples,
  specLength,
  wavBytes,
} from './tones';

/** Biggest jump between neighbouring samples: a phase jump shows up as a spike. */
function maxStep(x: Float32Array): number {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
  return m;
}

describe('tones (stage 5.5)', () => {
  it('a note change does not jump (running phase, own envelope per note)', () => {
    const x = renderSamples(arpeggio([392, 523.25, 659.25, 987.77], 0.45, 0.22));
    // A 1 kHz sine at 0.22 moves at most ~0.031 per sample at 44.1 kHz; allow room.
    expect(maxStep(x)).toBeLessThan(0.06);
  });

  it('runs at 44,100 Hz and starts and ends in silence', () => {
    const bytes = wavBytes(renderSamples(ROUND_TICK));
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
    const x = renderSamples(ROUND_TICK);
    expect(Math.abs(x[0])).toBeLessThan(0.01);
    expect(Math.abs(x[x.length - 1])).toBeLessThan(0.01);
  });

  it('between games ~0.7 s, between rounds ~0.2 s', () => {
    for (const v of Object.values(GAME_TRANSITIONS)) {
      expect(specLength(v.spec)).toBeGreaterThan(0.6);
      expect(specLength(v.spec)).toBeLessThan(0.85);
    }
    expect(specLength(ROUND_TICK)).toBeLessThan(0.25);
  });

  it('never clips', () => {
    for (const v of Object.values(GAME_TRANSITIONS)) {
      const x = renderSamples(v.spec);
      expect(Math.max(...Array.from(x).map(Math.abs))).toBeLessThanOrEqual(1);
    }
  });
});
