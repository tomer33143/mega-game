import {
  HEX_ACCEL_S,
  HEX_AIR_S,
  HEX_BRINK,
  HEX_COUNTDOWN_SECONDS,
  HEX_CRACK_TICKS,
  HEX_CREDIT_SECONDS,
  HEX_EDGE,
  HEX_JUMP,
  HEX_LAND,
  HEX_LATE_TICKS,
  HEX_LAYERS,
  HEX_PUSH,
  HEX_PUSH_POINTS,
  HEX_ROUNDS,
  HEX_RUSH,
  HEX_SPEED,
  HEX_TABLE_SECONDS,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
  isAsleepInput,
  liveInput,
  RtInput,
  STEP_MS,
  StepRandom,
  wrapAngle,
} from '@/lib/minigames/core';
import type { BrawlMoment, HexShape, MiniHit } from '@/lib/protocol/minigames';
import { HEX_SHAPES, HexFloor, hexFloor, ringsFor, tileAt } from './tiles';

/**
 * Stage 22, "הרצפה בורחת": the world, one fixed tick at a time (`stepHex`).
 *
 * A floor of six-sided tiles, three layers each. A foot on a tile cracks its top layer,
 * which breaks a moment later whether or not anybody still stands there; after the third
 * layer there is a hole, and whoever is over it is out of the round. The last one standing
 * wins it. A jump clears one tile, a light push slides somebody a step.
 *
 * Kind to the thumbs: a foot near the edge of a tile still stands, a jump a moment too late
 * or too early still counts, and walking never leaves the floor's rim (a push or a jump may).
 * Every duration is a count of ticks, so the same inputs always make the same round.
 */

export const BODY_R = 0.85;
const DT = 1 / MINI_TICK_HZ;
const SLIDE_KEEP = 1 - DT / HEX_PUSH.slideS;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface HexPlayer {
  id: string;
  seat: number;
  inRound: boolean;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The slide of a push, on top of the walk. */
  kx: number;
  ky: number;
  dir: number;
  /** Ticks left in the air (0: on the floor), and until the next jump and push. */
  air: number;
  jumpCool: number;
  pushCool: number;
  /** Ticks into a push. */
  push: number;
  /** Ticks over a hole with nothing under the feet. */
  late: number;
  wobble: boolean;
  wantJump: number;
  wantPush: number;
  fDone: number;
  uDone: number;
  lastPushBy: string | null;
  lastPushAgo: number;
  outAt: number | null;
  place: number | null;
  kos: number;
  gained: number;
  points: number;
  totalKos: number;
  wins: number;
  jumps: number;
  asleep: boolean;
}

