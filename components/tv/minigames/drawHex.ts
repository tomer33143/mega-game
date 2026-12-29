import type { HexShape, PublicHexPlayer, PublicHexWorld } from '@/lib/protocol';
import { HEX_CRACK_TICKS, HEX_PUSH, HEX_SIZE } from '@/lib/economy/config';
import { footing } from '@/lib/games/hexfall/engine';
import { HEX_WIDTH, hexFloor } from '@/lib/games/hexfall/tiles';
import type { DrawCtx } from './MiniStage';
import { drawFigure } from './figure';
import { Bits, Seen, Shake, canvasOf, disc, shade, stampGlow, uiFont } from './fx2d';

/**
 * Stage 22, "הרצפה בורחת": a floor of six-sided stone tiles high over the clouds at sunset.
 * Every tile is a stack of up to three slabs, a colour for each (blue-green on top, yellow,
 * and a bright red with a white rim for the last one), so how much is left is seen by colour
 * and by height. A tile that is gone leaves a black pit, never the colours of the sky. The
 * tiles are drawn once per size as sprites; rows go from the back to the front, with the
 * players standing between them.
 */

const TILT = 0.64;
/** Thickness of one slab, in the engine's units. */
const SLAB = 0.52;
/** Drawing units of the figure in one engine unit. */
const FIG = 1 / 21.5;
/** From the lowest slab up. */
export const LAYER_COLOR = ['#ff4a30', '#ffc933', '#2fbfb4'] as const;
const STAGES = 4;

const bits = new Bits();
const shake = new Shake();
const falls = new Seen(1500);
const hits = new Seen();
let last: { round: number; layers: number[] } | null = null;
const height = new Map<string, number>();
let drawnAt = 0;
let shards: Array<{
  x: number;
  y: number;
  z: number;
  a: number;
  vx: number;
  vy: number;
  spin: number;
  born: number;
  color: string;
}> = [];

export function resetHexFx() {
  bits.clear();
  falls.reset();
  hits.reset();
  last = null;
  height.clear();
  shards = [];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const corner = (i: number, r: number): [number, number] => {
  const a = Math.PI / 6 + (i * Math.PI) / 3;
  return [Math.cos(a) * r, Math.sin(a) * r * TILT];
};
function hexPath(g: CanvasRenderingContext2D, r: number, y = 0) {
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const [x, cy] = corner(i, r);
    g.lineTo(x, cy + y);
  }
  g.closePath();
}

interface Sprites {
  key: string;
  /** By layers (1..3) and crack stage (0..STAGES). */
  of: HTMLCanvasElement[][];
  /** Where the middle of the tile's foot is in the picture, in units. */
  ax: number;
  ay: number;
}
let sprites: Sprites | null = null;

