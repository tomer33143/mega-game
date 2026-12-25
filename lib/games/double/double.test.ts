import { describe, expect, it } from 'vitest';
import {
  DOUBLE_COUNT_SECONDS,
  DOUBLE_DECKS,
  DOUBLE_LOCK_SECONDS,
  DOUBLE_WINDOW_MS,
} from '@/lib/economy/config';
import { seededRng } from '@/lib/random';
import { SYMBOLS } from '../memory/bank';
import { HOST_ID } from '../roles/stage';
import { cardSymbols, deckSize, inkOf, layout, plane, shared } from './deck';
import { doubleModule as mod, type DoubleState } from './module';

const T0 = 1_700_000_000_000;
const ctx = (now: number) => ({ now, rng: seededRng(now % 997), isConnected: () => true });
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};

function started(ids = ['a', 'b', 'c'], deck: 'full' | 'short' = 'short'): DoubleState {
  let s = mod.start({ playerIds: ids, now: T0, rng: seededRng(4), finalGame: false });
  s = mod.onAction(s, HOST_ID, { type: 'deck', deck }, ctx(T0));
  return mod.onTick(s, ctx(T0 + DOUBLE_COUNT_SECONDS * 1000));
}
const right = (s: DoubleState, id: string) =>
  shared(DOUBLE_DECKS[s.deck].order, s.symbols, s.hands[id], s.center!);
const wrong = (s: DoubleState, id: string) =>
  cardSymbols(DOUBLE_DECKS[s.deck].order, s.symbols, s.hands[id]).find((x) => x !== right(s, id))!;
const tap = (s: DoubleState, id: string, symbol: string, at: number, t: number | null = at) =>
  mod.onAction(s, id, { type: 'tap', round: s.round, symbol, t }, ctx(at));
/** `id` takes the card, and the game moves on to whatever comes next. */
function take(s: DoubleState, id: string): DoubleState {
  const at = s.openAt + 2000;
  let st = tap(s, id, right(s, id), at);
  st = mod.onTick(st, ctx(st.windowEndsAt!));
  return mod.onTick(st, ctx(st.stageEndsAt));
}

describe('the deck', () => {
  it.each([5, 7])('order %i: every two cards share exactly one symbol', (q) => {
    const cards = plane(q);
    expect(cards).toHaveLength(deckSize(q));
    expect(new Set(cards.flat()).size).toBe(deckSize(q));
    for (const c of cards) expect(new Set(c).size).toBe(q + 1);
    for (let a = 0; a < cards.length; a++)
      for (let b = a + 1; b < cards.length; b++)
        expect(cards[a].filter((x) => cards[b].includes(x))).toHaveLength(1);
  });
  it.each([5, 7])('order %i: symbols never overlap, stay on the card, and fit a finger', (q) => {
    for (let c = 0; c < deckSize(q); c++) {
      const spots = layout(q, c);
      for (const [i, a] of spots.entries()) {
        expect(Math.hypot(a.x, a.y) + a.r).toBeLessThanOrEqual(0.96);
        // On a card of 340 pixels: at least 58 across.
        expect(a.r * 340).toBeGreaterThan(58);
        for (const b of spots.slice(i + 1))
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r);
      }
      expect(
        Math.max(...spots.map((s) => s.r)) / Math.min(...spots.map((s) => s.r)),
      ).toBeGreaterThan(1.3);
    }
  });
  it('every symbol has its ink', () => {
    for (const s of SYMBOLS.symbols) expect(inkOf(s.id), s.id).toMatch(/^#/);
  });
  it('no two symbols that look alike in one game', () => {
    for (let seed = 1; seed < 40; seed++) {
      let s = mod.start({ playerIds: ['a', 'b'], now: T0, rng: seededRng(seed), finalGame: false });
      s = mod.onAction(
        s,
        HOST_ID,
        { type: 'deck', deck: 'full' },
        { ...ctx(T0), rng: seededRng(seed) },
      );
      expect(new Set(s.symbols).size).toBe(57);
      for (const [x, y] of SYMBOLS.conflicts)
        expect(s.symbols.includes(x) && s.symbols.includes(y)).toBe(false);
    }
  });
});

