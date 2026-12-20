import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { CHEAT_CALL_SECONDS, CHEAT_HAND, CHEAT_REVEAL_SECONDS } from '@/lib/economy/config';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import {
  allowedRanks,
  cheatAction,
  cheatModule,
  cheatPublic,
  cheatTick,
  startCheat,
  type CheatState,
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

function table(hands: Record<string, string[]>, extra: Partial<CheatState> = {}): CheatState {
  const ids = Object.keys(hands);
  const s = startCheat(ids, T0, seededRng(1));
  return {
    ...s,
    stage: 'turn',
    stageEndsAt: null,
    hands,
    stock: ['9c', 'Tc'],
    turn: ids[0],
    turnEndsAt: T0 + 30_000,
    ...extra,
  };
}

const HANDS = { a: ['7s', '7h', '2c', 'Kd'], b: ['8s', '6h', 'Ac'], c: ['Qs', 'Jh', '5d'] };

describe('declarations', () => {
  it('fresh pile: any rank; then one below or one above, with a wrap', () => {
    expect(allowedRanks(null)).toHaveLength(13);
    expect(allowedRanks(7)).toEqual([6, 8]);
    expect(allowedRanks(1)).toEqual([13, 2]);
    expect(allowedRanks(13)).toEqual([12, 1]);
  });

  it('turn order and legal declarations', () => {
    let s = cheatAction(table(HANDS), 'a', { type: 'play', cards: ['7s', '7h'], rank: 7 }, T0);
    // Stage 10: straight to the next player (no shared call window).
    expect(s.stage).toBe('turn');
    expect(s.hands.a).toEqual(['2c', 'Kd']);
    expect(s.turn).toBe('b');
    expect(code(() => cheatAction(s, 'b', { type: 'play', cards: ['8s'], rank: 9 }, T0))).toBe(
      'BAD_RANK',
    );
    expect(code(() => cheatAction(s, 'c', { type: 'play', cards: ['Qs'], rank: 8 }, T0))).toBe(
      'NOT_YOUR_TURN',
    );
    s = cheatAction(s, 'b', { type: 'play', cards: ['8s'], rank: 8 }, T0);
    expect(s.current).toBe(8);
  });

  it('drawing from the stock passes the turn', () => {
    const s = cheatAction(table(HANDS), 'a', { type: 'draw' }, T0);
    expect(s.hands.a).toContain('9c');
    expect(s.turn).toBe('b');
    expect(s.lastDraw?.by).toBe('a');
  });
});

describe('calls', () => {
  it('a lie: the liar takes the pile', () => {
    let s = cheatAction(table(HANDS), 'a', { type: 'play', cards: ['2c'], rank: 7 }, T0);
    expect(code(() => cheatAction(s, 'a', { type: 'call' }, T0))).toBe('OWN_PLAY');
    // Only the next player (b) may call, not c.
    expect(code(() => cheatAction(s, 'c', { type: 'call' }, T0))).toBe('NOT_YOUR_TURN');
    s = cheatAction(s, 'b', { type: 'call' }, T0);
    expect(s.call).toMatchObject({ lied: true, taker: 'a', cards: ['2c'] });
    expect(s.hands.a).toContain('2c');
    expect(s.pile).toEqual([]);
    s = cheatTick(s, T0 + CHEAT_REVEAL_SECONDS * 1000);
    expect(s.turn).toBe('b');
    expect(s.current).toBeNull();
  });

  it('the caller may call any time in their turn, not after it', () => {
    let s = cheatAction(table(HANDS), 'a', { type: 'play', cards: ['2c'], rank: 7 }, T0);
    expect(cheatModule.privateView(s, 'b', T0)?.canCall).toBe(true);
    expect(cheatModule.privateView(s, 'c', T0)?.canCall).toBe(false);
    const late = cheatAction(s, 'b', { type: 'call' }, T0 + 25_000);
    expect(late.call?.lied).toBe(true);
    s = cheatAction(s, 'b', { type: 'play', cards: ['8s'], rank: 8 }, T0 + 2000);
    // b played: a's play is closed, c may call only b's.
    expect(s.open?.by).toBe('b');
    s = cheatAction(s, 'c', { type: 'call' }, T0 + 3000);
    expect(s.call?.target).toBe('b');
  });

  it('the truth: the caller takes the pile', () => {
    let s = cheatAction(table(HANDS), 'a', { type: 'play', cards: ['7s', '7h'], rank: 7 }, T0);
    s = cheatAction(s, 'b', { type: 'call' }, T0);
    expect(s.call).toMatchObject({ lied: false, taker: 'b' });
    expect(s.hands.b).toEqual(expect.arrayContaining(['7s', '7h']));
  });

  it('the last card wins only if not caught', () => {
    const hands = { a: ['7s'], b: ['8s', '6h'], c: ['Qs'] };
    const up = cheatAction(table(hands), 'a', { type: 'play', cards: ['7s'], rank: 5 }, T0);
    expect(cheatPublic(up, T0).lastCard).toBe('a');
    expect(code(() => cheatAction(up, 'b', { type: 'play', cards: ['8s'], rank: 6 }, T0))).toBe(
      'LAST_CARD',
    );
    const won = cheatTick(up, T0 + CHEAT_CALL_SECONDS * 1000);
    expect(won.stage).toBe('over');
    expect(won.winner).toBe('a');
    expect(cheatAction(up, 'b', { type: 'pass' }, T0).winner).toBe('a');
    const caught = cheatAction(
      cheatAction(table(hands), 'a', { type: 'play', cards: ['7s'], rank: 5 }, T0),
      'b',
      { type: 'call' },
      T0,
    );
    expect(cheatTick(caught, T0 + CHEAT_REVEAL_SECONDS * 1000).stage).toBe('turn');
  });
});

describe('secrets and the loop', () => {
  it('face-down cards never in the public view', () => {
    let s = startCheat(['a', 'b', 'c', 'd'], T0, seededRng(7));
    expect(Object.values(s.hands).every((h) => h.length === CHEAT_HAND)).toBe(true);
    s = cheatTick(s, T0 + 10_000);
    const by = s.turn!;
    s = cheatAction(s, by, { type: 'play', cards: s.hands[by].slice(0, 2), rank: 4 }, T0);
    const pub = JSON.stringify(cheatPublic(s, T0));
    for (const c of s.pile) expect(pub).not.toContain(`"${c}"`);
    for (const h of Object.values(s.hands)) for (const c of h) expect(pub).not.toContain(`"${c}"`);
    expect(cheatModule.privateView(s, by, T0)?.canCall).toBe(false);
    expect(cheatModule.privateView(s, s.turn!, T0)?.canCall).toBe(true);
  });

  it('two decks for 7 players', () => {
    const s = startCheat(['a', 'b', 'c', 'd', 'e', 'f', 'g'], T0, seededRng(1));
    expect(s.stock.length).toBe(104 - 7 * CHEAT_HAND);
  });

  for (const n of [3, 6, 8, 11]) {
    it(`an evening with ${n} players: balanced`, () => {
      const { final } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        2,
        700 + n,
        { config: { chooser: 'host', gamePool: ['cheat', 'crash'] }, vote: () => 'cheat' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
    });
  }
});
