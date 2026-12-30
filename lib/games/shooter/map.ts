import { SHOOTER_ARENA } from '@/lib/economy/config';
import { circleRect, sweepRect, type Rect } from '@/lib/minigames/core';

/**
 * The roofs people fight on (stage 11: one of them; stage 23: six). Each has a layout of
 * its own and a look of its own (`components/tv/minigames/roofs.ts`): cover, not a maze,
 * point-symmetric around the centre, so no spawn and no team is better off. The centre
 * stays open for the abilities, and the edge stays open all the way around.
 *
 * A roof grows with the number of players (`shooterArena`): the layout is written for
 * 1600×900 and scaled, so more players get more room between the same cover.
 */

export type CoverKind =
  | 'stairs'
  | 'heaters'
  | 'ac'
  | 'pillar'
  | 'solar'
  | 'wall'
  // The snowy roof.
  | 'lodge'
  | 'pine'
  | 'snow'
  | 'ice'
  // The harbour.
  | 'container'
  | 'crate'
  | 'barrels'
  // The roof garden.
  | 'hedge'
  | 'greenhouse'
  | 'tree'
  // The neon roof.
  | 'sign'
  | 'vent'
  | 'skylight'
  | 'antenna'
  // The palace.
  | 'column'
  | 'dome'
  | 'ruin';

export interface Cover extends Rect {
  kind: CoverKind;
}

export const SHOOTER_MAPS = ['sunset', 'snow', 'port', 'garden', 'neon', 'palace'] as const;
export type ShooterMapId = (typeof SHOOTER_MAPS)[number];
export const isShooterMap = (v: unknown): v is ShooterMapId =>
  SHOOTER_MAPS.includes(v as ShooterMapId);

export const MAP_NAME: Record<ShooterMapId, string> = {
  sunset: 'גג בשקיעה',
  snow: 'גג מושלג',
  port: 'גג הנמל',
  garden: 'גינת הגג',
  neon: 'גג הניאון',
  palace: 'גג הארמון',
};

interface Spot {
  x: number;
  y: number;
}

export interface ShooterMap {
  id: ShooterMapId;
  w: number;
  h: number;
  cover: readonly Cover[];
  spawns: readonly Spot[];
  /** Where each team starts a round: red on the left, blue on the right. */
  teamSpawns: Record<'red' | 'blue', readonly Spot[]>;
  center: Spot;
  /** Spots between cover the bots walk to. */
  waypoints: readonly Spot[];
}

const BASE = { w: 1600, h: 900 };

