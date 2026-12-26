import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import { TRIPLES_WRONG_LOCK_SECONDS } from '@/lib/economy/config';
import {
  findSetsOnBoard,
  hasSet,
  isValidSet,
  startTriples,
  thirdCard,
  triplesAction,
  triplesCard,
  triplesModule,
  triplesPublic,
  triplesTick,
  TriplesState,
} from './module';

const ids = ['a', 'b', 'c'];
const T0 = 1_000_000;

/** A game already past the choice of length and the intro. */
function playing(seed = 1, target = 15): TriplesState {
  const s = startTriples(ids, T0, seededRng(seed), target);
  const intro = triplesTick(s, s.stageEndsAt!);
  return triplesTick(intro, intro.stageEndsAt!);
}
const now = (s: TriplesState) => s.stageStartedAt + 1000;

/** Brute force over the features, to check the digit trick. */
function slowValid(a: number, b: number, c: number) {
  if (a === b || b === c || a === c) return false;
  const [x, y, z] = [a, b, c].map(triplesCard);
  return (['shape', 'color', 'count', 'fill'] as const).every((k) => {
    const n = new Set([x[k], y[k], z[k]]).size;
    return n === 1 || n === 3;
  });
}

describe('the deck and the rule', () => {
  it('81 different cards, every feature combination once', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 81; i++) seen.add(JSON.stringify(triplesCard(i)));
    expect(seen.size).toBe(81);
  });

  it('isValidSet matches the rule on every triple', () => {
    let valid = 0;
    for (let a = 0; a < 81; a++)
      for (let b = a + 1; b < 81; b++)
        for (let c = b + 1; c < 81; c++) {
          const v = isValidSet(a, b, c);
          expect(v).toBe(slowValid(a, b, c));
          if (v) valid++;
        }
    expect(valid).toBe(1080); // the known count of triples in the 81-card deck
  });

  it('thirdCard completes any pair', () => {
    for (let a = 0; a < 81; a++)
      for (let b = 0; b < 81; b++)
        if (a !== b) expect(isValidSet(a, b, thirdCard(a, b))).toBe(true);
  });

  it('findSetsOnBoard finds each triple once', () => {
    const board = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const sets = findSetsOnBoard(board);
    const brute: string[] = [];
    for (let i = 0; i < 9; i++)
      for (let j = i + 1; j < 9; j++)
        for (let k = j + 1; k < 9; k++) if (isValidSet(i, j, k)) brute.push(`${i},${j},${k}`);
    expect(sets.map((t) => [...t].sort((x, y) => x - y).join(',')).sort()).toEqual(brute.sort());
  });

  it('a table with no triple is detected', () => {
    expect(hasSet([0, 1, 3, 4])).toBe(false);
    expect(hasSet([0, 1, 2])).toBe(true);
  });
});

