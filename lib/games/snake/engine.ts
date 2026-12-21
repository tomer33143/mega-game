import {
  MINI_RESPAWN_SECONDS,
  SNAKE_ARENA,
  SNAKE_ARENA_SCALE,
  SNAKE_BOOST,
  SNAKE_BOOST_COST,
  SNAKE_FINAL_FOOD_MULT,
  SNAKE_FINAL_SECONDS,
  SNAKE_FOOD_COUNT,
  SNAKE_FOOD_LEN,
  SNAKE_MIN_BOOST_LEN,
  SNAKE_SPEED,
  SNAKE_START_LEN,
  SNAKE_TURN_DEG,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
  BTN_A,
  Grid,
  isAsleepInput,
  liveInput,
  r1,
  RtInput,
  segSegDist2,
  STEP_MS,
  StepRandom,
  turnToward,
  dist2,
} from '@/lib/minigames/core';

/**
 * Stage 11: snake. Pure world step (`stepSnake`) for one fixed tick of 1/30 s.
 *
 * A snake is a list of points, head first, about `SPACING` apart (`pts`, flat x,y).
 * Rules: head into another snake's body, the attacker dies; head into head, both
 * die; own body, nothing; the wall glows and kills. A dead snake turns into food
 * along its path and comes back after 3 s. Boost: ×1.8 while held, the length it
 * costs drops behind as food, not below `SNAKE_MIN_BOOST_LEN`. Turning is capped
 * at 4° a tick. Score: the longest the snake ever was.
 */

export const SPACING = 12;
const TURN = (SNAKE_TURN_DEG * Math.PI) / 180;
const STEP_S = STEP_MS / 1000;

export interface Snake {
  id: string;
  alive: boolean;
  /** Head first, flat x,y. */
  pts: number[];
  dir: number;
  len: number;
  boost: boolean;
  asleep: boolean;
  respawnAt: number | null;
  /** Host time it was born (the asleep check starts here). */
  born: number;
  best: number;
  kills: number;
  deaths: number;
  /** Length lost to boosting, not yet dropped as food. */
  spent: number;
  /** Colour index (seat). */
  seat: number;
}

/** Food: x, y, value, and `d` = dropped by a snake (not counted for the density). */
export interface Food {
  x: number;
  y: number;
  v: number;
  d?: 1;
}

export interface SnakeWorld {
  rs: number;
  /** The arena's size (by the number of players; missing in old backups). */
  arena?: { w: number; h: number };
  /** Host time of the round's end (double food in the last seconds). */
  endsAt: number;
  snakes: Record<string, Snake>;
  food: Food[];
  /** Kills for the TV: who, whom, where (the last few). */
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
}

export const radiusOf = (len: number) =>
  12 + Math.min(10, Math.max(0, len - SNAKE_START_LEN) / 140);
export const scoreOf = (len: number) => Math.round(len / 10);

/** The arena for `n` players: the same area per player as 4 on 1920×1080, within bounds. */
export function snakeArena(n: number): { w: number; h: number } {
  const k = Math.min(
    SNAKE_ARENA_SCALE.max,
    Math.max(SNAKE_ARENA_SCALE.min, Math.sqrt(Math.max(1, n) / 4)),
  );
  return { w: Math.round(SNAKE_ARENA.w * k), h: Math.round(SNAKE_ARENA.h * k) };
}

const arenaOf = (world: SnakeWorld) => world.arena ?? SNAKE_ARENA;
/** Food kept on the arena: the same density on every size. */
export const foodCountOf = (world: SnakeWorld) => {
  const a = arenaOf(world);
  return Math.round((SNAKE_FOOD_COUNT * a.w * a.h) / (SNAKE_ARENA.w * SNAKE_ARENA.h));
};

/** A straight body of `len` behind a head at (x,y) facing `dir`. */
function straightBody(x: number, y: number, dir: number, len: number): number[] {
  const pts: number[] = [];
  for (let d = 0; d <= len; d += SPACING)
    pts.push(r1(x - Math.cos(dir) * d), r1(y - Math.sin(dir) * d));
  return pts;
}

/** Trims a body to `len` units (cutting the last segment where the length runs out). */
export function trimBody(pts: number[], len: number): number[] {
  let acc = 0;
  for (let i = 2; i < pts.length; i += 2) {
    const seg = Math.sqrt(dist2(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]));
    if (acc + seg >= len) {
      const t = seg > 0 ? (len - acc) / seg : 0;
      const out = pts.slice(0, i);
      out.push(
        r1(pts[i - 2] + (pts[i] - pts[i - 2]) * t),
        r1(pts[i - 1] + (pts[i + 1] - pts[i - 1]) * t),
      );
      return out;
    }
    acc += seg;
  }
  return pts;
}

export function bodyLength(pts: number[]): number {
  let acc = 0;
  for (let i = 2; i < pts.length; i += 2)
    acc += Math.sqrt(dist2(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]));
  return acc;
}

