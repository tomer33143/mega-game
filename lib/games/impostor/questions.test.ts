import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import { HOST_ID } from '../roles/stage';
import { cleanAnswer, impostorQuestionsModule as mod, QuestionsState } from './questions';

const T0 = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

class Table {
  now = T0;
  s: QuestionsState;
  rng;
  asleep = new Set<string>();
  constructor(n: number, seed = 1, rounds = 1) {
    this.rng = seededRng(seed);
    this.s = mod.start({ playerIds: ids(n), now: T0, rng: this.rng, finalGame: false });
    this.act(HOST_ID, { type: 'deal', rounds });
  }
  get ctx() {
    return { now: this.now, rng: this.rng, isConnected: (id: string) => !this.asleep.has(id) };
  }
  act(id: string, action: unknown) {
    this.s = mod.onAction(this.s, id, action, this.ctx);
  }
  step() {
    const at = mod.nextDeadline(this.s);
    if (at) this.now = Math.max(this.now, at);
    this.s = mod.onTick(this.s, this.ctx);
  }
  value(i: number) {
    return { number: String(i + 1), scale: String(i + 1), person: `p${i + 1}`, text: `תשובה ${i}` }[
      this.s.pair.answerKind
    ];
  }
  toVote() {
    this.step();
    this.s.playerIds.forEach((id, i) => this.act(id, { type: 'answer', value: this.value(i) }));
    expect(this.s.stage).toBe('talk');
    this.step();
    expect(this.s.stage).toBe('voting');
  }
  get view() {
    return mod.publicView(this.s, this.now);
  }
}
const code = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};

describe('the odd one out is never told', () => {
  it('no view says it before the last step of the reveal', () => {
    const t = new Table(8, 6);
    const check = () => {
      const pub = JSON.stringify(t.view);
      expect(pub).not.toContain(t.s.pair.impostor);
      // Everyone's question comes up with the answers, not a moment before.
      if (t.s.stage === 'countdown' || t.s.stage === 'answering')
        expect(pub).not.toContain(t.s.pair.main);
      else expect(t.view.main).toBe(t.s.pair.main);
      expect(t.view.winner).toBeNull();
      const shapes = new Set<string>();
      for (const id of t.s.playerIds) {
        const v = mod.privateView(t.s, id, t.now)!;
        const text = JSON.stringify(v);
        expect(text).not.toMatch(/impostor|QIMP/i);
        shapes.add(Object.keys(v).join());
        if (t.s.stage !== 'countdown')
          expect(v.question).toBe(id === t.s.impostor ? t.s.pair.impostor : t.s.pair.main);
      }
      expect(shapes.size).toBe(1);
    };
    check();
    t.step();
    check();
    // Only how many answered, not what.
    t.act('p1', { type: 'answer', value: t.value(0) });
    expect(t.view.answered).toEqual(['p1']);
    expect(t.view.answers).toBeNull();
    for (let i = 1; i < 8; i++) t.act(`p${i + 1}`, { type: 'answer', value: t.value(i) });
    check();
    expect(t.view.stage).toBe('talk');
    t.act(HOST_ID, { type: 'next' });
    check();
    for (const id of t.s.playerIds) t.act(id, { type: 'vote', target: id === 'p1' ? 'p2' : 'p1' });
    const steps: unknown[] = [];
    while (t.s.stage === 'reveal') {
      const r = t.view.reveal!;
      if (r.step < 2) check();
      steps.push([r.step, r.out !== null, r.other !== null, r.impostor !== null]);
      t.step();
    }
    expect(steps).toEqual([
      [0, false, false, false],
      [1, true, false, false],
      [2, true, true, true],
    ]);
  });
});

describe('the round', () => {
  it('answers fit the kind of question', () => {
    expect(cleanAnswer('number', '0042', [])).toBe('42');
    expect(cleanAnswer('number', 'הרבה', [])).toBeNull();
    expect(cleanAnswer('scale', 10, [])).toBe('10');
    expect(cleanAnswer('scale', '11', [])).toBeNull();
    expect(cleanAnswer('person', 'p2', ['p2'])).toBe('p2');
    expect(cleanAnswer('person', 'p9', ['p2'])).toBeNull();
    expect(cleanAnswer('text', '  אמון   מלא ', [])).toBe('אמון מלא');
    expect(cleanAnswer('text', 'א'.repeat(41), [])).toBeNull();
  });
  it('sleeping phones are not waited for, but keep an empty card', () => {
    const t = new Table(4, 2);
    t.step();
    t.act('p1', { type: 'answer', value: t.value(0) });
    t.act('p2', { type: 'answer', value: t.value(1) });
    t.act('p3', { type: 'answer', value: t.value(2) });
    expect(t.s.stage).toBe('answering');
    t.asleep.add('p4');
    t.step();
    expect(t.view.answers!.p4).toBeNull();
  });
  it('no one explains in turn: everyone talks for 30 seconds and the vote opens', () => {
    const t = new Table(4);
    t.step();
    t.s.playerIds.forEach((id, i) => t.act(id, { type: 'answer', value: t.value(i) }));
    const at = t.now;
    expect(t.s.stage).toBe('talk');
    expect(code(() => t.act('p1', { type: 'next' }))).toBe('BAD_ACTION');
    t.step();
    expect(t.now - at).toBe(30_000);
    expect(t.s.stage).toBe('voting');
    // A double tap on the button does nothing more.
    expect(code(() => t.act(HOST_ID, { type: 'next' }))).toBe('BAD_ACTION');
  });
  it('a backup from the old explaining stage goes on to the talk', () => {
    const t = new Table(4);
    t.step();
    t.s = { ...t.s, stage: 'explain' as never, endsAt: null, rounds: undefined, match: undefined };
    t.s = mod.onTick(t.s, t.ctx);
    expect(t.s.stage).toBe('talk');
    expect(t.view.match).toMatchObject({ no: 1, of: 1 });
  });
});

