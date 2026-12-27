import { describe, expect, it } from 'vitest';
import { seededRng } from '@/lib/random';
import {
  GRAB_FREE_SECONDS,
  GRAB_OUT_DELAY_SECONDS,
  GRAB_PAUSE_SECONDS,
  GRAB_TURN_SECONDS,
} from '@/lib/economy/config';
import {
  BY_COLOR,
  GRAB_ALL,
  DRAW_ALL,
  cardsLeft,
  cardsMatch,
  grabAction,
  grabCard,
  grabModule,
  grabMode,
  grabOpen,
  grabPublic,
  grabScores,
  grabTick,
  GrabState,
  matchesOf,
  startGrab,
} from './module';

const ids = ['a', 'b', 'c', 'd'];
const T0 = 2_000_000;

function playing(seed = 1, players = ids): GrabState {
  const s = startGrab(players, T0, seededRng(seed));
  return grabTick(s, s.stageEndsAt!);
}

/** Total cards anywhere: always 80. */
const total = (s: GrabState) =>
  s.middle.length + s.playerIds.reduce((a, id) => a + cardsLeft(s, id), 0);

/** A card with this symbol and colour. */
const sym = (symbol: number, color: number) => color * 18 + symbol;

/** A hand-made table: piles' tops as given, everything else in hands. */
function table(tops: Record<string, number | null>, extra: Partial<GrabState> = {}): GrabState {
  const s = playing(2);
  const used = new Set(Object.values(tops).filter((x): x is number => x !== null));
  const rest = Array.from({ length: 80 }, (_, i) => i).filter((c) => !used.has(c));
  const hands: Record<string, number[]> = {};
  const piles: Record<string, number[]> = {};
  ids.forEach((id, i) => {
    hands[id] = rest.slice(i * 15, (i + 1) * 15);
    piles[id] = tops[id] === null || tops[id] === undefined ? [] : [tops[id]!];
  });
  const middle = rest.slice(60);
  return { ...s, hands, piles, middle, turn: 'a', turnEndsAt: s.stageStartedAt + 4000, ...extra };
}
const t = (s: GrabState) => s.stageStartedAt + 500;

/** Moves cards (from wherever they are) to the top of a player's hand or pile. */
function put(s: GrabState, id: string, where: 'hands' | 'piles', cards: number[]): GrabState {
  const drop = (xs: number[]) => xs.filter((c) => !cards.includes(c));
  const hands = Object.fromEntries(ids.map((p) => [p, drop(s.hands[p])]));
  const piles = Object.fromEntries(ids.map((p) => [p, drop(s.piles[p])]));
  const next = { ...s, hands, piles, middle: drop(s.middle) };
  next[where] = { ...next[where], [id]: [...next[where][id], ...cards] };
  return next;
}

describe('the deck', () => {
  it('72 symbol cards (18 symbols × 4 colours) and 8 special cards', () => {
    const kinds = Array.from({ length: 80 }, (_, i) => grabCard(i).type);
    expect(kinds.filter((k) => k === 'symbol').length).toBe(72);
    expect(GRAB_ALL.every((c) => grabCard(c).type === 'in')).toBe(true);
    expect(DRAW_ALL.every((c) => grabCard(c).type === 'out')).toBe(true);
    expect(BY_COLOR.every((c) => grabCard(c).type === 'color')).toBe(true);
    const pairs = new Set(Array.from({ length: 72 }, (_, i) => JSON.stringify(grabCard(i))));
    expect(pairs.size).toBe(72);
  });

  it('match by symbol (colour does not matter), or by colour in colour mode', () => {
    expect(cardsMatch(sym(3, 0), sym(3, 2), 'symbol')).toBe(true);
    expect(cardsMatch(sym(3, 0), sym(4, 0), 'symbol')).toBe(false);
    expect(cardsMatch(sym(3, 0), sym(4, 0), 'color')).toBe(true);
    expect(cardsMatch(GRAB_ALL[0], GRAB_ALL[1], 'symbol')).toBe(false);
  });

  it('deals evenly; the rest starts under the statue', () => {
    for (const n of [3, 4, 6, 7, 10]) {
      const players = Array.from({ length: n }, (_, i) => `p${i}`);
      const s = startGrab(players, T0, seededRng(n));
      const each = Math.floor(80 / n);
      for (const id of players) expect(s.hands[id].length).toBe(each);
      expect(s.middle.length).toBe(80 - each * n);
    }
  });
});

