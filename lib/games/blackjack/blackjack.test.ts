import { describe, expect, it } from 'vitest';
import { BLACKJACK_BUST_PAUSE_SECONDS } from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { createEvening, gameAction, hostPickGame, startEvening, tick } from '@/lib/evening';
import { playEvening, refresh, seeded } from '@/lib/evening/simulate';
import { blackjackModule, BlackjackState, startBlackjack } from './module';
import {
  Card,
  cardPoints,
  dealerHits,
  handReturn,
  handTotal,
  isBlackjack,
  legalMoves,
  newShoe,
} from './rules';

const T0 = 1_700_000_000_000;
const ALL = () => true;

describe('blackjack rules', () => {
  it('totals, soft hands, naturals and the dealer standing on soft 17', () => {
    expect(handTotal(['As', '6d'])).toEqual({ total: 17, soft: true });
    expect(handTotal(['As', '6d', 'Kc'])).toEqual({ total: 17, soft: false });
    expect(handTotal(['As', 'Ad', '9c'])).toEqual({ total: 21, soft: true });
    expect(isBlackjack(['As', 'Kd'])).toBe(true);
    expect(isBlackjack(['7s', '7d', '7c'])).toBe(false);
    expect(dealerHits(['As', '6d'])).toBe(false); // soft 17 stands
    expect(dealerHits(['Ts', '6d'])).toBe(true);
    expect(newShoe(seeded(1))).toHaveLength(312);
  });

  it('pays 3:2 for a natural, 1:1 for a win, the bet back on a push', () => {
    expect(handReturn(['As', 'Kd'], 10, ['9s', '8d'], true).returned).toBe(25);
    expect(handReturn(['As', 'Kd'], 15, ['9s', '8d'], true).returned).toBe(37); // 37.5 rounds down
    expect(handReturn(['As', 'Kd'], 10, ['As', 'Qd'], true).result).toBe('push');
    expect(handReturn(['Ts', '9d'], 10, ['As', 'Qd'], false).returned).toBe(0);
    expect(handReturn(['Ts', '9d'], 10, ['Ts', '8d'], false).returned).toBe(20);
    expect(handReturn(['Ts', '8d'], 10, ['Ts', '8c'], false).returned).toBe(10);
    expect(handReturn(['Ts', '8d', '5c'], 10, ['Ts', '6c', '9h'], false).result).toBe('bust');
    expect(handReturn(['Ts', '8d'], 10, ['Ts', '6c', '9h'], false).returned).toBe(20);
    // A split 21 is not a blackjack.
    expect(handReturn(['As', 'Kd'], 10, ['Ts', '8d'], false).returned).toBe(20);
  });

  it('double and split need the first two cards and enough wallet; one split only', () => {
    const h = { cards: ['8s', '8d'], bet: 10, doubled: false, done: false };
    expect(legalMoves(h, 1, false, 10)).toEqual({
      hit: true,
      stand: true,
      double: true,
      split: true,
    });
    expect(legalMoves(h, 1, false, 9)).toEqual({
      hit: true,
      stand: true,
      double: false,
      split: false,
    });
    expect(legalMoves(h, 2, true, 100).split).toBe(false);
    expect(legalMoves({ ...h, cards: ['8s', '2d', '3c'] }, 1, false, 100).double).toBe(false);
    expect(legalMoves({ ...h, cards: ['As', '5d'] }, 2, true, 100).hit).toBe(false); // split aces
  });

  /** Basic strategy for 6 decks, S17, double after split, no surrender. */
  function basic(cards: Card[], up: Card, canDouble: boolean, canSplit: boolean): string {
    const u = cardPoints(up) === 11 ? 11 : cardPoints(up);
    const { total, soft } = handTotal(cards);
    if (canSplit) {
      const p = cardPoints(cards[0]);
      const split =
        p === 11 ||
        p === 8 ||
        ((p === 2 || p === 3 || p === 7) && u <= 7) ||
        (p === 4 && (u === 5 || u === 6)) ||
        (p === 6 && u <= 6) ||
        (p === 9 && u !== 7 && u <= 9);
      if (split) return 'split';
    }
    if (soft) {
      if (total >= 19) return 'stand';
      if (total === 18) {
        if (canDouble && u >= 3 && u <= 6) return 'double';
        return u >= 9 ? 'hit' : 'stand';
      }
      if (canDouble) {
        if (total === 17 && u >= 3 && u <= 6) return 'double';
        if ((total === 15 || total === 16) && u >= 4 && u <= 6) return 'double';
        if ((total === 13 || total === 14) && u >= 5 && u <= 6) return 'double';
      }
      return 'hit';
    }
    if (total >= 17) return 'stand';
    if (total >= 13) return u <= 6 ? 'stand' : 'hit';
    if (total === 12) return u >= 4 && u <= 6 ? 'stand' : 'hit';
    if (canDouble && total === 11 && u <= 10) return 'double';
    if (canDouble && total === 10 && u <= 9) return 'double';
    if (canDouble && total === 9 && u >= 3 && u <= 6) return 'double';
    return 'hit';
  }

  it('200,000 hands of basic strategy through the real module: house edge ≈ 0.5%', () => {
    const rng = seeded(31);
    const wallets = { a: 1_000_000 };
    const ctx = (now: number) => ({ now, rng, isConnected: ALL, wallets });
    let staked = 0;
    let returned = 0;
    let naturals = 0;
    let hands = 0;
    let s = startBlackjack(['a'], T0, rng, wallets);
    let now = T0;
    while (hands < 200_000) {
      // One hand: bet → deal → play → dealer → settle, then a fresh hand.
      s = { ...s, hand: 1, finished: false };
      s = blackjackModule.onAction(s, 'a', { type: 'bet', amount: 100 }, ctx(now));
      s = { ...s, effects: [] };
      for (let guard = 0; guard < 50 && s.stage !== 'settle'; guard++) {
        if (s.stage === 'playing') {
          const seat = s.seats.a;
          const h = seat.hands[seat.active];
          const m = legalMoves(h, seat.hands.length, h.split, Infinity);
          const type = basic(h.cards, s.dealer[0], m.double, m.split);
          s = blackjackModule.onAction(
            s,
            'a',
            { type: type === 'hit' && !m.hit ? 'stand' : type },
            ctx(now),
          );
          s = { ...s, effects: [] };
        } else {
          now = blackjackModule.nextDeadline(s)!;
          s = blackjackModule.onTick({ ...s, effects: [] }, ctx(now));
        }
      }
      expect(s.stage).toBe('settle');
      staked += s.results.a.staked;
      returned += s.results.a.returned;
      naturals += s.seats.a.hands[0].result === 'blackjack' ? 1 : 0;
      hands++;
      now = s.stageEndsAt;
      s = blackjackModule.onTick({ ...s, effects: [], hand: 0 }, ctx(now)); // opens the next hand
    }
    const edge = (100 * hands - (returned - (staked - 100 * hands))) / (100 * hands);
    // Edge per initial bet; ≈ 0.5% with SE ≈ 0.26%.
    expect(edge).toBeGreaterThan(-0.004);
    expect(edge).toBeLessThan(0.014);
    expect(naturals / hands).toBeGreaterThan(0.04); // ~4.7% of hands
    expect(naturals / hands).toBeLessThan(0.055);
  });
});

