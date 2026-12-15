import { describe, expect, it } from 'vitest';
import { seeded } from '@/lib/evening/simulate';
import { pokerBotMove } from './bot';
import { newDeck } from './cards';
import {
  legalActions,
  pokerAction,
  PokerError,
  PokerState,
  startHand,
  startPoker,
  tableChips,
  tickPoker,
} from './engine';

const always = () => true;
const T0 = 1_000_000;

/** Fast-forward through timed steps (deal, street pauses, run-out, showdown) until someone must act. */
function settle(s: PokerState, now = T0): PokerState {
  for (let i = 0; i < 50 && s.step !== 'betting' && !s.done; i++) {
    if (s.step === 'showdown') return s;
    s = tickPoker(s, s.stepEndsAt ?? now, seeded(1), always);
  }
  return s;
}

/** Replace the hole cards and the coming board (burns included) of the current hand. */
function rig(s: PokerState, holes: Record<string, string>, board: string): PokerState {
  const b = board.split(' ');
  const used = new Set([...Object.values(holes).flatMap((h) => h.split(' ')), ...b]);
  const filler = newDeck().filter((c) => !used.has(c));
  const deck = [filler[0], b[0], b[1], b[2], filler[1], b[3], filler[2], b[4], ...filler.slice(3)];
  return {
    ...s,
    deck,
    seats: s.seats.map((seat) =>
      holes[seat.id] ? { ...seat, hole: holes[seat.id].split(' ') } : seat,
    ),
  };
}

const toActId = (s: PokerState) => (s.toAct === null ? null : s.seats[s.toAct].id);
const seat = (s: PokerState, id: string) => s.seats.find((x) => x.id === id)!;
const act = (s: PokerState, action: Parameters<typeof pokerAction>[2]) =>
  pokerAction(s, toActId(s)!, action, T0);

/** A 3-handed table with a fixed button on seat "a" (start puts it on rng-chosen seat). */
function table3(stacks: Record<string, number> = { a: 400, b: 400, c: 400 }): PokerState {
  let s = startPoker(['a', 'b', 'c'], stacks, T0, seeded(3));
  // Re-deal with the button on "a": button before startHand = c (index 2) → moves to a.
  s = startHand(
    {
      ...s,
      handNo: 0,
      button: 2,
      seats: s.seats.map((x) => ({ ...x, stack: stacks[x.id], bet: 0, total: 0 })),
    },
    T0,
    seeded(4),
  );
  return s;
}

