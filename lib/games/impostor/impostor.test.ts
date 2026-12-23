import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import { HOST_ID } from '../roles/stage';
import { drawUnused, setImpostorUsed, validateQuestions, validateWords } from './bank';
import { QUESTIONS, WORDS } from './bank';
import { impostorModule as mod, impostorOptions, ImpostorState } from './module';

const T0 = 1_700_000_000_000;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const awake = () => true;

/** A tiny driver: a clock that jumps to deadlines, and phones that send actions. */
class Table {
  now = T0;
  s: ImpostorState;
  rng;
  asleep = new Set<string>();
  constructor(n: number, impostors: number, seed = 1) {
    this.rng = seededRng(seed);
    this.s = mod.start({ playerIds: ids(n), now: T0, rng: this.rng, finalGame: false });
    if (this.s.stage === 'setup') this.act(HOST_ID, { type: 'deal', count: impostors });
  }
  get ctx() {
    return { now: this.now, rng: this.rng, isConnected: (id: string) => !this.asleep.has(id) };
  }
  act(id: string, action: unknown) {
    this.s = mod.onAction(this.s, id, action, this.ctx);
  }
  tick() {
    this.s = mod.onTick(this.s, this.ctx);
  }
  /** Lets time pass until the stage changes to one of these. */
  until(...stages: string[]) {
    for (let i = 0; i < 200 && !stages.includes(this.s.stage); i++) {
      const at = mod.nextDeadline(this.s);
      if (at) this.now = Math.max(this.now, at);
      this.tick();
    }
    expect(stages).toContain(this.s.stage);
  }
  /** Everyone says a word, up to the vote. */
  words() {
    this.until('turn');
    while (this.s.order[this.s.index]) {
      this.now += 2000;
      this.act(this.s.order[this.s.index], { type: 'word', word: `מילה${this.s.index}` });
    }
    this.until('voting');
  }
  /** Everyone still in votes `target`; the target votes `other`. */
  allVote(target: string, other = this.alive.find((id) => id !== target)!) {
    for (const id of this.alive)
      this.act(id, { type: 'vote', target: id === target ? other : target });
  }
  /** Votes by list, so ties can be scripted. */
  vote(ballots: Record<string, string>) {
    for (const [id, target] of Object.entries(ballots)) this.act(id, { type: 'vote', target });
  }
  get alive() {
    return this.s.playerIds.filter((id) => !this.s.out.includes(id));
  }
  get citizens() {
    return this.alive.filter((id) => !this.s.impostors.includes(id));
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

describe('the banks', () => {
  it('are valid', () => {
    expect(validateWords(WORDS)).toEqual([]);
    expect(validateQuestions(QUESTIONS)).toEqual([]);
    expect(WORDS.length).toBe(560);
    expect(QUESTIONS.length).toBe(266);
  });
  it('the check catches bad items', () => {
    const w = { id: 'a', word: 'קרחון', hint: 'קרח', topic: 'x' };
    expect(validateWords([w]).join()).toMatch(/contain each other/);
    expect(validateWords([w, w]).join()).toMatch(/twice/);
    const dog = { id: 'd', word: 'כלב', hint: 'חתול', topic: 'x' };
    const cat = { id: 'c', word: 'חתול', hint: 'שינה', topic: 'x' };
    expect(validateWords([dog, cat]).join()).toMatch(/same topic/);
    const q = { id: 'q', topic: 'x', answerKind: 'text' as const, main: 'מה?', impostor: 'מה?' };
    expect(validateQuestions([q]).join()).toMatch(/twice/);
  });
  it('do not repeat within an evening, and start over when all were used', () => {
    let used: string[] = [];
    setImpostorUsed({ load: () => used, save: (x) => void (used = x) });
    const items = WORDS.slice(0, 5);
    const rng = seededRng(3);
    const first = items.map(() => drawUnused(items, rng).id);
    expect(new Set(first).size).toBe(5);
    used.push('QIMP-other');
    drawUnused(items, rng);
    expect(used).toHaveLength(2);
    expect(used).toContain('QIMP-other');
    setImpostorUsed(null);
  });
});

describe('no role leaks (8 players, 2 impostors)', () => {
  const forbiddenPublic = (t: Table) => {
    const text = JSON.stringify(t.view);
    expect(text).not.toContain(t.s.word);
    expect(text).not.toContain(t.s.hint);
    expect(text).not.toContain('impostors":[');
  };
  it('each phone gets only its own card, at every stage', () => {
    const t = new Table(8, 2, 5);
    const check = () => {
      forbiddenPublic(t);
      expect(t.view.left).toBeNull();
      for (const id of t.s.playerIds) {
        const text = JSON.stringify(mod.privateView(t.s, id, t.now));
        if (!t.s.dealt) {
          expect(text).toBe('{"card":null,"myVote":null}');
          continue;
        }
        const imp = t.s.impostors.includes(id);
        expect(text.includes(t.s.word)).toBe(!imp);
        expect(text.includes(t.s.hint)).toBe(imp);
        expect(text.includes('impostor')).toBe(imp);
        for (const other of t.s.playerIds) expect(text).not.toContain(`"${other}"`);
        expect(Object.keys(mod.privateView(t.s, id, t.now)!)).toEqual(['card', 'myVote']);
      }
    };
    expect(t.s.impostors).toHaveLength(2);
    check();
    t.until('turn');
    check();
    t.words();
    check();
  });
  it('a watcher gets nothing', () => {
    const t = new Table(8, 2);
    expect(mod.privateView(t.s, 'zz', t.now)).toBeNull();
  });
  it('how many are left is told only after the card turned over', () => {
    const t = new Table(10, 3, 9);
    t.words();
    t.allVote(t.s.impostors[0]);
    expect(t.s.stage).toBe('reveal');
    const seen: Array<[number, boolean | null, number | null]> = [];
    while (t.s.stage === 'reveal') {
      const v = t.view;
      seen.push([v.reveal!.step, v.reveal!.wasImpostor, v.left]);
      forbiddenPublic(t);
      t.now = mod.nextDeadline(t.s)!;
      t.tick();
    }
    expect(seen).toEqual([
      [0, null, null],
      [1, null, null],
      [2, true, 2],
    ]);
  });
  it('during a vote the TV knows who voted, never for whom', () => {
    const t = new Table(5, 1);
    t.words();
    t.act('p1', { type: 'vote', target: 'p3' });
    expect(t.view.vote).toEqual({
      candidates: ids(5),
      voters: ids(5),
      voted: ['p1'],
      runoff: false,
    });
    expect(JSON.stringify(mod.privateView(t.s, 'p2', t.now))).not.toContain('p3');
  });
});

describe('the deal and the order', () => {
  it('the number of impostors is capped by the number of players', () => {
    expect([4, 6, 7, 9, 10, 12].map((n) => impostorOptions(n).length)).toEqual([1, 1, 2, 2, 3, 3]);
    const rng = seededRng(1);
    const s = mod.start({ playerIds: ids(8), now: T0, rng, finalGame: false });
    const deal = (count: unknown) => () =>
      mod.onAction(s, HOST_ID, { type: 'deal', count }, { now: T0, rng, isConnected: awake });
    expect(code(deal(3))).toBe('BAD_COUNT');
    expect(code(deal(0))).toBe('BAD_COUNT');
    expect(code(deal(2))).toBeNull();
  });
  it('10,000 deals: everyone equally often, and a citizen always opens round 1', () => {
    const rng = seededRng(77);
    const n = 10_000;
    const counts: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      let s = mod.start({ playerIds: ids(5), now: T0, rng, finalGame: false });
      s = mod.onAction(
        s,
        HOST_ID,
        { type: 'deal', count: 1, rounds: 1 },
        { now: T0, rng, isConnected: awake },
      );
      counts[s.impostors[0]] = (counts[s.impostors[0]] ?? 0) + 1;
      s = mod.onTick(s, { now: T0 + 5000, rng, isConnected: awake });
      s = mod.onTick(s, { now: T0 + 60_000, rng, isConnected: awake });
      expect(s.stage).toBe('turn');
      expect(s.impostors).not.toContain(s.order[0]);
    }
    for (const id of ids(5)) expect(Math.abs(counts[id] / n - 0.2)).toBeLessThan(0.015);
  });
});

describe('words', () => {
  it('one word, not your own secret, only in your turn', () => {
    const t = new Table(5, 1, 4);
    t.until('turn');
    const me = t.s.order[0]; // a citizen
    const say = (id: string, word: string) => code(() => t.act(id, { type: 'word', word }));
    expect(say(t.s.order[1], 'שלום')).toBe('NOT_YOUR_TURN');
    expect(say(me, 'שתי מילים')).toBe('BAD_WORD');
    expect(say(me, '')).toBe('BAD_WORD');
    expect(say(me, 'א'.repeat(21))).toBe('BAD_WORD');
    expect(say(me, t.s.word.replace(/\s/g, ''))).toBe('OWN_SECRET');
    expect(say(me, 'שלום')).toBeNull();
    while (t.s.order[t.s.index] !== t.s.impostors[0]) say(t.s.order[t.s.index], 'שלום'); // the same word again is allowed
    expect(say(t.s.impostors[0], t.s.hint.replace(/\s/g, ''))).toBe('OWN_SECRET');
  });
  it('time runs out: nothing was said; a sleeping phone is not waited for', () => {
    const t = new Table(4, 1);
    t.until('turn');
    const [a, b] = t.s.order;
    const start = t.now;
    t.now = t.s.endsAt!;
    t.tick();
    expect(t.now - start).toBe(45_000);
    expect(t.s.said[a]).toEqual([null]);
    // The next timer starts only after the last word was shown.
    expect(t.s.turnAt).toBeGreaterThan(t.now);
    expect(t.s.endsAt! - t.s.turnAt).toBe(45_000);
    t.asleep.add(b);
    t.now = t.s.turnAt + 3000;
    t.tick();
    expect(t.s.said[b]).toEqual([null]);
    expect(t.s.index).toBe(2);
  });
});

describe('the vote', () => {
  it('a simple majority throws the right one out', () => {
    const t = new Table(5, 1);
    t.words();
    t.vote({ p1: 'p2', p2: 'p3', p3: 'p2', p4: 'p2', p5: 'p1' });
    expect(t.s.closed!.out).toBe('p2');
  });
  it('no self vote, no strangers', () => {
    const t = new Table(5, 1);
    t.words();
    expect(code(() => t.act('p1', { type: 'vote', target: 'p1' }))).toBe('SELF_VOTE');
    expect(code(() => t.act('p1', { type: 'vote', target: 'zz' }))).toBe('BAD_TARGET');
    expect(code(() => t.act('zz', { type: 'vote', target: 'p1' }))).toBe('NOT_PLAYING');
  });
  it('two tied → a runoff between the two; they must vote for each other', () => {
    const t = new Table(4, 1);
    t.words();
    t.vote({ p1: 'p2', p2: 'p1', p3: 'p1', p4: 'p2' });
    expect(t.s.stage).toBe('runoff');
    expect(t.s.vote!.candidates).toEqual(['p1', 'p2']);
    expect(t.s.vote!.voters).toHaveLength(4);
    expect(code(() => t.act('p1', { type: 'vote', target: 'p1' }))).toBe('SELF_VOTE');
    expect(code(() => t.act('p3', { type: 'vote', target: 'p4' }))).toBe('BAD_TARGET');
  });
  it('three tied → a runoff with three', () => {
    const t = new Table(6, 1);
    t.words();
    t.vote({ p1: 'p2', p2: 'p3', p3: 'p1', p4: 'p1', p5: 'p2', p6: 'p3' });
    expect(t.s.vote!.candidates).toEqual(['p1', 'p2', 'p3']);
  });
  it('a sleeping phone is not counted and does not hold the vote', () => {
    const t = new Table(5, 1);
    t.words();
    t.vote({ p1: 'p2', p2: 'p1', p3: 'p2', p4: 'p2' });
    expect(t.s.stage).toBe('voting');
    t.asleep.add('p5');
    t.tick();
    expect(t.s.stage).toBe('reveal');
  });
  it('one lone vote never decides', () => {
    const t = new Table(4, 1);
    t.words();
    ['p2', 'p3', 'p4'].forEach((id) => t.asleep.add(id));
    t.act('p1', { type: 'vote', target: 'p2' });
    t.tick();
    expect(t.s.stage).toBe('voting');
  });
});

/** The scripts that stand in for the bots' smoke test. */
describe('scripts, from the deal to a legal end', () => {
  const finish = (t: Table) => {
    t.until('over');
    const result = t.view.result!;
    t.now = t.s.endsAt!;
    t.tick();
    expect(mod.isDone(t.s)).toBe(true);
    return { result, outcome: mod.outcome(t.s) };
  };
  it('citizens win: both impostors out, one after the other', () => {
    const t = new Table(8, 2, 21);
    t.words();
    const [a, b] = t.s.impostors;
    t.allVote(a);
    t.until('turn');
    expect(t.view.left).toBe(1);
    expect(t.s.round).toBe(2);
    // Out: no turn, no vote.
    expect(t.s.order).not.toContain(a);
    expect(t.s.order).toHaveLength(7);
    t.words();
    expect(code(() => t.act(a, { type: 'vote', target: b }))).toBe('NOT_A_VOTER');
    t.allVote(b);
    const { result, outcome } = finish(t);
    expect(result).toMatchObject({ winner: 'citizens', word: t.s.word, hint: t.s.hint });
    expect(outcome).toMatchObject({ kind: 'prize', prizePerPlayer: 200, share: 1 });
    if (outcome.kind !== 'prize') return;
    expect(outcome.scores[a] + outcome.scores[b]).toBe(0);
    expect(Object.values(outcome.scores).filter(Boolean)).toHaveLength(6);
    expect(outcome.stats![a]).toMatchObject({ impostor: 1, survived: 0 });
    expect(outcome.stats![t.citizens[0]]).toMatchObject({ caughtImpostor: 2, impostor: 0 });
  });
  it('impostors win at once when a citizen is out, even after one of three was caught', () => {
    const t = new Table(10, 3, 22);
    t.words();
    const [a, b] = t.s.impostors;
    t.allVote(a);
    t.words();
    // One citizen saw it right, and no one listened.
    const [victim, wise] = t.citizens;
    for (const id of t.alive)
      t.act(id, { type: 'vote', target: id === victim || id === wise ? b : victim });
    const { result, outcome } = finish(t);
    expect(result.winner).toBe('impostors');
    expect(outcome).toMatchObject({ share: 0.4 });
    if (outcome.kind !== 'prize') return;
    // The whole side is paid, the caught one too.
    expect(t.s.impostors.map((id) => outcome.scores[id])).toEqual([1, 1, 1]);
    expect(outcome.stats![wise].rightButIgnored).toBe(1);
    expect(outcome.stats![victim].wronglyAccused).toBeGreaterThan(5);
    expect(outcome.stats![b].survived).toBe(1);
  });
  it('two skipped votes: the TV offers a draw, and it pays nothing', () => {
    const t = new Table(4, 1, 23);
    const tie = { p1: 'p2', p2: 'p1', p3: 'p1', p4: 'p2' };
    for (let i = 1; i <= 2; i++) {
      t.words();
      t.vote(tie);
      t.vote(tie);
      expect(t.s.stage).toBe('skip');
      expect(t.s.out).toEqual([]);
      expect(t.view.drawOffer).toBe(i === 2);
      if (i === 1) expect(code(() => t.act(HOST_ID, { type: 'draw' }))).toBe('BAD_ACTION');
    }
    t.act(HOST_ID, { type: 'draw' });
    const { result, outcome } = finish(t);
    expect(result.winner).toBeNull();
    if (outcome.kind === 'prize')
      expect(Object.values(outcome.scores).every((x) => x === 0)).toBe(true);
  });
  it('the draw offer declined: another round, and a success resets the count', () => {
    const t = new Table(4, 1, 24);
    const tie = { p1: 'p2', p2: 'p1', p3: 'p1', p4: 'p2' };
    for (let i = 0; i < 2; i++) {
      t.words();
      t.vote(tie);
      t.vote(tie);
    }
    t.act(HOST_ID, { type: 'continue' });
    expect(t.s.stage).toBe('turn');
    expect(t.s.round).toBe(3);
  });
  it('the host leaves: at once before the words, after the vote otherwise', () => {
    const early = new Table(4, 1);
    expect(mod.isDone(mod.requestStop!(early.s, early.now))).toBe(true);
    const t = new Table(8, 2, 25);
    t.words();
    t.s = mod.requestStop!(t.s, t.now);
    t.allVote(t.s.impostors[0]);
    expect(finish(t).result.winner).toBeNull();
  });
});

describe('up to five rounds', () => {
  it('a new word every round, same number of impostors, one prize for the game', () => {
    const rng = seededRng(77);
    let now = T0;
    const ctx = () => ({ now, rng, isConnected: awake });
    let s = mod.start({ playerIds: ids(7), now, rng, finalGame: false });
    s = mod.onAction(s, HOST_ID, { type: 'deal', count: 2, rounds: 3 }, ctx());
    const words = new Set<string>();
    for (let i = 0; i < 3; i++) {
      expect(mod.publicView(s, now).match).toMatchObject({ no: i + 1, of: 3 });
      expect(s.impostors).toHaveLength(2);
      words.add(s.word);
      for (let guard = 0; s.stage !== 'over' && guard < 200; guard++) {
        if (s.vote) {
          // Everyone votes for a citizen: the impostors win at once.
          const [a, b] = s.vote.candidates.filter((id) => !s.impostors.includes(id));
          for (const id of s.vote.voters)
            s = mod.onAction(s, id, { type: 'vote', target: id === a ? b : a }, ctx());
        } else {
          now = Math.max(now, mod.nextDeadline(s) ?? now);
          s = mod.onTick(s, ctx());
        }
      }
      expect(s.winner).toBe('impostors');
      if (i < 2) s = mod.onAction(s, HOST_ID, { type: 'next' }, ctx());
    }
    expect(words.size).toBe(3);
    now = mod.nextDeadline(s)!;
    s = mod.onTick(s, ctx());
    expect(s.done).toBe(true);
    const o = mod.outcome(s);
    if (o.kind !== 'prize') throw new Error('prize');
    const paid = Object.values(o.amounts!).reduce((a, b) => a + b, 0);
    expect(paid).toBeGreaterThan(550);
    expect(paid).toBeLessThanOrEqual(560);
  });
});
