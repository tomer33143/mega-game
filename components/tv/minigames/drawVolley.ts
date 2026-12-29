import type { PublicVolleyer, PublicVolleyWorld, SoccerSide } from '@/lib/protocol';
import { VOLLEY_NET } from '@/lib/economy/config';
import type { DrawCtx } from './MiniStage';
import { TEAM_COLOR } from './teamColor';
import { drawFigure, type Pose } from './figure';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';

/**
 * Stage 22: beach volleyball at golden hour. The court is seen from the side and a little
 * from the left (`SLANT`), so the net shows its face; heights are drawn at full size. The
 * beach is painted once per size. The ball always has a shadow under it and a ring on the
 * sand where it will land, closing as it comes: that is all a player needs to follow.
 */

const TILT = 0.56;
/** How far the back line is shifted to the right, for every metre of depth. */
const SLANT = 0.24;
/** Figure units to metres (it is about 78 units tall). */
const FIG = 1.95 / 78;
const BALL_R = 0.24;

const bits = new Bits();
const shake = new Shake();
const seen = new Seen();
let trail: Array<{ x: number; y: number; at: number; hot: boolean }> = [];
let pops: Array<{ x: number; y: number; at: number; text: string; color: string }> = [];
let netHit = 0;
let spin = 0;
let drawnAt = 0;

export function resetVolleyFx() {
  bits.clear();
  seen.reset();
  trail = [];
  pops = [];
  netHit = 0;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface View {
  s: number;
  ox: number;
  oy: number;
  depth: number;
}
function viewOf(w: number, h: number, court: PublicVolleyWorld['court']): View {
  const { half, depth } = court;
  // Room for the highest pass above, and the front line and the names below.
  const s = Math.min(w / (half * 2 + 2.6 + depth * SLANT), h / (depth * TILT + 6.5));
  return { s, ox: w / 2, oy: h - s * (depth * TILT + 0.95), depth };
}
const at = (v: View, x: number, y: number, z = 0): [number, number] => [
  v.ox + (x + (v.depth / 2 - y) * SLANT) * v.s,
  v.oy + (y * TILT - z) * v.s,
];
function quad(
  g: CanvasRenderingContext2D,
  v: View,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  g.beginPath();
  g.moveTo(...at(v, x0, y0));
  g.lineTo(...at(v, x1, y0));
  g.lineTo(...at(v, x1, y1));
  g.lineTo(...at(v, x0, y1));
  g.closePath();
}

let back: { key: string; canvas: HTMLCanvasElement } | null = null;

function palm(g: CanvasRenderingContext2D, x: number, y: number, r: number, bend: number) {
  const tx = x + bend * r * 0.4;
  const ty = y - r * 1.9;
  const bark = g.createLinearGradient(x - r * 0.1, 0, x + r * 0.12, 0);
  bark.addColorStop(0, '#a8693f');
  bark.addColorStop(1, '#4b2718');
  g.strokeStyle = bark;
  g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const k = i / 12;
    g.lineWidth = r * (0.17 - k * 0.07);
    g.beginPath();
    g.moveTo(x + bend * r * 0.4 * k * k, y - r * 1.9 * k);
    g.lineTo(x + bend * r * 0.4 * (k + 0.075) ** 2, y - r * 1.9 * (k + 0.075));
    g.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (1.02 + (i / 8) * 0.96) + (i % 2 ? 0.1 : -0.1);
    const lx = tx + Math.cos(a) * r * 1.15;
    const ly = ty + Math.sin(a) * r * 0.55 + r * 0.42;
    g.fillStyle = ['#1f6b4a', '#2f8f55', '#175640'][i % 3];
    g.beginPath();
    g.moveTo(tx, ty);
    g.quadraticCurveTo((tx + lx) / 2, ty + Math.sin(a) * r * 0.75 - r * 0.12, lx, ly);
    g.quadraticCurveTo((tx + lx) / 2, ty + Math.sin(a) * r * 0.4 + r * 0.05, tx, ty + r * 0.1);
    g.fill();
  }
  g.fillStyle = '#5b3018';
  disc(g, tx - r * 0.07, ty + r * 0.1, r * 0.08);
  disc(g, tx + r * 0.08, ty + r * 0.12, r * 0.08);
}

