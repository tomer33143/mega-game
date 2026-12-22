import type { PublicSnakeWorld } from '@/lib/protocol';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, glow, shade, stampGlow } from './fx2d';

/**
 * Stage 11: the snake arena on a 2D canvas. The background (grid and glowing walls)
 * is drawn once per size into an offscreen canvas; each frame draws food, bodies
 * (a few stroked paths each: cheap even at 8 long snakes) and names. In 2.5D: the
 * arena is a slab floating in the dark with standing walls, the food is glass candy
 * that bobs over its shadow, and a snake is a round tube lit from above. The camera zooms
 * in when the snakes are close together and out as they spread, never past the
 * whole arena.
 */

const FOOD_COLORS = ['#ffcc33', '#39ff88', '#4da3ff', '#ff5fa2', '#c38bff'];

/** Height of the arena's walls and of the slab it stands on, in arena units. */
const WALL = 34;
const SLAB = 90;

const bits = new Bits();
const shake = new Shake();
const deaths = new Seen();
const lengths = new Map<string, number>();

let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The floor: bevelled hexagon tiles lit from the middle, some of them glowing. */
function background(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (bg?.key === key) return bg.canvas;
  const [c, g] = canvasOf(w, h);
  const grad = g.createRadialGradient(w / 2, h * 0.42, 60, w / 2, h / 2, w * 0.68);
  grad.addColorStop(0, '#2b2a6e');
  grad.addColorStop(0.55, '#191a4a');
  grad.addColorStop(1, '#0c0d2a');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const R = 46;
  const dx = R * Math.sqrt(3);
  const dy = R * 1.5;
  const hex = (cx: number, cy: number, r: number) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
  };
  let row = 0;
  for (let y = 0; y < h + R; y += dy, row++) {
    let col = 0;
    for (let x = row % 2 ? dx / 2 : 0; x < w + R; x += dx, col++) {
      // A fixed pattern, so the floor never changes between two screens.
      const n = (row * 73 + col * 151 + ((row * col) % 7) * 31) % 97;
      g.save();
      g.translate(0, 3);
      hex(x, y, R - 3);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fill();
      g.restore();
      hex(x, y, R - 4);
      const lit = g.createLinearGradient(x, y - R, x, y + R);
      lit.addColorStop(0, 'rgba(160,170,255,0.15)');
      lit.addColorStop(1, 'rgba(60,60,160,0.03)');
      g.fillStyle = lit;
      g.fill();
      if (n < 6) {
        hex(x, y, R - 8);
        g.fillStyle = ['rgba(255,95,162,0.13)', 'rgba(77,163,255,0.14)', 'rgba(57,255,136,0.10)'][
          n % 3
        ];
        g.fill();
      }
    }
  }
  // The walls' shadow on the floor, longer under the top wall.
  const edge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: [number, number, number, number],
  ) => {
    const e = g.createLinearGradient(x0, y0, x1, y1);
    e.addColorStop(0, 'rgba(0,0,0,0.55)');
    e.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = e;
    g.fillRect(...r);
  };
  edge(0, 0, 0, 90, [0, 0, w, 90]);
  edge(0, 0, 46, 0, [0, 0, 46, h]);
  edge(w, 0, w - 46, 0, [w - 46, 0, 46, h]);
  bg = { key, canvas: c };
  return c;
}

let foodSprites: HTMLCanvasElement[] | null = null;

/** A glass candy per colour: glow, sphere with a dark belly, and a highlight. 64 px. */
function food(): HTMLCanvasElement[] {
  if (foodSprites) return foodSprites;
  foodSprites = FOOD_COLORS.map((color) => {
    const [c, g] = canvasOf(64, 64);
    g.drawImage(glow(color), 0, 0, 64, 64);
    const s = g.createRadialGradient(27, 25, 1, 32, 32, 15);
    s.addColorStop(0, '#ffffff');
    s.addColorStop(0.28, shade(color, 0.35));
    s.addColorStop(0.7, color);
    s.addColorStop(1, shade(color, -0.45));
    g.fillStyle = s;
    disc(g, 32, 32, 14);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    disc(g, 27, 25, 3.6, 2.6);
    return c;
  });
  return foodSprites;
}

