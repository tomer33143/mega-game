/** A random source returning a float in [0, 1). Injected so game logic stays testable. */
export type Rng = () => number;

/**
 * Cryptographically strong random in [0, 1). Used by the host for anything that
 * decides chips or outcomes (never Math.random).
 */
export const cryptoRandom: Rng = () => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
};

export function randomInt(rng: Rng, maxExclusive: number): number {
  return Math.floor(rng() * maxExclusive);
}

/** Fisher–Yates shuffle (returns a copy). */
export function shuffle<T>(items: ReadonlyArray<T>, rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A small deterministic generator (mulberry32) for content that must come out
 * the same again from a saved seed (math exercises). Not for chips or outcomes.
 */
export function seededRng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
