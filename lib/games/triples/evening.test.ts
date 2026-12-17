import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { GAME_CATALOG, unavailableReason } from '@/lib/evening/games';
import { playEvening } from '@/lib/evening/simulate';

/** Stage 6: whole evenings through the two fast board games, refreshes included. */
describe('stage 6 in an evening', () => {
  for (const [game, sizes] of [
    ['triples', [2, 5, 12]],
    ['grab', [3, 6, 12]],
  ] as const) {
    for (const n of sizes) {
      it(`${game} with ${n} players: balanced, a prize is paid, stats logged`, () => {
        const { final, history } = playEvening(
          Array.from({ length: n }, (_, i) => `p${i + 1}`),
          2,
          n * 7 + game.length,
          { config: { chooser: 'host', gamePool: [game, 'crash'] }, vote: () => game },
        );
        expect(final.phase).toBe('finished');
        expect(checkBalance(final.economy).ok).toBe(true);
        expect(
          final.economy.ledger.some((e) => e.type === 'game_stat' && e.meta?.gameId === game),
        ).toBe(true);
        expect(final.economy.ledger.some((e) => e.type === 'trivia_prize')).toBe(true);
        // Every step of the game survives a backup round trip (refresh of the TV).
        for (const s of history.filter((h) => h.phase === 'playing').slice(0, 50))
          expect(JSON.parse(JSON.stringify(s))).toEqual(s);
      });
    }
  }

  it('the picker: triples from 2, grab from 3', () => {
    expect(GAME_CATALOG.triples.category).toBe('board');
    expect(GAME_CATALOG.grab.category).toBe('board');
    expect(unavailableReason('grab', { players: 2, withChips: 2, blockedRepeat: null })).toBe(
      'צריך לפחות 3 שחקנים',
    );
    expect(
      unavailableReason('triples', { players: 2, withChips: 2, blockedRepeat: null }),
    ).toBeNull();
  });
});
