import { RACE_VERGE } from '@/lib/economy/config';
import { TRACKS, type TrackDef } from './tracks';

/**
 * Stage 17: everything a track is, out of its line and width. One place, computed once per
 * track and kept: the engine, the bots, the TV and the tests all read the same shape.
 */

export interface P {
  x: number;
  y: number;
}
export interface Bolt extends P {
  /** Distance along the lap. */
  s: number;
  lat: number;
}
export interface Track {
  def: TrackDef;
  /** Points every `step` along the closed line, with the direction there. */
  pts: P[];
  tan: P[];
  step: number;
  length: number;
  /** The walls: how far from the middle, at every point, on the left and on the right... */
  wall: { left: number[]; right: number[] };
  /** ...and the same as closed lines to draw. */
  fences: P[][];
  bolts: Bolt[];
  /** The bots' line: sideways offset from the middle at every point, and how it bends. */
  lane: number[];
  bend: number[];
  /** The world around it: cars never leave it. */
  box: { x: number; y: number; w: number; h: number };
}

/**
 * How far along the line (points, each way) a car is looked for around its last place, and
 * so the most it could ever gain in one move. Whatever is nearer to a farther stretch than
 * this is behind a wall.
 */
const WINDOW = 16;
/** Inside a hairpin the wall ends where cutting over the grass would skip more than this. */
const FOLD = 8;
/** Grass around the line, from its middle. */
const MARGIN = 4.2;

/** A closed, centripetal Catmull-Rom curve through the points (no loops at tight corners). */
function curve(ps: Array<[number, number]>, per = 24): P[] {
  const out: P[] = [];
  const n = ps.length;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2, 3].map((k) => ps[(i + k - 1 + n) % n]);
    const t = [0];
    for (let k = 1; k < 4; k++)
      t.push(t[k - 1] + Math.sqrt(Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1])));
    const mix = (a: number[], b: number[], ta: number, tb: number, u: number) => [
      (a[0] * (tb - u) + b[0] * (u - ta)) / (tb - ta),
      (a[1] * (tb - u) + b[1] * (u - ta)) / (tb - ta),
    ];
    for (let j = 0; j < per; j++) {
      const u = t[1] + ((t[2] - t[1]) * j) / per;
      const a1 = mix(p[0], p[1], t[0], t[1], u);
      const a2 = mix(p[1], p[2], t[1], t[2], u);
      const a3 = mix(p[2], p[3], t[2], t[3], u);
      const b1 = mix(a1, a2, t[0], t[2], u);
      const b2 = mix(a2, a3, t[1], t[3], u);
      const c = mix(b1, b2, t[1], t[2], u);
      out.push({ x: c[0], y: c[1] });
    }
  }
  return out;
}