describe('blackjack hands', () => {
  const wallets = { a: 1000, b: 1000 };
  const ctx = (now: number, w: Record<string, number> = wallets) => ({
    now,
    rng: seeded(9),
    isConnected: ALL,
    wallets: w,
  });

  /** A dealt hand with chosen cards (bets 100 each). */
  function dealt(cards: Record<string, Card[]>, dealer: Card[], shoe: Card[] = []) {
    let s = startBlackjack(Object.keys(cards), T0, seeded(1), wallets);
    for (const id of Object.keys(cards))
      s = blackjackModule.onAction(s, id, { type: 'bet', amount: 100 }, ctx(T0));
    s = { ...s, effects: [] };
    expect(s.stage).toBe('dealing');
    const seats = Object.fromEntries(
      Object.entries(cards).map(([id, c]) => [
        id,
        {
          ...s.seats[id],
          hands: [{ ...s.seats[id].hands[0], cards: c, done: isBlackjack(c) }],
        },
      ]),
    );
    s = { ...s, seats, dealer, shoe: [...shoe, ...s.shoe] };
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt));
    return s;
  }

  it('the hole card stays secret until the dealer turns it', () => {
    const s = dealt({ a: ['Ts', '6d'] }, ['9c', '7h']);
    expect(s.stage).toBe('playing');
    const pub = blackjackModule.publicView(s, T0);
    expect(pub.dealer).toEqual(['9c', null]);
    expect(pub.dealerTotal).toBe(9);
    expect(JSON.stringify(pub)).not.toContain('7h');
    expect(JSON.stringify(blackjackModule.privateView(s, 'a', T0))).not.toContain('7h');
  });

  it('players act at the same time; a timeout stands; then the dealer draws to 17', () => {
    let s = dealt({ a: ['Ts', '6d'], b: ['9s', '2d'] }, ['9c', '7h'], ['Kd', '5c', '2s']);
    s = blackjackModule.onAction(s, 'b', { type: 'double' }, ctx(T0 + 10_000));
    expect(s.effects?.[0]).toMatchObject({ op: 'bet', playerId: 'b', amount: 100 });
    expect(s.seats.b.hands[0]).toMatchObject({ cards: ['9s', '2d', 'Kd'], bet: 200, done: true });
    // a never answers: stands at the deadline.
    s = blackjackModule.onTick({ ...s, effects: [] }, ctx(s.seats.a.deadline));
    expect(s.stage).toBe('dealer');
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt)); // 9+7 = 16: draws the 5
    expect(s.dealer).toEqual(['9c', '7h', '5c']);
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt)); // 21 stands
    expect(s.stage).toBe('settle');
    expect(s.results).toEqual({
      a: { staked: 100, returned: 0 },
      b: { staked: 200, returned: 200 }, // doubled 21 against 21: push
    });
  });

  it('stage 8: when the last player busts, the hole card waits a little longer', () => {
    let s = dealt({ a: ['Ts', '6d'] }, ['9c', '7h'], ['Kd']);
    s = blackjackModule.onAction(s, 'a', { type: 'hit' }, ctx(T0 + 5_000));
    expect(s.stage).toBe('dealer');
    expect(blackjackModule.publicView(s, T0 + 5_000).dealer).toEqual(['9c', null]);
    const at = blackjackModule.nextDeadline(s)!;
    expect(at - (T0 + 5_000)).toBe(BLACKJACK_BUST_PAUSE_SECONDS * 1000);
    s = blackjackModule.onTick(s, ctx(at));
    expect(blackjackModule.publicView(s, at).dealer).toEqual(['9c', '7h']);
    expect(s.stage).toBe('dealer');
    // A stand has no extra wait.
    let t = dealt({ a: ['Ts', '6d'] }, ['9c', '7h']);
    t = blackjackModule.onAction(t, 'a', { type: 'stand' }, ctx(T0 + 5_000));
    expect(blackjackModule.publicView(t, T0 + 5_000).dealer).toEqual(['9c', '7h']);
  });

  it('a dealer blackjack ends the hand at once (peek); a player natural pushes', () => {
    let s = dealt({ a: ['As', 'Kd'], b: ['Ts', '9d'] }, ['Ac', 'Qh']);
    expect(s.stage).toBe('dealer');
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt));
    expect(s.stage).toBe('settle');
    expect(s.results.a).toEqual({ staked: 100, returned: 100 });
    expect(s.results.b).toEqual({ staked: 100, returned: 0 });
  });

  it('split: two hands with their own cards; split aces get one card each', () => {
    let s = dealt({ a: ['As', 'Ad'] }, ['6c', 'Th'], ['Kd', '9c', '8s']);
    s = blackjackModule.onAction(s, 'a', { type: 'split' }, ctx(T0 + 5000));
    expect(s.seats.a.hands.map((h) => h.cards)).toEqual([
      ['As', 'Kd'],
      ['Ad', '9c'],
    ]);
    expect(s.seats.a.hands.every((h) => h.done)).toBe(true);
    expect(s.stage).toBe('dealer');
    s = blackjackModule.onTick({ ...s, effects: [] }, ctx(s.stageEndsAt)); // 16 draws 8 → 24
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt));
    expect(s.stage).toBe('settle');
    // Split 21 pays 1:1, not 3:2.
    expect(s.results.a).toEqual({ staked: 200, returned: 400 });
  });

  it('a player with 10 chips cannot double or split', () => {
    const w = { a: 10 };
    let s = startBlackjack(['a'], T0, seeded(2), w);
    s = blackjackModule.onAction(s, 'a', { type: 'bet', amount: 10 }, ctx(T0, w));
    const after = { a: 0 };
    s = { ...s, effects: [] };
    s = blackjackModule.onTick(s, ctx(s.stageEndsAt, after));
    s = {
      ...s,
      seats: {
        a: { ...s.seats.a, hands: [{ ...s.seats.a.hands[0], cards: ['5s', '5d'], done: false }] },
      },
      dealer: ['9c', '7h'],
      stage: 'playing',
    };
    expect(() => blackjackModule.onAction(s, 'a', { type: 'double' }, ctx(T0, after))).toThrow();
    expect(() => blackjackModule.onAction(s, 'a', { type: 'split' }, ctx(T0, after))).toThrow();
    expect(() => blackjackModule.onAction(s, 'a', { type: 'hit' }, ctx(T0, after))).not.toThrow();
  });
});

