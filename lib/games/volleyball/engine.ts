import {
  MINI_TICK_HZ,
  VOLLEY_ACCEL_S,
  VOLLEY_BLOCK,
  VOLLEY_DEPTH,
  VOLLEY_FLIGHT,
  VOLLEY_GRAVITY,
  VOLLEY_HALF,
  VOLLEY_JUMP,
  VOLLEY_NET,
  VOLLEY_PACE,
  VOLLEY_POINT_SECONDS,
  VOLLEY_POINTS,
  VOLLEY_PRESS_TICKS,
  VOLLEY_REACH,
  VOLLEY_SCORE,
  VOLLEY_SECONDS,
  VOLLEY_SERVE_SECONDS,
  VOLLEY_SPEED,
  VOLLEY_SLOW,
  VOLLEY_SPIKE,
  VOLLEY_SPIKE_REACH,
} from '@/lib/economy/config';
import { isBotId } from '@/lib/evening/games';
import { BTN_A, isAsleepInput, liveInput, RtInput, StepRandom } from '@/lib/minigames/core';
import { other, splitTeams } from '@/lib/minigames/teams';
import type {
  SoccerSide,
  VolleyAct,
  VolleyHint,
  VolleyMoment,
  VolleyPlay,
  VolleyPoint,
} from '@/lib/protocol/minigames';

/**
 * Stage 22: volleyball. The net stands at x = 0, red plays on the left. Lengths in metres.
 *
 * The ball always flies a real arc to a spot inside the court, so everybody can see at once
 * where it will come down; nothing ever goes out or into the net. What is hard is being
 * there. The big button passes to a team mate or over the net, the other one jumps: at the
 * net it blocks, under a team mate's pass it hits the ball down.
 *
 * Kind to the thumbs: a press a little early waits for the ball; standing under it with the
 * button down, the feet find the exact spot by themselves and the stick only aims; and a
 * jump pressed early waits for the right moment.
 */

const DT = 1 / MINI_TICK_HZ;
const G = VOLLEY_GRAVITY;
/** The height a standing player takes the ball at, and the lowest a jumping one does. */
const HANDS = 1.75;
const LOW_AIR = 2;
/** Ticks from the feet leaving the sand to the hit. */
const TO_HIT = 9;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Which way is forward (toward the net) for a team. */
export const ahead = (t: SoccerSide) => (t === 'red' ? 1 : -1);

export interface Volleyer {
  id: string;
  seat: number;
  team: SoccerSide;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  /** Ticks left in the air, of a press of the big button, of a waiting jump, of a dive. */
  air: number;
  press: number;
  wantJump: number;
  down: number;
  /** Under the ball with the button down: the stick aims now. */
  lock: boolean;
  /** The stick, as last seen. */
  sx: number;
  sy: number;
  act: VolleyAct | null;
  actAt: number;
  fDone: number;
  uDone: number;
  spikes: number;
  blocks: number;
  assists: number;
  saves: number;
  aces: number;
  asleep: boolean;
}

export interface VolleyBall {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Its own gravity: a slow ball flies the same arc in more time. */
  g?: number;
  spike: boolean;
}

export interface VolleyWorld {
  rs: number;
  court: { half: number; depth: number };
  moment: VolleyMoment;
  momentUntil: number;
  players: Record<string, Volleyer>;
  ball: VolleyBall;
  land: { x: number; y: number; at: number } | null;
  launchedAt: number;
  /** Ticks since the last launch. */
  flown: number;
  /** What sent the ball on its way. */
  sent: VolleyAct | null;
  forId: string | null;
  server: string | null;
  /** Whose turn it is to serve next, by team. */
  turn: Record<SoccerSide, number>;
  touches: number;
  lastBy: string | null;
  /** The one before, for the assist. */
  before: string | null;
  side: SoccerSide;
  score: Record<SoccerSide, number>;
  lastPoint: VolleyPoint | null;
  winner: SoccerSide | null;
  crossings: number;
  until: number;
  done: boolean;
  plays: VolleyPlay[];
}

