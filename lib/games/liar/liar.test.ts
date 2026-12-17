import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  LIAR_ASLEEP_TURN_SECONDS,
  LIAR_BIG_TABLE_DICE,
  LIAR_MAX_SEATS,
  LIAR_REVEAL_SECONDS,
  LIAR_ROLL_SECONDS,
  LIAR_START_DICE,
  LIAR_TURN_SECONDS,
  LIAR_INTRO_SECONDS,
} from '@/lib/economy/config';
import { GAME_CATALOG } from '@/lib/evening/games';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';
import {
  countFor,
  getValidBids,
  isLegalBid,
  liarAction,
  liarModule,
  liarPublic,
  liarScores,
  liarTick,
  minimalBid,
  startLiar,
  type LiarState,
} from './module';

const NORMAL = { palifico: false, totalDice: 20 };
const T0 = 1_000_000;

/** A game in the bidding stage with the dice we choose. */
function table(dice: Record<string, number[]>, extra: Partial<LiarState> = {}): LiarState {
  const ids = Object.keys(dice);
  const s = startLiar(ids, T0, seededRng(1));
  return {
    ...s,
    stage: 'bidding',
    stageEndsAt: null,
    round: 1,
    dice,
    turn: ids[0],
    turnEndsAt: T0 + LIAR_TURN_SECONDS * 1000,
    ...extra,
  };
}

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
}

describe('legal bids', () => {
  it('nobody opens on the jokers (1) in a normal round', () => {
    expect(isLegalBid(null, { count: 3, face: 1 }, NORMAL)).toBe(false);
    expect(isLegalBid(null, { count: 1, face: 2 }, NORMAL)).toBe(true);
  });

  it('raise: more of the same, same count higher face, or more of any face', () => {
    const cur = { count: 4, face: 3 };
    expect(isLegalBid(cur, { count: 5, face: 3 }, NORMAL)).toBe(true);
    expect(isLegalBid(cur, { count: 4, face: 5 }, NORMAL)).toBe(true);
    expect(isLegalBid(cur, { count: 5, face: 2 }, NORMAL)).toBe(true);
    expect(isLegalBid(cur, { count: 4, face: 2 }, NORMAL)).toBe(false);
    expect(isLegalBid(cur, { count: 4, face: 3 }, NORMAL)).toBe(false);
    expect(isLegalBid(cur, { count: 3, face: 6 }, NORMAL)).toBe(false);
  });

  it('to the jokers: half the count, rounded up', () => {
    expect(isLegalBid({ count: 7, face: 4 }, { count: 4, face: 1 }, NORMAL)).toBe(true);
    expect(isLegalBid({ count: 7, face: 4 }, { count: 3, face: 1 }, NORMAL)).toBe(false);
    expect(isLegalBid({ count: 6, face: 4 }, { count: 3, face: 1 }, NORMAL)).toBe(true);
    expect(isLegalBid({ count: 1, face: 6 }, { count: 1, face: 1 }, NORMAL)).toBe(true);
  });

  it('from the jokers: double plus one', () => {
    expect(isLegalBid({ count: 3, face: 1 }, { count: 7, face: 2 }, NORMAL)).toBe(true);
    expect(isLegalBid({ count: 3, face: 1 }, { count: 6, face: 6 }, NORMAL)).toBe(false);
    expect(isLegalBid({ count: 3, face: 1 }, { count: 4, face: 1 }, NORMAL)).toBe(true);
    expect(isLegalBid({ count: 3, face: 1 }, { count: 3, face: 1 }, NORMAL)).toBe(false);
  });

  it('never more than the dice on the table', () => {
    expect(isLegalBid(null, { count: 21, face: 5 }, NORMAL)).toBe(false);
    // After 20 sixes only jokers are left: 10–20 ones.
    expect(getValidBids({ count: 20, face: 6 }, NORMAL).every((b) => b.face === 1)).toBe(true);
    expect(getValidBids({ count: 20, face: 1 }, NORMAL)).toEqual([]);
    expect(minimalBid({ count: 20, face: 1 }, NORMAL)).toBeNull();
  });

  it('every bid getValidBids returns is legal, and nothing legal is missing', () => {
    const rules = { palifico: false, totalDice: 8 };
    for (const cur of [null, { count: 2, face: 3 }, { count: 3, face: 1 }, { count: 8, face: 6 }]) {
      const all = getValidBids(cur, rules);
      for (let face = 1; face <= 6; face++)
        for (let count = 0; count <= 9; count++)
          expect(all.some((b) => b.count === count && b.face === face)).toBe(
            isLegalBid(cur, { count, face }, rules),
          );
    }
  });

  it('blind round: no bids on 1, a plain raise', () => {
    const pal = { palifico: true, totalDice: 12 };
    expect(isLegalBid(null, { count: 1, face: 1 }, pal)).toBe(false);
    expect(isLegalBid(null, { count: 1, face: 2 }, pal)).toBe(true);
    expect(isLegalBid({ count: 2, face: 4 }, { count: 3, face: 4 }, pal)).toBe(true);
    expect(isLegalBid({ count: 2, face: 4 }, { count: 2, face: 5 }, pal)).toBe(true);
    expect(isLegalBid({ count: 2, face: 4 }, { count: 3, face: 1 }, pal)).toBe(false);
    expect(isLegalBid({ count: 2, face: 4 }, { count: 2, face: 3 }, pal)).toBe(false);
  });

  it('the suggested raise is one more of the same face', () => {
    expect(minimalBid({ count: 3, face: 4 }, NORMAL)).toEqual({ count: 4, face: 4 });
    expect(minimalBid({ count: 2, face: 1 }, NORMAL)).toEqual({ count: 3, face: 1 });
    expect(minimalBid({ count: 5, face: 6 }, { palifico: true, totalDice: 12 })).toEqual({
      count: 6,
      face: 6,
    });
    // Nothing more of that face on the table: the next legal step.
    expect(minimalBid({ count: 20, face: 3 }, NORMAL)).toEqual({ count: 20, face: 4 });
  });
});

