import { COLOUR_BANDS } from '@/lib/economy/config';
import { randomInt } from '@/lib/random';
import gridFile from './grid.json';
import { makeAimModule } from './round';
import { cueScore } from './score';

/**
 * Stage 15, "רמז הצבע": 480 shades on the TV, one of them on the clue giver's phone, a clue
 * in words. The more who find it the better. The board is made once by
 * `scripts/build-colour-grid.mjs` and kept in `grid.json`, so everyone plays on the same one.
 */
export const COLS = 30;
export const ROWS = 16;
/** Rows by letter, in the order of the alphabet with none skipped, so a row is easy to find. */
export const ROW_LETTERS = 'אבגדהוזחטיכלמנסע'.split('');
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
 * Squares away: a step in a corner counts as one. The hues go round, so the first column
 * and the last are neighbours too (they look the same, and must count the same).
 */
export function cellDistance(a: number, b: number): number {
  const p = placeOf(a);
  const q = placeOf(b);
  const across = Math.abs(p.col - q.col);
  return Math.max(Math.min(across, COLS - across), Math.abs(p.row - q.row));
}

export const colourCueModule = makeAimModule({
  id: 'colour_cue',
  draw: (rng) => ({ target: randomInt(rng, COLS * ROWS), scale: null }),
  readGuess: (raw) =>
    typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < COLS * ROWS ? raw : null,
  distance: cellDistance,
  bands: COLOUR_BANDS,
  tooEasy: () => false,
  clueScore: (hits, guessers) => cueScore(hits, guessers),
});
