import type { PublicShooter, PublicShooterWorld, ShooterAbility } from '@/lib/protocol';
import { shooterMap, type Cover } from '@/lib/games/shooter/map';
import { PLAYER_R } from '@/lib/games/shooter/engine';
import {
  SHOOTER_ABILITY_EVERY_S,
  SHOOTER_HP,
  SHOOTER_MAGAZINE,
  SHOOTER_RELOAD_MS,
} from '@/lib/economy/config';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';
import { drawNameTags } from './names';

/**
 * Stage 11: the rooftop arena on a 2D canvas, the whole map on screen (no camera).
 * In 2.5D: the camera looks down at an angle, so everything on the roof stands up.
 * The cover has a height (a lit top and a darker front, painted once each as a
 * sprite), the characters are little people with a head, a body and running feet, and
 * covers and characters are drawn from back to front, so whoever stands behind a wall
 * is partly hidden by it. The roof itself (tiles, parapet, the front of the building)
 * and the city at sunset around it are painted once per size. Positions on the floor
 * are exactly the engine's; only the drawing goes up.
 */

export const ABILITY_ICON: Record<ShooterAbility, string> = {
  missile: '🚀',
  bomb: '💣',
  ricochet: '🪃',
  heal: '❤️',
};

const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
/** Room left around the roof for the city, in arena units. */
const PAD = { x: 34, top: 62, bottom: 58 };
/** How high the bullets fly over the floor. */
const GUN_Z = 21;

const COVER_H: Record<Cover['kind'], number> = {
  stairs: 58,
  heaters: 40,
  ac: 30,
  pillar: 52,
  solar: 24,
  wall: 34,
};

const bits = new Bits();
const shake = new Shake();
const falls = new Seen();
const booms = new Seen();
const strikes = new Seen();
/** "+1" rising from whoever was hit, in the colour of the one who scored it. */
let plus: Array<{ x: number; y: number; at: number; color: string; points: number }> = [];

export function resetShooterFx() {
  bits.clear();
  falls.reset();
  booms.reset();
  strikes.reset();
  plus = [];
}

/** A box seen from the front and above: its front face, then its lit top. */
function box(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  z: number,
  topColor: string,
  frontColor: string,
) {
  const f = g.createLinearGradient(0, y + h - z, 0, y + h);
  f.addColorStop(0, frontColor);
  f.addColorStop(1, shade(frontColor, -0.4));
  g.fillStyle = f;
  g.fillRect(x, y + h - z, w, z);
  const t = g.createLinearGradient(x, y - z, x + w, y + h - z);
  t.addColorStop(0, shade(topColor, 0.25));
  t.addColorStop(1, topColor);
  g.fillStyle = t;
  g.fillRect(x, y - z, w, h);
  g.fillStyle = 'rgba(255,255,255,0.4)';
  g.fillRect(x, y + h - z - 2, w, 2);
}