describe('counting and calls', () => {
  const dice = { a: [1, 3, 3, 5, 6], b: [1, 1, 2, 3, 4], c: [6, 6, 3, 2, 2] };

  it('jokers count in a normal round, not on 1s and not in a last-die round', () => {
    expect(countFor(dice, 3, true)).toBe(7);
    expect(countFor(dice, 3, false)).toBe(4);
    expect(countFor(dice, 1, true)).toBe(3);
  });

  it('"צ\'יט!" on a true bid: the caller loses a die', () => {
    let s = table(dice);
    s = liarAction(s, 'a', { type: 'bid', count: 7, face: 3 }, T0);
    expect(s.turn).toBe('b');
    s = liarAction(s, 'b', { type: 'dudo' }, T0 + 10);
    expect(s.stage).toBe('reveal');
    expect(s.reveal).toMatchObject({ kind: 'dudo', actual: 7, loser: 'b', gainer: null });
    expect(s.dice.b).toHaveLength(4);
    expect(s.nextStarter).toBe('b');
  });

  it('"צ\'יט!" on a false bid: the bidder loses a die', () => {
    let s = table(dice);
    s = liarAction(s, 'a', { type: 'bid', count: 8, face: 3 }, T0);
    s = liarAction(s, 'b', { type: 'dudo' }, T0 + 10);
    expect(s.reveal?.loser).toBe('a');
    expect(s.dice.a).toHaveLength(4);
  });

  it('only the player in turn calls "צ\'יט!", and only on a bid', () => {
    const s = table(dice);
    expect(code(() => liarAction(s, 'a', { type: 'dudo' }, T0))).toBe('NO_BID');
    const s2 = liarAction(s, 'a', { type: 'bid', count: 2, face: 3 }, T0);
    expect(code(() => liarAction(s2, 'c', { type: 'dudo' }, T0))).toBe('NOT_YOUR_TURN');
    expect(code(() => liarAction(s2, 'c', { type: 'bid', count: 3, face: 3 }, T0))).toBe(
      'NOT_YOUR_TURN',
    );
    expect(code(() => liarAction(s2, 'b', { type: 'bid', count: 2, face: 2 }, T0))).toBe(
      'ILLEGAL_BID',
    );
  });

  it('"בול!" exactly right: the bidder loses two dice; wrong: the caller loses one', () => {
    let s = table(dice);
    s = liarAction(s, 'a', { type: 'bid', count: 7, face: 3 }, T0);
    s = liarAction(s, 'b', { type: 'calza' }, T0 + 5);
    expect(s.reveal).toMatchObject({ kind: 'calza', actual: 7, loser: 'a', lost: 2 });
    expect(s.dice.a).toHaveLength(3);
    expect(s.dice.b).toHaveLength(5);

    let wrong = table(dice);
    wrong = liarAction(wrong, 'a', { type: 'bid', count: 6, face: 3 }, T0);
    wrong = liarAction(wrong, 'b', { type: 'calza' }, T0 + 5);
    expect(wrong.reveal).toMatchObject({ loser: 'b', lost: 1 });
    expect(wrong.dice.b).toHaveLength(4);

    // A bidder with a single die is simply out.
    let one = table({ a: [3], b: [3, 4], c: [5, 5] });
    one = liarAction(one, 'a', { type: 'bid', count: 2, face: 3 }, T0);
    one = liarAction(one, 'b', { type: 'calza' }, T0 + 5);
    expect(one.dice.a).toHaveLength(0);
    expect(one.outOrder).toEqual(['a']);
  });

  it('"בול!": only the player right after the bidder, also with two left', () => {
    let s = table(dice);
    s = liarAction(s, 'a', { type: 'bid', count: 2, face: 3 }, T0);
    expect(code(() => liarAction(s, 'a', { type: 'calza' }, T0))).toBe('NOT_YOUR_TURN');
    expect(code(() => liarAction(s, 'c', { type: 'calza' }, T0))).toBe('NOT_YOUR_TURN');
    let two = table({ a: [1, 2], b: [3, 4] });
    two = liarAction(two, 'a', { type: 'bid', count: 1, face: 3 }, T0);
    expect(liarAction(two, 'b', { type: 'calza' }, T0).stage).toBe('reveal');
  });
});

