import {
  FLAG_CARRY_SPEED,
  FLAG_CROSS_SECONDS,
  FLAG_DASH,
  FLAG_GOLDEN_SECONDS,
  FLAG_HOME_R,
  FLAG_MISS_LOCK_MS,
  FLAG_OUT_SECONDS,
  FLAG_PITCH_RATIO,
  FLAG_PITCH_W,
  FLAG_POINTS,
  FLAG_PRESS_MS,
  FLAG_REACH,
  FLAG_SECONDS,
  FLAG_SHELTER_MS,
  FLAG_SHORT,
  FLAG_TOUCH,
  FLAG_WIN_SCORE,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import { isAsleepInput, liveInput, type RtInput, STEP_MS } from '@/lib/minigames/core';
import { other, splitTeams } from '@/lib/minigames/teams';
import type { FlagEvent, MiniHit, SoccerSide } from '@/lib/protocol/minigames';

/**
 * Stage 18: capture the flag. Reds hold the left half, blues the right. One button does
 * the right thing for where you stand: at home it catches whoever came in, over there it
 * takes the flag. A flag carried over the middle line is a point. The unit is one
 * player's radius, so every number here is the same on a small pitch and a big one.
 */

/** Room at the edge of the pitch for a whole player. */
const EDGE = 1.1;
const STEP_S = STEP_MS / 1000;
/** Reaches full speed (and stops) in about this long, seconds. */
const GRIP = 0.07;
/** A circle left for this long protects again from the start. */
const SHELTER_BACK_MS = 2500;

export interface FlagPlayer {
  id: string;
  seat: number;
  team: SoccerSide;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  outUntil: number | null;
  dashUntil: number;
  dashReadyAt: number;
  /** A dash asked for a moment too early waits until then. */
  dashWant?: number;
  lockUntil: number;
  /** A press of A still looking for somebody (host time it gives up). */
  pressUntil: number;
  /** In the enemy's circle since then, and when it was last inside. */
  inSince: number | null;
  inLast: number;
  fDone: number;
  uDone: number;
  flags: number;
  catches: number;
  asleep: boolean;
}

export interface FlagWorld {
  rs: number;
  pitch: { w: number; h: number };
  bushes: Array<{ x: number; y: number; r: number; crate: boolean }>;
  flags: Record<SoccerSide, { x: number; y: number; holder: string | null }>;
  players: Record<string, FlagPlayer>;
  score: Record<SoccerSide, number>;
  until: number;
  golden: boolean;
  winner: SoccerSide | null;
  done: boolean;
  events: FlagEvent[];
  hits: MiniHit[];
}

// --- the pitch ---------------------------------------------------------------------------

/** The width of the pitch for `n` players, in player radii. */
export const flagPitch = (n: number) => {
  const w = FLAG_PITCH_W * Math.sqrt(Math.max(4, n) / 4);
  return { w, h: w * FLAG_PITCH_RATIO };
};

/** Red's half; blue's is the same turned half a circle, so neither side is better. */
export function flagBushes(n: number) {
  const { w, h } = flagPitch(n);
  const half: Array<[number, number, boolean]> =
    n >= 16
      ? [
          [0.27, 0.2, false],
          [0.27, 0.8, true],
          [0.41, 0.5, false],
        ]
      : n >= 8
        ? [
            [0.29, 0.22, false],
            [0.37, 0.72, true],
          ]
        : [[0.35, 0.3, false]];
  return half.flatMap(([x, y, crate]) => [
    { x: x * w, y: y * h, r: 1.7, crate },
    { x: (1 - x) * w, y: (1 - y) * h, r: 1.7, crate },
  ]);
}

export const flagSpeed = (w: number) => w / FLAG_CROSS_SECONDS;
export const outSeconds = (n: number) => FLAG_OUT_SECONDS.base + n * FLAG_OUT_SECONDS.per;
/**
 * How short of players a team is: 0 when it is not, 0.5 for two against three. Whoever
 * fell asleep does not count, so a phone that died is made up for too.
 */
export function shortBy(w: Pick<FlagWorld, 'players'>, side: SoccerSide): number {
  let mine = 0;
  let theirs = 0;
  for (const p of Object.values(w.players))
    if (!p.asleep) p.team === side ? (mine += 1) : (theirs += 1);
  if (!mine || theirs <= mine) return 0;
  return Math.min(FLAG_SHORT.most, theirs / mine - 1);
}
/** The team that gets help now, if any. */
export const helpedSide = (w: Pick<FlagWorld, 'players'>): SoccerSide | null =>
  shortBy(w, 'red') > 0 ? 'red' : shortBy(w, 'blue') > 0 ? 'blue' : null;

/** On its own team's half. */
export const isHome = (p: { x: number; team: SoccerSide }, pitchW: number) =>
  p.team === 'red' ? p.x < pitchW / 2 : p.x > pitchW / 2;
/** A flag's home, deep in its half. */
export const flagHome = (pitch: { w: number; h: number }, side: SoccerSide) => ({
  x: side === 'red' ? FLAG_HOME_R + 1.5 : pitch.w - FLAG_HOME_R - 1.5,
  y: pitch.h / 2,
});

/** Protected by the enemy's home circle until then (null: not inside). */
export const safeUntil = (p: Pick<FlagPlayer, 'inSince'>) =>
  p.inSince === null ? null : p.inSince + FLAG_SHELTER_MS;

export function newFlagWorld(ids: string[], at: number, seed: number): FlagWorld {
  const pitch = flagPitch(ids.length);
  const world: FlagWorld = {
    rs: seed | 0,
    pitch,
    bushes: flagBushes(ids.length),
    flags: {
      red: { ...flagHome(pitch, 'red'), holder: null },
      blue: { ...flagHome(pitch, 'blue'), holder: null },
    },
    players: Object.fromEntries(
      ids.map((id, seat) => [
        id,
        {
          id,
          seat,
          team: 'red' as SoccerSide,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          dir: 0,
          outUntil: null,
          dashUntil: 0,
          dashReadyAt: 0,
          lockUntil: 0,
          pressUntil: 0,
          inSince: null,
          inLast: 0,
          fDone: 0,
          uDone: 0,
          flags: 0,
          catches: 0,
          asleep: false,
        },
      ]),
    ),
    score: { red: 0, blue: 0 },
    until: at,
    golden: false,
    winner: null,
    done: false,
    events: [],
    hits: [],
  };
  return lineUp(splitTeams(world));
}

/** Everyone in their own half, spread along it. */
export function lineUp(world: FlagWorld): FlagWorld {
  const players = { ...world.players };
  for (const side of ['red', 'blue'] as const) {
    const mine = Object.values(players)
      .filter((p) => p.team === side)
      .sort((a, b) => a.seat - b.seat);
    mine.forEach((p, i) => {
      const x = world.pitch.w * (i % 2 ? 0.3 : 0.42);
      players[p.id] = {
        ...p,
        x: side === 'red' ? x : world.pitch.w - x,
        y: (world.pitch.h * (i + 1)) / (mine.length + 1),
        vx: 0,
        vy: 0,
        dir: side === 'red' ? 0 : Math.PI,
        dashUntil: 0,
        dashReadyAt: 0,
      };
    });
  }
  return { ...world, players };
}

export const startFlagWorld = (world: FlagWorld, at: number): FlagWorld => ({
  ...lineUp(world),
  until: at + FLAG_SECONDS * 1000,
});

/** While everyone gets ready: the joystick already runs you around your own half. */
export function warmUpFlag(
  world: FlagWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
): FlagWorld {
  if (!Object.keys(inputs).length) return world;
  const w: FlagWorld = {
    ...world,
    players: Object.fromEntries(Object.entries(world.players).map(([id, p]) => [id, { ...p }])),
  };
  const top = flagSpeed(w.pitch.w);
  for (const p of Object.values(w.players)) {
    const inp = liveInput(inputs[p.id], at);
    const dashed = (inp?.u ?? 0) > p.uDone;
    p.uDone = Math.max(p.uDone, inp?.u ?? 0);
    p.fDone = Math.max(p.fDone, inp?.f ?? 0);
    move(w, p, inp, top, dashed, at);
    const half = w.pitch.w / 2;
    p.x = p.team === 'red' ? Math.min(half - EDGE, p.x) : Math.max(half + EDGE, p.x);
  }
  return w;
}

// --- one step ------------------------------------------------------------------------------

export function stepFlag(
  world: FlagWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  startedAt: number,
): FlagWorld {
  if (world.done) return world;
  const w: FlagWorld = {
    ...world,
    flags: { red: { ...world.flags.red }, blue: { ...world.flags.blue } },
    players: Object.fromEntries(Object.entries(world.players).map(([id, p]) => [id, { ...p }])),
    score: { ...world.score },
    events: world.events.filter((e) => at - e.at < 4000),
    hits: world.hits.filter((e) => at - e.at < 1500),
  };
  const all = Object.values(w.players);
  const top = flagSpeed(w.pitch.w);
  const help = { red: shortBy(world, 'red'), blue: shortBy(world, 'blue') };

  for (const p of all) {
    const bot = isBotId(p.id);
    const raw = inputs[p.id];
    const inp = bot ? (raw ?? null) : liveInput(raw, at);
    p.asleep = !bot && isAsleepInput(raw, at, startedAt);
    const pressed = (inp?.f ?? 0) > p.fDone;
    const dashed = (inp?.u ?? 0) > p.uDone;
    p.fDone = Math.max(p.fDone, inp?.f ?? 0);
    p.uDone = Math.max(p.uDone, inp?.u ?? 0);
    if (p.outUntil !== null) {
      if (at < p.outUntil) continue;
      p.outUntil = null;
      p.pressUntil = 0;
      p.lockUntil = 0;
    }
    move(w, p, inp, top * (1 + FLAG_SHORT.speed * help[p.team] ** 2), dashed, at);
    // Pressed while the hand still rests: it tries again right after, nothing is swallowed.
    if (pressed) p.pressUntil = Math.max(at, p.lockUntil) + FLAG_PRESS_MS;
  }

  for (const p of all) {
    if (p.outUntil !== null) continue;
    const flag = w.flags[other(p.team)];
    const touching = !flag.holder && Math.hypot(p.x - flag.x, p.y - flag.y) <= FLAG_TOUCH;
    if (touching || (p.pressUntil && at >= p.lockUntil)) act(w, p, at);
  }
  for (const p of all) if (p.outUntil === null) score(w, p, at);

  if (!w.done && at >= w.until - STEP_MS / 2) {
    if (w.score.red !== w.score.blue) end(w, w.score.red > w.score.blue ? 'red' : 'blue');
    else if (!w.golden) {
      w.golden = true;
      w.until = at + FLAG_GOLDEN_SECONDS * 1000;
    } else end(w, null);
  }
  return w;
}

const end = (w: FlagWorld, winner: SoccerSide | null) => {
  w.done = true;
  w.winner = winner;
};

function move(
  w: FlagWorld,
  p: FlagPlayer,
  inp: RtInput | null,
  top: number,
  dashed: boolean,
  at: number,
) {
  const sx = inp?.x ?? 0;
  const sy = inp?.y ?? 0;
  const push = Math.min(1, Math.hypot(sx, sy));
  if (push > 0.08) p.dir = Math.atan2(sy, sx);
  if (dashed) p.dashWant = at + FLAG_DASH.bufferMs;
  if (at <= (p.dashWant ?? 0) && at >= p.dashReadyAt) {
    p.dashWant = 0;
    p.dashUntil = at + FLAG_DASH.ms;
    p.dashReadyAt = at + FLAG_DASH.cooldownMs;
  }
  const carrying = w.flags[other(p.team)].holder === p.id;
  const speed = top * (carrying ? FLAG_CARRY_SPEED : 1);
  if (at < p.dashUntil) {
    p.vx = Math.cos(p.dir) * speed * FLAG_DASH.speed;
    p.vy = Math.sin(p.dir) * speed * FLAG_DASH.speed;
  } else {
    const k = 1 - Math.exp(-STEP_S / GRIP);
    // Out of a dash at once: never faster than a run without it.
    const now = Math.hypot(p.vx, p.vy);
    if (now > speed) {
      p.vx *= speed / now;
      p.vy *= speed / now;
    }
    const f = push > 0.08 ? speed * push : 0;
    p.vx += (Math.cos(p.dir) * f - p.vx) * k;
    p.vy += (Math.sin(p.dir) * f - p.vy) * k;
  }
  p.x += p.vx * STEP_S;
  p.y += p.vy * STEP_S;
  for (const b of w.bushes) pushOut(p, b.x, b.y, b.r + 0.9);
  // Nobody guards from inside their own circle.
  const own = w.flags[p.team];
  pushOut(p, own.x, own.y, FLAG_HOME_R + 0.6);
  p.x = Math.max(EDGE, Math.min(w.pitch.w - EDGE, p.x));
  p.y = Math.max(EDGE, Math.min(w.pitch.h - EDGE, p.y));

  const theirs = w.flags[other(p.team)];
  if (Math.hypot(p.x - theirs.x, p.y - theirs.y) < FLAG_HOME_R) {
    if (p.inSince === null)
      // Hopping out and in does not start the protection again.
      p.inSince = at - p.inLast > SHELTER_BACK_MS ? at : at - FLAG_SHELTER_MS;
    p.inLast = at;
  } else p.inSince = null;
}

function pushOut(p: FlagPlayer, x: number, y: number, r: number) {
  const dx = p.x - x;
  const dy = p.y - y;
  const d = Math.hypot(dx, dy);
  if (d >= r) return;
  const k = d > 1e-6 ? r / d : 0;
  p.x = k ? x + dx * k : x + r;
  p.y = k ? y + dy * k : y;
}

/** Whom `p` would catch now: the nearest enemy in reach, in p's half, not protected. */
export function preyOf(w: FlagWorld, p: FlagPlayer, at: number): FlagPlayer | null {
  let best: FlagPlayer | null = null;
  let near = FLAG_REACH;
  for (const e of Object.values(w.players)) {
    if (e.team === p.team || e.outUntil !== null || isHome(e, w.pitch.w)) continue;
    const safe = safeUntil(e);
    if (safe !== null && at < safe) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d <= near) {
      near = d;
      best = e;
    }
  }
  return best;
}

