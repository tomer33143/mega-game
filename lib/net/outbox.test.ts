import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GIVE_UP_MS, Inbox, NewestOnly, Outbox, Stamper } from './outbox';

describe('outbox: every tap arrives, once', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('sends again until the TV answers, then stops', () => {
    const sent: string[] = [];
    const results: unknown[] = [];
    const box = new Outbox((m) => sent.push(String(m.n)), 'x');
    const n = box.push({ type: 'A' }, { onResult: (r) => results.push(r) });
    vi.advanceTimersByTime(1000);
    // At once, then after 60, 150, 350 and 800 ms.
    expect(sent).toEqual([n, n, n, n, n]);
    box.ack(n, { ok: true });
    vi.advanceTimersByTime(20_000);
    expect(sent).toHaveLength(5);
    expect(results).toEqual([{ ok: true }]);
  });

  it('gives up after a while and says so', () => {
    const results: unknown[] = [];
    const box = new Outbox(() => undefined);
    box.push({}, { onResult: (r) => results.push(r) });
    vi.advanceTimersByTime(GIVE_UP_MS + 10);
    expect(results).toEqual([{ ok: false, code: 'NO_ANSWER' }]);
    expect(box.size).toBe(0);
  });

  it('a newer message with the same key replaces the old one', () => {
    const sent: unknown[] = [];
    const box = new Outbox((m) => sent.push(m.to));
    box.push({ to: 1 }, { key: 'move' });
    box.push({ to: 2 }, { key: 'move' });
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([1, 2, 2]);
  });

  it('knows what still waits, in the order it was pressed', () => {
    const box = new Outbox(() => undefined);
    const a = box.push({ k: 'a' });
    box.push({ k: 'b' });
    box.push({ k: 'c' });
    box.ack(a, { ok: true });
    expect(box.waiting().map((m) => m.k)).toEqual(['b', 'c']);
    box.clear();
  });

  it('a lossy line still delivers each tap exactly once', () => {
    const inbox = new Inbox();
    let handled = 0;
    let i = 0;
    const box: Outbox = new Outbox((m) => {
      i += 1;
      if (i % 3 !== 0) return; // two of three are lost
      const n = String(m.n);
      const known = inbox.answered('p', n);
      if (!known) {
        handled += 1;
        inbox.note('p', n, { ok: true });
      }
      // The answer to the first arrival is lost too.
      if (known) box.ack(n, known);
    });
    for (let k = 0; k < 5; k++) {
      box.push({ k });
      vi.advanceTimersByTime(6000);
    }
    expect(handled).toBe(5);
  });
});

describe('stamps', () => {
  it('always grow, and the phone keeps the newest', () => {
    const s = new Stamper();
    const a = s.next(1000);
    const b = s.next(1000);
    expect(b).toBeGreaterThan(a);
    const keep = new NewestOnly();
    expect(keep.take('S', b)).toBe(true);
    expect(keep.take('S', a)).toBe(false);
    expect(keep.take('S', b)).toBe(false);
    expect(keep.take('other', a)).toBe(true);
    // Another TV, whose clock is far behind.
    expect(keep.take('S', b - 60_000)).toBe(true);
  });
});
