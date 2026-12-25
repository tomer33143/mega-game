import type { GameLengths } from '@/lib/evening/plan';

/** Stage 20: how long every game really took on this TV (the last few times). */
const KEY = 'mega_game_lengths_v1';

export function loadLengths(): GameLengths {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (!data || typeof data !== 'object') return {};
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, v]) => Array.isArray(v) && v.length > 0 && v.every((x) => Number.isFinite(x) && x > 0),
      ),
    ) as GameLengths;
  } catch {
    return {};
  }
}

export function saveLengths(lengths: GameLengths): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(lengths));
  } catch {
    // Private mode or a full disk: the estimates are used.
  }
}