export function volleyCourt(players: number) {
  const half = VOLLEY_HALF[clamp(Math.ceil(players / 2) - 1, 0, VOLLEY_HALF.length - 1)];
  return { half, depth: r3(half * VOLLEY_DEPTH) };
}

export const jumpZ = (left: number) => {
  if (left <= 0) return 0;
  const p = left / VOLLEY_JUMP.ticks;
  return 4 * VOLLEY_JUMP.height * p * (1 - p);
};

/** Seconds until the ball comes down through this height; null when it never does. */
export function fallsTo(b: Pick<VolleyBall, 'z' | 'vz' | 'g'>, h: number): number | null {
  const g = b.g ?? G;
  const d = b.vz * b.vz - 2 * g * (h - b.z);
  if (d < 0) return null;
  const t = (b.vz + Math.sqrt(d)) / g;
  return t >= 0 ? t : null;
}
const along = (b: VolleyBall, t: number) => ({ x: b.x + b.vx * t, y: b.y + b.vy * t });

/** Where a team stands before a serve: `i` of `n`, on red's half. */
function homeSpot(court: VolleyWorld['court'], i: number, n: number) {
  const { half, depth } = court;
  if (n === 1) return { x: -half * 0.55, y: depth / 2 };
  if (n === 2) return { x: -half * (i ? 0.62 : 0.4), y: depth * (i ? 0.7 : 0.3) };
  return { x: -half * (i % 2 ? 0.3 : 0.72), y: (depth * (i + 0.5)) / n };
}

export function homeOf(w: Pick<VolleyWorld, 'court' | 'players'>, p: Volleyer) {
  const team = Object.values(w.players)
    .filter((o) => o.team === p.team)
    .sort((a, b) => a.seat - b.seat);
  const s = homeSpot(w.court, team.indexOf(p), team.length);
  return { x: p.team === 'red' ? s.x : -s.x, y: s.y };
}

export function lineUp(world: VolleyWorld): VolleyWorld {
  const players = Object.fromEntries(
    Object.entries(world.players).map(([id, p]) => [
      id,
      { ...p, ...homeOf(world, p), vx: 0, vy: 0, dir: p.team === 'red' ? 0 : Math.PI },
    ]),
  );
  return { ...world, players };
}

export function newVolleyWorld(ids: string[], at: number, seed: number): VolleyWorld {
  const w: VolleyWorld = {
    rs: seed | 0,
    court: volleyCourt(ids.length),
    moment: 'serve',
    momentUntil: at,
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
          air: 0,
          press: 0,
          wantJump: 0,
          down: 0,
          lock: false,
          sx: 0,
          sy: 0,
          act: null,
          actAt: 0,
          fDone: 0,
          uDone: 0,
          spikes: 0,
          blocks: 0,
          assists: 0,
          saves: 0,
          aces: 0,
          asleep: false,
        },
      ]),
    ),
    ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spike: false },
    land: null,
    launchedAt: 0,
    flown: 0,
    sent: null,
    forId: null,
    server: null,
    turn: { red: 0, blue: 0 },
    touches: 0,
    lastBy: null,
    before: null,
    side: 'red',
    score: { red: 0, blue: 0 },
    lastPoint: null,
    winner: null,
    crossings: 0,
    until: at,
    done: false,
    plays: [],
  };
  return lineUp(splitTeams(w));
}

export function startVolleyWorld(world: VolleyWorld, at: number): VolleyWorld {
  const rand = new StepRandom(world.rs);
  const team: SoccerSide = rand.r() < 0.5 ? 'red' : 'blue';
  const w = copy({ ...lineUp(world), rs: rand.rs, until: at + VOLLEY_SECONDS * 1000 }, at);
  toServe(w, team, at);
  return w;
}

const copy = (w: VolleyWorld, at: number): VolleyWorld => ({
  ...w,
  players: Object.fromEntries(Object.entries(w.players).map(([id, p]) => [id, { ...p }])),
  ball: { ...w.ball },
  score: { ...w.score },
  turn: { ...w.turn },
  plays: w.plays.filter((e) => at - e.at < 2500),
});

