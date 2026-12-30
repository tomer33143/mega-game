import type { PublicFlagPlayer, PublicFlagWorld, SoccerSide } from '@/lib/protocol';
import { FLAG_HOME_R, FLAG_SHELTER_MS } from '@/lib/economy/config';
import type { DrawCtx } from './MiniStage';
import { drawFootballer, TEAM_COLOR } from './drawSoccer';
import { Bits, Seen, Shake, canvasOf, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';
import { drawNameTags, type NameTag, screenArea } from './names';

/**
 * Stage 18: capture the flag on a 2D canvas: a summer-camp meadow at sunset, the whole of
 * it on screen. The ground (two halves in the teams' light, the line, the home circles,
 * trees round the edge) is painted once per size; bushes, crates, flags and players stand
 * up and are drawn from the back to the front. Floor positions are the engine's.
 */

/** Drawing units in one player radius (the soccer figures are drawn at this size). */
const U = 28;
/** Margins round the pitch, in player radii: trees behind, a strip of path in front. */
const TOP = 2.3;
const SIDE = 0.6;
const BOTTOM = 1;

const bits = new Bits();
const shake = new Shake();
const events = new Seen();
let bg: { key: string; canvas: HTMLCanvasElement } | null = null;

export function resetFlagFx() {
  bits.clear();
  events.reset();
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function tree(g: CanvasRenderingContext2D, x: number, y: number, r: number, k: number) {
  g.fillStyle = '#4a2d1c';
  g.fillRect(x - r * 0.12, y - r * 0.5, r * 0.24, r * 0.6);
  const c = ['#1f6b3a', '#2b7f3f', '#17583a'][k % 3];
  for (const [dx, dy, s, l] of [
    [-0.42, -0.8, 0.62, -0.25],
    [0.42, -0.8, 0.62, -0.15],
    [0, -1.15, 0.78, 0],
    [-0.18, -1.35, 0.42, 0.16],
  ]) {
    g.fillStyle = shade(c, l);
    disc(g, x + dx * r, y + dy * r, s * r);
  }
}

function paintGround(
  w: PublicFlagWorld,
  cw: number,
  ch: number,
  s: number,
  ox: number,
  oy: number,
) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const [c, g] = canvasOf(cw * dpr, ch * dpr);
  g.scale(dpr, dpr);
  let seed = 17;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sky = g.createLinearGradient(0, 0, 0, ch);
  sky.addColorStop(0, '#2c4a2a');
  sky.addColorStop(1, '#1c3a22');
  g.fillStyle = sky;
  g.fillRect(0, 0, cw, ch);
  g.translate(ox, oy);
  g.scale(s, s);
  const W = w.pitch.w * U;
  const H = w.pitch.h * U;
  // The thickness of the turf, then each team's half.
  g.fillStyle = '#5b3b22';
  roundRect(g, -14, 8, W + 28, H + 22, 26);
  g.fill();
  g.save();
  roundRect(g, -14, -10, W + 28, H + 22, 26);
  g.fillStyle = '#6cbb49';
  g.fill();
  g.clip();
  for (const [x, tint] of [
    [-14, 'rgba(255,60,50,0.17)'],
    [W / 2, 'rgba(40,110,255,0.2)'],
  ] as const) {
    g.fillStyle = tint;
    g.fillRect(x, -10, W / 2 + 14, H + 22);
  }
  // Soft patches, tufts and little flowers.
  for (let i = 0; i < 60; i++) {
    g.fillStyle = i % 2 ? 'rgba(20,90,30,0.1)' : 'rgba(235,255,150,0.12)';
    disc(g, rnd() * W, rnd() * H, 40 + rnd() * 90, 20 + rnd() * 40);
  }
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    g.fillStyle = i % 2 ? 'rgba(15,70,20,0.28)' : 'rgba(240,255,170,0.25)';
    g.fillRect(x, y, 2.4, 7);
  }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = ['#ffffff', '#ffe066', '#ff9ec4'][i % 3];
    disc(g, rnd() * W, rnd() * H, 3.2);
  }
  // Warm light from the far corner.
  const sun = g.createLinearGradient(W, 0, 0, H);
  sun.addColorStop(0, 'rgba(255,190,80,0.28)');
  sun.addColorStop(0.5, 'rgba(255,190,80,0)');
  sun.addColorStop(1, 'rgba(20,10,60,0.24)');
  g.fillStyle = sun;
  g.fillRect(-14, -10, W + 28, H + 22);
  g.restore();
  // The middle line: chalk, dashed with both colours.
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillRect(W / 2 - 5, -8, 10, H + 18);
  for (let y = 0; y < H; y += 60) {
    g.fillStyle = TEAM_COLOR.red;
    g.fillRect(W / 2 - 5, y, 5, 30);
    g.fillStyle = TEAM_COLOR.blue;
    g.fillRect(W / 2, y + 30, 5, 30);
  }
  // The home circles.
  for (const side of ['red', 'blue'] as const) {
    const f = w.flags[side];
    const r = FLAG_HOME_R * U;
    g.fillStyle = side === 'red' ? 'rgba(232,50,63,0.24)' : 'rgba(47,107,255,0.26)';
    disc(g, f.x * U, f.y * U, r);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.setLineDash([22, 14]);
    g.beginPath();
    g.arc(f.x * U, f.y * U, r, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
  }
  // Trees along the back and at both ends.
  const r = 62;
  for (let k = 0, x = -ox / s - 20; x < (cw - ox) / s + 40; k++, x += 54 + rnd() * 26)
    tree(g, x, -22 - rnd() * 16, r * (0.85 + rnd() * 0.4), k);
  for (let y = 40; y < H + 90; y += 62) {
    if (ox / s > 90)
      for (let x = -70; x > -ox / s - 50; x -= 74)
        tree(g, x - rnd() * 14, y + rnd() * 20, r * (0.8 + rnd() * 0.35), Math.floor(y + x) & 3);
    if (ox / s > 90)
      for (let x = W + 70; x < (cw - ox) / s + 50; x += 74)
        tree(g, x + rnd() * 14, y + rnd() * 20, r * (0.8 + rnd() * 0.35), Math.floor(y + x) & 3);
  }
  return c;
}

