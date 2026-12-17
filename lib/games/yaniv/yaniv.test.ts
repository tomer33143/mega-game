import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  YANIV_ASSAF_PENALTY,
  YANIV_HUNDRED_TO,
  YANIV_INTRO_SECONDS,
  YANIV_REVEAL_SECONDS,
  YANIV_SLAM_SECONDS,
  YANIV_TURN_SECONDS,
} from '@/lib/economy/config';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import {
  cardValue,
  handValue,
  readGroup,
  settleScore,
  slamPlace,
  startYaniv,
  yanivAction,
  yanivModule,
  yanivPublic,
  yanivTick,
  type YanivState,
} from './module';

const T0 = 1_000_000;
const rng = seededRng(3);

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

/** A game on the turn of the first player with hands we choose. */
function table(hands: Record<string, string[]>, extra: Partial<YanivState> = {}): YanivState {
  const ids = Object.keys(hands);
  const s = startYaniv(ids, T0, seededRng(1));
  return {
    ...s,
    stage: 'turn',
    stageEndsAt: null,
    round: 1,
    hands,
    stock: ['7h', '2c', 'Kd', '9s', '3h'],
    discard: [{ cards: ['Qs'], kind: 'single', by: null }],
    turn: ids[0],
    turnEndsAt: T0 + YANIV_TURN_SECONDS * 1000,
    ...extra,
  };
}

describe('cards and groups', () => {
  it('values: joker 0, A 1, faces 10', () => {
    expect(['Xr', 'As', '7h', 'Th', 'Jc', 'Qd', 'Ks'].map(cardValue)).toEqual([
      0, 1, 7, 10, 10, 10, 10,
    ]);
    expect(handValue(['Xr', 'As', '2c'])).toBe(3);
  });

  it('sets, runs and a joker filling a gap', () => {
    expect(readGroup(['7h', '7c', '7s'])?.kind).toBe('set');
    expect(readGroup(['4s', '6s', '5s'])?.cards).toEqual(['4s', '5s', '6s']);
    expect(readGroup(['4s', 'Xr', '6s'])).toEqual({ kind: 'run', cards: ['4s', 'Xr', '6s'] });
    expect(readGroup(['4s', 'Xr', '7s'])).toBeNull();
    expect(readGroup(['4s', '5h', '6s'])).toBeNull();
    expect(readGroup(['4s', '5s'])).toBeNull();
    // A spare joker extends the run on top (or below at K).
    expect(readGroup(['Js', 'Qs', 'Xb'])?.cards).toEqual(['Js', 'Qs', 'Xb']);
    expect(readGroup(['Qs', 'Ks', 'Xb'])?.cards).toEqual(['Xb', 'Qs', 'Ks']);
  });

  it('slam places: the same rank, or the next card of the run', () => {
    expect(slamPlace({ cards: ['7h'], kind: 'single', by: 'a' }, '7s')).toBe('end');
    expect(slamPlace({ cards: ['4s', '5s', '6s'], kind: 'run', by: 'a' }, '7s')).toBe('end');
    expect(slamPlace({ cards: ['4s', '5s', '6s'], kind: 'run', by: 'a' }, '3s')).toBe('start');
    expect(slamPlace({ cards: ['4s', '5s', '6s'], kind: 'run', by: 'a' }, '7h')).toBeNull();
    expect(slamPlace({ cards: ['4s', 'Xr', '6s'], kind: 'run', by: 'a' }, '7s')).toBe('end');
  });
});

describe('turns', () => {
  it('throws a group and takes from the stock or the top group', () => {
    const s = table({ a: ['3c', '3d', '9h', 'Kc', '2s'], b: ['Ah', '2h', '3h', '4h', '5h'] });
    const t = yanivAction(s, 'a', { type: 'play', cards: ['3c', '3d'], take: 'first' }, T0, rng);
    expect(t.hands.a).toContain('Qs');
    expect(t.hands.a).toHaveLength(4);
    expect(t.discard[t.discard.length - 1].cards).toEqual(['3c', '3d']);
    expect(t.turn).toBe('b');
    expect(code(() => yanivAction(t, 'a', { type: 'yaniv' }, T0, rng))).toBe('NOT_YOUR_TURN');
    expect(
      code(() =>
        yanivAction(t, 'b', { type: 'play', cards: ['Ah', '3h'], take: 'stock' }, T0, rng),
      ),
    ).toBe('BAD_GROUP');
  });

  it('a double slam: throw a 7, draw a 7, stick it on', () => {
    const s = table(
      { a: ['7c', '9h', 'Kc', '2s', '4d'], b: ['Ah', '2h', '3h', '4h', '5h'] },
      { stock: ['7h', '2c'] },
    );
    const t = yanivAction(s, 'a', { type: 'play', cards: ['7c'], take: 'stock' }, T0, rng);
    expect(t.slam?.card).toBe('7h');
    // Secret: the public view says only who may slam.
    expect(JSON.stringify(yanivPublic(t, T0))).not.toContain('7h');
    expect(yanivModule.privateView(t, 'a', T0)?.slamCard).toBe('7h');
    const u = yanivAction(t, 'a', { type: 'slam' }, T0 + 500, rng);
    expect(u.discard[u.discard.length - 1].cards).toEqual(['7c', '7h']);
    expect(u.hands.a).not.toContain('7h');
    expect(u.slam).toBeNull();
    expect(code(() => yanivAction(u, 'a', { type: 'slam' }, T0, rng))).toBe('NO_SLAM');
  });

  it('a run slam, and the slam closes on time', () => {
    const s = table(
      { a: ['4s', '5s', '6s', 'Kc', '9d'], b: ['Ah', '2h', '3h', '4h', '5h'] },
      { stock: ['7s', '2c'] },
    );
    const t = yanivAction(
      s,
      'a',
      { type: 'play', cards: ['4s', '5s', '6s'], take: 'stock' },
      T0,
      rng,
    );
    expect(t.slam?.card).toBe('7s');
    const late = yanivTick(t, T0 + YANIV_SLAM_SECONDS * 1000 + 10, rng);
    expect(late.slam).toBeNull();
    const ok = yanivAction(t, 'a', { type: 'slam' }, T0 + 100, rng);
    expect(ok.discard[ok.discard.length - 1].cards).toEqual(['4s', '5s', '6s', '7s']);
  });

  it('no slam when the card came from the pile, or does not fit', () => {
    const s = table(
      { a: ['7c', '9h', 'Kc', '2s', '4d'], b: ['Ah', '2h', '3h', '4h', '5h'] },
      { stock: ['8h'] },
    );
    expect(yanivAction(s, 'a', { type: 'play', cards: ['7c'], take: 'stock' }, T0, rng).slam).toBe(
      null,
    );
  });
});

