import { describe, expect, it } from 'vitest';
import {
  BOT_CUPS_RIGHT,
  CUPS_LAST_CHANGE_SECONDS,
  CUPS_PICK_SECONDS,
  CUPS_ROUNDS,
  CUPS_TIRED,
} from '@/lib/economy/config';
import { liteMiniView } from '@/lib/protocol/minigames';
import { CUP_COUNT } from '@/lib/protocol/cups';
import { seededRng } from '@/lib/random';
import { ballAt, cupsModule as M, type CupsState } from './module';
import { drawMoves, follow, shuffleMs } from './moves';

const T0 = 1_700_000_000_000;
const ids = ['a', 'b', 'c'];
const ctx = (now: number, off: string[] = []) => ({
  now,
  rng: seededRng(now % 997),
  isConnected: (id: string) => !off.includes(id),
});
const start = (seed = 5) =>
  M.start({ playerIds: ids, now: T0, rng: seededRng(seed), finalGame: false });
const next = (s: CupsState) => M.onTick(s, ctx(s.stageEndsAt));
const until = (s: CupsState, stage: CupsState['stage']) => {
  let st = s;
  for (let i = 0; i < 40 && st.stage !== stage; i++) st = next(st);
  return st;
};
const pick = (s: CupsState, id: string, cup: number, now = s.stageStartedAt + 500) =>
  M.onAction(s, id, { type: 'pick', round: s.round, cup }, ctx(now));

describe('the shuffle', () => {
  it('every round is faster, has more moves and is worth more', () => {
    for (let i = 1; i < CUPS_ROUNDS.length; i++) {
      expect(CUPS_ROUNDS[i].ms).toBeLessThan(CUPS_ROUNDS[i - 1].ms);
      expect(CUPS_ROUNDS[i].moves).toBeGreaterThan(CUPS_ROUNDS[i - 1].moves);
      expect(CUPS_ROUNDS[i].points).toBeGreaterThan(CUPS_ROUNDS[i - 1].points);
    }
    expect(CUPS_ROUNDS).toHaveLength(5);
  });
  it('every round also lasts longer than the one before it', () => {
    const longest = CUPS_ROUNDS.map((_, i) =>
      [1, 2, 3, 4, 5, 6].map((seed) => shuffleMs(drawMoves(i + 1, 2, seededRng(seed)))),
    );
    for (let i = 1; i < longest.length; i++)
      expect(Math.min(...longest[i])).toBeGreaterThan(Math.max(...longest[i - 1]));
  });
  it('is always a real shuffle: one cup per place, one move at a time, never taken back', () => {
    const ends = new Set<number>();
    for (let seed = 1; seed <= 300; seed++) {
      const round = 1 + (seed % 5);
      const from = seed % CUP_COUNT;
      const moves = drawMoves(round, from, seededRng(seed));
      expect(moves).toHaveLength(CUPS_ROUNDS[round - 1].moves);
      let idle = 0;
      let ball = from;
      moves.forEach((m, i) => {
        const a = m.map.map((x) => x[0]).sort();
        const b = m.map.map((x) => x[1]).sort();
        expect(a).toEqual(b);
        expect(new Set(a).size).toBe(a.length);
        if (i) {
          const p = moves[i - 1];
          expect(m.at).toBeGreaterThanOrEqual(p.at + p.ms);
          // The two together never put every cup back where it was.
          expect([0, 1, 2, 3, 4].every((x) => follow(x, [p, m]) === x)).toBe(false);
        }
        const to = follow(ball, [m]);
        idle = to === ball ? idle + 1 : 0;
        expect(idle).toBeLessThanOrEqual(CUPS_TIRED);
        ball = to;
      });
      expect(ball).toBe(follow(from, moves));
      ends.add(ball);
      // Quick enough to stay a show.
      expect(shuffleMs(moves)).toBeLessThan(16_000);
    }
    expect(ends.size).toBe(CUP_COUNT);
  });
});

describe('a round', () => {
  it('shows, shuffles, lets everyone choose, and pays who found it', () => {
    let s = start();
    expect(() => pick(s, 'a', 0)).toThrow();
    s = until(s, 'pick');
    const at = ballAt(s);
    s = pick(s, 'a', at);
    s = pick(s, 'b', (at + 1) % 5);
    // A change of mind counts.
    s = pick(s, 'b', at);
    s = pick(s, 'b', (at + 2) % 5);
    s = until(s, 'reveal');
    expect(s.scores).toEqual({ a: CUPS_ROUNDS[0].points, b: 0, c: 0 });
    expect(s.results!.find((r) => r.id === 'c')!.pick).toBeNull();
  });
  it('closes early once everybody awake chose, and never later than the clock', () => {
    const s = until(start(), 'pick');
    const now = s.stageStartedAt + 1000;
    const all = ids.reduce((st, id) => pick(st, id, 1, now), s);
    expect(all.stageEndsAt).toBe(now + CUPS_LAST_CHANGE_SECONDS * 1000);
    expect(s.stageEndsAt - s.stageStartedAt).toBe(CUPS_PICK_SECONDS * 1000);
    const two = pick(pick(s, 'a', 1, now), 'b', 1, now);
    expect(M.onTick(two, ctx(now + 50)).stageEndsAt).toBe(s.stageEndsAt);
    expect(M.onTick(two, ctx(now + 50, ['c'])).stageEndsAt).toBeLessThan(s.stageEndsAt);
  });
  it('five rounds, the last one with the golden ball', () => {
    let s = start(9);
    for (let r = 1; r <= 5; r++) {
      s = until(s, 'pick');
      expect(s.round).toBe(r);
      expect(M.publicView(s, T0).gold).toBe(r === 5);
      s = until(pick(s, 'a', ballAt(s)), 'reveal');
      s = next(s);
    }
    expect(s.stage).toBe('over');
    s = next(s);
    const o = M.outcome(s);
    expect(M.isDone(s)).toBe(true);
    expect(o).toMatchObject({ kind: 'prize', scores: { a: 160, b: 0, c: 0 }, share: 1 });
    expect(o.kind === 'prize' && o.stats!.a.gold).toBe(1);
  });
});

describe('secrets', () => {
  it('no phone is told where the ball is or what anyone chose before the reveal', () => {
    let s = start(3);
    for (const stage of ['show', 'shuffle', 'pick'] as const) {
      s = until(s, stage);
      if (stage === 'pick') s = pick(s, 'a', 2);
      const v = liteMiniView(M.publicView(s, T0));
      expect(v).not.toHaveProperty('world');
      expect(v.answer).toBeNull();
      expect(v.results).toBeNull();
      expect(JSON.stringify(v)).not.toMatch(/"(start|moves|picks)"/);
      expect(M.privateView(s, 'b', T0)).toEqual({ round: 1, pick: null });
    }
    expect(M.publicView(until(s, 'reveal'), T0).answer).toBe(ballAt(s));
  });
});

it('a better bot follows longer, and every bot gets lost more in later rounds', () => {
  const { easy, normal, shark } = BOT_CUPS_RIGHT;
  for (let i = 0; i < 5; i++) {
    expect(easy[i]).toBeLessThan(normal[i]);
    expect(normal[i]).toBeLessThan(shark[i]);
    if (i) for (const l of [easy, normal, shark]) expect(l[i]).toBeLessThan(l[i - 1]);
  }
});
