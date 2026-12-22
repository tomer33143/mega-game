/**
 * The painted worlds behind the games: every category plays in its own place (a casino
 * hall, a TV studio, a tavern, a rainy alley…). Each world is four pictures at different
 * depths, painted once by code (no image files) with a fixed seed, and `WorldBackdrop`
 * slides them against each other. Nothing here runs per frame.
 */
export type WorldId =
  'city' | 'casino' | 'studio' | 'tavern' | 'salon' | 'jungle' | 'arcade' | 'noir';

export type LayerId = 'far' | 'mid' | 'near' | 'front';
export const LAYERS: LayerId[] = ['far', 'mid', 'near', 'front'];

/** The picture's own size; every coordinate below is in it. */
export const WORLD_W = 1600;
export const WORLD_H = 900;

type G = CanvasRenderingContext2D;
type Rnd = () => number;
type Painter = (g: G, r: Rnd) => void;

const W = WORLD_W;
const H = WORLD_H;
const TAU = Math.PI * 2;

function rng(seed: number): Rnd {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- brushes ----------------------------------------------------------------------------
type Stops = Array<[number, string]>;
function lin(g: G, x0: number, y0: number, x1: number, y1: number, stops: Stops) {
  const f = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, c]) => f.addColorStop(o, c));
  return f;
}
const down = (g: G, y0: number, y1: number, stops: Stops) => lin(g, 0, y0, 0, y1, stops);
function fill(g: G, style: string | CanvasGradient, x = 0, y = 0, w = W, h = H) {
  g.fillStyle = style;
  g.fillRect(x, y, w, h);
}
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
/** Light: a soft additive ball. */
function glow(g: G, x: number, y: number, r: number, color: string, a = 0.6, sy = 1) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.translate(x, y);
  g.scale(1, sy);
  const f = g.createRadialGradient(0, 0, 0, 0, 0, r);
  f.addColorStop(0, rgba(color, a));
  f.addColorStop(0.35, rgba(color, a * 0.4));
  f.addColorStop(1, rgba(color, 0));
  g.fillStyle = f;
  g.fillRect(-r, -r, r * 2, r * 2);
  g.restore();
}
function poly(g: G, pts: number[], style: string | CanvasGradient) {
  g.fillStyle = style;
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.fill();
}
function disc(g: G, x: number, y: number, r: number, style: string | CanvasGradient, sy = 1) {
  g.fillStyle = style;
  g.beginPath();
  g.ellipse(x, y, r, r * sy, 0, 0, TAU);
  g.fill();
}
function rr(
  g: G,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  style: string | CanvasGradient,
) {
  g.fillStyle = style;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
/** A cone of light from a lamp. */
function beam(
  g: G,
  x: number,
  y: number,
  tx: number,
  ty: number,
  spread: number,
  color: string,
  a: number,
) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  poly(
    g,
    [x - 6, y, x + 6, y, tx + spread, ty, tx - spread, ty],
    lin(g, x, y, tx, ty, [
      [0, rgba(color, a)],
      [1, rgba(color, 0)],
    ]),
  );
  g.restore();
}
/** Floor lines running to a vanishing point, and rows that get closer toward it. */
function floorGrid(
  g: G,
  hy: number,
  style: string,
  cols: number,
  rows: number,
  width = 2,
  vx = W / 2,
) {
  g.strokeStyle = style;
  g.lineWidth = width;
  for (let i = -cols; i <= cols; i++) {
    g.beginPath();
    g.moveTo(vx + i * 14, hy);
    g.lineTo(vx + i * ((W * 1.5) / cols), H);
    g.stroke();
  }
  for (let i = 1; i <= rows; i++) {
    const y = hy + (H - hy) * Math.pow(i / rows, 2.1);
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
}
/** A checkerboard in perspective. */
function floorTiles(g: G, hy: number, colors: string[], cols: number, rows: number, vx = W / 2) {
  const X = (i: number, y: number) => {
    const k = (y - hy) / (H - hy);
    return vx + i * (18 + k * ((W * 1.6) / cols));
  };
  const Y = (j: number) => hy + (H - hy) * Math.pow(j / rows, 2);
  for (let j = 0; j < rows; j++)
    for (let i = -cols; i < cols; i++) {
      const y0 = Y(j);
      const y1 = Y(j + 1) + 0.6;
      poly(
        g,
        [X(i, y0), y0, X(i + 1, y0), y0, X(i + 1, y1), y1, X(i, y1), y1],
        colors[(((i + j) % colors.length) + colors.length) % colors.length],
      );
    }
}
function stars(g: G, r: Rnd, n: number, maxY: number) {
  for (let i = 0; i < n; i++)
    disc(g, r() * W, r() * maxY, 0.5 + r() * 1.4, `rgba(255,255,255,${0.25 + r() * 0.7})`);
}
/** Out-of-focus lights close to the camera. */
function bokeh(g: G, r: Rnd, colors: string[], n: number, y0: number, y1: number, size = 34) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const x = r() * W;
    const y = y0 + r() * (y1 - y0);
    // Clear of the middle, where the game is.
    if (x > W * 0.22 && x < W * 0.78 && y > H * 0.16 && y < H * 0.86) continue;
    const s = size * (0.4 + r());
    const c = colors[i % colors.length];
    disc(g, x, y, s, rgba(c, 0.07 + r() * 0.1));
    g.strokeStyle = rgba(c, 0.16);
    g.lineWidth = 2;
    g.stroke();
  }
  g.restore();
}
/** People watching, from behind: heads and shoulders along the bottom edge. */
function crowd(g: G, r: Rnd, color: string, rim: string, y: number, size: number, arms = false) {
  for (let x = -size; x < W + size; x += size * (1.25 + r() * 0.5)) {
    const s = size * (0.85 + r() * 0.35);
    const top = y + r() * size * 0.5;
    if (arms && r() < 0.28) {
      g.strokeStyle = color;
      g.lineCap = 'round';
      g.lineWidth = s * 0.3;
      for (const d of [-1, 1]) {
        g.beginPath();
        g.moveTo(x + d * s * 0.7, top + s * 1.5);
        g.quadraticCurveTo(x + d * s * 1.2, top + s * 0.4, x + d * s * 0.8, top - s * (0.7 + r()));
        g.stroke();
      }
    }
    rr(g, x - s, top + s * 0.62, s * 2, H, s * 0.8, color);
    disc(g, x, top, s * 0.55, color, 1.12);
    g.strokeStyle = rim;
    g.lineWidth = 2.5;
    g.beginPath();
    g.ellipse(x, top, s * 0.55, s * 0.61, 0, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  }
}
/** A building with a lit front and a darker side (extruded toward the middle). */
function tower(
  g: G,
  r: Rnd,
  x: number,
  top: number,
  w: number,
  base: number,
  front: Stops,
  side: string,
  windows: string[],
  depth: number,
) {
  const dir = x + w / 2 < W / 2 ? 1 : -1;
  const ex = dir > 0 ? x + w : x;
  poly(g, [ex, top, ex + dir * depth, top + depth * 0.5, ex + dir * depth, base, ex, base], side);
  fill(g, down(g, top, base, front), x, top, w, base - top);
  const cw = 13;
  const ch = 19;
  for (let yy = top + 14; yy < base - 14; yy += ch)
    for (let xx = x + 8; xx < x + w - 10; xx += cw)
      if (r() < 0.42) {
        g.globalAlpha = 0.3 + r() * 0.7;
        fill(g, windows[Math.floor(r() * windows.length)], xx, yy, 7, 10);
      }
  g.globalAlpha = 1;
  fill(g, 'rgba(255,255,255,0.12)', x, top, w, 2);
}
function brickWall(
  g: G,
  r: Rnd,
  x: number,
  y: number,
  w: number,
  h: number,
  base: string[],
  bw = 46,
  bh = 20,
) {
  for (let j = 0; j * bh < h; j++)
    for (let i = -1; i * bw < w; i++) {
      const bx = x + i * bw + (j % 2 ? bw / 2 : 0);
      const c = base[Math.floor(r() * base.length)];
      g.fillStyle = c;
      g.fillRect(bx + 1, y + j * bh + 1, bw - 2, bh - 2);
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(bx + 1, y + j * bh + 1, bw - 2, 2);
    }
}

// --- the worlds -------------------------------------------------------------------------
const city: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H * 0.72, [
        [0, '#070318'],
        [0.35, '#1c0b45'],
        [0.68, '#6a1a7c'],
        [0.9, '#e0488c'],
        [1, '#ff9b6a'],
      ]),
    );
    stars(g, r, 170, H * 0.4);
    // A huge low sun, cut by haze bands.
    const sx = W / 2;
    const sy = H * 0.5;
    glow(g, sx, sy, 520, '#ff5aa0', 0.55);
    g.save();
    g.beginPath();
    g.arc(sx, sy, 205, 0, TAU);
    g.clip();
    fill(
      g,
      down(g, sy - 205, sy + 205, [
        [0, '#fff0a8'],
        [0.45, '#ff9a5a'],
        [1, '#ff2e93'],
      ]),
      sx - 205,
      sy - 205,
      410,
      410,
    );
    for (let i = 0; i < 7; i++) fill(g, '#8a1f78', sx - 205, sy + 12 + i * 27, 410, 4 + i * 2.4);
    g.restore();
    for (let i = 0; i < 9; i++) {
      const y = H * (0.16 + r() * 0.34);
      glow(g, r() * W, y, 180 + r() * 160, i % 2 ? '#ff6ab0' : '#7a5cff', 0.2, 0.09);
    }
    for (let x = -20; x < W;) {
      const w = 34 + r() * 60;
      tower(
        g,
        r,
        x,
        H * (0.4 + r() * 0.14),
        w,
        H * 0.75,
        [
          [0, '#4a1a68'],
          [1, '#8a2a78'],
        ],
        '#3a1254',
        ['#ffb27a', '#ff8ab8'],
        6,
      );
      x += w + r() * 5;
    }
  },
  mid(g, r) {
    const neon = ['#00f0ff', '#ff2e93', '#ffb800', '#8b5cff', '#39ff88'];
    for (let x = -30; x < W;) {
      const w = 80 + r() * 95;
      const near = Math.abs(x + w / 2 - W / 2) / (W / 2);
      const top = H * (0.55 - near * 0.42 + r() * 0.12);
      tower(
        g,
        r,
        x,
        top,
        w,
        H * 0.8,
        [
          [0, '#120a33'],
          [0.7, '#231052'],
          [1, '#4b1a6a'],
        ],
        '#0a0522',
        ['#ffd37a', '#ff9ac8', '#7ae7ff', '#fff0c0'],
        26,
      );
      const c = neon[Math.floor(r() * neon.length)];
      if (r() < 0.7 && near > 0.25) {
        // A neon sign down the front.
        const nx = x + w * (0.2 + r() * 0.5);
        const ny = top + 40;
        const nh = 60 + r() * 90;
        glow(g, nx + 9, ny + nh / 2, nh, c, 0.5);
        g.strokeStyle = c;
        g.lineWidth = 3;
        g.beginPath();
        g.roundRect(nx, ny, 20, nh, 5);
        g.stroke();
        for (let k = 0; k < nh / 20 - 1; k++) fill(g, c, nx + 6, ny + 9 + k * 20, 8, 8);
      }
      if (r() < 0.5) {
        fill(g, '#1a0d3c', x + w / 2, top - 44, 3, 44);
        glow(g, x + w / 2 + 1, top - 45, 22, '#ff3050', 0.9);
      }
      x += w + 6;
    }
    fill(
      g,
      down(g, H * 0.6, H * 0.8, [
        [0, 'rgba(255,90,160,0)'],
        [1, 'rgba(255,90,160,0.4)'],
      ]),
      0,
      H * 0.6,
      W,
      H * 0.2,
    );
  },
  near(g) {
    const hy = H * 0.74;
    fill(
      g,
      down(g, hy, H, [
        [0, '#7a2378'],
        [0.12, '#2a0e4c'],
        [1, '#080418'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    glow(g, W / 2, hy + 14, 620, '#ff6aa8', 0.6, 0.22);
    floorGrid(g, hy, 'rgba(0,240,255,0.3)', 16, 9);
    // Light rigs on both sides.
    for (const s of [-1, 1]) {
      const x = W / 2 + s * W * 0.445;
      g.strokeStyle = '#0c0820';
      g.lineWidth = 9;
      g.strokeRect(x - 26, -10, 52, hy + 40);
      g.lineWidth = 4;
      for (let y = 0; y < hy + 20; y += 52) {
        g.beginPath();
        g.moveTo(x - 26, y);
        g.lineTo(x + 26, y + 52);
        g.lineTo(x - 26, y + 52);
        g.stroke();
      }
      [0.1, 0.24, 0.38].forEach((k, i) => {
        const c = ['#00f0ff', '#ff2e93', '#ffb800'][i];
        rr(g, x - s * 44 - 17, H * k - 15, 34, 30, 7, '#171033');
        glow(g, x - s * 48, H * k, 80, c, 0.9);
        disc(g, x - s * 48, H * k, 9, '#fff');
        beam(g, x - s * 50, H * k, W / 2 - s * W * 0.12, H * 0.95, 130, c, 0.26);
      });
      // Speakers.
      for (let k = 0; k < 3; k++) {
        const bx = x + s * 12 - 52;
        const by = hy - 60 + k * 74;
        rr(
          g,
          bx,
          by,
          104,
          72,
          8,
          lin(g, bx, by, bx + 104, by + 72, [
            [0, '#2a2050'],
            [1, '#0a0618'],
          ]),
        );
        disc(g, bx + 52, by + 36, 27, '#05030e');
        disc(g, bx + 52, by + 36, 18, '#2b2152');
        disc(g, bx + 52, by + 36, 7, '#6a55b8');
      }
    }
  },
  front(g, r) {
    crowd(g, r, '#05030f', 'rgba(255,90,170,0.5)', H * 0.955, 40, true);
    bokeh(g, r, ['#ff2e93', '#00f0ff', '#ffb800'], 26, 0, H);
  },
};

const casino: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H, [
        [0, '#1a0410'],
        [0.45, '#5a0f24'],
        [0.75, '#8a1c2c'],
        [1, '#2a0610'],
      ]),
    );
    // Coffered ceiling running away.
    for (let i = 0; i < 6; i++) {
      const k = i / 6;
      const y = H * 0.26 * Math.pow(k, 0.7);
      g.strokeStyle = `rgba(255,190,90,${0.12 + k * 0.25})`;
      g.lineWidth = 7 - k * 5;
      g.strokeRect(-40 + k * 330, y - 40, W + 80 - k * 660, H * 0.6 - y);
    }
    // Arches with warm light.
    for (let i = -3; i <= 3; i++) {
      const x = W / 2 + i * 205;
      const w = 150;
      const top = H * 0.24;
      const path = (d: number) => {
        g.beginPath();
        g.moveTo(x - w / 2 + d, H * 0.72);
        g.lineTo(x - w / 2 + d, top + 70);
        g.arc(x, top + 70, w / 2 - d, Math.PI, 0);
        g.lineTo(x + w / 2 - d, H * 0.72);
        g.closePath();
      };
      path(0);
      g.fillStyle = lin(g, x - 75, top, x + 75, H * 0.7, [
        [0, '#ffe09a'],
        [0.5, '#b06a1c'],
        [1, '#5a2c08'],
      ]);
      g.fill();
      path(10);
      g.fillStyle = down(g, top, H * 0.72, [
        [0, '#7a1c2e'],
        [1, '#ff9a4a'],
      ]);
      g.fill();
      glow(g, x, H * 0.62, 150, '#ffb050', 0.55);
      // Far slot machines inside the arches.
      for (let k = -1; k <= 1; k++) {
        const c = ['#ff3b6b', '#3bd0ff', '#ffd23f', '#a45cff'][Math.floor(r() * 4)];
        rr(g, x + k * 40 - 15, H * 0.56, 30, 84, 6, '#2a0a18');
        rr(g, x + k * 40 - 11, H * 0.58, 22, 26, 3, c);
        glow(g, x + k * 40, H * 0.6, 44, c, 0.6);
      }
    }
  },
  mid(g) {
    // A chandelier.
    const cx = W / 2;
    glow(g, cx, H * 0.13, 420, '#ffc860', 0.6);
    fill(g, '#c08a30', cx - 2, 0, 4, H * 0.06);
    [
      [0.07, 70],
      [0.11, 130],
      [0.155, 200],
    ].forEach(([y, rx]) => {
      g.strokeStyle = '#ffd98a';
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(cx, H * y, rx, rx * 0.16, 0, 0, TAU);
      g.stroke();
      const n = Math.round(rx / 9);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const x = cx + Math.cos(a) * rx;
        const yy = H * y + Math.sin(a) * rx * 0.16;
        fill(g, 'rgba(255,240,200,0.55)', x - 1, yy, 2, 20);
        disc(g, x, yy + 23, 3, '#fffbe0');
        glow(g, x, yy - 6, 20, '#ffd070', 0.7);
      }
    });
    // Gold columns in perspective.
    for (const s of [-1, 1])
      [0.24, 0.345, 0.47].forEach((d, i) => {
        const w = 34 + i * 26;
        const x = W / 2 + s * W * d;
        const top = H * (0.16 - i * 0.075);
        const bot = H * (0.7 + i * 0.075);
        fill(
          g,
          lin(g, x - w / 2, 0, x + w / 2, 0, [
            [0, '#4a2408'],
            [0.25, '#ffdf9a'],
            [0.45, '#c98a30'],
            [0.8, '#7a4310'],
            [1, '#2a1204'],
          ]),
          x - w / 2,
          top,
          w,
          bot - top,
        );
        for (const [y, h] of [
          [top - 6, 22 + i * 8],
          [bot - 18, 24 + i * 8],
        ])
          rr(
            g,
            x - w * 0.72,
            y,
            w * 1.44,
            h,
            5,
            lin(g, x - w, 0, x + w, 0, [
              [0, '#5a3008'],
              [0.4, '#ffe6ac'],
              [1, '#6a3a0c'],
            ]),
          );
      });
  },
  near(g, r) {
    const hy = H * 0.7;
    fill(g, '#3a0814', 0, hy, W, H - hy);
    floorTiles(g, hy, ['#7c1426', '#5c0c1c'], 11, 9);
    // Carpet medallions.
    g.save();
    g.globalAlpha = 0.6;
    for (let j = 1; j < 6; j++) {
      const y = hy + (H - hy) * Math.pow(j / 6, 1.8);
      const k = (y - hy) / (H - hy);
      for (let i = -7; i <= 7; i++) {
        const x = W / 2 + i * (40 + k * 230);
        g.strokeStyle = '#ffbe5a';
        g.lineWidth = 1 + k * 3;
        g.beginPath();
        g.ellipse(x, y, 10 + k * 58, 3 + k * 15, 0, 0, TAU);
        g.stroke();
      }
    }
    g.restore();
    fill(
      g,
      down(g, hy, H, [
        [0, 'rgba(255,150,70,0.4)'],
        [0.35, 'rgba(0,0,0,0)'],
        [1, 'rgba(10,0,6,0.75)'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    // Rows of slot machines on both sides, larger as they come closer.
    for (const s of [-1, 1])
      [0.33, 0.4, 0.49].forEach((d, i) => {
        const k = 0.8 + i * 0.42;
        const x = W / 2 + s * W * d;
        const w = 88 * k;
        const h = 190 * k;
        const y = H * (0.79 + i * 0.075) - h;
        const c = ['#3bd0ff', '#ff3b8b', '#ffd23f'][i];
        const dep = 22 * k * -s;
        disc(g, x, y + h, w * 0.75, 'rgba(0,0,0,0.5)', 0.18);
        poly(
          g,
          [
            x - (s * w) / 2,
            y + 8,
            x - (s * w) / 2 + dep,
            y + 24,
            x - (s * w) / 2 + dep,
            y + h - 10,
            x - (s * w) / 2,
            y + h,
          ],
          '#1c0410',
        );
        rr(
          g,
          x - w / 2,
          y,
          w,
          h,
          16 * k,
          down(g, y, y + h, [
            [0, '#ff5a72'],
            [0.2, '#b01838'],
            [1, '#4a0818'],
          ]),
        );
        rr(g, x - w * 0.42, y + 12 * k, w * 0.84, 34 * k, 9 * k, c);
        glow(g, x, y + 28 * k, 120 * k, c, 0.75);
        rr(g, x - w * 0.4, y + 58 * k, w * 0.8, 50 * k, 6 * k, '#fff6dc');
        ['7', '♦', '7'].forEach((t, q) => {
          g.fillStyle = q === 1 ? '#1c7be0' : '#e01838';
          g.font = `900 ${34 * k}px Arial`;
          g.textAlign = 'center';
          g.fillText(t, x + (q - 1) * w * 0.25, y + 96 * k);
        });
        rr(g, x - w * 0.42, y + 122 * k, w * 0.84, 18 * k, 5 * k, '#e8b04a');
        for (let q = 0; q < 4; q++)
          disc(
            g,
            x - w * 0.28 + q * w * 0.19,
            y + 131 * k,
            5 * k,
            ['#fff', c, '#7dff9a', '#ff8a3b'][q],
          );
        fill(g, '#caa04a', x + s * w * -0.62 - 3, y + 62 * k, 6, 48 * k);
        disc(g, x + s * w * -0.62, y + 58 * k, 10 * k, '#ff2e4a');
      });
    void r;
  },
  front(g, r) {
    bokeh(g, r, ['#ffc860', '#ff5a5a', '#ffe9b0'], 40, 0, H, 40);
  },
};

const studio: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H, [
        [0, '#04071c'],
        [0.6, '#0c1f5a'],
        [1, '#050a24'],
      ]),
    );
    // A curved wall of lit hexagons.
    const s = 46;
    for (let j = 0; j < 12; j++)
      for (let i = -1; i < 24; i++) {
        const x = i * s * 1.52 + (j % 2 ? s * 0.76 : 0);
        const y = 30 + j * s * 0.88 + Math.pow((x - W / 2) / W, 2) * 150;
        const near = 1 - Math.min(1, Math.hypot((x - W / 2) / 700, (y - H * 0.36) / 380));
        const c = r() < 0.12 ? '#ff4fd8' : r() < 0.3 ? '#7a6bff' : '#1fb8ff';
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU;
          g.lineTo(x + Math.cos(a) * s * 0.46, y + Math.sin(a) * s * 0.46);
        }
        g.closePath();
        g.fillStyle = rgba(c, 0.05 + near * (0.12 + r() * 0.42));
        g.fill();
        g.strokeStyle = rgba(c, 0.16 + near * 0.35);
        g.lineWidth = 1.5;
        g.stroke();
      }
    glow(g, W / 2, H * 0.4, 640, '#2a9bff', 0.4, 0.7);
  },
  mid(g) {
    // The truss with lamps.
    for (const [y, a] of [
      [26, 0.02],
      [92, 0.05],
    ] as const) {
      g.strokeStyle = '#1a2348';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(0, y + 40);
      g.quadraticCurveTo(W / 2, y - 40, W, y + 40);
      g.stroke();
      void a;
    }
    g.lineWidth = 3;
    for (let x = 0; x < W; x += 34) {
      const c = Math.pow((x - W / 2) / (W / 2), 2) * 40;
      g.beginPath();
      g.moveTo(x, 26 + c);
      g.lineTo(x + 17, 92 + c);
      g.lineTo(x + 34, 26 + c);
      g.stroke();
    }
    const cols = ['#00e5ff', '#ff4fd8', '#ffe14a', '#8f7bff'];
    for (let i = 0; i < 10; i++) {
      const x = W * (0.05 + i * 0.1);
      const y = 104 + Math.pow((x - W / 2) / (W / 2), 2) * 40;
      const c = cols[i % 4];
      rr(g, x - 16, y - 8, 32, 34, 8, '#0b1130');
      glow(g, x, y + 28, 70, c, 0.9);
      disc(g, x, y + 27, 9, '#fff');
      beam(g, x, y + 28, W / 2 + (i - 4.5) * 75, H * 0.92, 95, c, 0.2);
    }
    // Columns of light at the sides.
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const x = W / 2 + s * (W * 0.36 + i * 76);
        const top = H * (0.32 - i * 0.05);
        rr(
          g,
          x - 13,
          top,
          26,
          H * 0.5,
          13,
          lin(g, x - 13, 0, x + 13, 0, [
            [0, '#0a3a8a'],
            [0.5, '#dff8ff'],
            [1, '#0a3a8a'],
          ]),
        );
        glow(g, x, H * 0.55, 190, i % 2 ? '#ff4fd8' : '#22c8ff', 0.4);
      }
  },
  near(g) {
    const hy = H * 0.73;
    fill(
      g,
      down(g, hy, H, [
        [0, '#123a8a'],
        [0.2, '#0a1a4c'],
        [1, '#02040f'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    // A round stage with lit steps.
    for (let i = 3; i >= 0; i--) {
      const rx = 470 + i * 120;
      const y = H * 0.88 + i * 9;
      g.fillStyle = lin(g, W / 2 - rx, 0, W / 2 + rx, 0, [
        [0, '#0b1a4a'],
        [0.5, '#2a5ac8'],
        [1, '#0b1a4a'],
      ]);
      g.beginPath();
      g.ellipse(W / 2, y, rx, rx * 0.17, 0, 0, TAU);
      g.fill();
      g.strokeStyle = i % 2 ? 'rgba(255,79,216,0.85)' : 'rgba(0,229,255,0.9)';
      g.lineWidth = 4;
      g.stroke();
    }
    glow(g, W / 2, H * 0.86, 560, '#58c8ff', 0.5, 0.2);
  },
  front(g, r) {
    crowd(g, r, '#01030d', 'rgba(60,190,255,0.55)', H * 0.95, 46);
    bokeh(g, r, ['#22c8ff', '#ff4fd8'], 22, 0, H * 0.9);
  },
};

/** A lantern on a chain with its pool of light. */
function lantern(g: G, x: number, y: number, k: number, color = '#ffb050') {
  fill(g, '#120a06', x - 2, 0, 4, y);
  glow(g, x, y + 26 * k, 260 * k, color, 0.62);
  poly(
    g,
    [x - 10 * k, y, x + 10 * k, y, x + 24 * k, y + 16 * k, x - 24 * k, y + 16 * k],
    '#2a1a0e',
  );
  rr(g, x - 18 * k, y + 16 * k, 36 * k, 40 * k, 5, '#fff0b8');
  for (const d of [-18, -6, 6, 16]) fill(g, '#2a1a0e', x + d * k, y + 16 * k, 2.5 * k, 40 * k);
  rr(g, x - 23 * k, y + 55 * k, 46 * k, 8 * k, 3, '#2a1a0e');
}

const tavern: Record<LayerId, Painter> = {
  far(g, r) {
    brickWall(
      g,
      r,
      0,
      0,
      W,
      H * 0.78,
      ['#4a3226', '#543a2b', '#3f2a20', '#5c4030', '#46302a'],
      74,
      34,
    );
    fill(
      g,
      down(g, 0, H * 0.78, [
        [0, 'rgba(8,3,2,0.8)'],
        [0.5, 'rgba(20,8,2,0.25)'],
        [1, 'rgba(10,4,2,0.6)'],
      ]),
      0,
      0,
      W,
      H * 0.78,
    );
    // Round window with the moon.
    const wx = W / 2;
    const wy = H * 0.27;
    disc(g, wx, wy, 128, '#20120a');
    disc(
      g,
      wx,
      wy,
      110,
      down(g, wy - 110, wy + 110, [
        [0, '#0b1c44'],
        [1, '#3a5a94'],
      ]),
    );
    glow(g, wx + 30, wy - 26, 130, '#cfe2ff', 0.8);
    disc(g, wx + 30, wy - 26, 30, '#f6faff');
    g.strokeStyle = '#20120a';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(wx - 118, wy);
    g.lineTo(wx + 118, wy);
    g.moveTo(wx, wy - 118);
    g.lineTo(wx, wy + 118);
    g.stroke();
    // Shelves with bottles.
    for (const s of [-1, 1])
      for (let j = 0; j < 3; j++) {
        const x0 = W / 2 + s * 430 - 165;
        const y = H * (0.25 + j * 0.145);
        glow(g, x0 + 165, y - 30, 220, '#ff9a3a', 0.28, 0.5);
        for (let x = x0 + 14; x < x0 + 320; x += 24 + r() * 8) {
          const h = 38 + r() * 38;
          const c = ['#2f8a5a', '#a8431c', '#d9a02a', '#3a6aa8', '#7a2a5a'][Math.floor(r() * 5)];
          rr(
            g,
            x,
            y - h,
            17,
            h,
            5,
            lin(g, x, 0, x + 17, 0, [
              [0, '#120a08'],
              [0.35, c],
              [0.5, '#fff0c8'],
              [0.6, c],
              [1, '#120a08'],
            ]),
          );
          fill(g, c, x + 5.5, y - h - 13, 6, 14);
        }
        rr(
          g,
          x0,
          y,
          330,
          15,
          3,
          down(g, y, y + 15, [
            [0, '#a8713a'],
            [0.3, '#6e4320'],
            [1, '#2a160a'],
          ]),
        );
      }
  },
  mid(g) {
    // Ceiling beams coming toward us.
    fill(
      g,
      down(g, 0, 60, [
        [0, '#120804'],
        [0.8, '#4a2a14'],
        [1, '#1c0e06'],
      ]),
      0,
      0,
      W,
      52,
    );
    for (const x of [90, 330, 1270, 1510]) {
      fill(
        g,
        lin(g, x - 26, 0, x + 26, 0, [
          [0, '#1c0e06'],
          [0.35, '#7a4a24'],
          [1, '#1c0e06'],
        ]),
        x - 26,
        0,
        52,
        x < 200 || x > 1400 ? H * 0.86 : 0,
      );
      poly(
        g,
        [x - 24, 52, x + 24, 52, x + (x < W / 2 ? 90 : -10), 100, x + (x < W / 2 ? 10 : -90), 100],
        '#241208',
      );
    }
    lantern(g, W * 0.2, H * 0.13, 1.1);
    lantern(g, W * 0.8, H * 0.13, 1.1);
    lantern(g, W * 0.38, H * 0.04, 0.8);
    lantern(g, W * 0.62, H * 0.04, 0.8);
  },
  near(g, r) {
    const hy = H * 0.74;
    fill(g, '#3a2010', 0, hy, W, H - hy);
    floorTiles(g, hy, ['#6a3f20', '#583218', '#734626', '#4c2a14'], 14, 3);
    fill(
      g,
      down(g, hy, H, [
        [0, 'rgba(255,160,70,0.35)'],
        [0.4, 'rgba(0,0,0,0)'],
        [1, 'rgba(8,3,0,0.7)'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    // Barrels.
    const barrel = (x: number, y: number, k: number) => {
      disc(g, x, y, 66 * k, 'rgba(0,0,0,0.55)', 0.22);
      g.fillStyle = lin(g, x - 62 * k, 0, x + 62 * k, 0, [
        [0, '#2a1508'],
        [0.35, '#b0713a'],
        [0.6, '#7a4820'],
        [1, '#1e0e05'],
      ]);
      g.beginPath();
      g.moveTo(x - 48 * k, y - 150 * k);
      g.quadraticCurveTo(x - 74 * k, y - 75 * k, x - 48 * k, y);
      g.lineTo(x + 48 * k, y);
      g.quadraticCurveTo(x + 74 * k, y - 75 * k, x + 48 * k, y - 150 * k);
      g.fill();
      for (const d of [18, 48, 102, 132])
        fill(
          g,
          lin(g, x - 64 * k, 0, x + 64 * k, 0, [
            [0, '#15151a'],
            [0.35, '#b8bcc8'],
            [1, '#101014'],
          ]),
          x - 60 * k,
          y - d * k,
          120 * k,
          8 * k,
        );
      disc(g, x, y - 150 * k, 48 * k, '#5a3418', 0.24);
    };
    barrel(74, H * 0.93, 1.25);
    barrel(196, H * 0.87, 1);
    barrel(W - 74, H * 0.93, 1.25);
    barrel(W - 196, H * 0.87, 1);
    for (const x of [196, W - 196]) {
      const y = H * 0.87 - 152;
      rr(g, x - 7, y - 32, 14, 32, 3, '#f6ecd0');
      glow(g, x, y - 42, 150, '#ffb040', 0.9);
      disc(g, x, y - 42, 5, '#fffbe0', 2);
    }
    void r;
  },
  front(g, r) {
    bokeh(g, r, ['#ffb050', '#ff7a2a'], 30, 0, H, 36);
  },
};

const salon: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H, [
        [0, '#04120f'],
        [0.5, '#0e3a30'],
        [0.76, '#14503f'],
        [1, '#041410'],
      ]),
    );
    // Damask wallpaper.
    for (let j = 0; j < 9; j++)
      for (let i = 0; i < 20; i++) {
        const x = i * 86 + (j % 2 ? 43 : 0);
        const y = j * 72 + 20;
        g.fillStyle = 'rgba(255,214,130,0.07)';
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          g.ellipse(x, y, 8, 22, (k * Math.PI) / 4, 0, TAU);
          g.fill();
        }
      }
    // Framed cards on the wall.
    const suits = ['♠', '♥', '♣', '♦'];
    [-1.5, -0.5, 0.5, 1.5].forEach((d, i) => {
      const x = W / 2 + d * 250;
      const y = H * 0.12;
      const w = 150;
      const h = 200;
      glow(g, x, y - 6, 190, '#ffcf70', 0.6, 0.8);
      rr(
        g,
        x - w / 2 - 14,
        y - 14,
        w + 28,
        h + 28,
        6,
        lin(g, x - 90, y, x + 90, y + h, [
          [0, '#fff0b8'],
          [0.4, '#b57a24'],
          [0.7, '#f3cf7a'],
          [1, '#6a4210'],
        ]),
      );
      rr(
        g,
        x - w / 2,
        y,
        w,
        h,
        3,
        down(g, y, y + h, [
          [0, '#123028'],
          [1, '#081a16'],
        ]),
      );
      g.fillStyle = i % 2 ? '#ff5a6a' : '#f4e6c0';
      g.font = '900 120px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(suits[i], x, y + h / 2 + 6);
      rr(g, x - 34, y - 34, 68, 10, 5, '#e8b84e');
    });
    // Wainscot.
    fill(
      g,
      down(g, H * 0.52, H * 0.76, [
        [0, '#6a3b1a'],
        [1, '#2a1408'],
      ]),
      0,
      H * 0.52,
      W,
      H * 0.24,
    );
    fill(g, '#d9a44a', 0, H * 0.515, W, 6);
    for (let x = 20; x < W; x += 130) {
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 5;
      g.strokeRect(x, H * 0.55, 100, H * 0.17);
      g.strokeStyle = 'rgba(255,200,120,0.2)';
      g.lineWidth = 2;
      g.strokeRect(x + 4, H * 0.55 + 4, 100, H * 0.17);
    }
    void r;
  },
  mid(g) {
    // Velvet curtains.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const w = 40;
        const x = s < 0 ? i * 32 - 20 : W - i * 32 - 20;
        const len = H * (0.86 - i * 0.012);
        const pull = i * i * 1.1 * -s;
        g.fillStyle = lin(g, x, 0, x + w, 0, [
          [0, '#30040e'],
          [0.45, '#c4213f'],
          [0.6, '#8a1228'],
          [1, '#24030a'],
        ]);
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + w, 0);
        g.quadraticCurveTo(x + w + s * -10, H * 0.4, x + w + pull * s * s, len);
        g.lineTo(x + pull * s * s, len);
        g.quadraticCurveTo(x + s * -10, H * 0.4, x, 0);
        g.fill();
      }
      const tx = s < 0 ? 130 : W - 130;
      rr(
        g,
        tx - 150,
        H * 0.47,
        300,
        22,
        11,
        lin(g, tx - 150, 0, tx + 150, 0, [
          [0, '#7a4a10'],
          [0.5, '#ffe59a'],
          [1, '#7a4a10'],
        ]),
      );
    }
    // Valance.
    for (let i = 0; i < 9; i++) {
      const x = (i + 0.5) * (W / 9);
      g.fillStyle = down(g, 0, 92, [
        [0, '#4a0614'],
        [0.6, '#c4213f'],
        [1, '#6a0c20'],
      ]);
      g.beginPath();
      g.ellipse(x, 0, W / 16, 74, 0, 0, Math.PI);
      g.fill();
      g.strokeStyle = '#f0c04a';
      g.lineWidth = 5;
      g.stroke();
    }
    // Sconces.
    for (const x of [W * 0.245, W * 0.755]) {
      glow(g, x, H * 0.36, 250, '#ffc060', 0.75);
      poly(g, [x - 24, H * 0.33, x + 24, H * 0.33, x + 14, H * 0.39, x - 14, H * 0.39], '#fff2c4');
      rr(g, x - 5, H * 0.39, 10, 46, 4, '#d9a44a');
    }
  },
  near(g) {
    const hy = H * 0.75;
    fill(g, '#24120a', 0, hy, W, H - hy);
    floorTiles(g, hy, ['#5a3218', '#3e2010', '#6a3e20'], 13, 7);
    // A rug under the table.
    for (const [rx, c] of [
      [690, '#d9a44a'],
      [674, '#6a0c22'],
      [610, '#d9a44a'],
      [600, '#0e3a34'],
      [470, '#8a1a30'],
    ] as const)
      disc(g, W / 2, H * 0.92, rx, c, 0.17);
    fill(
      g,
      down(g, hy, H, [
        [0, 'rgba(255,190,100,0.3)'],
        [0.4, 'rgba(0,0,0,0)'],
        [1, 'rgba(4,2,0,0.7)'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
  },
  front(g, r) {
    bokeh(g, r, ['#ffd070', '#ff6a7a', '#7affc0'], 26, 0, H, 34);
  },
};

function leaf(g: G, x: number, y: number, len: number, ang: number, c0: string, c1: string) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.fillStyle = lin(g, 0, 0, len, 0, [
    [0, c0],
    [1, c1],
  ]);
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.4, -len * 0.26, len, 0);
  g.quadraticCurveTo(len * 0.4, len * 0.26, 0, 0);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(len * 0.95, 0);
  g.stroke();
  g.restore();
}

const jungle: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H, [
        [0, '#032a2c'],
        [0.4, '#0f6a58'],
        [0.7, '#8fd08a'],
        [1, '#123c24'],
      ]),
    );
    glow(g, W * 0.5, H * 0.34, 620, '#f6ffb0', 0.75);
    for (let i = 0; i < 34; i++) {
      const x = (i / 33) * W + r() * 20;
      const w = 12 + r() * 22;
      fill(g, `rgba(12,74,62,${0.3 + r() * 0.35})`, x, 0, w, H * 0.8);
      disc(g, x + w / 2, r() * 110, 70 + r() * 60, `rgba(10,80,60,${0.3 + r() * 0.3})`, 0.6);
    }
    for (let i = 0; i < 6; i++)
      beam(g, W * (0.28 + i * 0.09), -20, W * (0.12 + i * 0.15), H * 0.9, 80, '#f8ffc0', 0.24);
  },
  mid(g, r) {
    // A stepped temple.
    const cx = W / 2;
    for (let i = 0; i < 6; i++) {
      const w = 720 - i * 104;
      const y = H * 0.76 - (i + 1) * 52;
      fill(
        g,
        lin(g, cx - w / 2, 0, cx + w / 2, 0, [
          [0, '#2c4a3c'],
          [0.5, '#8aa684'],
          [1, '#22392f'],
        ]),
        cx - w / 2,
        y,
        w,
        53,
      );
      fill(g, 'rgba(240,255,200,0.35)', cx - w / 2, y, w, 4);
      fill(g, 'rgba(0,20,10,0.35)', cx - w / 2, y + 42, w, 11);
      for (let x = cx - w / 2 + 10; x < cx + w / 2 - 40; x += 58) {
        g.strokeStyle = 'rgba(10,30,20,0.35)';
        g.lineWidth = 2;
        g.strokeRect(x, y + 9, 50, 30);
      }
    }
    poly(
      g,
      [cx - 62, H * 0.76, cx + 62, H * 0.76, cx + 36, H * 0.42, cx - 36, H * 0.42],
      '#3c5a48',
    );
    for (let y = H * 0.44; y < H * 0.76; y += 14)
      fill(g, 'rgba(220,240,190,0.3)', cx - 50, y, 100, 3);
    // Torches by the stairs.
    for (const s of [-1, 1]) {
      const x = cx + s * 250;
      fill(g, '#3a2412', x - 6, H * 0.56, 12, H * 0.2);
      glow(g, x, H * 0.53, 230, '#ff9a2a', 0.95);
      poly(g, [x - 16, H * 0.56, x + 16, H * 0.56, x + 3, H * 0.47], '#ffb02a');
      poly(g, [x - 8, H * 0.56, x + 8, H * 0.56, x, H * 0.51], '#fff6b0');
    }
    // Big trunks and vines.
    for (const s of [-1, 1]) {
      const x = cx + s * W * 0.41;
      g.fillStyle = lin(g, x - 70, 0, x + 70, 0, [
        [0, '#0e1c10'],
        [0.4, '#4a5a30'],
        [1, '#0a140a'],
      ]);
      g.beginPath();
      g.moveTo(x - 46, 0);
      g.quadraticCurveTo(x - 34, H * 0.5, x - 110, H * 0.84);
      g.lineTo(x + 110, H * 0.84);
      g.quadraticCurveTo(x + 34, H * 0.5, x + 46, 0);
      g.fill();
      for (let i = 0; i < 6; i++) {
        const vx = x - s * (40 + i * 40);
        g.strokeStyle = '#1e5a2c';
        g.lineWidth = 5;
        g.beginPath();
        g.moveTo(vx, 0);
        g.quadraticCurveTo(vx + 30 * s, 90 + r() * 90, vx - 20 * s, 130 + r() * 150);
        g.stroke();
      }
    }
  },
  near(g, r) {
    const hy = H * 0.75;
    fill(
      g,
      down(g, hy, H, [
        [0, '#3a6a34'],
        [0.3, '#1c421f'],
        [1, '#04100a'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    glow(g, W / 2, hy + 60, 620, '#e8ff9a', 0.4, 0.2);
    for (let i = 0; i < 150; i++) {
      const y = hy + r() * (H - hy);
      const k = (y - hy) / (H - hy);
      leaf(g, r() * W, y, 16 + k * 40, -Math.PI / 2 + (r() - 0.5) * 1.2, '#1c4a22', '#7ab84a');
    }
  },
  front(g, r) {
    for (const s of [-1, 1])
      for (let i = 0; i < 9; i++) {
        const x = s < 0 ? -30 : W + 30;
        leaf(
          g,
          x,
          H * (0.86 + r() * 0.16),
          220 + r() * 150,
          s < 0 ? -1.25 + i * 0.16 : Math.PI + 1.25 - i * 0.16,
          '#02130a',
          '#14602a',
        );
        leaf(
          g,
          x,
          -10,
          180 + r() * 130,
          s < 0 ? 0.15 + i * 0.15 : Math.PI - 0.15 - i * 0.15,
          '#02130a',
          '#14602a',
        );
      }
    bokeh(g, r, ['#d8ff7a', '#ffe08a'], 22, 0, H, 16);
  },
};

const arcade: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H * 0.62, [
        [0, '#0a0326'],
        [0.5, '#3a0f6a'],
        [1, '#ff5a8a'],
      ]),
    );
    stars(g, r, 160, H * 0.4);
    const sy = H * 0.42;
    glow(g, W / 2, sy, 460, '#ff7a3a', 0.6);
    g.save();
    g.beginPath();
    g.arc(W / 2, sy, 190, 0, TAU);
    g.clip();
    fill(
      g,
      down(g, sy - 190, sy + 190, [
        [0, '#ffee6a'],
        [0.6, '#ff6a5a'],
        [1, '#ff2ea0'],
      ]),
      W / 2 - 190,
      sy - 190,
      380,
      380,
    );
    for (let i = 0; i < 7; i++) fill(g, '#5a166e', W / 2 - 190, sy + 6 + i * 26, 380, 4 + i * 2.4);
    g.restore();
    // Wireframe mountains.
    for (const [base, amp, c0, c1] of [
      [0.62, 170, '#2a0c56', '#ff4fb0'],
      [0.63, 105, '#170638', '#35e0ff'],
    ] as const) {
      const pts: number[] = [0, H * base];
      for (let x = 0; x <= W; x += 80) {
        const away = Math.min(1, Math.abs(x - W / 2) / (W * 0.42));
        pts.push(x, H * base - amp * away * (0.45 + r() * 0.65));
      }
      pts.push(W, H * base);
      poly(g, pts, c0);
      g.strokeStyle = rgba(c1, 0.7);
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 2; i < pts.length - 2; i += 2) {
        g.lineTo(pts[i], pts[i + 1]);
      }
      for (let i = 2; i < pts.length - 2; i += 2) {
        g.moveTo(pts[i], pts[i + 1]);
        g.lineTo(pts[i] + (r() - 0.5) * 70, H * base);
      }
      g.stroke();
    }
  },
  mid(g) {
    const hy = H * 0.62;
    fill(
      g,
      down(g, hy, H, [
        [0, '#5a1478'],
        [0.3, '#1c0840'],
        [1, '#05020f'],
      ]),
      0,
      hy,
      W,
      H - hy,
    );
    glow(g, W / 2, hy, 760, '#ff4fb0', 0.8, 0.14);
    floorGrid(g, hy, 'rgba(255,79,200,0.75)', 20, 13, 2.4);
  },
  near(g) {
    // Arcade cabinets.
    const cab = (x: number, y: number, k: number, s: number, c: string, c2: string) => {
      const w = 130 * k;
      const h = 300 * k;
      disc(g, x, y, w * 0.8, 'rgba(0,0,0,0.6)', 0.18);
      glow(g, x, y - h * 0.62, 250 * k, c, 0.5);
      const d = -s * 34 * k;
      poly(
        g,
        [
          x - (s * w) / 2,
          y - h,
          x - (s * w) / 2 + d,
          y - h + 20 * k,
          x - (s * w) / 2 + d,
          y - 14 * k,
          x - (s * w) / 2,
          y,
        ],
        '#0a0520',
      );
      rr(
        g,
        x - w / 2,
        y - h,
        w,
        h,
        12 * k,
        down(g, y - h, y, [
          [0, c2],
          [0.5, '#1a0c44'],
          [1, '#0a0520'],
        ]),
      );
      rr(g, x - w * 0.43, y - h * 0.96, w * 0.86, h * 0.13, 7 * k, c);
      g.fillStyle = '#fff';
      g.font = `900 ${25 * k}px Arial`;
      g.textAlign = 'center';
      g.fillText('MEGA', x, y - h * 0.865);
      rr(g, x - w * 0.4, y - h * 0.8, w * 0.8, h * 0.29, 7 * k, '#050514');
      const px = ['#39ff88', '#ffe14a', '#ff4fb0', '#35e0ff'];
      for (let i = 0; i < 26; i++)
        fill(
          g,
          px[i % 4],
          x - w * 0.34 + ((i * 37) % 100) * 0.0066 * w,
          y - h * 0.77 + ((i * 53) % 100) * 0.0023 * h,
          6 * k,
          6 * k,
        );
      poly(
        g,
        [
          x - w / 2,
          y - h * 0.47,
          x + w / 2,
          y - h * 0.47,
          x + w * 0.56,
          y - h * 0.38,
          x - w * 0.56,
          y - h * 0.38,
        ],
        '#2a1466',
      );
      fill(g, '#c8c8d8', x - w * 0.25, y - h * 0.5, 5 * k, h * 0.08);
      disc(g, x - w * 0.23, y - h * 0.51, 10 * k, '#ff2e4a');
      [0.06, 0.2, 0.34].forEach((q, i) => disc(g, x + w * q, y - h * 0.425, 7 * k, px[i], 0.6));
    };
    for (const s of [-1, 1]) {
      cab(W / 2 + s * W * 0.3, H * 0.77, 0.75, s, '#35e0ff', '#1c5a9a');
      cab(W / 2 + s * W * 0.375, H * 0.85, 1.02, s, '#ff4fb0', '#8a1c6a');
      cab(W / 2 + s * W * 0.47, H * 0.96, 1.35, s, '#ffb82e', '#9a5a12');
    }
  },
  front(g, r) {
    bokeh(g, r, ['#ff4fb0', '#35e0ff', '#ffe14a'], 30, 0, H, 30);
  },
};