/** The next server of the team stands behind the line with the ball. */
function toServe(w: VolleyWorld, team: SoccerSide, at: number) {
  const all = Object.values(w.players).filter((p) => p.team === team);
  const awake = all.filter((p) => !p.asleep);
  const list = (awake.length ? awake : all).sort((a, b) => a.seat - b.seat);
  const p = list[w.turn[team] % list.length];
  w.turn[team] += 1;
  w.moment = 'serve';
  w.momentUntil = at + VOLLEY_SERVE_SECONDS * 1000;
  w.server = p?.id ?? null;
  w.side = team;
  w.touches = 0;
  w.crossings = 0;
  w.lastBy = null;
  w.before = null;
  w.forId = null;
  w.land = null;
  w.sent = null;
  for (const o of Object.values(w.players)) {
    o.press = 0;
    o.wantJump = 0;
    o.lock = false;
  }
  if (p) {
    p.x = -ahead(team) * (w.court.half + 0.5);
    p.y = clamp(p.y, w.court.depth * 0.2, w.court.depth * 0.8);
    holdBall(w, p);
  }
}

function holdBall(w: VolleyWorld, p: Volleyer) {
  const a = ahead(p.team);
  w.ball = { x: p.x + a * 0.45, y: p.y, z: 1.25, vx: 0, vy: 0, vz: 0, spike: false };
}

/** Is this score a win for the one with `a` points? */
export const wins = (a: number, b: number) =>
  a >= VOLLEY_SCORE.cap || (a >= VOLLEY_SCORE.to && a - b >= VOLLEY_SCORE.lead);

export function matchPoint(w: Pick<VolleyWorld, 'score' | 'done'>): SoccerSide | null {
  if (w.done) return null;
  const { red, blue } = w.score;
  if (wins(red + 1, blue)) return red >= blue || !wins(blue + 1, red) ? 'red' : 'blue';
  return wins(blue + 1, red) ? 'blue' : null;
}

/** How much slower than full speed the ball flies: 1.25 at the first serve, down to 1. */
export function slowness(w: Pick<VolleyWorld, 'until'>, at: number): number {
  const played = at - (w.until - VOLLEY_SECONDS * 1000);
  return 1 + VOLLEY_SLOW.extra * (1 - clamp(played / (VOLLEY_SLOW.seconds * 1000), 0, 1));
}

/** Sends the ball from where it is to (x, y) on the sand in `t` seconds, over the net. */
function launch(
  w: VolleyWorld,
  at: number,
  to: { x: number; y: number },
  t: number,
  how: { kind: VolleyAct; by: Volleyer; over: boolean; spike?: boolean },
) {
  const b = w.ball;
  const { half, depth } = w.court;
  const x = clamp(to.x, -half + 0.35, half - 0.35);
  const y = clamp(to.y, 0.35, depth - 0.35);
  const slow = slowness(w, at);
  let vz = 0;
  for (let k = 0; k < 40; k++, t += 0.04) {
    vz = (G * t * t) / 2 / t - b.z / t;
    if (!how.over || b.x * x >= 0) break;
    const s = (t * -b.x) / (x - b.x);
    if (b.z + vz * s - (G * s * s) / 2 >= VOLLEY_NET + 0.22) break;
  }
  // The same arc, only slower.
  t *= slow;
  w.ball = {
    ...b,
    vx: (x - b.x) / t,
    vy: (y - b.y) / t,
    vz: vz / slow,
    g: G / (slow * slow),
    spike: !!how.spike,
  };
  w.land = { x: r3(x), y: r3(y), at: Math.round(at + t * 1000) };
  w.launchedAt = at;
  w.flown = 0;
  w.sent = how.kind;
  const p = how.by;
  w.before = w.lastBy;
  w.lastBy = p.id;
  p.act = how.kind;
  p.actAt = at;
  p.press = 0;
  p.lock = false;
  if (how.over) {
    w.side = other(p.team);
    w.touches = 0;
    w.crossings += 1;
    w.forId = null;
  } else {
    w.side = p.team;
    w.touches += 1;
  }
  w.plays.push({
    at,
    kind: how.kind,
    by: p.id,
    team: p.team,
    x: r3(b.x),
    y: r3(b.y),
    z: r3(b.z),
  });
}