describe('the call', () => {
  it('yaniv: the others add their hands, the caller 0', () => {
    const s = table({ a: ['As', '2c', '3d'], b: ['Kh', '9h'], c: ['5s', '4s'] });
    const t = yanivAction(s, 'a', { type: 'yaniv' }, T0, rng);
    expect(t.stage).toBe('reveal');
    expect(t.reveal?.assaf).toEqual([]);
    expect(t.scores).toEqual({ a: 0, b: 19, c: 9 });
  });

  it('only with 7 or less', () => {
    const s = table({ a: ['As', '2c', '5d'], b: ['Kh'] });
    expect(code(() => yanivAction(s, 'a', { type: 'yaniv' }, T0, rng))).toBe('TOO_HIGH');
  });

  it('assaf on a tie: the caller pays 30 + hand, the assafer 0', () => {
    const s = table({ a: ['As', '2c', '3d'], b: ['6h'], c: ['Kd'] });
    const t = yanivAction(s, 'a', { type: 'yaniv' }, T0, rng);
    expect(t.reveal?.assaf).toEqual(['b']);
    expect(t.scores).toEqual({ a: YANIV_ASSAF_PENALTY + 6, b: 0, c: 10 });
    expect(t.nextStarter).toBe('b');
  });

  it('exact resets: 50 → 0, 100 → 50, over 100 is out', () => {
    expect(settleScore(50)).toEqual({ score: 0, reset: 'fifty' });
    expect(settleScore(100)).toEqual({ score: YANIV_HUNDRED_TO, reset: 'hundred' });
    expect(settleScore(101)).toEqual({ score: 101 });
    const s = table(
      { a: ['As'], b: ['Kh'], c: ['Ts', 'Td'], d: ['9c'] },
      { scores: { a: 0, b: 40, c: 85, d: 91 } },
    );
    const t = yanivAction(s, 'a', { type: 'yaniv' }, T0, rng);
    expect(t.scores).toEqual({ a: 0, b: 0, c: 105, d: YANIV_HUNDRED_TO });
    expect(t.reveal?.resets).toEqual({ b: 'fifty', d: 'hundred' });
    expect(t.out).toEqual(['c']);
  });

  it('the last player under 100 wins', () => {
    const s = table({ a: ['As'], b: ['Kh', 'Kd'] }, { scores: { a: 0, b: 90 } });
    let t = yanivAction(s, 'a', { type: 'yaniv' }, T0, rng);
    t = yanivTick(t, T0 + YANIV_REVEAL_SECONDS * 1000, rng);
    expect(t.stage).toBe('over');
    expect(t.winner).toBe('a');
    const out = yanivModule.outcome(t);
    expect(out.kind === 'prize' && out.scores.a > out.scores.b).toBe(true);
  });
});

describe('secrets and the game loop', () => {
  it('hands never in the public view before the call', () => {
    let s = startYaniv(['a', 'b', 'c'], T0, seededRng(9));
    s = yanivTick(s, T0 + YANIV_INTRO_SECONDS * 1000, seededRng(9));
    const pub = JSON.stringify(yanivPublic(s, T0));
    for (const id of ['a', 'b', 'c'])
      for (const c of s.hands[id]) expect(pub).not.toContain(`"${c}"`);
  });

  it('sleeping players play themselves to an end', () => {
    let s = startYaniv(['a', 'b', 'c', 'd'], T0, seededRng(4));
    const r = seededRng(5);
    let now = T0;
    for (let i = 0; i < 5000 && !s.done; i++) {
      now = Math.max(now + 1, yanivModule.nextDeadline(s) ?? now + 1000);
      s = yanivTick(s, now, r, () => false);
      s = yanivTick(s, now + 3500, r, () => false);
      now += 3500;
    }
    expect(s.done).toBe(true);
    expect(s.winner).not.toBeNull();
  });

  it('two decks above 6 players', () => {
    expect(startYaniv(['a', 'b', 'c', 'd', 'e', 'f', 'g'], T0, rng).decks).toBe(2);
  });

  for (const n of [2, 5, 8, 11]) {
    it(`an evening with ${n} players: balanced, a prize is paid`, () => {
      const { final } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        2,
        300 + n,
        { config: { chooser: 'host', gamePool: ['yaniv', 'crash'] }, vote: () => 'yaniv' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(final.economy.ledger.some((e) => e.type === 'trivia_prize')).toBe(true);
    });
  }
});
