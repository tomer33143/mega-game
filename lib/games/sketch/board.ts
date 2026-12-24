import { SKETCH_MAX_POINTS } from '@/lib/economy/config';
import type { SketchBoard, SketchOp, Stroke } from '@/lib/protocol/sketch';

/** Stage 18: the drawing itself. The same rules on the drawer's phone and on the TV. */

export const BOARD_W = 1600;
export const BOARD_H = 1200;
export const PAPER = '#ffffff';
/** The ten colours of the phone, then the eraser. */
export const COLOURS = [
  '#17161c',
  '#e5253a',
  '#ff8a1f',
  '#ffd21f',
  '#27a844',
  '#1fb6d9',
  '#2456e6',
  '#8b3fe0',
  '#ff6fae',
  '#8a5230',
  PAPER,
] as const;
export const ERASER = COLOURS.length - 1;
export const WIDTHS = [8, 18, 36, 72] as const;

export const emptyBoard = (key: number): SketchBoard => ({ key, rev: 0, strokes: [] });

const whole = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

function cleanPoints(raw: unknown[]): number[] | null {
  if (raw.length % 2) return null;
  const out: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    out.push(Math.max(0, Math.min(i % 2 ? BOARD_H : BOARD_W, Math.round(v))));
  }
  return out;
}

const room = (strokes: Stroke[]) =>
  SKETCH_MAX_POINTS - strokes.reduce((n, s) => n + s.p.length / 2, 0);

function cleanStrokes(raw: unknown): Stroke[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Stroke[] = [];
  let left = SKETCH_MAX_POINTS;
  for (const s of raw as Stroke[]) {
    if (!s || !Array.isArray(s.p)) return null;
    if (s.c === -1) out.push({ c: -1, w: 0, p: [] });
    else {
      const p = cleanPoints(s.p);
      if (!p?.length || !whole(s.c, ERASER) || !whole(s.w, WIDTHS.length - 1)) return null;
      left -= p.length / 2;
      if (left < 0) break;
      out.push({ c: s.c, w: s.w, p });
    }
  }
  return out;
}

/** The board after `ops`; anything that is not a stroke is left out. */
export function applyOps(board: SketchBoard, ops: readonly unknown[]): SketchBoard {
  let { rev } = board;
  let strokes = board.strokes;
  for (const op of ops as SketchOp[]) {
    if (!Array.isArray(op)) continue;
    const last = strokes[strokes.length - 1];
    if (op[0] === 's') {
      const p = cleanPoints(op.slice(3));
      if (p?.length !== 2 || !whole(op[1], ERASER) || !whole(op[2], WIDTHS.length - 1)) continue;
      if (room(strokes) < 1) {
        // Full: what a "clear" hid can go for good.
        const at = strokes.map((s) => s.c).lastIndexOf(-1);
        if (at < 0) continue;
        strokes = strokes.slice(at + 1);
        rev += 1;
      }
      strokes = [...strokes, { c: op[1], w: op[2], p }];
    } else if (op[0] === 'p') {
      const p = cleanPoints(op.slice(1));
      if (!p || !last || last.c === -1 || room(strokes) < p.length / 2) continue;
      strokes = [...strokes.slice(0, -1), { ...last, p: [...last.p, ...p] }];
    } else if (op[0] === 'u') {
      if (!strokes.length) continue;
      strokes = strokes.slice(0, -1);
      rev += 1;
    } else if (op[0] === 'x') {
      if (!last || last.c === -1) continue;
      strokes = [...strokes, { c: -1, w: 0, p: [] }];
      rev += 1;
    } else if (op[0] === 'r') {
      const all = cleanStrokes(op[1]);
      if (!all) continue;
      strokes = all;
      rev += 1;
    }
  }
  return strokes === board.strokes ? board : { ...board, rev, strokes };
}