function tilePicture(px: number, layers: number, stage: number): HTMLCanvasElement {
  const w = HEX_WIDTH + 0.4;
  const h = HEX_SIZE * 2 * TILT + SLAB * 3 + 1;
  const [c, g] = canvasOf(w * px, h * px);
  g.scale(px, px);
  g.translate(w / 2, HEX_SIZE * TILT + SLAB * 3 + 0.2);
  const R = HEX_SIZE * 0.965;
  g.lineJoin = 'round';
  for (let l = 0; l < layers; l++) {
    const y0 = -l * SLAB;
    const y1 = y0 - SLAB + 0.05;
    const color = LAYER_COLOR[l];
    // The two sides that face us: lit on the left, dark on the right.
    for (const [a, b, light] of [
      [2, 1, -0.16],
      [1, 0, -0.44],
    ] as const) {
      const [xa, ya] = corner(a, R);
      const [xb, yb] = corner(b, R);
      const side = g.createLinearGradient(0, y1, 0, y0 + ya);
      side.addColorStop(0, shade(color, light + 0.12));
      side.addColorStop(1, shade(color, light - 0.18));
      g.fillStyle = side;
      g.beginPath();
      g.moveTo(xa, ya + y1);
      g.lineTo(xb, yb + y1);
      g.lineTo(xb, yb + y0);
      g.lineTo(xa, ya + y0);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = 'rgba(30,8,50,0.5)';
    g.lineWidth = 0.05;
    g.beginPath();
    for (const i of [2, 1, 0]) {
      const [x, y] = corner(i, R);
      g.lineTo(x, y + y0);
    }
    g.stroke();
  }
  const top = -layers * SLAB + 0.05;
  const color = LAYER_COLOR[layers - 1];
  const face = g.createLinearGradient(-R, top - R * TILT, R, top + R * TILT);
  face.addColorStop(0, shade(color, 0.34));
  face.addColorStop(0.5, color);
  face.addColorStop(1, shade(color, -0.2));
  g.fillStyle = face;
  hexPath(g, R, top);
  g.fill();
  // A bevel, and a smaller plate inside it.
  g.strokeStyle = shade(color, 0.55);
  g.lineWidth = 0.07;
  g.beginPath();
  for (const i of [2, 3, 4, 5]) {
    const [x, y] = corner(i, R * 0.97);
    g.lineTo(x, y + top);
  }
  g.stroke();
  g.fillStyle = shade(color, -0.1);
  hexPath(g, R * 0.78, top + 0.03);
  g.fill();
  const plate = g.createLinearGradient(0, top - R * TILT, 0, top + R * TILT);
  plate.addColorStop(0, shade(color, 0.1));
  plate.addColorStop(1, shade(color, 0.3));
  g.fillStyle = plate;
  hexPath(g, R * 0.75, top);
  g.fill();
  if (layers === 1) {
    // The last one: a white rim all round, nothing else on the floor has it.
    g.strokeStyle = '#ffffff';
    g.lineWidth = 0.17;
    hexPath(g, R * 0.9, top);
    g.stroke();
  }
  // One dot for every layer left.
  g.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < layers; i++) disc(g, (i - (layers - 1) / 2) * 0.42, top, 0.12, 0.12 * TILT);
  if (stage > 0) {
    // Cracks grow from the middle to the rim.
    let seed = 7 + layers * 13;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const far = [0, 0.42, 0.68, 0.94, 0.98][stage];
    for (const [dx, col, lw] of [
      [0.05, 'rgba(255,255,255,0.55)', 0.05],
      [0, 'rgba(48,8,40,0.85)', 0.05 + stage * 0.022],
    ] as const) {
      seed = 7 + layers * 13;
      g.strokeStyle = col;
      g.lineWidth = lw;
      for (let i = 0; i < 6; i++) {
        let a = (i / 6) * Math.PI * 2 + rnd() * 0.6;
        g.beginPath();
        g.moveTo(dx, top + dx);
        for (let n = 1; n <= 4; n++) {
          a += (rnd() - 0.5) * 0.5;
          const r = (n / 4) * far * R * 0.92;
          g.lineTo(Math.cos(a) * r + dx, Math.sin(a) * r * TILT + top + dx);
        }
        g.stroke();
      }
    }
    if (stage >= 3) {
      g.fillStyle = `rgba(255,255,255,${stage === 4 ? 0.42 : 0.16})`;
      hexPath(g, R, top);
      g.fill();
    }
  }
  return c;
}

function spritesOf(px: number): Sprites {
  const key = px.toFixed(2);
  if (sprites?.key === key) return sprites;
  sprites = {
    key,
    of: [1, 2, 3].map((l) =>
      Array.from({ length: STAGES + 1 }, (_, stage) => tilePicture(px, l, stage)),
    ),
    ax: (HEX_WIDTH + 0.4) / 2,
    ay: HEX_SIZE * TILT + SLAB * 3 + 0.2,
  };
  return sprites;
}

/** The pit a broken tile leaves: black, deep, with a thin cold edge at the back. */
function pitPicture(px: number): HTMLCanvasElement {
  const [c, g] = canvasOf((HEX_WIDTH + 0.4) * px, (HEX_SIZE * 2 * TILT + 0.4) * px);
  g.scale(px, px);
  g.translate((HEX_WIDTH + 0.4) / 2, HEX_SIZE * TILT + 0.2);
  const deep = g.createLinearGradient(0, -HEX_SIZE * TILT, 0, HEX_SIZE * TILT);
  deep.addColorStop(0, '#1d1a52');
  deep.addColorStop(0.35, '#0a0826');
  deep.addColorStop(1, '#04030f');
  g.fillStyle = deep;
  hexPath(g, HEX_SIZE * 1.01);
  g.fill();
  g.strokeStyle = 'rgba(120,140,255,0.35)';
  g.lineWidth = 0.06;
  hexPath(g, HEX_SIZE * 0.95);
  g.stroke();
  return c;
}
let pit: { key: string; canvas: HTMLCanvasElement } | null = null;

