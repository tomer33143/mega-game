import {
  SHOOTER_ABILITY_EVERY_S,
  SHOOTER_AIM_BEHIND,
  SHOOTER_AIM_LEAD,
  SHOOTER_AIM_RANGE,
  SHOOTER_AIM_SNAP_DEG,
  SHOOTER_ARENA,
  SHOOTER_BOMB,
  SHOOTER_BOMB_SECONDS,
  SHOOTER_BULLET_SPEED,
  SHOOTER_FIRE_GAP_MS,
  SHOOTER_HIT_PAD,
  SHOOTER_HP,
  SHOOTER_IMMUNE_MS,
  SHOOTER_MAGAZINE,
  SHOOTER_MISSILE,
  SHOOTER_REFILL_MS,
  SHOOTER_RELOAD_MS,
  SHOOTER_RESPAWN_SECONDS,
  SHOOTER_REST_MS,
  SHOOTER_RICOCHET_SECONDS,
  SHOOTER_SPEED,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
  BTN_A,
  circleRect,
  dist2,
  isAsleepInput,
  liveInput,
  pointSegDist2,
  r1,
  RtInput,
  STEP_MS,
  StepRandom,
  sweepRect,
  wrapAngle,
} from '@/lib/minigames/core';
import type { MiniHit, ShooterAbility } from '@/lib/protocol/minigames';
import { shooterArena, shooterMap, ShooterMap } from './map';

/**
 * Stage 11: the shooter's world, one fixed tick at a time (`stepShooter`).
 *
 * Top-down on one fixed map. Walking speed follows the joystick; the facing follows
 * the walk and stays when the stick is let go. A shot looks for somebody to hit by
 * itself (`aimAt`): the nearest enemy in sight, or, when the player drags to aim, the
 * one closest to that line; with nobody there it goes straight. Holding the button
 * keeps firing. The host owns every bullet (swept against walls and players, so a fast
 * bullet never skips a thin wall). Bullets come back while resting; an empty magazine
 * reloads. Every hit on somebody else is a point (`hits`; a missile's is worth 2 and a
 * bomb's 3, `extra`), every death costs one.
 * Blinking immunity after coming back, at the spawn farthest from the living. An
 * ability waits in the centre every 12 s; one at a time, lost on death.
 */

export const PLAYER_R = 18;
const BULLET_R = 4;
const STEP_S = STEP_MS / 1000;
const MISSILE_SPEED = 430;
const MISSILE_RANGE = 900;
const BULLET_TTL_MS = 1700;

export interface Shooter {
  id: string;
  seat: number;
  alive: boolean;
  x: number;
  y: number;
  dir: number;
  hp: number;
  ammo: number;
  reloadUntil: number | null;
  lastShot: number;
  immuneUntil: number;
  respawnAt: number | null;
  ability: ShooterAbility | null;
  ricochetUntil: number;
  kills: number;
  deaths: number;
  /** Hits on others: a point each (missing in old backups). */
  hits?: number;
  /** What hits by abilities were worth beyond that one point. */
  extra?: number;
  /** The last bullet that came back while resting. */
  refillAt?: number;
  /** Shots and ability uses handled (the input's counters are compared to these). */
  fDone: number;
  uDone: number;
  hitAt: number;
  born: number;
  asleep: boolean;
}

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  owner: string;
  seat: number;
  until: number;
  /** Bounces left (ricochet). */
  bounces: number;
}

export interface Missile {
  x: number;
  y: number;
  dir: number;
  owner: string;
  seat: number;
  travelled: number;
}

export interface Bomb {
  x: number;
  y: number;
  at: number;
  owner: string;
  seat: number;
}