function bush(g: CanvasRenderingContext2D, x: number, y: number, r: number, crate: boolean) {
  g.fillStyle = 'rgba(15,40,10,0.35)';
  disc(g, x + 8, y + 8, r * 1.08, r * 0.7);
  if (crate) {
    const a = r * 0.82;
    g.fillStyle = '#7a4a20';
    roundRect(g, x - a, y - a * 0.3, a * 2, a * 1.1, 6);
    g.fill();
    g.fillStyle = '#d99a4e';
    roundRect(g, x - a, y - a * 1.35, a * 2, a * 1.25, 6);
    g.fill();
    g.strokeStyle = '#8a5525';
    g.lineWidth = 5;
    g.strokeRect(x - a + 6, y - a * 1.35 + 6, a * 2 - 12, a * 1.25 - 12);
    g.beginPath();
    g.moveTo(x - a + 6, y - a * 1.35 + 6);
    g.lineTo(x + a - 6, y - a * 0.1 - 6);
    g.stroke();
    return;
  }
  for (const [dx, dy, s, c] of [
    [-0.5, -0.1, 0.62, '#1f7a35'],
    [0.5, -0.1, 0.62, '#1a6b30'],
    [0, 0.1, 0.72, '#24863b'],
    [0, -0.6, 0.72, '#37a14c'],
    [-0.25, -0.85, 0.36, '#66c765'],
  ] as const) {
    g.fillStyle = c;
    disc(g, x + dx * r, y + dy * r, s * r);
  }
  g.fillStyle = '#ff6b8f';
  for (const [dx, dy] of [
    [-0.35, -0.35],
    [0.3, -0.6],
    [0.1, 0.1],
  ])
    disc(g, x + dx * r, y + dy * r, 4.5);
}

