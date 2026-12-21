import { SHOOTER_ARENA } from '@/lib/economy/config';
import type { Rect } from '@/lib/minigames/core';

/**
 * Stage 11: the shooter's one map, a Tel Aviv rooftop at sunset (the plan left the map
 * to the user; this is the default until they pick one). Cover, not a maze: a
 * stairwell hut, a row of water heaters (דוודים), AC units, solar panels, two
 * pillars and two low walls near the middle. Point-symmetric around the centre, so
 * no spawn is better than another. The centre stays open for the abilities.
 *
 * The roof grows with the number of players (`shooterArena`): the layout is drawn
 * for 1600×900 and scaled, so more players get more room between the same cover.
 */

export type CoverKind = 'stairs' | 'heaters' | 'ac' | 'pillar' | 'solar' | 'wall';

export interface Cover extends Rect {
  kind: CoverKind;
}

export interface ShooterMap {
  w: number;
  h: number;
  cover: readonly Cover[];
  spawns: ReadonlyArray<{ x: number; y: number }>;
  center: { x: number; y: number };
  /** Spots between cover the bots walk to. */
  waypoints: ReadonlyArray<{ x: number; y: number }>;
}

const BASE = { w: 1600, h: 900 };

const HALF: Cover[] = [
  { kind: 'stairs', x: 170, y: 290, w: 150, h: 130 },
  { kind: 'heaters', x: 500, y: 110, w: 190, h: 56 },
  { kind: 'ac', x: 1070, y: 170, w: 110, h: 64 },
  { kind: 'pillar', x: 690, y: 320, w: 44, h: 44 },
  { kind: 'solar', x: 1240, y: 96, w: 210, h: 36 },
  { kind: 'wall', x: 560, y: 470, w: 30, h: 140 },
];

const SPAWNS = [
  { x: 70, y: 70 },
  { x: 800, y: 56 },
  { x: 1530, y: 70 },
  { x: 1545, y: 450 },
  { x: 1530, y: 830 },
  { x: 800, y: 844 },
  { x: 70, y: 830 },
  { x: 55, y: 450 },
];

const WAYPOINTS = [
  { x: 420, y: 230 },
  { x: 900, y: 230 },
  { x: 1340, y: 300 },
  { x: 1180, y: 670 },
  { x: 700, y: 670 },
  { x: 260, y: 600 },
  { x: 800, y: 450 },
  { x: 470, y: 450 },
  { x: 1130, y: 450 },
];

/** The roof for `n` players: 1600×900 up to 4, bigger by area per player above that. */
export function shooterArena(n: number): { w: number; h: number } {
  const k = Math.min(1.35, Math.max(1, Math.sqrt(Math.max(1, n) / 4)));
  return { w: Math.round(SHOOTER_ARENA.w * k), h: Math.round(SHOOTER_ARENA.h * k) };
}

const cache = new Map<string, ShooterMap>();

/** The map scaled to an arena (cached per size). */
export function shooterMap(arena: { w: number; h: number } = SHOOTER_ARENA): ShooterMap {
  const key = `${arena.w}x${arena.h}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const kx = arena.w / BASE.w;
  const ky = arena.h / BASE.h;
  const pt = (p: { x: number; y: number }) => ({
    x: Math.round(p.x * kx),
    y: Math.round(p.y * ky),
  });
  // Cover grows less than the gaps between it (more room, the same shapes).
  const kc = Math.sqrt(Math.min(kx, ky));
  const half = HALF.map((c) => {
    const cw = Math.round(c.w * kc);
    const chh = Math.round(c.h * kc);
    return {
      ...c,
      x: Math.round((c.x + c.w / 2) * kx - cw / 2),
      y: Math.round((c.y + c.h / 2) * ky - chh / 2),
      w: cw,
      h: chh,
    };
  });
  const mirror = (c: Cover): Cover => ({ ...c, x: arena.w - c.x - c.w, y: arena.h - c.y - c.h });
  const spawns = SPAWNS.map((s) => ({
    // Spawns stay near the edge (the same distance from it).
    x: s.x < BASE.w / 2 - 1 ? s.x : s.x > BASE.w / 2 + 1 ? arena.w - (BASE.w - s.x) : arena.w / 2,
    y: s.y < BASE.h / 2 - 1 ? s.y : s.y > BASE.h / 2 + 1 ? arena.h - (BASE.h - s.y) : arena.h / 2,
  }));
  const map: ShooterMap = {
    w: arena.w,
    h: arena.h,
    cover: [...half, ...half.map(mirror)],
    spawns,
    center: { x: arena.w / 2, y: arena.h / 2 },
    waypoints: WAYPOINTS.map(pt),
  };
  cache.set(key, map);
  return map;
}
