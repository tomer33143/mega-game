import type { PongLayout, PublicPongWorld } from '@/lib/protocol';
import { BALL_R, laneMid, PAD_T, padAt, padHalf, postR, RADIUS } from '@/lib/games/pong/engine';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, shade, stampGlow } from './fx2d';

/**
 * Stage 18: the pong table on a 2D canvas: a neon arena floating in the dark, seen a
 * little from above (everything that stands has a dark side under it). The rim is cut
 * into arcs in the players' colours. When somebody is out, their arc breaks into pieces
 * and the others slide over it; for the last two the whole rim bends into a square.
 */

const TAU = Math.PI * 2;
/** World units from the middle to the edge of the canvas, up and down (names fit outside). */
export const PONG_VIEW = RADIUS + 2.8;
/** How far things stand up from the floor. */
const RAISE = 0.42;

const bits = new Bits();
const shake = new Shake();
const seen = new Seen();
let trail: Array<{ x: number; y: number; at: number }> = [];
let broke = 0;
let floor: { key: string; canvas: HTMLCanvasElement } | null = null;

export function resetPongFx() {
  bits.clear();
  seen.reset();
  trail = [];
  broke = 0;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const near = (from: number, to: number) => {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return from + d;
};
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

type Pt = [number, number];

/** A place on lane `i` of a layout: `s` 0..1 clockwise, `r` from the middle. */
function onLane(l: PongLayout, i: number, s: number, r: number): Pt {
  if (l.shape === 'circle') {
    const a = l.rot + ((i + s) * TAU) / l.ring.length;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }
  const along = (s * 2 - 1) * RADIUS;
  return i === 0 ? [r, along] : [-r, -along];
}

/** How far the arena is into its change (1: done). */
export function morphOf(w: PublicPongWorld, now: number): number {
  if (!w.before || (w.moment !== 'morph' && w.moment !== 'final')) return 1;
  // The final's square bends in the first half, then 3-2-1.
  return ease(Math.max(0, Math.min(1, (now - w.momentAt) / 1400)));
}

/** A player's lane as points now, whatever the arena is turning into. */
export function lanePoint(
  w: PublicPongWorld,
  id: string,
  s: number,
  r: number,
  now: number,
): Pt | null {
  const i = w.layout.ring.indexOf(id);
  if (i < 0) return null;
  const k = morphOf(w, now);
  const b = w.before;
  const j = b ? b.ring.indexOf(id) : -1;
  if (k >= 1 || !b || j < 0) return onLane(w.layout, i, s, r);
  if (b.shape === 'circle' && w.layout.shape === 'circle') {
    const a0 = b.rot + ((j + s) * TAU) / b.ring.length;
    const a1 = near(a0, w.layout.rot + ((i + s) * TAU) / w.layout.ring.length);
    const a = lerp(a0, a1, k);
    return [Math.cos(a) * r, Math.sin(a) * r];
  }
  const p = onLane(b, j, s, r);
  const q = onLane(w.layout, i, s, r);
  return [lerp(p[0], q[0], k), lerp(p[1], q[1], k)];
}

function lanePath(
  g: CanvasRenderingContext2D,
  w: PublicPongWorld,
  id: string,
  s0: number,
  s1: number,
  r: number,
  now: number,
  move = true,
) {
  const n = w.layout.shape === 'circle' || w.before ? 28 : 1;
  for (let i = 0; i <= n; i++) {
    const p = lanePoint(w, id, lerp(s0, s1, i / n), r, now);
    if (!p) return;
    if (i === 0 && move) g.moveTo(p[0], p[1]);
    else g.lineTo(p[0], p[1]);
  }
}

/** The dark hall behind the arena, painted once per size. */
function hall(w: number, h: number): HTMLCanvasElement {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  if (floor?.key === key) return floor.canvas;
  const [c, g] = canvasOf(w, h);
  const bg = g.createRadialGradient(w / 2, h * 0.5, h * 0.1, w / 2, h * 0.5, w * 0.62);
  bg.addColorStop(0, '#2a1a66');
  bg.addColorStop(0.55, '#150c3d');
  bg.addColorStop(1, '#070418');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // A grid of light that runs to the horizon on both sides.
  g.strokeStyle = 'rgba(140,110,255,0.14)';
  g.lineWidth = 1.5;
  const step = h / 14;
  for (let x = (w / 2) % step; x < w; x += step) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  for (let y = (h / 2) % step; y < h; y += step) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
  }
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    g.fillStyle = ['#7fe3ff', '#ff9ad5', '#ffe28a', '#ffffff'][i % 4];
    g.globalAlpha = 0.15 + rnd() * 0.5;
    disc(g, rnd() * w, rnd() * h, 0.8 + rnd() * 1.8);
  }
  g.globalAlpha = 1;
  floor = { key, canvas: c };
  return c;
}