describe('the table', () => {
  it('starts with 12 cards (more only when there is no triple) and a triple on it', () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = startTriples(ids, T0, seededRng(seed));
      expect(s.board.length % 3).toBe(0);
      expect(s.board.length).toBeGreaterThanOrEqual(12);
      if (s.board.length > 12) expect(hasSet(s.board.slice(0, 12))).toBe(false);
      expect(hasSet(s.board)).toBe(true);
      expect(s.board.length + s.deck.length).toBe(81);
    }
  });

  it('a triple refills the same slots and raises the version', () => {
    let s = playing(3);
    s = { ...s, board: s.board.slice(0, 12) };
    const [set] = findSetsOnBoard(s.board);
    const slots = set.map((c) => s.board.indexOf(c));
    const v = s.boardVersion;
    s = triplesAction(s, 'a', { type: 'claim', cards: set }, now(s));
    expect(s.sets.a).toBe(1);
    expect(s.boardVersion).toBe(v + 1);
    for (const c of set) expect(s.board).not.toContain(c);
    expect(s.last!.by).toBe('a');
    expect(s.last!.added.length).toBeGreaterThanOrEqual(3);
    for (const i of slots) expect(s.last!.added).toContain(s.board[i]);
  });

  it('with 15 on the table a triple shrinks it back to 12', () => {
    let s = playing(4);
    // Force 15: put three more on the table.
    s = { ...s, board: [...s.board.slice(0, 12), ...s.deck.slice(0, 3)], deck: s.deck.slice(3) };
    const [set] = findSetsOnBoard(s.board);
    s = triplesAction(s, 'b', { type: 'claim', cards: set }, now(s));
    expect(s.board.length).toBeGreaterThanOrEqual(12);
    if (hasSet(s.board.slice(0, 12)) || s.board.length === 12) expect(s.board.length).toBe(12);
  });

  it('a wrong triple locks the player for a while and does not change the table', () => {
    let s = playing(5);
    const board = s.board;
    let bad: number[] | null = null;
    for (let i = 0; i < board.length && !bad; i++)
      for (let j = i + 1; j < board.length && !bad; j++)
        for (let k = j + 1; k < board.length && !bad; k++)
          if (!isValidSet(board[i], board[j], board[k])) bad = [board[i], board[j], board[k]];
    const t = now(s);
    s = triplesAction(s, 'a', { type: 'claim', cards: bad }, t);
    expect(s.board).toEqual(board);
    expect(s.wrong.a).toBe(1);
    expect(s.lockedUntil.a).toBe(t + TRIPLES_WRONG_LOCK_SECONDS * 1000);
    expect(triplesModule.privateView(s, 'a', t)!.feedback!.kind).toBe('wrong');
    const [set] = findSetsOnBoard(s.board);
    expect(() => triplesAction(s, 'a', { type: 'claim', cards: set }, t + 1000)).toThrow('LOCKED');
    // After the lock, the player is back.
    const after = triplesTick(s, t + TRIPLES_WRONG_LOCK_SECONDS * 1000);
    expect(after.lockedUntil.a).toBeUndefined();
    expect(triplesAction(after, 'a', { type: 'claim', cards: set }, t + 5000).sets.a).toBe(1);
  });

  it('bad claims are refused', () => {
    const s = playing(6);
    const t = now(s);
    expect(() => triplesAction(s, 'a', { type: 'claim', cards: [1, 1, 2] }, t)).toThrow();
    expect(() => triplesAction(s, 'a', { type: 'claim', cards: [1, 2] }, t)).toThrow();
    expect(() => triplesAction(s, 'zz', { type: 'claim', cards: [1, 2, 3] }, t)).toThrow();
    const intro = startTriples(ids, T0, seededRng(6));
    expect(() => triplesAction(intro, 'a', { type: 'claim', cards: [1, 2, 3] }, T0)).toThrow(
      'NOT_PLAYING',
    );
  });
});

describe('how long to play (the TV chooses)', () => {
  const HOST = '__host__';
  const play = (all: boolean) => {
    let s = triplesAction(startTriples(ids, T0, seededRng(4)), HOST, { type: 'length', all }, T0);
    expect(s.stage).toBe('intro');
    s = triplesTick(s, s.stageEndsAt!);
    let t = now(s);
    while (s.stage === 'play') {
      t += 1000;
      s = triplesAction(s, 'a', { type: 'claim', cards: findSetsOnBoard(s.board)[0] }, t);
    }
    return s;
  };
  it('the quick game ends at 15, the whole deck only when no triple is left', () => {
    expect(play(false).totalSets).toBe(15);
    const all = play(true);
    expect(all.totalSets).toBeGreaterThan(20);
    expect(all.deck).toHaveLength(0);
    expect(hasSet(all.board)).toBe(false);
  });
  it('the whole deck pays more, and only the TV chooses', () => {
    const pay = (all: boolean) => {
      const o = triplesModule.outcome(play(all));
      return o.kind === 'prize' ? o.prizePerPlayer! : 0;
    };
    expect(pay(true)).toBeGreaterThan(pay(false));
    const s = startTriples(ids, T0, seededRng(4));
    expect(() => triplesAction(s, 'a', { type: 'length', all: true }, T0)).toThrow();
    expect(() => triplesAction(playing(4), HOST, { type: 'length', all: true }, T0)).toThrow();
  });
});

