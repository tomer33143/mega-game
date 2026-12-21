import { SHOOTER_ARENA } from '@/lib/economy/config';
import type { Rect } from '@/lib/minigames/core';

/**
 * Stage 11: the shooter's one map, a Tel Aviv rooftop at sunset (the plan left the map
 * to the user; this is the default until they pick one). Cover, not a maze: a
 * stairwell hut, a row of water heaters (דוודים), AC units, solar panels, two
 * pillars and two low walls near the middle. Point-symmetric around the centre, so
 * no spawn is better than another. The centre stays open for the abilities.
 */

export type CoverKind = 'stairs' | 'heaters' | 'ac' | 'pillar' | 'solar' | 'wall';

export interface Cover extends Rect {
  kind: CoverKind;
}

const { w: W, h: H } = SHOOTER_ARENA;

const HALF: Cover[] = [
  { kind: 'stairs', x: 170, y: 290, w: 150, h: 130 },
  { kind: 'heaters', x: 500, y: 110, w: 190, h: 56 },
  { kind: 'ac', x: 1070, y: 170, w: 110, h: 64 },
  { kind: 'pillar', x: 690, y: 320, w: 44, h: 44 },
  { kind: 'solar', x: 1240, y: 96, w: 210, h: 36 },
  { kind: 'wall', x: 560, y: 470, w: 30, h: 140 },
];

/** The same cover turned 180° around the centre. */
const mirror = (c: Cover): Cover => ({ ...c, x: W - c.x - c.w, y: H - c.y - c.h });

export const COVER: readonly Cover[] = [...HALF, ...HALF.map(mirror)];

export const SPAWNS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 70, y: 70 },
  { x: 800, y: 56 },
  { x: 1530, y: 70 },
  { x: 1545, y: 450 },
  { x: 1530, y: 830 },
  { x: 800, y: 844 },
  { x: 70, y: 830 },
  { x: 55, y: 450 },
];

export const CENTER = { x: W / 2, y: H / 2 };

/** Spots between cover the bots walk to. */
export const WAYPOINTS: ReadonlyArray<{ x: number; y: number }> = [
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
