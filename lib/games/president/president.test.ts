import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  PRES_EXCHANGE_SECONDS,
  PRES_FINAL_MULTIPLIER,
  PRES_INTRO_SECONDS,
  PRES_POINTS_ASSHOLE,
  PRES_POINTS_PRESIDENT,
  PRES_ROUND_END_SECONDS,
  PRES_ROUNDS,
  PRES_THREES_SECONDS,
} from '@/lib/economy/config';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import {
  autoMove,
  beats,
  playableCards,
  power,
  presidentAction,
  presidentModule,
  presidentPrivate,
  presidentPublic,
  presidentTick,
  readPlay,
  startPresident,
  titlesFor,
  type PresidentState,
} from './module';

const T0 = 1_000_000;
const rng = seededRng(7);

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

/** A table in the middle of a round: `hands` in seat order, the first one to play. */
function table(
  hands: Record<string, string[]>,
  extra: Partial<PresidentState> = {},
): PresidentState {
  const ids = Object.keys(hands);
  const s = startPresident(ids, T0, seededRng(1));
  return {
    ...s,
    stage: 'turn',
    stageEndsAt: null,
    hands,
    turn: ids[0],
    turnEndsAt: T0 + 30_000,
    ...extra,
  };
}

const act = (s: PresidentState, id: string, a: unknown) => presidentAction(s, id, a, T0);

describe('cards and groups', () => {
  it('order: 3 … K, A, 2, joker', () => {
    expect(power('3h')).toBeLessThan(power('Kd'));
    expect(power('Kd')).toBeLessThan(power('As'));
    expect(power('As')).toBeLessThan(power('2c'));
    expect(power('2c')).toBeLessThan(power('Xr'));
  });

  it('a group is one value, 1–4 cards, a joker fills in', () => {
    expect(readPlay(['9h', '9s'])).toMatchObject({ power: 9, cut: false });
    expect(readPlay(['9h', 'Xb'])).toMatchObject({ power: 9, cut: false });
    expect(readPlay(['9h', 'Ts'])).toBeNull();
    expect(readPlay(['2h'])).toMatchObject({ cut: true, how: 'two' });
    expect(readPlay(['Xr'])).toMatchObject({ cut: true, how: 'joker' });
    expect(readPlay(['9h', '9s', '9d', '9c', 'Xr'])).toBeNull();
  });

  it('same count and higher, or a cut on anything', () => {
    const top = { by: 'a', cards: ['Kh', 'Ks'], power: 13, cut: false, at: 0 };
    expect(beats(['Ah', 'As'], top)).toBe(true);
    expect(beats(['Ah'], top)).toBe(false);
    expect(beats(['Qh', 'Qs'], top)).toBe(false);
    expect(beats(['2h'], top)).toBe(true);
    expect(beats(['Xr'], top)).toBe(true);
    expect(beats(['5h', '5s', '5d'], null)).toBe(true);
  });

  it('playable cards light up', () => {
    const top = { by: 'a', cards: ['Th', 'Ts'], power: 10, cut: false, at: 0 };
    const hand = ['5h', 'Jh', 'Js', 'Qd', 'Kc', 'Xr', '2s'];
    // J pair, Q or K with the joker, the joker and the 2 cut.
    expect(playableCards(hand, top).sort()).toEqual(['2s', 'Jh', 'Js', 'Kc', 'Qd', 'Xr'].sort());
    expect(playableCards(hand, null)).toHaveLength(hand.length);
  });

  it('titles for 3 and for 5 players', () => {
    expect(titlesFor(['a', 'b', 'c'])).toEqual({ a: 'president', b: 'citizen', c: 'asshole' });
    expect(titlesFor(['a', 'b', 'c', 'd', 'e'])).toEqual({
      a: 'president',
      b: 'vp',
      c: 'citizen',
      d: 'viceAsshole',
      e: 'asshole',
    });
  });
});

