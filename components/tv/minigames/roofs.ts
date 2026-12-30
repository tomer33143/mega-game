import {
  shooterMap,
  type Cover,
  type ShooterMap,
  type ShooterMapId,
} from '@/lib/games/shooter/map';
import { canvasOf, disc, roundRect, shade } from './fx2d';

/**
 * How the six roofs look (their layouts are in `lib/games/shooter/map.ts`): the floor, what
 * stands on it, the building in front and the world around it. Everything is painted once
 * per roof and size, and all of it is drawn here in code. A new roof: a `Look`, and a
 * drawing for every kind of cover it uses.
 */

const COVER_H: Record<Cover['kind'], number> = {
  stairs: 58,
  heaters: 40,
  ac: 30,
  pillar: 52,
  solar: 24,
  wall: 34,
  lodge: 54,
  pine: 74,
  snow: 30,
  ice: 34,
  container: 56,
  crate: 42,
  barrels: 38,
  hedge: 34,
  greenhouse: 44,
  tree: 44,
  sign: 40,
  vent: 34,
  skylight: 22,
  antenna: 70,
  column: 62,
  dome: 60,
  ruin: 32,
};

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
    // --- the snowy roof ---
    case 'lodge': {
      box(g, x, y, w, h, z, '#f4f9ff', '#8a5a3c');
      g.fillStyle = 'rgba(50,25,15,0.35)';
      for (let i = 1; i < 5; i++) g.fillRect(x, y + h - z + (i * z) / 5, w, 2.5);
      // Snow hanging over the edge, a chimney, a warm window.
      g.fillStyle = '#ffffff';
      for (let i = 0; i < w / 17; i++) disc(g, x + 9 + i * 17, y + h - z + 1, 10, 5 + (i % 3) * 2);
      box(g, x + w * 0.68, y - z + 16, 30, 24, 26, '#5a4a55', '#94564a');
      const lamp = g.createLinearGradient(0, y + h - 40, 0, y + h - 14);
      lamp.addColorStop(0, '#fff0b0');
      lamp.addColorStop(1, '#ffae4a');
      g.fillStyle = '#4a2a1a';
      g.fillRect(x + w * 0.2 - 4, y + h - 42, 48, 32);
      g.fillStyle = lamp;
      g.fillRect(x + w * 0.2, y + h - 38, 40, 24);
      g.fillStyle = '#4a2a1a';
      g.fillRect(x + w * 0.2 + 18, y + h - 38, 4, 24);
      break;
    }
    case 'pine': {
      const cx = x + w / 2;
      const by = y + h - 6;
      g.fillStyle = '#5b3b28';
      g.fillRect(cx - 6, by - 16, 12, 18);
      for (let i = 0; i < 3; i++) {
        const r = w * (0.72 - i * 0.16);
        const ty = by - 12 - i * z * 0.27;
        const leaf = g.createLinearGradient(cx - r, 0, cx + r, 0);
        leaf.addColorStop(0, '#3f9a6e');
        leaf.addColorStop(1, '#14523f');
        g.fillStyle = leaf;
        g.beginPath();
        g.moveTo(cx - r, ty);
        g.quadraticCurveTo(cx, ty + r * 0.42, cx + r, ty);
        g.lineTo(cx, ty - z * 0.5);
        g.closePath();
        g.fill();
        g.fillStyle = '#f7fbff';
        g.beginPath();
        g.moveTo(cx - r * 0.5, ty - z * 0.25);
        g.quadraticCurveTo(cx - r * 0.1, ty - z * 0.12, cx + r * 0.3, ty - z * 0.3);
        g.lineTo(cx, ty - z * 0.5);
        g.closePath();
        g.fill();
      }
      break;
    }
    case 'snow': {
      // A bank of snow, packed by hand.
      const body = g.createLinearGradient(0, y - z, 0, y + h);
      body.addColorStop(0, '#ffffff');
      body.addColorStop(0.55, '#e6f0fb');
      body.addColorStop(1, '#86a4cb');
      g.fillStyle = body;
      roundRect(g, x - 2, y - z, w + 4, h + z, 18);
      g.fill();
      g.strokeStyle = 'rgba(70,100,150,0.55)';
      g.lineWidth = 2.5;
      g.stroke();
      g.fillStyle = 'rgba(110,145,195,0.35)';
      for (let i = 0; i < (w * h) / 1300; i++)
        disc(g, x + 12 + ((i * 37) % Math.max(1, w - 24)), y - z + 16 + ((i * 53) % h), 5, 3);
      break;
    }
    case 'ice': {
      const top = g.createLinearGradient(x, y - z, x + w, y + h - z);
      top.addColorStop(0, '#f2fdff');
      top.addColorStop(1, '#8fdcf5');
      box(g, x, y, w, h, z, '#a9e6fa', '#3f9fd0');
      g.fillStyle = top;
      g.fillRect(x + 4, y - z + 4, w - 8, h - 8);
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x + w * 0.15, y - z + h * 0.75);
      g.lineTo(x + w * 0.45, y - z + h * 0.2);
      g.moveTo(x + w * 0.35, y - z + h * 0.8);
      g.lineTo(x + w * 0.55, y - z + h * 0.42);
      g.moveTo(x + w * 0.72, y + h - z + 6);
      g.lineTo(x + w * 0.62, y + h - 6);
      g.stroke();
      break;
    }
    // --- the harbour ---
    case 'container': {
      const hue = ['#d8483c', '#2f7fc4', '#e0962a', '#2f9c78'][Math.round(x + y * 3) % 4];
      box(g, x, y, w, h, z, hue, shade(hue, -0.25));
      g.strokeStyle = 'rgba(0,0,0,0.22)';
      g.lineWidth = 3;
      g.beginPath();
      if (w > h)
        for (let k = x + 12; k < x + w - 4; k += 13) {
          g.moveTo(k, y - z + 5);
          g.lineTo(k, y + h - z - 5);
        }
      else
        for (let k = y - z + 12; k < y + h - z - 4; k += 13) {
          g.moveTo(x + 5, k);
          g.lineTo(x + w - 5, k);
        }
      for (let k = x + 9; k < x + w - 4; k += 11) {
        g.moveTo(k, y + h - z + 4);
        g.lineTo(k, y + h - 3);
      }
      g.stroke();
      g.strokeStyle = shade(hue, 0.45);
      g.lineWidth = 4;
      g.strokeRect(x + 2, y - z + 2, w - 4, h - 4);
      break;
    }
    case 'crate': {
      box(g, x, y, w, h, z, '#d9a566', '#9c6a38');
      g.strokeStyle = '#6e4522';
      g.lineWidth = 5;
      g.strokeRect(x + 3, y - z + 3, w - 6, h - 6);
      g.strokeRect(x + 3, y + h - z + 3, w - 6, z - 6);
      g.beginPath();
      g.moveTo(x + 5, y - z + 5);
      g.lineTo(x + w - 5, y + h - z - 5);
      g.moveTo(x + 5, y + h - z + 5);
      g.lineTo(x + w - 5, y + h - 5);
      g.stroke();
      break;
    }
    case 'barrels': {
      const r = w * 0.27;
      for (const [i, [px, py]] of [
        [0.28, 0.32],
        [0.74, 0.4],
        [0.3, 0.78],
        [0.75, 0.86],
      ].entries()) {
        const cx = x + w * px;
        const by = y + h * py;
        const c1 = i % 2 ? '#e2b52c' : '#3d8fb8';
        const side = g.createLinearGradient(cx - r, 0, cx + r, 0);
        side.addColorStop(0, shade(c1, 0.35));
        side.addColorStop(1, shade(c1, -0.45));
        g.fillStyle = side;
        g.beginPath();
        g.ellipse(cx, by, r, r * 0.55, 0, 0, Math.PI);
        g.lineTo(cx - r, by - z);
        g.lineTo(cx + r, by - z);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(cx - r, by - z * 0.62, r * 2, 3);
        g.fillStyle = shade(c1, 0.2);
        disc(g, cx, by - z, r, r * 0.55);
        g.fillStyle = shade(c1, -0.3);
        disc(g, cx + r * 0.3, by - z, r * 0.22, r * 0.13);
      }
      break;
    }
    // --- the roof garden ---
    case 'hedge': {
      box(g, x, y, w, h, z, '#4fae4a', '#256b33');
      for (let i = 0; i < (w * (h + z)) / 190; i++) {
        const px = x + 7 + ((i * 47) % Math.max(1, w - 14));
        const py = y - z + 6 + ((i * 29) % Math.max(1, h + z - 14));
        const top = py < y + h - z;
        g.fillStyle = top ? (i % 2 ? '#7bd067' : '#5dbb52') : i % 2 ? '#2f7f3b' : '#1f5c2c';
        disc(g, px, py, 7, 5.5);
        if (top && i % 7 === 0) {
          g.fillStyle = i % 2 ? '#ff8fc0' : '#ffffff';
          disc(g, px, py, 4);
        }
      }
      break;
    }
    case 'greenhouse': {
      box(g, x, y, w, h, z, '#c9f2e2', '#7fc9b4');
      g.fillStyle = 'rgba(40,130,70,0.55)';
      for (let i = 0; i < w / 24; i++)
        disc(g, x + 14 + i * 24, y - z + h * (i % 2 ? 0.35 : 0.68), 12, 10);
      const shine = g.createLinearGradient(x, y - z, x + w, y + h);
      shine.addColorStop(0, 'rgba(255,255,255,0.65)');
      shine.addColorStop(0.4, 'rgba(255,255,255,0.08)');
      shine.addColorStop(0.55, 'rgba(255,255,255,0.4)');
      shine.addColorStop(1, 'rgba(255,255,255,0.05)');
      g.fillStyle = shine;
      g.fillRect(x, y - z, w, h + z);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 3.5;
      g.strokeRect(x + 2, y - z + 2, w - 4, h - 4);
      g.beginPath();
      for (let k = x + w / 5; k < x + w - 5; k += w / 5) {
        g.moveTo(k, y - z);
        g.lineTo(k, y + h);
      }
      g.moveTo(x, y - z + h / 2);
      g.lineTo(x + w, y - z + h / 2);
      g.stroke();
      break;
    }
    case 'tree': {
      const cx = x + w / 2;
      const by = y + h;
      box(g, x + 4, y + h * 0.42, w - 8, h * 0.58, 20, '#8a5b3a', '#b9653f');
      g.fillStyle = '#6e4428';
      g.fillRect(cx - 5, by - 46, 10, 26);
      for (const [dx, dy, r, col] of [
        [-13, -52, 21, '#3c9a46'],
        [14, -54, 21, '#328a40'],
        [0, -70, 23, '#59bd56'],
        [-3, -50, 19, '#4bab4d'],
      ] as const) {
        g.fillStyle = col;
        disc(g, cx + dx, by + dy, r, r * 0.86);
      }
      g.fillStyle = '#ff9d2e';
      for (const [dx, dy] of [
        [-16, -56],
        [8, -74],
        [16, -50],
        [-2, -52],
      ])
        disc(g, cx + dx, by + dy, 5);
      break;
    }
    // --- the neon roof ---
    case 'sign': {
      const hue = x + w / 2 < 800 ? '#ff3fae' : '#25d6ff';
      box(g, x, y, w, h, z, '#2c2350', '#17102f');
      g.lineWidth = 5;
      g.strokeStyle = hue;
      g.strokeRect(x + 5, y - z + 5, w - 10, h - 10);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 1.6;
      g.strokeRect(x + 5, y - z + 5, w - 10, h - 10);
      if (w > h)
        for (let i = 0; i < w / 26 - 1; i++) {
          g.fillStyle = i % 2 ? hue : '#ffe45c';
          g.fillRect(x + 12 + i * 26, y + h - z + 9, 15, z - 18);
        }
      break;
    }
    case 'vent': {
      box(g, x, y, w, h, z, '#4a4574', '#2a2548');
      const r = Math.min(w, h) * 0.4;
      const fx = x + w / 2;
      const fy = y - z + h / 2;
      g.fillStyle = '#120d26';
      disc(g, fx, fy, r, r * 0.92);
      g.strokeStyle = '#8f7dff';
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(fx, fy, r, r * 0.92, 0, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#6f66a8';
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        g.beginPath();
        g.moveTo(fx, fy);
        g.arc(fx, fy, r * 0.86, a, a + 0.55);
        g.closePath();
        g.fill();
      }
      g.fillStyle = '#c9c2ff';
      disc(g, fx, fy, r * 0.16);
      break;
    }
    case 'skylight': {
      box(g, x, y, w, h, z, '#ffe9a6', '#3a2f63');
      const lit = g.createLinearGradient(x, y - z, x + w, y + h - z);
      lit.addColorStop(0, '#fff7d1');
      lit.addColorStop(0.5, '#ffd05a');
      lit.addColorStop(1, '#ff9d4a');
      g.fillStyle = lit;
      g.fillRect(x + 6, y - z + 6, w - 12, h - 12);
      g.strokeStyle = '#3a2f63';
      g.lineWidth = 5;
      g.beginPath();
      for (let k = 1; k < 4; k++) {
        g.moveTo(x + (w * k) / 4, y - z);
        g.lineTo(x + (w * k) / 4, y + h - z);
      }
      g.moveTo(x, y - z + h / 2);
      g.lineTo(x + w, y - z + h / 2);
      g.stroke();
      break;
    }
    case 'antenna': {
      box(g, x, y, w, h, 24, '#4a4574', '#2a2548');
      const cx = x + w / 2;
      const by = y + h / 2 - 24;
      g.strokeStyle = '#b9b3e6';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(cx - 13, by + 6);
      g.lineTo(cx, by - z + 4);
      g.lineTo(cx + 13, by + 6);
      for (const k of [0.3, 0.6]) {
        g.moveTo(cx - 13 * (1 - k), by + 6 - (z + 2) * k);
        g.lineTo(cx + 13 * (1 - k), by + 6 - (z + 2) * k);
      }
      g.stroke();
      g.fillStyle = '#ff4d5e';
      disc(g, cx, by - z + 3, 6);
      break;
    }
    // --- the palace ---
    case 'column': {
      const cx = x + w / 2;
      const r = w * 0.42;
      box(g, x, y, w, h, 12, '#f6e6c3', '#c79f63');
      const by = y + h / 2 - 8;
      const side = g.createLinearGradient(cx - r, 0, cx + r, 0);
      side.addColorStop(0, '#fff6df');
      side.addColorStop(0.5, '#e7cd97');
      side.addColorStop(1, '#a87b45');
      g.fillStyle = side;
      g.beginPath();
      g.ellipse(cx, by, r, r * 0.55, 0, 0, Math.PI);
      g.lineTo(cx - r, by - z);
      g.lineTo(cx + r, by - z);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(120,80,35,0.35)';
      g.lineWidth = 2;
      g.beginPath();
      for (const k of [-0.5, 0, 0.5]) {
        g.moveTo(cx + r * k, by - z + 6);
        g.lineTo(cx + r * k, by + 6);
      }
      g.stroke();
      g.fillStyle = '#2f8f9c';
      g.fillRect(cx - r - 2, by - z + 4, r * 2 + 4, 7);
      g.fillStyle = '#fff3d6';
      disc(g, cx, by - z, r + 4, r * 0.62);
      break;
    }
    case 'dome': {
      box(g, x, y, w, h, 26, '#f3dfb4', '#c39657');
      const cx = x + w / 2;
      const cy = y + h * 0.62 - 26;
      const r = w * 0.44;
      const ball = g.createRadialGradient(
        cx - r * 0.4,
        cy - r * 0.7,
        4,
        cx,
        cy - r * 0.2,
        r * 1.15,
      );
      ball.addColorStop(0, '#aef3ee');
      ball.addColorStop(0.4, '#2fa9b4');
      ball.addColorStop(1, '#0f5568');
      g.fillStyle = ball;
      g.beginPath();
      g.ellipse(cx, cy, r, r * 0.45, 0, 0, Math.PI);
      g.bezierCurveTo(cx - r * 1.05, cy - r * 0.75, cx - r * 0.3, cy - r, cx, cy - r * 1.25);
      g.bezierCurveTo(cx + r * 0.3, cy - r, cx + r * 1.05, cy - r * 0.75, cx + r, cy);
      g.fill();
      g.strokeStyle = '#ffd766';
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(cx, cy, r, r * 0.45, 0, 0.1, Math.PI - 0.1);
      g.stroke();
      g.fillStyle = '#ffd766';
      disc(g, cx, cy - r * 1.28, 6);
      break;
    }
    case 'ruin': {
      box(g, x, y, w, h, z, '#ecd3a0', '#b98a50');
      g.strokeStyle = 'rgba(110,70,30,0.4)';
      g.lineWidth = 2.5;
      g.beginPath();
      for (let row = 0; row < 2; row++) {
        const ry = y + h - z + (row * z) / 2;
        g.moveTo(x, ry);
        g.lineTo(x + w, ry);
        for (let k = x + (row ? 14 : 28); k < x + w; k += 34) {
          g.moveTo(k, ry);
          g.lineTo(k, ry + z / 2);
        }
      }
      g.stroke();
      g.fillStyle = '#2f8f9c';
      for (let k = x + 14; k < x + w - 8; k += 26) {
        g.save();
        g.translate(k, y - z + h / 2);
        g.rotate(Math.PI / 4);
        g.fillRect(-6, -6, 12, 12);
        g.restore();
      }
      break;
    }
  }
}

