import type { SketchBoard } from '@/lib/protocol';
import { BOARD_H, BOARD_W, COLOURS, PAPER, WIDTHS } from '@/lib/games/sketch/board';

/**
 * Stage 18: puts strokes on a canvas of the board's own size. Only what was added is
 * painted; after an undo or a clear everything is painted again.
 */
export class SketchPainter {
  private key = -1;
  private rev = -1;
  /** The stroke being painted, and how many of its points are done. */
  private i = 0;
  private k = 0;

  constructor(private g: CanvasRenderingContext2D) {
    g.lineCap = 'round';
    g.lineJoin = 'round';
  }

  /** Paints up to `budget` new points. Returns where the pen is, or null when all is done. */
  sync(b: SketchBoard, budget = Infinity): [number, number] | null {
    if (b.key !== this.key || b.rev !== this.rev) {
      this.key = b.key;
      this.rev = b.rev;
      this.g.fillStyle = PAPER;
      this.g.fillRect(0, 0, BOARD_W, BOARD_H);
      this.i = b.strokes.map((s) => s.c).lastIndexOf(-1) + 1;
      this.k = 0;
      budget = Infinity;
    }
    let pen: [number, number] | null = null;
    while (this.i < b.strokes.length) {
      const { p, c, w } = b.strokes[this.i];
      while (this.k * 2 < p.length && budget-- > 0) {
        this.point(p, this.k, COLOURS[c], WIDTHS[w]);
        pen = [p[this.k * 2], p[this.k * 2 + 1]];
        this.k += 1;
      }
      if (this.k * 2 < p.length || this.i === b.strokes.length - 1) break;
      this.i += 1;
      this.k = 0;
    }
    return pen;
  }

  /** Points that are not painted yet. */
  behind(b: SketchBoard): number {
    if (b.key !== this.key || b.rev !== this.rev) return 1;
    let n = -this.k;
    for (let i = this.i; i < b.strokes.length; i++) n += b.strokes[i].p.length / 2;
    return Math.max(0, n);
  }

  private point(p: number[], k: number, colour: string, width: number) {
    const { g } = this;
    const x = (j: number) => p[j * 2];
    const y = (j: number) => p[j * 2 + 1];
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = width;
    g.beginPath();
    if (k === 0) {
      g.arc(x(0), y(0), width / 2, 0, Math.PI * 2);
      g.fill();
      return;
    }
    if (k === 1) g.moveTo(x(0), y(0));
    else {
      // Round through the middles, so a fast finger draws a curve and not a polygon.
      g.moveTo((x(k - 2) + x(k - 1)) / 2, (y(k - 2) + y(k - 1)) / 2);
      g.quadraticCurveTo(x(k - 1), y(k - 1), (x(k - 1) + x(k)) / 2, (y(k - 1) + y(k)) / 2);
    }
    g.lineTo(x(k), y(k));
    g.stroke();
  }
}
