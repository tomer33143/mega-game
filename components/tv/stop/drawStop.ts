import { STOP_COUNT_SECONDS, STOP_HIDE_MS } from '@/lib/economy/config';
import type { StopEffect } from '@/lib/protocol/stop';
import { seededRng } from '@/lib/random';
import { canvasOf, uiFont } from '../minigames/fx2d';

/**
 * Stage 18: the timer and its eight ways to disappear. Once it is hidden the picture only
 * drifts: every movement is a sum of slow waves that never line up, so nobody can count by
 * it. After `hiddenAt` the digits are never painted at all.
 */
export interface StopFrame {
  now: number;
  runAt: number;
  hiddenAt: number;
  target: number;
  effect: StopEffect;
  round: number;
}

export const cs = (n: number) => (n / 100).toFixed(2);
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (k: number) => 1 - (1 - k) ** 3;
/** Slow, and never the same twice: −1..1. */
const drift = (t: number, seed: number) =>
  (Math.sin(t * 0.131 + seed * 2.1) +
    Math.sin(t * 0.0717 + seed * 5.3) +
    Math.sin(t * 0.2139 + seed * 1.3)) /
  3;

/** Digits in equal cells, so the number does not dance while it runs. */
function digits(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  g.font = `900 ${size}px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.direction = 'ltr';
  const cell = size * 0.62;
  const wide = (c: string) => (c === '.' ? cell * 0.5 : cell);
  let at = x - [...text].reduce((a, c) => a + wide(c), 0) / 2;
  const shade = g.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  shade.addColorStop(0, '#ffffff');
  shade.addColorStop(0.55, '#ffe9a8');
  shade.addColorStop(1, '#ffb52e');
  for (const c of text) {
    const cx = at + wide(c) / 2;
    g.fillStyle = '#4a1d00';
    g.fillText(c, cx, y + size * 0.045);
    g.fillStyle = shade;
    g.fillText(c, cx, y);
    at += wide(c);
  }
}

let puff: HTMLCanvasElement | null = null;
/** One soft ball of fog, stamped many times. */
function fogPuff() {
  if (puff) return puff;
  const [c, g] = canvasOf(256, 256);
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(225,232,255,0.85)');
  r.addColorStop(0.5, 'rgba(190,202,240,0.4)');
  r.addColorStop(1, 'rgba(180,195,240,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  puff = c;
  return puff;
}

const PAINT = ['#ff3b6b', '#ffb52e', '#22c55e', '#3b82f6', '#a855f7', '#f472b6', '#14b8a6'];

export class StopPainter {
  private face: HTMLCanvasElement = document.createElement('canvas');

  paint(g: CanvasRenderingContext2D, w: number, h: number, f: StopFrame): void {
    g.clearRect(0, 0, w, h);
    const x = w / 2;
    const y = h / 2;
    const size = Math.min(h * 0.62, w * 0.23);
    const toRun = f.runAt - f.now;
    if (toRun > 0) {
      this.before(g, x, y, size, toRun, f.target);
      return;
    }
    const k = clamp((f.now - (f.hiddenAt - STOP_HIDE_MS)) / STOP_HIDE_MS);
    const text = cs(Math.floor(toRun / -10));
    if (k === 0) {
      digits(g, text, x, y, size);
      return;
    }
    const rnd = seededRng(f.round * 977 + 13);
    // The waves start from somewhere else every round.
    const since = Math.max(0, (f.now - f.hiddenAt) / 1000);
    const t = since + f.round * 31.7;
    const hidden = f.now >= f.hiddenAt;
    if (!hidden) {
      if (this.face.width !== Math.ceil(w) || this.face.height !== Math.ceil(h)) {
        this.face.width = Math.ceil(w);
        this.face.height = Math.ceil(h);
      }
      const fg = this.face.getContext('2d')!;
      fg.clearRect(0, 0, w, h);
      digits(fg, text, x, y, size);
    }
    const plain = (alpha = 1) => {
      if (hidden) return;
      g.globalAlpha = alpha;
      g.drawImage(this.face, 0, 0);
      g.globalAlpha = 1;
    };
    switch (f.effect) {
      case 'fog':
        plain(1 - k * k);
        this.fog(g, w, h, t, rnd, k);
        break;
      case 'blur':
        if (!hidden) {
          g.save();
          g.filter = `blur(${(k * k * size * 0.3).toFixed(1)}px)`;
          plain(1 - k ** 4);
          g.restore();
        }
        this.fog(g, w, h, t, rnd, k * 0.45);
        break;
      case 'curtain':
        plain();
        this.curtain(g, w, h, t, easeOut(k));
        break;
      case 'doors':
        plain();
        this.doors(g, w, h, easeOut(k));
        break;
      case 'melt':
        if (!hidden) this.melt(g, h, k, rnd);
        this.puddle(g, w, h, t, k);
        break;
      case 'shatter':
        if (!hidden) this.shatter(g, w, h, k, rnd);
        this.dust(g, w, h, t, rnd, k);
        break;
      case 'hole':
        this.hole(g, x, y, size, t, k, hidden);
        break;
      case 'paint':
        plain();
        this.splash(g, w, h, since, k, rnd);
        break;
    }
  }

  /** The target alone, then 3, 2, 1. */
  private before(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    toRun: number,
    target: number,
  ) {
    if (toRun > STOP_COUNT_SECONDS * 1000) {
      const k = clamp((toRun - STOP_COUNT_SECONDS * 1000) / 250);
      g.globalAlpha = k;
      digits(g, cs(target), x, y, size);
      g.globalAlpha = 1;
      return;
    }
    const n = Math.ceil(toRun / 1000);
    const part = n - toRun / 1000;
    g.save();
    g.translate(x, y);
    const s = 1.35 - 0.35 * easeOut(clamp(part * 4));
    g.scale(s, s);
    g.globalAlpha = clamp((1 - part) * 4);
    digits(g, String(n), 0, 0, size * 1.1);
    g.restore();
  }

  private fog(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    rnd: () => number,
    k: number,
  ) {
    const p = fogPuff();
    for (let i = 0; i < 26; i++) {
      const r = h * (0.35 + rnd() * 0.5);
      const px = rnd() * w + drift(t, i) * w * 0.16 + (1 - k) * (i % 2 ? w : -w) * 0.4;
      const py = h * (0.2 + rnd() * 0.6) + drift(t + 40, i * 1.7) * h * 0.2;
      g.globalAlpha = k * (0.35 + rnd() * 0.3);
      g.drawImage(p, px - r, py - r * 0.7, r * 2, r * 1.4);
    }
    g.globalAlpha = 1;
  }

  private curtain(g: CanvasRenderingContext2D, w: number, h: number, t: number, k: number) {
    const folds = 9;
    for (const side of [0, 1]) {
      g.save();
      if (side) {
        g.translate(w, 0);
        g.scale(-1, 1);
      }
      const reach = (w / 2 + 6) * k;
      const fw = reach / folds;
      for (let i = 0; i < folds; i++) {
        const sway = drift(t, i + side * 20) * fw * 0.28;
        const a = i * fw + (i ? sway * 0.6 : 0);
        const lg = g.createLinearGradient(a, 0, a + fw * 1.2, 0);
        lg.addColorStop(0, '#5b0616');
        lg.addColorStop(0.4, '#d81f3a');
        lg.addColorStop(0.6, '#ef4058');
        lg.addColorStop(1, '#6d0a1d');
        g.fillStyle = lg;
        g.fillRect(a, 0, fw * 1.5 + 2, h);
      }
      // The middle edge stays straight, or a gap would open.
      g.fillStyle = '#ffcf5a';
      g.fillRect(reach - 6, 0, 6, h);
      g.fillRect(0, h - 14, reach, 6);
      g.restore();
    }
    g.fillStyle = '#8d0f27';
    g.fillRect(0, 0, w, h * 0.09 * k);
    g.fillStyle = '#ffcf5a';
    g.fillRect(0, h * 0.09 * k, w, 5 * k);
  }

  private doors(g: CanvasRenderingContext2D, w: number, h: number, k: number) {
    for (const side of [0, 1]) {
      g.save();
      if (side) {
        g.translate(w, 0);
        g.scale(-1, 1);
      }
      g.translate(-(w / 2) * (1 - k), 0);
      const lg = g.createLinearGradient(0, 0, w / 2, 0);
      lg.addColorStop(0, '#5d6885');
      lg.addColorStop(0.35, '#aeb9d3');
      lg.addColorStop(0.55, '#8b96b3');
      lg.addColorStop(1, '#6c7796');
      g.fillStyle = lg;
      g.fillRect(0, 0, w / 2 + 1, h);
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 3;
      g.strokeRect(w * 0.045, h * 0.1, w * 0.41, h * 0.8);
      g.strokeStyle = 'rgba(20,26,50,0.45)';
      g.strokeRect(w * 0.045 + 4, h * 0.1 + 4, w * 0.41, h * 0.8);
      g.fillStyle = 'rgba(10,14,30,0.7)';
      g.fillRect(w / 2 - 3, 0, 4, h);
      g.restore();
    }
  }

  private melt(g: CanvasRenderingContext2D, h: number, k: number, rnd: () => number) {
    const cw = 6;
    let wave = rnd();
    for (let x = 0; x < this.face.width; x += cw) {
      wave = clamp(wave + (rnd() - 0.5) * 0.35);
      const drop = k * k * h * (0.35 + wave);
      g.globalAlpha = 1 - clamp((k - 0.75) * 4);
      g.drawImage(this.face, x, 0, cw, h, x, drop * 0.55, cw, h + drop);
    }
    g.globalAlpha = 1;
  }

  private puddle(g: CanvasRenderingContext2D, w: number, h: number, t: number, k: number) {
    const lg = g.createLinearGradient(0, h * 0.8, 0, h);
    lg.addColorStop(0, '#ffd876');
    lg.addColorStop(1, '#d97706');
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(w * 0.1, h);
    for (let i = 0; i <= 20; i++) {
      const u = i / 20;
      const lift = Math.sin(u * Math.PI) ** 0.5 * h * 0.13 * k;
      g.lineTo(w * (0.1 + 0.8 * u), h - lift * (1 + drift(t, u * 6) * 0.35));
    }
    g.lineTo(w * 0.9, h);
    g.fill();
  }

  private shatter(g: CanvasRenderingContext2D, w: number, h: number, k: number, rnd: () => number) {
    const nx = 12;
    const ny = 5;
    const cw = w / nx;
    const ch = h / ny;
    for (let iy = 0; iy < ny; iy++)
      for (let ix = 0; ix < nx; ix++) {
        const cx = (ix + 0.5) * cw;
        const cy = (iy + 0.5) * ch;
        const vx = (cx - w / 2) * (0.8 + rnd()) * 1.4;
        const vy = (rnd() - 0.8) * h * 0.9;
        const spin = (rnd() - 0.5) * 9;
        g.save();
        g.translate(cx + vx * k, cy + vy * k + h * 1.6 * k * k);
        g.rotate(spin * k);
        g.globalAlpha = 1 - clamp((k - 0.6) * 2.5);
        // Each cell is two triangles of glass; one of them turns a little more.
        for (const half of [0, 1]) {
          g.save();
          g.rotate(half * k * 1.4);
          g.beginPath();
          g.moveTo(-cw / 2, -ch / 2);
          if (half) g.lineTo(cw / 2, -ch / 2);
          else g.lineTo(-cw / 2, ch / 2);
          g.lineTo(cw / 2, ch / 2);
          g.closePath();
          g.clip();
          g.drawImage(this.face, ix * cw, iy * ch, cw, ch, -cw / 2, -ch / 2, cw, ch);
          g.fillStyle = `rgba(190,225,255,${0.16 * Math.min(1, k * 5)})`;
          g.fillRect(-cw / 2, -ch / 2, cw, ch);
          g.restore();
        }
        g.restore();
      }
  }

  private dust(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    rnd: () => number,
    k: number,
  ) {
    for (let i = 0; i < 40; i++) {
      const r = 1 + rnd() * 3;
      const px = rnd() * w + drift(t, i) * w * 0.12;
      const py = rnd() * h + drift(t + 9, i * 2.3) * h * 0.2;
      g.globalAlpha = 0.4 * k * (0.6 + 0.4 * drift(t, i * 3.1));
      g.fillStyle = '#cfe6ff';
      g.fillRect(px, py, r * 2, r);
    }
    g.globalAlpha = 1;
  }

  private hole(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    t: number,
    k: number,
    hidden: boolean,
  ) {
    const R = size * 0.52 * easeOut(clamp(k * 1.6));
    g.save();
    g.translate(x, y);
    for (let i = 0; i < 9; i++) {
      // Arms that wander, each at its own pace.
      g.save();
      g.rotate(i * 0.7 + drift(t * 1.6, i) * 2.4 + k * 5);
      g.scale(1, 0.42 + i * 0.03);
      const rr = R * (1.25 + i * 0.16);
      const ring = g.createLinearGradient(-rr, 0, rr, 0);
      ring.addColorStop(0, 'rgba(255,150,60,0.75)');
      ring.addColorStop(0.5, 'rgba(190,80,255,0.3)');
      ring.addColorStop(1, 'rgba(80,120,255,0)');
      g.strokeStyle = ring;
      g.lineWidth = size * 0.035;
      g.beginPath();
      g.arc(0, 0, rr, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    const core = g.createRadialGradient(0, 0, R * 0.55, 0, 0, R * 1.05);
    core.addColorStop(0, '#000');
    core.addColorStop(0.85, '#050010');
    core.addColorStop(1, 'rgba(30,0,60,0)');
    g.fillStyle = core;
    g.beginPath();
    g.arc(0, 0, R * 1.05, 0, Math.PI * 2);
    g.fill();
    if (!hidden) {
      const s = (1 - k) ** 1.6;
      g.rotate(k * k * 7);
      g.scale(s, s);
      g.globalAlpha = 1 - k ** 3;
      g.drawImage(this.face, -x, -y);
    }
    g.restore();
  }

  private splash(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    since: number,
    k: number,
    rnd: () => number,
  ) {
    for (let i = 0; i < 22; i++) {
      const born = (i / 22) * 0.75;
      const grow = clamp((k - born) / 0.2);
      // Eleven spots march over the digits so nothing peeks out; the rest land anywhere.
      const over = i < 11;
      const px = over ? w * (0.18 + (0.64 * ((i * 4) % 11)) / 10) : rnd() * w;
      const py = over ? h * (0.42 + rnd() * 0.16) : rnd() * h;
      const r = h * (over ? 0.36 : 0.1 + rnd() * 0.12);
      const color = PAINT[(i * 3 + 1) % PAINT.length];
      const bumps = Array.from({ length: 9 }, () => 0.75 + rnd() * 0.5);
      const drip = h * (0.1 + rnd() * 0.25);
      if (!grow) continue;
      const s = easeOut(grow) * (1 + 0.12 * Math.sin(grow * Math.PI));
      g.fillStyle = color;
      g.beginPath();
      g.arc(px, py, r * 0.86 * s, 0, Math.PI * 2);
      g.fill();
      bumps.forEach((b, j) => {
        const a = (j / 9) * Math.PI * 2 + i;
        g.beginPath();
        g.arc(
          px + Math.cos(a) * r * b * s,
          py + Math.sin(a) * r * b * s,
          r * 0.2 * b * s,
          0,
          Math.PI * 2,
        );
        g.fill();
      });
      // It keeps running down, slower and slower.
      const run = drip * (1 - Math.exp(-since * 0.12));
      g.fillRect(px - r * 0.08, py, r * 0.16, r * 0.8 * s + run);
      g.beginPath();
      g.arc(px, py + r * 0.8 * s + run, r * 0.08, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.beginPath();
      g.ellipse(px - r * 0.3, py - r * 0.35, r * 0.26 * s, r * 0.13 * s, -0.6, 0, Math.PI * 2);
      g.fill();
    }
  }
}
