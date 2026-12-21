import type { PublicFootballer, PublicSoccerWorld, SoccerSide } from '@/lib/protocol';
import { BALL_R, GOAL_DEPTH, PLAYER_R, POST_R } from '@/lib/games/soccer/engine';
import type { DrawCtx } from './MiniStage';

/**
 * Stage 12: the soccer pitch on a 2D canvas, the whole pitch on screen (no camera).
 * The pitch (mowed stripes, each team's half a slightly different green, lines, boxes,
 * the nets with posts in the colour of the team that defends them) is drawn once into
 * an offscreen canvas. Each frame: players top-down in the team's shirt with hair in
 * their own colour and the name under them, the ball rolling (its patches turn with
 * the distance), a ring and an aim mark for whoever has the ball, dash streaks, a
 * puff and a foot for a steal, and stars for the one who was robbed.
 */

export const TEAM_COLOR: Record<SoccerSide, string> = { red: '#e8323f', blue: '#2f6bff' };
const TEAM_DARK: Record<SoccerSide, string> = { red: '#8e1420', blue: '#17389a' };
const SKIN = '#f1c597';
const MARGIN_X = GOAL_DEPTH + 8;
const MARGIN_Y = 10;

let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

interface Fit {
  s: number;
  ox: number;
  oy: number;
}

function fitOf(w: number, h: number, pitch: PublicSoccerWorld['pitch']): Fit {
  const s = Math.min(w / (pitch.w + MARGIN_X * 2), h / (pitch.h + MARGIN_Y * 2));
  return { s, ox: (w - pitch.w * s) / 2, oy: (h - pitch.h * s) / 2 };
}

