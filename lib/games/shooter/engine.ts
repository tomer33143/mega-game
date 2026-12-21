import {
  MINI_RESPAWN_SECONDS,
  SHOOTER_ABILITY_EVERY_S,
  SHOOTER_ARENA,
  SHOOTER_BOMB_SECONDS,
  SHOOTER_BULLET_SPEED,
  SHOOTER_FIRE_GAP_MS,
  SHOOTER_HP,
  SHOOTER_IMMUNE_MS,
  SHOOTER_MAGAZINE,
  SHOOTER_RELOAD_MS,
  SHOOTER_RICOCHET_SECONDS,
  SHOOTER_SPEED,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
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
} from '@/lib/minigames/core';
import type { ShooterAbility } from '@/lib/protocol/minigames';
import { shooterArena, shooterMap, ShooterMap } from './map';

/**
 * Stage 11: the shooter's world, one fixed tick at a time (`stepShooter`).
 *
 * Top-down on one fixed map. Walking speed follows the joystick; the facing follows
 * the walk and stays when the stick is let go. A shot goes where the player aims
 * (dragging out of the fire button), or straight ahead. The host owns every bullet
 * (swept against walls and players, so a fast bullet never skips a thin wall).
 * Six in a magazine, 2 s to reload, 3 life points, 1.5 s blinking immunity after
 * coming back, at the spawn farthest from the living. An ability waits in the
 * centre every 12 s; one at a time, lost on death.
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
  let pickup = world.pickup;
  let nextPickupAt = world.nextPickupAt;
  const kill = new Map<string, string | null>();

  const damage = (victim: Shooter, n: number, by: string) => {
    if (!victim.alive || at < victim.immuneUntil || kill.has(victim.id)) return;
    victim.hp -= n;
    victim.hitAt = at;
    if (victim.hp <= 0) kill.set(victim.id, by);
  };
  const explode = (x: number, y: number, r: number, owner: string) => {
    blasts.push({ x: r1(x), y: r1(y), at, r });
    for (const v of Object.values(players)) {
      if (v.id === owner) continue;
      const d2 = dist2(x, y, v.x, v.y);
      if (d2 < (r * 0.42) ** 2) damage(v, 2, owner);
      else if (d2 < (r + PLAYER_R) ** 2) damage(v, 1, owner);
    }
  };

  // 1. Players: walk, face, shoot, use, pick up.
  for (const p of Object.values(players)) {
    if (!p.alive) continue;
    const raw = inputs[p.id];
    const inp = isBotId(p.id) ? (raw ?? null) : liveInput(raw, at);
    p.asleep = !isBotId(p.id) && isAsleepInput(raw, at, Math.max(since, p.born));
    if (p.reloadUntil !== null && at >= p.reloadUntil) {
      p.ammo = SHOOTER_MAGAZINE;
      p.reloadUntil = null;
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
        p.dir = Math.atan2(inp.y, inp.x);
      }
      const aiming = Math.hypot(inp.ax ?? 0, inp.ay ?? 0) > 0.3;
      const aim = aiming ? Math.atan2(inp.ay ?? 0, inp.ax ?? 0) : p.dir;
      // Shots: a counter, so a lost packet never loses one.
      const f = inp.f ?? p.fDone;
      if (f > p.fDone) {
        if (p.reloadUntil !== null || p.ammo <= 0) p.fDone = f;
        else if (at - p.lastShot < SHOOTER_FIRE_GAP_MS) p.fDone = Math.max(p.fDone, f - 2);
        else {
          p.fDone += 1;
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
          missiles.push({ x: p.x, y: p.y, dir: aim, owner: p.id, seat: p.seat, travelled: 0 });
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
      if (pointSegDist2(p.x, p.y, b.x, b.y, ex, ey) < (PLAYER_R + BULLET_R) ** 2) {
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

  // 3. Missiles: fly, explode on cover, a player or at range (2 in the middle, 1 at the edge).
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
      explode(nx, ny, 140, m.owner);
      continue;
    }
    missiles.push({ ...m, x: r1(nx), y: r1(ny) });
  }
  // 4. Bombs: a fuse, then a bigger blast.
  for (const b of world.bombs) {
    if (at >= b.at) explode(b.x, b.y, 170, b.owner);
    else bombs.push(b);
  }

  // 5. The fallen: back in 3 s, their ability lost.
  for (const [id, by] of kill) {
    const v = players[id];
    v.alive = false;
    v.hp = 0;
    v.ability = null;
    v.deaths += 1;
    v.respawnAt = at + MINI_RESPAWN_SECONDS * 1000;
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
    events,
  };
}