type G = CanvasRenderingContext2D;

export interface Look {
  floor(g: G, w: number, h: number): void;
  /** The round place in the middle, where the abilities land. */
  pad: { fill: string; ring: string };
  shadow: string;
  /** The parapet: behind, its top, its sides, the front and the lip under it. */
  rim: { back: string; top: string; left: string; right: string; front: string; lip: string };
  /** The front of the building: top, bottom, a lit window and a dark one. */
  wall: { top: string; bottom: string; lit: string; dark: string };
  around(g: G, w: number, h: number): void;
}

const fill = (g: G, x0: number, y0: number, x1: number, y1: number, ...stops: string[]) => {
  const l = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => l.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = l;
};

/** The same "random" numbers every time, so a repaint does not move anything. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Square tiles, each a little lighter or darker, with a lit edge and a joint. */
function tiles(g: G, w: number, h: number, T: number, light: string, dark: string) {
  const rnd = dice(41);
  for (let y = 0; y < h; y += T)
    for (let x = 0; x < w; x += T) {
      const n = rnd();
      g.globalAlpha = Math.abs(n - 0.5) * 0.3;
      g.fillStyle = n < 0.5 ? light : dark;
      g.fillRect(x, y, T, T);
      g.globalAlpha = 0.22;
      g.fillStyle = light;
      g.fillRect(x + 1, y + 1, T - 2, 2);
      g.fillStyle = dark;
      g.fillRect(x, y + T - 2, T, 2);
      g.fillRect(x + T - 2, y, 2, T);
    }
  g.globalAlpha = 1;
}

