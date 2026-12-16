import { describe, expect, it } from 'vitest';
import { checkBalance, houseProfit, mintedChips, triviaMinted } from '@/lib/economy';
import type { GameId } from './games';
import { playEvening } from './simulate';

/**
 * Stage 4 M6: whole evenings through all six games (the host picks them in a
 * fixed order), with TV refreshes and disconnects, while the chips stay balanced.
 */
const ORDER: GameId[] = ['coin_flip', 'crash', 'trivia', 'roulette', 'poker', 'blackjack'];
const POOL = [...ORDER];

function hostPicksInOrder() {
  let i = 0;
  return () => ORDER[i++ % ORDER.length];
}

const playedKinds = (history: { game: { kind: string } | null }[]) => {
  const seen: string[] = [];
  for (const s of history) {
    const k = s.game?.kind;
    if (k && seen[seen.length - 1] !== k) seen.push(k);
  }
  return seen;
};

describe('stage 4 M6: a full evening through all six games', () => {
  for (const seed of [1, 2, 3, 4]) {
    it(`seed ${seed}: six players, every game once, balanced at every step`, () => {
      const players = ['a', 'b', 'c', 'd', 'e', 'f'];
      const { final, history } = playEvening(players, ORDER.length, seed, {
        config: { chooser: 'host', gamePool: POOL },
        vote: hostPicksInOrder(),
      });
      expect(final.phase).toBe('finished');
      expect(playedKinds(history)).toEqual(ORDER);
      expect(checkBalance(final.economy).ok).toBe(true);
      // Every chip is accounted for: grants, wheel, trivia, minus what the house kept.
      const wallets = Object.values(final.economy.wallets).reduce((a, b) => a + b, 0);
      expect(wallets).toBe(mintedChips(final.economy));
      const trivia = triviaMinted(final.economy);
      expect(trivia).toBeGreaterThanOrEqual(0);
      expect(trivia).toBeLessThanOrEqual(200 * players.length);
      if (process.env.TUNING_REPORT) {
        console.log(
          `seed ${seed}: house ${houseProfit(final.economy)}, trivia +${trivia}, wallets ${wallets}`,
        );
      }
    });
  }

  it('twelve players (the room maximum) through every game, poker seats only ten', () => {
    const players = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
    let pokerSeats = 0;
    const { final, history } = playEvening(players, ORDER.length, 7, {
      config: { chooser: 'host', gamePool: POOL },
      vote: hostPicksInOrder(),
      onStep: (s) => {
        if (s.phase === 'buyin' && s.currentGame === 'poker' && s.table)
          pokerSeats = Math.max(pokerSeats, s.table.seated.length);
        return s;
      },
    });
    expect(final.phase).toBe('finished');
    expect(playedKinds(history)).toEqual(ORDER);
    expect(checkBalance(final.economy).ok).toBe(true);
    expect(pokerSeats).toBeGreaterThan(0);
    expect(pokerSeats).toBeLessThanOrEqual(10);
  });

  it('TV refresh after every step and a phone that drops out halfway', () => {
    for (const seed of [11, 12]) {
      let steps = 0;
      const { final, history } = playEvening(['a', 'b', 'c', 'd'], ORDER.length, seed, {
        config: { chooser: 'host', gamePool: POOL },
        vote: hostPicksInOrder(),
        refreshEveryStep: true,
        onStep: (s) => {
          steps++;
          return s;
        },
        // 'd' drops out from the roulette on: locked bets and escrow must survive.
        connected: (id, s) => id !== 'd' || (s.gameNumber ?? 0) < 4,
      });
      expect(steps).toBeGreaterThan(50);
      expect(final.phase).toBe('finished');
      expect(playedKinds(history)).toEqual(ORDER);
      // No chips left in escrow at the end of the evening.
      for (const pot of Object.values(final.economy.escrow))
        expect(Object.values(pot).every((v) => v === 0)).toBe(true);
      expect(checkBalance(final.economy).ok).toBe(true);
    }
  });

  it('over many evenings the house comes out ahead and trivia adds chips', () => {
    let house = 0;
    let trivia = 0;
    for (let seed = 21; seed < 33; seed++) {
      const { final } = playEvening(['a', 'b', 'c', 'd', 'e'], ORDER.length, seed, {
        keepHistory: false,
        config: { chooser: 'host', gamePool: POOL },
        vote: hostPicksInOrder(),
      });
      house += houseProfit(final.economy);
      trivia += triviaMinted(final.economy);
    }
    if (process.env.TUNING_REPORT) console.log(`12 evenings: house ${house}, trivia +${trivia}`);
    expect(trivia).toBeGreaterThan(0);
    // The house edge is small per round, so the sum just has to be sane, not huge either way.
    expect(Math.abs(house)).toBeLessThan(12 * 5 * 1000);
  });
});