/** The same closed line with points at equal distances. */
function even(line: P[], want: number): { pts: P[]; step: number; length: number } {
  const n = line.length;
  const at = [0];
  for (let i = 0; i < n; i++) {
    const b = line[(i + 1) % n];
    at.push(at[i] + Math.hypot(b.x - line[i].x, b.y - line[i].y));
  }
  const length = at[n];
  const count = Math.round(length / want);
  const step = length / count;
  const pts: P[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = i * step;
    while (at[j + 1] < s) j++;
    const f = (s - at[j]) / (at[j + 1] - at[j] || 1);
    const a = line[j];
    const b = line[(j + 1) % n];
    pts.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return { pts, step, length };
}

export function buildTrack(def: TrackDef): Track {
  const { pts, step, length } = even(curve(def.centerline), 0.4);
  const n = pts.length;
  const tan = pts.map((_, i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  });
  const half = def.width / 2;
  // The walls: a strip of grass away, or half way to another stretch where one is close. So
  // no way leads from one stretch to another, and a lap is simply the way driven.
  const nearest = (x: number, y: number) => {
    let i = 0;
    let bd = Infinity;
    pts.forEach((p, j) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) [bd, i] = [d, j];
    });
    return { i, d: Math.sqrt(bd) };
  };
  const beside = (i: number, lat: number) => ({
    x: pts[i].x - tan[i].y * lat,
    y: pts[i].y + tan[i].x * lat,
  });
  const wallOn = (side: number) => {
    const free = pts.map((_, i) => {
      let lat = half + 0.1;
      for (; lat < half + RACE_VERGE; lat += 0.05) {
        const p = beside(i, side * (lat + 0.05));
        const away = Math.abs(nearest(p.x, p.y).i - i);
        if (Math.min(away, n - away) > FOLD) break;
      }
      return lat;
    });
    // Smooth, and never farther out than what is free.
    const low = free.map((_, i) => {
      let m = Infinity;
      for (let k = -4; k <= 4; k++) m = Math.min(m, free[(i + k + n) % n]);
      return m;
    });
    return low.map((_, i) => {
      let sum = 0;
      for (let k = -4; k <= 4; k++) sum += low[(i + k + n) % n];
      return sum / 9;
    });
  };
  const wall = { left: wallOn(-1), right: wallOn(1) };
  // Inside a tight bend the line folds over itself: those points are not on the wall.
  const fences = [wall.left, wall.right].map((far, k) => {
    let line = far.flatMap((lat, i) => {
      const p = beside(i, k ? lat : -lat);
      return nearest(p.x, p.y).d > lat - 0.12 ? [p] : [];
    });
    // Round off the little kinks where points were left out.
    for (let r = 0; r < 3; r++)
      line = line.map((p, i) => {
        const a = line[(i - 1 + line.length) % line.length];
        const b = line[(i + 1) % line.length];
        return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
      });
    return line;
  });
  const lane = racingLine(pts, tan, def.width / 2 - 0.75);
  const drive = pts.map((p, i) => ({ x: p.x - tan[i].y * lane[i], y: p.y + tan[i].x * lane[i] }));
  const span = 4;
  const bend = drive.map((p, i) => {
    const a = drive[(i - span + n) % n];
    const b = drive[(i + span) % n];
    const turn = Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x);
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / (span * step);
  });
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs) - MARGIN;
  const y = Math.min(...ys) - MARGIN;
  const bolts = def.boltAt.map((b): Bolt => {
    const i = Math.round(b.at * n) % n;
    const lat = (b.offset * def.width) / 2;
    return {
      x: pts[i].x - tan[i].y * lat,
      y: pts[i].y + tan[i].x * lat,
      s: i * step,
      lat,
    };
  });
  return {
    def,
    pts,
    tan,
    step,
    length,
    wall,
    fences,
    bolts,
    lane,
    bend,
    box: { x, y, w: Math.max(...xs) + MARGIN - x, h: Math.max(...ys) + MARGIN - y },
  };
}

/** The line that bends the least inside the road: wide in, tight, wide out. */
function racingLine(pts: P[], tan: P[], room: number): number[] {
  const n = pts.length;
  let lane = new Array<number>(n).fill(0);
  const reach = 5;
  for (let round = 0; round < 160; round++) {
    const at = (i: number) => {
      const k = (i + n) % n;
      return { x: pts[k].x - tan[k].y * lane[k], y: pts[k].y + tan[k].x * lane[k] };
    };
    lane = lane.map((v, i) => {
      const a = at(i - reach);
      const b = at(i + reach);
      // Where the straight line between the neighbours passes, sideways from the middle.
      const mx = (a.x + b.x) / 2 - pts[i].x;
      const my = (a.y + b.y) / 2 - pts[i].y;
      const want = -mx * tan[i].y + my * tan[i].x;
      return Math.max(-room, Math.min(room, v + (want - v) * 0.6));
    });
  }
  // Take the wiggles out, and leave some road on the inside for a mistake.
  const soft = 6;
  return lane.map((_, i) => {
    let sum = 0;
    for (let k = -soft; k <= soft; k++) sum += lane[(i + k + n) % n];
    return (sum / (2 * soft + 1)) * 0.85;
  });
}