describe('a card', () => {
  it('the right symbol takes the middle card, and it becomes mine', () => {
    const s = started();
    const center = s.center!;
    const st = take(s, 'b');
    expect(st.scores).toEqual({ a: 0, b: 1, c: 0 });
    expect(st.hands.b).toBe(center);
    expect(st.hands.a).toBe(s.hands.a);
    expect(st.stage).toBe('play');
    expect(st.round).toBe(2);
    expect(st.center).not.toBe(center);
  });
  it('the earliest touch wins, not the fastest network', () => {
    let s = started();
    const t = s.openAt + 3000;
    s = tap(s, 'a', right(s, 'a'), t + 40, t);
    s = tap(s, 'b', right(s, 'b'), t + 190, t - 60);
    expect(mod.onTick(s, ctx(t + 200)).stage).toBe('play');
    s = mod.onTick(s, ctx(t + 40 + DOUBLE_WINDOW_MS));
    expect(s.last).toMatchObject({ by: 'b' });
    // After the window it is too late, and that costs nothing.
    expect(code(() => tap(s, 'c', right(s, 'c'), t + 300))).toBe('TOO_LATE');
    expect(s.locked).toEqual({});
  });
  it('an odd claim counts as now', () => {
    let s = started();
    const t = s.openAt + 5000;
    s = tap(s, 'a', right(s, 'a'), t, t - 60);
    s = tap(s, 'b', right(s, 'b'), t + 50, t - 4000);
    expect(mod.onTick(s, ctx(t + DOUBLE_WINDOW_MS)).last!.by).toBe('a');
  });
  it('a wrong symbol locks for 5 seconds, also over the next card', () => {
    let s = started();
    const t = s.openAt + 1000;
    s = tap(s, 'a', wrong(s, 'a'), t);
    expect(mod.privateView(s, 'a', t)!.lockedUntil).toBe(t + DOUBLE_LOCK_SECONDS * 1000);
    expect(code(() => tap(s, 'a', right(s, 'a'), t + 100))).toBe('LOCKED');
    s = take(s, 'b');
    expect(s.round).toBe(2);
    expect(code(() => tap(s, 'a', right(s, 'a'), t + 4900))).toBe('LOCKED');
    expect(code(() => tap(s, 'a', right(s, 'a'), t + 5000))).toBeNull();
  });
  it('a touch meant for the last card is never a mistake', () => {
    const s = started();
    const old = wrong(s, 'a');
    const st = take(s, 'b');
    expect(
      code(() =>
        mod.onAction(
          st,
          'a',
          { type: 'tap', round: 1, symbol: old, t: null },
          ctx(st.openAt + 900),
        ),
      ),
    ).toBe('TOO_LATE');
    // Even when the phone already knows the new number.
    expect(code(() => tap(st, 'a', wrong(st, 'a'), st.openAt + 200))).toBe('TOO_SOON');
    expect(st.locked).toEqual({});
  });
  it('nobody finds it for a minute: another card, no points', () => {
    let s = started();
    s = mod.onTick(s, ctx(s.stageEndsAt));
    expect(s.last!.by).toBeNull();
    s = mod.onTick(s, ctx(s.stageEndsAt));
    expect(s.stage).toBe('play');
    expect(Object.values(s.scores)).toEqual([0, 0, 0]);
  });
});

describe('the game', () => {
  it('goes on until the deck is over; the most cards win', () => {
    let s = started(['a', 'b']);
    let n = 0;
    while (s.stage === 'play') s = take(s, n++ % 3 ? 'a' : 'b');
    expect(n).toBe(29);
    expect(s.stage).toBe('over');
    expect(mod.outcome(s)).toMatchObject({ share: 1, prizePerPlayer: 100 });
  });
  it('a tie: one more card, only between the tied', () => {
    let s = started(['a', 'b', 'c']);
    let n = 0;
    while (s.stage === 'play') s = take(s, n++ % 2 ? 'a' : 'b');
    expect(n).toBe(28);
    expect(s).toMatchObject({ stage: 'count', tiebreak: ['a', 'b'], center: null });
    s = mod.onTick(s, ctx(s.stageEndsAt));
    expect(Object.values(s.hands)).not.toContain(s.center);
    expect(code(() => tap(s, 'c', right(s, 'c'), s.openAt + 900))).toBe('NOT_PLAYING');
    s = take(s, 'a');
    expect(s.stage).toBe('over');
    expect(s.scores).toEqual({ a: 15, b: 14, c: 0 });
  });
  it('the middle card is told to nobody before it opens', () => {
    const s = mod.onAction(
      mod.start({ playerIds: ['a', 'b'], now: T0, rng: seededRng(4), finalGame: false }),
      HOST_ID,
      { type: 'deck', deck: 'full' },
      ctx(T0),
    );
    const v = mod.publicView(s, T0);
    expect(v.center).toBeNull();
    expect(v.left).toBe(55);
    expect(JSON.stringify(v)).not.toContain('pile');
  });
  it('leaving: at once between cards, else after this one, with a part of the prize', () => {
    const s = started();
    let st = mod.requestStop!(take(s, 'a'), T0);
    expect(st.stage).toBe('play');
    st = take(st, 'b');
    expect(st.stage).toBe('over');
    expect((mod.outcome(st) as { share: number }).share).toBeCloseTo(2 / 28);
  });
});