function drawCover(g: CanvasRenderingContext2D, c: Cover) {
  const { x, y, w, h } = c;
  const z = COVER_H[c.kind];
  switch (c.kind) {
    case 'stairs': {
      box(g, x, y, w, h, z, '#e9dcc4', '#c79f76');
      // The parapet of the hut's own roof, a dish, and the lit door.
      g.strokeStyle = '#b99a78';
      g.lineWidth = 6;
      g.strokeRect(x + 6, y - z + 6, w - 12, h - 12);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      disc(g, x + w * 0.3 + 5, y - z + h * 0.42 + 9, 24, 16);
      g.fillStyle = '#f5f7fb';
      disc(g, x + w * 0.3, y - z + h * 0.42, 24, 19);
      g.fillStyle = '#b9c3d6';
      disc(g, x + w * 0.3 + 4, y - z + h * 0.42 + 3, 16, 12);
      const dx = x + w * 0.62;
      const lamp = g.createLinearGradient(0, y + h - 44, 0, y + h);
      lamp.addColorStop(0, '#ffe6a0');
      lamp.addColorStop(1, '#d9853b');
      g.fillStyle = '#5b3a26';
      g.fillRect(dx - 4, y + h - 48, 40, 48);
      g.fillStyle = lamp;
      g.fillRect(dx, y + h - 44, 32, 44);
      break;
    }
    case 'heaters': {
      // A row of water heaters (דוודים): standing white cylinders.
      const n = Math.max(2, Math.round(w / 46));
      const step = w / n;
      for (let i = 0; i < n; i++) {
        const cx = x + step * (i + 0.5);
        const r = step * 0.44;
        const by = y + h - r * 0.55;
        const side = g.createLinearGradient(cx - r, 0, cx + r, 0);
        side.addColorStop(0, '#ffffff');
        side.addColorStop(0.45, '#dbe2ee');
        side.addColorStop(1, '#7f8ba3');
        g.fillStyle = side;
        g.beginPath();
        g.ellipse(cx, by, r, r * 0.55, 0, 0, Math.PI);
        g.lineTo(cx - r, by - z - h * 0.3);
        g.lineTo(cx + r, by - z - h * 0.3);
        g.closePath();
        g.fill();
        g.fillStyle = '#ff9d5c';
        g.fillRect(cx - r, by - z * 0.55, r * 2, 5);
        g.fillStyle = '#f7faff';
        disc(g, cx, by - z - h * 0.3, r, r * 0.55);
        g.fillStyle = '#aab6cc';
        disc(g, cx, by - z - h * 0.3, r * 0.3, r * 0.17);
      }
      break;
    }
    case 'ac': {
      box(g, x, y, w, h, z, '#eef2f8', '#aab4c6');
      g.fillStyle = 'rgba(40,50,70,0.55)';
      for (let i = 0; i < 4; i++) g.fillRect(x + 8, y + h - z + 6 + i * 6, w * 0.42, 2.5);
      const r = Math.min(w, h) * 0.38;
      const fx = x + w * 0.68;
      const fy = y - z + h / 2;
      g.fillStyle = '#4a566e';
      disc(g, fx, fy, r, r * 0.9);
      g.fillStyle = '#93a0b8';
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        g.beginPath();
        g.moveTo(fx, fy);
        g.arc(fx, fy, r * 0.88, a, a + 0.6);
        g.closePath();
        g.fill();
      }
      break;
    }
    case 'pillar': {
      box(g, x, y, w, h, z, '#e9b98a', '#a5673f');
      g.fillStyle = 'rgba(80,30,10,0.35)';
      for (let i = 1; i < 5; i++) g.fillRect(x, y + h - z + i * (z / 5), w, 2);
      break;
    }
    case 'solar': {
      // A tilted glass panel on legs.
      g.fillStyle = '#5b6474';
      for (const k of [0.06, 0.5, 0.94]) g.fillRect(x + w * k - 3, y + h - z, 6, z);
      const p = g.createLinearGradient(x, y - z, x + w, y + h);
      p.addColorStop(0, '#5f9bff');
      p.addColorStop(0.35, '#2653b8');
      p.addColorStop(0.5, '#8fc0ff');
      p.addColorStop(0.56, '#1f469f');
      p.addColorStop(1, '#122c6e');
      g.fillStyle = p;
      g.fillRect(x, y - z, w, h + z * 0.45);
      g.strokeStyle = 'rgba(190,215,255,0.6)';
      g.lineWidth = 1.5;
      g.beginPath();
      for (let i = 1; i < w / 26; i++) {
        g.moveTo(x + i * 26, y - z);
        g.lineTo(x + i * 26, y + h - z * 0.55);
      }
      g.moveTo(x, y - z / 2 + h / 4);
      g.lineTo(x + w, y - z / 2 + h / 4);
      g.stroke();
      g.strokeStyle = '#e4ecfa';
      g.lineWidth = 3;
      g.strokeRect(x, y - z, w, h + z * 0.45);
      break;
    }
    case 'wall': {
      box(g, x, y, w, h, z, '#f0dfc4', '#b98a63');
      // A flower box on top.
      for (let i = 0; i < h / 20; i++) {
        g.fillStyle = i % 2 ? '#3f9a4a' : '#57b85f';
        disc(g, x + w / 2, y - z + 10 + i * 20, 9, 8);
        g.fillStyle = i % 2 ? '#ff6b9d' : '#ffd24d';
        disc(g, x + w / 2 + (i % 2 ? 3 : -3), y - z + 8 + i * 20, 3.4);
      }
      break;
    }
  }
}

interface Scene {
  key: string;
  roof: HTMLCanvasElement;
  covers: Array<{ img: HTMLCanvasElement; x: number; y: number; base: number }>;
}
let scene: Scene | null = null;