describe('poker hand engine', () => {
  it('posts the blinds, deals 2 cards each and starts left of the big blind', () => {
    const s = settle(table3());
    expect(s.blinds).toEqual({ sb: 5, bb: 10 });
    expect(seat(s, 'b').bet).toBe(5);
    expect(seat(s, 'c').bet).toBe(10);
    expect(s.seats.every((x) => x.hole.length === 2)).toBe(true);
    expect(toActId(s)).toBe('a');
    expect(new Set([...s.seats.flatMap((x) => x.hole), ...s.deck]).size).toBe(52);
  });

  it('heads-up: the button posts the small blind and acts first preflop, last after', () => {
    let s = startPoker(['a', 'b'], { a: 200, b: 200 }, T0, seeded(9));
    s = settle(s);
    const btn = s.seats[s.button].id;
    expect(s.seats[s.sbSeat].id).toBe(btn);
    expect(toActId(s)).toBe(btn);
    s = act(s, { type: 'call' });
    s = act(s, { type: 'check' }); // big blind checks: flop
    s = settle(s);
    expect(s.street).toBe('flop');
    expect(toActId(s)).not.toBe(btn);
  });

  it('min raise = the previous raise; bigger raises raise the minimum', () => {
    let s = settle(table3());
    expect(() => act(s, { type: 'raise', amount: 15 })).toThrow(PokerError);
    s = act(s, { type: 'raise', amount: 30 }); // raise of 20
    let legal = legalActions(s, s.toAct!);
    expect(legal.minRaiseTo).toBe(50);
    s = act(s, { type: 'raise', amount: 80 }); // raise of 50
    legal = legalActions(s, s.toAct!);
    expect(legal.minRaiseTo).toBe(130);
  });

  it('a short all-in does not reopen the betting for those who already acted', () => {
    // a (button) has plenty; b (sb) has 40 in total.
    let s = settle(table3({ a: 400, b: 40, c: 400 }));
    s = act(s, { type: 'raise', amount: 30 }); // a: raise to 30 (raise of 20)
    s = act(s, { type: 'allin' }); // b: all-in to 40: only +10, a short raise
    s = act(s, { type: 'call' }); // c calls 40 (c had not acted on the raise: may raise, chose call)
    expect(toActId(s)).toBe('a');
    const legal = legalActions(s, s.toAct!);
    expect(legal.callAmount).toBe(10);
    expect(legal.canRaise).toBe(false);
    expect(() => act(s, { type: 'raise', amount: 100 })).toThrow(PokerError);
    s = act(s, { type: 'call' });
    expect(s.street === 'preflop' && s.step === 'betting').toBe(false);
  });

  it('a full all-in raise reopens the betting', () => {
    let s = settle(table3({ a: 400, b: 60, c: 400 }));
    s = act(s, { type: 'raise', amount: 30 });
    s = act(s, { type: 'allin' }); // 60: +30 ≥ 20, a full raise
    s = act(s, { type: 'call' });
    expect(toActId(s)).toBe('a');
    expect(legalActions(s, s.toAct!).canRaise).toBe(true);
  });

  it('everyone folds: the last player wins without a showdown and may show', () => {
    let s = settle(table3());
    s = act(s, { type: 'fold' });
    s = act(s, { type: 'fold' });
    expect(s.step).toBe('showdown');
    expect(s.lastHand?.showdown).toBe(false);
    expect(s.lastHand?.won).toEqual({ c: 15 });
    expect(seat(s, 'c').stack).toBe(405);
    expect(s.stats.a.preflopFolds).toBe(1);
    s = pokerAction(s, 'c', { type: 'show' }, T0);
    expect(s.shown).toEqual(['c']);
    expect(() => pokerAction(s, 'a', { type: 'show' }, T0)).toThrow(PokerError);
  });

  it('three all-ins in one hand: main pot and two side pots to the right players', () => {
    let s = table3({ a: 100, b: 200, c: 300 });
    s = rig(
      s,
      { a: 'Ac Ad', b: 'Kc Kd', c: 'Qc Qd' },
      '2h 7s 9d 3c 4h', // nothing on the board: aces > kings > queens
    );
    s = settle(s);
    s = act(s, { type: 'allin' }); // a 100
    s = act(s, { type: 'allin' }); // b 200
    s = act(s, { type: 'allin' }); // c 300 (only 200 can be called)
    expect(s.runout).toBe(true);
    s = settle(s);
    expect(s.step).toBe('showdown');
    const pots = s.lastHand!.pots;
    expect(pots.map((p) => p.amount)).toEqual([300, 200]); // c's extra 100 was never called
    expect(pots.map((p) => p.winners)).toEqual([['a'], ['b']]);
    expect(seat(s, 'a').stack).toBe(300);
    expect(seat(s, 'b').stack).toBe(200);
    expect(seat(s, 'c').stack).toBe(100);
    expect(s.lastHand!.pots[0].handName).toBe('זוג אסים');
  });

  it('a split pot gives the odd chip to the first winner left of the button', () => {
    let s = table3({ a: 400, b: 400, c: 400 });
    // b and c both play the board's straight; a folds the small blind... a is the button here.
    s = rig(s, { a: '2c 3d', b: '4c 5d', c: '4h 5s' }, '9h Td Jc Qs Kh');
    s = settle(s);
    s = act(s, { type: 'call' }); // a calls 10
    s = act(s, { type: 'fold' }); // b (sb) folds: 5 dead
    s = act(s, { type: 'check' }); // c (bb)
    // a and c check down: both play the board straight → split 25 → odd chip.
    while (s.step !== 'showdown') {
      s = settle(s);
      if (s.step === 'betting') s = act(s, { type: 'check' });
    }
    expect(s.lastHand!.pots[0].winners.sort()).toEqual(['a', 'c']);
    // Left of the button (a) is b (folded), then c: c gets the odd chip.
    expect(s.lastHand!.won).toEqual({ a: 12, c: 13 });
  });

  it('a player with less than the big blind posts all-in and can still win only what they matched', () => {
    let s = table3({ a: 400, b: 400, c: 6 }); // c is the big blind with 6 chips
    s = rig(s, { a: '2c 7d', b: '3c 8d', c: 'Ac Ad' }, '9h Td Jc 2s 4h');
    s = settle(s);
    expect(seat(s, 'c').allIn).toBe(true);
    expect(seat(s, 'c').bet).toBe(6);
    s = act(s, { type: 'call' }); // a calls the 10 bet
    s = act(s, { type: 'call' }); // b
    while (s.step !== 'showdown') {
      s = settle(s);
      if (s.step === 'betting') s = act(s, { type: 'check' });
    }
    // c wins the main pot 6×3 = 18; the side pot (4+4) goes to the best of a/b.
    expect(s.lastHand!.won.c).toBe(18);
    expect(tableChips(s)).toBe(806);
  });

  it('a timeout checks when possible, otherwise folds; a pre-action plays at once', () => {
    let s = settle(table3());
    s = tickPoker(s, s.turnEndsAt!, seeded(1), always); // a: must call 10 → fold
    expect(seat(s, 'a').folded).toBe(true);
    s = pokerAction(s, 'c', { type: 'pre', pre: 'check_fold' }, T0);
    s = act(s, { type: 'call' }); // b completes
    s = tickPoker(s, T0 + 1, seeded(1), always); // c: pre-action check closes the street
    expect(s.step).toBe('between');
    expect(s.preActions).toEqual({});
  });

  it('a disconnected player to act is played (check/fold) after a short grace', () => {
    let s = settle(table3());
    const off = (id: string) => id !== 'a';
    expect(tickPoker(s, s.turnStartedAt! + 500, seeded(1), off).toAct).toBe(s.toAct);
    s = tickPoker(s, s.turnStartedAt! + 1600, seeded(1), off);
    expect(seat(s, 'a').folded).toBe(true);
  });

  it('only the player to act can act', () => {
    const s = settle(table3());
    expect(() => pokerAction(s, 'b', { type: 'call' }, T0)).toThrow(PokerError);
    expect(() => pokerAction(s, 'zz', { type: 'call' }, T0)).toThrow(PokerError);
  });
});