/** Half of each roof; the other half is the same, turned around the centre. */
const HALVES: Record<ShooterMapId, readonly Cover[]> = {
  // Mixed cover, a little of everything.
  sunset: [
    { kind: 'stairs', x: 170, y: 290, w: 150, h: 130 },
    { kind: 'heaters', x: 500, y: 110, w: 190, h: 56 },
    { kind: 'ac', x: 1070, y: 170, w: 110, h: 64 },
    { kind: 'pillar', x: 690, y: 320, w: 44, h: 44 },
    { kind: 'solar', x: 1240, y: 96, w: 210, h: 36 },
    { kind: 'wall', x: 560, y: 470, w: 30, h: 140 },
  ],
  // Woods at the sides, snow banks to lie behind in the middle.
  snow: [
    { kind: 'lodge', x: 330, y: 170, w: 170, h: 120 },
    { kind: 'snow', x: 690, y: 130, w: 42, h: 150 },
    { kind: 'ice', x: 950, y: 230, w: 92, h: 70 },
    { kind: 'pine', x: 1250, y: 180, w: 54, h: 54 },
    { kind: 'pine', x: 1370, y: 320, w: 54, h: 54 },
    { kind: 'pine', x: 170, y: 340, w: 54, h: 54 },
    { kind: 'snow', x: 460, y: 425, w: 150, h: 42 },
  ],
  // Long lanes between containers: shots go far along them.
  port: [
    { kind: 'container', x: 190, y: 165, w: 250, h: 84 },
    { kind: 'container', x: 556, y: 180, w: 84, h: 230 },
    { kind: 'crate', x: 850, y: 160, w: 76, h: 76 },
    { kind: 'container', x: 1130, y: 180, w: 230, h: 84 },
    { kind: 'barrels', x: 1240, y: 390, w: 64, h: 90 },
    { kind: 'crate', x: 950, y: 320, w: 60, h: 60 },
  ],
  // Hedges that make rooms with gates.
  garden: [
    { kind: 'hedge', x: 230, y: 180, w: 230, h: 38 },
    { kind: 'hedge', x: 230, y: 280, w: 38, h: 130 },
    { kind: 'hedge', x: 620, y: 262, w: 150, h: 36 },
    { kind: 'hedge', x: 1010, y: 270, w: 36, h: 160 },
    { kind: 'greenhouse', x: 1130, y: 130, w: 200, h: 100 },
    { kind: 'tree', x: 880, y: 120, w: 58, h: 58 },
    { kind: 'tree', x: 1410, y: 330, w: 56, h: 56 },
  ],
  // A lit ring of signs around the middle: whoever goes in is seen by everybody.
  neon: [
    { kind: 'sign', x: 580, y: 250, w: 170, h: 34 },
    { kind: 'sign', x: 580, y: 350, w: 34, h: 110 },
    { kind: 'vent', x: 230, y: 220, w: 120, h: 110 },
    { kind: 'skylight', x: 900, y: 120, w: 180, h: 84 },
    { kind: 'antenna', x: 1290, y: 220, w: 46, h: 46 },
    { kind: 'vent', x: 1150, y: 330, w: 90, h: 86 },
    { kind: 'antenna', x: 440, y: 120, w: 46, h: 46 },
  ],
  // Rows of columns: many small covers, nobody is safe for long.
  palace: [
    { kind: 'column', x: 380, y: 200, w: 50, h: 50 },
    { kind: 'column', x: 620, y: 150, w: 50, h: 50 },
    { kind: 'column', x: 910, y: 180, w: 50, h: 50 },
    { kind: 'column', x: 1160, y: 210, w: 50, h: 50 },
    { kind: 'column', x: 1390, y: 160, w: 50, h: 50 },
    { kind: 'column', x: 640, y: 320, w: 50, h: 50 },
    { kind: 'dome', x: 1010, y: 340, w: 124, h: 112 },
    { kind: 'ruin', x: 1270, y: 310, w: 150, h: 38 },
  ],
};

const SPAWNS: readonly Spot[] = [
  { x: 70, y: 70 },
  { x: 800, y: 56 },
  { x: 1530, y: 70 },
  { x: 1545, y: 450 },
  { x: 1530, y: 830 },
  { x: 800, y: 844 },
  { x: 70, y: 830 },
  { x: 55, y: 450 },
];

/** Down the left edge, the middle ones first, so a small team starts together. */
const TEAM_Y = [350, 550, 150, 750];
const TEAM_X = 62;

/** The roof for `n` players: 1600×900 up to 4, bigger by area per player above that. */
export function shooterArena(n: number): { w: number; h: number } {
  const k = Math.min(1.35, Math.max(1, Math.sqrt(Math.max(1, n) / 4)));
  return { w: Math.round(SHOOTER_ARENA.w * k), h: Math.round(SHOOTER_ARENA.h * k) };
}

const free = (cover: readonly Cover[], x: number, y: number, r: number) =>
  !cover.some((c) => circleRect(x, y, r, c));

/** Five by three spots over the roof, each moved to the nearest place that is free. */
function spotsOf(w: number, h: number, cover: readonly Cover[]): Spot[] {
  const out: Spot[] = [];
  for (const ky of [0.24, 0.5, 0.76])
    for (const kx of [0.14, 0.32, 0.5, 0.68, 0.86]) {
      const x0 = w * kx;
      const y0 = h * ky;
      search: for (let d = 0; d < 240; d += 20)
        for (let a = 0; a < (d ? 8 : 1); a++) {
          const x = Math.round(x0 + Math.cos((a * Math.PI) / 4) * d);
          const y = Math.round(y0 + Math.sin((a * Math.PI) / 4) * d);
          if (!free(cover, x, y, 34)) continue;
          out.push({ x, y });
          break search;
        }
    }
  return out;
}

const cache = new Map<string, ShooterMap>();