function sceneOf(w: number, h: number): Scene {
  const key = `${w}x${h}`;
  if (scene?.key === key) return scene;
  const [roof, g] = canvasOf(w, h);
  const M = shooterMap({ w, h });
  // Terrace tiles in the last light of the day.
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#e2a97c');
  grad.addColorStop(0.5, '#c58563');
  grad.addColorStop(1, '#8a5560');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const T = 60;
  for (let y = 0, r = 0; y < h; y += T, r++)
    for (let x = 0, c = 0; x < w; x += T, c++) {
      const n = (r * 37 + c * 61 + ((r * c) % 5) * 17) % 23;
      g.fillStyle =
        n < 11 ? `rgba(255,235,210,${0.03 + n * 0.008})` : `rgba(60,15,40,${(n - 10) * 0.009})`;
      g.fillRect(x, y, T, T);
      g.fillStyle = 'rgba(255,240,220,0.22)';
      g.fillRect(x + 1, y + 1, T - 2, 2);
      g.fillStyle = 'rgba(60,20,30,0.25)';
      g.fillRect(x, y + T - 2, T, 2);
      g.fillRect(x + T - 2, y, 2, T);
    }
  // A long warm streak of sun across the roof.
  const sun = g.createLinearGradient(0, 0, w, h * 0.5);
  sun.addColorStop(0.1, 'rgba(255,220,140,0)');
  sun.addColorStop(0.35, 'rgba(255,220,140,0.28)');
  sun.addColorStop(0.6, 'rgba(255,220,140,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, w, h);
  // The middle, where abilities land: a painted helipad.
  g.fillStyle = 'rgba(70,25,60,0.35)';
  disc(g, M.center.x, M.center.y, 74);
  g.strokeStyle = 'rgba(255,225,130,0.9)';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(M.center.x, M.center.y, 66, 0, Math.PI * 2);
  g.stroke();
  // Shadows of the cover on the floor, away from the sun.
  g.fillStyle = 'rgba(50,10,45,0.42)';
  for (const c of M.cover) {
    const s = COVER_H[c.kind] * 0.75;
    g.beginPath();
    g.moveTo(c.x, c.y);
    g.lineTo(c.x + c.w, c.y);
    g.lineTo(c.x + c.w + s, c.y + s * 0.6);
    g.lineTo(c.x + c.w + s, c.y + c.h + s * 0.6);
    g.lineTo(c.x + s, c.y + c.h + s * 0.6);
    g.lineTo(c.x, c.y + c.h);
    g.closePath();
    g.fill();
  }
  // Soft shade along the parapet.
  const top = g.createLinearGradient(0, 0, 0, 70);
  top.addColorStop(0, 'rgba(50,10,45,0.5)');
  top.addColorStop(1, 'rgba(50,10,45,0)');
  g.fillStyle = top;
  g.fillRect(0, 0, w, 70);

  const covers = M.cover.map((c) => {
    const z = COVER_H[c.kind] + 30;
    const [img, cg] = canvasOf(c.w + 8, c.h + z + 8);
    cg.translate(4 - c.x, z + 4 - c.y);
    drawCover(cg, c);
    return { img, x: c.x - 4, y: c.y - z - 4, base: c.y + c.h };
  });
  scene = { key, roof, covers };
  return scene;
}

let city: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The city at sunset around the building, painted once per screen size. */
function cityOf(cw: number, ch: number): HTMLCanvasElement {
  const key = `${cw}x${ch}`;
  if (city?.key === key) return city.canvas;
  const [c, g] = canvasOf(cw, ch);
  const sky = g.createLinearGradient(0, 0, 0, ch);
  sky.addColorStop(0, '#ff9e5e');
  sky.addColorStop(0.3, '#d2506a');
  sky.addColorStop(1, '#221043');
  g.fillStyle = sky;
  g.fillRect(0, 0, cw, ch);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let layer = 0; layer < 2; layer++)
    for (let x = -20; x < cw;) {
      const bw = 40 + rnd() * 70;
      const by = ch * (layer ? 0.16 : 0.04) + rnd() * ch * 0.12;
      g.fillStyle = layer ? '#2c1450' : '#7c2f62';
      g.fillRect(x, by, bw, ch);
      g.fillStyle = layer ? 'rgba(255,200,110,0.75)' : 'rgba(255,190,130,0.35)';
      for (let wy = by + 8; wy < ch; wy += 15)
        for (let wx = x + 7; wx < x + bw - 8; wx += 13) if (rnd() < 0.42) g.fillRect(wx, wy, 6, 8);
      x += bw + 4;
    }
  city = { key, canvas: c };
  return c;
}