const noir: Record<LayerId, Painter> = {
  far(g, r) {
    fill(
      g,
      down(g, 0, H * 0.8, [
        [0, '#050a18'],
        [0.55, '#173052'],
        [1, '#5a7a94'],
      ]),
    );
    glow(g, W * 0.56, H * 0.2, 420, '#cfe4ff', 0.65);
    disc(g, W * 0.56, H * 0.2, 66, '#eef6ff');
    for (const [x, y, q] of [
      [0.545, 0.18, 14],
      [0.575, 0.225, 9],
      [0.572, 0.17, 7],
    ])
      disc(g, W * x, H * y, q, 'rgba(150,175,205,0.4)');
    for (let i = 0; i < 12; i++)
      glow(g, W * r(), H * (0.1 + r() * 0.25), 260, i % 2 ? '#0c1830' : '#4a6a8a', 0.3, 0.16);
    for (let x = W * 0.2; x < W * 0.8;) {
      const w = 40 + r() * 60;
      tower(
        g,
        r,
        x,
        H * (0.34 + r() * 0.2),
        w,
        H * 0.78,
        [
          [0, '#13243e'],
          [1, '#2c4a68'],
        ],
        '#0c1a30',
        ['#ffd98a', '#8ab4e0'],
        8,
      );
      x += w + 2;
    }
  },
  mid(g, r) {
    // Alley walls in perspective, brick by brick rows converging to the middle.
    for (const s of [-1, 1]) {
      const ox = s < 0 ? 0 : W;
      const ix = W / 2 + s * W * 0.27;
      poly(
        g,
        [ox, -200, ix, H * 0.12, ix, H * 0.78, ox, H * 1.02],
        lin(g, ox, 0, ix, 0, [
          [0, '#1c1420'],
          [1, '#3a2a36'],
        ]),
      );
      g.save();
      g.beginPath();
      g.moveTo(ox, -200);
      g.lineTo(ix, H * 0.12);
      g.lineTo(ix, H * 0.78);
      g.lineTo(ox, H * 1.02);
      g.clip();
      for (let j = 0; j <= 36; j++) {
        const k = j / 36;
        g.strokeStyle = 'rgba(0,0,0,0.45)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(ox, -200 + k * (H * 1.02 + 200));
        g.lineTo(ix, H * (0.12 + k * 0.66));
        g.stroke();
      }
      // Lit windows and a fire escape, squeezed toward the far end.
      for (const [k, wid] of [
        [0.18, 0.2],
        [0.52, 0.15],
        [0.8, 0.1],
      ])
        for (let j = 0; j < 3; j++) {
          const x0 = ox + (ix - ox) * k;
          const x1 = ox + (ix - ox) * (k + wid);
          const Y = (x: number, v: number) => {
            const q = (x - ox) / (ix - ox);
            const top = -200 + q * (H * 0.12 + 200);
            const bot = H * 1.02 - q * H * 0.24;
            return top + (bot - top) * v;
          };
          const v0 = 0.26 + j * 0.2;
          const on = r() < 0.55;
          const pts = [x0, Y(x0, v0), x1, Y(x1, v0), x1, Y(x1, v0 + 0.12), x0, Y(x0, v0 + 0.12)];
          poly(g, pts, on ? '#ffcf70' : '#101a2c');
          if (on) {
            glow(g, (x0 + x1) / 2, Y((x0 + x1) / 2, v0 + 0.06), 150, '#ffb040', 0.55);
            // Blinds.
            for (let b = 1; b < 7; b++) {
              const a0 = v0 + (0.12 * b) / 7;
              poly(
                g,
                [x0, Y(x0, a0), x1, Y(x1, a0), x1, Y(x1, a0 + 0.007), x0, Y(x0, a0 + 0.007)],
                'rgba(60,25,8,0.7)',
              );
            }
          }
        }
      g.restore();
    }
  },
  near(g, r) {
    const hy = H * 0.78;
    // The wet street: the sky again, upside down and broken.
    poly(
      g,
      [W * 0.23, hy, W * 0.77, hy, W, H * 1.02, W, H, 0, H, 0, H * 1.02],
      down(g, hy, H, [
        [0, '#4a6a88'],
        [0.25, '#16263c'],
        [1, '#04070f'],
      ]),
    );
    for (let i = 0; i < 90; i++) {
      const y = hy + 4 + r() * (H - hy);
      const k = (y - hy) / (H - hy);
      const c = r() < 0.4 ? '255,190,90' : '160,200,240';
      fill(
        g,
        `rgba(${c},${0.08 + r() * 0.16})`,
        W * (0.24 - k * 0.24 + r() * (0.52 + k * 0.48)),
        y,
        30 + k * 130,
        1.5 + k * 3,
      );
    }
    // Street lamps.
    for (const [x, k] of [
      [W * 0.17, 1],
      [W * 0.83, 1],
    ]) {
      const s = x < W / 2 ? 1 : -1;
      const top = H * 0.2;
      fill(
        g,
        lin(g, x - 7, 0, x + 7, 0, [
          [0, '#05070c'],
          [0.4, '#5a6a7a'],
          [1, '#05070c'],
        ]),
        x - 7 * k,
        top,
        14 * k,
        H * 0.72,
      );
      g.strokeStyle = '#1c2632';
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(x, top + 8);
      g.quadraticCurveTo(x + s * 14, top - 26, x + s * 74, top - 16);
      g.stroke();
      const lx = x + s * 78;
      poly(
        g,
        [lx - 28, top - 4, lx + 28, top - 4, lx + 14, top - 24, lx - 14, top - 24],
        '#0a0e16',
      );
      glow(g, lx, top, 210, '#ffd890', 1);
      beam(g, lx, top, lx + s * 30, H * 0.95, 190, '#ffd890', 0.42);
      glow(g, lx + s * 30, H * 0.93, 220, '#ffd890', 0.5, 0.2);
      disc(g, lx, top - 2, 17, '#fffbe8', 0.4);
    }
  },
  front(g, r) {
    // Fog low, and dark at the edges.
    for (let i = 0; i < 10; i++) glow(g, r() * W, H * (0.9 + r() * 0.1), 300, '#8aa8c8', 0.16, 0.3);
    bokeh(g, r, ['#ffc860', '#7ab0ff'], 18, H * 0.4, H, 30);
  },
};