describe('the start of a round', () => {
  it('the whole deck is dealt, every 3 is thrown, 3♣ leads in round 1', () => {
    let s = startPresident(['a', 'b', 'c', 'd'], T0, rng);
    expect(Object.values(s.hands).flat()).toHaveLength(54);
    s = presidentTick(s, T0 + PRES_INTRO_SECONDS * 1000, rng);
    expect(s.stage).toBe('threes');
    expect(Object.values(s.threes).flat().sort()).toEqual(['3c', '3d', '3h', '3s']);
    expect(
      Object.values(s.hands)
        .flat()
        .some((c) => c[0] === '3'),
    ).toBe(false);
    const clubs = Object.keys(s.threes).find((id) => s.threes[id].includes('3c'));
    s = presidentTick(s, T0 + (PRES_INTRO_SECONDS + PRES_THREES_SECONDS) * 1000 + 1, rng);
    expect(s.stage).toBe('turn');
    expect(s.turn).toBe(clubs);
  });
});

describe('the turn', () => {
  it('a pass takes you out of the trick; all pass and the last player leads again', () => {
    let s = table({ a: ['9h', 'Kc'], b: ['Td', '4c'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['9h'] });
    expect(s.turn).toBe('b');
    s = act(s, 'b', { type: 'play', cards: ['Td'] });
    s = act(s, 'c', { type: 'pass' });
    expect(s.turn).toBe('a');
    s = act(s, 'a', { type: 'pass' });
    // Everyone else passed: b leads again on a clean table.
    expect(s.cut?.how).toBe('pass');
    expect(s.top).toBeNull();
    expect(s.turn).toBe('b');
  });

  it('wrong groups are refused', () => {
    const s = table({ a: ['9h', 'Tc', 'Kc'], b: ['Td', '4c'], c: ['5c', '6d'] });
    expect(code(() => act(s, 'a', { type: 'play', cards: ['9h', 'Tc'] }))).toBe('BAD_GROUP');
    expect(code(() => act(s, 'a', { type: 'pass' }))).toBe('MUST_LEAD');
    expect(code(() => act(s, 'b', { type: 'pass' }))).toBe('NOT_YOUR_TURN');
    const s2 = act(s, 'a', { type: 'play', cards: ['Kc'] });
    expect(code(() => act(s2, 'b', { type: 'play', cards: ['Td'] }))).toBe('TOO_LOW');
  });

  it('a 2 cuts: the pile flies, the cutter leads again', () => {
    let s = table({ a: ['Kh', 'Kc', '5d'], b: ['2d', '4c', '7h'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['Kh', 'Kc'] });
    s = act(s, 'b', { type: 'play', cards: ['2d'] });
    expect(s.cut).toMatchObject({ by: 'b', how: 'two' });
    expect(s.top).toBeNull();
    expect(s.turn).toBe('b');
  });

  it('a joker cuts too, and fills in a pair', () => {
    let s = table({ a: ['Kh', 'Kc', '5d'], b: ['Xr', 'Ah', '7h'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['Kh', 'Kc'] });
    const pair = act(s, 'b', { type: 'play', cards: ['Ah', 'Xr'] });
    expect(pair.top).toMatchObject({ power: 14 });
    const cut = act(s, 'b', { type: 'play', cards: ['Xr'] });
    expect(cut.cut).toMatchObject({ by: 'b', how: 'joker' });
  });

  it('finishing with a 2 makes you the asshole', () => {
    let s = table({ a: ['9h'], b: ['2d'], c: ['5c', '6d'], d: ['7c', '8d'] });
    s = act(s, 'a', { type: 'play', cards: ['9h'] });
    // a finished first; b cuts with the last card.
    s = act(s, 'b', { type: 'play', cards: ['2d'] });
    expect(s.twoOutAt?.id).toBe('b');
    expect(s.turn).toBe('c');
    s = act(s, 'c', { type: 'play', cards: ['5c'] });
    s = act(s, 'd', { type: 'play', cards: ['7c'] });
    s = act(s, 'c', { type: 'pass' });
    s = act(s, 'd', { type: 'play', cards: ['8d'] });
    expect(s.stage).toBe('roundEnd');
    expect(s.roundResult!.order).toEqual(['a', 'd', 'c', 'b']);
    expect(s.roundResult!.titles.b).toBe('asshole');
    expect(s.scores.a).toBe(PRES_POINTS_PRESIDENT);
    expect(s.scores.b).toBe(PRES_POINTS_ASSHOLE);
  });

  it('four of one value cut: a quad at once, and the same player leads again', () => {
    let s = table({ a: ['9h', '9s', '9d', 'Xr', 'Kc', '5d'], b: ['Td', '4c'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['9h', '9s', '9d', 'Xr'] });
    expect(s.cut).toMatchObject({ by: 'a', how: 'quad' });
    expect(s.top).toBeNull();
    expect(s.turn).toBe('a');
    // A clean table: anything goes.
    s = act(s, 'a', { type: 'play', cards: ['5d'] });
    expect(s.turn).toBe('b');
  });

  it('a pair on the same pair completes four and cuts, with no skip', () => {
    let s = table({ a: ['9h', '9s', 'Kc'], b: ['9d', '9c', '4c'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['9h', '9s'] });
    expect(presidentPublic(s, T0).sameCount).toBe(2);
    s = act(s, 'b', { type: 'play', cards: ['9d', '9c'] });
    expect(s.cut).toMatchObject({ by: 'b', how: 'quad' });
    expect(s.skip).toBeNull();
    expect(s.turn).toBe('b');
  });

  it('the fourth single of one value cuts; three do not, nor does a higher value count', () => {
    let s = table({
      a: ['8h', '9h', '9c', 'Kc'],
      b: ['9s', '4c', '4d'],
      c: ['9d', '6d', '6c'],
    });
    s = act(s, 'a', { type: 'play', cards: ['9h'] }); // b is next
    s = act(s, 'b', { type: 'play', cards: ['9s'] }); // skips c, a is next
    expect(s.turn).toBe('a');
    s = act(s, 'a', { type: 'play', cards: ['9c'] }); // skips b
    expect(s.top).not.toBeNull();
    expect(s.turn).toBe('c');
    s = act(s, 'c', { type: 'play', cards: ['9d'] });
    expect(s.cut).toMatchObject({ by: 'c', how: 'quad' });
    expect(s.turn).toBe('c');
    let t = table({ a: ['8h', '8d', 'Kc'], b: ['9s', '9c', '4d'], c: ['6d', '6c'] });
    t = act(t, 'a', { type: 'play', cards: ['8h', '8d'] });
    t = act(t, 'b', { type: 'play', cards: ['9s', '9c'] });
    expect(t.cut).toBeNull();
    expect(presidentPublic(t, T0).sameCount).toBe(2);
  });

  it('whoever plays the last cards clears the pile for the next player', () => {
    let s = table({ a: ['Kh'], b: ['4c', '5h'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['Kh'] });
    expect(s.finishers).toEqual(['a']);
    expect(s.cut).toMatchObject({ by: 'a', how: 'out' });
    expect(s.top).toBeNull();
    expect(s.turn).toBe('b');
    s = act(s, 'b', { type: 'play', cards: ['4c'] });
    expect(s.turn).toBe('c');
  });

  it('going out with a quad is a normal finish, and the next player leads', () => {
    let s = table({ a: ['9h', '9s', '9d', '9c'], b: ['4c', '5h'], c: ['5c', '6d'] });
    s = act(s, 'a', { type: 'play', cards: ['9h', '9s', '9d', '9c'] });
    expect(s.finishers).toEqual(['a']);
    expect(s.twoOuts).toEqual([]);
    expect(s.turn).toBe('b');
  });

  it('the last round counts ×3', () => {
    let s = table({ a: ['9h'], b: ['Td', '4c'], c: ['5c', '6d'] }, { round: PRES_ROUNDS });
    s = act(s, 'a', { type: 'play', cards: ['9h'] });
    s = act(s, 'b', { type: 'play', cards: ['Td'] });
    s = act(s, 'c', { type: 'pass' });
    s = act(s, 'b', { type: 'play', cards: ['4c'] });
    expect(s.stage).toBe('roundEnd');
    expect(s.roundResult!.multiplier).toBe(PRES_FINAL_MULTIPLIER);
    expect(s.scores.a).toBe(PRES_POINTS_PRESIDENT * PRES_FINAL_MULTIPLIER);
    expect(presidentPublic(s, T0).finalRound).toBe(true);
  });

  it('a sleeping player plays by itself', () => {
    const s = table({ a: ['9h', '9s', 'Kc', '2h'], b: ['Td', '4c'], c: ['5c', '6d'] });
    expect(autoMove(s, 'a')).toEqual({ type: 'play', cards: ['9h', '9s'] });
    let t = presidentTick(s, T0, rng, (id) => id !== 'a');
    t = presidentTick(t, T0 + 3500, rng, (id) => id !== 'a');
    expect(t.turn).toBe('b');
  });
});

/** Round 2 with a president (a) and an asshole (c), and a vp (b) and vice (d)… */
function exchangeTable(): PresidentState {
  let s = table(
    { a: ['9h'], b: ['Td', '4c'], c: ['5c', '6d'], d: ['7c', '8c'] },
    { round: 1, rounds: 3 },
  );
  s = {
    ...s,
    stage: 'roundEnd',
    stageEndsAt: T0,
    titles: { a: 'president', b: 'vp', c: 'viceAsshole', d: 'asshole' },
    roundResult: { order: ['a', 'b', 'c', 'd'], titles: {}, points: {}, multiplier: 1 },
  };
  s = presidentTick(s, T0 + 1, seededRng(3));
  expect(s.stage).toBe('exchange');
  // Known hands for the test.
  return {
    ...s,
    hands: {
      a: ['4h', '5h', '6h', 'Kd'],
      b: ['4d', '5d', 'Qc'],
      c: ['7d', '8d'],
      d: ['2c', 'Xr', 'Ah', '5s'],
    },
  };
}

describe('the exchange', () => {
  it('pairs: president ↔ asshole 2 cards, vp ↔ vice asshole 1', () => {
    const s = exchangeTable();
    // 4 players: titles from the order; b is vp, c is vice asshole.
    expect(s.swaps!.map((x) => [x.top, x.bottom, x.need])).toEqual([
      ['a', 'd', 2],
      ['b', 'c', 1],
    ]);
  });

  it('the panel: ask by value, a miss flashes, then forced give', () => {
    let s = exchangeTable();
    s = act(s, 'a', { type: 'ask', power: 16 });
    expect(s.hands.a).toContain('Xr');
    s = act(s, 'a', { type: 'ask', power: 13 });
    expect(presidentPrivate(s, 'a')!.swap!.ask).toMatchObject({ power: 13, ok: false });
    expect(s.swaps![0].step).toBe('take');
    s = act(s, 'a', { type: 'ask', power: 15 });
    expect(s.swaps![0].step).toBe('give');
    expect(code(() => act(s, 'a', { type: 'give', cards: ['4h'] }))).toBe('BAD_CARDS');
    s = act(s, 'a', { type: 'give', cards: ['4h', '5h'] });
    expect(s.hands.d.sort()).toEqual(['4h', '5h', '5s', 'Ah'].sort());
    expect(s.swaps![0].step).toBe('done');
    expect(presidentPrivate(s, 'd')!.swap!.received).toEqual(['4h', '5h']);
  });

  it('negotiation: offer, veto (no second offer of that card), accept', () => {
    let s = exchangeTable();
    s = act(s, 'a', { type: 'mode', mode: 'veto' });
    expect(code(() => act(s, 'a', { type: 'ask', power: 16 }))).toBe('NOT_NOW');
    s = act(s, 'd', { type: 'offer', card: '5s' });
    expect(presidentPrivate(s, 'a')!.swap!.offer).toBe('5s');
    expect(presidentPublic(s, T0).exchange![0].offered).toBe(true);
    s = act(s, 'a', { type: 'veto' });
    expect(code(() => act(s, 'd', { type: 'offer', card: '5s' }))).toBe('VETOED');
    s = act(s, 'd', { type: 'offer', card: 'Ah' });
    s = act(s, 'a', { type: 'accept' });
    expect(s.hands.a).toContain('Ah');
    // Switch to the panel halfway.
    s = act(s, 'a', { type: 'mode', mode: 'panel' });
    s = act(s, 'a', { type: 'ask', power: 15 });
    expect(s.swaps![0].step).toBe('give');
  });

  it('when both pairs are done the 3s are thrown; out of time, it finishes itself', () => {
    let s = exchangeTable();
    s = presidentTick(s, T0 + PRES_EXCHANGE_SECONDS * 1000 + 10, rng);
    expect(s.stage).toBe('threes');
    // The president got the asshole's best two.
    expect(s.hands.a).toEqual(expect.arrayContaining(['Xr', '2c']));
    // The asshole is last, so the seat after them leads (a).
    s = presidentTick(s, s.stageEndsAt! + 1, rng);
    expect(s.turn).toBe('a');
  });

  it("nobody sees the asshole's cards, and the offered card is the top's secret", () => {
    let s = exchangeTable();
    s = act(s, 'a', { type: 'mode', mode: 'veto' });
    s = act(s, 'd', { type: 'offer', card: 'Ah' });
    const pub = JSON.stringify(presidentPublic(s, T0));
    for (const c of ['2c', 'Xr', 'Ah', '5s', 'Kd', 'Qc']) expect(pub).not.toContain(`"${c}"`);
    expect(presidentPrivate(s, 'b')!.swap!.offer).toBeNull();
  });
});

describe('a whole session', () => {
  for (const n of [3, 4, 6, 8]) {
    it(`an evening with ${n} players: balanced, every round played`, () => {
      const { final } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        1,
        900 + n,
        { config: { chooser: 'host', gamePool: ['president', 'crash'] }, vote: () => 'president' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
    });
  }

  it('a session with every phone asleep still reaches the end', () => {
    let s = startPresident(['a', 'b', 'c', 'd'], T0, rng, 3);
    let now = T0;
    for (let i = 0; i < 20_000 && !s.done; i++) {
      now += 500;
      s = presidentTick(s, now, rng, () => false);
    }
    expect(s.done).toBe(true);
    expect(s.round).toBe(3);
    expect(Object.values(s.scores).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(presidentModule.outcome(s)).toMatchObject({ kind: 'prize' });
  });

  it('the round-end screen moves to the next round', () => {
    let s = table({ a: ['9h'], b: ['Td', '4c'], c: ['5c', '6d'] }, { rounds: 2 });
    s = act(s, 'a', { type: 'play', cards: ['9h'] });
    s = act(s, 'b', { type: 'play', cards: ['Td'] });
    s = act(s, 'c', { type: 'pass' });
    s = act(s, 'b', { type: 'play', cards: ['4c'] });
    s = presidentTick(s, T0 + PRES_ROUND_END_SECONDS * 1000 + 1, rng);
    expect(s.round).toBe(2);
    expect(s.stage).toBe('exchange');
  });
});

describe('the same value skips (stage 10)', () => {
  it('the same value is allowed and the next player loses the turn', () => {
    const hands = { a: ['7s', 'Kd'], b: ['7h', 'Qd'], c: ['9s', 'Jd'], d: ['Ts', '4d'] };
    let s = act(table(hands), 'a', { type: 'play', cards: ['7s'] });
    expect(s.turn).toBe('b');
    expect(presidentPrivate(s, 'b')?.playable).toContain('7h');
    s = act(s, 'b', { type: 'play', cards: ['7h'] });
    expect(s.skip).toMatchObject({ by: 'b', skipped: 'c' });
    expect(s.turn).toBe('d');
    expect(presidentPublic(s, T0).skip?.skipped).toBe('c');
  });

  it('two left: the same value comes straight back and the player leads', () => {
    const hands = { a: ['7s', 'Kd'], b: ['7h', 'Qd'] };
    let s = act(table(hands), 'a', { type: 'play', cards: ['7s'] });
    s = act(s, 'b', { type: 'play', cards: ['7h'] });
    expect(s.top).toBeNull();
    expect(s.turn).toBe('b');
  });
});