const pace = (w: VolleyWorld) =>
  Math.max(VOLLEY_PACE.least, 1 - VOLLEY_PACE.step * Math.max(0, w.crossings - 1));

/** What the big button would do for `p` with the stick where it is. */
export function passPlan(w: VolleyWorld, p: Volleyer): { kind: 'set' | 'over'; to: string | null } {
  if (w.touches >= 2) return { kind: 'over', to: null };
  const mag = Math.hypot(p.sx, p.sy);
  if (mag > 0.35 && (p.sx * ahead(p.team)) / mag > 0.6) return { kind: 'over', to: null };
  const mates = Object.values(w.players).filter(
    (o) => o.team === p.team && o.id !== p.id && !o.asleep,
  );
  // Alone: up for yourself first, and then it can be hit down.
  if (!mates.length)
    return w.touches === 0 ? { kind: 'set', to: p.id } : { kind: 'over', to: null };
  const worth = (o: Volleyer) => {
    if (mag > 0.35) {
      const d = Math.hypot(o.x - p.x, o.y - p.y) || 1;
      return ((o.x - p.x) * p.sx + (o.y - p.y) * p.sy) / d / mag;
    }
    return -Math.abs(o.x);
  };
  return { kind: 'set', to: mates.reduce((a, b) => (worth(b) > worth(a) ? b : a)).id };
}

function pass(w: VolleyWorld, p: Volleyer, at: number, rand: StepRandom, kind: VolleyAct) {
  const { half, depth } = w.court;
  const plan = passPlan(w, p);
  if (plan.kind === 'over') {
    const a = ahead(p.team);
    const aim = p.lock || kind === 'over';
    const to = {
      x: a * half * clamp(0.62 + (aim ? p.sx * a * 0.12 : 0) + rand.range(-0.14, 0.14), 0.3, 0.92),
      y:
        aim && Math.abs(p.sy) > 0.25
          ? depth * (0.5 + p.sy * 0.4)
          : depth * clamp(p.y / depth + rand.range(-0.2, 0.2), 0.12, 0.88),
    };
    const far = Math.hypot(to.x - w.ball.x, to.y - w.ball.y);
    const t = (VOLLEY_FLIGHT.over + far * VOLLEY_FLIGHT.perMetre) * pace(w);
    launch(w, at, to, t, { kind: kind === 'set' ? 'over' : kind, by: p, over: true });
    return;
  }
  // To the mate's lane, and in front of the net, where it can be hit.
  const m = w.players[plan.to!];
  const a = ahead(p.team);
  const deep = clamp(Math.abs(m.x) * 0.45 + 0.9, 1.5, half * 0.5);
  const to = {
    x: -a * deep,
    y: clamp(m.y + m.vy * 0.25 + (m.id === p.id ? 0 : rand.range(-0.3, 0.3)), 0.8, depth - 0.8),
  };
  w.forId = m.id;
  launch(w, at, to, kind === 'save' || kind === 'dive' ? VOLLEY_FLIGHT.save : VOLLEY_FLIGHT.set, {
    kind,
    by: p,
    over: false,
  });
}

/** A team mate's ball that `p` could still hit from the air: when, and where. */
export function attackFor(w: VolleyWorld, p: Volleyer) {
  if (w.moment !== 'rally' || w.side !== p.team || w.touches < 1 || !w.land) return null;
  const t = fallsTo(w.ball, VOLLEY_SPIKE.height) ?? fallsTo(w.ball, 2.4);
  if (t === null) return null;
  const at = along(w.ball, t);
  return Math.hypot(at.x - p.x, at.y - p.y) < 3 ? { t, ...at } : null;
}

/** The other team is about to hit from the air, and `p` stands at the net. */
export function blockFor(w: VolleyWorld, p: Volleyer) {
  if (w.moment !== 'rally' || w.side === p.team || w.touches < 1 || !w.land) return null;
  if (Math.abs(p.x) > VOLLEY_BLOCK.net + 0.4) return null;
  const t = fallsTo(w.ball, VOLLEY_SPIKE.height);
  return t === null ? null : { t, ...along(w.ball, t) };
}

