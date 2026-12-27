import { cellDistance, cellOf, COLS, neighbours, placeOf, ROWS } from '@/lib/games/aim/colour';

/**
 * Where the honeycomb of "רמז הצבע" is drawn. A tile is 1 wide and 1 high, every other row
 * moves half a tile, and the rows sink a quarter into each other.
 */
export const HEX_W = COLS + 0.5;
export const HEX_H = ROWS * 0.75 + 0.25;

/** Clockwise from the top; side i runs from corner i to the next one. */
const CORNERS = [
  [0, -0.5],
  [0.5, -0.25],
  [0.5, 0.25],
  [0, 0.5],
  [-0.5, 0.25],
  [-0.5, -0.25],
] as const;

export function hexCentre(cell: number): { x: number; y: number } {
  const { col, row } = placeOf(cell);
  return { x: col + (row % 2 ? 1 : 0.5), y: row * 0.75 + 0.5 };
}

export function hexPoints(cell: number): string {
  const c = hexCentre(cell);
  return CORNERS.map(([x, y]) => `${c.x + x},${c.y + y}`).join(' ');
}

/** The lines around everything up to `reach` tiles from the target. */
export function hexRing(target: number, reach: number): string {
  let d = '';
  for (let cell = 0; cell < cellOf(0, ROWS); cell++) {
    if (cellDistance(cell, target) !== reach) continue;
    const c = hexCentre(cell);
    neighbours(cell).forEach((n, side) => {
      if (n !== null && cellDistance(n, target) <= reach) return;
      const [a, b] = [CORNERS[side], CORNERS[(side + 1) % 6]];
      d += `M${c.x + a[0]} ${c.y + a[1]}L${c.x + b[0]} ${c.y + b[1]}`;
    });
  }
  return d;
}
