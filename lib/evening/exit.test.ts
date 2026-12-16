import { describe, expect, it } from 'vitest';
import { checkBalance, triviaMinted } from '@/lib/economy';
import type { GameId } from './games';
import { hostExitGame, isExitPending } from './evening';
import type { EveningState } from './evening';
import { playEvening, seeded } from './simulate';

/**
 * Stage 4.5: the host's "exit the game" at any moment of any game keeps every
 * chip accounted for, ends the game, and never cuts a round in the middle.
 */
const GAMES: GameId[] = ['coin_flip', 'poker', 'trivia', 'crash', 'roulette', 'blackjack'];

function exitAt(game: GameId, seed: number, stepFraction: number) {
  let steps = 0;
  let exited = false;
  let pendingSeen = false;
  const pick = seeded(seed * 31);
  const target = 2 + Math.floor(pick() * 40 * stepFraction);
  let i = 0;
  const order: GameId[] = [game, game === 'coin_flip' ? 'crash' : 'coin_flip'];
  const { final, history } = playEvening(['a', 'b', 'c', 'd'], 1, seed, {
    config: { chooser: 'host', gamePool: [...new Set(order)] },
    vote: () => order[i++ % order.length],
    onStep: (s: EveningState, now: number) => {
      if (exited) {
        if (isExitPending(s)) pendingSeen = true;
        return s;
      }
      if (['betting', 'reveal', 'buyin', 'playing'].includes(s.phase)) steps++;
      if (steps < target || s.phase === 'results') return s;
      exited = true;
      const next = hostExitGame(s, now);
      if (isExitPending(next)) pendingSeen = true;
      return next;
    },
  });
  return { final, history, exited, pendingSeen };
}

describe('stage 4.5: exit the game', () => {
  for (const game of GAMES) {
    it(`${game}: exit at many moments, always balanced and finished`, () => {
      let exits = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const { final, exited } = exitAt(game, seed, (seed % 4) / 4 + 0.05);
        expect(final.phase).toBe('finished');
        expect(checkBalance(final.economy).ok).toBe(true);
        for (const pot of Object.values(final.economy.escrow))
          expect(Object.values(pot).every((v) => v === 0)).toBe(true);
        if (exited) exits++;
      }
      expect(exits).toBeGreaterThan(3);
    });
  }

  it('the round in play finishes first: crash ends after the current explosion', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { history, exited } = exitAt('crash', seed, 0.3);
      if (!exited) continue;
      const rounds = new Set(
        history.map((s) =>
          s.game?.kind === 'crash' ? (s.game as unknown as { round: number }).round : 0,
        ),
      );
      expect(Math.max(...rounds)).toBeLessThan(5);
    }
  });

  it('pressing again cancels a pending exit', () => {
    let tried = 0;
    let i = 0;
    const order: GameId[] = ['blackjack', 'coin_flip'];
    playEvening(['a', 'b', 'c'], 1, 7, {
      config: { chooser: 'host', gamePool: order },
      vote: () => order[i++ % 2],
      onStep: (s, now) => {
        const g = s.game as { kind?: string; stage?: string } | null;
        if (tried || s.phase !== 'playing' || g?.kind !== 'blackjack' || g.stage !== 'playing')
          return s;
        tried++;
        const pending = hostExitGame(s, now);
        expect(isExitPending(pending)).toBe(true);
        const back = hostExitGame(pending, now);
        expect(isExitPending(back)).toBe(false);
        return back;
      },
    });
    expect(tried).toBe(1);
  });

  it('trivia: leaving halfway gives a share of the prize by the questions asked', () => {
    let full = 0;
    let part = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let i = 0;
      const order: GameId[] = ['trivia', 'coin_flip'];
      full += triviaMinted(
        playEvening(['a', 'b', 'c'], 1, seed, {
          config: { chooser: 'host', gamePool: order },
          vote: () => order[i++ % 2],
        }).final.economy,
      );
      i = 0;
      let done = false;
      part += triviaMinted(
        playEvening(['a', 'b', 'c'], 1, seed, {
          config: { chooser: 'host', gamePool: order },
          vote: () => order[i++ % 2],
          onStep: (s, now) => {
            const g = s.game as { kind?: string; index?: number; stage?: string } | null;
            if (done || g?.kind !== 'trivia' || g.index !== 4 || g.stage !== 'board') return s;
            done = true;
            return hostExitGame(s, now);
          },
        }).final.economy,
      );
    }
    // 5 of 10 questions asked: at most half the prize (scores may differ, so <=).
    expect(part).toBeLessThanOrEqual(Math.ceil(full / 2) + 6);
    expect(part).toBeGreaterThan(0);
  });
});