/** A flag on its pole, waving; `lean` when somebody runs with it. */
function flagPole(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: SoccerSide,
  now: number,
  lean = 0,
  big = 1,
) {
  const h = 96 * big;
  g.save();
  g.translate(x, y);
  g.rotate(lean);
  g.strokeStyle = '#5b3a1c';
  g.lineWidth = 7 * big;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, -h);
  g.stroke();
  g.strokeStyle = '#e6b877';
  g.lineWidth = 3 * big;
  g.stroke();
  g.fillStyle = '#ffd34d';
  disc(g, 0, -h, 6 * big);
  const color = TEAM_COLOR[side];
  const L = 58 * big;
  const T = 38 * big;
  const wave = (k: number) => Math.sin(now / 130 - k * 4.2) * 6 * k * big;
  const cloth = g.createLinearGradient(0, 0, L, 0);
  cloth.addColorStop(0, shade(color, 0.12));
  cloth.addColorStop(0.5, shade(color, 0.35));
  cloth.addColorStop(1, shade(color, -0.18));
  g.fillStyle = cloth;
  g.beginPath();
  g.moveTo(0, -h + 6);
  for (let i = 1; i <= 8; i++) g.lineTo((L * i) / 8, -h + 6 + wave(i / 8));
  g.lineTo(L * 0.8, -h + 6 + T / 2 + wave(0.85));
  for (let i = 8; i >= 0; i--) g.lineTo((L * i) / 8, -h + 6 + T + wave(i / 8));
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 2;
  g.stroke();
  g.restore();
  g.lineCap = 'butt';
}

export function drawFlag(c: DrawCtx<PublicFlagWorld>) {
  const { g, w, h, cur, prev, t, now, renderAt, colorOf, nameOf } = c;
  const { pitch } = cur;
  const s = Math.min(w / ((pitch.w + SIDE * 2) * U), h / ((pitch.h + TOP + BOTTOM) * U));
  const ox = (w - pitch.w * U * s) / 2;
  const oy = (h - (pitch.h + TOP + BOTTOM) * U * s) / 2 + TOP * U * s;
  const key = `${w}x${h}:${pitch.w}`;
  if (bg?.key !== key) bg = { key, canvas: paintGround(cur, w, h, s, ox, oy) };

  events.each(cur.events, now, (e) => {
    const x = e.x * U;
    const y = e.y * U;
    if (e.kind === 'caught' || e.kind === 'saved') {
      const side = e.team === 'red' ? 'blue' : 'red';
      bits.burst(now, x, y - 20, 22, [TEAM_COLOR[side], shade(TEAM_COLOR[side], 0.4), '#ffffff'], {
        kind: 'smoke',
        size: 20,
        speed: 150,
        up: 70,
        life: 900,
      });
      bits.burst(now, x, y, 14, ['#ffffff', '#ffe066'], { speed: 260 });
      shake.hit(e.kind === 'saved' ? 9 : 5, now);
    } else if (e.kind === 'taken')
      bits.burst(now, x, y - 40, 20, ['#ffd34d', '#ffffff'], { speed: 220, up: 340 });
    else if (e.kind === 'point') {
      bits.burst(now, x, y, 110, [TEAM_COLOR[e.team], '#ffffff', '#ffd34d'], {
        kind: 'paper',
        size: 13,
        speed: 560,
        up: 560,
        life: 2200,
      });
      shake.hit(11, now);
    }
  });

  g.save();
  const [kx, ky] = shake.offset(now);
  g.translate(kx, ky);
  g.drawImage(bg.canvas, 0, 0, w, h);
  g.translate(ox, oy);
  g.scale(s, s);

  // How long a circle still protects whoever is inside.
  for (const p of cur.players) {
    if (p.safeUntil === null || p.outUntil !== null) continue;
    const left = (p.safeUntil - renderAt) / FLAG_SHELTER_MS;
    if (left <= 0) continue;
    g.strokeStyle = left < 0.34 && Math.sin(now / 60) > 0 ? '#ff5a5a' : '#fff6b0';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(p.x * U, p.y * U, U * 1.75, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, left));
    g.stroke();
  }

  // The places where the caught come back, with a countdown.
  for (const p of cur.players) {
    if (p.outUntil === null) continue;
    const x = p.x * U + (p.team === 'red' ? 14 : -14);
    const y = p.y * U;
    const left = Math.max(0, Math.ceil((p.outUntil - now) / 1000));
    g.strokeStyle = TEAM_COLOR[p.team];
    g.lineWidth = 4;
    g.setLineDash([9, 7]);
    g.beginPath();
    g.ellipse(x, y, 26, 19, 0, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    label(g, String(left), x, y, 27, '#ffffff', s);
    label(g, nameOf(p.id), x, y + 33, 18, '#ffffff', s, 15);
  }

  const before = new Map((prev?.players ?? []).map((p) => [p.id, p]));
  const tags: NameTag[] = [];
  const placed: Array<{ y: number; draw: () => void }> = cur.players
    .filter((p) => p.outUntil === null)
    .map((p) => {
      const o = before.get(p.id);
      const smooth = !!o && o.outUntil === null && Math.hypot(o.x - p.x, o.y - p.y) < 4;
      const x = (smooth ? lerp(o!.x, p.x, t) : p.x) * U;
      const y = (smooth ? lerp(o!.y, p.y, t) : p.y) * U;
      tags.push({
        key: p.id,
        text: (p.asleep ? '💤 ' : '') + nameOf(p.id),
        x,
        y: y + 25,
        side: 'below',
        size: Math.max(17, 17 / s),
        color: TEAM_COLOR[p.team],
      });
      return { y, draw: () => player(g, p, x, y, cur, now, colorOf(p.id)) };
    });
  for (const b of cur.bushes)
    placed.push({ y: b.y * U + 6, draw: () => bush(g, b.x * U, b.y * U, b.r * U, b.crate) });
  for (const side of ['red', 'blue'] as const) {
    const f = cur.flags[side];
    placed.push({
      y: f.y * U,
      draw: () => {
        const x = f.x * U;
        const y = f.y * U;
        g.fillStyle = 'rgba(20,30,10,0.4)';
        disc(g, x + 4, y + 3, 24, 13);
        g.fillStyle = '#b8a07a';
        disc(g, x, y, 21, 12);
        if (f.holder) {
          // Gone: an empty stand that calls for help.
          if (Math.sin(now / 110) > -0.2) label(g, '🚨', x, y - 40, 34, '#fff', s);
          return;
        }
        stampGlow(g, TEAM_COLOR[side], x, y - 50, 120, 0.35 + 0.1 * Math.sin(now / 300));
        flagPole(g, x, y, side, now, 0, 1.15);
      },
    });
  }
  placed.sort((a, b) => a.y - b.y);
  for (const q of placed) q.draw();
  drawNameTags(g, tags, screenArea(w, h, ox, oy, s));
  bits.draw(g, now);
  // "Missed": an empty hand.
  for (const e of cur.events) {
    if (e.kind !== 'miss' || now - e.at > 700) continue;
    g.globalAlpha = 1 - (now - e.at) / 700;
    label(g, '✋💨', e.x * U, e.y * U - 95 - (now - e.at) / 25, 26, '#fff', s);
    g.globalAlpha = 1;
  }
  g.restore();
}