describe('rounds', () => {
  it('first time down to one die (more than two in): a last-die round, they start', () => {
    let s = table({ a: [2, 2], b: [3, 3, 3], c: [4, 4, 4] });
    s = liarAction(s, 'a', { type: 'bid', count: 5, face: 6 }, T0);
    s = liarAction(s, 'b', { type: 'dudo' }, T0);
    expect(s.dice.a).toHaveLength(1);
    expect(s.nextPalifico).toBe('a');
    s = liarTick(s, T0 + LIAR_REVEAL_SECONDS * 1000, seededRng(2));
    expect(s.stage).toBe('roll');
    expect(s.palifico).toEqual({ by: 'a', face: null });
    expect(s.turn).toBe('a');
    s = liarTick(s, T0 + (LIAR_REVEAL_SECONDS + LIAR_ROLL_SECONDS) * 1000, seededRng(2));
    expect(s.stage).toBe('bidding');
    // A blind round: only the one-die player sees their dice.
    expect(liarModule.privateView(s, 'a', T0)!.dice).toHaveLength(1);
    expect(liarModule.privateView(s, 'b', T0)).toMatchObject({ dice: null, blind: true });
    expect(code(() => liarAction(s, 'a', { type: 'bid', count: 1, face: 1 }, T0 + 20_000))).toBe(
      'ILLEGAL_BID',
    );
    s = liarAction(s, 'a', { type: 'bid', count: 1, face: 3 }, T0 + 20_000);
    s = liarAction(s, 'b', { type: 'bid', count: 1, face: 5 }, T0 + 20_000);
    // No jokers this round: 1s count for nothing.
    s = liarAction(s, 'c', { type: 'dudo' }, T0 + 21_000);
    expect(s.reveal?.jokers).toBe(false);
    expect(s.reveal?.actual).toBe(countFor(s.reveal!.dice, 5, false));
    // After the call everyone sees their dice again.
    expect(liarModule.privateView(s, 'b', T0)!.blind).toBe(false);
  });

  it('only once per player, and not with two players left', () => {
    let s = table({ a: [2, 2], b: [3, 3] }, { palificoUsed: [] });
    s = liarAction(s, 'a', { type: 'bid', count: 3, face: 6 }, T0);
    s = liarAction(s, 'b', { type: 'dudo' }, T0);
    expect(s.dice.a).toHaveLength(1);
    expect(s.nextPalifico).toBeNull();

    let t = table({ a: [2, 2], b: [3, 3, 3], c: [4, 4] }, { palificoUsed: ['a'] });
    t = liarAction(t, 'a', { type: 'bid', count: 6, face: 6 }, T0);
    t = liarAction(t, 'b', { type: 'dudo' }, T0);
    expect(t.nextPalifico).toBeNull();
  });

  it('losing the last die: out of the game, the next one starts, the last one wins', () => {
    let s = table({ a: [2], b: [3, 3], c: [4] }, { palificoUsed: ['a', 'c'] });
    s = liarAction(s, 'a', { type: 'bid', count: 4, face: 6 }, T0);
    s = liarAction(s, 'b', { type: 'dudo' }, T0);
    expect(s.dice.a).toHaveLength(0);
    expect(s.outOrder).toEqual(['a']);
    expect(s.nextStarter).toBe('b');
    s = liarTick(s, T0 + LIAR_REVEAL_SECONDS * 1000, seededRng(3));
    expect(s.stage).toBe('roll');
    expect(liarPublic(s, T0).seats.find((x) => x.id === 'a')?.out).toBe(true);
    // Play b against c until one is left.
    s = { ...s, stage: 'bidding', dice: { a: [], b: [5, 5], c: [2] }, turn: 'b' };
    s = liarAction(s, 'b', { type: 'bid', count: 3, face: 6 }, T0 + 10_000);
    expect(s.turn).toBe('c'); // a is skipped
    s = liarAction(s, 'c', { type: 'dudo' }, T0 + 11_000);
    s = { ...s, dice: { ...s.dice, c: [] }, outOrder: ['a', 'c'] };
    s = liarTick(s, T0 + 11_000 + LIAR_REVEAL_SECONDS * 1000, seededRng(3));
    expect(s.stage).toBe('over');
    expect(s.winner).toBe('b');
    expect(liarScores(s)).toEqual({ a: 1, c: 2, b: 3 });
  });

  it('the turn timer makes the smallest raise, or "צ\'יט!" when none is left', () => {
    let s = table({ a: [2, 2], b: [3, 3] });
    s = liarTick(s, T0 + LIAR_TURN_SECONDS * 1000, seededRng(4));
    expect(s.bid).toEqual({ by: 'a', count: 1, face: 2 });
    s = liarAction(s, 'b', { type: 'bid', count: 4, face: 1 }, T0 + 30_000);
    s = liarTick(s, s.turnEndsAt!, seededRng(4));
    expect(s.stage).toBe('reveal');
    expect(s.reveal?.kind).toBe('dudo');
  });

  it('a sleeping turn holder is not waited for', () => {
    let s = table({ a: [2, 2], b: [3, 3], c: [5] });
    const asleep = (id: string) => id !== 'a';
    s = liarTick(s, T0 + 100, seededRng(5), asleep);
    expect(s.bid).toBeNull();
    s = liarTick(s, T0 + 100 + LIAR_ASLEEP_TURN_SECONDS * 1000, seededRng(5), asleep);
    expect(s.bid?.by).toBe('a');
  });
});

