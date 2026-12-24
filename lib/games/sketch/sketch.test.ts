import { describe, expect, it } from 'vitest';
import { liteMiniView } from '@/lib/protocol/minigames';
import { seededRng } from '@/lib/random';
import { HOST_ID } from '../roles/stage';
import { setImpostorUsed } from '../impostor/bank';
import { applyOps, BOARD_W, emptyBoard } from './board';
import { guessPoints, sketchModule as M, type SketchState, turnGains } from './module';
import { cleanGuess, drawWord, judge, SKETCH_WORDS, validateSketchWords } from './words';

const T0 = 1_700_000_000_000;
const IDS = ['a', 'b', 'c', 'd', 'e'];
const ctx = (now: number, off: string[] = []) => ({
  now,
  rng: seededRng(now % 9973),
  isConnected: (id: string) => !off.includes(id),
});
const act = (s: SketchState, id: string, a: object, now = T0, off: string[] = []) =>
  M.onAction(s, id, { turn: s.turn, ...a }, ctx(now, off));
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return null;
};
/** Five players, `a` draws "אופניים", the clock starts at T0. */
function drawing(): SketchState {
  let s = M.start({ playerIds: IDS, now: T0, rng: seededRng(5), finalGame: false });
  s = { ...s, order: IDS };
  s = act(s, HOST_ID, { type: 'next' });
  s = { ...s, word: { id: 'w001', word: 'אופניים', accept: ['אופנים'], level: 1 } };
  s = act(s, 'a', { type: 'hello', key: 'k1' });
  return act(s, 'a', { type: 'start' });
}

describe('the points', () => {
  it('50 to 200 by the time left, and the drawer gets the average of all who guess', () => {
    expect(guessPoints(80_000)).toBe(200);
    expect(guessPoints(0)).toBe(50);
    expect(guessPoints(40_000)).toBe(125);
    // The plan's example: five players, 180 and 100.
    const g = turnGains(IDS, 'a', [
      { id: 'b', points: 180 },
      { id: 'c', points: 100 },
    ]);
    expect(g).toEqual({ a: 70, b: 180, c: 100, d: 0, e: 0 });
    expect(turnGains(IDS, 'a', [])).toEqual({ a: 0, b: 20, c: 20, d: 20, e: 20 });
  });
  it('a turn ends early when everyone awake has it', () => {
    let s = drawing();
    s = act(s, 'b', { type: 'guess', text: 'אופנים' }, T0 + 8000, ['e']);
    s = act(s, 'c', { type: 'guess', text: 'האופניים' }, T0 + 40_000, ['e']);
    expect(s.stage).toBe('draw');
    s = act(s, 'd', { type: 'guess', text: 'אופניים' }, T0 + 80_000, ['e']);
    expect(s.stage).toBe('reveal');
    expect(s.scores).toEqual({ a: Math.round((185 + 125 + 50) / 4), b: 185, c: 125, d: 50, e: 0 });
    expect(M.publicView(s, T0).word).toBe('אופניים');
  });
});

describe('reading a guess', () => {
  const w = { word: 'צ׳יפס', accept: ['טוגנים'] };
  it('ignores niqqud, final letters, spaces, hyphens, marks and a "the"', () => {
    for (const t of ['ציפס', 'צ׳יפס', "צ'יפס", 'הציפס', 'צִיפְּס', 'טוגנימ', 'טו-גנים'])
      expect(judge(t, w)).toBe('right');
    const earth = { word: 'כדור הארץ', accept: [] };
    for (const t of ['כדור ארץ', 'כדורהארץ', 'כדור־הארצ']) expect(judge(t, earth)).toBe('right');
    // A word that starts with ה keeps it.
    expect(judge('ר', { word: 'הר', accept: [] })).toBe('wrong');
  });
  it('one letter off, or the word inside: close', () => {
    const bike = { word: 'אופניים', accept: ['אופנים'] };
    for (const t of ['אופנייס', 'אופניים כחולים', 'אופני'])
      expect([t, judge(t, bike)]).toEqual([t, 'close']);
    expect(judge('מכונית', bike)).toBe('wrong');
    expect(judge('דג זהב', { word: 'דג', accept: [] })).toBe('close');
    expect(judge('דב', { word: 'דג', accept: [] })).toBe('wrong');
  });
  it('up to 20 characters with something in them', () => {
    expect(cleanGuess('  שלום   לך ')).toBe('שלום לך');
    expect(cleanGuess('א'.repeat(21))).toBeNull();
    expect(cleanGuess(' -! ')).toBeNull();
    expect(cleanGuess(5)).toBeNull();
  });
});

