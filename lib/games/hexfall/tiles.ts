import { HEX_RINGS, HEX_SIZE } from '@/lib/economy/config';
import type { HexShape } from '@/lib/protocol/minigames';

/** The floor of "הרצפה בורחת": six-sided tiles with a corner at the top, in rows. */

export interface HexTile {
  q: number;
  r: number;
  x: number;
  y: number;
  /** Rings from the middle. */
  ring: number;
}

export interface HexFloor {
  tiles: HexTile[];
  index: Map<number, number>;
  /** For every tile, its (up to six) neighbours. */
  near: number[][];
}

/** From one side of a tile to the other. */
export const HEX_WIDTH = Math.sqrt(3) * HEX_SIZE;
export const HEX_SHAPES: readonly HexShape[] = ['full', 'ring', 'flower', 'islands'];

const WAYS = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
] as const;
const key = (q: number, r: number) => (q + 50) * 200 + r + 50;

/** Is there a tile here in a floor of this shape? */
function inShape(shape: HexShape, q: number, r: number, rings: number): boolean {
  const s = -q - r;
  const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(s));
  if (ring > rings) return false;
  if (shape === 'ring') return ring >= 2;
  // Six petals: the outer rings are open between them.
  if (shape === 'flower') {
    if (ring < rings - 1) return true;
    const low = Math.min(Math.abs(q), Math.abs(r), Math.abs(s));
    return low >= 1 && low <= Math.floor(ring / 2);
  }
  // Three islands, with bridges through the middle.
  if (shape === 'islands') {
    if (ring <= 1) return true;
    if (q === 0 || r === 0 || s === 0) return ring > rings - 1 ? false : ring % 3 !== 2;
    return true;
  }
  return true;
}

const floors = new Map<string, HexFloor>();

export function hexFloor(shape: HexShape, rings: number): HexFloor {
  const id = `${shape}${rings}`;
  const hit = floors.get(id);
  if (hit) return hit;
  const tiles: HexTile[] = [];
  for (let r = -rings; r <= rings; r++)
    for (let q = -rings; q <= rings; q++)
      if (inShape(shape, q, r, rings))
        tiles.push({
          q,
          r,
          x: HEX_WIDTH * (q + r / 2),
          y: 1.5 * HEX_SIZE * r,
          ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)),
        });
  const index = new Map(tiles.map((t, i) => [key(t.q, t.r), i]));
  const near = tiles.map((t) =>
    WAYS.map(([q, r]) => index.get(key(t.q + q, t.r + r))).filter(
      (i): i is number => i !== undefined,
    ),
  );
  const floor = { tiles, index, near };
  floors.set(id, floor);
  return floor;
}

/** The tile under a point, or −1. */
export function tileAt(floor: HexFloor, x: number, y: number): number {
  const fr = y / (1.5 * HEX_SIZE);
  const fq = x / HEX_WIDTH - fr / 2;
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  if (dq > dr && dq > Math.abs(s - fs)) q = -r - s;
  else if (dr > Math.abs(s - fs)) r = -q - s;
  return floor.index.get(key(q, r)) ?? -1;
}

export const ringsFor = (players: number) =>
  (HEX_RINGS.find((r) => players <= r.players) ?? HEX_RINGS[HEX_RINGS.length - 1]).rings;
