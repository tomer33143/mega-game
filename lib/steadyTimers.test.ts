import { describe, expect, it, vi } from 'vitest';
import { SteadyTimers } from './steadyTimers';

/** A browser whose own timers fire only when told (`fire`). */
const make = () => {
  let now = 0;
  let last = 0;
  const own = new Map<number, () => void>();
  const add = (fn: () => void) => {
    own.set(++last, fn);
    return last;
  };
  const drop = (id?: number) => void own.delete(id!);
  const t = new SteadyTimers(
    { setTimeout: add, clearTimeout: drop, setInterval: add, clearInterval: drop },
    () => now,
  );
  return { t, own, at: (ms: number) => void (now = ms) };
};

describe('timers of a hidden TV', () => {
  it('runs a timeout that is due, once, though the browser holds it back', () => {
    const { t, own, at } = make();
    const fn = vi.fn();
    t.setTimeout(fn, 100, 'a');
    at(99);
    t.knock();
    expect(fn).not.toHaveBeenCalled();
    at(101);
    t.knock();
    t.knock();
    expect(fn.mock.calls).toEqual([['a']]);
    expect(own.size).toBe(0);
  });

  it('keeps the pace of an interval, and the late one of the browser adds nothing', () => {
    const { t, own, at } = make();
    const fn = vi.fn();
    const id = t.setInterval(fn, 100);
    for (let ms = 25; ms <= 1000; ms += 25) {
      at(ms);
      t.knock();
    }
    expect(fn).toHaveBeenCalledTimes(10);
    own.get(id)!();
    expect(fn).toHaveBeenCalledTimes(10);
    t.clear(id);
    at(3000);
    t.knock();
    expect(fn).toHaveBeenCalledTimes(10);
  });

  it('works as usual in a window that is seen, and respects a clear in the middle', () => {
    const { t, own, at } = make();
    const seen: string[] = [];
    const a = t.setTimeout(() => seen.push('a'), 10);
    own.get(a)!();
    t.setTimeout(() => t.clear(c), 20);
    const c = t.setTimeout(() => seen.push('c'), 30);
    at(50);
    t.knock();
    expect(seen).toEqual(['a']);
  });
});
