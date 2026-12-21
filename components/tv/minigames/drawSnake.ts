import type { PublicSnakeWorld } from '@/lib/protocol';
import type { DrawCtx } from './MiniStage';

/**
 * Stage 11: the snake arena on a 2D canvas. The background (grid and glowing walls)
 * is drawn once per size into an offscreen canvas; each frame draws food, bodies
 * (one stroked path each: cheap even at 8 long snakes) and names. The camera zooms
 * in when the snakes are close together and out as they spread, never past the
 * whole arena.
 */

const FOOD_COLORS = ['#ffcc33', '#39ff88', '#4da3ff', '#ff5fa2', '#c38bff'];

let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

function background(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (bg?.key === key) return bg.canvas;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, w * 0.7);
  grad.addColorStop(0, '#101a33');
  grad.addColorStop(1, '#060912');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  // Hexagon-ish dots grid.
  g.fillStyle = 'rgba(120, 150, 255, 0.10)';
  for (let y = 20; y < h; y += 40)
    for (let x = (y / 40) % 2 ? 40 : 20; x < w; x += 40) {
      g.beginPath();
      g.arc(x, y, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  bg = { key, canvas: c };
  return c;
}

/** The camera, eased between frames. */
let cam = { x: 0, y: 0, z: 0 };

export function drawSnake(d: DrawCtx<PublicSnakeWorld>) {
  const { g, w: cw, h: ch, cur, prev, t, now, colorOf, nameOf } = d;
  const { w: AW, h: AH } = cur.arena;

  // --- camera: fit the living snakes, never wider than the arena -------------------------
  const fitAll = Math.min(cw / AW, ch / AH);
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
    Math.max(-1, Math.min(1, (tx - AW / 2) / Math.max(1, AW / 2 - halfW + 30))) *
      Math.max(0, AW / 2 - halfW + 30);
  ty =
    AH / 2 +
    Math.max(-1, Math.min(1, (ty - AH / 2) / Math.max(1, AH / 2 - halfH + 30))) *
      Math.max(0, AH / 2 - halfH + 30);
  if (!cam.z) cam = { x: tx, y: ty, z: tz };
  cam.x += (tx - cam.x) * 0.06;
  cam.y += (ty - cam.y) * 0.06;
  cam.z += (tz - cam.z) * 0.04;

  g.save();
  g.fillStyle = '#03050b';
  g.fillRect(0, 0, cw, ch);
  g.translate(cw / 2, ch / 2);
  g.scale(cam.z, cam.z);
  g.translate(-cam.x, -cam.y);

  g.drawImage(background(AW, AH), 0, 0);

  // Glowing walls (they kill), redder in the final seconds.
  const pulse = 0.6 + 0.4 * Math.sin(now / 260);
  g.lineWidth = 10;
  g.strokeStyle = cur.final
    ? `rgba(255, 70, 70, ${pulse})`
    : `rgba(255, 90, 140, ${0.75 + 0.25 * pulse})`;
  g.shadowColor = cur.final ? '#ff3030' : '#ff5fa2';
  g.shadowBlur = 28;
  g.strokeRect(-5, -5, AW + 10, AH + 10);
  g.shadowBlur = 0;

  // --- food ---------------------------------------------------------------------------------
  const f = cur.food;
  for (let ci = 0; ci < FOOD_COLORS.length; ci++) {
    g.fillStyle = FOOD_COLORS[ci];
    g.beginPath();
    for (let i = 0; i < f.length; i += 3) {
      if (((i / 3) | 0) % FOOD_COLORS.length !== ci) continue;
      const r = f[i + 2] > 1 ? 8.5 : 6;
      g.moveTo(f[i] + r, f[i + 1]);
      g.arc(f[i], f[i + 1], r, 0, Math.PI * 2);
    }
    g.fill();
  }
  if (cur.final) {
    // Double food: a soft ring around each piece.
    g.strokeStyle = 'rgba(255, 220, 80, 0.35)';
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i < f.length; i += 3) {
      g.moveTo(f[i] + 12, f[i + 1]);
      g.arc(f[i], f[i + 1], 12, 0, Math.PI * 2);
    }
    g.stroke();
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
    // Dark rim, the body, a darker band every scale, a light ridge along the back.
    tube(g, line, R * 2 + 5, 'rgba(0,0,0,0.55)');
    if (s.boost) {
      g.shadowColor = color;
      g.shadowBlur = 26;
    }
    tube(g, line, R * 2, color);
    g.shadowBlur = 0;
    g.setLineDash([R * 0.55, R * 0.75]);
    g.lineDashOffset = -bodyOffset(s.id, line);
    tube(g, line, R * 1.75, 'rgba(0,0,0,0.16)', 'butt');
    g.setLineDash([]);
    g.lineDashOffset = 0;
    tube(g, offsetLine(line, -R * 0.32), R * 0.55, 'rgba(255,255,255,0.28)');
    // Head: a little wider than the body, eyes looking where it goes.
    const dir = line.length >= 4 ? Math.atan2(hy - line[3], hx - line[2]) : 0;
    g.save();
    g.translate(hx, hy);
    g.rotate(dir);
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(R * 0.1, 0, R * 1.25, R * 1.12, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.beginPath();
    g.ellipse(R * 0.2, -R * 0.35, R * 0.8, R * 0.4, 0, 0, Math.PI * 2);
    g.fill();
    for (const side of [-1, 1]) {
      const ex = R * 0.45;
      const ey = side * R * 0.55;
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(ex, ey, R * 0.42, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.beginPath();
      g.arc(ex + R * 0.16, ey, R * 0.22, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    g.globalAlpha = 1;
    labels.push({ x: hx, y: hy, r: s.r, id: s.id, asleep: s.asleep });
  }

  // Kill bursts.
  for (const e of cur.events) {
    const age = now - e.at;
    if (age < 0 || age > 900) continue;
    g.strokeStyle = `rgba(255, 230, 120, ${1 - age / 900})`;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(e.x, e.y, 20 + age / 6, 0, Math.PI * 2);
    g.stroke();
  }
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

/** The line moved sideways (a highlight along the back), by the local normal. */
function offsetLine(p: number[], d: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.length; i += 2) {
    const j = Math.min(i + 2, p.length - 2);
    const k = Math.max(i - 2, 0);
    const dx = p[j] - p[k];
    const dy = p[j + 1] - p[k + 1];
    const l = Math.hypot(dx, dy) || 1;
    out.push(p[i] - (dy / l) * d, p[i + 1] + (dx / l) * d);
  }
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
}
