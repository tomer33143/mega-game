import { describe, expect, it } from 'vitest';
import { FULL_CARDS, gameLength } from '@/lib/economy';
import { GAME_CATALOG, GameId, getPlayableGames, peopleOnly, unavailableReason } from './games';
import {
  dueNow,
  fitsClock,
  minutesOf,
  pickCards,
  PlayedGame,
  powerFor,
  rememberLength,
} from './plan';
import { seeded } from './simulate';

const MIN = 60_000;
const T0 = 1_700_000_000_000;

const poolFor = (players: number, bots: boolean): GameId[] =>
  getPlayableGames().filter(
    (id) =>
      !unavailableReason(id, {
        players,
        withChips: players,
        people: bots ? 1 : players,
        bots: bots ? players - 1 : 0,
      }) && !(bots && (peopleOnly(id) || GAME_CATALOG[id].botsSupported === false)),
  );

describe('the cards', () => {
  for (const [name, players, bots] of [
    ['2 players', 2, false],
    ['8 players', 8, false],
    ['with bots', 4, true],
  ] as const)
    it(`always three, all evening long (300 minutes, ${name})`, () => {
      for (let seed = 1; seed <= 60; seed++) {
        const rng = seeded(seed);
        const pool = poolFor(players, bots);
        const end = T0 + 300 * MIN;
        const played: PlayedGame[] = [];
        let now = T0;
        let rounds = 0;
        for (;;) {
          const fit = pool.filter((id) => fitsClock(id, now, end, {}));
          if (fit.length < FULL_CARDS) break;
          const cards = pickCards({ pool: fit, played, lengths: {}, rng });
          expect(cards).toHaveLength(FULL_CARDS);
          expect(new Set(cards).size).toBe(FULL_CARDS);
          for (const id of cards)
            expect(now + minutesOf(id) * MIN).toBeLessThanOrEqual(end - 10 * MIN);
          const id = cards[Math.floor(rng() * FULL_CARDS)];
          // The rules hold as long as enough games are left for them.
          const last = played[played.length - 1]?.id;
          if (last) {
            const free = fit.filter(
              (g) =>
                !played.some((p) => p.id === g) &&
                GAME_CATALOG[g].category !== GAME_CATALOG[last].category &&
                !(gameLength(minutesOf(last)) === 'long' && gameLength(minutesOf(g)) === 'long'),
            );
            if (free.length >= FULL_CARDS) expect(cards.every((c) => free.includes(c))).toBe(true);
          }
          played.push({ id, at: now });
          now += (minutesOf(id) + 2) * MIN;
          rounds++;
        }
        expect(rounds).toBeGreaterThan(12);
        expect(end - now).toBeLessThan(25 * MIN);
      }
    });

  it('comes from three categories when it can', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const cards = pickCards({
        pool: poolFor(6, false),
        played: [],
        lengths: {},
        rng: seeded(seed),
      });
      expect(new Set(cards.map((id) => GAME_CATALOG[id].category)).size).toBe(3);
    }
  });

  it('brings back what was played longest ago when everything was played', () => {
    const pool: GameId[] = ['yaniv', 'cheat', 'snake', 'crash', 'liar'];
    const played = pool.map((id, i) => ({ id, at: T0 + i }));
    const cards = pickCards({ pool, played, lengths: {}, rng: seeded(3) });
    // The oldest of each category: three categories still come before a second card of one.
    expect([...cards].sort()).toEqual(['crash', 'snake', 'yaniv']);
  });

  it('gives way on the category before a long game after a long one', () => {
    const lengths = { yaniv: [20 * MIN], cheat: [20 * MIN], snake: [20 * MIN] };
    const cards = pickCards({
      pool: ['cheat', 'snake', 'president', 'queen', 'yaniv'],
      played: [{ id: 'yaniv', at: T0 }],
      lengths: { ...lengths, president: [3 * MIN], queen: [3 * MIN] },
      rng: seeded(1),
    });
    expect(cards).toEqual(expect.arrayContaining(['president', 'queen']));
  });
});

describe('the clock', () => {
  it('uses the median of the last five real times', () => {
    let lengths = {};
    for (const m of [30, 4, 5, 6, 7, 8]) lengths = rememberLength(lengths, 'snake', m * MIN);
    expect(minutesOf('snake', lengths)).toBe(6);
  });
  it('is never early, and never more than a round late', () => {
    const rng = seeded(9);
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      let since = 1;
      while (!dueNow(since, 5, rng)) since++;
      expect(since).toBeGreaterThanOrEqual(4);
      expect(since).toBeLessThanOrEqual(6);
      sum += since;
    }
    expect(sum / 2000).toBeCloseTo(5, 0);
  });
});

describe('the power of the last place', () => {
  const at = (low: number) =>
    powerFor({ a: 2000, b: 1000, c: 1000, d: low }, ['a', 'b', 'c', 'd'], seeded(1))?.kind ?? null;
  it('grows with the gap from the middle', () => {
    expect(at(850)).toBeNull();
    expect(at(800)).toBeNull();
    expect(at(700)).toBe('double');
    expect(at(500)).toBe('veto');
    expect(at(300)).toBe('pick');
  });
});
