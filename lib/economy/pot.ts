/**
 * Pot math for ranked games (coin flip, trivia, impostor, mafia).
 * Pure functions over integers — no state, no randomness.
 */

/**
 * A ranking is an ordered list of tie groups: ranking[0] is first place.
 * Players in the same group are tied. Example: [['a'], ['b', 'c'], ['d']].
 */
export type Ranking = ReadonlyArray<ReadonlyArray<string>>;

export interface PotLayer {
  /** Chips each participant put into this layer. */
  perPlayer: number;
  /** Total chips in the layer (perPlayer × participants). */
  total: number;
  /** Who contributed to (and competes for) this layer. */
  participants: string[];
  /** What each participant receives from this layer. */
  payouts: Record<string, number>;
}

export interface PotDistribution {
  layers: PotLayer[];
  /** Total chips returned to each bettor (includes their own stake if won back). */
  payouts: Record<string, number>;
  /** payout − bet for every bettor. */
  net: Record<string, number>;
  potTotal: number;
}

/** Number of paid places among `n` competitors: floor(n/2), at least 1. */
export function paidPlaces(n: number): number {
  return Math.max(1, Math.floor(n / 2));
}

/** Weights for paid places: place 1 → k, place 2 → k−1, … place k → 1. */
export function placeWeights(n: number): number[] {
  const k = paidPlaces(n);
  return Array.from({ length: k }, (_, i) => k - i);
}

/**
 * Builds main + side pot layers from the bets (like poker side pots).
 * Each distinct bet level opens a layer that only players who bet at least
 * that much compete for, so nobody can win chips above their own stake level.
 */
export function buildPotLayers(
  bets: Readonly<Record<string, number>>,
): Omit<PotLayer, 'payouts'>[] {
  const entries = Object.entries(bets).filter(([, amount]) => amount > 0);
  const levels = Array.from(new Set(entries.map(([, a]) => a))).sort((a, b) => a - b);
  const layers: Omit<PotLayer, 'payouts'>[] = [];
  let prev = 0;
  for (const level of levels) {
    const participants = entries.filter(([, a]) => a >= level).map(([id]) => id);
    const perPlayer = level - prev;
    layers.push({ perPlayer, total: perPlayer * participants.length, participants });
    prev = level;
  }
  return layers;
}

/**
 * Restricts a ranking to `participants`. Participants missing from the ranking
 * (e.g. disconnected with a locked bet and no result) are tied for last place.
 */
export function normalizeRanking(
  ranking: Ranking,
  participants: ReadonlyArray<string>,
): string[][] {
  const wanted = new Set(participants);
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const group of ranking) {
    const g = group.filter((id) => wanted.has(id) && !seen.has(id));
    g.forEach((id) => seen.add(id));
    if (g.length > 0) groups.push(g);
  }
  const missing = participants.filter((id) => !seen.has(id));
  if (missing.length > 0) groups.push(missing);
  return groups;
}

/**
 * Splits one layer between its participants by rank.
 * - Top half wins with descending weights (k, k−1, …, 1).
 * - Tied players share the prizes of the places they occupy equally.
 * - Whole chips only; the leftover goes to first place (round-robin inside a
 *   tied first place, in ranking order).
 * - A lone participant simply gets the layer back.
 */
export function splitLayer(
  total: number,
  participants: ReadonlyArray<string>,
  ranking: Ranking,
): Record<string, number> {
  const payouts: Record<string, number> = {};
  participants.forEach((id) => (payouts[id] = 0));
  if (total <= 0 || participants.length === 0) return payouts;

  const groups = normalizeRanking(ranking, participants);
  const weights = placeWeights(participants.length);
  const weightSum = weights.reduce((a, b) => a + b, 0);

  let place = 0;
  let distributed = 0;
  for (const group of groups) {
    let groupWeight = 0;
    for (let i = place; i < place + group.length; i++) groupWeight += weights[i] ?? 0;
    place += group.length;
    if (groupWeight === 0) continue;
    // Exact share per player = total × groupWeight / (weightSum × groupSize), floored.
    const each = Math.floor((total * groupWeight) / (weightSum * group.length));
    for (const id of group) {
      payouts[id] += each;
      distributed += each;
    }
  }

  let remainder = total - distributed;
  const first = groups[0];
  for (let i = 0; remainder > 0; i = (i + 1) % first.length, remainder--) {
    payouts[first[i]] += 1;
  }
  return payouts;
}

/** Full ranked-pot distribution across all layers. */
export function distributeRankedPot(
  bets: Readonly<Record<string, number>>,
  ranking: Ranking,
): PotDistribution {
  const payouts: Record<string, number> = {};
  const net: Record<string, number> = {};
  let potTotal = 0;
  for (const [id, amount] of Object.entries(bets)) {
    if (amount > 0) {
      payouts[id] = 0;
      potTotal += amount;
    }
  }

  const layers: PotLayer[] = buildPotLayers(bets).map((layer) => {
    const layerPayouts = splitLayer(layer.total, layer.participants, ranking);
    for (const [id, amount] of Object.entries(layerPayouts)) payouts[id] += amount;
    return { ...layer, payouts: layerPayouts };
  });

  for (const id of Object.keys(payouts)) net[id] = payouts[id] - bets[id];
  return { layers, payouts, net, potTotal };
}
