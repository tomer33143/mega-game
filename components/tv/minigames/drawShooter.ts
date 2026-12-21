import type { PublicShooterWorld, ShooterAbility } from '@/lib/protocol';
import { shooterMap, type Cover } from '@/lib/games/shooter/map';
import { PLAYER_R } from '@/lib/games/shooter/engine';
import { SHOOTER_MAGAZINE, SHOOTER_RELOAD_MS, SHOOTER_ABILITY_EVERY_S } from '@/lib/economy/config';
import type { DrawCtx } from './MiniStage';

/**
 * Stage 11: the rooftop arena on a 2D canvas, the whole map on screen (no camera).
 * The roof (tiles, parapet, cover, the city below at sunset) is drawn once into an
 * offscreen canvas; each frame draws players (in their colours, name above, life
 * dots and the magazine under them), bullets, missiles, bombs with their timers,
 * blasts and the ability waiting in the middle.
 */

export const ABILITY_ICON: Record<ShooterAbility, string> = {
  missile: '🚀',
  bomb: '💣',
  ricochet: '🪃',
  heal: '❤️',
};

let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

function drawCover(g: CanvasRenderingContext2D, c: Cover) {
  const { x, y, w, h } = c;
  g.save();
  // Shadow toward the sunset (down-left).
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(x - 10, y + 10, w, h);
  switch (c.kind) {
    case 'stairs': {
      g.fillStyle = '#d9d2c3';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#b8ae9a';
      g.fillRect(x, y, w, 14);
      g.fillStyle = '#5b4a3a';
      g.fillRect(x + w / 2 - 18, y + h - 10, 36, 10);
      g.strokeStyle = '#8f8574';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      break;
    }
    case 'heaters': {
      // A row of water heaters (דוודים), seen from above.
      const n = Math.max(2, Math.round(w / 46));
      const step = w / n;
      for (let i = 0; i < n; i++) {
        const cx = x + step * (i + 0.5);
        const r = Math.min(step, h) * 0.46;
        const grd = g.createRadialGradient(cx - r * 0.3, y + h / 2 - r * 0.3, 2, cx, y + h / 2, r);
        grd.addColorStop(0, '#ffffff');
        grd.addColorStop(1, '#a9b3c2');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(cx, y + h / 2, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#6d7686';
        g.lineWidth = 2;
        g.stroke();
      }
      break;
    }
    case 'ac': {
      g.fillStyle = '#e8ecf2';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#8b93a1';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      const r = Math.min(w, h) * 0.36;
      g.strokeStyle = '#6a7280';
      g.beginPath();
      g.arc(x + w * 0.68, y + h / 2, r, 0, Math.PI * 2);
      g.stroke();
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + 0.4;
        g.beginPath();
        g.moveTo(x + w * 0.68, y + h / 2);
        g.lineTo(x + w * 0.68 + Math.cos(a) * r, y + h / 2 + Math.sin(a) * r);
        g.stroke();
      }
      break;
    }
    case 'pillar': {
      g.fillStyle = '#c9a27a';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#8a6a4b';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      break;
    }
    case 'solar': {
      g.fillStyle = '#1d3f8a';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#7fa6ff';
      g.lineWidth = 1.5;
      for (let i = 1; i < w / 26; i++) {
        g.beginPath();
        g.moveTo(x + i * 26, y);
        g.lineTo(x + i * 26, y + h);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(x, y + h / 2);
      g.lineTo(x + w, y + h / 2);
      g.stroke();
      g.strokeStyle = '#c8d3e6';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      break;
    }
    case 'wall': {
      g.fillStyle = '#e0d6c4';
      g.fillRect(x, y, w, h);
      g.strokeStyle = '#9d927f';
      g.lineWidth = 3;
      g.strokeRect(x, y, w, h);
      break;
    }
  }
  g.restore();
}

function background(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`;
  if (bg?.key === key) return bg.canvas;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  // Roof tiles, warm in the sunset.
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#b7a58c');
  grad.addColorStop(1, '#8e7c68');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(60, 40, 20, 0.18)';
  g.lineWidth = 1.5;
  for (let x = 0; x <= w; x += 60) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
  }
  for (let y = 0; y <= h; y += 60) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
  }
  // Tar patches.
  g.fillStyle = 'rgba(40, 30, 25, 0.12)';
  for (const [px, py, r] of [
    [260, 760, 70],
    [1320, 160, 60],
    [940, 520, 50],
    [420, 120, 40],
  ])
    g.fillRect(px - r, py - r / 2, r * 2, r);
  // The middle, where abilities appear.
  g.strokeStyle = 'rgba(255, 220, 120, 0.55)';
  g.lineWidth = 4;
  g.setLineDash([14, 10]);
  g.beginPath();
  const M = shooterMap({ w, h });
  g.arc(M.center.x, M.center.y, 60, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = 'rgba(255, 220, 120, 0.12)';
  g.fill();
  for (const cv of M.cover) drawCover(g, cv);
  // Parapet.
  g.strokeStyle = '#efe6d5';
  g.lineWidth = 14;
  g.strokeRect(7, 7, w - 14, h - 14);
  bg = { key, canvas: c };
  return c;
}

export function drawShooter(d: DrawCtx<PublicShooterWorld>) {
  const { g, w: cw, h: ch, cur, prev, t, now, colorOf, nameOf, renderAt } = d;
  const { w: AW, h: AH } = cur.arena;
  const CENTER = shooterMap(cur.arena).center;
  const z = Math.min(cw / AW, ch / AH);
  const ox = (cw - AW * z) / 2;
  const oy = (ch - AH * z) / 2;

  g.save();
  // The city around the roof, at sunset.
  const sky = g.createLinearGradient(0, 0, 0, ch);
  sky.addColorStop(0, '#2a1840');
  sky.addColorStop(0.6, '#c2553a');
  sky.addColorStop(1, '#f2a65a');
  g.fillStyle = sky;
  g.fillRect(0, 0, cw, ch);
  g.translate(ox, oy);
  g.scale(z, z);
  g.drawImage(background(AW, AH), 0, 0);

  // --- the ability in the middle -----------------------------------------------------------------
  if (cur.pickup) {
    const s = 1 + 0.12 * Math.sin(now / 180);
    g.save();
    g.shadowColor = '#ffd34d';
    g.shadowBlur = 30;
    g.fillStyle = 'rgba(255, 211, 77, 0.35)';
    g.beginPath();
    g.arc(CENTER.x, CENTER.y, 42 * s, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.font = `${48 * s}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ABILITY_ICON[cur.pickup], CENTER.x, CENTER.y + 2);
  } else if (cur.nextPickupAt > now) {
    const left = (cur.nextPickupAt - now) / (SHOOTER_ABILITY_EVERY_S * 1000);
    g.strokeStyle = 'rgba(255, 220, 120, 0.8)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(CENTER.x, CENTER.y, 48, -Math.PI / 2, -Math.PI / 2 + (1 - left) * Math.PI * 2);
    g.stroke();
  }

  // --- bombs ---------------------------------------------------------------------------------------
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const b of cur.bombs) {
    const leftS = Math.max(0, (b.at - now) / 1000);
    const urgent = leftS < 2.5;
    const pulse = urgent ? 1 + 0.2 * Math.sin(now / 60) : 1;
    g.fillStyle = 'rgba(255, 40, 40, 0.13)';
    g.beginPath();
    g.arc(b.x, b.y, 170, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1c1c1c';
    g.strokeStyle = colorOf(seatId(d, b.seat));
    g.lineWidth = 5;
    g.beginPath();
    g.arc(b.x, b.y, 22 * pulse, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = urgent ? '#ff4040' : '#ffe066';
    g.font = '900 26px Heebo, system-ui, sans-serif';
    g.fillText(String(Math.ceil(leftS)), b.x, b.y + 1);
  }

  // --- players -------------------------------------------------------------------------------------
  const prevById = new Map(prev?.players.map((p) => [p.id, p]) ?? []);
  const labels: Array<{
    x: number;
    y: number;
    id: string;
    hp: number;
    asleep: boolean;
    ability: ShooterAbility | null;
  }> = [];
  for (const p of cur.players) {
    if (!p.alive) continue;
    const q = prevById.get(p.id);
    let x = p.x;
    let y = p.y;
    if (q && q.alive && Math.hypot(q.x - x, q.y - y) < 60) {
      x = q.x + (x - q.x) * t;
      y = q.y + (y - q.y) * t;
    }
    const color = colorOf(p.id);
    const immune = p.immuneUntil > now;
    g.globalAlpha = immune && Math.floor(now / 110) % 2 === 0 ? 0.35 : 1;
    // Shadow, gun, body.
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.ellipse(x - 5, y + 7, PLAYER_R, PLAYER_R * 0.8, 0, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.translate(x, y);
    g.rotate(p.dir);
    g.fillStyle = '#23262e';
    g.fillRect(PLAYER_R * 0.4, -5, PLAYER_R * 1.3, 10);
    g.restore();
    if (p.ricochetUntil > now) {
      g.strokeStyle = 'rgba(80, 230, 255, 0.9)';
      g.lineWidth = 3;
      g.setLineDash([6, 6]);
      g.beginPath();
      g.arc(x, y, PLAYER_R + 9, now / 300, now / 300 + Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.fillStyle = now - p.hitAt < 220 ? '#ff2b2b' : color;
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, PLAYER_R, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // Eyes toward the facing.
    for (const side of [-1, 1]) {
      const ex = x + Math.cos(p.dir) * 7 + Math.cos(p.dir + (side * Math.PI) / 2) * 6;
      const ey = y + Math.sin(p.dir) * 7 + Math.sin(p.dir + (side * Math.PI) / 2) * 6;
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(ex, ey, 4, 0, Math.PI * 2);
      g.fill();
    }
    // The magazine under the character: pips, or the reload arc.
    const ry = y + PLAYER_R + 22;
    if (p.reloadUntil !== null) {
      const prog = 1 - Math.max(0, Math.min(1, (p.reloadUntil - now) / SHOOTER_RELOAD_MS));
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(x, ry, 8, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = '#ffe066';
      g.beginPath();
      g.arc(x, ry, 8, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      g.stroke();
    } else {
      for (let i = 0; i < SHOOTER_MAGAZINE; i++) {
        g.fillStyle = i < p.ammo ? '#ffe066' : 'rgba(0,0,0,0.45)';
        g.fillRect(x - 21 + i * 7.4, ry - 3, 5, 7);
      }
    }
    g.globalAlpha = 1;
    labels.push({ x, y, id: p.id, hp: p.hp, asleep: p.asleep, ability: p.ability });
  }

  // --- bullets (straight from the host's speed between ticks), missiles -----------------------------
  const ahead = Math.max(0, Math.min(80, renderAt - d.curAt)) / 1000;
  const bl = cur.bullets;
  for (let i = 0; i < bl.length; i += 5) {
    const x = bl[i] + bl[i + 2] * ahead;
    const y = bl[i + 1] + bl[i + 3] * ahead;
    const sp = Math.hypot(bl[i + 2], bl[i + 3]) || 1;
    g.strokeStyle = colorOf(seatId(d, bl[i + 4]));
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x - (bl[i + 2] / sp) * 18, y - (bl[i + 3] / sp) * 18);
    g.lineTo(x, y);
    g.stroke();
    g.fillStyle = '#fff6b0';
    g.beginPath();
    g.arc(x, y, 4.5, 0, Math.PI * 2);
    g.fill();
  }
  for (const m of cur.missiles) {
    g.save();
    g.translate(m.x, m.y);
    g.rotate(m.dir);
    g.fillStyle = '#ff8a1f';
    g.beginPath();
    g.moveTo(-26, 0);
    g.lineTo(-40 - Math.random() * 10, -5);
    g.lineTo(-40 - Math.random() * 10, 5);
    g.fill();
    g.fillStyle = '#e8ecf2';
    g.fillRect(-24, -6, 32, 12);
    g.fillStyle = colorOf(seatId(d, m.seat));
    g.beginPath();
    g.moveTo(8, -6);
    g.lineTo(20, 0);
    g.lineTo(8, 6);
    g.fill();
    g.restore();
  }

  // --- blasts --------------------------------------------------------------------------------------
  for (const b of cur.blasts) {
    const age = now - b.at;
    if (age < 0 || age > 900) continue;
    const k = age / 900;
    const grd = g.createRadialGradient(b.x, b.y, 4, b.x, b.y, b.r * (0.4 + k * 0.7));
    grd.addColorStop(0, `rgba(255, 245, 200, ${1 - k})`);
    grd.addColorStop(0.5, `rgba(255, 140, 40, ${0.8 * (1 - k)})`);
    grd.addColorStop(1, 'rgba(255, 60, 20, 0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(b.x, b.y, b.r * (0.4 + k * 0.7), 0, Math.PI * 2);
    g.fill();
  }
  // Prev is used for interpolation only.
  void prev;
  g.restore();

  // --- names and life points, in screen space ---------------------------------------------------------
  g.textAlign = 'center';
  g.textBaseline = 'bottom';
  const fs = Math.max(13, Math.min(24, ch / 42));
  for (const l of labels) {
    const sx = ox + l.x * z;
    const sy = oy + (l.y - PLAYER_R - 10) * z;
    g.font = `800 ${fs}px Heebo, Assistant, system-ui, sans-serif`;
    const text =
      (l.asleep ? '💤 ' : '') + nameOf(l.id) + (l.ability ? ` ${ABILITY_ICON[l.ability]}` : '');
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.strokeText(text, sx, sy - fs * 0.55);
    g.fillStyle = '#fff';
    g.fillText(text, sx, sy - fs * 0.55);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = i < l.hp ? '#ff3b5c' : 'rgba(0,0,0,0.55)';
      g.beginPath();
      g.arc(sx + (i - 1) * fs * 0.6, sy - fs * 0.2, fs * 0.22, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function seatId(d: DrawCtx<PublicShooterWorld>, seat: number): string {
  return d.cur.players.find((p) => p.seat === seat)?.id ?? '';
}
