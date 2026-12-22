import { Rng, shuffle } from '@/lib/random';

/**
 * Stage 13, shared by the detective games: dealing secret roles, the turn order,
 * and the "you may not type your own secret" rule.
 */

/** `count` random players for the special role, every player with the same chance. */
export function drawRoles(ids: ReadonlyArray<string>, count: number, rng: Rng): string[] {
  return shuffle(ids, rng).slice(0, count);
}

/**
 * A fresh random order. `keepFromFirst` (round 1: the impostors) never speaks first,
 * since the first speaker has heard nothing: they swap with a random other player.
 */
export function turnOrder(
  ids: ReadonlyArray<string>,
  rng: Rng,
  keepFromFirst: ReadonlyArray<string> = [],
): string[] {
  const order = shuffle(ids, rng);
  if (!keepFromFirst.includes(order[0])) return order;
  const free = order.map((id, i) => (keepFromFirst.includes(id) ? -1 : i)).filter((i) => i > 0);
  if (!free.length) return order;
  const j = free[Math.floor(rng() * free.length)];
  [order[0], order[j]] = [order[j], order[0]];
  return order;
}

/** For comparing words: without spaces. No Hebrew cleverness on purpose (see the plan). */
export const plainWord = (s: string): string => s.replace(/\s+/g, '');

/** Nobody may type their own secret (a citizen the word, an impostor the hint). */
export const isOwnSecret = (typed: string, secret: string): boolean =>
  plainWord(typed) === plainWord(secret);
