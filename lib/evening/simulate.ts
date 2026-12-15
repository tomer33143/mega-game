/**
 * Test/simulation driver: plays a whole evening exactly like the TV host does
 * (timers, phone actions, TV refreshes) and checks the economy is balanced after
 * every single step. Used by the M7 scenario tests and the tuning simulation.
 * Not imported by the app.
 */
import { checkBalance } from '@/lib/economy';
import { CoinSide } from '@/lib/games/coinFlip';
import { Rng } from '@/lib/random';
import {
  coinGuess,
  createEvening,
  EveningState,
  placeBet,
  spinWheel,
  startEvening,
  tick,
  toWalletState,
} from './index';

const T0 = 1_700_000_000_000;

export function seeded(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);
export const refresh = (s: EveningState): EveningState => JSON.parse(JSON.stringify(s));

export interface Script {
  /** Bet for a player at the start of betting: a number (clamped to the limits), 'max', or null (no bet). */
  bet?: (id: string, s: EveningState) => number | 'max' | null;
  /** Guess for a player on a flip, or null (no guess). */
  guess?: (id: string, flip: number, s: EveningState) => CoinSide | null;
  connected?: (id: string, s: EveningState) => boolean;
  /** Hook after each step (e.g. late joins). */
  onStep?: (s: EveningState) => EveningState;
  /** Round-trip the state through JSON after every step, like a TV refresh. */
  refreshEveryStep?: boolean;
}

export interface Run {
  final: EveningState;
  history: EveningState[];
}

/** Plays a whole evening the way the host does, asserting balance at every step. */
export function playEvening(
  players: string[],
  games: number,
  seed: number,
  script: Script = {},
): Run {
  const rng = seeded(seed);
  const actRng = seeded(seed * 7 + 1);
  const isConnected = (id: string) => script.connected?.(id, s) ?? true;
  let now = T0;
  let s = startEvening(createEvening(), players, now, rng, { totalGames: games });
  const history: EveningState[] = [];
  const handled = new Set<string>();

  const check = () => {
    const balance = checkBalance(s.economy);
    if (!balance.ok)
      throw new Error(`unbalanced: expected ${balance.expected}, found ${balance.actual}`);
    history.push(s);
    if (script.onStep) s = script.onStep(s);
    if (script.refreshEveryStep) s = refresh(s);
  };

  for (let step = 0; step < 2000 && s.phase !== 'finished'; step++) {
    // --- phone actions for the current phase (once per phase/flip) ---------------
    const key = `${s.gameNumber}:${s.phase}:${s.game?.flip ?? 0}:${s.game?.stage ?? ''}`;
    if (!handled.has(key)) {
      handled.add(key);
      if (s.phase === 'betting') {
        for (const id of s.playerIds) {
          if (!isConnected(id) || id in s.round!.locked) continue;
          const want = script.bet ? script.bet(id, s) : Math.round(actRng() * 300);
          if (want === null) continue;
          const w = toWalletState(s, id);
          const amount = want === 'max' ? w.maxBet : Math.min(w.maxBet, Math.max(w.minBet, want));
          s = placeBet(s, id, amount, true, now, isConnected);
          check();
        }
      } else if (s.phase === 'playing' && s.game?.stage === 'guessing') {
        for (const id of [...s.game.playerIds]) {
          if (!isConnected(id)) continue;
          const side = script.guess
            ? script.guess(id, s.game!.flip, s)
            : actRng() < 0.5
              ? 'heads'
              : 'tails';
          if (side === null || s.phase !== 'playing' || s.game?.stage !== 'guessing') continue;
          s = coinGuess(s, id, side, now, rng, isConnected);
          check();
        }
      } else if (s.phase === 'wheel' && s.wheel.current?.status === 'waiting') {
        s = spinWheel(s, s.wheel.current.playerId, now, rng, actRng());
        check();
      }
    }

    // --- time passes to the next deadline -----------------------------------------
    const deadline =
      s.phase === 'playing' && s.game?.stageEndsAt ? s.game.stageEndsAt : s.phaseEndsAt;
    now = Math.max(now, deadline ?? now);
    s = tick(s, now, { rng, isConnected });
    check();
  }
  if (s.phase !== 'finished') throw new Error(`evening stuck in ${s.phase}`);
  return { final: s, history };
}

export const totalChips = (s: EveningState) =>
  Object.values(s.economy.wallets).reduce((a, b) => a + b, 0);
export const injected = (s: EveningState) =>
  s.economy.ledger.filter((e) => e.type === 'wheel_injection').reduce((a, e) => a + e.amount, 0);
export const granted = (s: EveningState) =>
  s.economy.ledger.filter((e) => e.type === 'grant').reduce((a, e) => a + e.amount, 0);
