import {
  FULL_CARDS,
  FULL_KING_RESERVE_MINUTES,
  FULL_LAST_ROUND_MINUTES,
  FULL_LAST_ROUND_POOL,
  FULL_LENGTH_MEMORY,
  FULL_POWER_DOUBLE_GAP,
  FULL_POWER_PICK_GAP,
  FULL_POWER_VETO_GAP,
  FULL_ROUND_EXTRA_MINUTES,
  gameLength,
  gameMinutes,
} from '@/lib/economy/config';
import { Rng, shuffle } from '@/lib/random';
import { CategoryId } from './categories';
import { GAME_CATALOG, GameId } from './games';
import { median } from './wheel';

/**
 * Stage 20, the full evening: which cards are on the table (docs/evening.md). Pure
 * decisions with the randomness passed in; the evening itself is `full.ts`.
 */

/** How long each game really took here, in milliseconds, the last ones last. */
export type GameLengths = Partial<Record<GameId, number[]>>;

export interface PlayedGame {
  id: GameId;
  at: number;
}

const MINUTE = 60_000;

/** Minutes a game takes: the median of the last times it was played, or the estimate. */
export function minutesOf(id: GameId, lengths: GameLengths = {}): number {
  const real = lengths[id]?.slice(-FULL_LENGTH_MEMORY) ?? [];
  return real.length ? median(real) / MINUTE : gameMinutes(id);
}

export function rememberLength(lengths: GameLengths, id: GameId, ms: number): GameLengths {
  if (!(ms > 0)) return lengths;
  const list = [...(lengths[id] ?? []), Math.round(ms)].slice(-FULL_LENGTH_MEMORY);
  return { ...lengths, [id]: list };
}

/** When the games must be over: the rest of the evening belongs to the king duel. */
export const gamesUntil = (endsAt: number) => endsAt - FULL_KING_RESERVE_MINUTES * MINUTE;

/** This game, with its vote, still leaves room for the last round. */
export function fitsClock(id: GameId, now: number, endsAt: number, lengths: GameLengths): boolean {
  const minutes = minutesOf(id, lengths) + FULL_ROUND_EXTRA_MINUTES + FULL_LAST_ROUND_MINUTES;
  return now + minutes * MINUTE <= gamesUntil(endsAt);
}

/**
 * The games of the last round: the ones that end closest to when the king duel should start.
 * Running over counts double, so with little time left these are simply the shortest.
 */
export function lastRoundPool(
  pool: ReadonlyArray<GameId>,
  now: number,
  endsAt: number,
  lengths: GameLengths,
): GameId[] {
  const room = (gamesUntil(endsAt) - now) / MINUTE - FULL_ROUND_EXTRA_MINUTES;
  const off = (id: GameId) => {
    const over = minutesOf(id, lengths) - room;
    return over > 0 ? over * 2 : -over;
  };
  // The pot is doubled, so games with a pot come first.
  const prizes = pool.filter((id) => GAME_CATALOG[id].kind === 'prize');
  return [...(prizes.length ? prizes : pool)]
    .sort((a, b) => off(a) - off(b))
    .slice(0, FULL_LAST_ROUND_POOL);
}

export interface CardInput {
  /** Games that can be played right now (enough players, bots allowed…) and fit the clock. */
  pool: ReadonlyArray<GameId>;
  /** The games of the evening so far, in order. */
  played: ReadonlyArray<PlayedGame>;
  lengths: GameLengths;
  rng: Rng;
}

/**
 * The cards of one vote. Rules: not a category twice in a row, no long game after a long
 * one, no game twice in an evening, and three different categories when possible. With fewer
 * than three games left the rules give way in this order: category, length, repeat (and
 * then the games played longest ago come first).
 */
export function pickCards({ pool, played, lengths, rng }: CardInput): GameId[] {
  const last = played[played.length - 1]?.id;
  const lastCategory = last && GAME_CATALOG[last].category;
  const isLong = (id: GameId) => gameLength(minutesOf(id, lengths)) === 'long';
  const longLast = !!last && isLong(last);
  const lastAt = (id: GameId) => played.reduce((at, g, i) => (g.id === id ? i : at), -1);

  const fresh = pool.filter((id) => lastAt(id) < 0);
  const lengthOk = (id: GameId) => !(longLast && isLong(id));
  const cards: GameId[] = [];
  const add = (from: GameId[], ordered = false) => {
    const left = (ordered ? from : shuffle(from, rng)).filter((id) => !cards.includes(id));
    // A new category first, and only then a second card of one that is already there.
    for (const newCategory of [true, false])
      for (const id of left) {
        if (cards.length >= FULL_CARDS) return;
        const category = GAME_CATALOG[id].category;
        const seen = cards.some((c) => GAME_CATALOG[c].category === category);
        if (!cards.includes(id) && (!newCategory || !seen)) cards.push(id);
      }
  };
  add(fresh.filter((id) => lengthOk(id) && GAME_CATALOG[id].category !== lastCategory));
  add(fresh.filter(lengthOk));
  add(fresh);
  // Everything suitable was played: what was played longest ago comes back first.
  add(
    pool.filter((id) => lastAt(id) >= 0 && id !== last).sort((a, b) => lastAt(a) - lastAt(b)),
    true,
  );
  add([...pool]);
  return shuffle(cards, rng);
}

/**
 * Something that happens about once in `every` rounds, `since` rounds after the last time:
 * never two rounds early, certain one round late.
 */
export function dueNow(since: number, every: number, rng: Rng): boolean {
  if (since < every - 1) return false;
  if (since > every) return true;
  return rng() < (since === every ? 1 / 2 : 1 / 3);
}

export type PowerKind = 'double' | 'veto' | 'pick';

/** The power of the last place, by how far they are behind the median player. */
export function powerFor(
  wallets: Readonly<Record<string, number>>,
  ids: ReadonlyArray<string>,
  rng: Rng,
): { id: string; kind: PowerKind } | null {
  if (ids.length < 3) return null;
  const low = Math.min(...ids.map((id) => wallets[id] ?? 0));
  const id = shuffle(
    ids.filter((x) => (wallets[x] ?? 0) === low),
    rng,
  )[0];
  const mid = median(ids.map((x) => wallets[x] ?? 0));
  const gap = mid > 0 ? (mid - low) / mid : 0;
  if (gap <= FULL_POWER_DOUBLE_GAP) return null;
  if (gap <= FULL_POWER_VETO_GAP) return { id, kind: 'double' };
  return { id, kind: gap <= FULL_POWER_PICK_GAP ? 'veto' : 'pick' };
}

/** Players from the most chips to the fewest; players who tie in a random order. */
export function standings(
  wallets: Readonly<Record<string, number>>,
  ids: ReadonlyArray<string>,
  rng?: Rng,
): string[] {
  const list = rng ? shuffle(ids, rng) : [...ids];
  return list.sort((a, b) => (wallets[b] ?? 0) - (wallets[a] ?? 0));
}

export const categoryOf = (id: GameId): CategoryId => GAME_CATALOG[id].category;
