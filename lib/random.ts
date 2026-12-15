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