export const WORLDS: Record<WorldId, Record<LayerId, Painter>> = {
  city,
  casino,
  studio,
  tavern,
  salon,
  jungle,
  arcade,
  noir,
};

/** How soft each depth is: the far one is out of focus, so the game on top stays sharp. */
const BLUR: Record<LayerId, number> = { far: 2.6, mid: 1.6, near: 0.8, front: 5 };

/** Paints one layer into a new canvas of `scale` × the picture's size. */
export function paintLayer(
  world: WorldId,
  layer: LayerId,
  scale = 1,
  soft = true,
): HTMLCanvasElement {
  const raw = document.createElement('canvas');
  raw.width = Math.round(W * scale);
  raw.height = Math.round(H * scale);
  const g = raw.getContext('2d')!;
  g.scale(scale, scale);
  const seed = 7 + Object.keys(WORLDS).indexOf(world) * 101 + LAYERS.indexOf(layer) * 13;
  WORLDS[world][layer](g, rng(seed));
  if (!soft) return raw;
  const out = document.createElement('canvas');
  out.width = raw.width;
  out.height = raw.height;
  const o = out.getContext('2d')!;
  // Safari has no canvas filter: the picture is simply sharp there.
  o.filter = `blur(${BLUR[layer] * scale}px)`;
  o.drawImage(raw, 0, 0);
  return out;
}

/** The whole world flattened to one picture (the picker's cards, the phone's background). */
export function paintFlat(world: WorldId, scale: number, layers: LayerId[] = LAYERS): string {
  const out = document.createElement('canvas');
  out.width = Math.round(W * scale);
  out.height = Math.round(H * scale);
  const g = out.getContext('2d')!;
  for (const l of layers) g.drawImage(paintLayer(world, l, scale, false), 0, 0);
  return out.toDataURL('image/jpeg', 0.86);
}