export interface HexWorld {
  rs: number;
  round: number;
  rounds: number;
  finished: number;
  moment: BrawlMoment;
  momentUntil: number;
  tick: number;
  shape: HexShape;
  rings: number;
  layers: number[];
  crack: number[];
  players: Record<string, HexPlayer>;
  hits: MiniHit[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
}

export const floorOf = (w: Pick<HexWorld, 'shape' | 'rings'>): HexFloor =>
  hexFloor(w.shape, w.rings);

/** Height of a jump with `left` ticks to go. */
export function jumpHeight(left: number): number {
  if (left <= 0) return 0;
  const p = left / HEX_JUMP.ticks;
  return 4 * HEX_JUMP.height * p * (1 - p);
}

const newcomer = (id: string, seat: number): HexPlayer => ({
  id,
  seat,
  inRound: true,
  alive: true,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  kx: 0,
  ky: 0,
  dir: 0,
  air: 0,
  jumpCool: 0,
  pushCool: 0,
  push: 0,
  late: 0,
  wobble: false,
  wantJump: 0,
  wantPush: 0,
  fDone: 0,
  uDone: 0,
  lastPushBy: null,
  lastPushAgo: 0,
  outAt: null,
  place: null,
  kos: 0,
  gained: 0,
  points: 0,
  totalKos: 0,
  wins: 0,
  jumps: 0,
  asleep: false,
});

/** A fresh floor, and everyone on a tile of their own round it, facing the middle. */
function setUp(
  players: Record<string, HexPlayer>,
  round: number,
  rand: StepRandom,
  who: (p: HexPlayer) => boolean,
): Pick<HexWorld, 'players' | 'layers' | 'crack' | 'shape' | 'rings'> {
  const all = Object.values(players);
  let ids = all.filter(who).map((p) => p.id);
  if (ids.length < 2) ids = all.map((p) => p.id);
  const shape = HEX_SHAPES[(round - 1) % HEX_SHAPES.length];
  const rings = ringsFor(ids.length);
  const floor = hexFloor(shape, rings);
  const turn = rand.range(0, Math.PI * 2);
  const taken = new Set<number>();
  const out: Record<string, HexPlayer> = {};
  for (const p of all) {
    const i = ids.indexOf(p.id);
    let at = { x: 0, y: 0 };
    if (i >= 0) {
      const a = turn + (i * Math.PI * 2) / ids.length;
      const R = rings * 2.35;
      const want = { x: Math.cos(a) * R, y: Math.sin(a) * R };
      const best = floor.tiles
        .map((t, k) => ({ k, d: Math.hypot(t.x - want.x, t.y - want.y) }))
        .filter(({ k }) => !taken.has(k))
        .sort((x, y) => x.d - y.d)[0].k;
      taken.add(best);
      at = floor.tiles[best];
    }
    out[p.id] = {
      ...newcomer(p.id, p.seat),
      fDone: p.fDone,
      uDone: p.uDone,
      points: p.points,
      totalKos: p.totalKos,
      wins: p.wins,
      jumps: p.jumps,
      asleep: p.asleep,
      inRound: i >= 0,
      alive: i >= 0,
      x: r3(at.x),
      y: r3(at.y),
      dir: r3(Math.atan2(-at.y, -at.x)),
    };
  }
  return {
    players: out,
    shape,
    rings,
    layers: floor.tiles.map(() => HEX_LAYERS),
    crack: floor.tiles.map(() => 0),
  };
}

export function newHexWorld(
  ids: string[],
  at: number,
  seed: number,
  rounds: number = HEX_ROUNDS,
): HexWorld {
  const rand = new StepRandom(seed);
  const players = Object.fromEntries(ids.map((id, seat) => [id, newcomer(id, seat)]));
  const set = setUp(players, 1, rand, () => true);
  return {
    rs: rand.rs,
    round: 1,
    rounds,
    finished: 0,
    moment: 'countdown',
    momentUntil: at,
    tick: 0,
    ...set,
    hits: [],
    events: [],
  };
}

export const startHexWorld = (w: HexWorld, at: number): HexWorld => ({
  ...w,
  moment: 'fight',
  momentUntil: at,
  tick: 0,
});

/** The tile that carries somebody at (x, y): the one below, or one just beside the foot. */
export function footing(
  floor: HexFloor,
  layers: ReadonlyArray<number>,
  x: number,
  y: number,
  edge = HEX_EDGE,
): number {
  const under = tileAt(floor, x, y);
  if (under >= 0 && layers[under] > 0) return under;
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const t = tileAt(floor, x + Math.cos(a) * edge, y + Math.sin(a) * edge);
    if (t >= 0 && layers[t] > 0) return t;
  }
  return -1;
}

/**
 * The next step of somebody walking at (vx, vy): on a floor that goes on it is just that;
 * beside a hole it bends along the edge; straight into one it slows, a moment to turn back.
 */
export function carefully(
  floor: HexFloor,
  layers: ReadonlyArray<number>,
  p: { x: number; y: number; vx: number; vy: number },
): { vx: number; vy: number } {
  const v = Math.hypot(p.vx, p.vy);
  if (v < 0.5) return p;
  const a = Math.atan2(p.vy, p.vx);
  const holds = (b: number) =>
    footing(
      floor,
      layers,
      p.x + Math.cos(b) * HEX_BRINK.look,
      p.y + Math.sin(b) * HEX_BRINK.look,
      0.3,
    ) >= 0;
  if (holds(a)) return p;
  for (let deg = 10; deg <= HEX_BRINK.turn; deg += 10)
    for (const side of [1, -1]) {
      const b = a + (side * deg * Math.PI) / 180;
      if (holds(b)) return { vx: Math.cos(b) * v, vy: Math.sin(b) * v };
    }
  return { vx: p.vx * HEX_BRINK.slow, vy: p.vy * HEX_BRINK.slow };
}

