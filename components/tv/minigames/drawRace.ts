import type { PublicRaceCar, PublicRaceWorld } from '@/lib/protocol';
import {
  RACE_BOLT_SECONDS,
  RACE_BOOST,
  RACE_PREDICT_MAX_MS,
  RACE_VERGE,
} from '@/lib/economy/config';
import { seededRng } from '@/lib/random';
import { controlsOf, predict } from '@/lib/games/race/engine';
import { isBotId } from '@/lib/evening/games';
import { liveInput } from '@/lib/minigames/core';
import { getTrack, onRoad, pointAt, type Track } from '@/lib/games/race/track';
import type { RaceTheme } from '@/lib/games/race/tracks';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';
import { drawNameTags } from './names';

/**
 * Stage 17, "מרוץ מכוניות": the whole track on one fixed picture, seen from above at a
 * slight angle (`TILT`), so nobody ever drives off the screen. The ground, the asphalt, the
 * curbs and the scenery are painted once per track and size; only cars, bolts, tyre marks
 * and dust are drawn every frame. A car is a stack of slices, which gives it height from
 * every direction. Positions and directions are the engine's, moved on from its last step to
 * this very moment with the newest input (`predict`), so there is no delay to feel.
 */

const TILT = 0.88;
/** Cars are drawn a little bigger than they bump, to be seen from the sofa. */
const CAR = 1.45;

const bits = new Bits();
const shake = new Shake();
const seenHits = new Seen();
let dustAt = new Map<string, number>();
let marks: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; key: string } | null = null;
let fadeAt = 0;
let paperAt = 0;
let raceKey = '';
let boltWas: number[] = [];
let chargesWas = new Map<string, number>();
let taken: Array<{ id: string; at: number; text: string }> = [];

export function resetRaceFx() {
  bits.clear();
  seenHits.reset();
  dustAt = new Map();
  marks = null;
  scene = null;
  raceKey = '';
  boltWas = [];
  taken = [];
}

interface Look {
  ground: [string, string];
  speck: string[];
  road: string;
  edge: string;
  curb: string;
  dust: string;
  dark: boolean;
}
const LOOK: Record<RaceTheme, Look> = {
  city: {
    ground: ['#7cc25e', '#4f9a45'],
    speck: ['#8fd170', '#4a9140'],
    road: '#585c6e',
    edge: '#f4f5fb',
    curb: '#e8303f',
    dust: '#cbbf8c',
    dark: false,
  },
  desert: {
    ground: ['#eebf77', '#d4934a'],
    speck: ['#f6d08e', '#c98540'],
    road: '#6b5f63',
    edge: '#fff3d9',
    curb: '#d9481c',
    dust: '#f2d59c',
    dark: false,
  },
  forest: {
    ground: ['#4f9d58', '#2c6e3f'],
    speck: ['#62b266', '#276438'],
    road: '#50525e',
    edge: '#eef5e8',
    curb: '#f08a1d',
    dust: '#a98d5f',
    dark: false,
  },
  night: {
    ground: ['#25306b', '#141a42'],
    speck: ['#304083', '#11163a'],
    road: '#33364f',
    edge: '#7ae7ff',
    curb: '#ff3fa4',
    dust: '#8a93c9',
    dark: true,
  },
};

interface Scene {
  key: string;
  track: Track;
  ground: HTMLCanvasElement;
  /** Pixels per unit, and where the world's (0,0) is. */
  k: number;
  ox: number;
  oy: number;
}
let scene: Scene | null = null;