/** Rows of houses with windows, the far ones first. */
function houses(
  g: G,
  w: number,
  h: number,
  layers: Array<{ color: string; window: string; y: number; many: number }>,
) {
  const rnd = dice(7);
  for (const L of layers)
    for (let x = -20; x < w;) {
      const bw = 40 + rnd() * 70;
      const by = h * L.y + rnd() * h * 0.12;
      g.fillStyle = L.color;
      g.fillRect(x, by, bw, h);
      g.fillStyle = L.window;
      for (let wy = by + 8; wy < h; wy += 15)
        for (let wx = x + 7; wx < x + bw - 8; wx += 13)
          if (rnd() < L.many) g.fillRect(wx, wy, 6, 8);
      x += bw + 4;
    }
}

/** A line of hills from edge to edge, filled down to the bottom. */
function hills(g: G, w: number, h: number, y: number, tall: number, step: number, seed: number) {
  const rnd = dice(seed);
  g.beginPath();
  g.moveTo(-10, h);
  for (let x = -10, up = false; x < w + step; x += step, up = !up)
    g.lineTo(x, y - (up ? tall * (0.5 + rnd() * 0.5) : rnd() * tall * 0.3));
  g.lineTo(w + 10, h);
  g.closePath();
  g.fill();
}

const LOOKS: Record<ShooterMapId, Look> = {
  sunset: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#e2a97c', '#c58563', '#8a5560');
      g.fillRect(0, 0, w, h);
      tiles(g, w, h, 60, '#ffebd2', '#3c0f28');
      // A long warm streak of sun across the roof.
      fill(
        g,
        0,
        0,
        w,
        h * 0.5,
        'rgba(255,220,140,0)',
        'rgba(255,220,140,0.28)',
        'rgba(255,220,140,0)',
      );
      g.fillRect(0, 0, w, h);
    },
    pad: { fill: 'rgba(70,25,60,0.35)', ring: 'rgba(255,225,130,0.9)' },
    shadow: '50,10,45',
    rim: {
      back: '#8d4a4c',
      top: '#ffd9b0',
      left: '#f3bd93',
      right: '#d18f76',
      front: '#ffd0a4',
      lip: '#b9685a',
    },
    wall: { top: '#b4614f', bottom: '#3b1740', lit: '#ffd98a', dark: '#5b2a52' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#ff9e5e', '#d2506a', '#5a2456', '#221043');
      g.fillRect(0, 0, w, h);
      houses(g, w, h, [
        { color: '#7c2f62', window: 'rgba(255,190,130,0.35)', y: 0.04, many: 0.42 },
        { color: '#2c1450', window: 'rgba(255,200,110,0.75)', y: 0.16, many: 0.42 },
      ]);
    },
  },
  snow: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#c3d9ef', '#9dbadb', '#6f8fbd');
      g.fillRect(0, 0, w, h);
      const rnd = dice(99);
      // Drifts, the marks of a sledge, footprints.
      for (let i = 0; i < 46; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,255,255,0.2)' : 'rgba(60,90,150,0.12)';
        disc(g, rnd() * w, rnd() * h, 60 + rnd() * 120, 14 + rnd() * 24);
      }
      g.strokeStyle = 'rgba(70,100,160,0.35)';
      g.lineWidth = 5;
      for (const k of [0, 26]) {
        g.beginPath();
        g.moveTo(-10, h * 0.78 + k);
        g.bezierCurveTo(w * 0.3, h * 0.5 + k, w * 0.6, h * 1.02 + k, w + 10, h * 0.62 + k);
        g.stroke();
      }
      g.fillStyle = 'rgba(70,100,160,0.4)';
      for (let i = 0; i < 26; i++)
        disc(g, w * 0.1 + i * 26, h * 0.3 + Math.sin(i / 4) * 40 + (i % 2 ? 9 : -9), 7, 4.5);
    },
    pad: { fill: 'rgba(40,80,150,0.4)', ring: 'rgba(255,240,170,0.95)' },
    shadow: '35,60,120',
    rim: {
      back: '#5d7fae',
      top: '#ffffff',
      left: '#f1f7ff',
      right: '#c3d6ee',
      front: '#ffffff',
      lip: '#9db8da',
    },
    wall: { top: '#7a4a38', bottom: '#2c1b2e', lit: '#ffd27a', dark: '#4a2f36' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#8fc4ee', '#c8e2f6', '#7ea3cf', '#3c5a8e');
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#a9c4e2';
      hills(g, w, h, h * 0.2, h * 0.19, 90, 11);
      g.fillStyle = '#f4f9ff';
      hills(g, w, h, h * 0.27, h * 0.16, 130, 23);
      const rnd = dice(5);
      for (let i = 0; i < 120; i++) {
        const x = rnd() * w;
        const y = h * (0.3 + rnd() * 0.7);
        const s = 10 + rnd() * 20;
        g.fillStyle = i % 2 ? '#2f6a62' : '#24544f';
        g.beginPath();
        g.moveTo(x - s * 0.5, y);
        g.lineTo(x, y - s * 1.6);
        g.lineTo(x + s * 0.5, y);
        g.fill();
      }
    },
  },
  port: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#74879c', '#56687f', '#3a485e');
      g.fillRect(0, 0, w, h);
      tiles(g, w, h, 100, '#d6e6f5', '#0d1626');
      // Painted lanes, and black and yellow stripes along the edge.
      g.strokeStyle = 'rgba(255,208,60,0.75)';
      g.lineWidth = 7;
      g.setLineDash([46, 34]);
      g.beginPath();
      g.moveTo(0, h * 0.5);
      g.lineTo(w, h * 0.5);
      g.moveTo(w * 0.5, 0);
      g.lineTo(w * 0.5, h);
      g.stroke();
      g.setLineDash([]);
      for (const y of [0, h - 16])
        for (let x = -16, i = 0; x < w; x += 32, i++) {
          g.fillStyle = i % 2 ? '#1d2430' : '#f0b92c';
          g.beginPath();
          g.moveTo(x, y + 16);
          g.lineTo(x + 16, y);
          g.lineTo(x + 48, y);
          g.lineTo(x + 32, y + 16);
          g.fill();
        }
      const rnd = dice(17);
      g.fillStyle = 'rgba(15,20,35,0.22)';
      for (let i = 0; i < 9; i++) disc(g, rnd() * w, rnd() * h, 30 + rnd() * 50, 12 + rnd() * 20);
    },
    pad: { fill: 'rgba(12,20,40,0.45)', ring: 'rgba(255,208,60,0.95)' },
    shadow: '8,14,32',
    rim: {
      back: '#2c394d',
      top: '#a9bbd0',
      left: '#8b9eb6',
      right: '#66788f',
      front: '#b8c8da',
      lip: '#4c5c72',
    },
    wall: { top: '#3f5068', bottom: '#0f1626', lit: '#9fe0ff', dark: '#26344a' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#0d1c3c', '#27487a', '#1a3a63', '#081426');
      g.fillRect(0, 0, w, h);
      // The sea with the lights in it, a ship, and cranes over all.
      const rnd = dice(31);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = i % 5 ? 'rgba(150,200,255,0.16)' : 'rgba(255,214,120,0.4)';
        g.fillRect(rnd() * w, h * (0.2 + rnd() * 0.8), 16 + rnd() * 46, 2.5);
      }
      for (let i = 0; i < 9; i++) {
        const x = (w * (i + 0.3)) / 8.6;
        const top = h * (0.02 + rnd() * 0.05);
        g.strokeStyle = i % 2 ? '#c4583e' : '#8e4436';
        g.lineWidth = 7;
        g.beginPath();
        g.moveTo(x, h);
        g.lineTo(x, top);
        g.moveTo(x - 40, top + 26);
        g.lineTo(x + 90, top + 10);
        g.moveTo(x, top);
        g.lineTo(x + 60, top + 14);
        g.stroke();
        g.fillStyle = '#ff5a4a';
        disc(g, x, top, 5);
      }
    },
  },
  garden: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#a9d873', '#7dbd58', '#4f9150');
      g.fillRect(0, 0, w, h);
      // Mown in stripes, stone paths, daisies.
      for (let i = 0; i * 80 < w; i += 2) {
        g.fillStyle = 'rgba(255,255,220,0.12)';
        g.fillRect(i * 80, 0, 80, h);
      }
      const rnd = dice(63);
      const stone = (x: number, y: number) => {
        const r = 21 + rnd() * 6;
        g.fillStyle = 'rgba(30,70,30,0.35)';
        disc(g, x + 2, y + 4, r, r * 0.72);
        g.fillStyle = ['#e9e2cf', '#d8cfb8', '#f3eede'][Math.floor(rnd() * 3)];
        disc(g, x, y, r, r * 0.72);
      };
      for (let x = 24; x < w; x += 56) stone(x, h / 2 + Math.sin(x / 90) * 10);
      for (let y = 24; y < h; y += 48) stone(w / 2 + Math.sin(y / 70) * 10, y);
      for (let i = 0; i < 150; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        g.fillStyle = i % 3 ? '#ffffff' : '#ffd6ea';
        for (let k = 0; k < 5; k++)
          disc(g, x + Math.cos(k * 1.257) * 4, y + Math.sin(k * 1.257) * 3.4, 2.6);
        g.fillStyle = '#ffc93a';
        disc(g, x, y, 2.4);
      }
    },
    pad: { fill: 'rgba(30,80,50,0.45)', ring: 'rgba(255,246,190,0.95)' },
    shadow: '20,60,35',
    rim: {
      back: '#8c6240',
      top: '#f3dcb4',
      left: '#e3c190',
      right: '#bf9463',
      front: '#f3dcb4',
      lip: '#a5774a',
    },
    wall: { top: '#d9b58a', bottom: '#6b4a4f', lit: '#c6f1ff', dark: '#8d6a55' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#5cb8f2', '#b8e5fb', '#8fcf9a', '#3f7f5a');
      g.fillRect(0, 0, w, h);
      const rnd = dice(77);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < 8; i++) {
        const x = rnd() * w;
        const y = h * rnd() * 0.12;
        for (let k = 0; k < 4; k++) disc(g, x + k * 26, y + (k % 2) * 8, 30, 15);
      }
      houses(g, w, h, [
        { color: '#cfe0ea', window: 'rgba(90,140,180,0.5)', y: 0.08, many: 0.5 },
        { color: '#a8c4cf', window: 'rgba(255,255,255,0.5)', y: 0.2, many: 0.5 },
      ]);
      for (let i = 0; i < 150; i++) {
        g.fillStyle = ['#3f9a4c', '#5ab45a', '#2f7f45'][i % 3];
        disc(g, rnd() * w, h * (0.42 + rnd() * 0.6), 20 + rnd() * 20, 16 + rnd() * 14);
      }
    },
  },
  neon: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#3b2f73', '#2a2158', '#1c1640');
      g.fillRect(0, 0, w, h);
      tiles(g, w, h, 75, '#a79bff', '#060312');
      // Lights sunk in the floor.
      g.lineWidth = 9;
      for (const [color, k] of [
        ['255,63,174', 0.12],
        ['37,214,255', 0.2],
      ] as const) {
        g.strokeStyle = `rgba(${color},0.25)`;
        roundRect(g, w * k, h * k, w * (1 - 2 * k), h * (1 - 2 * k), 60);
        g.stroke();
        g.save();
        g.lineWidth = 3;
        g.strokeStyle = `rgba(${color},0.85)`;
        g.stroke();
        g.restore();
      }
      const puddle = dice(13);
      for (let i = 0; i < 12; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,63,174,0.13)' : 'rgba(37,214,255,0.13)';
        disc(g, puddle() * w, puddle() * h, 50 + puddle() * 70, 16 + puddle() * 22);
      }
    },
    pad: { fill: 'rgba(10,4,34,0.55)', ring: 'rgba(120,240,255,0.95)' },
    shadow: '5,2,20',
    rim: {
      back: '#1b1440',
      top: '#ff5fc0',
      left: '#6d5fc4',
      right: '#4b3f94',
      front: '#25d6ff',
      lip: '#2c2363',
    },
    wall: { top: '#2a2055', bottom: '#080414', lit: '#ff7fd0', dark: '#1a1238' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#1a0b3d', '#54206f', '#2a1259', '#07031a');
      g.fillRect(0, 0, w, h);
      houses(g, w, h, [
        { color: '#3a1a66', window: 'rgba(255,120,210,0.45)', y: 0.02, many: 0.35 },
        { color: '#160a38', window: 'rgba(90,225,255,0.7)', y: 0.14, many: 0.3 },
      ]);
    },
  },
  palace: {
    floor(g, w, h) {
      fill(g, 0, 0, w, h, '#eccd92', '#d7ac6d', '#a87849');
      g.fillRect(0, 0, w, h);
      tiles(g, w, h, 90, '#fff4d8', '#5a3110');
      // A carpet of mosaic around the middle and along the edges.
      const gem = (x: number, y: number, s: number, c: string) => {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x, y - s);
        g.lineTo(x + s, y);
        g.lineTo(x, y + s);
        g.lineTo(x - s, y);
        g.fill();
      };
      for (let x = 45; x < w; x += 45)
        for (const y of [24, h - 24]) gem(x, y, 11, (x / 45) % 2 ? '#2f8f9c' : '#c3543e');
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const at = (r: number) => [w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r] as const;
        gem(...at(112), 12, k % 2 ? '#2f8f9c' : '#f7ecd0');
        if (k % 2) gem(...at(142), 10, '#c3543e');
      }
    },
    pad: { fill: 'rgba(15,85,104,0.6)', ring: 'rgba(255,215,102,0.95)' },
    shadow: '80,40,15',
    rim: {
      back: '#9c6b3b',
      top: '#fbe9c2',
      left: '#f0d49d',
      right: '#c9a064',
      front: '#fbe9c2',
      lip: '#b4844b',
    },
    wall: { top: '#cf9d5f', bottom: '#5a2f38', lit: '#ffe39a', dark: '#8a5a3c' },
    around(g, w, h) {
      fill(g, 0, 0, 0, h, '#2b2a6b', '#8a4b8f', '#f08a62', '#7b3f4a');
      g.fillRect(0, 0, w, h);
      const rnd = dice(3);
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 60; i++) disc(g, rnd() * w, rnd() * h * 0.16, 1 + rnd() * 1.6);
      g.fillStyle = '#fff2c4';
      disc(g, w * 0.86, h * 0.07, 24);
      g.fillStyle = '#d98a55';
      hills(g, w, h, h * 0.26, h * 0.12, 190, 19);
      g.fillStyle = '#b86848';
      hills(g, w, h, h * 0.5, h * 0.16, 240, 29);
      g.fillStyle = '#8c4a44';
      hills(g, w, h, h * 0.78, h * 0.14, 210, 37);
    },
  },
};

