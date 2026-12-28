import { describe, expect, it } from 'vitest';
import { seeded } from '@/lib/evening/simulate';
import { setImpostorUsed } from '../impostor/bank';
import { HOST_ID } from '../roles/stage';
import { drawQuestion, MOST_ME_QUESTIONS, validateMostMe } from './bank';
import { cleanMostMe, makeOptions, mostMeModule as mod, type MostMeState } from './module';

const awake = { asleep: new Set<string>() };
const ctx = (now: number, seed = 1) => ({
  now,
  rng: seeded(seed),
  isConnected: (id: string) => !awake.asleep.has(id),
});
const subject = (s: MostMeState) => s.order[s.turn % s.order.length];
const others = (s: MostMeState) => s.playerIds.filter((id) => id !== subject(s));
const host = (s: MostMeState, type: string, now = 0) =>
  mod.onAction(s, HOST_ID, { type, turn: s.turn, stage: s.stage }, ctx(now));
const say = (s: MostMeState, id: string, text: string, now = 0) =>
  mod.onAction(s, id, { type: 'answer', turn: s.turn, text }, ctx(now));
const begin = (n = 4, rounds = 1) => {
  awake.asleep.clear();
  const playerIds = Array.from({ length: n }, (_, i) => `p${i}`);
  const s = mod.start({ playerIds, now: 0, rng: seeded(3), finalGame: false });
  return host(mod.onAction(s, HOST_ID, { type: 'rounds', rounds }, ctx(0)), 'next');
};
/** Runs the clock until the stage changes. */
const until = (s: MostMeState, stage: string, from = 0) => {
  let now = from;
  for (let i = 0; i < 60 && s.stage !== stage; i++) {
    now = Math.max(now, mod.nextDeadline(s) ?? now + 1000);
    s = mod.onTick(s, ctx(now));
  }
  expect(s.stage).toBe(stage);
  return s;
};
const toPick = (s: MostMeState) =>
  until(
    others(s).reduce((x, id) => say(x, id, `תשובה של ${id}`), s),
    'pick',
  );
const choose = (s: MostMeState, n: number, now = 0) =>
  mod.onAction(s, subject(s), { type: 'pick', turn: s.turn, n }, ctx(now));

describe('the bank', () => {
  it('is big, clean, and wide', () => {
    expect(validateMostMe(MOST_ME_QUESTIONS)).toEqual([]);
    expect(MOST_ME_QUESTIONS.length).toBeGreaterThanOrEqual(450);
    const sizes = new Map<string, number>();
    for (const q of MOST_ME_QUESTIONS) sizes.set(q.topic, (sizes.get(q.topic) ?? 0) + 1);
    expect(sizes.size).toBeGreaterThanOrEqual(15);
    expect(Math.min(...sizes.values())).toBeGreaterThanOrEqual(20);
  });

  it('does not repeat a question in an evening, nor a topic in a row', () => {
    let used: string[] = [];
    setImpostorUsed({ load: () => used, save: (x) => void (used = x) });
    const rng = seeded(9);
    let last: string | null = null;
    const seen = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const q = drawQuestion(last, rng);
      expect(q.topic).not.toBe(last);
      expect(seen.has(q.id)).toBe(false);
      seen.add(q.id);
      last = q.topic;
    }
    setImpostorUsed(null);
  });
});

describe('answers', () => {
  it('are trimmed and limited', () => {
    expect(cleanMostMe('  פיצה   קרה ')).toBe('פיצה קרה');
    expect(cleanMostMe('   ')).toBeNull();
    expect(cleanMostMe('א'.repeat(61))).toBeNull();
    expect(cleanMostMe(5)).toBeNull();
    expect(cleanMostMe('😂')).toBe('😂');
  });

  it('the same answer is one option, with a number each', () => {
    const o = makeOptions({ a: 'פיצה!', b: 'פיצה', c: 'סושי', d: '😂', e: '🔥' }, seeded(1));
    expect(o.map((x) => x.n)).toEqual([1, 2, 3, 4]);
    expect(o.find((x) => x.by.length === 2)?.by.sort()).toEqual(['a', 'b']);
  });
});

