/**
 * Stage 18, רמז הציור. The drawing (`world`) is for the TV alone: it is dropped from the
 * broadcast (`liteMiniView`), and only the drawer's phone gets the word and, after a
 * refresh, the strokes back.
 */

/** Colour index, width index, and x, y, x, y… on a 1600×1200 board. `c: -1` is "clear all". */
export interface Stroke {
  c: number;
  w: number;
  p: number[];
}

/**
 * What the drawer's phone sends, in order: start `['s', colour, width, x, y]`, more points
 * `['p', x, y, …]`, end `['e']`, undo `['u']`, clear `['x']`, the whole drawing `['r', strokes]`.
 */
export type SketchOp =
  | ['s', number, number, number, number]
  | ['p', ...number[]]
  | ['e']
  | ['u']
  | ['x']
  | ['r', Stroke[]];

/** `key` is one opening of the drawing screen; `n` counts its bundles. */
export interface SketchBatch {
  type: 'draw';
  turn: number;
  key: string;
  n: number;
  ops: SketchOp[];
}

export interface SketchBoard {
  /** The turn it belongs to. */
  key: number;
  /** Goes up when the strokes changed other than by adding: paint it all again. */
  rev: number;
  strokes: Stroke[];
}

export type SketchStageName = 'setup' | 'word' | 'draw' | 'reveal' | 'skip' | 'over';

export interface PublicSketchState {
  stage: SketchStageName;
  now: number;
  endsAt: number | null;
  playerIds: string[];
  order: string[];
  rounds: number;
  roundOptions: number[];
  turn: number;
  totalTurns: number;
  round: number;
  drawer: string;
  /** The length of each word of the answer. */
  blanks: number[];
  /** Who has it, the first one first. */
  got: string[];
  /** The last wrong guess of each player (shown for a moment). */
  said: Record<string, { text: string; at: number }>;
  /** After the turn only. */
  word: string | null;
  gains: Record<string, number> | null;
  scores: Record<string, number>;
  stopAfterRound: boolean;
  world?: SketchBoard;
}

export interface PrivateSketchState {
  /** The drawer's, while the turn is on. */
  word: string | null;
  canSwap: boolean;
  /** Which screen draws, and the last bundle the TV has. */
  pen: { key: string; n: number } | null;
  /** The drawing so far, for a screen that just opened. */
  restore: Stroke[] | null;
  got: boolean;
  /** My guesses so far in this turn, and whether the last one was nearly it. */
  tries: number;
  close: boolean;
}