/** Where a new snake may start: far from the others (best of a few tries). */
function freeSpot(world: SnakeWorld, rand: StepRandom): { x: number; y: number; dir: number } {
  const { w: W, h: H } = arenaOf(world);
  let best = { x: W / 2, y: H / 2, dir: 0 };
  let bestD = -1;
  for (let k = 0; k < 14; k++) {
    const x = rand.range(220, W - 220);
    const y = rand.range(200, H - 200);
    let d = Infinity;
    for (const s of Object.values(world.snakes)) {
      if (!s.alive) continue;
      for (let i = 0; i < s.pts.length; i += 6)
        d = Math.min(d, dist2(x, y, s.pts[i], s.pts[i + 1]));
    }
    if (d > bestD) {
      bestD = d;
      // Facing the centre, a little to the side.
      const dir = Math.atan2(H / 2 - y, W / 2 - x) + rand.range(-0.6, 0.6);
      best = { x, y, dir };
    }
    if (d > 400 * 400) break;
  }
  return best;
}

export function spawnSnake(
  world: SnakeWorld,
  id: string,
  seat: number,
  at: number,
  rand: StepRandom,
  prev?: Snake,
): Snake {
  const { x, y, dir } = freeSpot(world, rand);
  return {
    id,
    alive: true,
    pts: straightBody(x, y, dir, SNAKE_START_LEN),
    dir,
    len: SNAKE_START_LEN,
    boost: false,
    asleep: false,
    respawnAt: null,
    born: at,
    best: Math.max(prev?.best ?? 0, SNAKE_START_LEN),
    kills: prev?.kills ?? 0,
    deaths: prev?.deaths ?? 0,
    spent: 0,
    seat,
  };
}

function spawnFood(world: SnakeWorld, rand: StepRandom): Food {
  const { w: W, h: H } = arenaOf(world);
  return {
    x: r1(rand.range(40, W - 40)),
    y: r1(rand.range(40, H - 40)),
    v: rand.r() < 0.12 ? 3 : rand.r() < 0.35 ? 2 : 1,
  };
}

export function newWorld(
  playerIds: string[],
  at: number,
  endsAt: number,
  seed: number,
): SnakeWorld {
  const rand = new StepRandom(seed);
  const world: SnakeWorld = {
    rs: 0,
    arena: snakeArena(playerIds.length),
    endsAt,
    snakes: {},
    food: [],
    events: [],
  };
  playerIds.forEach((id, seat) => {
    world.snakes[id] = spawnSnake(world, id, seat, at, rand);
  });
  for (let i = 0, n = foodCountOf(world); i < n; i++) world.food.push(spawnFood(world, rand));
  world.rs = rand.rs;
  return world;
}

/** A dead snake becomes food along its path (about 60% of its length). */
function dropBody(food: Food[], s: Snake) {
  const units = (s.len * 0.6) / SNAKE_FOOD_LEN;
  const pellets = Math.max(3, Math.min(40, Math.floor(s.pts.length / 4)));
  const each = Math.max(1, Math.round(units / pellets));
  for (let k = 0; k < pellets; k++) {
    const i = Math.min(s.pts.length - 2, Math.floor((k / pellets) * (s.pts.length / 2)) * 2);
    food.push({ x: s.pts[i], y: s.pts[i + 1], v: each, d: 1 });
  }
}

