import { describe, expect, it } from 'vitest';
import type { PresidentState } from '@/lib/games/president/module';
import {
  createEvening,
  hostPickGame,
  hostStartGame,
  startEvening,
  tick,
  toPublicEvening,
} from './index';
import { seeded } from './simulate';

const T0 = 1_700_000_000_000;

/** Stage 9: a phone that is asleep when a game starts only watches that game. */
describe('asleep phones watch', () => {
  const evening = (ids: string[]) =>
    startEvening(createEvening(), ids, T0, seeded(4), {
      chooser: 'host',
      rulesGate: true,
      gamePool: ['president', 'dummy_house', 'coin_flip'],
    });
  const awake = (asleep: string[]) => (id: string) => !asleep.includes(id);

  it('a prize game starts without the sleeper, and the phone is told so', () => {
    let s = evening(['a', 'b', 'c', 'd']);
    s = hostPickGame(s, 'president', T0);
    s = hostStartGame(s, T0, seeded(1), awake(['d']));
    expect(s.phase).toBe('playing');
    expect((s.game as PresidentState).playerIds).toEqual(['a', 'b', 'c']);
    expect(toPublicEvening(s, T0).gamePlayers).toEqual(['a', 'b', 'c']);
  });

  it('the same through the clock (no rules screen) and for a house game', () => {
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, seeded(2), {
      chooser: 'host',
      gamePool: ['dummy_house', 'coin_flip'],
    });
    s = hostPickGame(s, 'dummy_house', T0);
    s = tick(s, s.phaseEndsAt!, { rng: seeded(3), isConnected: awake(['b']) });
    expect(s.phase).toBe('playing');
    expect(s.gamePlayers).toEqual(['a', 'c']);
  });

  it('too few awake for the game: everyone plays, as before', () => {
    let s = evening(['a', 'b', 'c']);
    s = hostPickGame(s, 'president', T0);
    s = hostStartGame(s, T0, seeded(1), awake(['c']));
    expect((s.game as PresidentState).playerIds).toEqual(['a', 'b', 'c']);
  });

  it('a ranked game: a sleeper who bet still plays, one who did not watches', () => {
    let s = startEvening(createEvening(), ['a', 'b', 'c'], T0, seeded(5), {
      chooser: 'host',
      gamePool: ['coin_flip', 'dummy_house'],
    });
    s = hostPickGame(s, 'coin_flip', T0);
    s = tick(s, s.phaseEndsAt!, { rng: seeded(6), isConnected: () => true });
    expect(s.phase).toBe('betting');
    // b bets then falls asleep; c never bets and sleeps.
    s = { ...s, round: { ...s.round!, locked: { a: 50, b: 50 } } };
    s = { ...s, phase: 'reveal', phaseEndsAt: T0 + 1 };
    s = tick(s, T0 + 2, { rng: seeded(7), isConnected: awake(['b', 'c']) });
    expect(s.phase).toBe('playing');
    expect(s.gamePlayers).toEqual(['a', 'b']);
  });
});