export function drawPong(ctx: DrawCtx<PublicPongWorld>) {
  const { g, w, h, cur, prev, t, now, renderAt, colorOf } = ctx;
  const s = Math.min(h / 2 / PONG_VIEW, w / 2 / (RADIUS + 6));
  const morph = morphOf(cur, renderAt);
  g.drawImage(hall(w, h), 0, 0, w, h);

  // What just happened.
  seen.each(cur.hits, now, (e) => {
    const x = w / 2 + e.x * s;
    const y = h / 2 + e.y * s;
    if (e.to) {
      bits.burst(now, x, y, 34, [colorOf(e.to), '#ffffff', shade(colorOf(e.to), 0.4)], {
        speed: 300,
        size: 8,
        life: 900,
      });
      shake.hit(9, now);
    } else {
      const c = e.by ? colorOf(e.by) : '#cfd8ff';
      bits.burst(now, x, y, e.by ? 12 : 6, [c, '#ffffff'], { speed: 170, up: 160, life: 420 });
      if (e.power > 1.5) shake.hit(2.5, now);
    }
  });
  const outNow = cur.before?.ring.filter((id) => !cur.layout.ring.includes(id)) ?? [];
  if (cur.moment === 'end')
    outNow.push(...cur.players.filter((p) => p.place === 2).map((p) => p.id));
  if (outNow.length && broke !== cur.momentAt) {
    broke = cur.momentAt;
    const from = cur.before ?? cur.layout;
    for (const id of outNow) {
      const i = from.ring.indexOf(id);
      if (i < 0) continue;
      for (let k = 0; k <= 10; k++) {
        const [x, y] = onLane(from, i, k / 10, RADIUS);
        bits.burst(now, w / 2 + x * s, h / 2 + y * s, 9, [colorOf(id), shade(colorOf(id), -0.3)], {
          speed: 260,
          up: 330,
          life: 1300,
          size: 13,
          kind: 'paper',
        });
      }
    }
    shake.hit(14, now);
  }

  const [sx, sy] = shake.offset(now);
  g.save();
  g.translate(w / 2 + sx, h / 2 + sy);
  g.scale(s, s);
  g.lineJoin = 'round';

  const ring = cur.layout.ring;
  const square = cur.layout.shape === 'square';
  const outline = (r: number, dy: number) => {
    g.save();
    g.translate(0, dy);
    g.beginPath();
    ring.forEach((id, i) => lanePath(g, cur, id, 0, 1, r, renderAt, i === 0));
    g.closePath();
    g.restore();
  };

  // The arena: its thickness, its shadow and its lit floor.
  outline(RADIUS + 0.75, 1.05);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fill();
  outline(RADIUS + 0.55, 0.6);
  g.fillStyle = '#0b0626';
  g.fill();
  outline(RADIUS + 0.55, 0);
  const deck = g.createRadialGradient(0, -2, 1, 0, 0, RADIUS * 1.35);
  deck.addColorStop(0, '#3b2a8a');
  deck.addColorStop(0.6, '#221657');
  deck.addColorStop(1, '#170d42');
  g.fillStyle = deck;
  g.fill();

  // Each lane lights its own slice of the floor.
  g.globalAlpha = 0.13;
  for (const id of ring) {
    g.fillStyle = colorOf(id);
    g.beginPath();
    g.moveTo(0, 0);
    lanePath(g, cur, id, 0, 1, RADIUS, renderAt, false);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(190,170,255,0.22)';
  g.lineWidth = 0.07;
  for (const r of [2.2, 5.6]) {
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
  }
  if (square) {
    g.globalAlpha = morph;
    g.setLineDash([0.6, 0.5]);
    g.beginPath();
    g.moveTo(0, -RADIUS);
    g.lineTo(0, RADIUS);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }

  const rim = (path: () => void, color: string, width: number, bright = 0) => {
    g.lineCap = 'butt';
    g.save();
    g.translate(0, RAISE);
    g.beginPath();
    path();
    g.strokeStyle = shade(color, -0.6);
    g.lineWidth = width;
    g.stroke();
    g.restore();
    g.beginPath();
    path();
    g.strokeStyle = shade(color, bright);
    g.lineWidth = width;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = width * 0.2;
    g.stroke();
  };

  // The neutral walls of the final.
  if (square) {
    g.globalAlpha = morph;
    for (const y of [-RADIUS - 0.27, RADIUS + 0.27])
      rim(
        () => {
          g.moveTo(-RADIUS - 0.5, y);
          g.lineTo(RADIUS + 0.5, y);
        },
        '#8f9bd6',
        0.55,
      );
    g.globalAlpha = 1;
  }

  // The lanes and their paddles.
  const was = new Map(prev?.players.map((p) => [p.id, p]) ?? []);
  const danger = cur.moment === 'miss' ? cur.hits.filter((e) => e.to).slice(-1)[0]?.to : null;
  for (const id of ring) {
    const p = cur.players.find((x) => x.id === id);
    if (!p) continue;
    const out = cur.moment === 'end' && p.place !== 1;
    const c = p.wall ? '#7d86a8' : colorOf(id);
    const blink = danger === id && Math.floor(now / 110) % 2 === 0;
    if (out) g.globalAlpha = Math.max(0, 1 - (now - cur.momentAt) / 500);
    rim(
      () => lanePath(g, cur, id, 0, 1, RADIUS + 0.27, renderAt),
      blink ? '#ffffff' : c,
      p.wall ? 0.75 : 0.55,
      p.lives <= 1 && Math.sin(now / 160) > 0 ? 0.35 : 0,
    );
    if (p.wall) {
      rim(() => lanePath(g, cur, id, 0.01, 0.99, RADIUS - PAD_T / 2, renderAt), '#aab3d6', PAD_T);
    } else {
      const u = lerp(was.get(id)?.u ?? p.u, p.u, t);
      const l = cur.layout;
      const i = ring.indexOf(id);
      // The paddle as a part of its lane, 0..1 clockwise.
      const lane = l.shape === 'circle' ? TAU / l.ring.length : RADIUS * 2;
      const mid =
        l.shape === 'circle'
          ? (padAt(l, i, u) - laneMid(l, i)) / lane + 0.5
          : ((i === 0 ? 1 : -1) * padAt(l, i, u)) / lane + 0.5;
      const half = padHalf(l) / lane;
      const cap = (PAD_T * 0.5) / (l.shape === 'circle' ? lane * RADIUS : lane);
      const path = () => {
        lanePath(g, cur, id, mid - half + cap, mid + half - cap, RADIUS - PAD_T / 2, renderAt);
      };
      g.lineCap = 'round';
      for (const [dy, color, width] of [
        [0.75, 'rgba(0,0,0,0.4)', PAD_T],
        [RAISE, shade(c, -0.55), PAD_T],
        [0, shade(c, 0.18), PAD_T],
        [-0.09, 'rgba(255,255,255,0.7)', PAD_T * 0.24],
      ] as const) {
        g.save();
        g.translate(0, dy);
        g.beginPath();
        path();
        g.strokeStyle = color;
        g.lineWidth = width;
        g.stroke();
        g.restore();
      }
      const m = lanePoint(cur, id, mid, RADIUS - PAD_T / 2, renderAt);
      if (m) stampGlow(g, colorOf(id), m[0], m[1], 2.1, 0.5);
    }
    g.globalAlpha = 1;
  }

  // The posts.
  const post = postR(ring.length);
  if (cur.moment !== 'end')
    for (const id of ring) {
      const p = lanePoint(cur, id, 0, RADIUS - 0.05, renderAt);
      const q = square ? lanePoint(cur, id, 1, RADIUS - 0.05, renderAt) : null;
      for (const at of [p, q]) {
        if (!at) continue;
        g.fillStyle = '#3a3f66';
        disc(g, at[0], at[1] + RAISE, post + 0.06);
        g.fillStyle = '#c9d2f5';
        disc(g, at[0], at[1], post + 0.06);
        g.fillStyle = '#ffffff';
        disc(g, at[0] - 0.1, at[1] - 0.12, post * 0.4);
      }
    }

  // The arrow before the serve: it grows toward whoever gets the ball.
  if (cur.moment === 'aim') {
    const total = cur.momentUntil - cur.momentAt;
    const k = Math.max(0, Math.min(1, (now - cur.momentAt) / Math.max(1, total)));
    g.save();
    g.rotate(cur.dir);
    const len = 1.6 + 3.4 * Math.min(1, k * 1.5);
    const pulse = 0.75 + 0.25 * Math.sin(now / 90);
    for (const [dy, color] of [
      [0.25, 'rgba(0,0,0,0.4)'],
      [0, `rgba(255,221,87,${pulse})`],
    ] as const) {
      g.save();
      g.rotate(-cur.dir);
      g.translate(0, dy);
      g.rotate(cur.dir);
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0.8, -0.24);
      g.lineTo(len, -0.24);
      g.lineTo(len, -0.75);
      g.lineTo(len + 1.3, 0);
      g.lineTo(len, 0.75);
      g.lineTo(len, 0.24);
      g.lineTo(0.8, 0.24);
      g.closePath();
      g.fill();
      g.restore();
    }
    g.restore();
  }

  // The ball, its trail and its shadow.
  if (cur.moment === 'aim' || cur.moment === 'play' || cur.moment === 'miss') {
    const flying = cur.moment !== 'aim';
    const from = prev && prev.moment !== 'aim' && flying ? prev.ball : cur.ball;
    const x = lerp(from.x, cur.ball.x, t);
    const y = lerp(from.y, cur.ball.y, t);
    if (!flying) trail = [];
    else trail.push({ x, y, at: now });
    trail = trail.filter((p) => now - p.at < 260);
    const hot = cur.heat > 1.75 ? '#ff5a36' : cur.heat > 1.35 ? '#ffb02e' : '#8ff0ff';
    const fade = cur.moment === 'miss' ? Math.max(0, 1 - (now - cur.momentAt) / 500) : 1;
    for (const p of trail) {
      const k = 1 - (now - p.at) / 260;
      g.globalAlpha = 0.4 * k * k * fade;
      g.fillStyle = hot;
      disc(g, p.x, p.y, BALL_R * (0.35 + 0.6 * k));
    }
    g.globalAlpha = fade;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    disc(g, x, y + 0.5, BALL_R, BALL_R * 0.8);
    stampGlow(g, hot, x, y, 1.7, 0.9);
    g.fillStyle = shade(hot, 0.55);
    disc(g, x, y, BALL_R);
    g.fillStyle = '#ffffff';
    disc(g, x - 0.08, y - 0.1, BALL_R * 0.55);
    g.globalAlpha = 1;
  }
  g.restore();
  bits.draw(g, now);
}

/** Where a player's name goes: the way out of the middle of their lane. */
export function tagPlace(w: PublicPongWorld, id: string): Pt | null {
  const i = w.layout.ring.indexOf(id);
  return i < 0 ? null : onLane(w.layout, i, 0.5, RADIUS + 0.95);
}