/** One fixed tick of the world at host time `at`. */
export function stepSnake(
  world: SnakeWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  since: number,
): SnakeWorld {
  const rand = new StepRandom(world.rs);
  const { w: AW, h: AH } = arenaOf(world);
  const snakes: Record<string, Snake> = {};
  const food = world.food.slice();
  const events = world.events.filter((e) => at - e.at < 4000);
  const old: Record<string, [number, number]> = {};

  // 1. Steer and move.
  for (const s0 of Object.values(world.snakes)) {
    if (!s0.alive) {
      snakes[s0.id] = s0;
      continue;
    }
    const raw = inputs[s0.id];
    const inp = isBotId(s0.id) ? (raw ?? null) : liveInput(raw, at);
    let dir = s0.dir;
    if (inp && Math.hypot(inp.x, inp.y) > 0.08)
      dir = turnToward(dir, Math.atan2(inp.y, inp.x), TURN);
    const boost = !!inp && (inp.b & BTN_A) !== 0 && s0.len > SNAKE_MIN_BOOST_LEN;
    const sp = SNAKE_SPEED * (boost ? SNAKE_BOOST : 1) * STEP_S;
    const hx = s0.pts[0] + Math.cos(dir) * sp;
    const hy = s0.pts[1] + Math.sin(dir) * sp;
    let len = s0.len;
    let spent = s0.spent;
    if (boost) {
      const cost = SNAKE_BOOST_COST * STEP_S;
      len = Math.max(SNAKE_MIN_BOOST_LEN, len - cost);
      spent += cost;
    }
    let pts: number[];
    if (s0.pts.length >= 4 && dist2(hx, hy, s0.pts[2], s0.pts[3]) < SPACING * SPACING) {
      pts = s0.pts.slice();
      pts[0] = r1(hx);
      pts[1] = r1(hy);
    } else {
      pts = [r1(hx), r1(hy), ...s0.pts];
    }
    pts = trimBody(pts, len);
    // The boost's cost drops behind the tail as food.
    while (spent >= SNAKE_FOOD_LEN) {
      spent -= SNAKE_FOOD_LEN;
      food.push({ x: pts[pts.length - 2], y: pts[pts.length - 1], v: 1, d: 1 });
    }
    old[s0.id] = [s0.pts[0], s0.pts[1]];
    snakes[s0.id] = {
      ...s0,
      pts,
      dir,
      len,
      spent,
      boost,
      asleep: !isBotId(s0.id) && isAsleepInput(raw, at, Math.max(since, s0.born)),
    };
  }

  // 2. Collisions: one grid of every body segment, then each head's swept segment.
  type Seg = { id: string; i: number };
  const grid = new Grid<Seg>(64);
  const alive = Object.values(snakes).filter((s) => s.alive);
  for (const s of alive)
    for (let i = 2; i < s.pts.length; i += 2)
      grid.insertBox(s.pts[i - 2], s.pts[i - 1], s.pts[i], s.pts[i + 1], { id: s.id, i });
  const dead = new Map<string, string | null>();
  for (const s of alive) {
    const [ox, oy] = old[s.id];
    const hx = s.pts[0];
    const hy = s.pts[1];
    const r = radiusOf(s.len);
    // The wall.
    if (hx < r || hy < r || hx > AW - r || hy > AH - r) {
      dead.set(s.id, null);
      continue;
    }
    // Head into head: both.
    for (const o of alive) {
      if (o.id === s.id) continue;
      const ro = radiusOf(o.len);
      if (dist2(hx, hy, o.pts[0], o.pts[1]) < (r + ro) * (r + ro) * 0.8) {
        dead.set(s.id, null);
        dead.set(o.id, null);
      }
    }
    if (dead.has(s.id)) continue;
    // Head into a body: the attacker dies (segment checks, so a fast head never jumps over).
    const near = grid.query(
      Math.min(ox, hx) - 40,
      Math.min(oy, hy) - 40,
      Math.max(ox, hx) + 40,
      Math.max(oy, hy) + 40,
    );
    for (const g of near) {
      if (g.id === s.id) continue;
      const o = snakes[g.id];
      const rr = r * 0.85 + radiusOf(o.len) * 0.85;
      const d2 = segSegDist2(
        ox,
        oy,
        hx,
        hy,
        o.pts[g.i - 2],
        o.pts[g.i - 1],
        o.pts[g.i],
        o.pts[g.i + 1],
      );
      if (d2 < rr * rr) {
        dead.set(s.id, o.id);
        break;
      }
    }
  }
  for (const [id, killer] of dead) {
    const s = snakes[id];
    dropBody(food, s);
    snakes[id] = {
      ...s,
      alive: false,
      boost: false,
      respawnAt: at + MINI_RESPAWN_SECONDS * 1000,
      deaths: s.deaths + 1,
    };
    if (killer && snakes[killer] && !dead.has(killer))
      snakes[killer] = { ...snakes[killer], kills: snakes[killer].kills + 1 };
    events.push({ at, killer, victim: id, x: s.pts[0], y: s.pts[1] });
  }

  // 3. Eating.
  const mult = world.endsAt - at <= SNAKE_FINAL_SECONDS * 1000 ? SNAKE_FINAL_FOOD_MULT : 1;
  for (const s of Object.values(snakes)) {
    if (!s.alive) continue;
    const reach = radiusOf(s.len) + 9;
    const r2 = reach * reach;
    let gained = 0;
    for (let i = food.length - 1; i >= 0; i--) {
      const f = food[i];
      if (dist2(s.pts[0], s.pts[1], f.x, f.y) < r2) {
        gained += f.v;
        food[i] = food[food.length - 1];
        food.pop();
      }
    }
    if (gained) {
      const len = s.len + gained * SNAKE_FOOD_LEN * mult;
      snakes[s.id] = { ...s, len, best: Math.max(s.best, len) };
    }
  }

  // 4. Food keeps its density (two new pellets a tick at most).
  let natural = 0;
  for (const f of food) if (!f.d) natural++;
  const target = foodCountOf(world);
  for (let k = 0; k < 2 && natural < target; k++, natural++) food.push(spawnFood(world, rand));
  // Dropped food fades out of the count once there is a lot of it.
  if (food.length > target * 3) food.splice(0, food.length - target * 3);

  const out: SnakeWorld = {
    rs: rand.rs,
    arena: world.arena,
    endsAt: world.endsAt,
    snakes,
    food,
    events,
  };
  // 5. Back in the game.
  for (const s of Object.values(snakes))
    if (!s.alive && s.respawnAt !== null && s.respawnAt <= at)
      out.snakes[s.id] = spawnSnake(out, s.id, s.seat, at, rand, s);
  out.rs = rand.rs;
  return out;
}

/** Ends the round: nothing moves any more. */
export const finalScores = (world: SnakeWorld): Record<string, number> =>
  Object.fromEntries(Object.values(world.snakes).map((s) => [s.id, scoreOf(s.best)]));
