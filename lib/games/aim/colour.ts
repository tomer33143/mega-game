import { COLOUR_BANDS } from '@/lib/economy/config';
import { randomInt } from '@/lib/random';
import gridFile from './grid.json';
import { makeAimModule } from './round';
import { cueScore } from './score';

/**
 * "רמז הצבע": a honeycomb of colours on the TV, one of them on the clue giver's phone, a clue
 * in words. The more who find it the better. The board is our own: 24 hues in 12 rows of
 * six-sided tiles, made once by `scripts/build-colour-grid.mjs` and kept in `grid.json`, so
 * everyone plays on the same one.
 */
export const COLS = 24;
export const ROWS = 12;
/** Rows by letter, in the order of the alphabet with none skipped, so a row is easy to find. */
export const ROW_LETTERS = 'אבגדהוזחטיכל'.split('');
/** `#rrggbb` per cell, row after row. */
export const GRID = gridFile.cells as string[];

export const cellOf = (col: number, row: number): number => row * COLS + col;
export const placeOf = (cell: number) => ({ col: cell % COLS, row: Math.floor(cell / COLS) });
/** "ט-17", as on the edges of the board. */
export const cellName = (cell: number): string => {
  const { col, row } = placeOf(cell);
  return `${ROW_LETTERS[row]}-${col + 1}`;
};

/**
 * The six tiles around this one, clockwise from the upper right; null above and below the
 * board. Odd rows sit half a tile to the right. The hues go round, so the first column and
 * the last are neighbours too (they look the same, and must count the same).
 */
export function neighbours(cell: number): Array<number | null> {
  const { col, row } = placeOf(cell);
  const odd = row % 2;
  const steps = [
    [odd, -1],
    [1, 0],
    [odd, 1],
    [odd - 1, 1],
    [-1, 0],
    [odd - 1, -1],
  ];
  return steps.map(([dc, dr]) =>
    row + dr < 0 || row + dr >= ROWS ? null : cellOf((col + dc + COLS) % COLS, row + dr),
  );
}

/** Tiles away, the short way round. */
export function cellDistance(a: number, b: number): number {
  const p = placeOf(a);
  const q = placeOf(b);
  const down = Math.abs(p.row - q.row);
  // Half tiles from the left edge.
  const half = Math.abs(2 * p.col + (p.row % 2) - (2 * q.col + (q.row % 2)));
  const across = Math.min(half, 2 * COLS - half);
  return down + Math.max(0, (across - down) / 2);
}

export const colourCueModule = makeAimModule({
  id: 'colour_cue',
  draw: (rng) => ({ target: randomInt(rng, COLS * ROWS), scale: null }),
  readGuess: (raw) =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < COLS * ROWS ? raw : null,
  distance: cellDistance,
  bands: COLOUR_BANDS,
  clueScore: cueScore,
});