function backOf(w: number, h: number, court: PublicVolleyWorld['court']): HTMLCanvasElement {
  const key = `${w}x${h}:${court.half}`;
  if (back?.key === key) return back.canvas;
  const [c, g] = canvasOf(w, h);
  const v = viewOf(w, h, court);
  const { half, depth } = court;
  let seed = 21;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // Where the beach begins.
  const shore = at(v, 0, -0.9)[1];
  const horizon = shore - h * 0.2;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#35307e');
  sky.addColorStop(0.45, '#c2608f');
  sky.addColorStop(0.8, '#ff9d6b');
  sky.addColorStop(1, '#ffd98c');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, horizon + 2);
  const sunX = w * 0.27;
  stampGlow(g, '#ffd27a', sunX, horizon, h * 0.55, 0.95);
  g.fillStyle = '#fff3cf';
  g.beginPath();
  g.arc(sunX, horizon, h * 0.075, Math.PI, 0);
  g.fill();
  // Long flat clouds.
  for (let i = 0; i < 11; i++) {
    const x = rnd() * w;
    const y = horizon * (0.18 + rnd() * 0.62);
    const L = w * (0.05 + rnd() * 0.1);
    g.fillStyle = `rgba(255,${190 + Math.round(rnd() * 40)},190,${0.18 + rnd() * 0.2})`;
    disc(g, x, y, L, h * 0.009);
    disc(g, x + L * 0.3, y - h * 0.01, L * 0.55, h * 0.011);
  }
  // Hills far away.
  g.fillStyle = '#8a4a80';
  g.beginPath();
  g.moveTo(w * 0.52, horizon + 1);
  g.quadraticCurveTo(w * 0.64, horizon - h * 0.09, w * 0.74, horizon - h * 0.03);
  g.quadraticCurveTo(w * 0.85, horizon - h * 0.12, w, horizon - h * 0.05);
  g.lineTo(w, horizon + 1);
  g.fill();
  const sea = g.createLinearGradient(0, horizon, 0, shore);
  sea.addColorStop(0, '#f79a78');
  sea.addColorStop(0.25, '#5b7fc0');
  sea.addColorStop(1, '#1c8fa8');
  g.fillStyle = sea;
  g.fillRect(0, horizon, w, shore - horizon + 4);
  g.fillStyle = 'rgba(255,230,170,0.7)';
  for (let i = 0; i < 70; i++) {
    const k = rnd();
    const y = horizon + k * (shore - horizon);
    g.fillRect(sunX + (rnd() - 0.5) * w * (0.05 + k * 0.16), y, w * 0.012 * (0.4 + k), 1.6);
  }
  // A sail boat.
  const bx = w * 0.63;
  const byy = horizon + (shore - horizon) * 0.28;
  const br = h * 0.05;
  g.fillStyle = '#fff4e0';
  g.beginPath();
  g.moveTo(bx, byy - br);
  g.lineTo(bx + br * 0.62, byy - br * 0.12);
  g.lineTo(bx, byy - br * 0.12);
  g.fill();
  g.fillStyle = '#ffb27a';
  g.beginPath();
  g.moveTo(bx - 2, byy - br * 0.85);
  g.lineTo(bx - br * 0.4, byy - br * 0.12);
  g.lineTo(bx - 2, byy - br * 0.12);
  g.fill();
  g.fillStyle = '#5a2b46';
  g.beginPath();
  g.moveTo(bx - br * 0.55, byy - br * 0.08);
  g.lineTo(bx + br * 0.7, byy - br * 0.08);
  g.lineTo(bx + br * 0.4, byy + br * 0.14);
  g.lineTo(bx - br * 0.35, byy + br * 0.14);
  g.fill();

  // Sand, with a wet edge and foam.
  const sand = g.createLinearGradient(0, shore, 0, h);
  sand.addColorStop(0, '#d79a62');
  sand.addColorStop(0.12, '#f0c284');
  sand.addColorStop(1, '#e0a764');
  g.fillStyle = sand;
  g.fillRect(0, shore, w, h - shore);
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = Math.max(2, h * 0.005);
  g.beginPath();
  for (let x = 0; x <= w; x += 12)
    g.lineTo(x, shore + Math.sin(x / 47) * 3 + Math.sin(x / 19) * 1.5);
  g.stroke();
  for (let i = 0; i < 2600; i++) {
    const y = shore + rnd() * (h - shore);
    g.fillStyle = i % 2 ? 'rgba(120,66,24,0.13)' : 'rgba(255,240,200,0.22)';
    g.fillRect(rnd() * w, y, 2.5, 1.5);
  }
  // Soft ripples.
  g.lineWidth = 2;
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w;
    const y = shore + 14 + rnd() * (h - shore);
    g.strokeStyle = `rgba(140,80,34,${0.08 + rnd() * 0.08})`;
    g.beginPath();
    g.arc(x, y - 40, 46, 1.1, 2);
    g.stroke();
  }
  // Towels, umbrellas and people behind the court.
  const y0 = at(v, 0, -0.55)[1];
  const fans = Math.round(w / 34);
  const tints = ['#ff5f7e', '#ffd166', '#5ad1ff', '#9b7bff', '#7cf2a8', '#ffffff', '#ff9a3d'];
  const px = v.s * 0.34;
  for (let i = 0; i < fans; i++) {
    const x = ((i + rnd() * 0.7) / fans) * w;
    if (Math.abs(x - w / 2) < v.s * 0.7) continue;
    const y = y0 - v.s * (0.12 + rnd() * 0.2);
    g.fillStyle = 'rgba(110,56,24,0.3)';
    disc(g, x + px * 0.3, y, px * 0.6, px * 0.16);
    g.fillStyle = tints[Math.floor(rnd() * tints.length)];
    roundRect(g, x - px * 0.34, y - px * 1.05, px * 0.68, px * 1.02, px * 0.3);
    g.fill();
    g.fillStyle = ['#f3c69a', '#c98a5b', '#8a5535'][Math.floor(rnd() * 3)];
    disc(g, x, y - px * 1.32, px * 0.33);
    g.fillStyle = ['#2b1a14', '#5b3018', '#d9a441'][Math.floor(rnd() * 3)];
    g.beginPath();
    g.arc(x, y - px * 1.38, px * 0.34, Math.PI, 0);
    g.fill();
  }
  for (const [k, a, b] of [
    [0.13, '#ff5f7e', '#fff3e0'],
    [0.41, '#5ad1ff', '#fff3e0'],
    [0.72, '#ffd166', '#ff8a5c'],
    [0.93, '#7cf2a8', '#fff3e0'],
  ] as const) {
    const x = w * k;
    const y = y0 - v.s * 0.2;
    const r = v.s * 0.85;
    g.strokeStyle = '#f5e9d6';
    g.lineWidth = v.s * 0.05;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - r * 1.7);
    g.stroke();
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i % 2 ? b : a;
      g.beginPath();
      g.moveTo(x, y - r * 2.05);
      g.quadraticCurveTo(x - r + (i * r) / 3, y - r * 1.95, x - r + (i * r) / 3, y - r * 1.4);
      g.lineTo(x - r + ((i + 1) * r) / 3, y - r * 1.4);
      g.quadraticCurveTo(x - r + ((i + 1) * r) / 3, y - r * 1.95, x, y - r * 2.05);
      g.fill();
    }
  }
  palm(g, w * 0.045, y0 + v.s * 0.4, v.s * 1.55, 1);
  palm(g, w * 0.965, y0 + v.s * 0.25, v.s * 1.35, -1);

  // The court: a frame of raked sand, each half in its team's light, taped lines.
  g.fillStyle = 'rgba(120,66,24,0.25)';
  quad(g, v, -half - 0.12, -0.1, half + 0.12, depth + 0.24);
  g.fill();
  for (const side of [-1, 1]) {
    const lit = g.createLinearGradient(at(v, side * half, 0)[0], 0, at(v, 0, 0)[0], 0);
    lit.addColorStop(0, side < 0 ? '#f0a184' : '#a7b4d6');
    lit.addColorStop(1, '#fbd9a2');
    g.fillStyle = lit;
    quad(g, v, 0, 0, side * half, depth);
    g.fill();
  }
  for (let i = 0; i < 1500; i++) {
    const [x, y] = at(v, (rnd() * 2 - 1) * half, rnd() * depth);
    g.fillStyle = i % 2 ? 'rgba(130,70,30,0.16)' : 'rgba(255,248,220,0.35)';
    g.fillRect(x, y, 3, 1.6);
  }
  for (const [side, col] of [
    [-1, TEAM_COLOR.red],
    [1, TEAM_COLOR.blue],
  ] as const) {
    for (const [dy, color, lw] of [
      [0.05, 'rgba(90,40,20,0.35)', 0.13],
      [0, col, 0.12],
      [-0.015, 'rgba(255,255,255,0.75)', 0.035],
    ] as const) {
      g.strokeStyle = color;
      g.lineWidth = lw * v.s;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(...at(v, 0, 0 + dy));
      g.lineTo(...at(v, side * half, 0 + dy));
      g.lineTo(...at(v, side * half, depth + dy));
      g.lineTo(...at(v, 0, depth + dy));
      g.stroke();
    }
  }
  back = { key, canvas: c };
  return c;
}