describe('poker session', () => {
  it('plays 10 hands with rising blinds, moving button, then ends', () => {
    let s = startPoker(['a', 'b', 'c', 'd'], { a: 400, b: 400, c: 400, d: 400 }, T0, seeded(5));
    const rng = seeded(6);
    const buttons: number[] = [];
    const blinds: number[] = [];
    let now = T0;
    let lastHand = 0;
    for (let i = 0; i < 5000 && !s.done; i++) {
      if (s.handNo !== lastHand) {
        lastHand = s.handNo;
        buttons.push(s.button);
        blinds.push(s.blinds.bb);
      }
      if (s.step === 'betting') {
        // Everyone calls/checks: no one busts, all 10 hands are played.
        const l = legalActions(s, s.toAct!);
        s = act(s, { type: l.canCheck ? 'check' : 'call' });
      } else {
        now = Math.max(now, s.stepEndsAt ?? now);
        s = tickPoker(s, now, rng, always);
      }
    }
    expect(s.done).toBe(true);
    expect(s.handNo).toBe(10);
    expect(blinds).toEqual([10, 10, 10, 20, 20, 20, 40, 40, 40, 40]);
    for (let i = 1; i < buttons.length; i++) expect(buttons[i]).not.toBe(buttons[i - 1]);
    expect(tableChips(s)).toBe(1600);
  });

  it('busted players sit out and the session ends when one player has everything', () => {
    let s = startPoker(['a', 'b', 'c'], { a: 50, b: 50, c: 50 }, T0, seeded(8));
    let now = T0;
    for (let i = 0; i < 5000 && !s.done; i++) {
      if (s.step === 'betting') s = act(s, { type: 'allin' });
      else {
        now = Math.max(now, s.stepEndsAt ?? now);
        s = tickPoker(s, now, seeded(i), always);
      }
      for (const x of s.seats) if (x.out) expect(x.inHand).toBe(false);
    }
    expect(s.done).toBe(true);
    expect(tableChips(s)).toBe(150);
  });

  it('fuzz: thousands of random hands keep chips constant and cards unique', () => {
    let hands = 0;
    for (let seed = 1; hands < 3000; seed++) {
      const rng = seeded(seed);
      const n = 2 + Math.floor(rng() * 9);
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const stacks = Object.fromEntries(ids.map((id) => [id, 1 + Math.floor(rng() * 400)]));
      const total = Object.values(stacks).reduce((a, b) => a + b, 0);
      let s = startPoker(ids, stacks, T0, rng);
      let now = T0;
      let lastSeq = -1;
      for (let i = 0; i < 20000 && !s.done; i++) {
        if (s.handNo !== lastSeq) {
          lastSeq = s.handNo;
          hands++;
          const cards = [...s.seats.flatMap((x) => x.hole), ...s.board, ...s.deck];
          expect(new Set(cards).size).toBe(52);
          expect(cards).toHaveLength(52);
        }
        const move = pokerBotMove(s, rng);
        if (move && rng() < 0.97) {
          s = pokerAction(s, move.playerId, move.action, now);
        } else {
          now = Math.max(now + 1, (s.step === 'betting' ? s.turnEndsAt : s.stepEndsAt) ?? now);
          s = tickPoker(s, now, rng, () => rng() < 0.9);
        }
        expect(tableChips(s)).toBe(total);
        for (const x of s.seats) {
          expect(x.stack).toBeGreaterThanOrEqual(0);
          expect(Number.isInteger(x.stack)).toBe(true);
        }
      }
      expect(s.done).toBe(true);
    }
  });
});