/** Whom a push would reach: the nearest in front, feet on the floor. */
export function pushTarget(
  p: Pick<HexPlayer, 'id' | 'x' | 'y' | 'dir'>,
  others: ReadonlyArray<{ id: string; x: number; y: number; alive: boolean; air?: number }>,
): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const o of others) {
    if (o.id === p.id || !o.alive || (o.air ?? 0) > 0) continue;
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d > HEX_PUSH.reach) continue;
    const off = Math.abs(wrapAngle(Math.atan2(o.y - p.y, o.x - p.x) - p.dir));
    if (d > BODY_R * 2.2 && off > (HEX_PUSH.deg * Math.PI) / 180) continue;
    if (d + off < bestAt) {
      bestAt = d + off;
      best = o.id;
    }
  }
  return best;
}

const toward = (p: { x: number; y: number }, to: { x: number; y: number }, by: number) => {
  const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
  p.x += ((to.x - p.x) / d) * by;
  p.y += ((to.y - p.y) / d) * by;
};

export function stepHex(
  world: HexWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  since: number,
): HexWorld {
  if (world.moment === 'done') return world;
  const players: Record<string, HexPlayer> = {};
  for (const [id, p] of Object.entries(world.players)) players[id] = { ...p };
  const all = Object.values(players);
  const read = (p: HexPlayer): RtInput | null => {
    const raw = inputs[p.id];
    p.asleep = !isBotId(p.id) && isAsleepInput(raw, at, since);
    return isBotId(p.id) ? (raw ?? null) : liveInput(raw, at);
  };
  const w: HexWorld = {
    ...world,
    players,
    hits: world.hits.filter((h) => at - h.at < 1200),
    events: world.events.filter((e) => at - e.at < 4000),
  };

  if (world.moment !== 'fight') {
    for (const p of all) {
      const inp = read(p);
      p.fDone = Math.max(p.fDone, inp?.f ?? 0);
      p.uDone = Math.max(p.uDone, inp?.u ?? 0);
      // On the mark: they may already look where they will run.
      if (world.moment === 'countdown' && p.alive && inp && Math.hypot(inp.x, inp.y) > 0.2)
        p.dir = r3(Math.atan2(inp.y, inp.x));
    }
    if (at < world.momentUntil) return w;
    if (world.moment === 'countdown') return { ...w, moment: 'fight', momentUntil: at, tick: 0 };
    if (world.round >= world.rounds) return { ...w, moment: 'done', momentUntil: at };
    const rand = new StepRandom(world.rs);
    const set = setUp(players, world.round + 1, rand, (p) => !p.asleep);
    return {
      ...w,
      ...set,
      rs: rand.rs,
      round: world.round + 1,
      moment: 'countdown',
      momentUntil: at + HEX_COUNTDOWN_SECONDS * 1000,
      tick: 0,
      hits: [],
      events: [],
    };
  }

  w.tick = world.tick + 1;
  const layers = [...world.layers];
  const crack = [...world.crack];
  w.layers = layers;
  w.crack = crack;
  const floor = floorOf(world);
  const up = all.filter((p) => p.alive);
  const pushed: Array<{ by: HexPlayer; to: HexPlayer }> = [];

  // 1. Buttons and moves.
  for (const p of all) {
    const inp = read(p);
    if (!p.alive) {
      p.fDone = Math.max(p.fDone, inp?.f ?? 0);
      p.uDone = Math.max(p.uDone, inp?.u ?? 0);
      continue;
    }
    p.lastPushAgo += 1;
    p.jumpCool = Math.max(0, p.jumpCool - 1);
    p.pushCool = Math.max(0, p.pushCool - 1);
    if (p.push > 0) p.push = p.push >= HEX_PUSH.ticks ? 0 : p.push + 1;
    p.wantJump = Math.max(0, p.wantJump - 1);
    p.wantPush = Math.max(0, p.wantPush - 1);
    if ((inp?.f ?? p.fDone) > p.fDone) {
      p.fDone = inp!.f!;
      p.wantJump = HEX_JUMP.bufferTicks;
    }
    if ((inp?.u ?? p.uDone) > p.uDone) {
      p.uDone = inp!.u!;
      p.wantPush = HEX_JUMP.bufferTicks;
    }
    const mag = inp ? Math.min(1, Math.hypot(inp.x, inp.y)) : 0;
    const going = mag > 0.08;
    if (going) p.dir = r3(Math.atan2(inp!.y, inp!.x));

    if (p.wantJump && p.air === 0 && p.jumpCool === 0) {
      p.wantJump = 0;
      p.air = HEX_JUMP.ticks;
      p.jumps += 1;
      p.late = 0;
      // Off at full speed toward the stick: a jump always clears a tile.
      const v = going ? HEX_SPEED * HEX_JUMP.speed : 0;
      p.vx = Math.cos(p.dir) * v;
      p.vy = Math.sin(p.dir) * v;
    }
    if (p.wantPush && p.pushCool === 0 && p.air === 0) {
      p.wantPush = 0;
      p.push = 1;
      p.pushCool = HEX_PUSH.cooldown;
      const to = pushTarget(p, up);
      if (to) {
        const t = players[to];
        p.dir = r3(Math.atan2(t.y - p.y, t.x - p.x));
        pushed.push({ by: p, to: t });
      }
    }
    const top = p.air > 0 ? HEX_SPEED * HEX_JUMP.speed : HEX_SPEED;
    const tx = going ? Math.cos(p.dir) * mag * top : p.air > 0 ? p.vx : 0;
    const ty = going ? Math.sin(p.dir) * mag * top : p.air > 0 ? p.vy : 0;
    const dx = tx - p.vx;
    const dy = ty - p.vy;
    const d = Math.hypot(dx, dy);
    // In the air a jump can be bent a little, not turned round.
    const max = (HEX_SPEED / (p.air > 0 ? HEX_AIR_S : HEX_ACCEL_S)) * DT;
    const k = d <= max ? 1 : max / d;
    p.vx += dx * k;
    p.vy += dy * k;
  }
  // Pushes of one tick land together (two can push each other).
  for (const { by, to } of pushed) {
    const a = Math.atan2(to.y - by.y, to.x - by.x);
    to.kx = Math.cos(a) * HEX_PUSH.speed;
    to.ky = Math.sin(a) * HEX_PUSH.speed;
    to.lastPushBy = by.id;
    to.lastPushAgo = 0;
    w.hits.push({
      at,
      by: by.id,
      to: to.id,
      x: r3((by.x + to.x) / 2),
      y: r3((by.y + to.y) / 2),
      power: 1,
    });
  }

  const whole = floor.tiles.map(() => 1);
  for (const p of up) {
    const slid = Math.hypot(p.kx, p.ky) > 1.5;
    const from = { x: p.x, y: p.y };
    const go = p.air === 0 && !slid ? carefully(floor, layers, p) : p;
    p.x += (go.vx + p.kx) * DT;
    p.y += (go.vy + p.ky) * DT;
    p.kx *= SLIDE_KEEP;
    p.ky *= SLIDE_KEEP;
    if (Math.hypot(p.kx, p.ky) < 0.3) {
      p.kx = 0;
      p.ky = 0;
    }
    // Walking stops at the rim of the floor (and slides along it).
    if (p.air === 0 && !slid && footing(floor, whole, from.x, from.y, 0.05) >= 0) {
      let guard = 0;
      while (tileAt(floor, p.x, p.y) < 0 && guard++ < 12) {
        let c = floor.tiles[0];
        let best = Infinity;
        for (const t of floor.tiles) {
          const d = (t.x - p.x) ** 2 + (t.y - p.y) ** 2;
          if (d < best) {
            best = d;
            c = t;
          }
        }
        const d = Math.sqrt(best) || 1;
        p.x += ((c.x - p.x) / d) * 0.06;
        p.y += ((c.y - p.y) / d) * 0.06;
      }
      if (tileAt(floor, p.x, p.y) < 0) Object.assign(p, from);
    }
  }

  // 2. Bodies make room for each other (not for somebody in the air).
  for (let i = 0; i < up.length; i++)
    for (let j = i + 1; j < up.length; j++) {
      const a = up[i];
      const b = up[j];
      if (a.air > 0 || b.air > 0) continue;
      const dx = b.x - a.x || 0.01 * (i + 1);
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= BODY_R * 2) continue;
      // Softly: a third of the way each tick, so a crowd never throws anybody off.
      const over = ((BODY_R * 2 - d) / 2) * 0.35;
      a.x -= (dx / d) * over;
      a.y -= (dy / d) * over;
      b.x += (dx / d) * over;
      b.y += (dy / d) * over;
    }

  // 3. Feet: whatever carries somebody starts to crack.
  const falling: HexPlayer[] = [];
  for (const p of up) {
    if (p.air > 0) {
      p.air -= 1;
      p.wobble = false;
      if (p.air > 0) continue;
      p.jumpCool = HEX_JUMP.cooldown;
      // Landed just short: onto the tile.
      if (footing(floor, layers, p.x, p.y) < 0) {
        const near = footing(floor, layers, p.x, p.y, HEX_LAND);
        if (near >= 0) toward(p, floor.tiles[near], HEX_LAND - HEX_EDGE + 0.1);
      }
    }
    const t = footing(floor, layers, p.x, p.y);
    // Standing half over a hole: the feet find the tile by themselves.
    if (t >= 0 && tileAt(floor, p.x, p.y) !== t && Math.hypot(p.vx, p.vy, p.kx, p.ky) < 1)
      toward(p, floor.tiles[t], 0.08);
    if (t >= 0) {
      p.late = 0;
      p.wobble = layers[t] === 1 || tileAt(floor, p.x, p.y) !== t;
      if (crack[t] === 0) crack[t] = HEX_CRACK_TICKS + 1;
      continue;
    }
    p.wobble = true;
    p.late += 1;
    if (p.late > HEX_LATE_TICKS) falling.push(p);
  }

  // 4. After a while the rim breaks up by itself.
  const t = w.tick / MINI_TICK_HZ;
  if (t >= HEX_RUSH.from) {
    const gone = (t - HEX_RUSH.from) / (HEX_RUSH.max - HEX_RUSH.from);
    const every = Math.max(1, Math.round(HEX_RUSH.every * (1 - gone * 0.85) * MINI_TICK_HZ));
    if (w.tick % every === 0) {
      const rand = new StepRandom(world.rs);
      const whole = floor.tiles
        .map((h, i) => ({ i, ring: h.ring + rand.r() * 1.5 }))
        .filter(({ i }) => layers[i] > 0 && crack[i] === 0)
        .sort((a, b) => b.ring - a.ring);
      for (const { i } of whole.slice(0, 1 + Math.floor(gone * 3))) crack[i] = HEX_CRACK_TICKS + 1;
      w.rs = rand.rs;
    }
  }
  for (let i = 0; i < crack.length; i++) {
    if (crack[i] === 0) continue;
    crack[i] -= 1;
    if (crack[i] === 0) layers[i] = t > HEX_RUSH.max ? 0 : layers[i] - 1;
  }

  // 5. The fallen share their place.
  for (const p of falling) {
    p.alive = false;
    p.outAt = at;
    p.place = up.length - (falling.length - 1) / 2;
    const by =
      p.lastPushBy && p.lastPushAgo <= HEX_CREDIT_SECONDS * MINI_TICK_HZ && players[p.lastPushBy]
        ? p.lastPushBy
        : null;
    if (by) {
      players[by].kos += 1;
      players[by].totalKos += 1;
    }
    w.events.push({ at, killer: by, victim: p.id, x: r3(p.x), y: r3(p.y) });
  }
  for (const p of up) for (const k of ['x', 'y', 'vx', 'vy', 'kx', 'ky'] as const) p[k] = r3(p[k]);

  const standing = up.filter((p) => p.alive);
  if (standing.length <= 1) {
    const inRound = all.filter((p) => p.inRound);
    for (const p of standing) p.place = 1;
    for (const p of inRound) {
      p.gained = hexPoints(inRound.length, p.place ?? inRound.length, p.kos);
      p.points += p.gained;
      if (p.place === 1) p.wins += 1;
    }
    w.finished = world.finished + 1;
    w.moment = 'table';
    w.momentUntil = at + HEX_TABLE_SECONDS * 1000;
  }
  return w;
}

/** Points of a round: how many you outlasted, and everybody who fell from your push. */
export const hexPoints = (players: number, place: number, kos: number) =>
  players - place + HEX_PUSH_POINTS * kos;

export const readyAt = (ticks: number, at: number) =>
  ticks > 0 ? Math.round(at + ticks * STEP_MS) : 0;