/** Is it this player's ball? The one it was passed to, or the nearest to where it lands. */
export function ballOwner(w: VolleyWorld): string | null {
  if (w.moment !== 'rally' || !w.land) return null;
  if (w.forId && w.players[w.forId]) return w.forId;
  let best: string | null = null;
  let near = Infinity;
  for (const p of Object.values(w.players)) {
    if (p.team !== w.side || p.asleep) continue;
    const d = Math.hypot(p.x - w.land.x, p.y - w.land.y);
    if (d < near) {
      near = d;
      best = p.id;
    }
  }
  return best;
}

export function volleyHint(w: VolleyWorld, id: string): VolleyHint {
  const p = w.players[id];
  if (!p) return { big: 'set', to: null, mine: false, jump: null };
  if (w.moment === 'serve' && w.server === id)
    return { big: 'serve', to: null, mine: true, jump: null };
  const plan =
    w.side === p.team && w.moment === 'rally' ? passPlan(w, p) : { kind: 'set' as const, to: null };
  return {
    big: plan.kind,
    to: plan.to,
    mine: ballOwner(w) === id,
    jump: attackFor(w, p) ? 'attack' : Math.abs(p.x) <= VOLLEY_BLOCK.net ? 'block' : null,
  };
}

function run(w: VolleyWorld, p: Volleyer, tx: number, ty: number) {
  const dx = tx - p.vx;
  const dy = ty - p.vy;
  const d = Math.hypot(dx, dy);
  const max = (VOLLEY_SPEED / (p.air > 0 ? 0.5 : VOLLEY_ACCEL_S)) * DT;
  const k = d <= max ? 1 : max / d;
  p.vx += dx * k;
  p.vy += dy * k;
  p.x += p.vx * DT;
  p.y += p.vy * DT;
  const { half, depth } = w.court;
  p.x = p.team === 'red' ? clamp(p.x, -half - 0.9, -0.5) : clamp(p.x, 0.5, half + 0.9);
  p.y = clamp(p.y, -0.4, depth + 0.4);
}

/** Straight to a spot, slowing down into it. */
function glide(w: VolleyWorld, p: Volleyer, x: number, y: number, top = VOLLEY_SPEED) {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = Math.hypot(dx, dy);
  const v = Math.min(top, d / DT / 3);
  run(w, p, d > 0.02 ? (dx / d) * v : 0, d > 0.02 ? (dy / d) * v : 0);
}

/** Players of one team make room for each other. */
function apart(w: VolleyWorld) {
  const all = Object.values(w.players);
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.team !== b.team) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y || 0.01;
      const d = Math.hypot(dx, dy);
      if (d >= 0.8) continue;
      const k = ((0.8 - d) / d) * 0.2;
      a.x -= dx * k;
      a.y -= dy * k;
      b.x += dx * k;
      b.y += dy * k;
    }
}

export function warmUpVolley(
  world: VolleyWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
): VolleyWorld {
  if (!Object.keys(inputs).length) return world;
  const w = copy(world, at);
  for (const p of Object.values(w.players)) {
    const inp = liveInput(inputs[p.id], at);
    p.fDone = Math.max(p.fDone, inp?.f ?? 0);
    if ((inp?.u ?? 0) > p.uDone) {
      p.uDone = inp!.u!;
      if (!p.air) p.air = VOLLEY_JUMP.ticks;
    }
    p.air = Math.max(0, p.air - 1);
    steer(w, p, inp);
  }
  apart(w);
  return w;
}

function steer(w: VolleyWorld, p: Volleyer, inp: RtInput | null) {
  const sx = inp?.x ?? 0;
  const sy = inp?.y ?? 0;
  const mag = Math.min(1, Math.hypot(sx, sy));
  if (mag > 0.08) p.dir = r3(Math.atan2(sy, sx));
  const top = VOLLEY_SPEED * (p.down > 0 ? 0.25 : 1) * (mag > 0.08 ? mag : 0);
  // In the air without a stick the jump carries on.
  if (p.air > 0 && mag <= 0.08) run(w, p, p.vx * 0.96, p.vy * 0.96);
  else run(w, p, Math.cos(p.dir) * top, Math.sin(p.dir) * top);
}

