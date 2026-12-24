/**
 * Shared 2.5D helpers for the mini games' canvases: colour mixing, rounded shapes,
 * glow sprites (drawn once, stamped many times: far cheaper than shadowBlur), a small
 * particle pool and a screen shake. The light always comes from above, so everything
 * that stands gets a lit top, a darker front and a shadow on the floor below it.
 */

let family = '';
/** The page's own font (next/font gives it a made-up name, so "Heebo" is unknown to a canvas). */
export function uiFont(): string {
  if (!family && typeof document !== 'undefined')
    family = getComputedStyle(document.body).fontFamily;
  return family || 'system-ui, sans-serif';
}

const mixCache = new Map<string, string>();

/** `amount` -1..1: toward black or toward white. Accepts #rgb / #rrggbb. */
export function shade(color: string, amount: number): string {
  const key = `${color}|${amount}`;
  const hit = mixCache.get(key);
  if (hit) return hit;
  let hex = color.startsWith('#') ? color.slice(1) : '999999';
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  const n = parseInt(hex.slice(0, 6), 16);
  const to = amount < 0 ? 0 : 255;
  const k = Math.min(1, Math.abs(amount));
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * k));
  const out = `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  if (mixCache.size > 600) mixCache.clear();
  mixCache.set(key, out);
  return out;
}

export function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const k = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + k, y);
  g.arcTo(x + w, y, x + w, y + h, k);
  g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k);
  g.arcTo(x, y, x + w, y, k);
  g.closePath();
}

export function disc(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry = rx) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fill();
}

export function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d')!];
}

const glows = new Map<string, HTMLCanvasElement>();

/** A soft round light, 128 px, in a colour. */
export function glow(color: string): HTMLCanvasElement {
  const hit = glows.get(color);
  if (hit) return hit;
  const [c, g] = canvasOf(128, 128);
  // Fades by alpha, not toward black: the colour is drawn through a radial mask.
  const mask = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  mask.addColorStop(0, 'rgba(0,0,0,0.85)');
  mask.addColorStop(0.3, 'rgba(0,0,0,0.38)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = mask;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 128);
  if (glows.size > 60) glows.clear();
  glows.set(color, c);
  return c;
}

export function stampGlow(
  g: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  r: number,
  alpha = 1,
) {
  const a = g.globalAlpha;
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = a * alpha;
  g.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
  g.globalAlpha = a;
  g.globalCompositeOperation = 'source-over';
}

// --- particles ---------------------------------------------------------------------------

interface Bit {
  x: number;
  y: number;
  /** Height over the floor and its speed: bits jump and fall. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  born: number;
  life: number;
  size: number;
  color: string;
  kind: 'spark' | 'paper' | 'smoke';
  spin: number;
}

const MAX_BITS = 420;

export class Bits {
  private bits: Bit[] = [];
  private last = 0;

  clear() {
    this.bits = [];
  }

  burst(
    at: number,
    x: number,
    y: number,
    n: number,
    colors: string[],
    o: { speed?: number; up?: number; life?: number; size?: number; kind?: Bit['kind'] } = {},
  ) {
    const { speed = 220, up = 260, life = 800, size = 6, kind = 'spark' } = o;
    for (let i = 0; i < n && this.bits.length < MAX_BITS; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.bits.push({
        x,
        y,
        z: 8,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7,
        vz: up * (0.4 + Math.random() * 0.8),
        born: at,
        life: life * (0.6 + Math.random() * 0.6),
        size: size * (0.6 + Math.random() * 0.8),
        color: colors[i % colors.length],
        kind,
        spin: Math.random() * 6,
      });
    }
  }

  draw(g: CanvasRenderingContext2D, now: number) {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (!this.bits.length) return;
    this.bits = this.bits.filter((b) => now - b.born < b.life);
    for (const b of this.bits) {
      const k = Math.max(0, (now - b.born) / b.life);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.vz -= (b.kind === 'paper' ? 260 : b.kind === 'smoke' ? -20 : 720) * dt;
      if (b.z < 0) {
        b.z = 0;
        b.vz *= -0.35;
        b.vx *= 0.6;
        b.vy *= 0.6;
      }
      const drag = b.kind === 'spark' ? 0.985 : 0.95;
      b.vx *= drag;
      b.vy *= drag;
      const y = b.y - b.z;
      if (b.kind === 'smoke') {
        g.globalAlpha = 0.35 * (1 - k);
        g.fillStyle = b.color;
        disc(g, b.x, y, b.size * (1 + k * 2.2));
      } else if (b.kind === 'paper') {
        g.globalAlpha = Math.min(1, (1 - k) * 2);
        g.fillStyle = b.color;
        const flip = Math.abs(Math.sin(now / 90 + b.spin));
        g.fillRect(b.x - b.size / 2, y - (b.size * flip) / 2, b.size, b.size * flip + 1);
      } else {
        g.globalAlpha = 1 - k;
        g.fillStyle = b.color;
        disc(g, b.x, y, b.size * (1 - k * 0.6));
      }
    }
    g.globalAlpha = 1;
  }
}

/** Screen shake in pixels: grows with each hit and dies out quickly. */
export class Shake {
  private power = 0;
  private at = 0;
  hit(power: number, now: number) {
    this.power = Math.min(16, this.level(now) + power);
    this.at = now;
  }
  private level(now: number) {
    return this.power * Math.max(0, 1 - (now - this.at) / 450);
  }
  offset(now: number): [number, number] {
    const p = this.level(now);
    if (p < 0.2) return [0, 0];
    return [Math.sin(now / 13) * p, Math.cos(now / 17) * p];
  }
}

/** Calls back once for each event newer than the last one seen (host times). */
export class Seen {
  private last = 0;
  constructor(private readonly maxAge = 700) {}
  reset() {
    this.last = 0;
  }
  each<T extends { at: number }>(list: readonly T[], now: number, fn: (e: T) => void) {
    let top = this.last;
    for (const e of list) {
      if (e.at > this.last && now - e.at < this.maxAge) fn(e);
      if (e.at > top) top = e.at;
    }
    this.last = top;
  }
}
