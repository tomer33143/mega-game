/** Stage 17: the memory board's geometry, shared by the host, the phone and the bot. */
export type Arrow = 'up' | 'down' | 'left' | 'right';

/** The centre of an odd board (an ornament), or null. */
export const holeOf = (size: number): number | null => (size % 2 ? (size * size - 1) / 2 : null);
export const pairsOf = (size: number): number => Math.floor((size * size) / 2);

/**
 * One step of the cursor. Cells count from the top left, left to right (on the screen, also
 * in Hebrew: right goes right). It stops at the edges, crosses empty cells, and jumps
 * over the ornament in the centre.
 */
export function stepCursor(size: number, from: number, arrow: Arrow): number {
  const dx = arrow === 'right' ? 1 : arrow === 'left' ? -1 : 0;
  const dy = arrow === 'down' ? 1 : arrow === 'up' ? -1 : 0;
  let x = from % size;
  let y = Math.floor(from / size);
  const hole = holeOf(size);
  do {
    x += dx;
    y += dy;
    if (x < 0 || y < 0 || x >= size || y >= size) return from;
  } while (y * size + x === hole);
  return y * size + x;
}

/** The next step from `from` towards `to` (columns and rows mixed, like a thumb does). */
export function stepTowards(size: number, from: number, to: number): number {
  const dx = (to % size) - (from % size);
  const dy = Math.floor(to / size) - Math.floor(from / size);
  if (!dx && !dy) return from;
  const h: Arrow = dx > 0 ? 'right' : 'left';
  const v: Arrow = dy > 0 ? 'down' : 'up';
  const left = (cell: number) =>
    Math.abs((to % size) - (cell % size)) +
    Math.abs(Math.floor(to / size) - Math.floor(cell / size));
  const [a, b] = (Math.abs(dx) >= Math.abs(dy) ? [h, v] : [v, h]).map((w) =>
    stepCursor(size, from, w),
  );
  // Jumping the ornament may overshoot: then the other way is the shorter one.
  return left(a) <= left(b) ? a : b;
}
