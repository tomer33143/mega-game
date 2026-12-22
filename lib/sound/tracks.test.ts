import { describe, expect, it } from 'vitest';
import { STEPS, TRACKS } from './tracks';

const tokens = (s: string) => s.trim().split(/\s+/);

describe('the songs', () => {
  for (const [name, t] of Object.entries(TRACKS))
    it(name, () => {
      for (const k of ['comp', 'kick', 'snare', 'hat'] as const)
        expect(t[k], k).toMatch(new RegExp(`^[xo.]{${STEPS}}$`));
      if (t.arp) expect(t.arp).toMatch(new RegExp(`^[0-9.]{${STEPS}}$`));
      expect(tokens(t.bass)).toHaveLength(STEPS);
      expect(tokens(t.bass)[0], 'the bass opens the bar').toBe('0');
      if (t.lead) expect(t.lead).toHaveLength(t.bars.length);
      for (const row of t.lead ?? []) {
        expect(tokens(row)).toHaveLength(STEPS);
        for (const x of tokens(row)) if (x !== '.') expect(Number(x)).toBeGreaterThan(59);
      }
      for (const b of t.bars) {
        expect(b.bass).toBeGreaterThan(26);
        expect(b.bass).toBeLessThan(48);
        for (const n of b.chord) expect(n).toBeGreaterThan(46);
      }
      expect(t.tempo).toBeGreaterThan(60);
      expect(t.tempo).toBeLessThan(150);
    });

  it('a tune does not rub against its chord on the strong beats', () => {
    // A half step above a chord note (other than a passing step) sounds like a mistake.
    for (const [name, t] of Object.entries(TRACKS))
      t.lead?.forEach((row, i) => {
        const n = tokens(row)[0];
        if (n === '.') return;
        const pc = Number(n) % 12;
        const chord = t.bars[i].chord.map((c) => c % 12);
        const clash = !chord.includes(pc) && chord.some((c) => (c + 1) % 12 === pc);
        expect(clash, `${name} bar ${i + 1}`).toBe(false);
      });
  });
});