describe('guessing', () => {
  it('a wrong guess is a bubble; a close or a right one is shown nowhere', () => {
    let s = drawing();
    s = act(s, 'b', { type: 'guess', text: 'אופנוע' }, T0 + 1000);
    s = act(s, 'c', { type: 'guess', text: 'אופנייס' }, T0 + 1000);
    s = act(s, 'd', { type: 'guess', text: 'אופניים' }, T0 + 1000);
    const pub = JSON.stringify(M.publicView(s, T0 + 1000));
    expect(pub).toContain('אופנוע');
    expect(pub).not.toContain('אופנייס');
    expect(pub).not.toContain('אופניים');
    expect(M.publicView(s, T0).got).toEqual(['d']);
    expect(M.privateView(s, 'c', T0)).toMatchObject({ close: true, tries: 1, got: false });
    expect(M.privateView(s, 'b', T0)).toMatchObject({ close: false });
    for (const id of ['b', 'c', 'd', 'e'])
      expect(JSON.stringify(M.privateView(s, id, T0))).not.toContain('אופני');
    expect(M.privateView(s, 'a', T0)!.word).toBe('אופניים');
  });
  it('one in a second and a half, not after a right one, and never by the drawer', () => {
    let s = drawing();
    s = act(s, 'b', { type: 'guess', text: 'חתול' }, T0 + 1000);
    expect(code(() => act(s, 'b', { type: 'guess', text: 'כלב' }, T0 + 2400))).toBe('TOO_FAST');
    s = act(s, 'b', { type: 'guess', text: 'אופניים' }, T0 + 2500);
    expect(s.said.b).toBeUndefined();
    expect(code(() => act(s, 'b', { type: 'guess', text: 'כלב' }, T0 + 9000))).toBe('LOCKED');
    expect(code(() => act(s, 'a', { type: 'guess', text: 'אופניים' }, T0))).toBe('NOT_A_GUESSER');
  });
});

describe('the drawing', () => {
  const line = (n: number, ...more: unknown[]) => ({
    type: 'draw',
    key: 'k1',
    n,
    ops: [['s', 1, 1, 10 * n, 10], ['p', 20, 20, 30, 30], ['e'], ...more],
  });
  it('strokes, undo, clear (which undo takes back) and junk', () => {
    let b = applyOps(emptyBoard(0), [
      ['s', 0, 1, 5, 5],
      ['p', 9, 9],
      ['s', 2, 0, 1, 1],
    ]);
    expect(b.strokes).toEqual([
      { c: 0, w: 1, p: [5, 5, 9, 9] },
      { c: 2, w: 0, p: [1, 1] },
    ]);
    b = applyOps(b, [['x']]);
    expect(b.strokes[2].c).toBe(-1);
    b = applyOps(b, [['u'], ['u']]);
    expect(b.strokes.length).toBe(1);
    expect(b.rev).toBe(3);
    const same = applyOps(b, [['s', 99, 0, 1, 1], ['p', 1], 'x', null, ['q'], ['p', 'a', 2]]);
    expect(same).toBe(b);
    expect(applyOps(b, [['p', 99999, -4]]).strokes[0].p.slice(-2)).toEqual([BOARD_W, 0]);
  });
  it('bundles count: twice is once, a gap waits for the whole drawing', () => {
    let s = drawing();
    s = act(s, 'a', line(1));
    s = act(s, 'a', line(1));
    expect(s.board.strokes.length).toBe(1);
    s = act(s, 'a', line(3));
    expect(s.board.strokes.length).toBe(1);
    expect(s.pen!.n).toBe(1);
    const all = [1, 2, 3].map((x) => ({ c: 1, w: 1, p: [x, x] }));
    s = act(s, 'a', { type: 'draw', key: 'k1', n: 4, ops: [['r', all]] });
    expect(s.board.strokes).toEqual(all);
    expect(s.pen!.n).toBe(4);
    expect(code(() => act(s, 'b', line(5)))).toBe('NOT_YOUR_TURN');
  });
  it('a refreshed phone gets it back, only until it draws; other phones never get it', () => {
    let s = act(drawing(), 'a', line(1));
    s = act(s, 'a', { type: 'hello', key: 'k2' });
    expect(M.privateView(s, 'a', T0)!.restore).toEqual(s.board.strokes);
    expect(code(() => act(s, 'a', line(2)))).toBe('BAD_ACTION');
    s = act(s, 'a', { ...line(1), key: 'k2' });
    expect(M.privateView(s, 'a', T0)!.restore).toBeNull();
    expect(s.board.strokes.length).toBe(2);
    expect(liteMiniView(M.publicView(s, T0))).not.toHaveProperty('world');
    expect(M.privateView(s, 'b', T0)).toMatchObject({ restore: null, word: null });
  });
});

