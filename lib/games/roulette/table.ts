/**
 * European roulette table (stage 4): 37 pockets, bet keys, what each covers and
 * what it pays. Every bet returns 36/37 of the stake on average: the house edge
 * is 1/37 ≈ 2.7% for every bet type.
 *
 * Bet keys:
 *   n:17          straight up (0–36), 35:1
 *   sp:17-20      split, two neighbours on the table, 17:1
 *   co:17         corner, the square 17·18·20·21 (17 = its bottom-left), 8:1
 *   dz:1..3       dozen, 2:1
 *   col:1..3      column (col:1 = 1,4,7…), 2:1
 *   red black even odd low high    1:1
 */

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type PocketColor = 'red' | 'black' | 'green';
export const pocketColor = (n: number): PocketColor =>
  n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black';

/** Column of a number on the table (1 = 1,4,7…; 3 = 3,6,9…). */
export const columnOf = (n: number) => ((n - 1) % 3) + 1;

/** The numbers a bet covers, or null for an unknown or impossible bet. */
export function covered(key: string): number[] | null {
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  switch (key) {
    case 'red':
      return range(1, 36).filter((n) => REDS.has(n));
    case 'black':
      return range(1, 36).filter((n) => !REDS.has(n));
    case 'even':
      return range(1, 36).filter((n) => n % 2 === 0);
    case 'odd':
      return range(1, 36).filter((n) => n % 2 === 1);
    case 'low':
      return range(1, 18);
    case 'high':
      return range(19, 36);
  }
  const [kind, arg] = key.split(':');
  if (arg === undefined || !/^[0-9-]+$/.test(arg)) return null;
  if (kind === 'n') {
    const n = Number(arg);
    return Number.isInteger(n) && n >= 0 && n <= 36 ? [n] : null;
  }
  if (kind === 'dz' || kind === 'col') {
    const k = Number(arg);
    if (![1, 2, 3].includes(k)) return null;
    return kind === 'dz'
      ? range(12 * (k - 1) + 1, 12 * k)
      : range(1, 36).filter((n) => columnOf(n) === k);
  }
  if (kind === 'sp') {
    const [a, b] = arg.split('-').map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 36 || a >= b) return null;
    const sameRowNeighbour = b === a + 1 && columnOf(a) !== 3;
    const nextColumn = b === a + 3;
    return sameRowNeighbour || nextColumn ? [a, b] : null;
  }
  if (kind === 'co') {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 1 || n + 4 > 36 || columnOf(n) === 3) return null;
    return [n, n + 1, n + 3, n + 4];
  }
  return null;
}

/** Profit multiple for a bet covering `k` numbers: 36/k − 1 (35, 17, 8, 2, 1). */
export const payoutRatio = (k: number) => 36 / k - 1;

/** What a bet returns (stake included) when `result` comes up; 0 if it lost. */
export function betReturn(key: string, amount: number, result: number): number {
  const nums = covered(key);
  if (!nums || !nums.includes(result)) return 0;
  return amount * (payoutRatio(nums.length) + 1);
}

export const validBet = (key: string) => covered(key) !== null;