export const lookOf = (id: ShooterMapId): Look => LOOKS[id];

export interface RoofScene {
  key: string;
  map: ShooterMap;
  look: Look;
  roof: HTMLCanvasElement;
  covers: Array<{ img: HTMLCanvasElement; x: number; y: number; base: number }>;
}

function paint(id: ShooterMapId, w: number, h: number): RoofScene {
  const map = shooterMap({ w, h }, id);
  const look = LOOKS[id];
  const [roof, g] = canvasOf(w, h);
  look.floor(g, w, h);
  const { x: cx, y: cy } = map.center;
  g.fillStyle = look.pad.fill;
  disc(g, cx, cy, 74);
  g.strokeStyle = look.pad.ring;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cy, 66, 0, Math.PI * 2);
  g.stroke();
  // Shadows of the cover on the floor, away from the light.
  g.fillStyle = `rgba(${look.shadow},0.42)`;
  for (const c of map.cover) {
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
  fill(g, 0, 0, 0, 70, `rgba(${look.shadow},0.5)`, `rgba(${look.shadow},0)`);
  g.fillRect(0, 0, w, 70);

  const covers = map.cover.map((c) => {
    const z = COVER_H[c.kind] + 40;
    const [img, cg] = canvasOf(c.w + 36, c.h + z + 12);
    cg.translate(18 - c.x, z + 4 - c.y);
    drawCover(cg, c);
    return { img, x: c.x - 18, y: c.y - z - 4, base: c.y + c.h };
  });
  covers.sort((a, b) => a.base - b.base);
  return { key: `${id}:${w}x${h}`, map, look, roof, covers };
}