export function stepVolley(
  world: VolleyWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  since: number,
): VolleyWorld {
  if (world.done) return world;
  const w = copy(world, at);
  const all = Object.values(w.players);
  const rand = new StepRandom(world.rs);
  w.flown += 1;
  // The server left the game with the ball in hand: the next one takes it.
  if (w.moment === 'serve' && !w.players[w.server ?? '']) toServe(w, w.side, at);

  // --- buttons and feet ---------------------------------------------------------------------
  for (const p of all) {
    const bot = isBotId(p.id);
    const raw = inputs[p.id];
    const inp = bot ? (raw ?? null) : liveInput(raw, at);
    p.asleep = !bot && isAsleepInput(raw, at, since);
    p.sx = inp?.x ?? 0;
    p.sy = inp?.y ?? 0;
    const pressed = (inp?.f ?? 0) > p.fDone;
    const jumped = (inp?.u ?? 0) > p.uDone;
    p.fDone = Math.max(p.fDone, inp?.f ?? 0);
    p.uDone = Math.max(p.uDone, inp?.u ?? 0);
    p.press = Math.max(0, p.press - 1);
    p.down = Math.max(0, p.down - 1);
    p.air = Math.max(0, p.air - 1);
    p.wantJump = Math.max(0, p.wantJump - 1);
    if (pressed) p.press = VOLLEY_PRESS_TICKS;
    // A thumb that stays down keeps asking.
    else if ((inp?.b ?? 0) & BTN_A) p.press = Math.max(p.press, 2);
    if (jumped) p.wantJump = VOLLEY_JUMP.waitTicks;

    if (w.moment === 'point') {
      p.press = 0;
      p.wantJump = 0;
      // The last part of the pause: back to the places.
      if (w.momentUntil - at < 1500) {
        const h = homeOf(w, p);
        glide(w, p, h.x, h.y, VOLLEY_SPEED * 0.9);
      } else run(w, p, 0, 0);
      continue;
    }
    if (w.moment === 'serve' && p.id === w.server) {
      // Along the line, and the stick aims.
      p.dir = p.team === 'red' ? 0 : Math.PI;
      run(w, p, 0, 0);
      p.x = -ahead(p.team) * (w.court.half + 0.5);
      holdBall(w, p);
      if (p.press || p.wantJump || p.asleep || at >= w.momentUntil) serve(w, p, at, rand);
      continue;
    }

    const attack = attackFor(w, p);
    const block = attack ? null : blockFor(w, p);
    if (p.wantJump && p.air === 0) {
      const wait = attack ?? block;
      // Early: the feet wait for the moment. Late, or no ball at all: up now.
      const ticks = wait ? wait.t * MINI_TICK_HZ : 0;
      if (!wait || ticks <= TO_HIT) {
        p.air = VOLLEY_JUMP.ticks;
        p.wantJump = 0;
        p.lock = false;
      }
    }
    // On the way to a hit: straight to where the ball will be.
    if (attack && (p.wantJump || p.air > 0)) {
      p.press = 0;
      glide(w, p, attack.x - ahead(p.team) * 0.25, attack.y);
      p.dir = p.team === 'red' ? 0 : Math.PI;
      continue;
    }
    // Under the ball with the button down: the feet find the spot, the stick aims.
    p.lock = false;
    if (p.press && p.air === 0 && w.moment === 'rally' && w.side === p.team && w.land) {
      const t = fallsTo(w.ball, HANDS);
      if (t !== null && t < 1.1) {
        const c = along(w.ball, t);
        const reach = w.ball.spike ? VOLLEY_SPIKE_REACH.stand : VOLLEY_REACH.stand + 0.25;
        if (Math.hypot(c.x - p.x, c.y - p.y) <= reach) {
          p.lock = true;
          p.press = Math.max(p.press, 2);
          glide(w, p, c.x, c.y);
          continue;
        }
      }
    }
    steer(w, p, inp);
  }
  apart(w);

  // --- the ball -----------------------------------------------------------------------------
  if (w.moment === 'rally') {
    const b = w.ball;
    const from = b.x;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    const g = b.g ?? G;
    b.z += b.vz * DT - (g * DT * DT) / 2;
    b.vz -= g * DT;
    if (!tryBlock(w, from, at, rand) && !tryHit(w, at, rand)) tryPass(w, at, rand);
    if (w.ball.z <= 0) floor(w, at);
  } else if (w.moment === 'point') {
    // It rolls to a stop on the sand.
    const b = w.ball;
    b.z = Math.max(0, b.z + b.vz * DT - (G * DT * DT) / 2);
    b.vz = b.z <= 0 ? (Math.abs(b.vz) > 1.5 ? -b.vz * 0.4 : 0) : b.vz - G * DT;
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.vx *= 0.94;
    b.vy *= 0.94;
    if (at >= w.momentUntil) {
      if (w.winner) {
        w.done = true;
        w.moment = 'done';
      } else toServe(w, w.lastPoint!.team, at);
    }
  }
  w.rs = rand.rs;
  for (const p of all) for (const k of ['x', 'y', 'vx', 'vy'] as const) p[k] = r3(p[k]);
  return w;
}

