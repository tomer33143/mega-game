import { disc, roundRect, shade } from './fx2d';

/**
 * Stage 22: one little athlete for the canvases, feet at (0, 0), about 78 units tall. The
 * light comes from the upper left. What the arms do is a pose, so the same figure runs,
 * jumps, pushes, passes, hits and dives.
 */

export type Pose =
  | 'run'
  | 'ready'
  | 'push'
  | 'wide'
  | 'set'
  | 'bump'
  | 'cock'
  | 'spike'
  | 'block'
  | 'hold'
  | 'cheer'
  | 'sad';

export interface FigureLook {
  dir: number;
  now: number;
  seat: number;
  /** 0 standing, 1 at full speed. */
  speed: number;
  shirt: string;
  /** Headband and wristbands. */
  band: string;
  hair: string;
  pose: Pose;
  /** 0..1 inside the pose (a swing, a push). */
  k?: number;
  air?: boolean;
  /** Lying after a dive, 0..1. */
  lie?: number;
  asleep?: boolean;
}

const SKINS = ['#f3c69a', '#e0a878', '#c98a5b', '#a96b42', '#f7d3b0', '#8a5535'];

export function drawFigure(g: CanvasRenderingContext2D, o: FigureLook) {
  const { now, seat, shirt } = o;
  const c = Math.cos(o.dir);
  const s = Math.sin(o.dir);
  const k = o.k ?? 1;
  const skin = SKINS[seat % SKINS.length];
  const stride =
    o.speed > 0.08 && !o.air ? Math.sin(now / 62 + seat * 2) * Math.min(1, o.speed) : 0;
  const breath = Math.sin(now / 260 + seat) * 0.9;
  const cheer = o.pose === 'cheer';
  const hop = cheer ? Math.abs(Math.sin(now / 135 + seat)) * 15 : Math.abs(stride) * 4;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (o.lie) {
    g.translate(0, -10 * o.lie);
    g.rotate((c >= 0 ? 1 : -1) * 1.25 * o.lie);
  }
  const by = -hop;
  const lean = (o.speed > 0.4 ? 4 : 0) * c + (o.pose === 'push' ? 7 * c * k : 0);

  // Legs: they run toward where the figure faces, and tuck in a jump.
  for (const side of [-1, 1]) {
    const swing = stride * side;
    const hipX = side * 6;
    let fx = hipX + c * swing * 15;
    let fy = by + s * swing * 8 - Math.max(0, swing) * 6;
    let kx = (hipX + fx) / 2 + c * 3;
    let ky = by - 13;
    if (o.air) {
      fx = hipX * 1.2 - c * 9 - side * c * 3;
      fy = by - 5 + (side > 0 ? 5 : 0);
      kx = hipX + c * 5;
      ky = by - 14;
    }
    g.strokeStyle = shade(skin, side < 0 ? 0.08 : -0.14);
    g.lineWidth = 7.5;
    g.beginPath();
    g.moveTo(hipX, by - 24);
    g.quadraticCurveTo(kx, ky, fx, fy - 4);
    g.stroke();
    g.fillStyle = '#ffffff';
    disc(g, fx + c * 3.5, fy - 1.6, 7.4, 4.9);
    g.fillStyle = shade(shirt, -0.45);
    disc(g, fx + c * 3.5, fy + 0.6, 7.4, 2.7);
  }

  const shX = lean + breath * 0.2;
  const shY = by - 44;
  const hand = (side: number): [number, number] => {
    const f = c * 1;
    switch (o.pose) {
      case 'push':
        return [shX + f * (12 + 20 * k) + side * 6 * Math.abs(s), shY + 3 + s * (6 + 12 * k)];
      case 'wide':
        return [shX + side * 27, shY - 6 + Math.sin(now / 60 + side * 1.4) * 9];
      case 'set':
        return [shX + side * 7 + f * 5, shY - 36 - 7 * k];
      case 'bump':
        return [shX + f * 23 + side * 3, shY + 9 - 9 * k];
      case 'cock':
        return side * (c >= 0 ? 1 : -1) > 0
          ? [shX - f * 17 + side * 5, shY - 22]
          : [shX + f * 19, shY - 20];
      case 'spike': {
        // One arm comes over the top and down.
        if (side * (c >= 0 ? 1 : -1) < 0) return [shX - f * 8 + side * 7, shY + 14];
        const a = -2.3 + k * 2.9;
        return [shX + Math.cos(a) * 31 * (c >= 0 ? 1 : -1), shY - 4 + Math.sin(a) * 31];
      }
      case 'block':
        return [shX + side * 11 + f * 5, shY - 41];
      case 'hold':
        return [shX + f * 17 + side * 7, shY + 6];
      case 'cheer':
        return [shX + side * (19 + Math.sin(now / 90 + side) * 4), shY - 27];
      case 'sad':
        return [shX + side * 13, shY + 25];
      case 'ready':
        return [shX + side * 13 + f * 13, shY + 14 + breath];
      default:
        return [
          shX + side * 15 + c * stride * side * -14,
          shY + 16 - Math.abs(stride) * 9 + s * stride * side * -7,
        ];
    }
  };
  const arm = (side: number) => {
    const [hx, hy] = hand(side);
    const ax = shX + side * 13;
    const mx = (ax + hx) / 2 + side * 3.5;
    const my = (shY + hy) / 2 + 3;
    g.strokeStyle = shade(shirt, side < 0 ? 0.14 : -0.26);
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(ax, shY + 2);
    g.lineTo(ax + (mx - ax) * 0.8, shY + 2 + (my - shY - 2) * 0.8);
    g.stroke();
    g.strokeStyle = shade(skin, side < 0 ? 0.08 : -0.1);
    g.lineWidth = 6.4;
    g.beginPath();
    g.moveTo(mx, my);
    g.lineTo(hx, hy);
    g.stroke();
    g.strokeStyle = o.band;
    g.lineWidth = 7.2;
    g.beginPath();
    g.moveTo(hx + (mx - hx) * 0.3, hy + (my - hy) * 0.3);
    g.lineTo(hx + (mx - hx) * 0.42, hy + (my - hy) * 0.42);
    g.stroke();
    g.fillStyle = shade(skin, 0.12);
    disc(g, hx, hy, 5.1);
  };
  // Facing away the arms are behind the body.
  const behind = s < -0.5;
  if (behind) {
    arm(-1);
    arm(1);
  } else arm(c >= 0 ? 1 : -1);

  // Shorts and shirt.
  g.fillStyle = shade(shirt, -0.5);
  roundRect(g, lean * 0.4 - 12.5, by - 31, 25, 14, 6);
  g.fill();
  const cloth = g.createLinearGradient(shX - 15, 0, shX + 15, 0);
  cloth.addColorStop(0, shade(shirt, 0.42));
  cloth.addColorStop(0.42, shirt);
  cloth.addColorStop(1, shade(shirt, -0.42));
  g.fillStyle = cloth;
  roundRect(g, shX - 14.5, by - 50, 29, 25, 11);
  g.fill();
  g.strokeStyle = 'rgba(14,6,34,0.55)';
  g.lineWidth = 1.8;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(shX - 14, by - 35, 28, 3);

  // Head.
  const hx = shX + c * 2.5;
  const hy = by - 62 + (o.pose === 'sad' ? 4 : 0);
  const face = g.createRadialGradient(hx - 5, hy - 6, 1, hx, hy, 17);
  face.addColorStop(0, shade(skin, 0.4));
  face.addColorStop(1, shade(skin, -0.12));
  g.fillStyle = face;
  disc(g, hx, hy, 14.5);
  g.stroke();
  g.fillStyle = o.hair;
  g.beginPath();
  if (behind) g.arc(hx, hy, 15, 0, Math.PI * 2);
  else {
    g.arc(hx, hy, 15, Math.PI * 1.03 - c * 0.3, Math.PI * 1.97 - c * 0.3);
    g.quadraticCurveTo(hx + c * 5, hy - 10, hx - 14 * Math.cos(c * 0.3), hy - 1);
  }
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.32)';
  disc(g, hx - 5, hy - 10, 4.6, 2.4);
  g.strokeStyle = o.band;
  g.lineWidth = 4;
  g.beginPath();
  g.ellipse(hx, hy - 5.5, 14.4, 3.4, 0, behind ? Math.PI : 0.12, behind ? Math.PI * 2 : 3.02);
  g.stroke();
  if (!behind) {
    const ex = hx + c * 6;
    for (const side of [-1, 1]) {
      const x = ex + side * 5 * Math.max(0.45, 1 - Math.abs(c) * 0.5);
      if (o.asleep || cheer) {
        g.strokeStyle = '#22122e';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, hy + 3, 2.6, cheer ? Math.PI : 0, cheer ? Math.PI * 2 : Math.PI);
        g.stroke();
      } else {
        g.fillStyle = '#22122e';
        disc(g, x, hy + 1.5, 2.1, 3);
        g.fillStyle = '#fff';
        disc(g, x - 0.7, hy + 0.4, 0.8);
      }
    }
    // The mouth: a grin, an "o" in the air, or down.
    g.strokeStyle = '#6b2b2b';
    g.fillStyle = '#6b2b2b';
    g.lineWidth = 1.8;
    if (o.air || o.pose === 'wide') disc(g, ex, hy + 8, 2.2, 2.8);
    else {
      g.beginPath();
      if (o.pose === 'sad') g.arc(ex, hy + 11, 3.4, Math.PI * 1.15, Math.PI * 1.85);
      else g.arc(ex, hy + 5.5, 3.6, 0.3, Math.PI - 0.3);
      g.stroke();
    }
  }
  if (!behind) arm(c >= 0 ? -1 : 1);
  g.restore();
}