function sceneOf(id: string, w: number, h: number): Scene {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${id}|${w}|${h}|${dpr}`;
  if (scene?.key === key) return scene;
  const track = getTrack(id);
  const b = track.box;
  const k = Math.min(w / b.w, h / (b.h * TILT));
  const ox = (w - b.w * k) / 2 - b.x * k;
  const oy = (h - b.h * k * TILT) / 2 - b.y * k * TILT;
  const [ground, g] = canvasOf(w * dpr, h * dpr);
  g.scale(dpr, dpr);
  scene = { key, track, ground, k, ox, oy };
  paint(g, scene, w, h);
  return scene;
}

function paint(g: CanvasRenderingContext2D, s: Scene, w: number, h: number) {
  const { track, k, ox, oy } = s;
  const def = track.def;
  const look = LOOK[def.theme];
  const rnd = seededRng([...def.id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) >>> 0);
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, look.ground[0]);
  base.addColorStop(1, look.ground[1]);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  // Soft patches, then specks.
  for (let i = 0; i < 46; i++) {
    g.globalAlpha = 0.16;
    g.fillStyle = look.speck[i % 2];
    disc(g, rnd() * w, rnd() * h, k * (1.5 + rnd() * 3.5), k * (0.7 + rnd() * 1.6));
  }
  g.globalAlpha = 0.5;
  for (let i = 0; i < 900; i++) {
    g.fillStyle = look.speck[i % 2];
    g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 1.5);
  }
  g.globalAlpha = 1;

  // --- the road, in track units ---
  const line = (dy = 0) => {
    g.beginPath();
    track.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y + dy) : g.moveTo(p.x, p.y + dy)));
    g.closePath();
  };
  g.save();
  g.translate(ox, oy);
  g.scale(k, k * TILT);
  g.lineJoin = 'round';
  // A bank: the road stands a little over the ground.
  g.strokeStyle = 'rgba(0,0,0,0.28)';
  g.lineWidth = def.width + 1.1;
  line(0.42);
  g.stroke();
  g.strokeStyle = shade(look.ground[1], -0.45);
  g.lineWidth = def.width + 0.6;
  line(0.2);
  g.stroke();
  g.strokeStyle = look.edge;
  g.lineWidth = def.width + 0.5;
  line();
  g.stroke();
  // Curbs: in the bends, on both sides.
  const n = track.pts.length;
  const bendAt = (i: number) => {
    const a = track.tan[(i - 5 + n) % n];
    const b = track.tan[(i + 5) % n];
    return Math.acos(Math.min(1, a.x * b.x + a.y * b.y));
  };
  for (let i = 0; i < n; i++) {
    if (bendAt(i) < 0.34 || Math.floor(i / 2) % 2) continue;
    const p = track.pts[i];
    const q = track.pts[(i + 1) % n];
    const t = track.tan[i];
    const u = track.tan[(i + 1) % n];
    g.fillStyle = look.curb;
    for (const side of [-1, 1]) {
      const r0 = (def.width / 2 - 0.12) * side;
      const r1 = (def.width / 2 + 0.27) * side;
      g.beginPath();
      g.moveTo(p.x - t.y * r0, p.y + t.x * r0);
      g.lineTo(q.x - u.y * r0, q.y + u.x * r0);
      g.lineTo(q.x - u.y * r1, q.y + u.x * r1);
      g.lineTo(p.x - t.y * r1, p.y + t.x * r1);
      g.fill();
    }
  }
  g.strokeStyle = look.road;
  g.lineWidth = def.width - 0.12;
  line();
  g.stroke();
  // Lighter in the middle, where everyone drives; grain on top.
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = def.width * 0.62;
  g.stroke();
  g.lineWidth = def.width * 0.3;
  g.stroke();
  for (let i = 0; i < 1500; i++) {
    const j = Math.floor(rnd() * n);
    const lat = (rnd() - 0.5) * (def.width - 0.4);
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.13)';
    g.fillRect(
      track.pts[j].x - track.tan[j].y * lat,
      track.pts[j].y + track.tan[j].x * lat,
      0.09,
      0.09,
    );
  }
  g.strokeStyle = look.dark ? 'rgba(122,231,255,0.5)' : 'rgba(255,255,255,0.42)';
  g.lineWidth = 0.12;
  g.setLineDash([0.9, 1.1]);
  line();
  g.stroke();
  g.setLineDash([]);
  // Arrows on the road: which way the race goes.
  for (let a = 0.14; a < 1; a += 0.2) {
    const i = Math.floor(a * n);
    g.save();
    g.translate(track.pts[i].x, track.pts[i].y);
    g.rotate(Math.atan2(track.tan[i].y, track.tan[i].x));
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    g.lineWidth = 0.26;
    for (const d of [-0.7, 0.1]) {
      g.beginPath();
      g.moveTo(d, -0.75);
      g.lineTo(d + 0.75, 0);
      g.lineTo(d, 0.75);
      g.stroke();
    }
    g.restore();
  }
  // The finish line: three rows of squares across the road.
  g.save();
  g.translate(track.pts[0].x, track.pts[0].y);
  g.rotate(Math.atan2(track.tan[0].y, track.tan[0].x));
  const cell = def.width / 10;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 10; c++) {
      g.fillStyle = (r + c) % 2 ? '#15161f' : '#ffffff';
      g.fillRect((r - 1.5) * cell, -def.width / 2 + c * cell, cell, cell);
    }
  g.restore();
  g.restore();

  walls(g, s);
  scenery(g, s, w, h, rnd);

  // Everything far from the middle is a little darker.
  const v = g.createRadialGradient(w / 2, h / 2, h * 0.45, w / 2, h / 2, w * 0.68);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, look.dark ? 'rgba(4,2,26,0.6)' : 'rgba(30,14,40,0.32)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}

type Rnd = () => number;
interface Prop {
  /** Room on the ground (units), height above it, how to draw it. */
  r: number;
  tall: number;
  draw: (g: CanvasRenderingContext2D, k: number, rnd: Rnd) => void;
}

/** A box standing on the ground: a lit roof, a front with windows. */
function house(g: CanvasRenderingContext2D, k: number, rnd: Rnd, night: boolean, tall: number) {
  const w = k * 2.3;
  const d = k * 1.5;
  const z = k * tall;
  const walls = night
    ? ['#3a3f86', '#51347f', '#2d4a80']
    : ['#e9a26b', '#d77f7f', '#7fa9d7', '#e3cf86'];
  const wall = walls[Math.floor(rnd() * walls.length)];
  g.fillStyle = shade(wall, -0.3);
  roundRect(g, -w / 2, d / 2 - z, w, z, 3);
  g.fill();
  g.fillStyle = shade(wall, 0.18);
  roundRect(g, -w / 2, -d / 2 - z, w, d, 3);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.4)';
  g.lineWidth = 1.5;
  g.stroke();
  const rows = Math.max(1, Math.round(tall / 0.75));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < 4; c++) {
      const on = rnd() < 0.6;
      g.fillStyle = night ? (on ? '#ffe28a' : '#1a1c44') : on ? '#eaf8ff' : '#7ea2b8';
      g.fillRect(
        -w / 2 + w * (0.1 + c * 0.22),
        d / 2 - z + z * ((r + 0.22) / rows),
        w * 0.13,
        (z / rows) * 0.5,
      );
    }
  g.fillStyle = shade(wall, -0.12);
  g.fillRect(-w * 0.2, -d / 2 - z + d * 0.3, w * 0.22, d * 0.34);
}

function props(theme: RaceTheme): Prop[] {
  const pine: Prop = {
    r: 0.85,
    tall: 2.1,
    draw(g, k, rnd) {
      const s = k * (0.85 + rnd() * 0.35);
      g.fillStyle = '#5b3a20';
      g.fillRect(-s * 0.1, -s * 0.4, s * 0.2, s * 0.45);
      const tone = ['#1f7a46', '#27884a', '#186c43'][Math.floor(rnd() * 3)];
      for (let i = 0; i < 3; i++) {
        const y = -s * (0.25 + i * 0.52);
        const r = s * (0.78 - i * 0.19);
        g.fillStyle = shade(tone, -0.25);
        g.beginPath();
        g.moveTo(-r, y);
        g.quadraticCurveTo(0, y + r * 0.45, r, y);
        g.lineTo(0, y - s * 0.85);
        g.fill();
        g.fillStyle = shade(tone, 0.12 + i * 0.05);
        g.beginPath();
        g.moveTo(-r, y);
        g.quadraticCurveTo(-r * 0.2, y + r * 0.38, r * 0.15, y + r * 0.2);
        g.lineTo(0, y - s * 0.85);
        g.fill();
      }
    },
  };
  const tree: Prop = {
    r: 0.8,
    tall: 1.7,
    draw(g, k, rnd) {
      const s = k * (0.7 + rnd() * 0.35);
      g.fillStyle = '#6b4526';
      g.fillRect(-s * 0.12, -s * 0.7, s * 0.24, s * 0.75);
      const tone = ['#3f9e4a', '#57ad4b', '#2f8c4b'][Math.floor(rnd() * 3)];
      g.fillStyle = shade(tone, -0.28);
      disc(g, 0, -s * 1.15, s * 0.85, s * 0.8);
      g.fillStyle = tone;
      disc(g, -s * 0.08, -s * 1.27, s * 0.76, s * 0.68);
      g.fillStyle = shade(tone, 0.28);
      disc(g, -s * 0.28, -s * 1.5, s * 0.36, s * 0.28);
    },
  };
  const rock: Prop = {
    r: 0.8,
    tall: 0.7,
    draw(g, k, rnd) {
      const s = k * (0.5 + rnd() * 0.5);
      const c = theme === 'desert' ? '#b56a3c' : '#8b8f9c';
      g.fillStyle = shade(c, -0.3);
      g.beginPath();
      g.moveTo(-s, 0);
      g.lineTo(-s * 0.7, -s * 0.75);
      g.lineTo(s * 0.2, -s);
      g.lineTo(s * 0.95, -s * 0.35);
      g.lineTo(s, 0);
      g.quadraticCurveTo(0, s * 0.35, -s, 0);
      g.fill();
      g.fillStyle = shade(c, 0.2);
      g.beginPath();
      g.moveTo(-s * 0.7, -s * 0.75);
      g.lineTo(s * 0.2, -s);
      g.lineTo(s * 0.35, -s * 0.5);
      g.lineTo(-s * 0.4, -s * 0.35);
      g.fill();
    },
  };
  const cactus: Prop = {
    r: 0.6,
    tall: 1.8,
    draw(g, k, rnd) {
      const s = k * (0.8 + rnd() * 0.4);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const arm = (color: string, dx: number, lw: number) => {
        g.strokeStyle = color;
        g.lineWidth = s * lw;
        g.beginPath();
        g.moveTo(dx, 0);
        g.lineTo(dx, -s * 1.7);
        g.moveTo(dx, -s * 0.6);
        g.lineTo(dx - s * 0.55, -s * 0.6);
        g.lineTo(dx - s * 0.55, -s * 1.15);
        g.moveTo(dx, -s * 0.85);
        g.lineTo(dx + s * 0.5, -s * 0.85);
        g.lineTo(dx + s * 0.5, -s * 1.35);
        g.stroke();
      };
      arm('#1f6b3c', 0, 0.36);
      arm('#3f9a56', -s * 0.03, 0.2);
      g.lineCap = 'butt';
    },
  };
  const city = (night: boolean, tall: number): Prop => ({
    r: 1.55,
    tall: tall + 0.4,
    draw: (g, k, rnd) => house(g, k, rnd, night, tall),
  });
  const lamp: Prop = {
    r: 0.5,
    tall: 1.8,
    draw(g, k) {
      g.fillStyle = '#6f76ad';
      g.fillRect(-k * 0.05, -k * 1.7, k * 0.1, k * 1.7);
      stampGlow(g, '#ffd98a', 0, -k * 1.7, k * 2, 0.8);
      stampGlow(g, '#ffd98a', 0, 0, k * 2.6, 0.35);
      g.fillStyle = '#fff6d8';
      disc(g, 0, -k * 1.75, k * 0.2);
    },
  };
  const tent: Prop = {
    r: 1.1,
    tall: 1.2,
    draw(g, k, rnd) {
      const c = ['#ff5a4d', '#4da3ff', '#ffcc33'][Math.floor(rnd() * 3)];
      for (let i = 0; i < 6; i++) {
        g.fillStyle = i % 2 ? '#fff' : c;
        g.beginPath();
        g.moveTo(0, -k * 1.25);
        g.lineTo(-k + (i * k) / 3, 0);
        g.lineTo(-k + ((i + 1) * k) / 3, 0);
        g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      g.moveTo(0, -k * 1.25);
      g.lineTo(k, 0);
      g.lineTo(k * 0.2, 0);
      g.fill();
    },
  };
  if (theme === 'forest') return [pine, pine, pine, tree, rock, tent];
  if (theme === 'desert') return [cactus, cactus, rock, rock, tent];
  if (theme === 'night')
    return [city(true, 1.7), city(true, 2.6), city(true, 1.1), lamp, tree, tree];
  return [city(false, 1.1), city(false, 1.9), tree, tree, tent];
}

/** Trees, houses and rocks where nobody drives, the same ones each time for a track. */
/** The barriers on both sides: concrete blocks, with a height and a shadow. */
function walls(g: CanvasRenderingContext2D, s: Scene) {
  const { track, k, ox, oy } = s;
  const look = LOOK[track.def.theme];
  g.save();
  g.lineJoin = 'round';
  const line = (fence: Array<{ x: number; y: number }>, up: number) => {
    g.beginPath();
    for (const p of fence) g.lineTo(ox + p.x * k, oy + p.y * k * TILT - up * k);
    g.closePath();
  };
  for (const fence of track.fences) {
    g.strokeStyle = 'rgba(0,0,0,0.3)';
    g.lineWidth = k * 0.34;
    line(fence, -0.16);
    g.stroke();
  }
  // Dark sides from the ground up, then the lit top.
  for (const fence of track.fences) {
    g.lineWidth = k * 0.26;
    g.strokeStyle = look.dark ? '#191a3a' : '#5b5f6e';
    for (const up of [0, 0.08, 0.16, 0.24]) {
      line(fence, up);
      g.stroke();
    }
    g.strokeStyle = look.dark ? '#c9d3ff' : '#f6f6fa';
    line(fence, 0.32);
    g.stroke();
    // Joints between the blocks: plain concrete, so nobody takes it for the striped curb.
    g.strokeStyle = look.dark ? '#3a3f78' : '#8b8f9e';
    g.setLineDash([k * 0.14, k * 1.2]);
    line(fence, 0.32);
    g.stroke();
    g.setLineDash([]);
  }
  g.restore();
}

function scenery(g: CanvasRenderingContext2D, s: Scene, w: number, h: number, rnd: Rnd) {
  const { track, k, ox, oy } = s;
  const kinds = props(track.def.theme);
  const put: Array<{ x: number; y: number; p: Prop }> = [];
  for (let i = 0; i < 900 && put.length < 62; i++) {
    const p = kinds[Math.floor(rnd() * kinds.length)];
    const x = (rnd() * w - ox) / k;
    const y = (rnd() * (h + k) - oy) / (k * TILT);
    // Not on the road, and not so tall that it hides the road behind it.
    let free = true;
    for (let up = 0; free && up <= p.tall; up += 0.6)
      if (onRoad(track, x, y - up, p.r + (up ? 0.35 : RACE_VERGE + 0.2))) free = false;
    if (!free || put.some((q) => Math.hypot(q.x - x, q.y - y) < (q.p.r + p.r) * 0.95)) continue;
    put.push({ x, y, p });
  }
  put.sort((a, b) => a.y - b.y);
  for (const { x, y, p } of put) {
    g.save();
    g.translate(ox + x * k, oy + y * k * TILT);
    g.fillStyle = 'rgba(0,0,0,0.26)';
    disc(g, k * p.r * 0.45, k * 0.06, k * p.r * 1.15, k * p.r * 0.5);
    p.draw(g, k, rnd);
    g.restore();
  }
}

// --- the moving things -----------------------------------------------------------------------

/** The outline of a car, nose to the right, one unit long. */
function hull(g: CanvasRenderingContext2D, l: number, w: number) {
  g.beginPath();
  g.moveTo(-l, -w);
  g.lineTo(l * 0.35, -w);
  g.quadraticCurveTo(l, -w * 0.8, l, 0);
  g.quadraticCurveTo(l, w * 0.8, l * 0.35, w);
  g.lineTo(-l, w);
  g.quadraticCurveTo(-l * 1.12, 0, -l, -w);
  g.closePath();
}

function drawCar(
  g: CanvasRenderingContext2D,
  c: PublicRaceCar,
  x: number,
  y: number,
  dir: number,
  k: number,
  color: string,
  now: number,
) {
  const s = k * CAR;
  const slice = (z: number, fn: () => void) => {
    g.save();
    g.translate(x, y - z * k);
    g.scale(1, TILT);
    g.rotate(dir);
    fn();
    g.restore();
  };
  g.globalAlpha = c.asleep ? 0.45 : 1;
  // Shadow.
  slice(0, () => {
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.translate(s * 0.05, s * 0.09);
    hull(g, s * 0.52, s * 0.3);
    g.fill();
  });
  // Boost: two flames behind.
  if (c.boost > 0) {
    slice(0.12, () => {
      const f = 0.8 + Math.sin(now / 26 + c.seat) * 0.25;
      for (const side of [-1, 1]) {
        g.fillStyle = '#39b7ff';
        g.beginPath();
        g.moveTo(-s * 0.5, side * s * 0.15 - s * 0.1);
        g.lineTo(-s * (0.62 + 0.75 * f), side * s * 0.15);
        g.lineTo(-s * 0.5, side * s * 0.15 + s * 0.1);
        g.fill();
        g.fillStyle = '#fff';
        g.beginPath();
        g.moveTo(-s * 0.5, side * s * 0.15 - s * 0.05);
        g.lineTo(-s * (0.55 + 0.35 * f), side * s * 0.15);
        g.lineTo(-s * 0.5, side * s * 0.15 + s * 0.05);
        g.fill();
      }
    });
    stampGlow(g, '#39b7ff', x - Math.cos(dir) * s * 0.7, y - Math.sin(dir) * s * 0.6, s, 0.8);
  }
  // Wheels; the front ones turn with the steering.
  slice(0.05, () => {
    g.fillStyle = '#14141c';
    for (const side of [-1, 1]) {
      g.fillRect(-s * 0.42, side * s * 0.29 - s * 0.075, s * 0.24, s * 0.15);
      g.save();
      g.translate(s * 0.25, side * s * 0.28);
      g.rotate(c.steer * 0.5);
      g.fillRect(-s * 0.11, -s * 0.07, s * 0.22, s * 0.14);
      g.restore();
    }
  });
  // The body: dark sides, then a lit top.
  for (let i = 0; i < 4; i++)
    slice(0.08 + i * 0.05, () => {
      g.fillStyle = shade(color, -0.45 + i * 0.05);
      hull(g, s * 0.5, s * 0.27);
      g.fill();
    });
  slice(0.28, () => {
    g.fillStyle = color;
    hull(g, s * 0.5, s * 0.27);
    g.fill();
    g.strokeStyle = shade(color, 0.6);
    g.lineWidth = Math.max(1, s * 0.03);
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(s * 0.2, -s * 0.045, s * 0.27, s * 0.09);
    g.fillRect(-s * 0.46, -s * 0.045, s * 0.14, s * 0.09);
    g.fillStyle = '#fff7c9';
    disc(g, s * 0.42, -s * 0.15, s * 0.05);
    disc(g, s * 0.42, s * 0.15, s * 0.05);
  });
  // The cabin and the spoiler.
  for (const z of [0.33, 0.38, 0.43])
    slice(z, () => {
      g.fillStyle = z > 0.4 ? shade(color, 0.2) : '#bfe9ff';
      roundRect(g, -s * 0.24, -s * 0.18, s * (z > 0.4 ? 0.28 : 0.38), s * 0.36, s * 0.08);
      g.fill();
    });
  if (c.brake)
    stampGlow(
      g,
      '#ff2030',
      x - Math.cos(dir) * s * 0.6,
      y - Math.sin(dir) * s * 0.52,
      s * 0.55,
      0.9,
    );
  slice(0.42, () => {
    g.fillStyle = c.brake ? '#ff3040' : shade(color, -0.3);
    g.fillRect(-s * 0.53, -s * 0.28, s * 0.11, s * 0.56);
  });
  g.globalAlpha = 1;
}

function drawBolt(g: CanvasRenderingContext2D, x: number, y: number, k: number, now: number) {
  const up = k * (0.35 + Math.sin(now / 260 + x) * 0.12);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  disc(g, x, y, k * 0.4, k * 0.2);
  stampGlow(g, '#ffd23f', x, y - up, k * 1.7, 0.75);
  g.save();
  g.translate(x, y - up);
  g.scale(k * 0.95, k * 0.95);
  g.beginPath();
  for (const [a, b] of [
    [0.12, -0.75],
    [-0.42, 0.1],
    [-0.06, 0.1],
    [-0.18, 0.75],
    [0.42, -0.16],
    [0.06, -0.16],
  ])
    g.lineTo(a, b);
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = '#6b3b00';
  g.lineWidth = 0.24;
  g.stroke();
  g.fillStyle = '#ffd92e';
  g.fill();
  g.strokeStyle = '#fffbe0';
  g.lineWidth = 0.06;
  g.stroke();
  g.restore();
}

export function drawRace({
  g,
  w,
  h,
  cur,
  curAt,
  live,
  now,
  colorOf,
  nameOf,
}: DrawCtx<PublicRaceWorld>) {
  const s = sceneOf(cur.track, w, h);
  const { k, ox, oy, track } = s;
  const look = LOOK[track.def.theme];
  const X = (x: number) => ox + x * k;
  const Y = (y: number) => oy + y * k * TILT;
  const key = `${cur.race}|${s.key}`;
  if (raceKey !== key) {
    raceKey = key;
    bits.clear();
    marks = null;
  }

  g.save();
  const [sx, sy] = shake.offset(now);
  g.translate(sx, sy);
  g.drawImage(s.ground, 0, 0, w, h);

  // --- tyre marks: their own layer, which fades slowly ---
  if (!marks || marks.key !== s.key) {
    const [c, m] = canvasOf(w, h);
    marks = { c, g: m, key: s.key };
  }
  if (now - fadeAt > 400) {
    fadeAt = now;
    marks.g.globalCompositeOperation = 'destination-out';
    marks.g.fillStyle = 'rgba(0,0,0,0.045)';
    marks.g.fillRect(0, 0, w, h);
    marks.g.globalCompositeOperation = 'source-over';
  }
  const moving = cur.moment === 'race' || cur.moment === 'table';
  const ahead = moving ? Math.max(0, Math.min(RACE_PREDICT_MAX_MS, now - curAt)) / 1000 : 0;
  const cars = cur.cars.map((car) => {
    const input = liveInput(live[car.id], now);
    const c = predict(car, input, track, ahead);
    if (moving && input) c.aim = controlsOf(input).aim;
    return { c, x: X(c.x), y: Y(c.y), dir: c.dir, color: colorOf(c.id) };
  });
  for (const { c, x, y, dir } of cars) {
    const hard = (Math.abs(c.steer) > 0.85 || c.brake) && c.speed > 5;
    if (!hard && !(c.grass && c.speed > 2)) continue;
    marks.g.fillStyle = c.grass ? shade(look.ground[1], -0.4) : '#14141b';
    marks.g.globalAlpha = 0.16;
    for (const side of [-1, 1]) {
      const bx = x - Math.cos(dir) * k * 0.5 - Math.sin(dir) * k * 0.35 * side;
      const by = y - (Math.sin(dir) * k * 0.5 - Math.cos(dir) * k * 0.35 * side) * TILT;
      disc(marks.g, bx, by, k * 0.11);
    }
    marks.g.globalAlpha = 1;
  }
  g.drawImage(marks.c, 0, 0, w, h);

  // --- bolts ---
  track.bolts.forEach((b, i) => {
    const wait = cur.bolts[i] ?? 0;
    const x = X(b.x);
    const y = Y(b.y);
    if (wait <= 0) drawBolt(g, x, y, k, now);
    else {
      g.strokeStyle = 'rgba(255,217,46,0.55)';
      g.lineWidth = 3;
      g.beginPath();
      const done = 1 - wait / RACE_BOLT_SECONDS;
      g.ellipse(x, y, k * 0.5, k * 0.5 * TILT, 0, -Math.PI / 2, -Math.PI / 2 + done * Math.PI * 2);
      g.stroke();
    }
  });

  // Taken: a word over whoever took it.
  cur.bolts.forEach((wait, i) => {
    const before = boltWas[i] ?? 0;
    if (wait > before && moving) {
      const b = track.bolts[i];
      const by = cars.reduce((m, e) =>
        Math.hypot(e.c.x - b.x, e.c.y - b.y) < Math.hypot(m.c.x - b.x, m.c.y - b.y) ? e : m,
      );
      const full = (chargesWas.get(by.c.id) ?? 0) >= RACE_BOOST.max;
      taken.push({ id: by.c.id, at: now, text: full ? 'מלא!' : '+⚡' });
      bits.burst(now, X(b.x), Y(b.y), 10, ['#ffd92e', '#fffbe0'], {
        speed: 150,
        up: 170,
        life: 420,
        size: 5,
      });
    }
  });
  boltWas = [...cur.bolts];
  chargesWas = new Map(cur.cars.map((c) => [c.id, c.charges]));
  taken = taken.filter((e) => now - e.at < 800);

  // --- dust, sparks, speed ---
  for (const { c, x, y, dir } of cars) {
    const gap = c.boost > 0 ? 45 : 90;
    if (now - (dustAt.get(c.id) ?? 0) < gap || c.speed < 2) continue;
    if (c.wall && c.speed > 4) {
      dustAt.set(c.id, now);
      bits.burst(now, x, y, 4, ['#fff3a0', '#ffb300'], { speed: 130, up: 90, life: 300, size: 3 });
    } else if (c.grass || c.boost > 0) {
      dustAt.set(c.id, now);
      bits.burst(
        now,
        x - Math.cos(dir) * k * 0.6,
        y - Math.sin(dir) * k * 0.6,
        2,
        [c.grass ? look.dust : '#9fe4ff'],
        { kind: 'smoke', speed: 30, up: 30, life: 520, size: k * 0.2 },
      );
    }
    // The first streaks of a boost, along the road behind it.
    if (c.boost > 0) {
      g.strokeStyle = 'rgba(255,255,255,0.7)';
      g.lineWidth = 2;
      for (const side of [-0.5, 0, 0.5]) {
        const px = x - Math.cos(dir) * k * 1.4 - Math.sin(dir) * k * side;
        const py = y - (Math.sin(dir) * k * 1.4 - Math.cos(dir) * k * side) * TILT;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px - Math.cos(dir) * k * 1.2, py - Math.sin(dir) * k * 1.2 * TILT);
        g.stroke();
      }
    }
  }
  seenHits.each(cur.hits, now, (hit) => {
    const a = cars.find((e) => e.c.id === hit.by);
    const b = cars.find((e) => e.c.id === hit.to);
    if (!a || !b) return;
    shake.hit(2.5, now);
    bits.burst(now, (a.x + b.x) / 2, (a.y + b.y) / 2, 9, ['#fff3a0', '#ffb300', '#ffffff'], {
      speed: 170,
      up: 150,
      life: 420,
      size: 4,
    });
  });

  // --- cars, the lower on the screen the later ---
  cars.sort((a, b) => a.y - b.y);
  const winner = cars.find((e) => e.c.finished === 1);
  if (winner) {
    stampGlow(g, '#ffd23f', winner.x, winner.y, k * 3, 0.55 + Math.sin(now / 160) * 0.2);
    if (cur.moment === 'race' && now - paperAt > 260) {
      paperAt = now;
      bits.burst(now, winner.x, winner.y, 12, ['#ffd23f', '#ff5a5a', '#5ad1ff', '#7dffa0'], {
        kind: 'paper',
        speed: 240,
        up: 340,
        life: 1300,
        size: 8,
      });
    }
  }
  for (const { c, x, y, color } of cars) {
    // Where a person's wheel points: the thumb and the screen tell the same.
    if (c.aim === null || c.finished !== null || c.asleep || isBotId(c.id)) continue;
    g.save();
    g.translate(x, y);
    g.scale(1.25, 1.25 * TILT);
    g.rotate(c.aim);
    g.beginPath();
    g.moveTo(k * 1.95, 0);
    g.lineTo(k * 1.3, -k * 0.4);
    g.lineTo(k * 1.45, 0);
    g.lineTo(k * 1.3, k * 0.4);
    g.closePath();
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    g.lineWidth = k * 0.16;
    g.stroke();
    g.fillStyle = shade(color, 0.45);
    g.fill();
    g.restore();
  }
  for (const e of cars) drawCar(g, e.c, e.x, e.y, e.dir, k, e.color, now);
  bits.draw(g, now);

  // --- a name (with the place) and the boosts under every car, over all of them ---
  const racing = cur.moment === 'race';
  drawNameTags(
    g,
    cars.map(({ c, x, y, color }) => ({
      key: c.id,
      text: (racing && cars.length > 1 ? `${c.place}. ` : '') + nameOf(c.id),
      x,
      y: y + k * 1.12,
      side: 'below' as const,
      size: Math.max(14, k * 0.56),
      color,
      faint: c.asleep,
    })),
    { x0: 4, y0: 4, x1: w - 4, y1: h - 4 },
  );
  const font = Math.max(14, k * 0.62);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `800 ${font}px ${uiFont()}`;
  g.lineJoin = 'round';
  for (const { c, x, y, color } of cars) {
    const ty = y + k * 0.62;
    g.globalAlpha = c.asleep ? 0.5 : 1;
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.lineWidth = font * 0.28;
    const bw = k * 0.36;
    for (let i = 0; i < RACE_BOOST.max; i++) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(x + (i - 1.5) * bw, ty + font * 0.62, bw - 2, 5);
      if (i < c.charges) {
        g.fillStyle = '#5fd0ff';
        g.fillRect(x + (i - 1.5) * bw + 1, ty + font * 0.62 + 1, bw - 4, 3);
      }
    }
    const got = taken.find((e) => e.id === c.id);
    if (got) {
      const age = (now - got.at) / 800;
      g.globalAlpha = 1 - age * age;
      g.strokeText(got.text, x, y - k * (1 + age));
      g.fillStyle = '#ffe066';
      g.fillText(got.text, x, y - k * (1 + age));
      g.globalAlpha = 1;
    }
    // Turn around.
    if (cur.moment === 'race' && c.finished === null && c.wrong) {
      // A red arrow that points along the road.
      const back = pointAt(track, c.at * track.step + 4);
      const pulse = 1 + Math.sin(now / 110) * 0.12;
      g.save();
      g.translate(x, y - k * 1.5);
      g.scale(pulse, pulse);
      g.fillStyle = '#ff2f45';
      disc(g, 0, 0, k * 0.72);
      g.rotate(Math.atan2(Y(back.y) - y, X(back.x) - x));
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(k * 0.52, 0);
      g.lineTo(0, -k * 0.42);
      g.lineTo(0, -k * 0.16);
      g.lineTo(-k * 0.46, -k * 0.16);
      g.lineTo(-k * 0.46, k * 0.16);
      g.lineTo(0, k * 0.16);
      g.lineTo(0, k * 0.42);
      g.closePath();
      g.fill();
      g.restore();
    }
    g.globalAlpha = 1;
  }

  // The finish line waves its flag while the leader comes home.
  const lead = cur.cars.reduce((m, c) => Math.max(m, c.lap), 0);
  if (cur.moment === 'race' && lead >= cur.laps - 1) {
    const e = g.createRadialGradient(w / 2, h / 2, h * 0.4, w / 2, h / 2, w * 0.62);
    const a = 0.24 + Math.sin(now / 300) * 0.07;
    e.addColorStop(0, 'rgba(255,170,30,0)');
    e.addColorStop(1, `rgba(255,150,20,${a.toFixed(3)})`);
    g.fillStyle = e;
    g.fillRect(-20, -20, w + 40, h + 40);
    flag(g, track, X, Y, k, now);
  }
  g.restore();
}

/** A chequered flag beside the finish line. */
function flag(
  g: CanvasRenderingContext2D,
  track: Track,
  X: (x: number) => number,
  Y: (y: number) => number,
  k: number,
  now: number,
) {
  const p = track.pts[0];
  const d = track.tan[0];
  const r = track.def.width / 2 + 0.7;
  // The side of the line that is higher on the screen, so it never covers the road.
  const side = d.x > 0 ? -1 : 1;
  const x = X(p.x - d.y * r * side);
  const y = Y(p.y + d.x * r * side);
  const s = k * 0.3;
  g.fillStyle = '#e8eaf5';
  g.fillRect(x - 2, y - k * 2.4, 4, k * 2.4);
  for (let c = 0; c < 6; c++)
    for (let row = 0; row < 4; row++) {
      const wave = Math.sin(now / 130 - c * 0.75) * s * 0.35 * (c / 5);
      g.fillStyle = (c + row) % 2 ? '#15161f' : '#ffffff';
      g.fillRect(x + 2 + c * s, y - k * 2.4 + row * s + wave, s + 0.6, s + 0.6);
    }
}
