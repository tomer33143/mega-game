import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import type { GameId } from './games';
import {
  EveningError,
  createEvening,
  gameAction,
  hostEndGameNow,
  hostPause,
  hostPickGame,
  hostResume,
  hostStartGame,
  hostUnpickGame,
  nextDeadline,
  skipBroken,
  startEvening,
  tick,
} from './evening';
import type { EveningState } from './evening';
import { toPublicEvening } from './public';
import { playEvening, seeded } from './simulate';

/**
 * Stage 7.5: the rules screen waits for the host's "start the game", and the stop
 * button pauses any game (every clock stands still) or ends it on the spot, with
 * every chip accounted for.
 */
const T0 = 1_800_000_000_000;
const PLAYERS = ['a', 'b', 'c', 'd', 'e', 'f'];
const rng = seeded(5);

function gatedEvening(): EveningState {
  const cfg = {
    chooser: 'host' as const,
    rulesGate: true,
    waitForPlayers: true,
    totalGames: 0,
    gamePool: ['dummy', 'crash', 'trivia'] as GameId[],
  };
  return startEvening(createEvening(cfg), PLAYERS, T0, rng, cfg);
}

describe('stage 7.5: rules before the game', () => {
  it('a picked game waits on the rules until the host starts it', () => {
    let s = hostPickGame(gatedEvening(), 'crash', T0 + 1000);
    expect(s.choice?.rules).toBe(true);
    expect(s.phaseEndsAt).toBeNull();
    expect(toPublicEvening(s, T0 + 1000).choice?.rules).toBe(true);
    // Time passes: still on the rules.
    const later = tick(s, T0 + 600_000, { isConnected: () => true, rng });
    expect(later.phase).toBe('choosing');
    s = hostStartGame(later, T0 + 600_000, rng);
    expect(s.phase).toBe('playing');
    expect(s.game?.kind).toBe('crash');
  });

  it('"another game" goes back to the picker', () => {
    const s = hostUnpickGame(hostPickGame(gatedEvening(), 'trivia', T0 + 1000));
    expect(s.choice?.picked).toBeNull();
    expect(s.choice?.rules).toBe(false);
    expect(hostPickGame(s, 'dummy', T0 + 2000).choice?.picked).toBe('dummy');
  });

  it('without the gate (old backups, tests) the game starts by itself', () => {
    const cfg = { chooser: 'host' as const, waitForPlayers: true, totalGames: 0 };
    const s0 = startEvening(createEvening(cfg), PLAYERS, T0, rng, cfg);
    const s = hostPickGame(s0, 'crash', T0);
    expect(s.choice?.rules).toBe(false);
    expect(() => hostStartGame(s, T0, rng)).toThrow(EveningError);
    const later = tick(s, T0 + 10_000, { isConnected: () => true, rng });
    expect(later.phase).toBe('playing');
  });

  it('a whole gated evening plays through, balanced', () => {
    const { final } = playEvening(['a', 'b', 'c', 'd'], 4, 3, {
      config: { chooser: 'host', rulesGate: true },
    });
    expect(final.phase).toBe('finished');
    expect(checkBalance(final.economy).ok).toBe(true);
  });
});

describe('stage 7.5: pause', () => {
  it('nothing moves while paused, and every deadline resumes where it stopped', () => {
    let s = hostStartGame(hostPickGame(gatedEvening(), 'crash', T0), T0, rng);
    const deadline = nextDeadline(s)!;
    expect(deadline).toBeGreaterThan(T0);
    s = hostPause(s, T0 + 1000);
    expect(nextDeadline(s)).toBeNull();
    expect(toPublicEvening(s, T0 + 50_000).paused).toBe(true);
    // A minute later, still the same state.
    expect(tick(s, T0 + 61_000, { isConnected: () => true, rng })).toBe(s);
    expect(() => gameAction(s, 'a', { type: 'bet', amount: 50 }, T0 + 2000, rng)).toThrow('PAUSED');
    const resumed = hostResume(s, T0 + 61_000);
    expect(resumed.paused).toBeNull();
    expect(nextDeadline(resumed)).toBe(deadline + 60_000);
    // The ledger keeps its real times.
    expect(resumed.economy).toBe(s.economy);
  });

  it('only a game can be paused', () => {
    expect(() => hostPause(gatedEvening(), T0)).toThrow(EveningError);
  });
});

/** Every game we offer, with a stop pressed at many moments. */
const GAMES: GameId[] = [
  'dummy',
  'poker',
  'blackjack',
  'roulette',
  'crash',
  'hilo',
  'scratch',
  'trivia',
  'trivia_math',
  'clue',
  'triples',
  'grab',
  'liar',
  'memory',
  'race',
  'perfect_stop',
  'cups',
  'pong',
  'capture_flag',
  'hexfall',
  'volleyball',
  'impostor',
  'impostor_questions',
  'wavelength',
  'colour_cue',
  'sketch',
  'most_me',
  'double',
  'town',
];

function endNowAt(game: GameId, seed: number) {
  let steps = 0;
  let ended: EveningState | null = null;
  const target = 1 + Math.floor(seeded(seed * 17)() * (game === 'dummy' ? 6 : 12));
  let i = 0;
  const order: GameId[] = [game, game === 'dummy' ? 'crash' : 'dummy'];
  const { final } = playEvening(PLAYERS, 1, seed, {
    config: { chooser: 'host', rulesGate: true, gamePool: [...new Set(order)] },
    vote: () => order[i++ % order.length],
    onStep: (s: EveningState, now: number) => {
      if (ended || !['betting', 'reveal', 'buyin', 'playing'].includes(s.phase)) return s;
      if (++steps < target) return s;
      ended = hostEndGameNow(hostPause(s, now), now + 5000);
      return ended;
    },
  });
  return { final, ended: ended as EveningState | null };
}

describe('stage 7.5: end the game now', () => {
  for (const game of GAMES) {
    it(`${game}: ends at once, balanced, nothing left in escrow`, () => {
      let ends = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const { final, ended } = endNowAt(game, seed);
        if (ended) {
          ends++;
          expect(['results', 'choosing', 'wheel'].includes(ended.phase)).toBe(true);
          expect(ended.paused ?? null).toBeNull();
          expect(checkBalance(ended.economy).ok).toBe(true);
        }
        expect(final.phase).toBe('finished');
        expect(checkBalance(final.economy).ok).toBe(true);
        for (const pot of Object.values(final.economy.escrow))
          expect(Object.values(pot).every((v) => v === 0)).toBe(true);
      }
      expect(ends).toBeGreaterThan(3);
    });
  }
});

describe('a screen that keeps breaking', () => {
  it('is left behind, balanced and back at the picker, from every phase', () => {
    for (const id of ['dummy', 'crash', 'trivia'] as GameId[]) {
      const picked = hostPickGame(gatedEvening(), id, T0 + 1000);
      expect(skipBroken(picked, T0 + 2000, rng).choice?.picked).toBeNull();
      const running = hostStartGame(picked, T0 + 2000, rng);
      const results = hostEndGameNow(hostPause(running, T0 + 3000), T0 + 4000);
      for (const s of [running, hostPause(running, T0 + 3000), results]) {
        const next = skipBroken(s, T0 + 5000, rng);
        expect(next.phase).toBe('choosing');
        expect(next.paused ?? null).toBeNull();
        expect(checkBalance(next.economy).ok).toBe(true);
      }
    }
  });
});