let back: { key: string; canvas: HTMLCanvasElement } | null = null;
let cloud: HTMLCanvasElement | null = null;

function cloudOf(): HTMLCanvasElement {
  if (cloud) return cloud;
  const [c, g] = canvasOf(420, 180);
  for (const [x, y, r] of [
    [90, 110, 48],
    [150, 82, 62],
    [225, 74, 70],
    [295, 96, 56],
    [345, 116, 40],
    [200, 118, 60],
  ]) {
    const p = g.createRadialGradient(x - r * 0.25, y - r * 0.4, r * 0.1, x, y, r);
    p.addColorStop(0, 'rgba(255,236,226,0.95)');
    p.addColorStop(0.6, 'rgba(246,176,190,0.7)');
    p.addColorStop(1, 'rgba(180,96,170,0)');
    g.fillStyle = p;
    disc(g, x, y, r);
  }
  cloud = c;
  return c;
}

/** The sky at sunset, seen from far above: the sun, far islands, balloons, a sea of clouds. */
function backOf(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (back?.key === key) return back.canvas;
  const [c, g] = canvasOf(w, h);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#2b1a6b');
  sky.addColorStop(0.24, '#6a3fa8');
  sky.addColorStop(0.42, '#a877c8');
  sky.addColorStop(0.62, '#5a55b8');
  sky.addColorStop(1, '#1d1a5c');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    g.globalAlpha = 0.25 + rnd() * 0.6;
    g.fillStyle = '#fff';
    disc(g, rnd() * w, rnd() * h * 0.24, 0.6 + rnd() * 1.3);
  }
  g.globalAlpha = 1;
  stampGlow(g, '#ffcf7a', w * 0.8, h * 0.3, h * 0.5, 0.9);
  g.fillStyle = '#fff1c4';
  disc(g, w * 0.8, h * 0.3, h * 0.055);
  // Far floating islands.
  for (const [x, y, r] of [
    [0.09, 0.34, 0.075],
    [0.93, 0.52, 0.06],
    [0.2, 0.14, 0.035],
  ]) {
    const X = x * w;
    const Y = y * h;
    const R = r * h * 1.6;
    g.fillStyle = '#4b2a78';
    g.beginPath();
    g.moveTo(X - R, Y);
    g.quadraticCurveTo(X - R * 0.4, Y + R * 0.5, X - R * 0.1, Y + R * 0.95);
    g.quadraticCurveTo(X + R * 0.5, Y + R * 0.45, X + R, Y);
    g.fill();
    g.fillStyle = '#8b57ab';
    disc(g, X, Y, R, R * 0.2);
    g.fillStyle = '#6a3f95';
    for (const k of [-0.5, -0.1, 0.35]) {
      g.beginPath();
      g.moveTo(X + (k - 0.13) * R, Y);
      g.lineTo(X + k * R, Y - R * 0.42);
      g.lineTo(X + (k + 0.13) * R, Y);
      g.fill();
    }
  }
  // Balloons.
  for (const [x, y, r, col] of [
    [0.055, 0.66, 0.05, '#ffb84d'],
    [0.945, 0.16, 0.036, '#5ad1ff'],
    [0.31, 0.07, 0.022, '#ff7ab0'],
  ] as const) {
    const X = x * w;
    const Y = y * h;
    const R = r * h;
    const b = g.createRadialGradient(X - R * 0.4, Y - R * 0.5, 1, X, Y, R * 1.1);
    b.addColorStop(0, shade(col, 0.6));
    b.addColorStop(0.6, col);
    b.addColorStop(1, shade(col, -0.45));
    g.fillStyle = b;
    g.beginPath();
    g.moveTo(X - R * 0.22, Y + R * 1.3);
    g.bezierCurveTo(X - R * 1.5, Y + R * 0.2, X - R, Y - R, X, Y - R);
    g.bezierCurveTo(X + R, Y - R, X + R * 1.5, Y + R * 0.2, X + R * 0.22, Y + R * 1.3);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = R * 0.07;
    g.beginPath();
    g.ellipse(X, Y + R * 0.1, R * 0.45, R * 1.08, 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#6b3b20';
    g.fillRect(X - R * 0.2, Y + R * 1.55, R * 0.4, R * 0.3);
  }
  const puff = cloudOf();
  for (let i = 0; i < 26; i++) {
    const s = 0.8 + rnd() * 1.5;
    g.globalAlpha = 0.18 + rnd() * 0.3;
    g.drawImage(
      puff,
      rnd() * w - 210 * s,
      h * (0.72 + rnd() * 0.34) - 90 * s,
      420 * s,
      180 * s * 0.8,
    );
  }
  g.globalAlpha = 1;
  back = { key, canvas: c };
  return c;
}