/** The camera, eased between frames. */
let cam = { x: 0, y: 0, z: 0 };

export function drawSnake(d: DrawCtx<PublicSnakeWorld>) {
  const { g, w: cw, h: ch, cur, prev, t, now, colorOf, nameOf } = d;
  const { w: AW, h: AH } = cur.arena;

  // --- camera: fit the living snakes, never wider than the arena -------------------------
  const fitAll = Math.min(cw / (AW + 60), ch / (AH + 110));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of cur.snakes)
    if (s.alive) {
      minX = Math.min(minX, s.pts[0]);
      maxX = Math.max(maxX, s.pts[0]);
      minY = Math.min(minY, s.pts[1]);
      maxY = Math.max(maxY, s.pts[1]);
    }
  let tx = AW / 2;
  let ty = AH / 2;
  let tz = fitAll;
  if (minX < Infinity) {
    const pad = 420;
    const bw = Math.max(maxX - minX + pad * 2, AW * 0.45);
    const bh = Math.max(maxY - minY + pad * 2, AH * 0.45);
    tz = Math.max(fitAll, Math.min(cw / bw, ch / bh, fitAll * 2));
    tx = (minX + maxX) / 2;
    ty = (minY + maxY) / 2;
  }
  // Keep the view inside the arena (with a little margin to show the wall).
  const halfW = cw / tz / 2;
  const halfH = ch / tz / 2;
  tx =
    AW / 2 +
    Math.max(-1, Math.min(1, (tx - AW / 2) / Math.max(1, AW / 2 - halfW + 40))) *
      Math.max(0, AW / 2 - halfW + 40);
  ty =
    AH / 2 +
    Math.max(-1, Math.min(1, (ty - AH / 2) / Math.max(1, AH / 2 - halfH + 62))) *
      Math.max(0, AH / 2 - halfH + 62);
  if (!cam.z) cam = { x: tx, y: ty, z: tz };
  cam.x += (tx - cam.x) * 0.06;
  cam.y += (ty - cam.y) * 0.06;
  cam.z += (tz - cam.z) * 0.04;

  deaths.each(cur.events, now, (e) => {
    const c = colorOf(e.victim);
    bits.burst(now, e.x, e.y, 46, [c, shade(c, 0.5), '#ffffff'], { speed: 420, up: 380, size: 10 });
    shake.hit(9, now);
  });

  g.save();
  const space = g.createRadialGradient(cw / 2, ch / 2, ch * 0.2, cw / 2, ch / 2, cw * 0.7);
  space.addColorStop(0, '#2a1155');
  space.addColorStop(1, '#070414');
  g.fillStyle = space;
  g.fillRect(0, 0, cw, ch);
  const [kx, ky] = shake.offset(now);
  g.translate(cw / 2 + kx, ch / 2 + ky);
  g.scale(cam.z, cam.z);
  g.translate(-cam.x, -cam.y);

  // The slab the arena stands on (its front side, seen under the bottom wall).
  const front = g.createLinearGradient(0, AH, 0, AH + SLAB);
  front.addColorStop(0, '#5a2a8f');
  front.addColorStop(1, '#140826');
  g.fillStyle = front;
  g.fillRect(-14, AH, AW + 28, SLAB);

  g.drawImage(background(AW, AH), 0, 0);

  const pulse = 0.6 + 0.4 * Math.sin(now / 260);
  const wall = cur.final ? '#ff4040' : '#ff5fa2';

  // --- food: glass candies bobbing over their shadows ---------------------------------------
  const f = cur.food;
  const sprites = food();
  const vx0 = cam.x - halfW * 1.3;
  const vx1 = cam.x + halfW * 1.3;
  const vy0 = cam.y - halfH * 1.3;
  const vy1 = cam.y + halfH * 1.3;
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.beginPath();
  for (let i = 0; i < f.length; i += 3) {
    const x = f[i];
    const y = f[i + 1];
    if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
    const r = f[i + 2] > 1 ? 9 : 6.5;
    g.moveTo(x + r, y + 7);
    g.ellipse(x, y + 7, r, r * 0.5, 0, 0, Math.PI * 2);
  }
  g.fill();
  for (let i = 0; i < f.length; i += 3) {
    const x = f[i];
    const y = f[i + 1];
    if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
    const beat = Math.sin(now / 320 + x * 0.05 + y * 0.03);
    const size = (f[i + 2] > 1 ? 44 : 31) * (cur.final ? 1.25 + 0.12 * beat : 1);
    g.drawImage(
      sprites[((i / 3) | 0) % sprites.length],
      x - size / 2,
      y - size / 2 - 3 - beat * 2.5,
      size,
      size,
    );
  }

  // --- snakes -------------------------------------------------------------------------------
  const prevById = new Map(prev?.snakes.map((s) => [s.id, s]) ?? []);
  const labels: Array<{ x: number; y: number; r: number; id: string; asleep: boolean }> = [];
  // Longest last: big snakes on top.
  const order = [...cur.snakes].filter((s) => s.alive).sort((a, b) => a.len - b.len);
  for (const s of order) {
    const p = prevById.get(s.id);
    const pts = s.pts;
    let hx = pts[0];
    let hy = pts[1];
    const smooth = !!p && p.alive && Math.hypot(p.pts[0] - hx, p.pts[1] - hy) < 40;
    if (smooth) {
      hx = p!.pts[0] + (hx - p!.pts[0]) * t;
      hy = p!.pts[1] + (hy - p!.pts[1]) * t;
    }
    // The whole body slides between the two steps: the head above, the tail here.
    const body = [hx, hy, ...pts.slice(2)];
    if (smooth) {
      const n = p!.pts.length;
      const tx0 = p!.pts[n - 2];
      const ty0 = p!.pts[n - 1];
      const m = pts.length;
      if (Math.hypot(tx0 - pts[m - 2], ty0 - pts[m - 1]) < 40)
        body.push(tx0 + (pts[m - 2] - tx0) * t, ty0 + (pts[m - 1] - ty0) * t);
    }
    const line = chaikin(chaikin(body));
    const color = colorOf(s.id);
    const blink = now - s.born < 1500 && Math.floor(now / 120) % 2 === 0;
    g.globalAlpha = blink ? 0.35 : 1;
    const R = s.r;
    // A bite: the head sparkles.
    const was = lengths.get(s.id);
    if (was !== undefined && s.len > was && s.len - was < 60)
      bits.burst(now, hx, hy, 3, [color, '#fff6b0'], { speed: 130, up: 170, life: 420, size: 4 });
    lengths.set(s.id, s.len);
    // The shadow on the floor, the dark belly, the body, then light along the top.
    g.save();
    g.translate(R * 0.22, R * 0.75);
    tube(g, line, R * 2, 'rgba(0,0,0,0.42)');
    g.restore();
    if (s.boost) stampGlow(g, color, hx, hy, R * 6, 0.75);
    g.save();
    g.translate(0, R * 0.2);
    tube(g, line, R * 2.08, shade(color, -0.55));
    g.restore();
    tube(g, line, R * 1.92, shade(color, -0.12));
    g.setLineDash([R * 0.6, R * 0.9]);
    g.lineDashOffset = -bodyOffset(s.id, line);
    tube(g, line, R * 1.8, shade(color, -0.36), 'butt');
    g.setLineDash([]);
    g.lineDashOffset = 0;
    g.save();
    g.translate(0, -R * 0.26);
    tube(g, line, R * 1.15, `${shade(color, 0.18)}aa`);
    g.translate(0, -R * 0.2);
    tube(g, line, R * 0.42, 'rgba(255,255,255,0.42)');
    g.restore();
    // Head: a little wider than the body, eyes looking where it goes.
    const dir = line.length >= 4 ? Math.atan2(hy - line[3], hx - line[2]) : 0;
    // The head stands a little over the body.
    const hyUp = hy - R * 0.22;
    g.fillStyle = shade(color, -0.5);
    disc(g, hx + Math.cos(dir) * R * 0.1, hy + R * 0.22, R * 1.28, R * 1.18);
    // The tongue flicks now and then.
    if ((now + s.seat * 370) % 1700 < 260) {
      g.save();
      g.translate(hx, hyUp);
      g.rotate(dir);
      g.strokeStyle = '#ff3b5c';
      g.lineWidth = R * 0.2;
      g.beginPath();
      g.moveTo(R, 0);
      g.lineTo(R * 1.9, 0);
      g.lineTo(R * 2.25, -R * 0.28);
      g.moveTo(R * 1.9, 0);
      g.lineTo(R * 2.25, R * 0.28);
      g.stroke();
      g.restore();
    }
    const head = g.createRadialGradient(hx - R * 0.3, hyUp - R * 0.6, R * 0.1, hx, hyUp, R * 1.4);
    head.addColorStop(0, shade(color, 0.6));
    head.addColorStop(0.45, color);
    head.addColorStop(1, shade(color, -0.3));
    g.save();
    g.translate(hx, hyUp);
    g.rotate(dir);
    g.beginPath();
    g.ellipse(R * 0.1, 0, R * 1.28, R * 1.14, 0, 0, Math.PI * 2);
    g.restore();
    g.fillStyle = head;
    g.fill();
    for (const side of [-1, 1]) {
      const c = Math.cos(dir);
      const sn = Math.sin(dir);
      const ex = hx + c * R * 0.42 - sn * side * R * 0.58;
      const ey = hyUp + sn * R * 0.42 + c * side * R * 0.58;
      g.fillStyle = 'rgba(0,0,0,0.35)';
      disc(g, ex, ey + R * 0.12, R * 0.46);
      g.fillStyle = '#fff';
      disc(g, ex, ey - R * 0.06, R * 0.45);
      g.fillStyle = '#14102a';
      disc(g, ex + c * R * 0.16, ey - R * 0.06 + sn * R * 0.16, R * 0.25);
      g.fillStyle = '#fff';
      disc(g, ex + c * R * 0.1 - R * 0.07, ey - R * 0.2, R * 0.09);
    }
    g.globalAlpha = 1;
    labels.push({ x: hx, y: hy, r: s.r, id: s.id, asleep: s.asleep });
  }

  // A shock ring where somebody fell, and the bits.
  for (const e of cur.events) {
    const age = now - e.at;
    if (age < 0 || age > 700) continue;
    const k = age / 700;
    g.strokeStyle = `rgba(255, 240, 190, ${(1 - k) * 0.9})`;
    g.lineWidth = 12 * (1 - k) + 1;
    g.beginPath();
    g.ellipse(e.x, e.y, 24 + k * 190, (24 + k * 190) * 0.72, 0, 0, Math.PI * 2);
    g.stroke();
    if (age < 260) stampGlow(g, '#ffd9a0', e.x, e.y, 190, 1 - age / 260);
  }
  bits.draw(g, now);

  // The walls stand on the edge (they kill): a dark front, a neon top.
  const top = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = shade(wall, -0.15);
    g.fillRect(x, y, w, h);
    g.fillStyle = `rgba(255,255,255,${0.35 + 0.35 * pulse})`;
    g.fillRect(x + 3, y + 3, Math.max(2, w - 6), Math.max(2, h - 6));
  };
  const face = (x: number, y: number, w: number) => {
    const fg = g.createLinearGradient(0, y, 0, y + WALL);
    fg.addColorStop(0, shade(wall, -0.25));
    fg.addColorStop(1, shade(wall, -0.8));
    g.fillStyle = fg;
    g.fillRect(x, y, w, WALL);
  };
  const strip = (x0: number, y0: number, x1: number, y1: number) => {
    // Light spilling off a wall.
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = wall;
    for (const [lw, al] of [
      [64, 0.06],
      [36, 0.1],
      [18, 0.16],
    ]) {
      g.globalAlpha = al * (0.7 + 0.5 * pulse);
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  };
  face(-14, -WALL + 2, AW + 28);
  top(-14, -WALL - 12, AW + 28, 14);
  strip(0, -WALL - 4, AW, -WALL - 4);
  top(-14, -WALL - 12, 14, AH + WALL);
  top(AW, -WALL - 12, 14, AH + WALL);
  strip(-6, 0, -6, AH);
  strip(AW + 6, 0, AW + 6, AH);
  face(-14, AH, AW + 28);
  top(-14, AH - 12, AW + 28, 14);
  strip(0, AH - 4, AW, AH - 4);
  g.restore();

  // Names over the heads, in screen space (always readable).
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  const fs = Math.max(14, Math.min(26, ch / 38));
  g.font = `800 ${fs}px Heebo, Assistant, system-ui, sans-serif`;
  for (const l of labels) {
    const sx = (l.x - cam.x) * cam.z + cw / 2;
    const sy = (l.y - cam.y) * cam.z + ch / 2 - (l.r + 8) * cam.z;
    const text = (l.asleep ? '💤 ' : '') + nameOf(l.id);
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(0,0,0,0.8)';
    g.strokeText(text, sx, sy);
    g.fillStyle = '#fff';
    g.fillText(text, sx, sy);
  }
}

