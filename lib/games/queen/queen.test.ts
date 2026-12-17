import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { QUEEN_INTRO_SECONDS, QUEEN_PASS_SECONDS } from '@/lib/economy/config';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import {
  BLACK_QUEEN,
  queenAction,
  queenDeck,
  queenModule,
  queenPublic,
  queenScores,
  queenTick,
  quadOf,
  startQueen,
  type QueenState,
} from './module';

const T0 = 1_000_000;

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

/** `a` passes to `b` with the hands we choose. */
function table(hands: Record<string, string[]>): QueenState {
  const ids = Object.keys(hands);
  const s = startQueen(ids, T0, seededRng(1));
  return { ...s, stage: 'offer', stageEndsAt: T0 + 20_000, hands, from: ids[0], to: ids[1] };
}

const HANDS = {
  a: ['As', 'Ah', 'Ad', '2s', 'Bs'],
  b: ['Ac', '2h', '2d', '3s'],
  c: ['2c', '3h', '3d', '3c'],
};

describe('the deck and the deal', () => {
  it('one quad per player and the black queen', () => {
    expect(queenDeck(4)).toHaveLength(17);
    expect(queenDeck(4)).toContain(BLACK_QUEEN);
    const s = startQueen(['a', 'b', 'c', 'd'], T0, seededRng(2));
    const sizes = Object.values(s.hands)
      .map((h) => h.length)
      .sort();
    expect(sizes).toEqual([4, 4, 4, 5]);
    expect(s.hands[s.from!]).toHaveLength(5);
  });

  it('quads', () => {
    expect(quadOf(['As', 'Ah', 'Ad', 'Ac'])).toBe(1);
    expect(quadOf(['As', 'Ah', 'Ad', 'Bs'])).toBeNull();
  });
});

describe('passing', () => {
  it('offer #1, take it: the card moves and the receiver passes next', () => {
    let s = queenAction(table(HANDS), 'a', { type: 'offer', card: '2s' }, T0);
    expect(s.stage).toBe('take');
    expect(code(() => queenAction(s, 'c', { type: 'take', pick: 1 }, T0))).toBe('NOT_YOUR_TURN');
    s = queenAction(s, 'b', { type: 'take', pick: 1 }, T0);
    expect(s.hands.b).toContain('2s');
    expect(s.hands.a).not.toContain('2s');
    expect(s.stage).toBe('pass');
    s = queenTick(s, T0 + QUEEN_PASS_SECONDS * 1000);
    expect(s.from).toBe('b');
    expect(s.to).toBe('c');
  });

  it('ask for #2, then take #1 or #2', () => {
    let s = queenAction(table(HANDS), 'a', { type: 'offer', card: '2s' }, T0);
    s = queenAction(s, 'b', { type: 'more' }, T0);
    expect(s.stage).toBe('offer');
    expect(code(() => queenAction(s, 'a', { type: 'offer', card: '2s' }, T0))).toBe(
      'ALREADY_OFFERED',
    );
    s = queenAction(s, 'a', { type: 'offer', card: 'Bs' }, T0);
    expect(queenPublic(s, T0).offered).toBe(2);
    s = queenAction(s, 'b', { type: 'take', pick: 1 }, T0);
    expect(s.hands.b).toContain('2s');
    expect(s.hands.a).toContain('Bs');
  });

  it('asking for #3 means taking #3', () => {
    let s = queenAction(table(HANDS), 'a', { type: 'offer', card: '2s' }, T0);
    s = queenAction(s, 'b', { type: 'more' }, T0);
    s = queenAction(s, 'a', { type: 'offer', card: 'As' }, T0);
    s = queenAction(s, 'b', { type: 'more' }, T0);
    expect(s.forced).toBe(true);
    expect(code(() => queenAction(s, 'b', { type: 'more' }, T0))).toBe('NOT_YOUR_TURN');
    s = queenAction(s, 'a', { type: 'offer', card: 'Bs' }, T0);
    expect(s.hands.b).toContain('Bs');
    expect(s.lastPass?.pick).toBe(3);
  });
});

describe('the end', () => {
  it('a quad in a 5-card hand does not end the game until the fifth card goes', () => {
    const hands = {
      a: ['As', 'Ah', 'Ad', 'Ac', '2s'],
      b: ['2h', '2d', '2c', '3s'],
      c: ['3h', '3d', '3c', 'Bs'],
    };
    let s = table(hands);
    expect(s.stage).toBe('offer');
    s = queenAction(s, 'a', { type: 'offer', card: 'As' }, T0);
    s = queenAction(s, 'b', { type: 'take', pick: 1 }, T0);
    // Passed an ace: no quad left, the game goes on.
    expect(s.stage).toBe('pass');
    expect(queenAction(table(hands), 'a', { type: 'offer', card: '2s' }, T0).stage).toBe('take');
    const end = queenAction(
      queenAction(table(hands), 'a', { type: 'offer', card: '2s' }, T0),
      'b',
      { type: 'take', pick: 1 },
      T0,
    );
    expect(end.stage).toBe('over');
    expect(end.result?.winner).toBe('a');
    expect(end.result?.loser).toBe('c');
    expect(queenScores(end)).toEqual({ a: 2, b: 1, c: 0 });
  });

  it('passing the queen with the last card: the receiver loses', () => {
    const s = table({
      a: ['As', 'Ah', 'Ad', 'Ac', 'Bs'],
      b: ['2h', '2d', '2c', '3s'],
      c: ['3h', '3d', '3c', '2s'],
    });
    const t = queenAction(
      queenAction(s, 'a', { type: 'offer', card: 'Bs' }, T0),
      'b',
      { type: 'take', pick: 1 },
      T0,
    );
    expect(t.result).toMatchObject({ winner: 'a', loser: 'b' });
  });
});

describe('secrets and the loop', () => {
  it('hands and offered cards never in the public view', () => {
    let s = startQueen(['a', 'b', 'c'], T0, seededRng(5));
    s = queenTick(s, T0 + QUEEN_INTRO_SECONDS * 1000);
    s = queenAction(s, s.from!, { type: 'offer', card: s.hands[s.from!][0] }, T0);
    const pub = JSON.stringify(queenPublic(s, T0));
    for (const h of Object.values(s.hands)) for (const c of h) expect(pub).not.toContain(`"${c}"`);
    expect(queenModule.privateView(s, s.to!, T0)?.mayTake).toBe(true);
    expect(queenModule.privateView(s, s.to!, T0)?.myOffer).toBeNull();
  });

  it('sleeping players pass by themselves to an end', () => {
    for (const seed of [1, 2, 3, 4]) {
      let s = startQueen(['a', 'b', 'c', 'd', 'e'], T0, seededRng(seed));
      let now = T0;
      for (let i = 0; i < 20000 && !s.done; i++) {
        now += 1000;
        s = queenTick(s, now, () => false);
      }
      expect(s.done).toBe(true);
      expect(s.result?.loser).toBeTruthy();
    }
  });

  for (const n of [3, 6, 8, 11]) {
    it(`an evening with ${n} players: balanced`, () => {
      const { final } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        2,
        500 + n,
        { config: { chooser: 'host', gamePool: ['queen', 'crash'] }, vote: () => 'queen' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
    });
  }
});
