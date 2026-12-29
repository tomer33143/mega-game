import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import { diff, patch, StateIn, StateOut, type Stamped } from './delta';

const json = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('what changed in a state', () => {
  it('gives back exactly the new one, whatever the two are', () => {
    const rng = seededRng(7);
    const n = (k: number) => Math.floor(rng() * k);
    const make = (deep: number): unknown => {
      const kind = n(deep > 0 ? 7 : 4);
      if (kind === 0) return n(4);
      if (kind === 1) return ['א', '', 'x'][n(3)];
      if (kind === 2) return null;
      if (kind === 3) return n(2) === 0;
      if (kind < 6)
        return Object.fromEntries(
          Array.from({ length: n(5) }, () => [`k${n(5)}`, make(deep - 1)] as const),
        );
      return Array.from({ length: n(5) }, () => make(deep - 1));
    };
    for (let i = 0; i < 4000; i++) {
      const a = make(4);
      const b = make(4);
      const before = JSON.stringify(a);
      expect(patch(a, json(diff(a, b)))).toEqual(b);
      expect(JSON.stringify(a)).toBe(before);
      expect(diff(a, json(a))).toBeNull();
    }
  });
});

describe('states on a line', () => {
  const state = (at: number, over: object = {}) => ({
    type: 'EVENING_STATE',
    at,
    state: { long: 'x'.repeat(400), score: { a: 1, b: 2 }, list: [1, 2, 3], ...over },
  });
  const read = (into: StateIn, text: string): Stamped | null => {
    const m = JSON.parse(text) as unknown[];
    if (m[0] === 'S') return into.change(m);
    into.full(m[1] as Stamped);
    return m[1] as Stamped;
  };

  it('is whole once, and then only what is new', () => {
    const out = new StateOut();
    const phone = new StateIn();
    const one = out.pack(state(1));
    one.sent();
    expect(read(phone, one.text)).toEqual(state(1));
    const two = out.pack(state(2, { score: { a: 5, b: 2 } }));
    two.sent();
    expect(two.text.length).toBeLessThan(100);
    expect(read(phone, two.text)).toEqual(state(2, { score: { a: 5, b: 2 } }));
  });

  it('survives a quick copy that is lost, late, or first', () => {
    const rng = seededRng(3);
    for (let round = 0; round < 200; round++) {
      const out = new StateOut();
      const phone = new StateIn();
      const sure: string[] = [];
      let quick: string[] = [];
      let seen = 0;
      const hear = (text: string) => {
        const m = read(phone, text);
        if (!m) return;
        expect(m).toEqual(state(m.at!, { list: Array(m.at! % 5).fill(m.at) }));
        seen = Math.max(seen, m.at!);
      };
      for (let at = 1; at <= 12; at++) {
        const p = out.pack(state(at, { list: Array(at % 5).fill(at) }));
        p.sent();
        sure.push(p.text);
        if (rng() < 0.7) quick.push(p.text);
        if (rng() < 0.5) {
          quick.sort(() => rng() - 0.5).forEach(hear);
          quick = [];
        }
        if (rng() < 0.5) sure.splice(0, 1 + Math.floor(rng() * 3)).forEach(hear);
      }
      sure.forEach(hear);
      quick.forEach(hear);
      expect(seen).toBe(12);
    }
  });

  it('is whole again after the TV was told that something is missing, or did not leave', () => {
    const out = new StateOut();
    out.pack(state(1));
    expect(out.pack(state(2)).text.startsWith('["s"')).toBe(true);
    const two = out.pack(state(2));
    two.sent();
    expect(out.pack(state(3)).text.startsWith('["S"')).toBe(true);
    out.forget();
    expect(out.pack(state(3)).text.startsWith('["s"')).toBe(true);
  });

  it('keeps what it sent, though the state goes on changing under it', () => {
    const out = new StateOut();
    const phone = new StateIn();
    const live = state(1);
    const one = out.pack(live);
    one.sent();
    read(phone, one.text);
    live.state.score.a = 9;
    const two = out.pack({ ...live, at: 2 });
    expect(read(phone, two.text)).toEqual({ ...live, at: 2 });
  });
});