describe('two claims at the same moment', () => {
  it('the first takes the triple, the second overlapping claim is dropped without a penalty', () => {
    let s = playing(7);
    const [set] = findSetsOnBoard(s.board);
    const t = now(s);
    s = triplesAction(s, 'a', { type: 'claim', cards: set }, t);
    const before = { ...s.scores };
    s = triplesAction(s, 'b', { type: 'claim', cards: set }, t);
    expect(s.scores).toEqual(before);
    expect(s.wrong.b).toBe(0);
    expect(s.lockedUntil.b).toBeUndefined();
    expect(triplesModule.privateView(s, 'b', t)!.feedback).toEqual({
      kind: 'taken',
      by: 'a',
      at: t,
    });
  });

  it('a dependent triple (sharing one card) is also dropped cleanly', () => {
    // Find a board with two triples that share a card.
    for (let seed = 1; seed < 400; seed++) {
      let s = playing(seed);
      const sets = findSetsOnBoard(s.board);
      const pair = sets
        .flatMap((x, i) => sets.slice(i + 1).map((y) => [x, y] as const))
        .find(([x, y]) => x.some((c) => y.includes(c)));
      if (!pair) continue;
      const t = now(s);
      s = triplesAction(s, 'a', { type: 'claim', cards: pair[0] }, t);
      const total = s.totalSets;
      s = triplesAction(s, 'c', { type: 'claim', cards: pair[1] }, t + 3);
      expect(s.totalSets).toBe(total);
      expect(s.feedback.c.kind).toBe('taken');
      expect(s.feedback.c.by).toBe('a');
      return;
    }
    throw new Error('no board with overlapping triples');
  });

  it('a storm of random claims never double-counts and keeps 81 cards', () => {
    const rng = seededRng(99);
    let s = playing(8, 1000);
    let t = now(s);
    for (let step = 0; step < 3000 && s.stage === 'play'; step++) {
      t += 7;
      s = triplesTick(s, t);
      const who = ids[Math.floor(rng() * 3)];
      const sets = findSetsOnBoard(s.board);
      const cards =
        rng() < 0.7 && sets.length
          ? sets[Math.floor(rng() * sets.length)]
          : [0, 1, 2].map(() => Math.floor(rng() * 81));
      try {
        s = triplesAction(s, who, { type: 'claim', cards }, t);
      } catch {
        /* locked or malformed */
      }
      const taken = Object.values(s.sets).reduce((a, b) => a + b, 0);
      expect(taken).toBe(s.totalSets);
      expect(s.board.length + s.deck.length + taken * 3).toBe(81);
      expect(new Set(s.board).size).toBe(s.board.length);
    }
    // The deck ran out and no triple is left: the game is over.
    expect(s.stage).toBe('over');
    expect(s.deck.length === 0 || !hasSet(s.board)).toBe(true);
  });
});

describe('the session', () => {
  it('ends at the target, then finishes, and pays by points', () => {
    let s = playing(10, 3);
    let t = now(s);
    while (s.stage === 'play') {
      const [set] = findSetsOnBoard(s.board);
      s = triplesAction(s, s.totalSets % 2 ? 'b' : 'a', { type: 'claim', cards: set }, (t += 10));
    }
    expect(s.totalSets).toBe(3);
    expect(s.stage).toBe('over');
    s = triplesTick(s, s.stageEndsAt!);
    expect(triplesModule.isDone(s)).toBe(true);
    const out = triplesModule.outcome(s);
    expect(out).toMatchObject({ kind: 'prize', scores: { a: 2, b: 1, c: 0 } });
  });

  it('the host can stop it: over right away, with the points so far', () => {
    let s = playing(11);
    const [set] = findSetsOnBoard(s.board);
    s = triplesAction(s, 'c', { type: 'claim', cards: set }, now(s));
    s = triplesModule.requestStop!(s, now(s) + 10);
    expect(s.stage).toBe('over');
    expect(triplesModule.outcome(s)).toMatchObject({ scores: { c: 1 } });
  });

  it('the public view carries no deck order, and survives JSON', () => {
    const s = playing(12);
    const pub = triplesPublic(s, now(s));
    expect(JSON.stringify(pub)).not.toContain('"deck"');
    expect(pub.deckLeft).toBe(s.deck.length);
    const back = JSON.parse(JSON.stringify(s)) as TriplesState;
    const [set] = findSetsOnBoard(back.board);
    expect(triplesAction(back, 'a', { type: 'claim', cards: set }, now(s)).sets.a).toBe(1);
  });
});
