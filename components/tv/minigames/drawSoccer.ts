import type { PublicFootballer, PublicSoccerWorld, SoccerSide } from '@/lib/protocol';
import { BALL_R, GOAL_DEPTH, PLAYER_R, POST_R } from '@/lib/games/soccer/engine';
import { SOCCER_REPLAY } from '@/lib/economy/config';
import { TEAM_COLOR } from './teamColor';
import type { DrawCtx } from './MiniStage';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';

/**
 * Stage 12: the soccer pitch on a 2D canvas, the whole pitch on screen (no camera).
 * In 2.5D, a night match seen from the stands: the pitch (mowed stripes, lines) and the
 * stadium around it are painted once per size, the crowd is two painted strips that
 * bob (and jump after a goal), the goals stand up with a net that is drawn over
 * whoever is inside, and the players are little standing footballers with a shirt in
 * the team's colour and hair in their own. A mark on the floor shows where each one
 * faces, exactly where a kick would go. Floor positions are the engine's.
 */

export { TEAM_COLOR };
const TEAM_DARK: Record<SoccerSide, string> = { red: '#8e1420', blue: '#17389a' };
const SKIN = '#f1c597';
const MARGIN_X = GOAL_DEPTH + 10;
/** Above the pitch: the front rows of the stand. Below: the near touchline. */
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 18;
/** Height of the goals over the floor. */
const GOAL_H = 40;

const bits = new Bits();
const shake = new Shake();
const goals = new Seen(1200);
const steals = new Seen();

let kickSeen = 0;
let dusted = new Map<string, number>();
let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

interface Fit {
  s: number;
  ox: number;
  oy: number;
}

function fitOf(w: number, h: number, pitch: PublicSoccerWorld['pitch']): Fit {
  const s = Math.min(w / (pitch.w + MARGIN_X * 2), h / (pitch.h + MARGIN_TOP + MARGIN_BOTTOM));
  return {
    s,
    ox: (w - pitch.w * s) / 2,
    oy: (h - (pitch.h + MARGIN_TOP + MARGIN_BOTTOM) * s) / 2 + MARGIN_TOP * s,
  };
}