let scene: RoofScene | null = null;

export function sceneOf(id: ShooterMapId, w: number, h: number): RoofScene {
  if (scene?.key !== `${id}:${w}x${h}`) scene = paint(id, w, h);
  return scene;
}

let around: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The world around the building, painted once per roof and screen size. */
export function aroundOf(id: ShooterMapId, w: number, h: number): HTMLCanvasElement {
  const key = `${id}:${w}x${h}`;
  if (around?.key === key) return around.canvas;
  const [canvas, g] = canvasOf(w, h);
  LOOKS[id].around(g, w, h);
  around = { key, canvas };
  return canvas;
}

const thumbs = new Map<ShooterMapId, string>();

/** A small picture of a roof, for picking one on the TV. */
export function roofPicture(id: ShooterMapId): string {
  const hit = thumbs.get(id);
  if (hit) return hit;
  const s = paint(id, 1600, 900);
  const [c, g] = canvasOf(320, 180);
  g.scale(0.2, 0.2);
  g.drawImage(s.roof, 0, 0);
  for (const cover of s.covers) g.drawImage(cover.img, cover.x, cover.y);
  const url = c.toDataURL('image/jpeg', 0.85);
  thumbs.set(id, url);
  return url;
}

/** What is in the air: snow, leaves. Drawn over the roof, light and few. */
export function drawAir(g: G, id: ShooterMapId, w: number, h: number, now: number) {
  if (id !== 'snow' && id !== 'garden') return;
  const snow = id === 'snow';
  for (let i = 0; i < (snow ? 70 : 16); i++) {
    const speed = (snow ? 60 : 34) + (i % 5) * 12;
    const y = ((i * 137 + (now / 1000) * speed) % (h + 40)) - 20;
    const x = (i * 263 + Math.sin(now / 1400 + i) * 34 + (now / 1000) * (snow ? 14 : 26)) % w;
    g.fillStyle = snow ? 'rgba(255,255,255,0.85)' : i % 2 ? '#ffb3d3' : '#ffffff';
    if (snow) disc(g, x, y, 2.4 + (i % 3));
    else disc(g, x, y, 6, 3 + Math.abs(Math.sin(now / 300 + i)) * 2.5);
  }
}
