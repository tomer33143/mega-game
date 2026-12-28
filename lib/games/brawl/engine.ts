import {
  BRAWL_ACCEL_S,
  BRAWL_AIM,
  BRAWL_ARC_DEG,
  BRAWL_BRAKE_S,
  BRAWL_BUFFER_TICKS,
  BRAWL_COUNTDOWN_SECONDS,
  BRAWL_CREDIT_SECONDS,
  BRAWL_DAMAGE,
  BRAWL_DASH,
  BRAWL_FREEZE,
  BRAWL_KO_POINTS,
  BRAWL_MAX_DAMAGE,
  BRAWL_PUNCH,
  BRAWL_PUNCH_WALK,
  BRAWL_PUSH,
  BRAWL_PUSH_S,
  BRAWL_PUSH_SOFT,
  BRAWL_RADIUS,
  BRAWL_REACH,
  BRAWL_ROUNDS,
  BRAWL_SPEED,
  BRAWL_STUN,
  BRAWL_TABLE_SECONDS,
  MINI_TICK_HZ,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import {
  BTN_A,
  isAsleepInput,
  liveInput,
  RtInput,
  STEP_MS,
  StepRandom,
  wrapAngle,
} from '@/lib/minigames/core';
import type { BrawlMoment, MiniHit } from '@/lib/protocol/minigames';

/**
 * Stage 16, "זירת מכות": the world, one fixed tick at a time (`stepBrawl`).
 *
 * A round arena in the air that shrinks. A punch adds percent, and the more percent the
 * farther the next punch sends you; over the edge you are out of the round. Five rounds;
 * points for the place and for every knockout.
 *
 * Every duration in a fight is a count of ticks kept in the world, never a time of day,
 * so the same inputs always make the same fight. One tick runs in fixed steps: controls
 * → moves → bodies → punches → the edge. All punches of a tick land together (two can
 * hit each other), and all who cross the edge in a tick share their place.
 */

export const BODY_R = 1;
const DT = 1 / MINI_TICK_HZ;
const PUNCH_TICKS = BRAWL_PUNCH.windup + BRAWL_PUNCH.active + BRAWL_PUNCH.recovery;
/** The push loses this share of its speed every tick, so it carries speed × BRAWL_PUSH_S. */
const PUSH_KEEP = 1 - DT / BRAWL_PUSH_S;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface Brawler {
  id: string;
  seat: number;
  inRound: boolean;
  alive: boolean;
  x: number;
  y: number;
  dir: number;
  /** Own walking velocity, and the push on top of it (units per second). */
  vx: number;
  vy: number;
  kx: number;
  ky: number;
  pct: number;
  /** Ticks into the punch, 0 when none; who this punch already hit. */
  punch: number;
  struck: string[];
  /** Whom this punch turns to and steps up to. */
  aim?: string | null;
  /** Ticks left of the dash and its direction; of the pause after it; of the cool down. */
  dash: number;
  dashDir: number;
  dashRest: number;
  dashCool: number;
  stun: number;
  freeze: number;
  /** A press that waits for its turn (ticks left to wait, 0: none). */
  wantPunch: number;
  wantDash: number;
  /** Presses handled (the input's counters are compared to these). */
  fDone: number;
  uDone: number;
  lastHitBy: string | null;
  /** Ticks since that hit. */
  lastHitAgo: number;
  outAt: number | null;
  place: number | null;
  kos: number;
  gained: number;
  points: number;
  totalKos: number;
  landed: number;
  wins: number;
  asleep: boolean;
}

export interface BrawlWorld {
  rs: number;
  round: number;
  rounds: number;
  /** Rounds that ended (an early exit pays by them). */
  finished: number;
  moment: BrawlMoment;
  momentUntil: number;
  /** Ticks into this fight. */
  tick: number;
  players: Record<string, Brawler>;
  hits: MiniHit[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
}

/** The arena's radius `t` seconds into the fight. */
export function brawlRadius(t: number): number {
  const p = BRAWL_RADIUS;
  if (t <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++)
    if (t <= p[i][0]) {
      const k = (t - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k;
    }
  return p[p.length - 1][1];
}

/** The push a hit gives to somebody at `pct` percent, units per second. */
export const pushOf = (pct: number) => BRAWL_PUSH * (1 + pct / BRAWL_PUSH_SOFT);
export const stunOf = (pct: number) =>
  Math.round(Math.min(BRAWL_STUN.base + pct / BRAWL_STUN.per, BRAWL_STUN.max));
export const freezeOf = (pct: number) =>
  Math.round(
    BRAWL_FREEZE.min + (BRAWL_FREEZE.max - BRAWL_FREEZE.min) * Math.min(1, Math.max(0, pct) / 100),
  );

/** Does a punch from (x, y) facing `dir` reach somebody standing at (tx, ty)? */
export function inPunch(x: number, y: number, dir: number, tx: number, ty: number): boolean {
  const d = Math.hypot(tx - x, ty - y);
  if (d > BRAWL_REACH + 1e-6) return false;
  if (d < 1e-6) return true;
  const off = Math.abs(wrapAngle(Math.atan2(ty - y, tx - x) - dir));
  return off <= (BRAWL_ARC_DEG * Math.PI) / 180 + 1e-6;
}

/** Whom a punch goes to: near and in front first (null: nobody close, straight ahead). */
export function punchTarget(
  p: Pick<Brawler, 'id' | 'x' | 'y' | 'dir'>,
  others: ReadonlyArray<Pick<Brawler, 'id' | 'x' | 'y' | 'alive'>>,
): string | null {
  let best: string | null = null;
  let bestAt = Infinity;
  for (const o of others) {
    if (o.id === p.id || !o.alive) continue;
    const d = Math.hypot(o.x - p.x, o.y - p.y);
    if (d > BRAWL_AIM.range) continue;
    const off = Math.abs(wrapAngle(Math.atan2(o.y - p.y, o.x - p.x) - p.dir));
    if (d > BRAWL_AIM.near && off > (BRAWL_AIM.deg * Math.PI) / 180) continue;
    const at = d + off * 1.2;
    if (at < bestAt) {
      bestAt = at;
      best = o.id;
    }
  }
  return best;
}

/** The part of a punch a tick is in. */
export function punchPhase(tick: number): 'none' | 'windup' | 'active' | 'recovery' {
  if (tick <= 0) return 'none';
  if (tick <= BRAWL_PUNCH.windup) return 'windup';
  if (tick <= BRAWL_PUNCH.windup + BRAWL_PUNCH.active) return 'active';
  return 'recovery';
}

const newcomer = (id: string, seat: number): Brawler => ({
  id,
  seat,
  inRound: true,
  alive: true,
  x: 0,
  y: 0,
  dir: 0,
  vx: 0,
  vy: 0,
  kx: 0,
  ky: 0,
  pct: 0,
  punch: 0,
  struck: [],
  dash: 0,
  dashDir: 0,
  dashRest: 0,
  dashCool: 0,
  stun: 0,
  freeze: 0,
  wantPunch: 0,
  wantDash: 0,
  fDone: 0,
  uDone: 0,
  lastHitBy: null,
  lastHitAgo: 0,
  outAt: null,
  place: null,
  kos: 0,
  gained: 0,
  points: 0,
  totalKos: 0,
  landed: 0,
  wins: 0,
  asleep: false,
});

/** Everyone in the round on a circle, evenly spaced, facing the middle, at a random turn. */
function placeRound(
  players: Record<string, Brawler>,
  rand: StepRandom,
  who: (p: Brawler) => boolean,
): Record<string, Brawler> {
  const all = Object.values(players);
  let ids = all.filter(who).map((p) => p.id);
  // Never an empty arena: with fewer than two awake, everybody is in.
  if (ids.length < 2) ids = all.map((p) => p.id);
  const turn = rand.range(0, Math.PI * 2);
  const R = BRAWL_RADIUS[0][1] * 0.62;
  const out: Record<string, Brawler> = {};
  for (const p of all) {
    const i = ids.indexOf(p.id);
    const a = turn + (Math.max(0, i) * Math.PI * 2) / ids.length;
    out[p.id] = {
      ...newcomer(p.id, p.seat),
      fDone: p.fDone,
      uDone: p.uDone,
      points: p.points,
      totalKos: p.totalKos,
      landed: p.landed,
      wins: p.wins,
      asleep: p.asleep,
      inRound: i >= 0,
      alive: i >= 0,
      x: i >= 0 ? r3(Math.cos(a) * R) : 0,
      y: i >= 0 ? r3(Math.sin(a) * R) : 0,
      dir: r3(wrapAngle(a + Math.PI)),
    };
  }
  return out;
}

export function newBrawlWorld(ids: string[], at: number, seed: number): BrawlWorld {
  const rand = new StepRandom(seed);
  const players: Record<string, Brawler> = {};
  ids.forEach((id, seat) => {
    players[id] = newcomer(id, seat);
  });
  const placed = placeRound(players, rand, () => true);
  return {
    rs: rand.rs,
    round: 1,
    rounds: BRAWL_ROUNDS,
    finished: 0,
    moment: 'countdown',
    momentUntil: at,
    tick: 0,
    players: placed,
    hits: [],
    events: [],
  };
}

/** The shared 3-2-1 is over: the first fight starts. */
export const startBrawlWorld = (w: BrawlWorld, at: number): BrawlWorld => ({
  ...w,
  moment: 'fight',
  momentUntil: at,
  tick: 0,
});

/** Ticks until this player may punch / dash again (0: now). */
export const punchWait = (p: Brawler): number =>
  p.freeze +
  p.stun +
  (p.punch > 0 ? PUNCH_TICKS - p.punch + 1 : 0) +
  (p.dash > 0 ? p.dash + BRAWL_DASH.recovery : p.dashRest);
export const dashWait = (p: Brawler): number =>
  Math.max(p.dashCool, p.freeze + p.stun + (p.punch > 0 ? PUNCH_TICKS - p.punch + 1 : 0));

export function stepBrawl(
  world: BrawlWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  since: number,
): BrawlWorld {
  if (world.moment === 'done') return world;
  const players: Record<string, Brawler> = {};
  for (const [id, p] of Object.entries(world.players)) players[id] = { ...p };
  const all = Object.values(players);
  const read = (p: Brawler): RtInput | null => {
    const raw = inputs[p.id];
    p.asleep = !isBotId(p.id) && isAsleepInput(raw, at, since);
    return isBotId(p.id) ? (raw ?? null) : liveInput(raw, at);
  };
  const hits = world.hits.filter((h) => at - h.at < 1200);
  const events = world.events.filter((e) => at - e.at < 4000);
  const w: BrawlWorld = { ...world, players, hits, events };

  if (world.moment !== 'fight') {
    // Presses made while waiting never turn into punches later.
    for (const p of all) {
      const inp = read(p);
      p.fDone = Math.max(p.fDone, inp?.f ?? 0);
      p.uDone = Math.max(p.uDone, inp?.u ?? 0);
    }
    if (at < world.momentUntil) return w;
    if (world.moment === 'countdown') return { ...w, moment: 'fight', momentUntil: at, tick: 0 };
    if (world.round >= world.rounds) return { ...w, moment: 'done', momentUntil: at };
    const rand = new StepRandom(world.rs);
    return {
      ...w,
      players: placeRound(players, rand, (p) => !p.asleep),
      rs: rand.rs,
      round: world.round + 1,
      moment: 'countdown',
      momentUntil: at + BRAWL_COUNTDOWN_SECONDS * 1000,
      tick: 0,
      hits: [],
      events: [],
    };
  }

  w.tick = world.tick + 1;
  const up = all.filter((p) => p.alive);
  const edge = brawlRadius(w.tick / MINI_TICK_HZ) - BRAWL_AIM.edge;

  // 1. Controls and moves.
  for (const p of all) {
    const inp = read(p);
    if (!p.alive) {
      p.fDone = Math.max(p.fDone, inp?.f ?? 0);
      p.uDone = Math.max(p.uDone, inp?.u ?? 0);
      continue;
    }
    p.lastHitAgo += 1;
    if (p.dashCool > 0) p.dashCool -= 1;
    const frozen = p.freeze > 0;
    if (!frozen && p.punch > 0) {
      p.punch += 1;
      if (p.punch > PUNCH_TICKS) {
        p.punch = 0;
        p.struck = [];
      }
    }
    // A press now, or one that waits for the last ticks of whatever blocks it. Several
    // presses in one message (lost packets) are still one punch.
    p.wantPunch = Math.max(0, p.wantPunch - 1);
    p.wantDash = Math.max(0, p.wantDash - 1);
    if ((inp?.f ?? p.fDone) > p.fDone) {
      p.fDone = inp!.f!;
      if (punchWait(p) <= BRAWL_BUFFER_TICKS) p.wantPunch = BRAWL_BUFFER_TICKS + 1;
    }
    if ((inp?.u ?? p.uDone) > p.uDone) {
      p.uDone = inp!.u!;
      if (dashWait(p) <= BRAWL_BUFFER_TICKS) p.wantDash = BRAWL_BUFFER_TICKS + 1;
    }
    if (frozen) {
      // The hit is felt: both stand still for a moment, everybody else plays on.
      p.freeze -= 1;
      continue;
    }
    const stunned = p.stun > 0;
    if (stunned) p.stun -= 1;
    const mag = stunned || !inp ? 0 : Math.min(1, Math.hypot(inp.x, inp.y));
    const push = mag > 0.08;
    const phase = punchPhase(p.punch);
    // The body follows the stick at once; a fist on its way keeps its direction.
    if (push && p.dash === 0 && (phase === 'none' || (phase === 'windup' && !p.aim)))
      p.dir = r3(Math.atan2(inp!.y, inp!.x));

    // The button is held: another punch as soon as one can come.
    if (inp && inp.b & BTN_A && punchWait(p) === 0) p.wantPunch = Math.max(1, p.wantPunch);

    if (!stunned && p.wantDash && dashWait(p) === 0) {
      p.wantDash = 0;
      p.dash = BRAWL_DASH.ticks;
      p.dashDir = p.dir;
      p.dashCool = BRAWL_DASH.cooldown;
    } else if (!stunned && p.wantPunch && punchWait(p) === 0) {
      p.wantPunch = 0;
      p.punch = 1;
      p.struck = [];
      p.aim = punchTarget(p, up);
    }
    // The fist follows its target until it lands.
    const going = p.punch > 0 && punchPhase(p.punch) !== 'recovery' && !p.struck.length;
    const target = going && p.aim ? players[p.aim] : null;
    const gap = target?.alive ? Math.hypot(target.x - p.x, target.y - p.y) : 0;
    if (target?.alive && gap > 1e-6) p.dir = r3(Math.atan2(target.y - p.y, target.x - p.x));

    if (p.dash > 0) {
      const v = BRAWL_DASH.units / (BRAWL_DASH.ticks * DT);
      p.vx = Math.cos(p.dashDir) * v;
      p.vy = Math.sin(p.dashDir) * v;
      p.dash -= 1;
      if (p.dash === 0) p.dashRest = BRAWL_DASH.recovery;
    } else if (target?.alive && gap > BODY_R * 2) {
      // The step in: up to the target, but never off the arena.
      const v = Math.min(BRAWL_AIM.speed, (gap - BODY_R * 2) / DT);
      const nx = p.x + Math.cos(p.dir) * v * DT;
      const ny = p.y + Math.sin(p.dir) * v * DT;
      const safe = Math.hypot(nx, ny) < Math.max(edge, Math.hypot(p.x, p.y));
      p.vx = safe ? Math.cos(p.dir) * v : 0;
      p.vy = safe ? Math.sin(p.dir) * v : 0;
    } else {
      if (p.dashRest > 0) p.dashRest -= 1;
      const now = punchPhase(p.punch);
      const share = now === 'recovery' ? 0 : now === 'none' ? 1 : BRAWL_PUNCH_WALK;
      const top = BRAWL_SPEED * share;
      const tx = push ? Math.cos(p.dir) * mag * top : 0;
      const ty = push ? Math.sin(p.dir) * mag * top : 0;
      const dx = tx - p.vx;
      const dy = ty - p.vy;
      const d = Math.hypot(dx, dy);
      const speeding = Math.hypot(tx, ty) > Math.hypot(p.vx, p.vy);
      // A dash ends at once: its speed does not slide on.
      const max =
        Math.hypot(p.vx, p.vy) > BRAWL_SPEED * 1.05
          ? Infinity
          : (BRAWL_SPEED / (speeding ? BRAWL_ACCEL_S : BRAWL_BRAKE_S)) * DT;
      const k = d <= max ? 1 : max / d;
      p.vx += dx * k;
      p.vy += dy * k;
    }
    p.x += (p.vx + p.kx) * DT;
    p.y += (p.vy + p.ky) * DT;
    p.kx *= PUSH_KEEP;
    p.ky *= PUSH_KEEP;
    if (Math.hypot(p.kx, p.ky) < 0.25) {
      p.kx = 0;
      p.ky = 0;
    }
  }

  // 2. Bodies push each other apart.
  for (let i = 0; i < up.length; i++)
    for (let j = i + 1; j < up.length; j++) {
      const a = up[i];
      const b = up[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d >= BODY_R * 2) continue;
      if (d < 1e-6) {
        dx = Math.cos(a.seat);
        dy = Math.sin(a.seat);
        d = 1;
        a.x -= dx * BODY_R;
        a.y -= dy * BODY_R;
        b.x += dx * BODY_R;
        b.y += dy * BODY_R;
        continue;
      }
      const over = (BODY_R * 2 - d) / 2;
      a.x -= (dx / d) * over;
      a.y -= (dy / d) * over;
      b.x += (dx / d) * over;
      b.y += (dy / d) * over;
    }

  // 3. Punches: found first, then all land together.
  const landed: Array<{ a: Brawler; v: Brawler }> = [];
  for (const a of up) {
    if (punchPhase(a.punch) !== 'active' || a.freeze > 0 || a.stun > 0) continue;
    for (const v of up)
      if (v !== a && !a.struck.includes(v.id) && inPunch(a.x, a.y, a.dir, v.x, v.y))
        landed.push({ a, v });
  }
  const sums = new Map<Brawler, { x: number; y: number; n: number; by: string }>();
  for (const { a, v } of landed) {
    a.struck = [...a.struck, v.id];
    a.landed += 1;
    const power = pushOf(v.pct);
    const s = sums.get(v) ?? { x: 0, y: 0, n: 0, by: a.id };
    sums.set(v, {
      x: s.x + Math.cos(a.dir) * power,
      y: s.y + Math.sin(a.dir) * power,
      n: s.n + 1,
      by: a.id,
    });
    a.freeze = Math.max(a.freeze, freezeOf(v.pct));
    hits.push({
      at,
      by: a.id,
      to: v.id,
      x: r3((a.x + v.x * 2) / 3),
      y: r3((a.y + v.y * 2) / 3),
      power: r3(power),
    });
  }
  for (const [v, s] of sums) {
    v.kx = s.x;
    v.ky = s.y;
    v.vx = 0;
    v.vy = 0;
    v.freeze = Math.max(v.freeze, freezeOf(v.pct));
    v.stun = stunOf(v.pct);
    v.punch = 0;
    v.struck = [];
    v.dash = 0;
    v.dashRest = 0;
    v.wantPunch = 0;
    v.wantDash = 0;
    v.lastHitBy = s.by;
    v.lastHitAgo = 0;
    v.pct = Math.min(BRAWL_MAX_DAMAGE, v.pct + BRAWL_DAMAGE * s.n);
  }

  // 4. The edge: everybody who crossed it now falls together.
  const radius = brawlRadius(w.tick / MINI_TICK_HZ);
  const falling = up.filter((p) => radius <= 0 || Math.hypot(p.x, p.y) > radius);
  const n = up.length;
  for (const p of falling) {
    p.alive = false;
    p.outAt = at;
    p.place = n - (falling.length - 1) / 2;
    const by =
      p.lastHitBy && p.lastHitAgo <= BRAWL_CREDIT_SECONDS * MINI_TICK_HZ ? p.lastHitBy : null;
    if (by && players[by]) {
      players[by].kos += 1;
      players[by].totalKos += 1;
    }
    events.push({ at, killer: by, victim: p.id, x: r3(p.x), y: r3(p.y) });
  }
  for (const p of up) for (const k of ['x', 'y', 'vx', 'vy', 'kx', 'ky'] as const) p[k] = r3(p[k]);

  // 5. One left (or none): the round's points.
  const standing = up.filter((p) => p.alive);
  if (standing.length <= 1) {
    const inRound = all.filter((p) => p.inRound);
    for (const p of standing) p.place = 1;
    for (const p of inRound) {
      p.gained = roundPoints(inRound.length, p.place ?? inRound.length, p.kos);
      p.points += p.gained;
      if (p.place === 1) p.wins += 1;
    }
    w.finished = world.finished + 1;
    w.moment = 'table';
    w.momentUntil = at + BRAWL_TABLE_SECONDS * 1000;
  }
  return w;
}

/** Points of a round: how many you outlasted, and every knockout. */
export const roundPoints = (players: number, place: number, kos: number) =>
  players - place + BRAWL_KO_POINTS * kos;

/** When a dash is ready again, in host time. */
export const dashReadyAt = (p: Brawler, at: number) =>
  p.dashCool > 0 ? Math.round(at + p.dashCool * STEP_MS) : 0;
