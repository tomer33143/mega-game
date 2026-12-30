import type { GameResult } from './evening';

/**
 * The night so far, in every evening: how many times each game was played, who won how
 * many, and the most chips anyone won in one game. Pure; the picker, the results and the
 * podium show it.
 */
export interface NightStats {
  /** Games played (not the called-off ones), by game id. */
  played: Record<string, number>;
  /** Games each player finished first in, with a profit. */
  wins: Record<string, number>;
  best: { id: string; chips: number; gameId: string; game: number } | null;
}

export const EMPTY_NIGHT: NightStats = { played: {}, wins: {}, best: null };

/** Adds one finished game. */
export function noteNight(night: NightStats | null | undefined, r: GameResult | null): NightStats {
  const n = night ?? EMPTY_NIGHT;
  if (!r || r.refunded) return n;
  const first = (r.ranking[0] ?? []).filter((id) => (r.net[id] ?? 0) > 0);
  const wins = { ...n.wins };
  for (const id of first) wins[id] = (wins[id] ?? 0) + 1;
  let best = n.best;
  for (const [id, chips] of Object.entries(r.net))
    if (chips > (best?.chips ?? 0)) best = { id, chips, gameId: r.gameId, game: r.gameNumber };
  return { played: { ...n.played, [r.gameId]: (n.played[r.gameId] ?? 0) + 1 }, wins, best };
}

export interface NightMove {
  place: number;
  /** Places climbed in this game (negative = fell). */
  up: number;
}

const placeIn = (w: Readonly<Record<string, number>>, id: string) =>
  1 + Object.values(w).filter((x) => x > w[id]).length;

/**
 * Everyone's place by wallet, against the place before this game. Players who were tied held
 * all the places of their tie together: whoever lands inside it has not moved (so nobody
 * "falls" in the first game, when everyone starts even).
 */
export function nightMoves(
  wallets: Readonly<Record<string, number>>,
  net: Readonly<Record<string, number>>,
): Record<string, NightMove> {
  const before = Object.fromEntries(
    Object.entries(wallets).map(([id, w]) => [id, w - (net[id] ?? 0)]),
  );
  return Object.fromEntries(
    Object.keys(wallets).map((id) => {
      const place = placeIn(wallets, id);
      const top = placeIn(before, id);
      const bottom = top - 1 + Object.values(before).filter((x) => x === before[id]).length;
      const up = place < top ? top - place : place > bottom ? bottom - place : 0;
      return [id, { place, up }];
    }),
  );
}

/** Someone who was not first and now is, alone. */
export function newLeader(
  wallets: Readonly<Record<string, number>>,
  net: Readonly<Record<string, number>>,
): string | null {
  const moves = nightMoves(wallets, net);
  const first = Object.keys(moves).filter((id) => moves[id].place === 1);
  return first.length === 1 && moves[first[0]].up > 0 ? first[0] : null;
}

/** Who is right above me, and how many chips pass them. Null for the first place. */
export function nextAbove(
  wallets: Readonly<Record<string, number>>,
  me: string,
): { id: string; chips: number } | null {
  const mine = wallets[me];
  if (mine === undefined) return null;
  let best: { id: string; chips: number } | null = null;
  for (const [id, w] of Object.entries(wallets))
    if (w > mine && (!best || w - mine + 1 < best.chips)) best = { id, chips: w - mine + 1 };
  return best;
}

/** The player with the most games won, when one alone has them (and at least two). */
export function mostWins(night: NightStats): { id: string; wins: number } | null {
  const sorted = Object.entries(night.wins).sort((a, b) => b[1] - a[1]);
  const [top, next] = sorted;
  if (!top || top[1] < 2 || top[1] === next?.[1]) return null;
  return { id: top[0], wins: top[1] };
}
