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
    if (p && p.alive && Math.hypot(p.pts[0] - hx, p.pts[1] - hy) < 40) {
      hx = p.pts[0] + (hx - p.pts[0]) * t;
      hy = p.pts[1] + (hy - p.pts[1]) * t;
    }
    const color = colorOf(s.id);
    const blink = now - s.born < 1500 && Math.floor(now / 120) % 2 === 0;
    g.globalAlpha = blink ? 0.35 : 1;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const path = () => {
      g.beginPath();
      g.moveTo(hx, hy);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    };
    // Dark outline, body, a light stripe.
    path();
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = s.r * 2 + 5;
    g.stroke();
    if (s.boost) {
      g.shadowColor = color;
      g.shadowBlur = 24;
    }
    path();
    g.strokeStyle = color;
    g.lineWidth = s.r * 2;
    g.stroke();
    g.shadowBlur = 0;
    path();
    g.strokeStyle = 'rgba(255,255,255,0.22)';
    g.lineWidth = Math.max(2, s.r * 0.5);
    g.setLineDash([s.r * 0.6, s.r * 1.4]);
    g.stroke();
    g.setLineDash([]);
    // Head and eyes, looking where it goes.
    const dir = pts.length >= 4 ? Math.atan2(hy - pts[3], hx - pts[2]) : 0;
    g.fillStyle = color;
    g.beginPath();
    g.arc(hx, hy, s.r * 1.15, 0, Math.PI * 2);
    g.fill();
    for (const side of [-1, 1]) {
      const ex =
        hx + Math.cos(dir) * s.r * 0.45 + Math.cos(dir + (side * Math.PI) / 2) * s.r * 0.55;
      const ey =
        hy + Math.sin(dir) * s.r * 0.45 + Math.sin(dir + (side * Math.PI) / 2) * s.r * 0.55;
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(ex, ey, s.r * 0.38, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.beginPath();
      g.arc(
        ex + Math.cos(dir) * s.r * 0.14,
        ey + Math.sin(dir) * s.r * 0.14,
        s.r * 0.2,
        0,
        Math.PI * 2,
      );
      g.fill();
    }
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

export function resetSnakeCamera() {
  cam = { x: 0, y: 0, z: 0 };
}