describe('turns', () => {
  it('only the player in turn flips, then the turn moves on', () => {
    let s = table({});
    expect(() => grabAction(s, 'b', { type: 'draw' }, t(s))).toThrow('NOT_YOUR_TURN');
    const card = s.hands.a[s.hands.a.length - 1];
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    expect(s.piles.a[s.piles.a.length - 1]).toBe(card);
    expect(s.lastDraw!.by).toBe('a');
    if (grabCard(card).type === 'symbol') expect(s.turn).toBe('b');
  });

  it('a slow turn flips by itself after the turn time', () => {
    let s = table({});
    const before = s.hands.a.length;
    s = grabTick(s, s.turnEndsAt!);
    expect(s.hands.a.length).toBe(before - 1);
    expect(GRAB_TURN_SECONDS).toBe(4);
  });

  it('a player without a hand is skipped', () => {
    let s = table({}, {});
    s = { ...s, hands: { ...s.hands, b: [] }, piles: { ...s.piles, b: [sym(1, 1)] } };
    s = { ...s, hands: { ...s.hands, a: [sym(5, 0)] } };
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    expect(s.turn).toBe('c');
  });
});

describe('the statue', () => {
  it('is a cat in half the games and a dog in the other half', () => {
    const rng = seededRng(5);
    let cats = 0;
    for (let i = 0; i < 2000; i++) if (startGrab(['a', 'b', 'c'], 0, rng).pet === 'cat') cats++;
    expect(cats).toBeGreaterThan(900);
    expect(cats).toBeLessThan(1100);
  });
});

describe('grabbing the statue', () => {
  it('a duel: the slower one collects the winner pile and the middle', () => {
    let s = table({ a: sym(2, 0), b: sym(2, 3), c: sym(7, 1) });
    expect(matchesOf(s, 'a')).toEqual(['b']);
    const bHand = s.hands.b.length;
    const middle = s.middle.length;
    s = grabAction(s, 'a', { type: 'grab' }, t(s));
    expect(s.stage).toBe('grab');
    expect(s.grab).toMatchObject({ by: 'a', kind: 'duel', matched: ['b'] });
    expect(s.piles.a).toEqual([]);
    expect(s.middle).toEqual([]);
    expect(s.hands.b.length).toBe(bHand + 1 + middle);
    expect(total(s)).toBe(80);
    // A late grab by the other duellist is too late, without a penalty.
    expect(() => grabAction(s, 'b', { type: 'grab' }, t(s) + 20)).toThrow('TOO_LATE');
    // After the pause, the loser plays.
    s = grabTick(s, s.stageEndsAt!);
    expect(s.stage).toBe('play');
    expect(s.turn).toBe('b');
    expect(GRAB_PAUSE_SECONDS).toBeGreaterThan(1);
  });

  it('several matching players all lose to the fastest, cards dealt among them', () => {
    let s = table({ a: sym(4, 0), b: sym(4, 1), c: sym(4, 2), d: sym(9, 0) });
    s = put(s, 'a', 'piles', [sym(10, 0), sym(11, 0), sym(4, 0)]);
    const middle = s.middle.length;
    s = grabAction(s, 'c', { type: 'grab' }, t(s));
    expect(s.grab!.matched.sort()).toEqual(['a', 'b']);
    const got = s.grab!.collected;
    // c's face-up card and everything under the statue.
    expect(got.a + got.b).toBe(1 + middle);
    expect(Math.abs(got.a - got.b)).toBeLessThanOrEqual(1);
    expect(s.piles.c).toEqual([]);
    expect(total(s)).toBe(80);
  });

  it('grabbing with nothing to match collects every face-up card', () => {
    let s = table({ a: sym(1, 0), b: sym(2, 0), c: sym(3, 0), d: sym(4, 0) });
    expect(grabOpen(s)).toBe(false);
    const dHand = s.hands.d.length;
    s = grabAction(s, 'd', { type: 'grab' }, t(s));
    expect(s.grab).toMatchObject({ by: 'd', kind: 'wrong' });
    expect(s.hands.d.length).toBe(dHand + 4);
    for (const id of ids) expect(s.piles[id]).toEqual([]);
    expect(s.wrongGrabs.d).toBe(1);
    expect(total(s)).toBe(80);
  });

  it('a player not in the duel who grabs is wrong', () => {
    let s = table({ a: sym(5, 0), b: sym(5, 1), c: sym(6, 2) });
    s = grabAction(s, 'c', { type: 'grab' }, t(s));
    expect(s.grab!.kind).toBe('wrong');
  });
});