const CACHE = new Map<string, Track>();
export function getTrack(id: string): Track {
  let t = CACHE.get(id);
  if (!t) {
    t = buildTrack(TRACKS.find((d) => d.id === id) ?? TRACKS[0]);
    CACHE.set(id, t);
  }
  return t;
}

/**
 * Where a point is on the track: the nearest point of the line (`near`: only around this
 * index, so a car next to another stretch of road is always on its own), the distance along
 * the lap and the offset to the right of the way.
 */
export function locate(
  t: Track,
  x: number,
  y: number,
  near?: number,
): { i: number; s: number; lat: number; dist: number } {
  const n = t.pts.length;
  const search = (from: number, count: number) => {
    let best = 0;
    let bd = Infinity;
    for (let k = 0; k < count; k++) {
      const i = (from + k + n) % n;
      const dx = t.pts[i].x - x;
      const dy = t.pts[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return { best, d: Math.sqrt(bd) };
  };
  const hit = near === undefined ? search(0, n) : search(near - WINDOW, 2 * WINDOW + 1);
  const p = t.pts[hit.best];
  const g = t.tan[hit.best];
  const dx = x - p.x;
  const dy = y - p.y;
  const s = hit.best * t.step + dx * g.x + dy * g.y;
  return {
    i: hit.best,
    s: ((s % t.length) + t.length) % t.length,
    lat: -dx * g.y + dy * g.x,
    dist: hit.d,
  };
}

/** The nearest road of any stretch: is this point on the asphalt? */
export function onRoad(t: Track, x: number, y: number, slack = 0): boolean {
  const r = t.def.width / 2 + slack;
  return t.pts.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 <= r * r);
}

/** A point `s` along the lap, `lat` to the right of the middle. */
export function pointAt(t: Track, s: number, lat = 0): P & { dir: number } {
  const n = t.pts.length;
  const i = ((Math.round(s / t.step) % n) + n) % n;
  return {
    x: t.pts[i].x - t.tan[i].y * lat,
    y: t.pts[i].y + t.tan[i].x * lat,
    dir: Math.atan2(t.tan[i].y, t.tan[i].x),
  };
}

/** Everything wrong with a track, in words (empty: fine to race on). */
export function validateTrack(def: TrackDef): string[] {
  const out: string[] = [];
  const n0 = def.centerline.length;
  if (n0 < 12 || n0 > 30) out.push(`${n0} points`);
  const t = buildTrack(def);
  const w = t.box.w - 2 * MARGIN;
  const h = t.box.h - 2 * MARGIN;
  if (w / h < 1.2 || w / h > 2.2) out.push(`shape ${(w / h).toFixed(2)}`);
  if (t.length < 80 || t.length > 170) out.push(`length ${t.length.toFixed(0)}`);
  // Stretches that are not neighbours keep a strip of grass between them (so no crossing).
  const n = t.pts.length;
  const apart = Math.ceil((def.width * 2.2) / t.step);
  let close = Infinity;
  let where = '';
  for (let i = 0; i < n; i++)
    for (let j = i + apart; j < n; j++) {
      if (n - (j - i) < apart) continue;
      const d = Math.hypot(t.pts[i].x - t.pts[j].x, t.pts[i].y - t.pts[j].y);
      if (d < close) {
        close = d;
        where = `${t.pts[i].x.toFixed(0)},${t.pts[i].y.toFixed(0)}`;
      }
    }
  if (close < def.width + 0.5) out.push(`roads ${close.toFixed(2)} apart at ${where}`);
  // The grid needs a nearly straight road before the line.
  const dir = (i: number) => Math.atan2(t.tan[(i + n) % n].y, t.tan[(i + n) % n].x);
  const back = Math.round(9 / t.step);
  const turn = Math.abs(Math.sin(dir(0) - dir(-back)));
  if (turn > 0.45) out.push(`the grid bends (${turn.toFixed(2)})`);
  if (def.boltAt.length < 3) out.push('fewer than 3 bolts');
  for (const b of def.boltAt)
    if (b.at < 0 || b.at >= 1 || Math.abs(b.offset) > 1)
      out.push(`bolt at ${b.at} is off the road`);
  return out;
}