/** The roof scaled to an arena (cached per roof and size). */
export function shooterMap(
  arena: { w: number; h: number } = SHOOTER_ARENA,
  id: ShooterMapId = 'sunset',
): ShooterMap {
  const key = `${id}:${arena.w}x${arena.h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const kx = arena.w / BASE.w;
  const ky = arena.h / BASE.h;
  // Cover grows less than the gaps between it (more room, the same shapes).
  const kc = Math.sqrt(Math.min(kx, ky));
  const half = HALVES[id].map((c) => {
    const w = Math.round(c.w * kc);
    const h = Math.round(c.h * kc);
    return {
      ...c,
      x: Math.round((c.x + c.w / 2) * kx - w / 2),
      y: Math.round((c.y + c.h / 2) * ky - h / 2),
      w,
      h,
    };
  });
  const mirror = (c: Cover): Cover => ({ ...c, x: arena.w - c.x - c.w, y: arena.h - c.y - c.h });
  const cover = [...half, ...half.map(mirror)];
  const spawns = SPAWNS.map((s) => ({
    // Spawns stay near the edge (the same distance from it).
    x: s.x < BASE.w / 2 - 1 ? s.x : s.x > BASE.w / 2 + 1 ? arena.w - (BASE.w - s.x) : arena.w / 2,
    y: s.y < BASE.h / 2 - 1 ? s.y : s.y > BASE.h / 2 + 1 ? arena.h - (BASE.h - s.y) : arena.h / 2,
  }));
  const red = TEAM_Y.map((y) => ({ x: TEAM_X, y: Math.round(y * ky) }));
  const map: ShooterMap = {
    id,
    w: arena.w,
    h: arena.h,
    cover,
    spawns,
    teamSpawns: { red, blue: red.map((s) => ({ x: arena.w - s.x, y: arena.h - s.y })) },
    center: { x: arena.w / 2, y: arena.h / 2 },
    waypoints: spotsOf(arena.w, arena.h, cover),
  };
  cache.set(key, map);
  return map;
}

// --- finding a way around the cover (the bots) ---------------------------------------------

const CELL = 40;
/** A body and a little more. */
const BODY = 22;
const grids = new WeakMap<ShooterMap, { cols: number; rows: number; open: boolean[] }>();

function gridOf(m: ShooterMap) {
  const hit = grids.get(m);
  if (hit) return hit;
  const cols = Math.floor(m.w / CELL);
  const rows = Math.floor(m.h / CELL);
  const open: boolean[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      open.push(free(m.cover, (c + 0.5) * CELL, (r + 0.5) * CELL, BODY));
  const grid = { cols, rows, open };
  grids.set(m, grid);
  return grid;
}

const straight = (m: ShooterMap, a: Spot, b: Spot) =>
  !m.cover.some((c) => sweepRect(a.x, a.y, b.x, b.y, c, BODY - 3) !== null);

/** The next spot to walk to on the short way from `from` to `to` (`to` itself when nothing is in between). */
export function wayTo(m: ShooterMap, from: Spot, to: Spot): Spot {
  if (straight(m, from, to)) return to;
  const { cols, rows, open } = gridOf(m);
  const at = (i: number): Spot => ({
    x: ((i % cols) + 0.5) * CELL,
    y: (Math.floor(i / cols) + 0.5) * CELL,
  });
  const nearest = (p: Spot) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < open.length; i++) {
      if (!open[i]) continue;
      const s = at(i);
      const d = (s.x - p.x) ** 2 + (s.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const start = nearest(from);
  const goal = nearest(to);
  // From the goal outward, so every cell knows its next step.
  const next = new Int32Array(open.length).fill(-1);
  next[goal] = goal;
  const queue = [goal];
  for (let q = 0; q < queue.length && next[start] < 0; q++) {
    const i = queue[q];
    const c = i % cols;
    const r = Math.floor(i / cols);
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const c2 = c + dc;
      const r2 = r + dr;
      if (c2 < 0 || r2 < 0 || c2 >= cols || r2 >= rows) continue;
      const j = r2 * cols + c2;
      if (!open[j] || next[j] >= 0) continue;
      next[j] = i;
      queue.push(j);
    }
  }
  if (next[start] < 0) return to;
  // As far along the way as can be walked in a straight line.
  let spot = at(start);
  for (let i = start, k = 0; k < 80; k++) {
    if (straight(m, from, at(i))) spot = at(i);
    if (i === goal) break;
    i = next[i];
  }
  return spot;
}