describe('turns', () => {
  it('one swap, before the start', () => {
    let s = M.start({ playerIds: IDS, now: T0, rng: seededRng(5), finalGame: false });
    s = act(s, HOST_ID, { type: 'rounds', rounds: 3 });
    s = act(s, HOST_ID, { type: 'next' });
    expect(M.publicView(s, T0).totalTurns).toBe(15);
    const d = s.order[0];
    const first = s.word!.id;
    s = act(s, d, { type: 'swap' }, T0 + 50);
    expect(s.word!.id).not.toBe(first);
    expect(M.privateView(s, d, T0)!.canSwap).toBe(false);
    expect(code(() => act(s, d, { type: 'swap' }))).toBe('WRONG_STAGE');
  });
  it('a drawer gone for 10 seconds: no points, the next one draws', () => {
    let s = drawing();
    s = act(s, 'b', { type: 'guess', text: 'אופניים' }, T0 + 1000);
    s = M.onTick(s, ctx(T0 + 2000, ['a']));
    s = M.onTick(s, ctx(T0 + 11_000, ['a']));
    expect(s.stage).toBe('draw');
    s = M.onTick(s, ctx(T0 + 12_100, ['a']));
    expect(s.stage).toBe('skip');
    s = M.onTick(s, ctx(T0 + 16_000, ['a']));
    expect(s).toMatchObject({ stage: 'word', turn: 1 });
    expect(Object.values(s.scores)).toEqual([0, 0, 0, 0, 0]);
  });
  it('a stop in the middle finishes the turn and pays its share', () => {
    let s = M.requestStop!(drawing(), T0);
    s = M.onTick(s, ctx(T0 + 80_001));
    expect(s.stage).toBe('reveal');
    s = M.onTick(s, ctx(T0 + 90_000));
    expect(s.stage).toBe('over');
    const o = M.outcome(s);
    expect(o.kind === 'prize' && o.share).toBeCloseTo(1 / 10);
  });
});

describe('the bank', () => {
  it('500 words and up in three levels, no mistakes', () => {
    expect(validateSketchWords(SKETCH_WORDS)).toEqual([]);
    expect(SKETCH_WORDS.length).toBeGreaterThanOrEqual(500);
    for (const l of [1, 2, 3])
      expect(SKETCH_WORDS.filter((w) => w.level === l).length).toBeGreaterThan(100);
  });
  it('a word does not come back in the same evening', () => {
    let used: string[] = [];
    setImpostorUsed({ load: () => used, save: (x) => void (used = x) });
    const rng = seededRng(8);
    const ids = Array.from({ length: 72 }, () => drawWord(rng).id);
    setImpostorUsed(null);
    expect(new Set(ids).size).toBe(72);
  });
});