const SHAPE_NAME: Record<HexShape, string> = {
  full: 'הכיכר',
  ring: 'הטבעת',
  flower: 'הפרח',
  islands: 'האיים',
};
export const shapeName = (s: HexShape) => SHAPE_NAME[s];

export function drawHex(c: DrawCtx<PublicHexWorld>) {
  const { g, w, h, cur, now, t, colorOf, nameOf } = c;
  const prev = c.prev && c.prev.round === cur.round ? c.prev : null;
  const dt = Math.min(0.1, Math.max(0, (now - drawnAt) / 1000));
  drawnAt = now;
  g.drawImage(backOf(w, h), 0, 0, w, h);

  const floor = hexFloor(cur.shape, cur.rings);
  // The whole floor always fits, with room for a jump above and a fall below.
  const wide = HEX_WIDTH * (cur.rings * 2 + 1) + 2;
  const deep = 3 * HEX_SIZE * cur.rings * TILT + HEX_SIZE * 2 * TILT;
  const s = Math.min(w / wide, h / (deep + 7.2));
  const [sx, sy] = shake.offset(now);
  const ox = w / 2 + sx;
  const oy = h / 2 + s * 1.3 + sy;
  const at = (x: number, y: number, z: number): [number, number] => [
    ox + x * s,
    oy + (y * TILT - z) * s,
  ];

  // Clouds drifting under the floor.
  const puff = cloudOf();
  for (let i = 0; i < 6; i++) {
    const k = (now / (52000 + i * 9000) + i * 0.37) % 1;
    g.globalAlpha = 0.4;
    g.drawImage(puff, k * (w + 700) - 600, h * (0.3 + ((i * 0.23) % 0.6)), 560, 190);
  }
  g.globalAlpha = 1;

  // What broke since the last frame.
  if (last && last.round === cur.round) {
    let broke = 0;
    cur.layers.forEach((l, i) => {
      if (l >= last!.layers[i]) return;
      broke += 1;
      const tile = floor.tiles[i];
      const color = LAYER_COLOR[Math.max(0, last!.layers[i] - 1)];
      if (shards.length < 260)
        for (let k = 0; k < 6; k++) {
          const a = Math.PI / 3 + (k * Math.PI) / 3;
          shards.push({
            x: tile.x + Math.cos(a) * HEX_SIZE * 0.5,
            y: tile.y + Math.sin(a) * HEX_SIZE * 0.5,
            z: l * SLAB,
            a,
            vx: Math.cos(a) * (0.6 + Math.random()),
            vy: Math.sin(a) * (0.6 + Math.random()),
            spin: (Math.random() - 0.5) * 7,
            born: now,
            color,
          });
        }
      const [px, py] = at(tile.x, tile.y, l * SLAB);
      bits.burst(now, px, py, l === 0 ? 7 : 4, [shade(color, 0.4), color], {
        speed: s * 2.4,
        up: s * 5,
        life: 520,
        size: s * 0.13,
      });
    });
    if (broke > 2) shake.hit(1.6, now);
  }
  last = { round: cur.round, layers: cur.layers };
  shards = shards.filter((p) => now - p.born < 900);

  hits.each(cur.hits, now, (e) => {
    const [px, py] = at(e.x, e.y, 3);
    bits.burst(now, px, py, 9, ['#ffffff', '#ffe58a'], {
      speed: s * 6,
      up: s * 3,
      life: 320,
      size: s * 0.12,
    });
  });
  falls.each(cur.events, now, (e) => {
    const col = colorOf(e.victim);
    const [px, py] = at(e.x, e.y, 0);
    bits.burst(now, px, py, 26, [col, '#ffffff', shade(col, 0.4)], {
      speed: s * 5,
      up: s * 13,
      life: 950,
      size: s * 0.2,
    });
    shake.hit(5, now);
  });

  // --- the players, between the last two steps ------------------------------------------------
  const men = cur.players
    .filter((p) => p.inRound && (p.alive || (p.outAt !== null && now - p.outAt < 1300)))
    .map((p) => {
      const b = prev?.players.find((q) => q.id === p.id);
      const x = b ? lerp(b.x, p.x, t) : p.x;
      const y = b ? lerp(b.y, p.y, t) : p.y;
      const z = b ? lerp(b.z, p.z, t) : p.z;
      const under = footing(floor, cur.layers, x, y);
      let top = height.get(p.id) ?? (under >= 0 ? cur.layers[under] * SLAB : 0);
      if (under >= 0) {
        // Down a slab with a drop; up one in a blink.
        const want = cur.layers[under] * SLAB;
        top += (want - top) * Math.min(1, dt * (want < top ? 13 : 26));
      }
      height.set(p.id, top);
      return { p, x, y, z, top, under };
    })
    .sort((a, b) => a.y - b.y);

  const pics = spritesOf(s * Math.min(2, g.getTransform().a || 1));
  const live = cur.moment === 'fight';
  let next = 0;
  let next2 = 0;
  const flying = [...shards].sort((a, b) => a.y - b.y);
  const drawShards = (until: number) => {
    while (next2 < flying.length && flying[next2].y < until) {
      const p = flying[next2++];
      const k = (now - p.born) / 1000;
      const [px, py] = at(p.x + p.vx * k, p.y + p.vy * k, p.z + 1.4 * k - 11 * k * k);
      g.save();
      g.globalAlpha = Math.max(0, 1 - k / 0.9);
      g.translate(px, py);
      g.rotate(p.spin * k);
      g.scale(1, Math.max(0.25, Math.abs(Math.cos(k * 6 + p.a))));
      g.fillStyle = shade(p.color, -0.35);
      const r = s * HEX_SIZE * 0.42;
      g.beginPath();
      g.moveTo(-r, r * 0.5);
      g.lineTo(r, r * 0.5);
      g.lineTo(0, -r * 0.6);
      g.closePath();
      g.fill();
      g.translate(0, -s * 0.16);
      g.fillStyle = shade(p.color, 0.18);
      g.fill();
      g.restore();
    }
  };
  const drawMen = (until: number) => {
    while (next < men.length && men[next].y < until) drawMan(men[next++]);
  };

  function drawMan({ p, x, y, z, top }: (typeof men)[number]) {
    const color = colorOf(p.id);
    const fallen = !p.alive && p.outAt !== null ? (now - p.outAt) / 1000 : 0;
    if (!fallen) {
      const [fx, fy] = at(x, y, top);
      g.fillStyle = `rgba(30,5,50,${z > 0.2 ? 0.28 : 0.42})`;
      disc(g, fx, fy, s * (0.95 - z * 0.12), s * (0.95 - z * 0.12) * TILT * 0.8);
      g.strokeStyle = color;
      g.lineWidth = s * 0.13;
      g.beginPath();
      g.ellipse(fx, fy, s * 1.08, s * 1.08 * TILT, 0, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = color;
      const c0 = Math.cos(p.dir);
      const s0 = Math.sin(p.dir);
      g.beginPath();
      g.moveTo(fx + c0 * s * 1.72, fy + s0 * s * 1.72 * TILT);
      g.lineTo(fx + (c0 * 1.2 - s0 * 0.34) * s, fy + (s0 * 1.2 + c0 * 0.34) * s * TILT);
      g.lineTo(fx + (c0 * 1.2 + s0 * 0.34) * s, fy + (s0 * 1.2 - c0 * 0.34) * s * TILT);
      g.fill();
    }
    const [px, py] = at(x, y, top + z - fallen * fallen * 13);
    g.save();
    g.translate(px, py);
    const k = s * FIG * (fallen ? Math.max(0.2, 1 - fallen * 0.55) : 1);
    g.scale(k, k);
    if (fallen) {
      g.globalAlpha = Math.max(0, 1.2 - fallen);
      g.translate(0, -35);
      g.rotate(fallen * 5 * (p.seat % 2 ? 1 : -1));
      g.translate(0, 35);
    }
    // A landing squashes, a take-off stretches.
    if (z > 0.1) g.scale(0.95, 1.06);
    drawFigure(g, {
      dir: p.dir,
      now,
      seat: p.seat,
      speed: live && !fallen ? Math.hypot(p.vx, p.vy) / 6.6 : 0,
      shirt: color,
      band: '#ffffff',
      hair: shade(color, -0.55),
      pose: poseOf(p, cur, !!fallen),
      k: p.push > 0 ? Math.sin((Math.min(p.push, HEX_PUSH.ticks) / HEX_PUSH.ticks) * Math.PI) : 1,
      air: z > 0.12 || !!fallen,
      asleep: p.asleep,
    });
    g.restore();
    if (p.push > 0 && p.push < 6) {
      g.strokeStyle = 'rgba(255,255,255,0.75)';
      g.lineWidth = s * 0.12;
      for (const r of [1.9, 2.4]) {
        g.beginPath();
        g.arc(px, py - s * 1.6, s * r, p.dir - 0.5, p.dir + 0.5);
        g.stroke();
      }
    }
  }

  const pitKey = pics.key;
  if (pit?.key !== pitKey) pit = { key: pitKey, canvas: pitPicture(Number(pitKey)) };
  floor.tiles.forEach((tile, i) => {
    if (cur.layers[i] > 0) return;
    const [px, py] = at(tile.x, tile.y, 0);
    g.drawImage(
      pit!.canvas,
      px - ((HEX_WIDTH + 0.4) / 2) * s,
      py - (HEX_SIZE * TILT + 0.2) * s,
      (HEX_WIDTH + 0.4) * s,
      (HEX_SIZE * 2 * TILT + 0.4) * s,
    );
  });

  floor.tiles.forEach((tile, i) => {
    const l = cur.layers[i];
    // Everything that stands behind this row first.
    if (i === 0 || tile.r !== floor.tiles[i - 1].r) {
      const edge = tile.y - HEX_SIZE * 0.75;
      drawShards(edge);
      drawMen(edge);
    }
    if (l <= 0) return;
    const crack = cur.crack[i];
    let dx = 0;
    let dy = 0;
    let stage = 0;
    if (crack > 0) {
      const k = 1 - (crack - (cur.moment === 'fight' ? (now - c.curAt) / 33 : 0)) / HEX_CRACK_TICKS;
      stage = Math.min(STAGES - 1, 1 + Math.floor(Math.max(0, k) * 3));
      if (k > 0.72 && Math.floor(now / 70) % 2) stage = STAGES;
      const amp = k * k * s * 0.09;
      dx = Math.sin(now / 19 + i) * amp;
      dy = Math.max(0, k) * s * 0.12 + Math.cos(now / 23 + i) * amp * 0.6;
    } else {
      // The floor breathes a little, like something that floats.
      dy = Math.sin(now / 1300 + tile.x * 0.25 + tile.y * 0.16) * s * 0.06;
    }
    const pic = pics.of[l - 1][stage];
    const [px, py] = at(tile.x, tile.y, 0);
    const u = s;
    g.drawImage(
      pic,
      px - pics.ax * u + dx,
      py - pics.ay * u + dy,
      (HEX_WIDTH + 0.4) * u,
      (HEX_SIZE * 2 * TILT + SLAB * 3 + 1) * u,
    );
  });
  drawShards(Infinity);
  drawMen(Infinity);
  bits.draw(g, now);

  // Names last, over everything, a readable size on any TV.
  const size = Math.max(17, s * 0.78);
  g.font = `800 ${size}px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  g.lineJoin = 'round';
  for (const { p, x, y, z, top } of men) {
    if (!p.alive) continue;
    const [px, py] = at(x, y, top + z + 3.9);
    const label = `${p.asleep ? '💤 ' : ''}${nameOf(p.id)}`;
    g.lineWidth = size * 0.3;
    g.strokeStyle = 'rgba(32,8,56,0.9)';
    g.strokeText(label, px, py);
    g.fillStyle = '#fff';
    g.fillText(label, px, py);
  }
}

function poseOf(p: PublicHexPlayer, w: PublicHexWorld, fallen: boolean) {
  if (fallen) return 'wide' as const;
  if (p.push > 0) return 'push' as const;
  if (w.moment === 'table' || w.moment === 'done') return 'cheer' as const;
  if (p.z > 0.12 || p.slide) return 'wide' as const;
  if (p.wobble && Math.hypot(p.vx, p.vy) < 1.5) return 'wide' as const;
  return 'run' as const;
}
