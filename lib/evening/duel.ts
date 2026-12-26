import {
  DUEL_BLIND_FACTOR,
  DUEL_GAME_OPTIONS,
  DUEL_GAMES,
  DUEL_GAP_SHARE,
  DUEL_LOWER_HALF,
  DUEL_MAX,
  DUEL_MIN,
  KING_SHARE,
} from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import type { ExtrasResult } from './extras';
import { GameId } from './games';
import { standings } from './plan';

/**
 * Stage 20, the duels of the full evening: who, against whom and for how much. Pure
 * decisions; the flow (steps, clock, chips) is in `full.ts`.
 *
 * - `rob` (שוד): the opponent is always first place, so there is nobody to pick.
 * - `head` (ציד): the one who invited picks the prey, and gets a bonus for a win.
 * - `crown` (על הכתר): the winner also picks the next game.
 * - `blind` (עיוור): the wheel draws the game, and it is on half as much more.
 * - `king` (דו-קרב המלך): first against second at the end of the evening.
 */
export type DuelKind = 'rob' | 'head' | 'crown' | 'blind' | 'king';
export type DuelStep =
  'intro' | 'opponent' | 'game' | 'draw' | 'stakes' | 'play' | 'between' | 'done';

export interface DuelState {
  kind: DuelKind;
  step: DuelStep;
  /** Who invited (the king duel: first place). */
  a: string;
  /** The opponent (the king duel: second place). Null until picked. */
  b: string | null;
  /** Who `a` may pick, best first. */
  candidates: string[];
  /** Chips the duel is on. The loser never pays more than they have. */
  amount: number;
  /** Games to pick from (or on the wheel). */
  options: GameId[];
  /** Games played or picked, in order. The king duel: up to three. */
  games: GameId[];
  /** Whose pick of a game it is now (the king duel: a, then b). */
  picker: string | null;
  wins: Record<string, number>;
  /** Who won each game, in order. */
  winners: string[];
  /** Points of the last game, for the screen. */
  scores: Record<string, number> | null;
  /** The last game ended level (the king duel: `coin` decided). */
  drawn: boolean;
  /** Drawn before every game of the king duel: true = `a` takes a tie. */
  coin: boolean;
  /** What the others bet on the last game, and what they got. */
  audience: ExtrasResult['audience'];
  /** Set when it is over: null = a tie or called off. */
  winner: string | null;
  /** What really moved. */
  paid: number;
  bonus: number;
  /** Called off: a side fell asleep, or the host stopped it. No chips moved. */
  cancelled: boolean;
  /** Since when a side is gone (host clock), 0 = here. */
  goneAt: Record<string, number>;
  /** The king duel: could second place end the evening on top? */
  upset: boolean;
}

type Wallets = Readonly<Record<string, number>>;
const chips = (w: Wallets, id: string) => w[id] ?? 0;

/** What a duel between these two is on. */
export function duelAmount(kind: DuelKind, wallets: Wallets, a: string, b: string): number {
  if (kind === 'king')
    return Math.round(Math.max(chips(wallets, a), chips(wallets, b)) * KING_SHARE);
  const gap = Math.abs(chips(wallets, a) - chips(wallets, b));
  const base = Math.min(DUEL_MAX, Math.max(DUEL_MIN, Math.round(gap * DUEL_GAP_SHARE)));
  return kind === 'blind' ? Math.round(base * DUEL_BLIND_FACTOR) : base;
}

/** Can second place pass first place in the king duel? Only from a gap under 40% of the lead. */
export function upsetPossible(wallets: Wallets, first: string, second: string): boolean {
  const amount = duelAmount('king', wallets, first, second);
  return chips(wallets, first) - chips(wallets, second) < 2 * amount;
}

const empty = (kind: DuelKind, a: string): DuelState => ({
  kind,
  step: 'intro',
  a,
  b: null,
  candidates: [],
  amount: 0,
  options: [],
  games: [],
  picker: null,
  wins: {},
  winners: [],
  scores: null,
  drawn: false,
  coin: false,
  audience: null,
  winner: null,
  paid: 0,
  bonus: 0,
  cancelled: false,
  goneAt: {},
  upset: false,
});

/** Short games a duel can be played with, out of what the build offers. */
export const duelGames = (pool: ReadonlyArray<GameId>): GameId[] =>
  pool.filter((id) => DUEL_GAMES.includes(id));

/**
 * A new duel, or null when no two players are left for one. Everyone is in one duel an
 * evening, whether they invited or were invited.
 */
export function newDuel(input: {
  /** Players who are awake, in the evening. */
  ids: ReadonlyArray<string>;
  /** Who already had a duel. */
  duelled: ReadonlyArray<string>;
  wallets: Wallets;
  pool: ReadonlyArray<GameId>;
  rng: Rng;
}): DuelState | null {
  const { ids, duelled, wallets, pool, rng } = input;
  const games = duelGames(pool);
  const order = standings(wallets, ids, rng);
  const free = order.filter((id) => !duelled.includes(id));
  if (free.length < 2 || !games.length) return null;
  const leader = order[0];
  const lower = free.filter((id) => order.indexOf(id) >= Math.ceil(order.length / 2));
  const upper = free.filter((id) => !lower.includes(id));
  const roll = rng() < DUEL_LOWER_HALF ? lower : upper;
  const half = roll.length ? roll : free;
  const a = shuffle(half, rng)[0];
  const kinds: DuelKind[] = ['head', 'crown', 'blind'];
  if (a !== leader && free.includes(leader)) kinds.push('rob');
  const kind = shuffle(kinds, rng)[0];
  const candidates = kind === 'rob' ? [leader] : free.filter((id) => id !== a);
  return {
    ...empty(kind, a),
    candidates,
    options: kind === 'blind' ? games : shuffle(games, rng).slice(0, DUEL_GAME_OPTIONS),
  };
}

/** The opponent is known: the amount is on the table. */
export function withOpponent(d: DuelState, b: string, wallets: Wallets): DuelState {
  return { ...d, b, amount: duelAmount(d.kind, wallets, d.a, b), wins: { [d.a]: 0, [b]: 0 } };
}

/** The last duel of the evening, or null when there are not two players awake for it. */
export function kingDuel(
  ids: ReadonlyArray<string>,
  wallets: Wallets,
  pool: ReadonlyArray<GameId>,
  rng: Rng,
): DuelState | null {
  const games = duelGames(pool);
  const [first, second] = standings(wallets, ids, rng);
  if (!second || !games.length || chips(wallets, first) <= 0) return null;
  return {
    ...withOpponent({ ...empty('king', first), candidates: [second] }, second, wallets),
    options: games,
    upset: upsetPossible(wallets, first, second),
  };
}
