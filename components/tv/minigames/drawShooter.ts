import type { PublicShooter, PublicShooterWorld, ShooterAbility } from '@/lib/protocol';
import { PLAYER_R } from '@/lib/games/shooter/engine';
import { SHOOTER_ABILITY_EVERY_S, SHOOTER_MAGAZINE, SHOOTER_RELOAD_MS } from '@/lib/economy/config';
import type { DrawCtx } from './MiniStage';
import { aroundOf, drawAir, sceneOf } from './roofs';
import { TEAM_COLOR } from './teamColor';
import { Bits, Seen, Shake, disc, roundRect, shade, stampGlow, uiFont } from './fx2d';
import { drawNameTags } from './names';

/**
 * Stage 11: the rooftop arena on a 2D canvas, the whole map on screen (no camera).
 * In 2.5D: the camera looks down at an angle, so everything on the roof stands up.
 * The cover has a height (a lit top and a darker front, painted once each as a
 * sprite), the characters are little people with a head, a body and running feet, and
 * covers and characters are drawn from back to front, so whoever stands behind a wall
 * is partly hidden by it. The six roofs and the world around them are painted once per
 * size (`roofs.ts`). In teams everybody wears their team's colour, with a band in their
 * own. Positions on the floor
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

function drawPerson(
  g: CanvasRenderingContext2D,
  p: PublicShooter,
  x: number,
  y: number,
  moving: boolean,
  color: string,
  /** The headband: their own colour also in a team. */
  band: string,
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
  g.fillStyle = hurt ? '#ffffff' : band;
  g.beginPath();
  g.arc(x, hy, 13.4, Math.PI * 1.03, Math.PI * 1.97);
  g.closePath();
  g.fill();
  g.fillStyle = shade(band, -0.35);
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
  const { g, w: cw, h: ch, cur, prev, t, now, nameOf, renderAt } = d;
  const { w: AW, h: AH } = cur.arena;
  const S = sceneOf(cur.map, AW, AH);
  const { look } = S;
  const CENTER = S.map.center;
  const sideOf = new Map(cur.players.map((p) => [p.id, p.team]));
  /** In teams the shirt, the bullets and the points are the team's. */
  const colorOf = (id: string) => {
    const side = sideOf.get(id);
    return side ? TEAM_COLOR[side] : d.colorOf(id);
  };
  const z = Math.min(cw / (AW + PAD.x * 2), ch / (AH + PAD.top + PAD.bottom));
  const [kx, ky] = shake.offset(now);
  const ox = (cw - AW * z) / 2 + kx;
  const oy = (ch - (AH + PAD.top + PAD.bottom) * z) / 2 + PAD.top * z + ky;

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
  g.drawImage(aroundOf(cur.map, cw, ch), 0, 0, cw, ch);
  g.translate(ox, oy);
  g.scale(z, z);

  // The front of the building, under the roof.
  const wallG = g.createLinearGradient(0, AH, 0, AH + 90);
  wallG.addColorStop(0, look.wall.top);
  wallG.addColorStop(1, look.wall.bottom);
  g.fillStyle = wallG;
  g.fillRect(-16, AH, AW + 32, 400);
  for (let x = 24; x < AW - 40; x += 92) {
    g.fillStyle = (x / 92) % 3 < 1 ? look.wall.lit : look.wall.dark;
    g.fillRect(x, AH + 30, 46, 200);
  }
  // Back parapet, floor, side parapets.
  g.fillStyle = look.rim.back;
  g.fillRect(-16, -26, AW + 32, 28);
  g.fillStyle = look.rim.top;
  g.fillRect(-16, -36, AW + 32, 14);
  g.drawImage(S.roof, 0, 0);
  g.fillStyle = look.rim.left;
  g.fillRect(-16, -36, 16, AH + 36);
  g.fillStyle = look.rim.right;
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
        drawPerson(g, p, 0, 0, moving, color, d.colorOf(p.id), now);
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
    // A dark edge, so a shot also shows on snow.
    g.strokeStyle = 'rgba(25,8,35,0.5)';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(x - ux * 14, yy - uy * 14);
    g.lineTo(x, yy);
    g.stroke();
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

  drawAir(g, cur.map, AW, AH, now);

  // The front parapet, nearest to us.
  g.fillStyle = look.rim.front;
  g.fillRect(-16, AH - 6, AW + 32, 14);
  const lip = g.createLinearGradient(0, AH + 8, 0, AH + 26);
  lip.addColorStop(0, look.rim.lip);
  lip.addColorStop(1, shade(look.rim.lip, -0.35));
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
      color: colorOf(p.id),
      crown: p.id === d.leader,
    })),
    { x0: 6, y0: 4, x1: cw - 6, y1: ch - 6 },
  );
  for (const { x, y, p } of labels) {
    const sx = ox + x * z;
    const sy = heartsAt(y);
    if (p.team) {
      // Ten hearts and more: one bar in the team's colour, with a line for every heart.
      const w = fs * 4.4;
      const hh = fs * 0.42;
      const y0 = sy - fs * 0.2 - hh / 2;
      g.fillStyle = 'rgba(20,5,25,0.88)';
      roundRect(g, sx - w / 2 - 3, y0 - 3, w + 6, hh + 6, 5);
      g.fill();
      g.fillStyle = p.hp <= p.max * 0.3 ? '#ffb02e' : '#52e07c';
      g.fillRect(sx - w / 2, y0, (w * Math.max(0, p.hp)) / p.max, hh);
      g.fillStyle = 'rgba(20,5,25,0.7)';
      for (let i = 1; i < p.max; i++) g.fillRect(sx - w / 2 + (w * i) / p.max - 0.75, y0, 1.5, hh);
      continue;
    }
    for (let i = 0; i < p.max; i++) {
      const hx = sx + (i - (p.max - 1) / 2) * fs * 0.62;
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
