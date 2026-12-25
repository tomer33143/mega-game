import { describe, expect, it } from 'vitest';
import type { GameId } from '@/lib/evening';
import { driveFullEvening } from './drive';

/** Stage 20: bots alone play a full evening with real games, to the crown. */
describe('a full evening of bots', () => {
  const POOL: GameId[] = [
    'perfect_stop',
    'double',
    'trivia',
    'crash',
    'roulette',
    'grab',
    'triples',
    'yaniv',
    'cheat',
    'pong',
  ];
  for (const [players, seed] of [
    [4, 1],
    [6, 2],
  ] as const)
    it(`${players} bots, 30 minutes`, () => {
      const steps = new Set<string>();
      const r = driveFullEvening(players, seed, {
        minutes: 30,
        gamePool: POOL,
        onStep: (s) => {
          if (s.full?.duel) steps.add(s.full.duel.step);
          steps.add(s.phase);
        },
      });
      expect(r.stuck, r.final.phase).toBe(false);
      expect(r.illegal).toEqual([]);
      expect(r.final.full!.played.length).toBeGreaterThan(1);
      // (In half an hour a long game can swallow halftime.)
      if (seed === 1) expect(steps).toContain('halftime');
      expect(r.final.full!.duels.some((d) => d.kind === 'king' && d.winner)).toBe(true);
      expect(r.final.full!.king).toBeTruthy();
    }, 60_000);
});
