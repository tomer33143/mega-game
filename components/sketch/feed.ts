import type { SketchBoard } from '@/lib/protocol';

/** Stage 18: the newest drawing on the TV, read by the board on every frame (not by React). */
let board: SketchBoard | null = null;
export const setSketchBoard = (b: SketchBoard | null): void => {
  board = b;
};
export const sketchBoard = (): SketchBoard | null => board;