/** May `p` pick up the enemy's flag now? */
export function flagInReach(w: FlagWorld, p: FlagPlayer): boolean {
  const f = w.flags[other(p.team)];
  return !f.holder && Math.hypot(p.x - f.x, p.y - f.y) <= FLAG_REACH;
}

const tell = (w: FlagWorld, at: number, kind: FlagEvent['kind'], p: FlagPlayer, to?: string) =>
  w.events.push({ at, kind, by: p.id, to, team: p.team, x: p.x, y: p.y });

function act(w: FlagWorld, p: FlagPlayer, at: number) {
  if (!isHome(p, w.pitch.w)) {
    if (flagInReach(w, p)) {
      w.flags[other(p.team)].holder = p.id;
      p.pressUntil = 0;
      tell(w, at, 'taken', p);
    } else if (at >= p.pressUntil) p.pressUntil = 0;
    return;
  }
  const e = preyOf(w, p, at);
  if (!e) {
    if (at < p.pressUntil) return;
    p.pressUntil = 0;
    p.lockUntil = at + FLAG_MISS_LOCK_MS;
    tell(w, at, 'miss', p);
    return;
  }
  p.pressUntil = 0;
  p.catches += 1;
  p.dir = Math.atan2(e.y - p.y, e.x - p.x);
  w.hits.push({ at, by: p.id, to: e.id, x: e.x, y: e.y, power: 1 });
  const own = w.flags[p.team];
  const saved = own.holder === e.id;
  if (saved) own.holder = null;
  w.events.push({
    at,
    kind: saved ? 'saved' : 'caught',
    by: p.id,
    to: e.id,
    team: p.team,
    x: e.x,
    y: e.y,
  });
  // Back from the far edge of their own half, on their own lane.
  e.outUntil =
    at +
    outSeconds(Object.keys(w.players).length) * 1000 * (1 - FLAG_SHORT.out * shortBy(w, e.team));
  e.x = e.team === 'red' ? EDGE + 0.6 : w.pitch.w - EDGE - 0.6;
  e.y = w.pitch.h * (0.12 + 0.76 * (((e.seat * 5) % 9) / 8));
  e.vx = 0;
  e.vy = 0;
  e.dir = e.team === 'red' ? 0 : Math.PI;
  e.inSince = null;
  e.pressUntil = 0;
  e.dashUntil = 0;
}

function score(w: FlagWorld, p: FlagPlayer, at: number) {
  const flag = w.flags[other(p.team)];
  if (w.done || flag.holder !== p.id || !isHome(p, w.pitch.w)) return;
  flag.holder = null;
  p.flags += 1;
  w.score[p.team] += 1;
  tell(w, at, 'point', p);
  if (w.golden || w.score[p.team] >= FLAG_WIN_SCORE) end(w, p.team);
}

// --- the result --------------------------------------------------------------------------------

export function flagPoints(w: FlagWorld, id: string): number {
  const p = w.players[id];
  if (!p) return 0;
  const won = w.done
    ? w.winner
    : w.score.red === w.score.blue
      ? null
      : w.score.red > w.score.blue
        ? 'red'
        : 'blue';
  return (
    p.flags * FLAG_POINTS.flag +
    p.catches * FLAG_POINTS.catch +
    (won === p.team ? FLAG_POINTS.win : 0)
  );
}