function drawPitch(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  pitch: PublicSoccerWorld['pitch'],
  f: Fit,
) {
  const { s, ox, oy } = f;
  // Around the pitch: darker grass with a faint pattern.
  g.fillStyle = '#0f4a22';
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < w; x += 18) g.fillRect(x, 0, 9, h);
  g.save();
  g.translate(ox, oy);
  g.scale(s, s);
  const W = pitch.w;
  const H = pitch.h;
  // Each team's half in its own green (red's half warmer, blue's cooler).
  g.fillStyle = '#2f9a45';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = '#2a9450';
  g.fillRect(W / 2, 0, W / 2, H);
  // Mowed stripes.
  const n = 12;
  for (let i = 0; i < n; i++) {
    if (i % 2) continue;
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect((W / n) * i, 0, W / n, H);
  }
  // A faint tint of the team that defends each half.
  g.fillStyle = 'rgba(232,50,63,0.07)';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = 'rgba(47,107,255,0.08)';
  g.fillRect(W / 2, 0, W / 2, H);

  // Lines.
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 4;
  g.strokeRect(2, 2, W - 4, H - 4);
  g.beginPath();
  g.moveTo(W / 2, 0);
  g.lineTo(W / 2, H);
  g.stroke();
  const cr = H * 0.14;
  g.beginPath();
  g.arc(W / 2, H / 2, cr, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(W / 2, H / 2, 6, 0, Math.PI * 2);
  g.fill();
  const boxW = W * 0.14;
  const boxH = Math.min(H * 0.62, pitch.goal * 2.6);
  const small = { w: W * 0.055, h: pitch.goal * 1.5 };
  for (const left of [true, false]) {
    const x0 = left ? 0 : W - boxW;
    g.strokeRect(x0, H / 2 - boxH / 2, boxW, boxH);
    const sx = left ? 0 : W - small.w;
    g.strokeRect(sx, H / 2 - small.h / 2, small.w, small.h);
    g.beginPath();
    g.arc(
      left ? boxW : W - boxW,
      H / 2,
      H * 0.08,
      left ? -Math.PI / 2 : Math.PI / 2,
      left ? Math.PI / 2 : (3 * Math.PI) / 2,
    );
    g.stroke();
    g.beginPath();
    g.arc(left ? W * 0.1 : W * 0.9, H / 2, 4, 0, Math.PI * 2);
    g.fill();
  }
  // Corner arcs.
  for (const [cx, cy, a0] of [
    [0, 0, 0],
    [W, 0, Math.PI / 2],
    [W, H, Math.PI],
    [0, H, (3 * Math.PI) / 2],
  ] as const) {
    g.beginPath();
    g.arc(cx, cy, 16, a0, a0 + Math.PI / 2);
    g.stroke();
  }

  // Goals: net, frame and posts in the defending team's colour.
  const top = H / 2 - pitch.goal / 2;
  for (const side of ['red', 'blue'] as const) {
    const left = side === 'red';
    const x0 = left ? -GOAL_DEPTH : W;
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(x0, top, GOAL_DEPTH, pitch.goal);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1.5;
    for (let x = 0; x <= GOAL_DEPTH; x += 9) {
      g.beginPath();
      g.moveTo(x0 + x, top);
      g.lineTo(x0 + x, top + pitch.goal);
      g.stroke();
    }
    for (let y = 0; y <= pitch.goal; y += 9) {
      g.beginPath();
      g.moveTo(x0, top + y);
      g.lineTo(x0 + GOAL_DEPTH, top + y);
      g.stroke();
    }
    g.strokeStyle = TEAM_COLOR[side];
    g.lineWidth = 7;
    g.beginPath();
    const gx = left ? 0 : W;
    const back = left ? -GOAL_DEPTH : W + GOAL_DEPTH;
    g.moveTo(gx, top);
    g.lineTo(back, top);
    g.lineTo(back, top + pitch.goal);
    g.lineTo(gx, top + pitch.goal);
    g.stroke();
    // The goal line inside the mouth in the team's colour.
    g.strokeStyle = TEAM_COLOR[side];
    g.globalAlpha = 0.6;
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(gx, top);
    g.lineTo(gx, top + pitch.goal);
    g.stroke();
    g.globalAlpha = 1;
    for (const py of [top, top + pitch.goal]) {
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(gx, py, POST_R + 1, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = TEAM_COLOR[side];
      g.lineWidth = 3;
      g.stroke();
    }
  }
  g.restore();
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function drawPlayer(
  g: CanvasRenderingContext2D,
  p: PublicFootballer,
  x: number,
  y: number,
  dir: number,
  now: number,
  hair: string,
  name: string,
  s: number,
  hasBall: boolean,
) {
  const R = PLAYER_R;
  const speed = Math.hypot(p.vx, p.vy);
  const dizzy = now < p.dizzyUntil;
  g.save();
  g.translate(x, y);
  // Shadow.
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.beginPath();
  g.ellipse(4, 6, R * 1.05, R * 0.8, 0, 0, Math.PI * 2);
  g.fill();
  // The one with the ball: a bright ring in the team's colour.
  if (hasBall) {
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    g.beginPath();
    g.arc(0, 0, R + 8, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = TEAM_COLOR[p.team];
    g.lineWidth = 3;
    g.stroke();
  }
  // Dash streak.
  if (now < p.dashUntil) {
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 4;
    for (const off of [-0.5, 0, 0.5]) {
      g.beginPath();
      g.moveTo(
        -Math.cos(dir) * R * 1.2 + Math.cos(dir + Math.PI / 2) * off * R,
        -Math.sin(dir) * R * 1.2 + Math.sin(dir + Math.PI / 2) * off * R,
      );
      g.lineTo(
        -Math.cos(dir) * R * 2.4 + Math.cos(dir + Math.PI / 2) * off * R,
        -Math.sin(dir) * R * 2.4 + Math.sin(dir + Math.PI / 2) * off * R,
      );
      g.stroke();
    }
  }
  const wob = dizzy ? Math.sin(now / 60) * 0.35 : 0;
  g.rotate(dir + wob);
  // Feet, stepping with the speed.
  const step = speed > 20 ? Math.sin(now / 75) * Math.min(1, speed / 200) * 8 : 0;
  g.fillStyle = '#1b1b1b';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(R * 0.62 + step * side, side * R * 0.42, 8, 5, 0, 0, Math.PI * 2);
    g.fill();
  }
  // The shirt: a round body in the team's colour, white rim, shoulders shaded.
  const shirt = g.createRadialGradient(R * 0.2, -R * 0.3, R * 0.1, 0, 0, R);
  shirt.addColorStop(0, TEAM_COLOR[p.team]);
  shirt.addColorStop(1, TEAM_DARK[p.team]);
  g.fillStyle = shirt;
  g.strokeStyle = '#fff';
  g.lineWidth = 3.5;
  g.beginPath();
  g.arc(0, 0, R, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  // Head: skin in front, hair (the player's own colour) over the back and top.
  const hr = R * 0.5;
  g.fillStyle = SKIN;
  g.beginPath();
  g.arc(2, 0, hr, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = hair;
  g.beginPath();
  g.arc(1, 0, hr * 1.04, Math.PI * 0.4, Math.PI * 1.6);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(2, 0, hr, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  // Dizzy stars.
  if (dizzy) {
    g.save();
    g.translate(x, y);
    g.font = `${Math.round(16)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const a = now / 200 + (i * Math.PI * 2) / 3;
      g.fillText('⭐', Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.5 - R * 0.9);
    }
    g.restore();
  }

  // Name under the player (a readable size on the TV, whatever the scale).
  g.save();
  const px = Math.max(18, 21 / Math.max(0.5, s));
  g.font = `800 ${px}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.lineWidth = Math.max(3, px * 0.28);
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.lineJoin = 'round';
  const label = p.asleep ? `💤 ${name}` : name;
  g.strokeText(label, x, y + R + 6);
  g.fillStyle = '#fff';
  g.fillText(label, x, y + R + 6);
  g.fillStyle = hair;
  g.fillRect(x - 10, y + R + 7 + px, 20, 3);
  g.restore();
}

function drawBall(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  roll: number,
  vx: number,
  vy: number,
) {
  const r = BALL_R;
  const sp = Math.hypot(vx, vy);
  // A short trail when it flies.
  if (sp > 380) {
    const a = Math.atan2(vy, vx);
    const len = Math.min(70, sp * 0.07);
    const grd = g.createLinearGradient(x, y, x - Math.cos(a) * len, y - Math.sin(a) * len);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = grd;
    g.lineWidth = r * 1.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x - Math.cos(a) * len, y - Math.sin(a) * len);
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath();
  g.ellipse(x + 3, y + 5, r, r * 0.7, 0, 0, Math.PI * 2);
  g.fill();
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  const grd = g.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.75, '#e7ecf0');
  grd.addColorStop(1, '#a9b2ba');
  g.fillStyle = grd;
  g.fill();
  g.clip();
  // Patches that slide across as it rolls (a flat cheat of a rolling sphere).
  const a = Math.atan2(vy, vx);
  const off = (roll % (r * 2.4)) - r * 1.2;
  g.rotate(a);
  g.fillStyle = '#1d242c';
  for (const [px, py] of [
    [off, 0],
    [off - r * 1.2, -r * 0.75],
    [off - r * 1.2, r * 0.75],
    [off + r * 1.2, -r * 0.75],
    [off + r * 1.2, r * 0.75],
    [off + r * 2.4, 0],
    [off - r * 2.4, 0],
  ]) {
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const pa = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const qx = px + Math.cos(pa) * r * 0.36;
      const qy = py + Math.sin(pa) * r * 0.36;
      if (i) g.lineTo(qx, qy);
      else g.moveTo(qx, qy);
    }
    g.closePath();
    g.fill();
  }
  g.restore();
  g.strokeStyle = '#2a3138';
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
}

export function drawSoccer(c: DrawCtx<PublicSoccerWorld>) {
  const { g, w, h, cur, prev, t, now, colorOf, nameOf } = c;
  const pitch = cur.pitch;
  const fit = fitOf(w, h, pitch);
  const key = `${w}x${h}:${pitch.w}x${pitch.h}:${pitch.goal}`;
  if (!bg || bg.key !== key) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const bgc = canvas.getContext('2d')!;
    bgc.scale(dpr, dpr);
    drawPitch(bgc, w, h, pitch, fit);
    bg = { key, canvas };
  }
  g.drawImage(bg.canvas, 0, 0, w, h);

  g.save();
  g.translate(fit.ox, fit.oy);
  g.scale(fit.s, fit.s);

  // Steals: a puff and a foot that rises.
  for (const b of cur.bumps) {
    const k = Math.min(1, (now - b.at) / 600);
    g.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(b.x, b.y, 14 + k * 40, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1 - k;
    g.font = '30px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('🦶', b.x, b.y - 30 - k * 30);
    g.globalAlpha = 1;
  }

  const before = new Map((prev?.players ?? []).map((p) => [p.id, p]));
  const placed = cur.players.map((p) => {
    const o = before.get(p.id);
    const jump = o ? Math.hypot(o.x - p.x, o.y - p.y) > 120 : true;
    return {
      p,
      x: o && !jump ? lerp(o.x, p.x, t) : p.x,
      y: o && !jump ? lerp(o.y, p.y, t) : p.y,
      dir: o && !jump ? lerpAngle(o.dir, p.dir, t) : p.dir,
    };
  });
  // Lower players drawn last (they stand in front).
  placed.sort((a, b) => a.y - b.y);
  for (const q of placed)
    drawPlayer(
      g,
      q.p,
      q.x,
      q.y,
      q.dir,
      now,
      colorOf(q.p.id),
      nameOf(q.p.id),
      fit.s,
      cur.ball.holder === q.p.id,
    );

  const pb = prev?.ball;
  const bj = pb ? Math.hypot(pb.x - cur.ball.x, pb.y - cur.ball.y) > 150 : true;
  const bx = pb && !bj ? lerp(pb.x, cur.ball.x, t) : cur.ball.x;
  const by = pb && !bj ? lerp(pb.y, cur.ball.y, t) : cur.ball.y;
  const roll = pb && !bj ? lerp(pb.roll, cur.ball.roll, t) : cur.ball.roll;
  // Whoever has the ball: a faint mark of where a kick goes (exactly where he faces).
  const holder = placed.find((q) => q.p.id === cur.ball.holder);
  if (holder) {
    const c = Math.cos(holder.dir);
    const sn = Math.sin(holder.dir);
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.setLineDash([2, 12]);
    g.beginPath();
    g.moveTo(bx + c * (BALL_R + 10), by + sn * (BALL_R + 10));
    g.lineTo(bx + c * (BALL_R + 110), by + sn * (BALL_R + 110));
    g.stroke();
    g.setLineDash([]);
    const tx = bx + c * (BALL_R + 122);
    const ty = by + sn * (BALL_R + 122);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.moveTo(tx + c * 12, ty + sn * 12);
    g.lineTo(tx - c * 4 - sn * 9, ty - sn * 4 + c * 9);
    g.lineTo(tx - c * 4 + sn * 9, ty - sn * 4 - c * 9);
    g.closePath();
    g.fill();
    g.restore();
  }
  drawBall(g, bx, by, roll, cur.ball.vx, cur.ball.vy);
  g.restore();
}

export function resetSoccerPitch() {
  bg = null;
}