function drawPerson(
  g: CanvasRenderingContext2D,
  p: PublicShooter,
  x: number,
  y: number,
  moving: boolean,
  color: string,
  now: number,
) {
  const R = PLAYER_R;
  const c = Math.cos(p.dir);
  const sn = Math.sin(p.dir);
  const hurt = now - p.hitAt < 200;
  const suit = hurt ? '#ffffff' : color;
  g.fillStyle = 'rgba(45,8,40,0.45)';
  disc(g, x + 6, y + 5, R * 1.15, R * 0.62);
  // A disc in the player's colour on the floor: who is who, at a glance.
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.beginPath();
  g.ellipse(x, y + 3, R * 1.25, R * 0.8, 0, 0, Math.PI * 2);
  g.stroke();
  const step = moving ? Math.sin(now / 62 + p.seat) : 0;
  const hop = moving ? Math.abs(step) * 2.5 : Math.sin(now / 420 + p.seat) * 0.8;
  g.fillStyle = '#2a1830';
  disc(g, x - 7, y + 2 - Math.max(0, step) * 6, 6, 4.5);
  disc(g, x + 7, y + 2 - Math.max(0, -step) * 6, 6, 4.5);

  const by = y - 6 - hop;
  const gun = () => {
    g.save();
    g.translate(x + c * 7, by - 11 + sn * 4);
    g.rotate(p.dir);
    g.fillStyle = '#171a22';
    roundRect(g, 2, -5, 27, 9, 3);
    g.fill();
    g.fillStyle = '#6f7c94';
    g.fillRect(5, -4, 21, 2.5);
    g.fillStyle = shade(suit, -0.1);
    disc(g, 6, 1, 5);
    g.restore();
  };
  if (sn < -0.2) gun();
  // Body: a round-shouldered jacket, lit from the left.
  const jacket = g.createLinearGradient(x - 14, 0, x + 14, 0);
  jacket.addColorStop(0, shade(suit, 0.3));
  jacket.addColorStop(0.5, suit);
  jacket.addColorStop(1, shade(suit, -0.45));
  g.fillStyle = jacket;
  roundRect(g, x - 14, by - 25, 28, 28, 11);
  g.fill();
  g.strokeStyle = 'rgba(25,5,25,0.55)';
  g.lineWidth = 2;
  g.stroke();
  // Head: skin, a bandana in the player's colour, eyes toward the aim.
  const hy = by - 33;
  const skin = g.createRadialGradient(x - 4, hy - 5, 1, x, hy, 14);
  skin.addColorStop(0, '#ffe3c4');
  skin.addColorStop(1, '#d99a6c');
  g.fillStyle = hurt ? '#ffffff' : skin;
  disc(g, x, hy, 13);
  g.stroke();
  g.fillStyle = suit;
  g.beginPath();
  g.arc(x, hy, 13.4, Math.PI * 1.03, Math.PI * 1.97);
  g.closePath();
  g.fill();
  g.fillStyle = shade(suit, -0.35);
  g.fillRect(x - 13, hy - 4, 26, 4);
  g.beginPath();
  g.moveTo(x - c * 11, hy - 3);
  g.lineTo(x - c * 24, hy + 1 + step * 3);
  g.lineTo(x - c * 20, hy + 7 + step * 3);
  g.fill();
  if (sn > -0.55)
    for (const side of [-1, 1]) {
      const ex = x + c * 6 + side * 4.4 * Math.max(0.35, Math.abs(sn));
      g.fillStyle = '#fff';
      disc(g, ex, hy + 3 + sn * 1.5, 3.1, 3.6);
      g.fillStyle = '#1a0f22';
      disc(g, ex + c * 1.2, hy + 3.4 + sn * 1.8, 1.7);
    }
  if (sn >= -0.2) gun();
}