describe('blackjack in the evening', () => {
  it('a locked bet survives a disconnect and a TV refresh; the evening balances', () => {
    const rng = seeded(4);
    let s = startEvening(createEvening(), ['a', 'b'], T0, rng, {
      chooser: 'host',
      gamePool: ['blackjack', 'coin_flip'],
    });
    s = hostPickGame(s, 'blackjack', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    const now = (s.phaseEndsAt ?? T0) + 100;
    s = gameAction(s, 'a', { type: 'bet', amount: 100 }, now, rng);
    expect(s.economy.wallets.a).toBe(900);
    s = refresh(s);
    let t = now;
    const aOff = (id: string) => id !== 'a';
    while (s.phase === 'playing' && (s.game as BlackjackState).hand === 1) {
      t += 1000;
      s = tick(s, t, { rng, isConnected: aOff });
      if (t - now === 9000) s = refresh(s);
    }
    expect(checkBalance(s.economy).ok).toBe(true);
    expect(Object.keys(s.economy.escrow).filter((k) => k.endsWith(':r1'))).toEqual([]);
  });

  it('full evenings with blackjack stay balanced', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { final } = playEvening(['a', 'b', 'c', 'd'], 3, seed, {
        config: { chooser: 'host', gamePool: ['blackjack', 'roulette', 'crash'] },
        vote: (_, s) => (s.gameNumber === 2 ? 'roulette' : 'blackjack'),
        refreshEveryStep: seed % 2 === 0,
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(Object.keys(final.economy.escrow)).toEqual([]);
    }
  });
});