function drawPitch(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  pitch: PublicSoccerWorld['pitch'],
  f: Fit,
) {
  const { s, ox, oy } = f;
  // Around the pitch: the running track in the dark, then the stand's boards.
  const around = g.createLinearGradient(0, 0, 0, h);
  around.addColorStop(0, '#0a0f2a');
  around.addColorStop(0.3, '#123a2a');
  around.addColorStop(1, '#0b2419');
  g.fillStyle = around;
  g.fillRect(0, 0, w, h);
  // The end stands on both sides, each full of its own team's fans.
  const side = ox - MARGIN_X * s;
  if (side > 14) {
    sideStand(g, 0, side, h, 'red');
    sideStand(g, w - side, side, h, 'blue');
  }
  g.save();
  g.translate(ox, oy);
  g.scale(s, s);
  const W = pitch.w;
  const H = pitch.h;
  // Each team's half in its own green (red's half warmer, blue's cooler).
  // The thickness of the turf under the near touchline.
  g.fillStyle = '#0d3a1c';
  g.fillRect(-MARGIN_X, H, W + MARGIN_X * 2, 14);
  g.fillStyle = '#1d6b34';
  g.fillRect(-MARGIN_X, -10, W + MARGIN_X * 2, H + 14);
  g.fillStyle = '#35ad4c';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = '#2ea659';
  g.fillRect(W / 2, 0, W / 2, H);
  // Mowed stripes, and tufts of grass.
  const n = 14;
  for (let i = 0; i < n; i++) {
    if (i % 2) continue;
    g.fillStyle = 'rgba(210,255,170,0.12)';
    g.fillRect((W / n) * i, 0, W / n, H);
  }
  for (let i = 0; i < 1500; i++) {
    const x = (i * 7919) % W;
    const y = (i * 104729) % H;
    g.fillStyle = i % 2 ? 'rgba(0,50,10,0.16)' : 'rgba(220,255,160,0.13)';
    g.fillRect(x, y, 2, 5);
  }
  // A faint tint of the team that defends each half.
  g.fillStyle = 'rgba(232,50,63,0.07)';
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = 'rgba(47,107,255,0.08)';
  g.fillRect(W / 2, 0, W / 2, H);

  // Four floodlights pooling on the grass, darker toward the edges.
  g.globalCompositeOperation = 'lighter';
  for (const [lx, ly] of [
    [0.22, 0.22],
    [0.78, 0.22],
    [0.3, 0.8],
    [0.7, 0.8],
  ]) {
    const pool = g.createRadialGradient(W * lx, H * ly, 0, W * lx, H * ly, H * 0.62);
    pool.addColorStop(0, 'rgba(120,130,70,0.42)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = pool;
    g.fillRect(0, 0, W, H);
  }
  g.globalCompositeOperation = 'source-over';
  const vig = g.createRadialGradient(W / 2, H / 2, H * 0.5, W / 2, H / 2, W * 0.62);
  vig.addColorStop(0, 'rgba(0,20,20,0)');
  vig.addColorStop(1, 'rgba(0,20,30,0.45)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);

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

  // The goals' floor and shadow; the nets themselves stand up in `drawGoal`.
  const top = H / 2 - pitch.goal / 2;
  for (const side of ['red', 'blue'] as const) {
    const left = side === 'red';
    const x0 = left ? -GOAL_DEPTH : W;
    g.fillStyle = 'rgba(0,30,20,0.45)';
    g.fillRect(x0, top, GOAL_DEPTH, pitch.goal + 8);
    g.strokeStyle = TEAM_COLOR[side];
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(left ? 0 : W, top);
    g.lineTo(left ? 0 : W, top + pitch.goal);
    g.stroke();
  }
  // Advertising boards along the far side.
  const by = -38;
  const board = g.createLinearGradient(0, by, 0, by + 26);
  board.addColorStop(0, '#2a2f6e');
  board.addColorStop(1, '#0e1236');
  g.fillStyle = board;
  g.fillRect(-MARGIN_X, by, W + MARGIN_X * 2, 26);
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.fillRect(-MARGIN_X, by, W + MARGIN_X * 2, 2.5);
  g.font = `900 18px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const ads = ['מגה גיים', '⚽ גוֹל!', 'מגה גיים', '🔥 קדימה!'];
  const adN = Math.max(4, Math.round(W / 230));
  for (let i = 0; i < adN; i++) {
    g.fillStyle = ['#ffd34d', '#ff7ab0', '#7fe3ff', '#9dff8a'][i % 4];
    g.fillText(ads[i % ads.length], (W / adN) * (i + 0.5), by + 14);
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

/** An end stand, painted once: rows of fans on steps that rise away from the pitch. */
function sideStand(
  g: CanvasRenderingContext2D,
  x0: number,
  w: number,
  h: number,
  team: SoccerSide,
) {
  let seed = team === 'red' ? 5 : 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.save();
  g.beginPath();
  g.rect(x0, 0, w, h);
  g.clip();
  g.fillStyle = shade(TEAM_DARK[team], -0.72);
  g.fillRect(x0, 0, w, h);
  const head = Math.max(6, Math.min(11, h / 80));
  const col = head * 3;
  const n = Math.ceil(w / col);
  for (let i = n; i >= 0; i--) {
    // i = 0 is the row nearest to the pitch.
    const x = team === 'red' ? x0 + w - col * (i + 0.5) : x0 + col * (i + 0.5);
    g.fillStyle = `rgba(255,255,255,${i % 2 ? 0.05 : 0.02})`;
    g.fillRect(x - col / 2, 0, col, h);
    for (let y = rnd() * head; y < h + head; y += head * (2.5 + rnd() * 0.8)) {
      const jx = x + (rnd() - 0.5) * head * 0.6;
      g.fillStyle = shade(
        rnd() < 0.86 ? TEAM_COLOR[team] : '#f2f2f7',
        -0.2 - rnd() * 0.25 - i * 0.03,
      );
      roundRect(g, jx - head * 0.95, y + head * 0.4, head * 1.9, head * 1.8, head * 0.7);
      g.fill();
      g.fillStyle = shade(
        ['#f1c597', '#c98a5b', '#8a5a3a', '#ffdcb8'][Math.floor(rnd() * 4)],
        -0.2,
      );
      disc(g, jx, y, head * 0.7);
      g.fillStyle = ['#2a1a12', '#5b3218', '#e0b050', '#1a1a22'][Math.floor(rnd() * 4)];
      g.beginPath();
      g.arc(jx, y - head * 0.1, head * 0.72, Math.PI, Math.PI * 2);
      g.fill();
    }
  }
  // Darker toward the back, and a lit board at the pitch.
  const edge = team === 'red' ? x0 + w : x0;
  const back = team === 'red' ? x0 : x0 + w;
  const dark = g.createLinearGradient(back, 0, edge, 0);
  dark.addColorStop(0, 'rgba(4,6,24,0.75)');
  dark.addColorStop(1, 'rgba(4,6,24,0.1)');
  g.fillStyle = dark;
  g.fillRect(x0, 0, w, h);
  g.fillStyle = TEAM_COLOR[team];
  g.fillRect(edge - (team === 'red' ? 6 : 0), 0, 6, h);
  g.restore();
}

let crowd: { key: string; strips: HTMLCanvasElement[]; h: number } | null = null;

/** The far stand: three strips of heads and scarves (each bobs on its own). */
function crowdOf(w: number, h: number) {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  if (crowd?.key === key) return crowd;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const head = Math.max(5, Math.min(11, h / 5));
  const strips = [0, 1, 2].map((k) => {
    const [c, g] = canvasOf(w, h + head * 4);
    for (let row = 0; row * head * 1.5 < h + head; row++) {
      if (row % 3 !== k) continue;
      for (let x = rnd() * head; x < w; x += head * (2 + rnd() * 0.7)) {
        const red = x < w / 2 ? rnd() < 0.8 : rnd() < 0.2;
        const y = head * 2 + row * head * 1.5;
        g.fillStyle = shade(red ? '#e8323f' : '#2f6bff', -0.25 + rnd() * 0.35 - row * 0.03);
        roundRect(g, x - head, y + head * 0.3, head * 2, head * 2.4, head * 0.7);
        g.fill();
        g.fillStyle = shade(
          ['#f1c597', '#c98a5b', '#8a5a3a', '#ffdcb8'][Math.floor(rnd() * 4)],
          -0.15,
        );
        disc(g, x, y, head * 0.72);
        g.fillStyle = ['#2a1a12', '#5b3218', '#e0b050', '#1a1a22'][Math.floor(rnd() * 4)];
        g.beginPath();
        g.arc(x, y - head * 0.1, head * 0.74, Math.PI, Math.PI * 2);
        g.fill();
        if (rnd() < 0.22) {
          // Arms up.
          g.strokeStyle = shade(red ? '#e8323f' : '#2f6bff', 0.1);
          g.lineWidth = head * 0.45;
          g.beginPath();
          g.moveTo(x - head * 0.8, y + head * 0.8);
          g.lineTo(x - head * 1.1, y - head * 1.1);
          g.moveTo(x + head * 0.8, y + head * 0.8);
          g.lineTo(x + head * 1.1, y - head * 1.1);
          g.stroke();
        }
      }
    }
    return c;
  });
  crowd = { key, strips, h };
  return crowd;
}

/** A standing goal. `back` first (behind the players), then the frame and the roof net. */
function drawGoal(
  g: CanvasRenderingContext2D,
  pitch: PublicSoccerWorld['pitch'],
  side: SoccerSide,
  back: boolean,
  hit: number,
) {
  const left = side === 'red';
  const dirX = left ? -1 : 1;
  const x = left ? 0 : pitch.w;
  const top = pitch.h / 2 - pitch.goal / 2;
  const bot = top + pitch.goal;
  const bx = x + dirX * GOAL_DEPTH;
  const sag = Math.sin(hit * 14) * hit * 9 * dirX;
  const mesh = (ax: number, ay: number, cx: number, cy: number, px: number, py: number) => {
    // A net over the parallelogram a → c (one edge) and a → p (the other).
    const n1 = Math.max(3, Math.round(Math.hypot(cx - ax, cy - ay) / 11));
    const n2 = Math.max(3, Math.round(Math.hypot(px - ax, py - ay) / 11));
    g.beginPath();
    for (let i = 0; i <= n1; i++) {
      const k = i / n1;
      g.moveTo(ax + (cx - ax) * k, ay + (cy - ay) * k);
      g.lineTo(px + (cx - ax) * k, py + (cy - ay) * k);
    }
    for (let i = 0; i <= n2; i++) {
      const k = i / n2;
      g.moveTo(ax + (px - ax) * k, ay + (py - ay) * k);
      g.lineTo(cx + (px - ax) * k, cy + (py - ay) * k);
    }
    g.stroke();
  };
  const post = (px: number, py: number) => {
    const p = g.createLinearGradient(px - POST_R, 0, px + POST_R, 0);
    p.addColorStop(0, '#ffffff');
    p.addColorStop(0.5, '#e9edf5');
    p.addColorStop(1, shade(TEAM_COLOR[side], 0.2));
    g.fillStyle = 'rgba(0,20,10,0.4)';
    disc(g, px + 4, py + 4, POST_R + 4, POST_R * 0.7);
    g.fillStyle = p;
    g.fillRect(px - POST_R, py - GOAL_H, POST_R * 2, GOAL_H);
    disc(g, px, py, POST_R, POST_R * 0.6);
  };
  g.lineWidth = 1.4;
  if (back) {
    g.strokeStyle = 'rgba(235,245,255,0.5)';
    // The far side net and the back net.
    mesh(x, top, bx, top, x, top - GOAL_H);
    mesh(bx, top - GOAL_H * 0.8, bx + sag, bot - GOAL_H * 0.8, bx, top);
    post(x, top);
    return;
  }
  g.fillStyle = 'rgba(235,245,255,0.09)';
  g.fillRect(Math.min(x, bx), top - GOAL_H, GOAL_DEPTH, pitch.goal);
  g.strokeStyle = 'rgba(245,250,255,0.42)';
  mesh(x, top - GOAL_H, x, bot - GOAL_H, bx + sag, top - GOAL_H * 0.8);
  mesh(x, bot, bx, bot, x, bot - GOAL_H);
  post(x, bot);
  // The crossbar, in white with the team's colour under it.
  g.lineCap = 'round';
  g.strokeStyle = TEAM_COLOR[side];
  g.lineWidth = POST_R * 2 + 2;
  g.beginPath();
  g.moveTo(x + 2, top - GOAL_H + 3);
  g.lineTo(x + 2, bot - GOAL_H + 3);
  g.stroke();
  g.strokeStyle = '#ffffff';
  g.lineWidth = POST_R * 1.4;
  g.beginPath();
  g.moveTo(x, top - GOAL_H);
  g.lineTo(x, bot - GOAL_H);
  g.stroke();
  g.lineCap = 'butt';
}

export function drawFootballer(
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
  joy: number,
  /** Ms since this one kicked. */
  kicked = Infinity,
) {
  const R = PLAYER_R;
  const speed = Math.hypot(p.vx, p.vy);
  const dizzy = now < p.dizzyUntil;
  const c = Math.cos(dir);
  const sn = Math.sin(dir);
  const team = TEAM_COLOR[p.team];
  g.fillStyle = 'rgba(0,25,10,0.42)';
  disc(g, x + 7, y + 6, R * 1.05, R * 0.56);
  // On the floor: a ring in the team's colour with a point where the player faces.
  if (hasBall) {
    stampGlow(g, '#fff3b0', x, y, R * 2.6, 0.5 + 0.15 * Math.sin(now / 130));
    g.strokeStyle = '#ffffff';
    g.lineWidth = 7;
    g.beginPath();
    g.ellipse(x, y + 2, R + 7, (R + 7) * 0.74, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.strokeStyle = team;
  g.lineWidth = 4;
  g.beginPath();
  g.ellipse(x, y + 2, R + 6, (R + 6) * 0.74, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = hasBall ? '#ffffff' : shade(team, 0.35);
  g.beginPath();
  g.moveTo(x + c * (R + 17), y + 2 + sn * (R + 17) * 0.8);
  g.lineTo(x + c * (R + 5) - sn * 9, y + 2 + (sn * (R + 5) + c * 9) * 0.8);
  g.lineTo(x + c * (R + 5) + sn * 9, y + 2 + (sn * (R + 5) - c * 9) * 0.8);
  g.fill();

  // A dash: ghosts of the shirt behind.
  if (now < p.dashUntil)
    for (let i = 3; i > 0; i--) {
      g.globalAlpha = 0.13 * (4 - i);
      g.fillStyle = team;
      roundRect(g, x - c * i * 17 - 15, y - sn * i * 17 - 44, 30, 38, 13);
      g.fill();
    }
  g.globalAlpha = 1;

  const run = Math.min(1, speed / 180);
  const step = speed > 20 ? Math.sin(now / 68 + p.seat) * run : 0;
  const hop = joy > 0 ? Math.abs(Math.sin(now / 130 + p.seat)) * 20 * joy : Math.abs(step) * 3;
  const sway = dizzy ? Math.sin(now / 70) * 5 : 0;
  const by = y - hop;
  // Legs: socks and boots that run toward where the player faces.
  for (const side of [-1, 1]) {
    const k = step * side;
    // A kick: one leg swings through, far out in front.
    const swing = side === 1 && kicked < 260 ? Math.sin((kicked / 260) * Math.PI) : 0;
    const fx = x + side * 7 * Math.max(0.45, Math.abs(sn)) + c * (k * 13 + swing * 25);
    const fy = by + sn * (k * 7 + swing * 15) - Math.max(0, k) * 4 - swing * 11;
    g.strokeStyle = SKIN;
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x + side * 6, by - 16);
    g.lineTo(fx, fy - 5);
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.moveTo((x + side * 6 + fx) / 2, (by - 16 + fy - 5) / 2);
    g.lineTo(fx, fy - 4);
    g.stroke();
    g.fillStyle = '#1b1430';
    disc(g, fx + c * 3, fy - 1, 7, 4.6);
  }
  // Shorts, shirt (lit from the left, a white stripe), arms.
  g.fillStyle = '#f4f6ff';
  roundRect(g, x - 13, by - 25, 26, 13, 5);
  g.fill();
  const arm = (side: number) => {
    const swing = joy > 0 ? -16 : step * side * 9;
    g.strokeStyle = shade(team, side < 0 ? 0.12 : -0.3);
    g.lineCap = 'round';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(x + sway * 0.5 + side * 13, by - 41);
    g.lineTo(x + sway * 0.5 + side * 19, by - 32 + swing * 0.8);
    g.stroke();
    g.fillStyle = SKIN;
    disc(g, x + sway * 0.5 + side * 20, by - 29 + swing, 4.6);
    g.lineCap = 'butt';
  };
  arm(-1);
  arm(1);
  const shirt = g.createLinearGradient(x - 16, 0, x + 16, 0);
  shirt.addColorStop(0, shade(team, 0.35));
  shirt.addColorStop(0.45, team);
  shirt.addColorStop(1, TEAM_DARK[p.team]);
  g.fillStyle = shirt;
  roundRect(g, x + sway * 0.5 - 15, by - 48, 30, 30, 11);
  g.fill();
  g.strokeStyle = 'rgba(5,10,30,0.55)';
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(x + sway * 0.5 - 3 + c * 5, by - 47, 6, 28);
  // Head: a face where the player looks, hair in the player's own colour.
  const hx = x + sway;
  const hy = by - 59;
  const skin = g.createRadialGradient(hx - 5, hy - 6, 1, hx, hy, 17);
  skin.addColorStop(0, '#ffe4c8');
  skin.addColorStop(1, '#dc9f72');
  g.fillStyle = skin;
  disc(g, hx, hy, 15);
  g.stroke();
  const back = sn < -0.45;
  g.fillStyle = hair;
  g.beginPath();
  if (back) g.arc(hx, hy, 15.6, 0, Math.PI * 2);
  else {
    g.arc(hx, hy, 15.6, Math.PI * 1.02 - c * 0.28, Math.PI * 1.98 - c * 0.28);
    g.quadraticCurveTo(hx + c * 5, hy - 9, hx - 15 * Math.cos(c * 0.28), hy);
  }
  g.fill();
  g.fillStyle = shade(hair, 0.45);
  disc(g, hx - 5, hy - 10, 4.5, 2.6);
  if (!back)
    for (const side of [-1, 1]) {
      const ex = hx + c * 7 + side * 5 * Math.max(0.4, 1 - Math.abs(c) * 0.55);
      g.fillStyle = '#20122e';
      disc(g, ex, hy + 2.5, 2.2, 3);
    }

  if (dizzy) {
    g.font = '18px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const a = now / 200 + (i * Math.PI * 2) / 3;
      g.fillText('⭐', hx + Math.cos(a) * 24, hy - 14 + Math.sin(a) * 8);
    }
  }

  // Name under the player (a readable size on the TV, whatever the scale).
  const px = Math.max(18, 21 / Math.max(0.5, s));
  g.font = `800 ${px}px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  g.lineWidth = Math.max(3, px * 0.28);
  g.strokeStyle = 'rgba(0,20,15,0.85)';
  g.lineJoin = 'round';
  const label = p.asleep ? `💤 ${name}` : name;
  const ny = y + R * 0.74 + 9;
  g.strokeText(label, x, ny);
  g.fillStyle = '#fff';
  g.fillText(label, x, ny);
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
  g.fillStyle = 'rgba(0,25,10,0.45)';
  disc(g, x + 5, y + 7, r, r * 0.6);
  // A fast ball lifts off the grass a little (only in the drawing).
  y -= Math.min(9, sp * 0.009);
  // A short trail when it flies.
  if (sp > 380) {
    stampGlow(g, '#ffe9a0', x, y, r * 3.4, Math.min(0.9, sp / 1100));
    const a = Math.atan2(vy, vx);
    const len = Math.min(110, sp * 0.1);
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

/** The last seconds of play, for the replay of a goal. */
let tape: Array<{ at: number; cur: PublicSoccerWorld }> = [];

/**
 * The pitch now; and in the celebration after a goal, from `SOCCER_REPLAY.fromMs` on, the goal
 * again, slowly and closer.
 */
export function drawSoccer(c: DrawCtx<PublicSoccerWorld>) {
  const { g, w, h, cur, now } = c;
  const last = tape[tape.length - 1];
  if (last && c.curAt < last.at) tape = [];
  if ((!last || c.curAt > last.at) && (cur.moment === 'play' || cur.moment === 'goal')) {
    tape.push({ at: c.curAt, cur });
    if (tape.length > 240) tape = tape.slice(-200);
  }
  const goal = cur.moment === 'goal' ? cur.events[cur.events.length - 1] : undefined;
  const into = goal ? now - goal.at - SOCCER_REPLAY.fromMs : -1;
  if (goal && into >= 0 && into < SOCCER_REPLAY.ms) {
    const at = goal.at - SOCCER_REPLAY.beforeMs + into * SOCCER_REPLAY.speed;
    const i = tape.findIndex((f) => f.at >= at);
    if (i > 0) {
      const a = tape[i - 1];
      const b = tape[i];
      const t = Math.max(0, Math.min(1, (at - a.at) / Math.max(1, b.at - a.at)));
      const fit = fitOf(w, h, cur.pitch);
      // Closer, on the ball, and never past the edge of the picture.
      const z = 1 + 0.85 * Math.min(1, into / 350);
      const bx = fit.ox + lerp(a.cur.ball.x, b.cur.ball.x, t) * fit.s;
      const by = fit.oy + lerp(a.cur.ball.y, b.cur.ball.y, t) * fit.s;
      const x = Math.max(w / z / 2, Math.min(w - w / z / 2, bx));
      const y = Math.max(h / z / 2, Math.min(h - h / z / 2, by));
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(z, z);
      g.translate(-x, -y);
      paint({ ...c, prev: a.cur, cur: b.cur, t, now: at }, true);
      g.restore();
      // A flash as it starts and ends.
      const flash = Math.max(0, 1 - into / 220, 1 - (SOCCER_REPLAY.ms - into) / 160);
      if (flash > 0) {
        g.fillStyle = `rgba(255,255,255,${0.75 * flash})`;
        g.fillRect(0, 0, w, h);
      }
      return;
    }
  }
  paint(c, false);
}

function paint(c: DrawCtx<PublicSoccerWorld>, replay: boolean) {
  const { g, w, h, cur, prev, t, now, colorOf, nameOf } = c;
  const pitch = cur.pitch;
  const fit = fitOf(w, h, pitch);
  const lastGoal = cur.events[cur.events.length - 1];
  const since = lastGoal ? now - lastGoal.at : Infinity;
  const joy = since < 3200 ? 1 - since / 3200 : 0;
  if (!replay)
    goals.each(cur.events, now, (e) => {
      const x = e.team === 'red' ? pitch.w : 0;
      const colors = [TEAM_COLOR[e.team], '#ffffff', '#ffd34d', shade(TEAM_COLOR[e.team], 0.4)];
      bits.burst(now, x, pitch.h / 2, 120, colors, {
        speed: 620,
        up: 520,
        life: 2400,
        size: 13,
        kind: 'paper',
      });
      bits.burst(now, x, pitch.h / 2, 50, ['#fff6b0', '#ffd34d'], { speed: 460, up: 480, size: 9 });
      shake.hit(14, now);
    });
  if (!replay)
    steals.each(cur.bumps, now, (b) => {
      bits.burst(now, b.x, b.y, 14, ['#6fd66f', '#2d7a34', '#e6ffd0'], {
        speed: 190,
        up: 230,
        size: 6,
      });
    });
  if (!replay && cur.moment === 'play') {
    // Grass flies off a hard kick, and behind a dash.
    if (cur.kickAt > kickSeen && now - cur.kickAt < 300)
      bits.burst(now, cur.ball.x, cur.ball.y, 9, ['#7ddc72', '#2d7a34', '#fffbe0'], {
        speed: 170,
        up: 190,
        life: 520,
        size: 5,
      });
    kickSeen = Math.max(kickSeen, cur.kickAt);
    for (const p of cur.players)
      if (now < p.dashUntil && now - (dusted.get(p.id) ?? 0) > 45) {
        dusted.set(p.id, now);
        bits.burst(now, p.x, p.y, 2, ['#d9f7c4', '#9bd98a'], {
          speed: 60,
          up: 50,
          life: 460,
          size: 10,
          kind: 'smoke',
        });
      }
  }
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
  g.save();
  const [kx, ky] = replay ? [0, 0] : shake.offset(now);
  g.translate(kx, ky);
  g.drawImage(bg.canvas, 0, 0, w, h);
  // The far stand, above the boards: three strips that bob, and jump after a goal.
  const standH = fit.oy - 38 * fit.s;
  if (standH > 6) {
    const cr = crowdOf(w, standH);
    g.save();
    g.beginPath();
    g.rect(-20, -20, w + 40, standH + 20);
    g.clip();
    g.fillStyle = '#0b0f2c';
    g.fillRect(-20, -20, w + 40, standH + 20);
    const amp = 1.5 + joy * 9;
    cr.strips.forEach((c, i) =>
      g.drawImage(c, 0, -8 - Math.abs(Math.sin(now / (joy ? 150 : 520) + i * 1.3)) * amp),
    );
    // Camera flashes in the dark.
    for (let i = 0; i < (joy ? 7 : 2); i++) {
      const cell = Math.floor(now / 170) * 31 + i * 977;
      if (cell % (joy ? 2 : 5)) continue;
      stampGlow(g, '#dfeaff', (cell * 7919) % w, (cell * 131) % standH, 20, 1 - (now % 170) / 170);
    }
    g.restore();
  }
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
  // Live, everything is moved on from the last step to this very moment, so the screen is
  // never a step behind the thumbs. The replay is between two steps, as it was.
  const ahead =
    replay || cur.moment !== 'play' ? 0 : Math.max(0, Math.min(45, now - c.curAt)) / 1000;
  const on = (q: number, v: number, top: number) => Math.max(0, Math.min(top, q + v * ahead));
  const placed = cur.players.map((p) => {
    const o = before.get(p.id);
    if (!replay)
      return {
        p,
        x: on(p.x, p.vx, pitch.w),
        y: on(p.y, p.vy, pitch.h),
        dir: o
          ? p.dir + (lerpAngle(o.dir, p.dir, 1) - o.dir) * Math.min(1, ahead * 30) * 0.5
          : p.dir,
      };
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
  const netHit = (side: SoccerSide) =>
    lastGoal && lastGoal.team !== side && since < 900 ? 1 - since / 900 : 0;
  for (const side of ['red', 'blue'] as const) drawGoal(g, pitch, side, true, netHit(side));
  const pb = prev?.ball;
  const bj = pb ? Math.hypot(pb.x - cur.ball.x, pb.y - cur.ball.y) > 150 : true;
  const holds = placed.find((q) => q.p.id === cur.ball.holder);
  let bx = pb && !bj ? lerp(pb.x, cur.ball.x, t) : cur.ball.x;
  let by = pb && !bj ? lerp(pb.y, cur.ball.y, t) : cur.ball.y;
  if (!replay) {
    // At the feet it goes with the player; loose, on along its way.
    bx = holds ? cur.ball.x + holds.x - holds.p.x : on(cur.ball.x, cur.ball.vx, pitch.w);
    by = holds ? cur.ball.y + holds.y - holds.p.y : on(cur.ball.y, cur.ball.vy, pitch.h);
    if (cur.ball.x < 0 || cur.ball.x > pitch.w) bx = cur.ball.x;
  }
  const roll = pb && !bj ? lerp(pb.roll, cur.ball.roll, t) : cur.ball.roll;
  let ballDrawn = false;
  const ball = () => {
    ballDrawn = true;
    drawBall(g, bx, by, roll, cur.ball.vx, cur.ball.vy);
  };
  for (const q of placed) {
    // The ball is behind whoever stands in front of it.
    if (!ballDrawn && by < q.y - 2) ball();
    drawFootballer(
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
      lastGoal && lastGoal.team === q.p.team ? joy : 0,
      cur.kickBy === q.p.id ? now - cur.kickAt : Infinity,
    );
  }
  if (!ballDrawn) ball();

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
  for (const side of ['red', 'blue'] as const) drawGoal(g, pitch, side, false, netHit(side));
  if (!replay) bits.draw(g, now);
  g.restore();
}

export function resetSoccerPitch() {
  bg = null;
  tape = [];
  kickSeen = 0;
  dusted = new Map();
  bits.clear();
  goals.reset();
  steals.reset();
}
