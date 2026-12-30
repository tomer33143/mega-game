import { shade, uiFont } from './fx2d';

export interface NameTag {
  /** Whose it is: the tag slides, it does not jump. */
  key: string;
  text: string;
  /** The middle of the tag, and the edge that touches the player. */
  x: number;
  y: number;
  side: 'above' | 'below';
  size: number;
  color: string;
  crown?: boolean;
  faint?: boolean;
}

/** Everything in the units the canvas is in right now. */
export interface TagArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The whole picture, seen from a canvas that was moved and scaled. */
export const screenArea = (w: number, h: number, ox: number, oy: number, s: number): TagArea => ({
  x0: (4 - ox) / s,
  y0: (4 - oy) / s,
  x1: (w - 4 - ox) / s,
  y1: (h - 4 - oy) / s,
});

/** How far each tag was pushed aside last frame. */
const pushed = new Map<string, number>();

/**
 * The names in the live games: on a dark plate in the player's colour, never cut by the edge
 * of the picture, and two that meet step apart instead of covering each other.
 */
export function drawNameTags(g: CanvasRenderingContext2D, tags: NameTag[], area: TagArea) {
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  // From the top down (or up): the order must not depend on who is listed first.
  const order = [...tags].sort((a, b) => a.y - b.y || (a.key < b.key ? -1 : 1));
  for (const t of order) {
    g.font = `800 ${t.size}px ${uiFont()}`;
    const text = (t.crown ? '👑 ' : '') + t.text;
    const h = t.size * 1.42;
    const w = g.measureText(text).width + t.size * 0.9;
    const x = clamp(t.x, area.x0 + w / 2, area.x1 - w / 2);
    const way = t.side === 'above' ? -1 : 1;
    const home = clamp(t.y + (way * h) / 2, area.y0 + h / 2, area.y1 - h / 2);
    let y = home;
    for (let tries = 0; tries < 3; tries++) {
      const hit = placed.find(
        (p) => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs(p.y - y) < (p.h + h) / 2,
      );
      if (!hit) break;
      y = hit.y + ((hit.h + h) / 2 + 1) * (y >= hit.y ? 1 : -1);
    }
    y = clamp(y, area.y0 + h / 2, area.y1 - h / 2);
    placed.push({ x, y, w, h });
    const was = pushed.get(t.key) ?? 0;
    const off = was + (y - home - was) * 0.18;
    pushed.set(t.key, off);
    const at = home + off;
    g.globalAlpha = t.faint ? 0.55 : 1;
    g.fillStyle = 'rgba(12,5,32,0.78)';
    plate(g, x - w / 2, at - h / 2, w, h);
    g.fill();
    g.strokeStyle = t.color;
    g.lineWidth = Math.max(1, t.size * 0.1);
    g.stroke();
    g.fillStyle = shade(t.color, 0.72);
    g.fillText(text, x, at + t.size * 0.05);
  }
  if (pushed.size > 60) pushed.clear();
  g.restore();
}

const clamp = (v: number, a: number, b: number) =>
  a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v));

function plate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const r = h / 2;
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  g.lineTo(x + r, y + h);
  g.arc(x + r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
  g.closePath();
}