function player(
  g: CanvasRenderingContext2D,
  p: PublicFlagPlayer,
  x: number,
  y: number,
  w: PublicFlagWorld,
  now: number,
  hair: string,
) {
  const enemy: SoccerSide = p.team === 'red' ? 'blue' : 'red';
  const carrying = w.flags[enemy].holder === p.id;
  const lean = Math.cos(p.dir) >= 0 ? -0.32 : 0.32;
  // The flag is on the back: behind the figure unless it runs away from us.
  const away = Math.sin(p.dir) < -0.3;
  if (carrying && !away) flagPole(g, x + lean * 20, y - 22, enemy, now, lean);
  drawFootballer(
    g,
    {
      ...p,
      // Its legs are drawn for soccer's speeds.
      vx: p.vx * U,
      vy: p.vy * U,
      dizzyUntil: p.lockUntil,
    },
    x,
    y,
    p.dir,
    now,
    hair,
    carrying,
    w.done && w.winner === p.team ? 1 : 0,
  );
  if (carrying && away) flagPole(g, x + lean * 20, y - 14, enemy, now, lean);
}

function label(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  s: number,
  least = 0,
) {
  const px = Math.max(size, least / s);
  g.font = `900 ${px}px ${uiFont()}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * 0.26;
  g.strokeStyle = 'rgba(10,25,10,0.8)';
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
}