function serve(w: VolleyWorld, p: Volleyer, at: number, rand: StepRandom) {
  const { half, depth } = w.court;
  w.moment = 'rally';
  w.momentUntil = 0;
  w.ball.z = 2.3;
  const a = ahead(p.team);
  const far = Math.abs(p.sx) > 0.3 ? p.sx * a * 0.2 : rand.range(-0.12, 0.12);
  const to = {
    x: a * half * clamp(0.62 + far, 0.35, 0.9),
    y: depth * (0.5 + (Math.abs(p.sy) > 0.25 ? p.sy * 0.38 : rand.range(-0.25, 0.25))),
  };
  launch(w, at, to, VOLLEY_FLIGHT.serve, { kind: 'serve', by: p, over: true });
  w.crossings = 0;
}

/** Hands over the net as the ball crosses it. */
function tryBlock(w: VolleyWorld, from: number, at: number, rand: StepRandom): boolean {
  const b = w.ball;
  if (from === 0 || from * b.x > 0) return false;
  let best: Volleyer | null = null;
  for (const p of Object.values(w.players)) {
    if (p.team !== w.side || p.air <= 0 || Math.abs(p.x) > VOLLEY_BLOCK.net) continue;
    const z = jumpZ(p.air);
    if (z < 0.3 || b.z > VOLLEY_BLOCK.over + z) continue;
    const d = Math.abs(p.y - b.y);
    if (d <= VOLLEY_BLOCK.side && (!best || d < Math.abs(best.y - b.y))) best = p;
  }
  if (!best) return false;
  const { half, depth } = w.court;
  const a = ahead(best.team);
  b.x = -a * 0.12;
  const to = {
    x: a * half * rand.range(0.22, 0.5),
    y: clamp(b.y + best.sy * depth * 0.3 + rand.range(-0.8, 0.8), 0.4, depth - 0.4),
  };
  launch(w, at, to, VOLLEY_BLOCK.flight, { kind: 'block', by: best, over: true });
  best.blocks += 1;
  return true;
}

/** Up in the air under a team mate's pass: down it goes. */
function tryHit(w: VolleyWorld, at: number, rand: StepRandom): boolean {
  const b = w.ball;
  if (w.touches < 1 || b.vz >= 0 || b.z < LOW_AIR) return false;
  for (const p of Object.values(w.players)) {
    if (p.team !== w.side || p.air <= 0) continue;
    const z = jumpZ(p.air);
    if (z < 0.3 || b.z > z + 2.4) continue;
    if (Math.hypot(p.x - b.x, p.y - b.y) > VOLLEY_REACH.air) continue;
    // Near the top of the jump it is hit as high as can be.
    if (b.z > VOLLEY_SPIKE.height + 0.15 && p.air > 4) continue;
    const { half, depth } = w.court;
    const a = ahead(p.team);
    const to = {
      x: a * half * clamp(0.68 + p.sx * a * 0.22 + rand.range(-0.05, 0.05), 0.35, 0.94),
      y:
        Math.abs(p.sy) > 0.2
          ? depth * (0.5 + p.sy * 0.43)
          : clamp(b.y + rand.range(-0.5, 0.5), 0.5, depth - 0.5),
    };
    const far = Math.hypot(to.x - b.x, to.y - b.y);
    const t = Math.max(VOLLEY_SPIKE.min, (far / VOLLEY_SPIKE.speed) * pace(w));
    const setter = w.lastBy;
    launch(w, at, to, t, { kind: 'spike', by: p, over: true, spike: true });
    w.before = setter && setter !== p.id ? setter : null;
    return true;
  }
  return false;
}

