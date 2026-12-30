import type { PublicBrawler, PublicBrawlWorld } from '@/lib/protocol';
import {
  BRAWL_ARC_DEG,
  BRAWL_DASH,
  BRAWL_PUNCH,
  BRAWL_PUSH,
  BRAWL_RADIUS,
  BRAWL_REACH,
} from '@/lib/economy/config';
import { punchPhase } from '@/lib/games/brawl/engine';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';
import { drawNameTags } from './names';

/**
 * Stage 16, "זירת מכות": a round stone arena floating over a stadium at night. The
 * camera looks down at an angle: the floor is squashed (`TILT`), the rock has a thick
 * side that tapers below, and whatever stands on it stands up. The floor and the
 * stadium are painted once; the edge, the falling stones, the boxers and the effects
 * are drawn every frame. Positions on the floor are the engine's.
 *
 * Drawing space: one engine unit is `U` pixels, scaled as a whole by the camera, which
 * slowly comes closer as the arena shrinks.
 */

const U = 18;
const TILT = 0.61;
const R0 = BRAWL_RADIUS[0][1];
/** Thickness of the rock at the edge, in drawing pixels. */
const ROCK = 46;

const bits = new Bits();
const shake = new Shake();
const seenHits = new Seen();
const seenFalls = new Seen(1500);

interface Stone {
  x: number;
  y: number;
  size: number;
  spin: number;
  born: number;
  drift: number;
  tone: number;
}
let stones: Stone[] = [];
let lastStone = 0;
/** The camera: the radius it frames, eased. */
let view = 0;
let drawnAt = 0;
let flashAt = 0;
let pows: Array<{ x: number; y: number; at: number; power: number; color: string }> = [];
/** The last hit each player took (when, how hard): the flight is drawn from it. */
const taken = new Map<string, { at: number; power: number }>();
/** Where each dashing player was a moment ago. */
const trails = new Map<string, Array<{ x: number; y: number; at: number }>>();

export function resetBrawlFx() {
  bits.clear();
  seenHits.reset();
  seenFalls.reset();
  stones = [];
  pows = [];
  view = 0;
  taken.clear();
  trails.clear();
}

/** Percent colours: calm, warm, burning. */
export const pctColor = (pct: number) =>
  pct < 30 ? '#ffffff' : pct < 60 ? '#ffe066' : pct < 100 ? '#ff9a3d' : '#ff3b4e';

let floor: HTMLCanvasElement | null = null;