/** Chaikin's corner cutting (keeps both ends): a polyline becomes a smooth curve. */
function chaikin(p: number[]): number[] {
  if (p.length < 6) return p;
  const out = [p[0], p[1]];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i];
    const ay = p[i + 1];
    const bx = p[i + 2];
    const by = p[i + 3];
    out.push(
      ax * 0.75 + bx * 0.25,
      ay * 0.75 + by * 0.25,
      ax * 0.25 + bx * 0.75,
      ay * 0.25 + by * 0.75,
    );
  }
  out.push(p[p.length - 2], p[p.length - 1]);
  return out;
}

/** Where the scale bands start, so they stay on the body as it slides (not on the floor). */
const travelled = new Map<string, { x: number; y: number; d: number }>();
function bodyOffset(id: string, line: number[]): number {
  const last = travelled.get(id);
  const x = line[0];
  const y = line[1];
  let d = last?.d ?? 0;
  if (last) {
    const step = Math.hypot(x - last.x, y - last.y);
    if (step < 60) d += step;
  }
  travelled.set(id, { x, y, d });
  return d;
}

/**
 * Strokes a body along `line`, full width for the first 70% and thinning to 45% at
 * the tail (a few pieces, each one path), like the snakes in slither.
 */
function tube(
  g: CanvasRenderingContext2D,
  line: number[],
  width: number,
  style: string,
  cap: CanvasLineCap = 'round',
) {
  g.strokeStyle = style;
  g.lineCap = cap;
  g.lineJoin = 'round';
  const n = line.length / 2;
  if (n < 2) return;
  const cut = Math.max(2, Math.floor(n * 0.7));
  const stroke = (from: number, to: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(line[from * 2], line[from * 2 + 1]);
    for (let i = from + 1; i <= to; i++) g.lineTo(line[i * 2], line[i * 2 + 1]);
    g.stroke();
  };
  stroke(0, Math.min(cut, n - 1), width);
  const pieces = 6;
  for (let k = 0; k < pieces; k++) {
    const a = cut + Math.floor(((n - 1 - cut) * k) / pieces);
    const b = cut + Math.floor(((n - 1 - cut) * (k + 1)) / pieces);
    if (b <= a) continue;
    stroke(a, b, width * (1 - 0.55 * ((k + 1) / pieces)));
  }
}

export function resetSnakeCamera() {
  cam = { x: 0, y: 0, z: 0 };
  bits.clear();
  deaths.reset();
  lengths.clear();
}