function drawNet(g: CanvasRenderingContext2D, v: View, now: number) {
  const y0 = -0.35;
  const y1 = v.depth + 0.35;
  const low = 1.15;
  const since = now - netHit;
  const wave = since < 700 ? Math.sin(since / 45) * 0.1 * (1 - since / 700) : 0;
  // Its shadow on the sand.
  g.strokeStyle = 'rgba(90,40,20,0.3)';
  g.lineWidth = v.s * 0.12;
  g.beginPath();
  g.moveTo(...at(v, 0.1, y0));
  g.lineTo(...at(v, 0.1, y1));
  g.stroke();
  const pole = (y: number) => {
    const [x, b] = at(v, 0, y);
    const r = v.s * 0.075;
    const top = b - (VOLLEY_NET + 0.12) * v.s;
    g.fillStyle = 'rgba(90,40,20,0.35)';
    disc(g, x + r, b, r * 3, r * 1.3);
    const metal = g.createLinearGradient(x - r, 0, x + r, 0);
    metal.addColorStop(0, '#ffe9b8');
    metal.addColorStop(0.4, '#ffb03b');
    metal.addColorStop(1, '#9c5612');
    g.fillStyle = metal;
    g.fillRect(x - r, top, r * 2, b - top);
    g.fillStyle = '#fff3d0';
    disc(g, x, top, r * 1.5);
  };
  pole(y0);
  // Mesh.
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = Math.max(1, v.s * 0.014);
  g.beginPath();
  const n = Math.round((y1 - y0) / 0.24);
  for (let i = 0; i <= n; i++) {
    const y = lerp(y0, y1, i / n);
    g.moveTo(...at(v, wave * Math.sin((i / n) * Math.PI), y, low));
    g.lineTo(...at(v, 0, y, VOLLEY_NET));
  }
  for (let i = 0; i <= 6; i++) {
    const z = lerp(low, VOLLEY_NET, i / 6);
    g.moveTo(...at(v, 0, y0, z));
    g.lineTo(...at(v, wave * (1 - i / 6), (y0 + y1) / 2, z));
    g.lineTo(...at(v, 0, y1, z));
  }
  g.stroke();
  for (const [z, tall, color] of [
    [VOLLEY_NET, 0.13, '#ffffff'],
    [low + 0.06, 0.07, '#ffd34d'],
  ] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(...at(v, 0, y0, z));
    g.lineTo(...at(v, 0, y1, z));
    g.lineTo(...at(v, 0, y1, z - tall));
    g.lineTo(...at(v, 0, y0, z - tall));
    g.fill();
    g.strokeStyle = 'rgba(60,20,50,0.35)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  pole(y1);
}

function drawBallAt(g: CanvasRenderingContext2D, x: number, y: number, r: number, hot: boolean) {
  g.save();
  g.translate(x, y);
  const skin = g.createRadialGradient(-r * 0.4, -r * 0.45, r * 0.1, 0, 0, r * 1.05);
  skin.addColorStop(0, '#ffffff');
  skin.addColorStop(0.55, hot ? '#ffe08a' : '#fff1cf');
  skin.addColorStop(1, hot ? '#ff7a2a' : '#c99a62');
  g.fillStyle = skin;
  disc(g, 0, 0, r);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.clip();
  g.rotate(spin);
  // Our own ball: three curved bands, coral and teal.
  g.lineWidth = r * 0.34;
  for (const [a, col] of [
    [0, '#ff6b5e'],
    [(Math.PI * 2) / 3, '#23b3a8'],
    [(Math.PI * 4) / 3, '#ffc23c'],
  ] as const) {
    g.save();
    g.rotate(a);
    g.strokeStyle = col;
    g.globalAlpha = 0.9;
    g.beginPath();
    g.arc(r * 0.95, 0, r * 0.8, Math.PI * 0.6, Math.PI * 1.4);
    g.stroke();
    g.restore();
  }
  g.restore();
  g.strokeStyle = 'rgba(60,20,30,0.65)';
  g.lineWidth = Math.max(1.5, r * 0.09);
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.7)';
  disc(g, x - r * 0.36, y - r * 0.42, r * 0.2, r * 0.13);
}