export function drawShooter(d: DrawCtx<PublicShooterWorld>) {
  const { g, w: cw, h: ch, cur, prev, t, now, colorOf, nameOf, renderAt } = d;
  const { w: AW, h: AH } = cur.arena;
  const CENTER = shooterMap(cur.arena).center;
  const z = Math.min(cw / (AW + PAD.x * 2), ch / (AH + PAD.top + PAD.bottom));
  const [kx, ky] = shake.offset(now);
  const ox = (cw - AW * z) / 2 + kx;
  const oy = (ch - (AH + PAD.top + PAD.bottom) * z) / 2 + PAD.top * z + ky;
  const S = sceneOf(AW, AH);

  falls.each(cur.events, now, (e) => {
    const col = colorOf(e.victim);
    bits.burst(now, e.x, e.y, 34, [col, shade(col, 0.5), '#ffffff'], {
      speed: 330,
      up: 380,
      size: 9,
    });
    shake.hit(6, now);
  });
  strikes.each(cur.hits, now, (h) => {
    plus.push({
      x: h.x + (plus.length % 3) * 12 - 12,
      y: h.y,
      at: now,
      color: colorOf(h.by),
      points: h.power,
    });
    bits.burst(now, h.x, h.y - 14, 12, ['#ffffff', '#ffe066', colorOf(h.by)], {
      speed: 190,
      up: 200,
      size: 5,
      life: 450,
    });
  });
  plus = plus.filter((p) => now - p.at < 800);
  booms.each(cur.blasts, now, (b) => {
    const big = b.r > 60;
    bits.burst(now, b.x, b.y, big ? 40 : 8, ['#ffd34d', '#ff8a1f', '#ffffff'], {
      speed: b.r * 3,
      up: big ? 420 : 200,
      size: big ? 9 : 5,
    });
    if (big) {
      bits.burst(now, b.x, b.y, 14, ['#3a2430', '#5c3b40'], {
        speed: b.r,
        up: 90,
        life: 1100,
        size: 26,
        kind: 'smoke',
      });
      shake.hit(12, now);
    }
  });

  g.save();
  g.drawImage(cityOf(cw, ch), 0, 0, cw, ch);
  g.translate(ox, oy);
  g.scale(z, z);

  // The front of the building, under the roof.
  const wallG = g.createLinearGradient(0, AH, 0, AH + 90);
  wallG.addColorStop(0, '#b4614f');
  wallG.addColorStop(1, '#3b1740');
  g.fillStyle = wallG;
  g.fillRect(-16, AH, AW + 32, 400);
  for (let x = 24; x < AW - 40; x += 92) {
    g.fillStyle = (x / 92) % 3 < 1 ? '#ffd98a' : '#5b2a52';
    g.fillRect(x, AH + 30, 46, 200);
  }
  // Back parapet, floor, side parapets.
  g.fillStyle = '#8d4a4c';
  g.fillRect(-16, -26, AW + 32, 28);
  g.fillStyle = '#ffd9b0';
  g.fillRect(-16, -36, AW + 32, 14);
  g.drawImage(S.roof, 0, 0);
  g.fillStyle = '#f3bd93';
  g.fillRect(-16, -36, 16, AH + 36);
  g.fillStyle = '#d18f76';
  g.fillRect(AW, -36, 16, AH + 36);

  // --- the ability in the middle --------------------------------------------------------------
  if (cur.pickup) {
    const s = 1 + 0.08 * Math.sin(now / 180);
    const lift = 24 + Math.sin(now / 300) * 6;
    // A beam of light, a shadow, and the ability floating in it.
    const beam = g.createLinearGradient(0, CENTER.y - 170, 0, CENTER.y);
    beam.addColorStop(0, 'rgba(255,220,110,0)');
    beam.addColorStop(1, 'rgba(255,220,110,0.55)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(CENTER.x - 30, CENTER.y - 170);
    g.lineTo(CENTER.x + 30, CENTER.y - 170);
    g.lineTo(CENTER.x + 50, CENTER.y);
    g.lineTo(CENTER.x - 50, CENTER.y);
    g.fill();
    stampGlow(g, '#ffd34d', CENTER.x, CENTER.y - lift, 100 * s, 0.8);
    g.fillStyle = 'rgba(50,10,45,0.45)';
    disc(g, CENTER.x, CENTER.y + 8, 26 - lift * 0.2, 11);
    g.fillStyle = '#000';
    g.font = `${54 * s}px ${EMOJI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ABILITY_ICON[cur.pickup], CENTER.x, CENTER.y - lift);
  } else if (cur.nextPickupAt > now) {
    const left = (cur.nextPickupAt - now) / (SHOOTER_ABILITY_EVERY_S * 1000);
    g.strokeStyle = 'rgba(255, 235, 150, 0.95)';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(CENTER.x, CENTER.y, 48, -Math.PI / 2, -Math.PI / 2 + (1 - left) * Math.PI * 2);
    g.stroke();
  }

  // --- bombs: the danger ring on the floor, the ball over it ------------------------------------
  for (const b of cur.bombs) {
    const leftS = Math.max(0, (b.at - now) / 1000);
    const urgent = leftS < 2.5;
    const pulse = urgent ? 1 + 0.16 * Math.sin(now / 60) : 1;
    g.fillStyle = `rgba(255, 40, 60, ${urgent ? 0.2 + 0.1 * Math.sin(now / 60) : 0.13})`;
    disc(g, b.x, b.y, 170);
    g.strokeStyle = 'rgba(255, 80, 80, 0.8)';
    g.lineWidth = 4;
    g.setLineDash([16, 12]);
    g.lineDashOffset = -now / 40;
    g.beginPath();
    g.arc(b.x, b.y, 168, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = 'rgba(45,8,40,0.5)';
    disc(g, b.x + 6, b.y + 8, 24, 12);
    const r = 24 * pulse;
    const by = b.y - r * 0.6;
    const ball = g.createRadialGradient(b.x - r * 0.4, by - r * 0.45, 1, b.x, by, r);
    ball.addColorStop(0, '#8d93a8');
    ball.addColorStop(0.35, '#2b2e3a');
    ball.addColorStop(1, '#08090d');
    g.fillStyle = ball;
    disc(g, b.x, by, r);
    g.strokeStyle = colorOf(seatId(d, b.seat));
    g.lineWidth = 4;
    g.stroke();
    stampGlow(g, '#ffb84d', b.x + r * 0.6, by - r, 22 + Math.random() * 8, 1);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = urgent ? '#ff6a6a' : '#ffe066';
    g.font = `900 27px ${uiFont()}`;
    g.fillText(String(Math.ceil(leftS)), b.x, by + 2);
  }

  // --- whom a tap would shoot at: a dotted line on the floor, in the shooter's colour ------------
  const spot = new Map(cur.players.map((p) => [p.id, p]));
  for (const p of cur.players) {
    const e = p.alive && p.aimId ? spot.get(p.aimId) : null;
    if (!e || p.reloadUntil !== null) continue;
    const a = Math.atan2(e.y - p.y, e.x - p.x);
    const len = Math.min(150, Math.hypot(e.x - p.x, e.y - p.y) - 34);
    if (len < 40) continue;
    g.strokeStyle = colorOf(p.id);
    g.globalAlpha = 0.75;
    g.lineWidth = 4;
    g.setLineDash([3, 13]);
    g.lineCap = 'round';
    g.lineDashOffset = -now / 28;
    g.beginPath();
    g.moveTo(p.x + Math.cos(a) * 32, p.y + 3 + Math.sin(a) * 26);
    g.lineTo(p.x + Math.cos(a) * len, p.y + 3 + Math.sin(a) * len);
    g.stroke();
    g.setLineDash([]);
    g.lineCap = 'butt';
    g.globalAlpha = 1;
  }

  // --- cover and people, from back to front -------------------------------------------------------
  const prevById = new Map(prev?.players.map((p) => [p.id, p]) ?? []);
  const labels: Array<{ x: number; y: number; p: PublicShooter }> = [];
  const items: Array<{ base: number; draw: () => void }> = S.covers.map((c) => ({
    base: c.base,
    draw: () => g.drawImage(c.img, c.x, c.y),
  }));
  for (const p of cur.players) {
    if (!p.alive) continue;
    const q = prevById.get(p.id);
    let x = p.x;
    let y = p.y;
    let moving = false;
    if (q && q.alive && Math.hypot(q.x - x, q.y - y) < 60) {
      moving = Math.hypot(q.x - x, q.y - y) > 0.6;
      x = q.x + (x - q.x) * t;
      y = q.y + (y - q.y) * t;
    }
    const color = colorOf(p.id);
    items.push({
      base: y + 4,
      draw: () => {
        const immune = p.immuneUntil > now;
        g.globalAlpha = immune && Math.floor(now / 110) % 2 === 0 ? 0.45 : 1;
        // A little bigger than the engine's circle, so they read from the couch.
        g.save();
        g.translate(x, y);
        g.scale(1.55, 1.55);
        drawPerson(g, p, 0, 0, moving, color, now);
        g.restore();
        g.globalAlpha = 1;
        if (p.ricochetUntil > now) {
          stampGlow(g, '#35d6ff', x, y - 16, 48, 0.6);
          g.strokeStyle = 'rgba(120, 240, 255, 0.95)';
          g.lineWidth = 3;
          g.setLineDash([9, 7]);
          g.lineDashOffset = -now / 30;
          g.beginPath();
          g.ellipse(x, y - 14, PLAYER_R + 12, PLAYER_R + 16, 0, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
        }
      },
    });
    labels.push({ x, y, p });
  }
  items.sort((a, b) => a.base - b.base);
  for (const i of items) i.draw();

  // The magazine under each character (always on top): pips, or the reload arc.
  for (const { x, y, p } of labels) {
    const ry = y + PLAYER_R + 21;
    if (p.reloadUntil !== null) {
      const prog = 1 - Math.max(0, Math.min(1, (p.reloadUntil - now) / SHOOTER_RELOAD_MS));
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(30,5,30,0.7)';
      g.beginPath();
      g.arc(x, ry, 9, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = '#ffe066';
      g.beginPath();
      g.arc(x, ry, 9, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      g.stroke();
    } else {
      const w = SHOOTER_MAGAZINE * 8;
      g.fillStyle = 'rgba(30,5,30,0.6)';
      roundRect(g, x - w / 2 - 3, ry - 6, w + 5, 12, 5);
      g.fill();
      for (let i = 0; i < SHOOTER_MAGAZINE; i++) {
        g.fillStyle = i < p.ammo ? '#ffe066' : 'rgba(255,255,255,0.18)';
        g.fillRect(x - w / 2 + i * 8, ry - 3.5, 5.5, 7);
      }
    }
  }

  // --- bullets (straight from the host's speed between ticks), missiles -----------------------------
  const ahead = Math.max(0, Math.min(80, renderAt - d.curAt)) / 1000;
  const bl = cur.bullets;
  g.lineCap = 'round';
  for (let i = 0; i < bl.length; i += 5) {
    const x = bl[i] + bl[i + 2] * ahead;
    const y = bl[i + 1] + bl[i + 3] * ahead;
    const sp = Math.hypot(bl[i + 2], bl[i + 3]) || 1;
    const ux = bl[i + 2] / sp;
    const uy = bl[i + 3] / sp;
    const col = colorOf(seatId(d, bl[i + 4]));
    g.fillStyle = 'rgba(45,8,40,0.4)';
    disc(g, x, y + 3, 6, 3);
    const yy = y - GUN_Z;
    g.strokeStyle = `${shade(col, 0.1)}88`;
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(x - ux * 34, yy - uy * 34);
    g.lineTo(x, yy);
    g.stroke();
    g.strokeStyle = '#fff6c8';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x - ux * 14, yy - uy * 14);
    g.lineTo(x, yy);
    g.stroke();
    stampGlow(g, '#ffd34d', x, yy, 20, 0.9);
  }
  g.lineCap = 'butt';
  for (const m of cur.missiles) {
    g.fillStyle = 'rgba(45,8,40,0.45)';
    disc(g, m.x, m.y + 6, 24, 8);
    if (Math.random() < 0.5)
      bits.burst(now, m.x - Math.cos(m.dir) * 26, m.y - Math.sin(m.dir) * 26, 1, ['#cbb4b8'], {
        speed: 26,
        up: 30,
        life: 700,
        size: 11,
        kind: 'smoke',
      });
    g.save();
    g.translate(m.x, m.y - GUN_Z);
    stampGlow(g, '#ff8a1f', -Math.cos(m.dir) * 34, -Math.sin(m.dir) * 34, 44, 1);
    g.rotate(m.dir);
    g.fillStyle = '#ffd34d';
    g.beginPath();
    g.moveTo(-24, -6);
    g.lineTo(-46 - Math.random() * 14, 0);
    g.lineTo(-24, 6);
    g.fill();
    const hull = g.createLinearGradient(0, -9, 0, 9);
    hull.addColorStop(0, '#ffffff');
    hull.addColorStop(1, '#7c879c');
    g.fillStyle = hull;
    roundRect(g, -26, -8, 38, 16, 6);
    g.fill();
    g.fillStyle = colorOf(seatId(d, m.seat));
    g.beginPath();
    g.moveTo(10, -8);
    g.quadraticCurveTo(28, 0, 10, 8);
    g.fill();
    g.fillRect(-26, -13, 10, 26);
    g.restore();
  }

  // --- blasts: a flash, a ball of fire that rises, a ring on the floor -------------------------------
  for (const b of cur.blasts) {
    const age = now - b.at;
    if (age < 0 || age > 900) continue;
    const k = age / 900;
    const r = b.r * (0.4 + k * 0.7);
    g.strokeStyle = `rgba(255, 230, 170, ${0.9 * (1 - k)})`;
    g.lineWidth = 14 * (1 - k) + 1;
    g.beginPath();
    g.ellipse(b.x, b.y, r * 1.15, r * 0.95, 0, 0, Math.PI * 2);
    g.stroke();
    const fy = b.y - k * b.r * 0.35;
    const grd = g.createRadialGradient(b.x, fy, 4, b.x, fy, r);
    grd.addColorStop(0, `rgba(255, 250, 215, ${1 - k})`);
    grd.addColorStop(0.45, `rgba(255, 150, 40, ${0.85 * (1 - k)})`);
    grd.addColorStop(1, 'rgba(255, 40, 40, 0)');
    g.fillStyle = grd;
    disc(g, b.x, fy, r);
    if (age < 220) stampGlow(g, '#ffe6b0', b.x, b.y, b.r * 1.8, 1 - age / 220);
  }
  bits.draw(g, now);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.direction = 'ltr';
  g.font = `900 40px ${uiFont()}`;
  g.lineJoin = 'round';
  for (const p of plus) {
    const k = (now - p.at) / 800;
    g.globalAlpha = Math.min(1, (1 - k) * 2);
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(30,5,30,0.9)';
    g.strokeText(`+${p.points}`, p.x, p.y - 62 - k * 46);
    g.fillStyle = shade(p.color, 0.35);
    g.fillText(`+${p.points}`, p.x, p.y - 62 - k * 46);
  }
  g.globalAlpha = 1;
  g.direction = 'inherit';

  // The front parapet, nearest to us.
  g.fillStyle = '#ffd0a4';
  g.fillRect(-16, AH - 6, AW + 32, 14);
  const lip = g.createLinearGradient(0, AH + 8, 0, AH + 26);
  lip.addColorStop(0, '#d98a6c');
  lip.addColorStop(1, '#9b4f4c');
  g.fillStyle = lip;
  g.fillRect(-16, AH + 8, AW + 32, 18);
  g.restore();

  // --- names and life points, in screen space ---------------------------------------------------------
  const fs = Math.max(15, Math.min(26, ch / 38));
  const heartsAt = (y: number) => Math.max(fs * 2.1, oy + (y - PLAYER_R - 58) * z);
  drawNameTags(
    g,
    labels.map(({ x, y, p }) => ({
      key: p.id,
      text:
        (p.asleep ? '💤 ' : '') + nameOf(p.id) + (p.ability ? ` ${ABILITY_ICON[p.ability]}` : ''),
      x: ox + x * z,
      y: heartsAt(y) - fs * 0.55,
      side: 'above' as const,
      size: fs,
      color: d.colorOf(p.id),
      crown: p.id === d.leader,
    })),
    { x0: 6, y0: 4, x1: cw - 6, y1: ch - 6 },
  );
  for (const { x, y, p } of labels) {
    const sx = ox + x * z;
    const sy = heartsAt(y);
    for (let i = 0; i < SHOOTER_HP; i++) {
      const hx = sx + (i - (SHOOTER_HP - 1) / 2) * fs * 0.62;
      g.fillStyle = 'rgba(30,5,30,0.85)';
      disc(g, hx, sy - fs * 0.2, fs * 0.29);
      g.fillStyle = i < p.hp ? '#ff3b5c' : 'rgba(255,255,255,0.16)';
      disc(g, hx, sy - fs * 0.2, fs * 0.21);
    }
  }
}

function seatId(d: DrawCtx<PublicShooterWorld>, seat: number): string {
  return d.cur.players.find((p) => p.seat === seat)?.id ?? '';
}
