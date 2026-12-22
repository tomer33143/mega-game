import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import { createEvening, hostPickGame, hostStartGame, startEvening } from '@/lib/evening/evening';
import type { GameId } from '@/lib/evening/games';
import { playEvening } from '@/lib/evening/simulate';
import { seededRng } from '@/lib/random';

const GAMES: GameId[] = ['impostor', 'impostor_questions'];
const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe('full evenings', () => {
  it.each(GAMES.flatMap((g) => [4, 8, 12].map((n) => [g, n] as const)))(
    '%s with %i: balanced, paid by side, logged',
    (game, n) => {
      for (let seed = 1; seed <= 4; seed++) {
        const { final, history } = playEvening(people(n), 1, seed, {
          config: { chooser: 'host', gamePool: [game, 'coin_flip'] },
          vote: () => game,
        });
        expect(checkBalance(final.economy).ok).toBe(true);
        const log = final.economy.ledger;
        const stats = log.filter((e) => e.type === 'game_stat' && e.meta?.gameId === game);
        expect(stats).toHaveLength(n);
        const played = history.filter((s) => s.phase === 'playing').pop()!;
        const g = played.game as unknown as { winner: string | null };
        const prize = log
          .filter((e) => e.type === 'trivia_prize')
          .reduce((sum, e) => sum + e.amount, 0);
        const share = game === 'impostor' ? 0.4 : 0.25;
        expect(prize).toBe(
          g.winner === 'citizens' ? 200 * n : g.winner === 'impostors' ? 200 * n * share : 0,
        );
      }
    },
  );
});

describe('no bots at this table', () => {
  const open = (ids: string[], pending: string[] = []) => ({
    ...startEvening(createEvening(), ids, 0, seededRng(1), {
      chooser: 'host',
      rulesGate: true,
      waitForPlayers: true,
      gamePool: [...GAMES, 'liar'],
    }),
    pendingIds: pending,
  });
  it('one bot closes it, and the screen says what to do', () => {
    const s = open([...people(5), 'bot_1']);
    for (const g of GAMES) {
      expect(s.choice!.disabled![g]).toBe('להסיר את הבוטים כדי לשחק');
      expect(() => hostPickGame(s, g, 1)).toThrow();
    }
    expect(s.choice!.disabled!.liar).toBeUndefined();
  });
  it('stays closed even when nothing else can be played', () => {
    const s = startEvening(createEvening(), ['p1', 'bot_1'], 0, seededRng(1), {
      chooser: 'host',
      gamePool: GAMES,
    });
    expect(Object.keys(s.choice!.disabled!)).toEqual(GAMES);
  });
  it('people only: four is the least, and they all play', () => {
    expect(open(people(3)).choice!.disabled!.impostor).toMatch(/4/);
    const s = hostStartGame(
      hostPickGame(open(people(4)), 'impostor', 1),
      2,
      seededRng(1),
      () => true,
    );
    expect(s.gamePlayers).toEqual(people(4));
  });
});