const POP: Partial<Record<string, string>> = {
  spike: 'הנחתה!',
  block: 'חסימה!',
  save: 'הצלה!',
  dive: 'צלילה!',
};

export function drawVolley(c: DrawCtx<PublicVolleyWorld>) {
  const { g, w, h, cur, prev, t, now, colorOf, nameOf } = c;
  const v = viewOf(w, h, cur.court);
  const dt = Math.min(0.1, Math.max(0, (now - drawnAt) / 1000));
  drawnAt = now;
  const [sx, sy] = shake.offset(now);
  g.drawImage(backOf(w, h, cur.court), 0, 0, w, h);
  g.save();
  g.translate(sx, sy);

  // The sea glitters.
  const shore = at(v, 0, -0.9)[1];
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 26; i++) {
    const k = (i * 0.6180339) % 1;
    const a = Math.sin(now / 520 + i * 1.7);
    if (a < 0.1) continue;
    g.globalAlpha = a * 0.6;
    g.fillRect(((i * 0.377) % 1) * w, shore - h * 0.19 * (1 - k) - 3, w * 0.014 * (0.4 + k), 2);
  }
  g.globalAlpha = 1;

  // A jump of the ball (a serve is set up): nothing between the two places.
  const far = prev ? Math.hypot(prev.ball.x - cur.ball.x, prev.ball.y - cur.ball.y) : 9;
  const b0 = prev && far < 2 ? prev.ball : cur.ball;
  const ball = {
    x: lerp(b0.x, cur.ball.x, t),
    y: lerp(b0.y, cur.ball.y, t),
    z: Math.max(0, lerp(b0.z, cur.ball.z, t)),
  };
  const hot = cur.ball.spike && cur.moment === 'rally';
  spin += dt * (hot ? 26 : cur.moment === 'rally' ? 7 : 0) * (cur.ball.x >= b0.x ? 1 : -1);

  seen.each(cur.plays, now, (e) => {
    const [x, y] = at(v, e.x, e.y, e.z);
    if (e.kind === 'floor') {
      bits.burst(now, x, y, cur.ball.spike ? 34 : 18, ['#f7d9a0', '#e2ab68', '#fff0cc'], {
        speed: v.s * (cur.ball.spike ? 3.4 : 1.8),
        up: v.s * (cur.ball.spike ? 4.6 : 2.6),
        life: 750,
        size: v.s * 0.07,
      });
      shake.hit(cur.ball.spike ? 11 : 4, now);
      return;
    }
    const strong = e.kind === 'spike' || e.kind === 'block';
    bits.burst(now, x, y, strong ? 20 : 7, ['#ffffff', '#ffe08a', TEAM_COLOR[e.team]], {
      speed: v.s * (strong ? 4 : 1.8),
      up: v.s * 1.6,
      life: strong ? 480 : 320,
      size: v.s * (strong ? 0.075 : 0.05),
    });
    if (strong) shake.hit(e.kind === 'spike' ? 6 : 8, now);
    if (e.kind === 'block') netHit = now;
    const text = POP[e.kind];
    if (text) pops.push({ x, y: y - v.s * 0.5, at: now, text, color: TEAM_COLOR[e.team] });
  });
  pops = pops.filter((p) => now - p.at < 900);

  // --- on the sand: where the ball will land ---------------------------------------------------
  if (cur.land && cur.moment === 'rally') {
    const [x, y] = at(v, cur.land.x, cur.land.y);
    const whole = Math.max(1, cur.land.at - cur.launchedAt);
    const k = Math.max(0, Math.min(1, (cur.land.at - now) / whole));
    const col = hot ? '#ff3b2e' : TEAM_COLOR[cur.side];
    stampGlow(g, col, x, y, v.s * 1.3, 0.35 + 0.15 * Math.sin(now / 70));
    g.fillStyle = 'rgba(255,255,255,0.55)';
    disc(g, x, y, v.s * 0.3, v.s * 0.3 * TILT);
    g.strokeStyle = col;
    g.lineWidth = v.s * 0.07;
    g.beginPath();
    g.ellipse(x, y, v.s * 0.36, v.s * 0.36 * TILT, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.lineWidth = v.s * 0.055;
    g.beginPath();
    g.ellipse(x, y, v.s * (0.36 + k * 1.15), v.s * (0.36 + k * 1.15) * TILT, 0, 0, Math.PI * 2);
    g.stroke();
  }

  const men = cur.players.map((p) => {
    const b = prev?.players.find((q) => q.id === p.id) ?? p;
    return { p, x: lerp(b.x, p.x, t), y: lerp(b.y, p.y, t), z: lerp(b.z, p.z, t) };
  });
  // Shadows and rings first, all on the sand.
  const owner = ownerOf(cur);
  for (const { p, x, y, z } of men) {
    const [px, py] = at(v, x, y);
    const r = v.s * 0.42;
    g.fillStyle = `rgba(96,42,20,${z > 0.1 ? 0.25 : 0.4})`;
    disc(g, px + r * 0.25, py + r * 0.05, r * (1 - z * 0.2), r * 0.45 * (1 - z * 0.2));
    if (p.id === owner) {
      const pulse = 1.35 + Math.sin(now / 90) * 0.12;
      stampGlow(g, '#fff0a0', px, py, r * 2.4, 0.6);
      g.strokeStyle = '#ffffff';
      g.lineWidth = v.s * 0.07;
      g.beginPath();
      g.ellipse(px, py, r * pulse, r * pulse * TILT, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = TEAM_COLOR[p.team];
    g.lineWidth = v.s * 0.05;
    g.beginPath();
    g.ellipse(px, py, r, r * TILT, 0, 0, Math.PI * 2);
    g.stroke();
  }
  const [gx, gy] = at(v, ball.x, ball.y);
  const sh = v.s * BALL_R * Math.max(0.55, 1.15 - ball.z * 0.1);
  g.fillStyle = `rgba(80,30,16,${Math.max(0.2, 0.55 - ball.z * 0.06)})`;
  disc(g, gx, gy, sh, sh * TILT);

  // --- standing things, from the back to the front: blue behind the net, red before it ---------
  const [bx, by] = at(v, ball.x, ball.y, ball.z + BALL_R);
  trail.push({ x: bx, y: by, at: now, hot });
  trail = trail.filter((p) => now - p.at < (hot ? 230 : 160));
  if (far >= 2) trail = [];
  const drawBall = () => {
    if (cur.moment === 'rally' && trail.length > 1) {
      trail.forEach((p, i) => {
        const k = i / trail.length;
        g.globalAlpha = k * (hot ? 0.65 : 0.28);
        g.fillStyle = hot ? (i % 2 ? '#ff6a1f' : '#ffd34d') : '#ffffff';
        disc(g, p.x, p.y, v.s * BALL_R * (0.35 + k * (hot ? 0.85 : 0.55)));
      });
      g.globalAlpha = 1;
    }
    if (hot) stampGlow(g, '#ff8a2a', bx, by, v.s * 0.95, 0.9);
    drawBallAt(g, bx, by, v.s * BALL_R, hot);
  };
  const side = (team: SoccerSide) => {
    const mine = team === 'blue' ? ball.x > 0 : ball.x <= 0;
    const list = men.filter((m) => m.p.team === team).sort((a, b) => a.y - b.y);
    let done = !mine;
    for (const m of list) {
      if (!done && m.y > ball.y + 0.15) {
        drawBall();
        done = true;
      }
      drawMan(m);
    }
    if (!done) drawBall();
  };
  const drawMan = ({ p, x, y, z }: (typeof men)[number]) => {
    const [px, py] = at(v, x, y, z);
    const k = v.s * FIG;
    const { pose, k: how } = poseOf(p, cur, now);
    g.save();
    g.translate(px, py);
    g.scale(k, k);
    if (z > 0.1) g.scale(0.96, 1.05);
    // At the net and in the air they look over it, whatever the thumb does.
    const face = p.team === 'red' ? 0 : Math.PI;
    const busy = pose !== 'run' && pose !== 'cheer' && pose !== 'sad';
    drawFigure(g, {
      dir: busy && !p.down ? face + (p.team === 'red' ? 0.35 : -0.35) : p.dir,
      now,
      seat: p.seat,
      speed: Math.hypot(p.vx, p.vy) / 5.6,
      shirt: TEAM_COLOR[p.team],
      band: colorOf(p.id),
      hair: shade(colorOf(p.id), -0.35),
      pose,
      k: how,
      air: z > 0.06,
      lie: p.down ? Math.min(1, (now - p.actAt) / 110) * (now - p.actAt > 380 ? 0.5 : 1) : 0,
      asleep: p.asleep,
    });
    g.restore();
  };
  side('blue');
  drawNet(g, v, now);
  side('red');
  bits.draw(g, now);

  // Whom a pass was meant for: an arrow over the head.
  const target = cur.moment === 'rally' && cur.forId ? men.find((m) => m.p.id === cur.forId) : null;
  if (target) {
    const [x, y] = at(v, target.x, target.y, target.z + 2.3);
    const d = v.s * (0.2 + Math.abs(Math.sin(now / 140)) * 0.14);
    g.fillStyle = '#ffe066';
    g.strokeStyle = 'rgba(70,20,40,0.85)';
    g.lineWidth = v.s * 0.04;
    g.beginPath();
    g.moveTo(x - v.s * 0.24, y - d - v.s * 0.22);
    g.lineTo(x + v.s * 0.24, y - d - v.s * 0.22);
    g.lineTo(x, y - d + v.s * 0.06);
    g.closePath();
    g.stroke();
    g.fill();
  }

  // Names under the feet, a readable size on any TV.
  const size = Math.max(17, v.s * 0.23);
  g.font = `800 ${size}px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.lineJoin = 'round';
  for (const { p, x, y } of men) {
    const [px, py] = at(v, x, y);
    const label = `${p.asleep ? '💤 ' : ''}${nameOf(p.id)}`;
    g.lineWidth = size * 0.3;
    g.strokeStyle = shade(TEAM_COLOR[p.team], -0.62);
    g.strokeText(label, px, py + v.s * 0.26);
    g.fillStyle = '#fff';
    g.fillText(label, px, py + v.s * 0.26);
  }
  for (const p of pops) {
    const k = (now - p.at) / 900;
    const grow = Math.min(1, k * 6) * (1 + 0.25 * Math.max(0, 1 - k * 5));
    g.save();
    g.globalAlpha = Math.min(1, (1 - k) * 2.4);
    g.translate(p.x, p.y - k * v.s * 0.7);
    g.rotate(-0.07);
    g.scale(grow, grow);
    g.font = `900 ${v.s * 0.52}px ${uiFont()}`;
    g.textBaseline = 'middle';
    g.lineWidth = v.s * 0.15;
    g.strokeStyle = shade(p.color, -0.45);
    g.strokeText(p.text, 0, 0);
    g.fillStyle = '#fff6d8';
    g.fillText(p.text, 0, 0);
    g.restore();
  }
  g.restore();
}

/** The one whose ball it is: who a pass was for, or the nearest to the ring. */
function ownerOf(w: PublicVolleyWorld): string | null {
  if (w.moment === 'serve') return w.server;
  if (w.moment !== 'rally' || !w.land) return null;
  if (w.forId) return w.forId;
  let best: PublicVolleyer | null = null;
  let near = Infinity;
  for (const p of w.players) {
    if (p.team !== w.side || p.asleep) continue;
    const d = Math.hypot(p.x - w.land.x, p.y - w.land.y);
    if (d < near) {
      near = d;
      best = p;
    }
  }
  return best?.id ?? null;
}

function poseOf(p: PublicVolleyer, w: PublicVolleyWorld, now: number): { pose: Pose; k: number } {
  const since = now - p.actAt;
  if (w.moment === 'serve' && w.server === p.id) return { pose: 'hold', k: 1 };
  if (p.act === 'serve' && since < 320) return { pose: 'spike', k: Math.min(1, since / 170) };
  if (p.act === 'spike' && since < 330) return { pose: 'spike', k: Math.min(1, since / 150) };
  if (p.act === 'block' && since < 380) return { pose: 'block', k: 1 };
  if (p.act === 'dive' && p.down) return { pose: 'bump', k: 1 };
  if ((p.act === 'set' || p.act === 'over') && since < 300)
    return { pose: 'set', k: Math.min(1, since / 110) };
  if (p.act === 'save' && since < 320) return { pose: 'bump', k: Math.min(1, since / 90) };
  if (w.moment === 'point' || w.moment === 'done') {
    const won = (w.winner ?? w.lastPoint?.team) === p.team;
    const walking = Math.hypot(p.vx, p.vy) > 1;
    return { pose: walking ? 'run' : won ? 'cheer' : 'sad', k: 1 };
  }
  if (p.z > 0.06) return { pose: w.side === p.team ? 'cock' : 'block', k: 1 };
  // The ball is about to come down on them: hands up already.
  if (w.land && ownerOf(w) === p.id && w.land.at - now < 750 && !w.ball.spike)
    if (Math.hypot(w.land.x - p.x, w.land.y - p.y) < 1.3) return { pose: 'set', k: 0 };
  return { pose: Math.hypot(p.vx, p.vy) < 0.6 ? 'ready' : 'run', k: 1 };
}