describe('up to five rounds', () => {
  const vote = (t: Table, catchIt: boolean) => {
    const imp = t.s.impostor;
    const [a, b] = t.s.playerIds.filter((id) => id !== imp);
    const target = catchIt ? imp : a;
    for (const id of t.s.playerIds) t.act(id, { type: 'vote', target: id === target ? b : target });
    while (t.s.stage === 'reveal') t.step();
    return imp;
  };
  it('the host picks 1 to 5', () => {
    const s = mod.start({ playerIds: ids(4), now: T0, rng: seededRng(1), finalGame: false });
    const ctx = { now: T0, rng: seededRng(1), isConnected: () => true };
    const deal = (rounds: unknown) => () => mod.onAction(s, HOST_ID, { type: 'deal', rounds }, ctx);
    for (const bad of [0, 6, 1.5, '2']) expect(code(deal(bad))).toBe('BAD_COUNT');
    expect(code(deal(5))).toBeNull();
  });
  it('a new question every round, and one prize shared between the rounds', () => {
    const t = new Table(5, 21, 3);
    const seen = new Set<string>();
    const won: Record<string, number> = {};
    for (let i = 0; i < 3; i++) {
      expect(t.view.match.no).toBe(i + 1);
      seen.add(t.s.pair.main);
      t.toVote();
      const imp = vote(t, i !== 1);
      for (const id of t.s.playerIds) if ((id === imp) === (i === 1)) won[id] = (won[id] ?? 0) + 1;
      expect(t.s.stage).toBe('over');
      if (i < 2) t.act(HOST_ID, { type: 'next' });
    }
    expect(seen.size).toBe(3);
    t.step();
    expect(t.s.done).toBe(true);
    const o = mod.outcome(t.s);
    if (o.kind !== 'prize') throw new Error('prize');
    for (const id of t.s.playerIds) expect(o.scores[id]).toBe(won[id] ?? 0);
    const paid = Object.values(o.amounts!).reduce((a, b) => a + b, 0);
    // Two rounds in full and one at a quarter, of a prize of 1,000 (rounding aside).
    expect(paid).toBeGreaterThan(740);
    expect(paid).toBeLessThanOrEqual(750);
  });
  it('leaving in the middle pays the rounds that were played', () => {
    const t = new Table(5, 22, 4);
    t.toVote();
    vote(t, true);
    t.step();
    expect(t.s.stage).toBe('countdown');
    t.s = mod.requestStop!(t.s, t.now) as QuestionsState;
    expect(t.s.done).toBe(true);
    const o = mod.outcome(t.s);
    if (o.kind !== 'prize') throw new Error('prize');
    expect(Object.values(o.amounts!).reduce((a, b) => a + b, 0)).toBe(248);
  });
});

describe('scripts', () => {
  const end = (t: Table) => {
    while (!t.s.done) t.step();
    const o = mod.outcome(t.s);
    if (o.kind !== 'prize') throw new Error('prize');
    return o;
  };
  it('the odd one out is caught: the citizens win it all', () => {
    const t = new Table(5, 11);
    t.toVote();
    const imp = t.s.impostor;
    const other = t.s.playerIds.find((id) => id !== imp)!;
    for (const id of t.s.playerIds) t.act(id, { type: 'vote', target: id === imp ? other : imp });
    const o = end(t);
    expect(o.share).toBe(1);
    expect(o.scores[imp]).toBe(0);
    expect(o.scores[other]).toBe(1);
  });
  it('someone else is out: the odd one out wins a quarter', () => {
    const t = new Table(5, 12);
    t.toVote();
    const [a, b] = t.s.playerIds.filter((id) => id !== t.s.impostor);
    for (const id of t.s.playerIds) t.act(id, { type: 'vote', target: id === a ? b : a });
    const o = end(t);
    expect(o.share).toBe(0.25);
    expect(o.scores[t.s.impostor]).toBe(1);
  });
  it('tied twice: the one vote is wasted and the odd one out wins', () => {
    const t = new Table(4, 13);
    t.toVote();
    const tie: Record<string, string> = { p1: 'p2', p2: 'p1', p3: 'p1', p4: 'p2' };
    for (const [id, target] of Object.entries(tie)) t.act(id, { type: 'vote', target });
    expect(t.s.stage).toBe('runoff');
    for (const [id, target] of Object.entries(tie)) t.act(id, { type: 'vote', target });
    expect(t.s.closed!.out).toBeNull();
    expect(end(t).scores[t.s.impostor]).toBe(1);
  });
});
