import {
  gameMinutes,
  MOMENT_BONUS,
  MOMENT_BONUS_MAX,
  MOMENT_STATS,
  PLACE_WEIGHTS,
  POT_EQUAL_SHARE,
  potPerPlayer,
} from '@/lib/economy/config';

/**
 * How the pot of a prize game is split (stage 20, docs/economy.md). Pure numbers: the
 * chips themselves move in lib/economy.
 */

type Scores = Readonly<Record<string, number>>;

/** The pot of a game for this many players: by the length of the game, one function for all. */
export function gamePot(gameId: string, participants: number): number {
  return potPerPlayer(gameMinutes(gameId)) * participants;
}

/** Splits `total` by score, rounded down; the remainder goes to first place. No points, no prize. */
export function splitPrize(scores: Scores, total: number): Record<string, number> {
  const ids = Object.keys(scores);
  const sum = ids.reduce((a, id) => a + Math.max(0, scores[id]), 0);
  const shares: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  if (sum <= 0 || total <= 0) return shares;
  let given = 0;
  for (const id of ids) {
    shares[id] = Math.floor((total * Math.max(0, scores[id])) / sum);
    given += shares[id];
  }
  const best = ids.reduce((a, b) => (scores[b] > scores[a] ? b : a));
  shares[best] += total - given;
  return shares;
}

const placeWeight = (place: number) => PLACE_WEIGHTS[Math.min(place, PLACE_WEIGHTS.length - 1)];

/**
 * Stage 20, every game that is not played in sides: 30% of the pot equally to everyone who
 * played, 70% by place. Players who tie add up the weights of their places and share them.
 * Rounded down, and what is left goes to first place.
 */
export function splitByPlace(scores: Scores, total: number): Record<string, number> {
  const ids = Object.keys(scores);
  const n = ids.length;
  if (!n || total <= 0) return Object.fromEntries(ids.map((id) => [id, 0]));
  const weight = Object.fromEntries(
    ids.map((id) => {
      const above = ids.filter((x) => scores[x] > scores[id]).length;
      const tied = ids.filter((x) => scores[x] === scores[id]).length;
      let sum = 0;
      for (let p = above; p < above + tied; p++) sum += placeWeight(p);
      return [id, sum / tied];
    }),
  );
  const all = ids.reduce((a, id) => a + weight[id], 0);
  const each = Math.floor((total * POT_EQUAL_SHARE) / n + 1e-9);
  const byPlace = total - Math.round(total * POT_EQUAL_SHARE);
  const out = Object.fromEntries(
    ids.map((id) => [id, each + Math.floor((byPlace * weight[id]) / all + 1e-9)]),
  );
  const best = ids.reduce((a, b) => (scores[b] > scores[a] ? b : a));
  out[best] += total - ids.reduce((a, id) => a + out[id], 0);
  return out;
}

/**
 * Games in sides: `floorShare` of the prize is split equally among everyone first (rounded
 * down), and the rest by score (`splitPrize`), so the winning side shares it.
 */
export function splitPrizeWithFloor(
  scores: Scores,
  total: number,
  floorShare: number,
): Record<string, number> {
  const ids = Object.keys(scores);
  const share = Math.min(1, Math.max(0, floorShare));
  if (!ids.length || share <= 0) return splitPrize(scores, total);
  const each = Math.floor((total * share) / ids.length);
  const byScore = splitPrize(scores, total - each * ids.length);
  return Object.fromEntries(ids.map((id) => [id, each + byScore[id]]));
}

/** Chips for the beautiful moments of a game, read from its stats. Only players with some. */
export function momentBonuses(
  gameId: string,
  stats: Readonly<Record<string, Readonly<Record<string, number>>>> | undefined,
): Record<string, number> {
  const key = MOMENT_STATS[gameId];
  if (!key || !stats) return {};
  return Object.fromEntries(
    Object.entries(stats)
      .map(([id, s]): [string, number] => [
        id,
        Math.min(MOMENT_BONUS_MAX, MOMENT_BONUS * Math.max(0, Math.floor(s[key] ?? 0))),
      ])
      .filter(([, chips]) => chips > 0),
  );
}