/** The floor from straight above, painted once: stone slabs in rings, a glove in the middle. */
function floorOf(): HTMLCanvasElement {
  if (floor) return floor;
  const S = 1500;
  const [c, g] = canvasOf(S, S);
  const m = S / 2;
  const k = m / R0;
  const base = g.createRadialGradient(m * 0.8, m * 0.7, 40, m, m, m);
  base.addColorStop(0, '#8d7bd6');
  base.addColorStop(0.55, '#6353ad');
  base.addColorStop(1, '#43357f');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  // Slabs: every ring is cut into stones, each in its own tone, with a lit upper edge.
  const rings = [3, 6, 8.6, 11.3, 14];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 1; i < rings.length; i++) {
    const n = 8 + i * 6;
    const turn = rnd() * 6;
    for (let j = 0; j < n; j++) {
      const a = turn + (j / n) * Math.PI * 2;
      const b = turn + ((j + 1) / n) * Math.PI * 2;
      g.beginPath();
      g.arc(m, m, rings[i] * k - 3, a + 0.008, b - 0.008);
      g.arc(m, m, rings[i - 1] * k + 3, b - 0.008, a + 0.008, true);
      g.closePath();
      const t = rnd();
      g.fillStyle = t < 0.5 ? `rgba(255,255,255,${t * 0.16})` : `rgba(15,5,60,${(t - 0.5) * 0.36})`;
      g.fill();
      g.strokeStyle = 'rgba(20,8,60,0.55)';
      g.lineWidth = 5;
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.13)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(m, m, rings[i] * k - 7, a + 0.02, b - 0.02);
      g.stroke();
    }
  }
  // Cracks, more of them toward the edge.
  g.strokeStyle = 'rgba(18,6,50,0.6)';
  g.lineWidth = 4;
  for (let i = 0; i < 26; i++) {
    let a = rnd() * Math.PI * 2;
    let r = (7 + rnd() * 7) * k;
    g.beginPath();
    g.moveTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
    for (let s = 0; s < 4; s++) {
      a += (rnd() - 0.5) * 0.12;
      r += (0.3 + rnd() * 0.5) * k;
      g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
    }
    g.stroke();
  }
  // The middle: a painted ring with a star.
  g.fillStyle = 'rgba(255,190,70,0.20)';
  disc(g, m, m, 2.9 * k);
  g.strokeStyle = '#ffcf5c';
  g.lineWidth = 12;
  g.beginPath();
  g.arc(m, m, 2.9 * k, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(255,215,110,0.85)';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = (i % 2 ? 0.95 : 2.1) * k;
    g.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  // Painted rings where the arena will be later: where it is safe, at a glance.
  for (const r of [6]) {
    g.strokeStyle = 'rgba(120,235,255,0.45)';
    g.lineWidth = 7;
    g.setLineDash([26, 20]);
    g.beginPath();
    g.arc(m, m, r * k, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
  floor = c;
  return c;
}

let back: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The stadium at night around and below the arena: stands, crowd, floodlights, mist. */
function backOf(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (back?.key === key) return back.canvas;
  const [c, g] = canvasOf(w, h);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1b0f45');
  sky.addColorStop(0.45, '#2a1260');
  sky.addColorStop(1, '#07030f');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cx = w / 2;
  // Rows of the stand: ellipses of little heads, farther rows darker.
  const colors = ['#ff5f7e', '#ffd166', '#5ad1ff', '#9b7bff', '#7cf2a8', '#ffffff'];
  for (let row = 0; row < 9; row++) {
    const rx = w * (0.74 - row * 0.027);
    const ry = h * (0.72 - row * 0.034);
    const cy = h * 0.5;
    g.strokeStyle = `rgba(12,4,34,${0.55 - row * 0.03})`;
    g.lineWidth = h * 0.03;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    g.stroke();
    const n = 170;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.02;
      const y = cy + Math.sin(a) * ry;
      if (rnd() < 0.18) continue;
      g.globalAlpha = 0.13 + row * 0.02;
      g.fillStyle = colors[Math.floor(rnd() * colors.length)];
      disc(g, cx + Math.cos(a) * rx, y - 4, h * 0.0075);
    }
  }
  g.globalAlpha = 1;
  // Floodlights in the corners, shining at the arena.
  for (const [x, dir] of [
    [w * 0.05, 1],
    [w * 0.95, -1],
  ]) {
    const beam = g.createLinearGradient(x, 0, x + dir * w * 0.45, h * 0.7);
    beam.addColorStop(0, 'rgba(190,220,255,0.30)');
    beam.addColorStop(1, 'rgba(190,220,255,0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(x - 20, 0);
    g.lineTo(x + 20, 0);
    g.lineTo(x + dir * w * 0.62, h * 0.8);
    g.lineTo(x + dir * w * 0.22, h * 0.95);
    g.closePath();
    g.fill();
    stampGlow(g, '#dfeaff', x, h * 0.02, h * 0.16, 1);
  }
  // The depth under the arena, with a violet mist.
  const pit = g.createRadialGradient(cx, h * 0.62, h * 0.1, cx, h * 0.62, w * 0.5);
  pit.addColorStop(0, 'rgba(4,1,12,0.95)');
  pit.addColorStop(0.7, 'rgba(6,2,18,0.6)');
  pit.addColorStop(1, 'rgba(6,2,18,0)');
  g.fillStyle = pit;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 12; i++)
    stampGlow(
      g,
      i % 2 ? '#5b2fb0' : '#2f5fc0',
      rnd() * w,
      h * (0.86 + rnd() * 0.2),
      h * 0.24,
      0.35,
    );
  back = { key, canvas: c };
  return c;
}

/** The rock under the floor: facets round the front, lit from the left, tapering down. */
function drawRock(g: CanvasRenderingContext2D, R: number) {
  const N = 44;
  const deep = (i: number) =>
    ROCK * (0.9 + 0.55 * Math.abs(Math.sin(i * 2.3)) + 0.3 * Math.sin(i * 5.1));
  for (let i = -2; i < N + 2; i++) {
    const a = (i / N) * Math.PI;
    const b = ((i + 1.06) / N) * Math.PI;
    const mid = (a + b) / 2;
    const light = 0.5 - 0.5 * Math.cos(mid + 0.35);
    g.beginPath();
    g.moveTo(Math.cos(a) * R, Math.sin(a) * R * TILT);
    g.lineTo(Math.cos(b) * R, Math.sin(b) * R * TILT);
    g.lineTo(Math.cos(b) * R * 0.86, Math.sin(b) * R * TILT * 0.86 + deep(i + 1));
    g.lineTo(Math.cos(a) * R * 0.86, Math.sin(a) * R * TILT * 0.86 + deep(i));
    g.closePath();
    g.fillStyle = shade('#6a55b8', -0.62 + light * 0.5);
    g.fill();
  }
  // Layers in the stone.
  for (const [k, y, al] of [
    [0.985, 9, 0.5],
    [0.95, 22, 0.35],
  ]) {
    g.strokeStyle = `rgba(15,5,40,${al})`;
    g.lineWidth = 4;
    g.beginPath();
    g.ellipse(0, y, R * k, R * TILT * k, 0, 0.06, Math.PI - 0.06);
    g.stroke();
  }
}

/** A ring on the floor between two radii (drawing pixels). */
function strip(g: CanvasRenderingContext2D, a: number, b: number) {
  g.beginPath();
  g.ellipse(0, 0, b, b * TILT, 0, 0, Math.PI * 2);
  g.ellipse(0, 0, a, a * TILT, 0, 0, Math.PI * 2, true);
  g.fill();
}

/** A slice of the floor in front of somebody (the reach of a punch). */
function wedge(g: CanvasRenderingContext2D, dir: number, r: number) {
  const half = (BRAWL_ARC_DEG * Math.PI) / 180;
  g.beginPath();
  g.moveTo(0, 0);
  for (let i = 0; i <= 12; i++) {
    const a = dir - half + (half * 2 * i) / 12;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r * TILT);
  }
  g.closePath();
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A boxer at (0, 0): headgear, a vest, shorts and two big gloves. */
function drawBoxer(
  g: CanvasRenderingContext2D,
  p: PublicBrawler,
  color: string,
  now: number,
  o: { punch: number; hurt: boolean; moving: boolean },
) {
  const c = Math.cos(p.dir);
  const s = Math.sin(p.dir);
  const suit = o.hurt ? '#ffffff' : color;
  const step = o.moving ? Math.sin(now / 58 + p.seat) : 0;
  const bob = o.moving ? Math.abs(step) * 2.5 : Math.sin(now / 230 + p.seat) * 1.2;
  const phase = punchPhase(p.punch);
  // The body leans into the punch, and back before it.
  const lean = phase === 'windup' ? -4 : phase === 'active' ? 6 : 0;
  const lx = c * lean;

  // Shoes.
  g.fillStyle = '#1b1030';
  disc(g, -7, 2 - Math.max(0, step) * 6, 6.5, 4.8);
  disc(g, 7, 2 - Math.max(0, -step) * 6, 6.5, 4.8);
  g.fillStyle = '#ffffff';
  g.fillRect(-11, -1 - Math.max(0, step) * 6, 8, 1.8);
  g.fillRect(3, -1 - Math.max(0, -step) * 6, 8, 1.8);

  const by = -5 - bob;
  // Where the gloves are: in guard, or the right one on its way.
  let reach = 17;
  let back = 0.62;
  let size = 8.4;
  if (phase === 'windup') {
    const k = Math.min(1, o.punch / BRAWL_PUNCH.windup);
    reach = lerp(17, 21, k);
    back = lerp(0.62, 2.35, k);
    size = lerp(8.4, 10.5, k);
  } else if (phase === 'active') {
    reach = 36;
    back = 0;
    size = 13.5;
  } else if (phase === 'recovery') {
    const k = Math.min(
      1,
      (o.punch - BRAWL_PUNCH.windup - BRAWL_PUNCH.active) / BRAWL_PUNCH.recovery,
    );
    reach = lerp(36, 17, k);
    back = lerp(0, 0.62, k);
    size = lerp(12.5, 8.4, k);
  }
  const glove = (a: number, d: number, r: number) => {
    const x = lx + Math.cos(a) * d;
    const y = by - 15 + Math.sin(a) * d * TILT;
    // The arm.
    g.strokeStyle = '#e2ab80';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(lx + Math.cos(a) * 8, by - 17 + Math.sin(a) * 5);
    g.lineTo(x, y);
    g.stroke();
    g.lineCap = 'butt';
    const gl = g.createRadialGradient(x - r * 0.35, y - r * 0.45, 1, x, y, r);
    gl.addColorStop(0, '#ffffff');
    gl.addColorStop(0.3, shade(suit, 0.35));
    gl.addColorStop(1, shade(suit, -0.4));
    g.fillStyle = gl;
    disc(g, x, y, r, r * 0.92);
    g.strokeStyle = 'rgba(15,5,30,0.75)';
    g.lineWidth = 2;
    g.stroke();
    // The cuff.
    g.fillStyle = '#fff';
    disc(g, x - Math.cos(a) * r * 0.85, y - Math.sin(a) * r * 0.6, r * 0.34);
  };
  const right = () => glove(p.dir + back, reach, size);
  const left = () => glove(p.dir - 0.62, 16, 8.4);
  const rightBehind = Math.sin(p.dir + back) < -0.15;
  const leftBehind = Math.sin(p.dir - 0.62) < -0.15;
  if (rightBehind) right();
  if (leftBehind) left();

  // Shorts, then the vest, lit from the left.
  g.fillStyle = '#f4f1ff';
  roundRect(g, lx * 0.4 - 12, by - 9, 24, 12, 5);
  g.fill();
  g.fillStyle = shade(suit, -0.3);
  g.fillRect(lx * 0.4 - 12, by - 9, 24, 3);
  const vest = g.createLinearGradient(lx - 14, 0, lx + 14, 0);
  vest.addColorStop(0, shade(suit, 0.35));
  vest.addColorStop(0.5, suit);
  vest.addColorStop(1, shade(suit, -0.45));
  g.fillStyle = vest;
  roundRect(g, lx - 13.5, by - 27, 27, 21, 9);
  g.fill();
  g.strokeStyle = 'rgba(15,5,30,0.6)';
  g.lineWidth = 2;
  g.stroke();

  // Head: a face in headgear of the player's colour, eyes where they look.
  const hx = lx * 1.3;
  const hy = by - 36;
  g.fillStyle = o.hurt ? '#fff' : shade(suit, -0.08);
  disc(g, hx, hy, 14.5);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.45)';
  disc(g, hx - 5, hy - 8, 5, 3);
  if (s > -0.6) {
    const fx = hx + c * 4.5;
    const fy = hy + 1.5 + s * 1.5;
    const skin = g.createRadialGradient(fx - 3, fy - 4, 1, fx, fy, 11);
    skin.addColorStop(0, '#ffe6c9');
    skin.addColorStop(1, '#dc9f72');
    g.fillStyle = o.hurt ? '#ffffff' : skin;
    disc(g, fx, fy, 9.6 * Math.max(0.55, Math.min(1, 0.7 + Math.abs(s) * 0.4)), 9);
    for (const side of [-1, 1]) {
      const ex = fx + c * 2.5 + side * 3.9 * Math.max(0.35, Math.abs(s));
      if (p.stun > 0) {
        // Seeing stars: crossed eyes.
        g.strokeStyle = '#1a0f22';
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(ex - 2, fy - 2.6);
        g.lineTo(ex + 2, fy + 1.4);
        g.moveTo(ex + 2, fy - 2.6);
        g.lineTo(ex - 2, fy + 1.4);
        g.stroke();
      } else {
        g.fillStyle = '#fff';
        disc(g, ex, fy - 0.6, 2.8, 3.3);
        g.fillStyle = '#1a0f22';
        disc(g, ex + c * 1.1, fy - 0.2 + s * 0.8, 1.6);
      }
    }
    // Angry eyebrows while a fist is on its way.
    if (phase === 'windup' || phase === 'active') {
      g.strokeStyle = '#3a1c14';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(fx - 6, fy - 6.5);
      g.lineTo(fx - 1, fy - 4);
      g.moveTo(fx + 6, fy - 6.5);
      g.lineTo(fx + 1, fy - 4);
      g.stroke();
    }
  }
  if (!leftBehind) left();
  if (!rightBehind) right();
}