describe('secrets and the table', () => {
  it('no dice in the public view before a call; every cup after it', () => {
    let s = startLiar(['a', 'b', 'c'], T0, seededRng(7));
    s = liarTick(s, T0 + LIAR_INTRO_SECONDS * 1000, seededRng(7));
    s = liarTick(s, T0 + (LIAR_INTRO_SECONDS + LIAR_ROLL_SECONDS) * 1000, seededRng(7));
    expect(s.stage).toBe('bidding');
    const pub = JSON.stringify(liarPublic(s, T0));
    expect(pub).not.toContain(JSON.stringify(s.dice.a));
    expect(liarPublic(s, T0).reveal).toBeNull();
    expect(liarModule.privateView(s, 'a', T0)?.dice).toEqual(s.dice.a);
    expect(liarModule.privateView(s, 'b', T0)?.dice).not.toBeNull();
    const id = s.turn!;
    s = liarAction(s, id, { type: 'bid', count: 1, face: 2 }, T0 + 9000);
    s = liarAction(s, s.turn!, { type: 'dudo' }, T0 + 9500);
    expect(liarPublic(s, T0).reveal?.dice.a).toHaveLength(LIAR_START_DICE);
  });

  it('up to 8 seats (fewer dice from 7), the rest watch', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `p${i}`);
    const s = startLiar(ids, T0, seededRng(8));
    expect(s.playerIds).toHaveLength(LIAR_MAX_SEATS);
    expect(s.watchers).toEqual(['p8', 'p9']);
    expect(s.dice.p0).toHaveLength(LIAR_BIG_TABLE_DICE);
    expect(liarModule.privateView(s, 'p9', T0)).toEqual({ dice: null, myTurn: false });
  });

  it('random games always end, with dice only ever going down by one per call', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const ids = Array.from({ length: 2 + (seed % 7) }, (_, i) => `p${i}`);
      let s = startLiar(ids, T0, rng);
      let now = T0;
      for (let step = 0; step < 5000 && !s.done; step++) {
        const before = Object.values(s.dice).reduce((n, d) => n + d.length, 0);
        const d = liarModule.nextDeadline(s);
        if (s.stage === 'bidding' && s.turn && rng() < 0.8) {
          const opts = getValidBids(s.bid, {
            palifico: !!s.palifico,
            totalDice: Object.values(s.dice).reduce((n, x) => n + x.length, 0),
          });
          const r = rng();
          const action =
            s.bid && (r < 0.3 || !opts.length)
              ? { type: 'dudo' }
              : { type: 'bid', ...opts[Math.floor(rng() * Math.min(4, opts.length))] };
          s = liarAction(s, s.turn, action, now);
        } else {
          now = Math.max(now + 1, d ?? now + 1000);
          s = liarTick(s, now, rng);
        }
        const after = Object.values(s.dice).reduce((n, x) => n + x.length, 0);
        expect(before - after).toBeLessThanOrEqual(1);
      }
      expect(s.done).toBe(true);
      const scores = Object.values(liarScores(s));
      expect(Math.max(...scores)).toBe(ids.length);
    }
  });
});

describe('שקרן! in an evening', () => {
  for (const n of [2, 5, 8, 11]) {
    it(`${n} players: balanced, a prize is paid`, () => {
      const { final, history } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        2,
        900 + n,
        { config: { chooser: 'host', gamePool: ['liar', 'crash'] }, vote: () => 'liar' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(final.economy.ledger.some((e) => e.type === 'trivia_prize')).toBe(true);
      for (const s of history.filter((h) => h.phase === 'playing').slice(0, 40))
        expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    });
  }

  it('in the board games row, from 2 players', () => {
    expect(GAME_CATALOG.liar.category).toBe('board');
    expect(GAME_CATALOG.liar.minPlayers).toBe(2);
  });
});
