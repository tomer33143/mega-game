/**
 * Geometry of the bankrupt wheel, shared by the TV and the phone so both land
 * on exactly the same spot. Pure and deterministic: no randomness here — the
 * prize itself is drawn on the host with crypto (see wheel.ts); this only
 * decides *where* on the wheel the already-drawn prize is shown.
 */

export interface WheelSegment {
  prizeIndex: number;
  /** Start angle in degrees, clockwise from the top. */
  start: number;
  /** Angular size in degrees. */
  size: number;
}

/** Pieces per 100% of chance: 0.3 → 6 slices, 0.02 → 1 thin slice. */
const PIECES_PER_UNIT = 20;

/**
 * Splits each prize into slices whose total angle is exactly its chance, and
 * interleaves them around the wheel so equal prizes are spread out.
 */
export function buildWheelSegments(chances: ReadonlyArray<number>): WheelSegment[] {
  const total = chances.reduce((a, b) => a + b, 0) || 1;
  const items: Array<{ prizeIndex: number; pos: number; size: number }> = [];
  chances.forEach((chance, prizeIndex) => {
    const count = Math.max(1, Math.round((chance / total) * PIECES_PER_UNIT));
    const size = (360 * (chance / total)) / count;
    for (let k = 0; k < count; k++) {
      // Spread each prize's slices evenly; a per-prize phase keeps them apart.
      const pos = (k + 0.5 + prizeIndex * 0.37) / count;
      items.push({ prizeIndex, pos: pos % 1, size });
    }
  });
  items.sort((a, b) => a.pos - b.pos || a.prizeIndex - b.prizeIndex);

  // Break up neighbours with the same prize where a simple swap can.
  for (let i = 1; i < items.length; i++) {
    if (items[i].prizeIndex !== items[i - 1].prizeIndex) continue;
    const j = items.findIndex(
      (it, k) =>
        k > i &&
        it.prizeIndex !== items[i].prizeIndex &&
        items[k - 1]?.prizeIndex !== items[i].prizeIndex,
    );
    if (j > i) [items[i], items[j]] = [items[j], items[i]];
  }

  let start = 0;
  return items.map((it) => {
    const seg = { prizeIndex: it.prizeIndex, start, size: it.size };
    start += it.size;
    return seg;
  });
}

/** Small deterministic hash → [0, 1). */
export function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Final clockwise rotation (degrees) that brings a slice of `prizeIndex` under
 * the pointer at the top. `seed` picks which slice and where inside it;
 * `power` (0..1, how hard the finger pulled) adds full turns.
 */
export function wheelTargetRotation(
  segments: ReadonlyArray<WheelSegment>,
  prizeIndex: number,
  seed: string,
  power: number,
): number {
  const own = segments.filter((s) => s.prizeIndex === prizeIndex);
  if (own.length === 0) return 0;
  const seg = own[Math.floor(hash01(seed + ':slice') * own.length)];
  const inside = 0.15 + hash01(seed + ':offset') * 0.7;
  const pointAngle = seg.start + seg.size * inside;
  const turns = 5 + Math.round(Math.min(1, Math.max(0, power)) * 4);
  return turns * 360 + ((360 - pointAngle) % 360);
}

/** Which segment sits under the pointer for a given rotation. */
export function segmentAtPointer(segments: ReadonlyArray<WheelSegment>, rotation: number): number {
  const a = ((-rotation % 360) + 360) % 360;
  for (let i = 0; i < segments.length; i++) {
    if (a >= segments[i].start && a < segments[i].start + segments[i].size) return i;
  }
  return segments.length - 1;
}

/** Spin easing: fast start, long dramatic crawl at the end. */
export function wheelEase(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - x, 4.2);
}