/** Everything that falls into the pit: the stones of the edge. */
function drawStones(g: CanvasRenderingContext2D, now: number, front: boolean) {
  for (const s of stones) {
    if (s.y > 0 !== front) continue;
    const age = (now - s.born) / 1000;
    const y = s.y + age * age * 330;
    g.save();
    g.globalAlpha = Math.max(0, 1 - age / 1.6);
    g.translate(s.x + s.drift * age, y);
    g.rotate(s.spin * age);
    g.fillStyle = shade('#6a55b8', -0.45 + s.tone * 0.35);
    g.beginPath();
    g.moveTo(-s.size, -s.size * 0.5);
    g.lineTo(s.size * 0.4, -s.size * 0.8);
    g.lineTo(s.size, s.size * 0.2);
    g.lineTo(-s.size * 0.2, s.size * 0.8);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(-s.size * 0.7, -s.size * 0.6, s.size, 2);
    g.restore();
  }
}

export function drawBrawl(d: DrawCtx<PublicBrawlWorld>) {
  const { g, w: cw, h: ch, cur, prev, t, now, colorOf, nameOf } = d;
  const same = !!prev && prev.round === cur.round;
  const radius = same ? lerp(prev!.radius, cur.radius, t) : cur.radius;
  const R = radius * U;

  // --- the camera: frames the arena, a little of the dark around it, never too close ------------
  const dt = Math.min(0.1, Math.max(0, (now - drawnAt) / 1000));
  drawnAt = now;
  const want = Math.max(7, radius + 0.5);
  if (!view || want > view + 3) view = want;
  view += (want - view) * (1 - Math.exp(-dt * 1.8));
  const V = view * U;
  const top = 54;
  const bottom = 56;
  const z = Math.min(cw / (V * 2 + 20), ch / (V * TILT * 2 + top + bottom));

  // --- what just happened --------------------------------------------------------------------------
  seenHits.each(cur.hits, now, (h) => {
    const x = h.x * U;
    const y = h.y * U * TILT;
    const color = colorOf(h.by);
    taken.set(h.to, { at: h.at, power: h.power });
    pows.push({ x, y, at: now, power: h.power, color });
    bits.burst(now, x, y, Math.round(10 + h.power * 0.5), ['#ffffff', '#ffe066', color], {
      speed: 120 + h.power * 5,
      up: 170 + h.power * 3,
      size: 4 + h.power * 0.08,
      life: 600,
    });
    // The small ones do not shake the screen, so the big ones mean something.
    if (h.power > BRAWL_PUSH * 1.9) shake.hit(Math.min(13, h.power * 0.22), now);
  });
  seenFalls.each(cur.events, now, (e) => {
    const x = e.x * U;
    const y = e.y * U * TILT;
    bits.burst(now, x, y, 46, [colorOf(e.victim), '#ffffff', '#ffe066'], {
      speed: 280,
      up: 420,
      size: 7,
      life: 1000,
    });
    shake.hit(10, now);
    if (e.killer) flashAt = now;
  });
  pows = pows.filter((p) => now - p.at < 420);

  // Stones break off the edge while it moves in.
  stones = stones.filter((s) => now - s.born < 1600);
  const shrinking = cur.moment === 'fight' && cur.next < cur.radius - 0.01;
  if (shrinking && cur.radius < R0 && now - lastStone > 45) {
    lastStone = now;
    const a = Math.random() * Math.PI * 2;
    stones.push({
      x: Math.cos(a) * R,
      y: Math.sin(a) * R * TILT,
      size: 4 + Math.random() * 8,
      spin: (Math.random() - 0.5) * 8,
      born: now,
      drift: Math.cos(a) * 26,
      tone: Math.random(),
    });
  }

  const [sx, sy] = shake.offset(now);
  g.save();
  g.drawImage(backOf(cw, ch), 0, 0, cw, ch);
  g.translate(cw / 2 + sx, ch / 2 + ((top - bottom) / 2) * z + sy);
  g.scale(z, z);

  // Whoever fell over the far edge goes down behind the rock.
  const falling = cur.players.filter((p) => p.outAt !== null && now - p.outAt < 1500);
  const fall = (p: PublicBrawler) => {
    const age = (now - p.outAt!) / 1000;
    const len = Math.hypot(p.kx, p.ky);
    const out = Math.hypot(p.x, p.y) || 1;
    // Flying on with the push; whoever just stepped off tips over the edge.
    const vx = len > 3 ? p.kx * 0.7 : (p.x / out) * 4;
    const vy = len > 3 ? p.ky * 0.7 : (p.y / out) * 4;
    const x = (p.x + vx * Math.min(age, 0.9)) * U;
    const y = (p.y + vy * Math.min(age, 0.9)) * U * TILT;
    const zed = 40 * age - 300 * age * age;
    const k = Math.max(0.2, 1 - age * 0.45);
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, 2.2 - age * 1.7));
    g.translate(x, y - zed - 20);
    g.rotate((vx >= 0 ? 1 : -1) * age * 8);
    g.scale(k, k);
    g.translate(0, 20);
    drawBoxer(g, { ...p, punch: 0, stun: 5 }, colorOf(p.id), now, {
      punch: 0,
      hurt: false,
      moving: true,
    });
    g.restore();
  };
  drawStones(g, now, false);
  for (const p of falling) if (p.y <= 0) fall(p);

  if (R > 4) {
    // A light under the rock, the rock, the floor.
    stampGlow(g, '#7b4dff', 0, R * TILT * 0.75 + ROCK, R * 1.05, 0.5);
    drawRock(g, R);
    g.save();
    g.beginPath();
    g.ellipse(0, 0, R, R * TILT, 0, 0, Math.PI * 2);
    g.clip();
    const F = R0 * U;
    g.drawImage(floorOf(), -F, -F * TILT, F * 2, F * 2 * TILT);
    // Spotlights sweeping slowly over the floor.
    for (const k of [0, 1])
      stampGlow(
        g,
        k ? '#7ad8ff' : '#ff8ad1',
        Math.cos(now / 2600 + k * 3) * R * 0.5,
        Math.sin(now / 3300 + k * 2) * R * TILT * 0.5,
        R * 0.55,
        0.28,
      );
    // What falls next, blinking, with the line it will stop at.
    if (cur.moment === 'fight' && cur.next < cur.radius - 0.01) {
      const N = Math.max(0, cur.next * U);
      const blink = 0.3 + 0.24 * Math.sin(now / 90);
      g.fillStyle = `rgba(255,50,70,${blink})`;
      strip(g, N, R);
      g.strokeStyle = 'rgba(255,225,140,0.95)';
      g.lineWidth = 2.5;
      g.setLineDash([10, 8]);
      g.beginPath();
      g.ellipse(0, 0, N, N * TILT, 0, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.restore();
    // The glowing edge.
    const danger = cur.moment === 'fight' && cur.next < cur.radius - 0.01;
    const edge = danger ? '#ff4d5e' : '#7ae7ff';
    for (const [lw, al] of [
      [13, 0.18],
      [7, 0.4],
      [3, 1],
    ]) {
      g.globalAlpha = al;
      g.strokeStyle = al === 1 ? '#ffffff' : edge;
      g.lineWidth = lw;
      g.beginPath();
      g.ellipse(0, 0, R, R * TILT, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  // --- the players ---------------------------------------------------------------------------------
  const before = new Map(same ? prev!.players.map((p) => [p.id, p]) : []);
  const winner = cur.moment === 'table' ? cur.players.find((p) => p.alive) : undefined;
  const people = cur.players
    .filter((p) => p.alive)
    .map((p) => {
      const q = before.get(p.id);
      const near = q && q.alive && Math.hypot(q.x - p.x, q.y - p.y) < 3;
      return {
        p,
        x: (near ? lerp(q.x, p.x, t) : p.x) * U,
        y: (near ? lerp(q.y, p.y, t) : p.y) * U * TILT,
        punch: p.punch ? p.punch - 1 + t : 0,
      };
    })
    .sort((a, b) => a.y - b.y);

  // On the floor first: shadows, colour rings, the arc of a punch that is coming.
  for (const { p, x, y, punch } of people) {
    const color = colorOf(p.id);
    g.save();
    g.translate(x, y);
    g.fillStyle = 'rgba(12,4,40,0.5)';
    disc(g, 4, 4, 20, 11);
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(0, 2, 21, 21 * TILT, 0, 0, Math.PI * 2);
    g.stroke();
    // The dash, filling up again.
    if (p.dashReadyAt > now) {
      const k = 1 - (p.dashReadyAt - now) / ((BRAWL_DASH.cooldown * 1000) / 30);
      g.strokeStyle = 'rgba(12,4,40,0.8)';
      g.lineWidth = 3.4;
      g.beginPath();
      g.ellipse(0, 2, 21, 21 * TILT, 0, -Math.PI / 2 + k * Math.PI * 2, Math.PI * 1.5);
      g.stroke();
    }
    const phase = punchPhase(p.punch);
    if (phase === 'windup' || phase === 'active') {
      const k = phase === 'active' ? 1 : Math.min(1, punch / BRAWL_PUNCH.windup);
      wedge(g, p.dir, BRAWL_REACH * U);
      g.fillStyle =
        phase === 'active' ? 'rgba(255,255,255,0.6)' : `rgba(255,255,255,${0.12 + k * 0.2})`;
      g.fill();
      g.strokeStyle = phase === 'active' ? '#fff' : 'rgba(255,255,255,0.75)';
      g.lineWidth = 2;
      g.stroke();
      if (phase === 'windup') {
        wedge(g, p.dir, BRAWL_REACH * U * k);
        g.fillStyle = 'rgba(255,120,90,0.35)';
        g.fill();
      }
    }
    g.restore();
  }

  if (winner) {
    const w = people.find((q) => q.p === winner)!;
    const beam = g.createLinearGradient(0, w.y - 330, 0, w.y);
    beam.addColorStop(0, 'rgba(255,230,140,0)');
    beam.addColorStop(1, 'rgba(255,230,140,0.5)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(w.x - 24, w.y - 330);
    g.lineTo(w.x + 24, w.y - 330);
    g.lineTo(w.x + 46, w.y);
    g.ellipse(w.x, w.y, 46, 46 * TILT, 0, 0, Math.PI);
    g.lineTo(w.x - 46, w.y);
    g.fill();
  }

  for (const { p, x, y, punch } of people) {
    const color = colorOf(p.id);
    // The dash leaves three fading images.
    const trail = trails.get(p.id) ?? [];
    if (p.dash > 0) trail.push({ x, y, at: now });
    while (trail.length && now - trail[0].at > 210) trail.shift();
    trails.set(p.id, trail);
    for (let i = 0; i < 3 && trail.length > 2; i++) {
      const gh = trail[Math.floor((trail.length - 1) * (i / 3))];
      g.save();
      g.globalAlpha = 0.14 + i * 0.09;
      g.translate(gh.x, gh.y);
      drawBoxer(g, p, color, now, { punch: 0, hurt: false, moving: true });
      g.restore();
    }
    const hit = taken.get(p.id);
    const age = hit ? now - hit.at : Infinity;
    const speed = Math.hypot(p.kx, p.ky);
    const flown = hit ? Math.max(0, Math.min(1, 1 - speed / hit.power)) : 1;
    // A hard hit lifts them off the floor and turns them round, more turns the harder.
    const air = hit && speed > 0 ? Math.sin(Math.PI * flown) * Math.min(30, hit.power * 0.6) : 0;
    const turns = hit && hit.power > BRAWL_PUSH * 1.7 ? Math.min(3, Math.round(hit.power / 20)) : 0;
    const side = p.kx >= 0 ? 1 : -1;
    const spin =
      speed > 0
        ? turns
          ? side * flown * turns * Math.PI * 2
          : side * Math.min(0.45, speed * 0.03)
        : 0;
    // Frozen on the hit: a small tremble.
    const tremble = p.freeze > 0 && p.stun > 0 ? Math.sin(now / 9) * 2.5 : 0;
    g.save();
    g.translate(x + tremble, y - air);
    if (spin) {
      g.translate(0, -22);
      g.rotate(spin);
      g.translate(0, 22);
    }
    drawBoxer(g, p, color, now, { punch, hurt: age < 110, moving: p.moving });
    g.restore();
    // Dizzy stars.
    if (p.stun > 6 && !turns)
      for (let i = 0; i < 3; i++) {
        const a = now / 160 + (i * Math.PI * 2) / 3;
        g.fillStyle = '#ffe066';
        g.font = `900 11px ${uiFont()}`;
        g.textAlign = 'center';
        g.fillText('★', x + Math.cos(a) * 17, y - 58 + Math.sin(a) * 5);
      }
  }

  // --- hits: a star, a ring on the floor ---------------------------------------------------------------
  for (const p of pows) {
    const k = (now - p.at) / 420;
    const big = Math.min(2.2, 0.7 + p.power / 26);
    g.globalAlpha = 1 - k;
    g.strokeStyle = p.color;
    g.lineWidth = 6 * (1 - k) + 1;
    g.beginPath();
    g.ellipse(p.x, p.y, 60 * k * big, 60 * k * big * TILT, 0, 0, Math.PI * 2);
    g.stroke();
    if (k < 0.5) {
      const r = 26 * big * (0.6 + k);
      for (const [scale, fill] of [
        [1, '#ffffff'],
        [0.68, '#ffd23f'],
      ] as const) {
        g.fillStyle = fill;
        g.beginPath();
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI) / 8 + p.at;
          const q = (i % 2 ? 0.45 : 1) * r * scale;
          g.lineTo(p.x + Math.cos(a) * q, p.y - 18 + Math.sin(a) * q);
        }
        g.closePath();
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  drawStones(g, now, true);
  for (const p of falling) if (p.y > 0) fall(p);
  bits.draw(g, now);

  // --- names and percents, always on top --------------------------------------------------------------------
  g.textAlign = 'center';
  g.lineJoin = 'round';
  for (const { p, x, y } of people) {
    const s = Math.max(1, 1.55 / z);
    const hit = taken.get(p.id);
    const jump = hit && now - hit.at < 260 ? 1 + 0.5 * (1 - (now - hit.at) / 260) : 1;
    const size = (17 + Math.min(9, p.pct / 12)) * s;
    g.textBaseline = 'top';
    g.save();
    g.translate(x, y + 15 + size / 2);
    g.scale(jump, jump);
    g.font = `900 ${size}px ${uiFont()}`;
    g.lineWidth = 5 * s;
    g.strokeStyle = 'rgba(14,4,34,0.92)';
    g.textBaseline = 'middle';
    g.direction = 'ltr';
    g.strokeText(`${p.pct}%`, 0, 0);
    g.fillStyle = pctColor(p.pct);
    g.fillText(`${p.pct}%`, 0, 0);
    g.restore();
    g.font = `800 ${14.5 * s}px ${uiFont()}`;
    g.textBaseline = 'top';
    const name = (p.asleep ? '💤 ' : '') + nameOf(p.id);
    g.lineWidth = 3.6 * s;
    g.strokeStyle = 'rgba(14,4,34,0.9)';
    g.strokeText(name, x, y + 16 + size);
    g.fillStyle = shade(colorOf(p.id), 0.45);
    g.fillText(name, x, y + 16 + size);
  }
  if (winner) {
    const w = people.find((q) => q.p === winner)!;
    g.font = '30px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = '#000';
    g.fillText('👑', w.x, w.y - 74 + Math.sin(now / 240) * 4);
  }
  // K.O. where somebody left the arena.
  for (const e of cur.events) {
    const k = (now - e.at) / 1100;
    if (k < 0 || k > 1) continue;
    const pop = k < 0.15 ? 0.4 + (k / 0.15) * 0.8 : 1.2 - Math.min(0.2, k * 0.4);
    // Kept on the screen, even when they flew far.
    const ex = Math.max(-V * 0.86, Math.min(V * 0.86, e.x * U));
    const ey = Math.max(-V * TILT * 0.8, Math.min(V * TILT * 0.86, e.y * U * TILT));
    g.save();
    g.globalAlpha = Math.min(1, (1 - k) * 2.5);
    g.translate(ex, ey - 30 - k * 26);
    g.rotate(-0.12);
    g.scale(pop, pop);
    g.font = `900 34px ${uiFont()}`;
    g.textBaseline = 'middle';
    g.direction = 'ltr';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(20,4,34,0.95)';
    g.strokeText(e.killer ? 'K.O!' : 'OUT', 0, 0);
    g.fillStyle = e.killer ? '#ffd23f' : '#cfd3ea';
    g.fillText(e.killer ? 'K.O!' : 'OUT', 0, 0);
    g.restore();
  }
  g.restore();

  // A short white flash for a knockout.
  const fl = now - flashAt;
  if (fl >= 0 && fl < 140) {
    g.fillStyle = `rgba(255,255,255,${0.42 * (1 - fl / 140)})`;
    g.fillRect(0, 0, cw, ch);
  }
}