describe('a turn', () => {
  it('goes write → one by one → pick → names, and the picked writer gets a point', () => {
    let s = begin();
    expect(() => say(s, subject(s), 'אני')).toThrow();
    const [a, b, c] = others(s);
    s = say(s, a, 'אחת');
    s = say(s, a, 'אחת מתוקנת');
    s = say(s, b, 'שתיים');
    expect(s.stage).toBe('write');
    s = say(s, c, 'שלוש');
    expect(s.stage).toBe('show');
    expect(mod.publicView(s, 0).options).toHaveLength(0);
    s = mod.onTick(s, ctx(mod.nextDeadline(s)!));
    expect(mod.publicView(s, 0).options).toHaveLength(1);
    expect(() => choose(s, 1)).toThrow();
    s = until(s, 'pick');
    expect(() => mod.onAction(s, a, { type: 'pick', turn: 0, n: 1 }, ctx(0))).toThrow();
    expect(() => choose(s, 9)).toThrow();
    const mine = s.options.find((o) => o.by.includes(a))!;
    expect(mine.text).toBe('אחת מתוקנת');
    s = choose(s, mine.n);
    expect(mod.publicView(s, 0)).toMatchObject({ picked: mine.n, scores: { [a]: 0 } });
    s = mod.onTick(s, ctx(mod.nextDeadline(s)!));
    const v = mod.publicView(s, 0);
    expect(v.scores).toMatchObject({ [a]: 1, [b]: 0, [c]: 0 });
    expect(v.options.find((o) => o.n === mine.n)?.by).toEqual([a]);
  });

  it('nobody can tell who wrote what before the pick', () => {
    let s = begin();
    const writers = others(s);
    const check = (x: MostMeState) => {
      const v = mod.publicView(x, 0);
      expect(v.options.every((o) => o.by === null)).toBe(true);
      const about = JSON.stringify(mod.privateView(x, subject(x), 0));
      for (const id of writers) if (x.answers[id]) expect(about).not.toContain(x.answers[id]);
    };
    for (const id of writers) {
      s = say(s, id, `תשובה ${id.replace('p', '')}`);
      check(s);
      if (s.stage === 'write') expect(JSON.stringify(mod.publicView(s, 0))).not.toContain('תשובה');
    }
    s = until(s, 'pick');
    check(s);
    check(choose(s, 2));
  });

  it('everyone gets one question per round, and then it ends', () => {
    let s = begin(4, 3);
    const about: string[] = [];
    let now = 0;
    while (s.stage !== 'over') {
      about.push(subject(s));
      s = choose(toPick(s), 1, now);
      while (s.stage === 'reveal') {
        now = mod.nextDeadline(s)!;
        s = mod.onTick(s, ctx(now));
      }
    }
    expect(about).toHaveLength(12);
    for (const id of s.playerIds) expect(about.filter((x) => x === id)).toHaveLength(3);
    const o = mod.outcome(s);
    expect(o.kind === 'prize' && o.share).toBe(1);
    expect(Object.values(s.scores).reduce((x, y) => x + y)).toBe(12);
  });
});

describe('phones that are asleep, and people who leave', () => {
  it('does not wait for a sleeping writer', () => {
    let s = begin();
    const [a, b, c] = others(s);
    awake.asleep.add(c);
    s = say(say(s, a, 'אחת'), b, 'שתיים');
    expect(s.stage).toBe('show');
  });

  it('one answer only: waits a little and goes on', () => {
    let s = begin(3);
    const [a, b] = others(s);
    awake.asleep.add(b);
    s = mod.onTick(say(s, a, 'אחת'), ctx(1000));
    expect(s.stage).toBe('write');
    expect(mod.onTick(s, ctx(22_000)).stage).toBe('show');
  });

  it('a sleeping subject is skipped, and is not asked next time', () => {
    let s = toPick(begin(4, 2));
    const gone = subject(s);
    awake.asleep.add(gone);
    s = mod.onTick(s, ctx(100_000));
    expect(s.stage).toBe('pick');
    s = mod.onTick(s, ctx(121_000));
    expect(s.stage).toBe('skip');
    for (let i = 0; i < 3; i++) {
      s = until(s, 'write', 121_000);
      expect(subject(s)).not.toBe(gone);
      s = choose(toPick(s), 1, 121_000);
    }
    s = until(s, 'write', 121_000);
    expect(subject(s)).not.toBe(gone);
  });

  it('the subject leaves: next one. A writer leaves: the numbers stay', () => {
    const s = toPick(begin(5));
    const next = mod.leave!(s, subject(s), ctx(0));
    expect(next.stage).toBe('write');
    expect(subject(next)).not.toBe(subject(s));
    const writer = s.options[1].by[0];
    const left = mod.leave!(s, writer, ctx(0));
    expect(left.options.map((o) => o.n)).toEqual([1, 3, 4]);
    expect(choose(left, 4).picked).toBe(4);
    expect(() => choose(left, 2)).toThrow();
  });
});

describe('the host', () => {
  it('goes on without the slow ones, swaps a question, skips; old presses do nothing', () => {
    const s = begin();
    expect(() => host(s, 'next')).toThrow();
    expect(host(s, 'swap').question!.id).not.toBe(s.question!.id);
    expect(host(s, 'skip').stage).toBe('skip');
    const one = say(s, others(s)[0], 'אחת');
    expect(() => host(one, 'swap')).toThrow();
    expect(host(one, 'next').stage).toBe('show');
    expect(() =>
      mod.onAction(one, HOST_ID, { type: 'next', turn: 0, stage: 'setup' }, ctx(0)),
    ).toThrow();
  });
});
