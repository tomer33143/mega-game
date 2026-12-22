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
  constructor(n: number, seed = 1) {
    this.rng = seededRng(seed);
    this.s = mod.start({ playerIds: ids(n), now: T0, rng: this.rng, finalGame: false });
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
    expect(this.s.stage).toBe('answers');
    this.step();
    for (let i = 0; i < this.s.playerIds.length; i++)
      this.act(i % 2 ? HOST_ID : this.s.order[i], { type: 'next', index: i });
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
      if (!(t.view.reveal && t.view.reveal.step >= 2)) expect(pub).not.toContain(t.s.pair.main);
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
    t.step();
    for (let i = 0; i < 8; i++) t.act(HOST_ID, { type: 'next', index: i });
    check();
    for (const id of t.s.playerIds) t.act(id, { type: 'vote', target: id === 'p1' ? 'p2' : 'p1' });
    const steps: unknown[] = [];
    while (t.s.stage === 'reveal') {
      const r = t.view.reveal!;
      if (r.step < 3) check();
      steps.push([r.step, r.out !== null, r.main !== null, r.other !== null, r.impostor !== null]);
      t.step();
    }
    expect(steps).toEqual([
      [0, false, false, false, false],
      [1, true, false, false, false],
      [2, true, true, false, false],
      [3, true, true, true, true],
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
    t.step();
    // Explaining is talking, not tapping: a sleeping phone gets longer before it is passed.
    while (t.s.order[t.s.index] !== 'p4') t.act(HOST_ID, { type: 'next', index: t.s.index });
    const at = t.s.index;
    t.now += 10_000;
    t.step();
    expect(t.s.index).toBe(at);
    t.now += 25_000;
    t.step();
    expect(t.s.index).toBe(at + 1);
  });
  it('a double tap on "next" moves one player only', () => {
    const t = new Table(4);
    t.step();
    t.s.playerIds.forEach((id, i) => t.act(id, { type: 'answer', value: t.value(i) }));
    t.step();
    t.act(HOST_ID, { type: 'next', index: 0 });
    expect(code(() => t.act(HOST_ID, { type: 'next', index: 0 }))).toBe('STALE');
    const other = t.s.order[3];
    expect(code(() => t.act(other, { type: 'next', index: 1 }))).toBe('NOT_YOUR_TURN');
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