export interface ShooterWorld {
  rs: number;
  /** The roof's size (by the number of players; missing in old backups). */
  arena?: { w: number; h: number };
  players: Record<string, Shooter>;
  bullets: Bullet[];
  missiles: Missile[];
  bombs: Bomb[];
  pickup: ShooterAbility | null;
  nextPickupAt: number;
  blasts: Array<{ x: number; y: number; at: number; r: number }>;
  /** Hits of the last moment (missing in old backups). */
  hits?: MiniHit[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
}

export const ABILITIES: readonly ShooterAbility[] = ['missile', 'bomb', 'ricochet', 'heal'];

/** The map of a world (old backups: the 1600×900 roof). */
export const mapOf = (world: { arena?: { w: number; h: number } }): ShooterMap =>
  shooterMap(world.arena ?? SHOOTER_ARENA);

const blocked = (m: ShooterMap, x: number, y: number, r: number) =>
  x < r || y < r || x > m.w - r || y > m.h - r || m.cover.some((c) => circleRect(x, y, r, c));

/** The spawn farthest from every living player (ties: the first). */
export function farthestSpawn(
  players: Shooter[],
  m: ShooterMap = shooterMap(),
): { x: number; y: number } {
  const living = players.filter((p) => p.alive);
  let best = m.spawns[0];
  let bestD = -1;
  for (const s of m.spawns) {
    let d = Infinity;
    for (const p of living) d = Math.min(d, dist2(s.x, s.y, p.x, p.y));
    if (d > bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

function born(
  m: ShooterMap,
  id: string,
  seat: number,
  spot: { x: number; y: number },
  at: number,
  prev?: Shooter,
): Shooter {
  return {
    id,
    seat,
    alive: true,
    x: spot.x,
    y: spot.y,
    dir: Math.atan2(m.center.y - spot.y, m.center.x - spot.x),
    hp: SHOOTER_HP,
    ammo: SHOOTER_MAGAZINE,
    reloadUntil: null,
    lastShot: 0,
    immuneUntil: at + SHOOTER_IMMUNE_MS,
    respawnAt: null,
    ability: null,
    ricochetUntil: 0,
    hits: prev?.hits ?? 0,
    extra: prev?.extra ?? 0,
    kills: prev?.kills ?? 0,
    deaths: prev?.deaths ?? 0,
    fDone: prev?.fDone ?? 0,
    uDone: prev?.uDone ?? 0,
    hitAt: 0,
    born: at,
    asleep: false,
  };
}

/** The round starts: everyone fresh at their spawn, the first ability in 12 s. */
export function startShooterWorld(world: ShooterWorld, at: number): ShooterWorld {
  const m = mapOf(world);
  const players: Record<string, Shooter> = {};
  for (const p of Object.values(world.players))
    players[p.id] = born(m, p.id, p.seat, m.spawns[p.seat % m.spawns.length], at);
  return { ...world, players, nextPickupAt: at + SHOOTER_ABILITY_EVERY_S * 1000 };
}

export function newShooterWorld(
  playerIds: string[],
  at: number,
  seed: number,
  arena: { w: number; h: number } = shooterArena(playerIds.length),
): ShooterWorld {
  const m = shooterMap(arena);
  const players: Record<string, Shooter> = {};
  playerIds.forEach((id, seat) => {
    players[id] = born(m, id, seat, m.spawns[seat % m.spawns.length], at);
  });
  return {
    rs: seed,
    arena,
    players,
    bullets: [],
    missiles: [],
    bombs: [],
    pickup: null,
    nextPickupAt: at + SHOOTER_ABILITY_EVERY_S * 1000,
    blasts: [],
    events: [],
  };
}

/** Is the straight line a→b free of cover? */
export function lineOfSight(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  m: ShooterMap = shooterMap(),
): boolean {
  return !m.cover.some((c) => sweepRect(ax, ay, bx, by, c, 0) !== null);
}

/** Where a bullet from `p` should go to meet `e` (a little short of a perfect lead). */
function leadOn(p: { x: number; y: number }, e: Aimable): number {
  const t = (Math.hypot(e.x - p.x, e.y - p.y) / SHOOTER_BULLET_SPEED) * SHOOTER_AIM_LEAD;
  return Math.atan2(e.y + (e.vy ?? 0) * t - p.y, e.x + (e.vx ?? 0) * t - p.x);
}

export interface Aimable {
  id: string;
  x: number;
  y: number;
  /** Walking speed, units per second. */
  vx?: number;
  vy?: number;
}

/**
 * The aim help: whom a shot goes for, and in what direction. Without a drag (`aim` is
 * null) the nearest in sight, one behind the back counts as farther; with a drag the
 * one closest to the line, if it is close enough. Nobody: null.
 */
export function aimAt(
  p: { x: number; y: number; dir: number },
  enemies: Aimable[],
  aim: number | null,
  m: ShooterMap,
): { id: string; dir: number } | null {
  let best: { id: string; dir: number } | null = null;
  let bestCost = Infinity;
  for (const e of enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d > SHOOTER_AIM_RANGE || d < 1) continue;
    const straight = Math.atan2(e.y - p.y, e.x - p.x);
    const off = Math.abs(wrapAngle(straight - (aim ?? p.dir)));
    let cost: number;
    if (aim === null) cost = d * (1 + (off / Math.PI) * (SHOOTER_AIM_BEHIND - 1));
    else {
      if (off > (SHOOTER_AIM_SNAP_DEG * Math.PI) / 180) continue;
      cost = off;
    }
    if (cost >= bestCost || !lineOfSight(p.x, p.y, e.x, e.y, m)) continue;
    bestCost = cost;
    best = { id: e.id, dir: leadOn(p, e) };
  }
  return best;
}

export function stepShooter(
  world: ShooterWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  since: number,
): ShooterWorld {
  const M = mapOf(world);
  const rand = new StepRandom(world.rs);
  const players: Record<string, Shooter> = {};
  for (const [id, p] of Object.entries(world.players)) players[id] = { ...p };
  let bullets = world.bullets.slice();
  const missiles: Missile[] = [];
  const bombs: Bomb[] = [];
  const blasts = world.blasts.filter((b) => at - b.at < 900);
  const events = world.events.filter((e) => at - e.at < 4000);
  const hits = (world.hits ?? []).filter((h) => at - h.at < 1200);
  let pickup = world.pickup;
  let nextPickupAt = world.nextPickupAt;
  const kill = new Map<string, string | null>();

  const damage = (victim: Shooter, n: number, by: string, points = 1) => {
    if (!victim.alive || at < victim.immuneUntil || kill.has(victim.id)) return;
    victim.hp -= n;
    victim.hitAt = at;
    if (by !== victim.id && players[by]) {
      players[by].hits = (players[by].hits ?? 0) + 1;
      players[by].extra = (players[by].extra ?? 0) + points - 1;
      hits.push({ at, by, to: victim.id, x: victim.x, y: victim.y, power: points });
    }
    if (victim.hp <= 0) kill.set(victim.id, by);
  };
  type Blast = { lives: number; points: number };
  const explode = (x: number, y: number, r: number, owner: string, blast: Blast) => {
    blasts.push({ x: r1(x), y: r1(y), at, r });
    for (const v of Object.values(players)) {
      if (v.id === owner) continue;
      if (dist2(x, y, v.x, v.y) < (r + PLAYER_R) ** 2) damage(v, blast.lives, owner, blast.points);
    }
  };

  // Who may be aimed at, and how fast they walk (from the last tick).
  const targets: Aimable[] = Object.values(world.players)
    .filter((e) => e.alive && at >= e.immuneUntil)
    .map((e) => {
      const i = inputs[e.id];
      const walk = i && Math.hypot(i.x, i.y) > 0.08 ? SHOOTER_SPEED : 0;
      const k = walk / Math.max(1, i ? Math.hypot(i.x, i.y) : 1);
      return { id: e.id, x: e.x, y: e.y, vx: (i?.x ?? 0) * k, vy: (i?.y ?? 0) * k };
    });

  // 1. Players: walk, face, shoot, use, pick up.
  for (const p of Object.values(players)) {
    const raw = inputs[p.id];
    if (!p.alive) {
      // Presses made while lying down do not become shots on the way back.
      p.fDone = Math.max(p.fDone, raw?.f ?? 0);
      p.uDone = Math.max(p.uDone, raw?.u ?? 0);
      continue;
    }
    const inp = isBotId(p.id) ? (raw ?? null) : liveInput(raw, at);
    p.asleep = !isBotId(p.id) && isAsleepInput(raw, at, Math.max(since, p.born));
    if (p.reloadUntil !== null && at >= p.reloadUntil) {
      p.ammo = SHOOTER_MAGAZINE;
      p.reloadUntil = null;
    }
    // Resting: bullets come back one by one.
    if (p.reloadUntil === null && p.ammo < SHOOTER_MAGAZINE && at - p.lastShot > SHOOTER_REST_MS) {
      if (at - (p.refillAt ?? 0) >= SHOOTER_REFILL_MS) {
        p.ammo += 1;
        p.refillAt = at;
      }
    }
    if (inp) {
      const mag = Math.min(1, Math.hypot(inp.x, inp.y));
      if (mag > 0.08) {
        // Speed follows how far the stick is pushed (a full push: SHOOTER_SPEED).
        const k = (SHOOTER_SPEED * STEP_S) / Math.max(1, Math.hypot(inp.x, inp.y));
        const nx = p.x + inp.x * k;
        const ny = p.y + inp.y * k;
        // One axis at a time: slide along walls.
        if (!blocked(M, nx, p.y, PLAYER_R)) p.x = nx;
        if (!blocked(M, p.x, ny, PLAYER_R)) p.y = ny;
        // Right after a shot they still look where they fired.
        if (at - p.lastShot > 220) p.dir = Math.atan2(inp.y, inp.x);
      }
      const aiming = Math.hypot(inp.ax ?? 0, inp.ay ?? 0) > 0.3;
      const drag = aiming ? Math.atan2(inp.ay ?? 0, inp.ax ?? 0) : null;
      // The bots aim for themselves (with their own mistakes); people get help.
      const foes = targets.filter((e) => e.id !== p.id);
      const helped = () => (isBotId(p.id) ? null : aimAt(p, foes, drag, M)?.dir) ?? drag ?? p.dir;
      // Shots: a counter, so a lost packet never loses one.
      const f = inp.f ?? p.fDone;
      // Held: keeps firing.
      const held = (inp.b & BTN_A) !== 0;
      if (f > p.fDone || held) {
        if (p.reloadUntil !== null || p.ammo <= 0) p.fDone = Math.max(p.fDone, f);
        else if (at - p.lastShot < SHOOTER_FIRE_GAP_MS) p.fDone = Math.max(p.fDone, f - 2);
        else {
          const aim = helped();
          if (f > p.fDone) p.fDone += 1;
          p.dir = aim;
          p.lastShot = at;
          p.ammo -= 1;
          const cx = Math.cos(aim);
          const cy = Math.sin(aim);
          bullets.push({
            x: r1(p.x + cx * (PLAYER_R + 6)),
            y: r1(p.y + cy * (PLAYER_R + 6)),
            vx: r1(cx * SHOOTER_BULLET_SPEED),
            vy: r1(cy * SHOOTER_BULLET_SPEED),
            owner: p.id,
            seat: p.seat,
            until: at + BULLET_TTL_MS,
            bounces: at < p.ricochetUntil ? 3 : 0,
          });
          if (p.ammo <= 0) p.reloadUntil = at + SHOOTER_RELOAD_MS;
        }
      }
      const u = inp.u ?? p.uDone;
      if (u > p.uDone) {
        p.uDone = u;
        const a = p.ability;
        p.ability = null;
        if (a === 'heal') p.hp = SHOOTER_HP;
        else if (a === 'ricochet') p.ricochetUntil = at + SHOOTER_RICOCHET_SECONDS * 1000;
        else if (a === 'missile')
          missiles.push({ x: p.x, y: p.y, dir: helped(), owner: p.id, seat: p.seat, travelled: 0 });
        else if (a === 'bomb')
          bombs.push({
            x: r1(p.x),
            y: r1(p.y),
            at: at + SHOOTER_BOMB_SECONDS * 1000,
            owner: p.id,
            seat: p.seat,
          });
      }
    }
    p.x = r1(p.x);
    p.y = r1(p.y);
    p.dir = Math.round(p.dir * 1000) / 1000;
    if (pickup && !p.ability && dist2(p.x, p.y, M.center.x, M.center.y) < (PLAYER_R + 26) ** 2) {
      p.ability = pickup;
      pickup = null;
      nextPickupAt = at + SHOOTER_ABILITY_EVERY_S * 1000;
    }
  }

  // 2. Bullets, swept against cover, the arena's edge and players.
  const flying: Bullet[] = [];
  for (const b0 of bullets) {
    if (at >= b0.until) continue;
    const b = { ...b0 };
    let ex = b.x + b.vx * STEP_S;
    let ey = b.y + b.vy * STEP_S;
    let gone = false;
    // Walls (and the edge, as four boxes).
    for (let k = 0; k < 3 && !gone; k++) {
      let hit: { t: number; nx: number; ny: number } | null = null;
      for (const c of M.cover) {
        const h = sweepRect(b.x, b.y, ex, ey, c, BULLET_R);
        if (h && (!hit || h.t < hit.t)) hit = h;
      }
      const edge =
        ex < 0
          ? { t: b.x / (b.x - ex), nx: 1, ny: 0 }
          : ex > M.w
            ? { t: (M.w - b.x) / (ex - b.x), nx: -1, ny: 0 }
            : ey < 0
              ? { t: b.y / (b.y - ey), nx: 0, ny: 1 }
              : ey > M.h
                ? { t: (M.h - b.y) / (ey - b.y), nx: 0, ny: -1 }
                : null;
      if (edge && (!hit || edge.t < hit.t)) hit = edge;
      if (!hit) break;
      // Players before the wall are checked below with the shortened segment.
      const hx = b.x + (ex - b.x) * hit.t;
      const hy = b.y + (ey - b.y) * hit.t;
      if (b.bounces > 0) {
        b.bounces -= 1;
        if (hit.nx) b.vx = -b.vx;
        if (hit.ny) b.vy = -b.vy;
        const rest = 1 - hit.t;
        b.x = hx + hit.nx * 0.5;
        b.y = hy + hit.ny * 0.5;
        ex = b.x + b.vx * STEP_S * rest;
        ey = b.y + b.vy * STEP_S * rest;
      } else {
        ex = hx;
        ey = hy;
        gone = true;
      }
    }
    // Players along the (possibly shortened) path.
    let victim: Shooter | null = null;
    let bestT = Infinity;
    for (const p of Object.values(players)) {
      if (!p.alive || p.id === b.owner || at < p.immuneUntil) continue;
      if (
        pointSegDist2(p.x, p.y, b.x, b.y, ex, ey) <
        (PLAYER_R + BULLET_R + SHOOTER_HIT_PAD) ** 2
      ) {
        const t = dist2(b.x, b.y, p.x, p.y);
        if (t < bestT) {
          bestT = t;
          victim = p;
        }
      }
    }
    if (victim) {
      damage(victim, 1, b.owner);
      continue;
    }
    if (gone) continue;
    flying.push({ ...b, x: r1(ex), y: r1(ey), vx: r1(b.vx), vy: r1(b.vy) });
  }
  bullets = flying;

  // 3. Missiles: fly, explode on cover, a player or at range.
  for (const m0 of world.missiles) {
    const m = { ...m0 };
    const step = MISSILE_SPEED * STEP_S;
    const nx = m.x + Math.cos(m.dir) * step;
    const ny = m.y + Math.sin(m.dir) * step;
    m.travelled += step;
    const hitsPlayer = Object.values(players).some(
      (p) => p.alive && p.id !== m.owner && dist2(p.x, p.y, nx, ny) < (PLAYER_R + 10) ** 2,
    );
    if (hitsPlayer || blocked(M, nx, ny, 6) || m.travelled >= MISSILE_RANGE) {
      explode(nx, ny, 140, m.owner, SHOOTER_MISSILE);
      continue;
    }
    missiles.push({ ...m, x: r1(nx), y: r1(ny) });
  }
  // 4. Bombs: a fuse, then a bigger blast.
  for (const b of world.bombs) {
    if (at >= b.at) explode(b.x, b.y, 170, b.owner, SHOOTER_BOMB);
    else bombs.push(b);
  }

  // 5. The fallen: back in 2 s, their ability lost.
  for (const [id, by] of kill) {
    const v = players[id];
    v.alive = false;
    v.hp = 0;
    v.ability = null;
    v.deaths += 1;
    v.respawnAt = at + SHOOTER_RESPAWN_SECONDS * 1000;
    if (by && players[by] && by !== id) players[by].kills += 1;
    events.push({ at, killer: by, victim: id, x: v.x, y: v.y });
  }
  for (const p of Object.values(players))
    if (!p.alive && p.respawnAt !== null && p.respawnAt <= at)
      players[p.id] = born(M, p.id, p.seat, farthestSpawn(Object.values(players), M), at, p);

  // 6. A new ability in the centre.
  if (!pickup && at >= nextPickupAt) {
    pickup = ABILITIES[rand.int(ABILITIES.length)];
    nextPickupAt = at + SHOOTER_ABILITY_EVERY_S * 1000;
  }

  return {
    rs: rand.rs,
    arena: world.arena,
    players,
    bullets,
    missiles,
    bombs,
    pickup,
    nextPickupAt,
    blasts,
    hits,
    events,
  };
}