function tryPass(w: VolleyWorld, at: number, rand: StepRandom): boolean {
  const b = w.ball;
  if (b.vz >= 0 || b.z > HANDS + 0.12 || w.flown < 5) return false;
  const reach = b.spike ? VOLLEY_SPIKE_REACH : VOLLEY_REACH;
  let best: { p: Volleyer; d: number } | null = null;
  for (const p of Object.values(w.players)) {
    if (p.team !== w.side || !p.press || p.air > 0) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    // Further away only a dive gets there, and only when the ball is low.
    if (d > reach.stand && (d > reach.dive || b.z > 1)) continue;
    if (!best || d < best.d) best = { p, d };
  }
  if (!best) return false;
  const { p, d } = best;
  const dive = d > reach.stand;
  if (dive) {
    p.dir = r3(Math.atan2(b.y - p.y, b.x - p.x));
    p.x = clamp(
      p.x + (b.x - p.x) * 0.6,
      ...((p.team === 'red' ? [-99, -0.5] : [0.5, 99]) as [number, number]),
    );
    p.y += (b.y - p.y) * 0.6;
    p.down = 16;
  }
  if (b.spike || dive) p.saves += 1;
  pass(w, p, at, rand, dive ? 'dive' : b.spike ? 'save' : 'set');
  return true;
}

function floor(w: VolleyWorld, at: number) {
  const b = w.ball;
  b.z = 0;
  const team: SoccerSide = b.x < 0 ? 'blue' : 'red';
  w.score[team] += 1;
  const by = w.lastBy ? (w.players[w.lastBy] ?? null) : null;
  const mine = by?.team === team ? by : null;
  let kind: VolleyPoint['kind'] = 'floor';
  let assist: string | null = null;
  if (mine && w.sent === 'spike') {
    kind = 'spike';
    mine.spikes += 1;
    if (w.before && w.players[w.before]?.team === team) {
      assist = w.before;
      w.players[assist].assists += 1;
    }
  } else if (mine && w.sent === 'block') kind = 'block';
  else if (mine && w.sent === 'serve') {
    kind = 'ace';
    mine.aces += 1;
  }
  w.lastPoint = { at, team, kind, by: mine?.id ?? null, assist };
  w.plays.push({ at, kind: 'floor', by: null, team, x: r3(b.x), y: r3(b.y), z: 0 });
  w.moment = 'point';
  w.momentUntil = at + VOLLEY_POINT_SECONDS * 1000;
  w.land = null;
  w.forId = null;
  const { red, blue } = w.score;
  if (wins(red, blue) || (at >= w.until && red > blue)) w.winner = 'red';
  else if (wins(blue, red) || (at >= w.until && blue > red)) w.winner = 'blue';
}

export function volleyPoints(w: VolleyWorld, id: string): number {
  const p = w.players[id];
  if (!p) return 0;
  const { red, blue } = w.score;
  const won = w.winner ?? (red === blue ? null : red > blue ? 'red' : 'blue');
  return (
    p.spikes * VOLLEY_POINTS.spike +
    p.blocks * VOLLEY_POINTS.block +
    p.aces * VOLLEY_POINTS.ace +
    p.assists * VOLLEY_POINTS.assist +
    p.saves * VOLLEY_POINTS.save +
    (won === p.team ? VOLLEY_POINTS.win : 0)
  );
}