describe('special cards', () => {
  it('"חטוף!": anyone grabs; the winner pile goes under the statue', () => {
    let s = table({ b: sym(8, 0) });
    s = put(s, 'a', 'hands', [GRAB_ALL[0]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    expect(s.freeUntil).not.toBeNull();
    expect(grabOpen(s)).toBe(true);
    expect(() => grabAction(s, 'b', { type: 'draw' }, t(s))).toThrow('WAIT');
    const middle = s.middle.length;
    s = grabAction(s, 'b', { type: 'grab' }, t(s) + 100);
    expect(s.grab).toMatchObject({ by: 'b', kind: 'free', toMiddle: 1 });
    expect(s.middle.length).toBe(middle + 1);
    expect(s.freeUntil).toBeNull();
  });

  it('"חטוף!" that nobody takes: play goes on', () => {
    let s = table({});
    s = put(s, 'a', 'hands', [GRAB_ALL[1]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    s = grabTick(s, s.freeUntil!);
    expect(s.freeUntil).toBeNull();
    expect(s.turnEndsAt).not.toBeNull();
    expect(GRAB_FREE_SECONDS).toBeGreaterThan(2);
  });

  it('"שלוף!": everyone flips at once', () => {
    let s = table({});
    s = put(s, 'a', 'hands', [DRAW_ALL[0]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    const piles = ids.map((id) => s.piles[id].length);
    s = grabTick(s, t(s) + GRAB_OUT_DELAY_SECONDS * 1000);
    ids.forEach((id, i) => expect(s.piles[id].length).toBe(piles[i] + 1));
    expect(total(s)).toBe(80);
  });

  it('"צבע!": match by colour as long as the card is face up (three grabs in a row)', () => {
    let s = table({ b: sym(1, 2), c: sym(9, 2) });
    s = put(s, 'a', 'hands', [BY_COLOR[0]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    expect(grabMode(s)).toBe('color');
    expect(grabPublic(s, t(s)).mode).toBe('color');
    expect(matchesOf(s, 'b')).toEqual(['c']);
    // First grab: c wins, b collects. a's coloured card is still on top.
    s = grabAction(s, 'c', { type: 'grab' }, t(s) + 50);
    expect(s.grab!.kind).toBe('duel');
    s = grabTick(s, s.stageEndsAt!);
    expect(grabMode(s)).toBe('color');
    // Second: new tops of one colour, different symbols.
    s = put(s, 'b', 'piles', [sym(3, 1)]);
    s = put(s, 'd', 'piles', [sym(7, 1)]);
    expect(matchesOf(s, 'd')).toEqual(['b']);
    s = grabAction(s, 'd', { type: 'grab' }, s.stageStartedAt + 100);
    expect(s.grab!.kind).toBe('duel');
    expect(s.grab!.matched).toEqual(['b']);
    s = grabTick(s, s.stageEndsAt!);
    expect(grabMode(s)).toBe('color');
    // Third.
    s = put(s, 'c', 'piles', [sym(12, 3)]);
    s = put(s, 'd', 'piles', [sym(4, 3)]);
    s = grabAction(s, 'c', { type: 'grab' }, s.stageStartedAt + 100);
    expect(s.grab!.kind).toBe('duel');
    expect(total(s)).toBe(80);
  });

  it('"צבע!" end when the card is covered or leaves the table', () => {
    let s = table({});
    s = put(s, 'a', 'hands', [sym(5, 0), BY_COLOR[1]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    expect(grabMode(s)).toBe('color');
    // a's next flip covers it.
    s = { ...s, turn: 'a' };
    s = grabAction(s, 'a', { type: 'draw' }, t(s) + 10);
    expect(grabMode(s)).toBe('symbol');
  });

  it('"חטוף!": only the first grab is free, the second is a normal grab', () => {
    let s = table({ b: sym(1, 0), c: sym(2, 1) });
    s = put(s, 'a', 'hands', [GRAB_ALL[0]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    s = grabAction(s, 'b', { type: 'grab' }, t(s) + 20);
    expect(s.grab!.kind).toBe('free');
    expect(() => grabAction(s, 'c', { type: 'grab' }, t(s) + 40)).toThrow('TOO_LATE');
    s = grabTick(s, s.stageEndsAt!);
    expect(s.freeUntil).toBeNull();
    s = grabAction(s, 'c', { type: 'grab' }, s.stageStartedAt + 10);
    expect(s.grab!.kind).toBe('wrong');
  });

  it('"שלוף!" twice in a row: everyone flips both times, also out of turn', () => {
    let s = table({});
    // a flips the first; the second comes up in the group flip and goes off again.
    s = put(s, 'a', 'hands', [DRAW_ALL[1], DRAW_ALL[0]]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s));
    for (let k = 0; k < 2; k++) {
      const piles = ids.map((id) => s.piles[id].length);
      s = grabTick(s, s.outAt!);
      ids.forEach((id, i) => expect(s.piles[id].length).toBe(piles[i] + 1));
    }
    expect(s.outAt).toBeNull();
    expect(total(s)).toBe(80);
  });
});

describe('sleeping phones (stage 6.5)', () => {
  const awakeBut =
    (...gone: string[]) =>
    (id: string) =>
      !gone.includes(id);

  it('a sleeping player is skipped in the turn order and keeps their cards', () => {
    let s = table({});
    s = grabTick(s, t(s), awakeBut('b'));
    const bCards = cardsLeft(s, 'b');
    s = grabAction(s, 'a', { type: 'draw' }, t(s) + 10);
    if (s.stage === 'play' && s.outAt === null && s.freeUntil === null) expect(s.turn).toBe('c');
    expect(cardsLeft(s, 'b')).toBe(bCards);
    expect(grabPublic(s, t(s)).asleep).toEqual(['b']);
  });

  it('the player in turn falls asleep: the turn moves on at once', () => {
    let s = table({});
    s = grabTick(s, t(s), awakeBut('a'));
    expect(s.turn).toBe('b');
    expect(s.turnEndsAt).not.toBeNull();
  });

  it('a sleeping top does not count as a match', () => {
    let s = table({ a: sym(4, 0), b: sym(4, 2) });
    s = grabTick(s, t(s), awakeBut('b'));
    expect(matchesOf(s, 'a')).toEqual([]);
  });

  it('back from sleep: in the turn order again', () => {
    let s = table({});
    s = grabTick(s, t(s), awakeBut('b'));
    s = grabTick(s, t(s) + 100, () => true);
    expect(s.asleep).toEqual([]);
    s = grabAction(s, 'a', { type: 'draw' }, t(s) + 200);
    if (s.stage === 'play' && s.outAt === null && s.freeUntil === null) expect(s.turn).toBe('b');
  });

  it('fewer than two awake: the table waits, then goes on', () => {
    let s = table({});
    s = grabTick(s, t(s), awakeBut('b', 'c', 'd'));
    expect(s.turn).toBeNull();
    s = grabTick(s, t(s) + 60_000, awakeBut('b', 'c', 'd'));
    expect(s.turn).toBeNull();
    expect(total(s)).toBe(80);
    s = grabTick(s, t(s) + 61_000, awakeBut('d'));
    expect(s.turn).not.toBeNull();
  });
});

describe('the end', () => {
  it('no cards at all wins', () => {
    let s = table({ a: sym(2, 0), b: sym(2, 1) });
    s = { ...s, hands: { ...s.hands, a: [] } };
    s = grabAction(s, 'a', { type: 'grab' }, t(s));
    s = grabTick(s, s.stageEndsAt!);
    expect(s.winner).toBe('a');
    expect(s.stage).toBe('over');
    const scores = grabScores(s);
    expect(scores.a).toBe(4);
    s = grabTick(s, s.stageEndsAt!);
    expect(grabModule.isDone(s)).toBe(true);
    expect(grabModule.outcome(s)).toMatchObject({ kind: 'prize' });
  });

  it('random play keeps 80 cards and always ends', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = seededRng(seed);
      const players = ids.slice(0, 3 + (seed % 2));
      let s = playing(seed, players);
      let now = t(s);
      for (let i = 0; i < 20000 && !s.done; i++) {
        now += 300;
        if (s.stage === 'play') {
          const r = rng();
          try {
            if (grabOpen(s) && r < 0.6) {
              const who = s.freeUntil
                ? players[Math.floor(rng() * players.length)]
                : (players.find((p) => matchesOf(s, p).length) ?? players[0]);
              s = grabAction(s, who, { type: 'grab' }, now);
            } else if (r < 0.02) {
              s = grabAction(s, players[Math.floor(rng() * players.length)], { type: 'grab' }, now);
            } else if (s.turn && r < 0.9) {
              s = grabAction(s, s.turn, { type: 'draw' }, now);
            }
          } catch {
            /* waiting for a special card */
          }
        }
        s = grabTick(s, now);
        expect(total(s)).toBe(80);
      }
      expect(s.done).toBe(true);
    }
  });

  it('the public view hides the hands', () => {
    const s = playing(5);
    const pub = grabPublic(s, t(s));
    expect(JSON.stringify(pub)).not.toContain('hands');
    expect(pub.seats.map((x) => x.hand)).toEqual(ids.map((id) => s.hands[id].length));
    expect(grabModule.privateView(s, 'a', t(s))).toEqual({
      hand: s.hands.a.length,
      myTurn: s.turn === 'a',
    });
  });

  it('the host can stop it', () => {
    const s = grabModule.requestStop!(playing(6), T0 + 5000);
    expect(s.stage).toBe('over');
  });
});
