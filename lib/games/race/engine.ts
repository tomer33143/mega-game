import {
  MINI_TICK_HZ,
  RACE_ACCEL,
  RACE_ASSIST,
  RACE_BOLT_REACH,
  RACE_BOLT_SECONDS,
  RACE_BOOST,
  RACE_BRAKE,
  RACE_BUMP_KEEP,
  RACE_CAR_RADIUS,
  RACE_COAST,
  RACE_DEFAULT_COUNT,
  RACE_DISTANCE,
  RACE_GRACE_SECONDS,
  RACE_GRASS,
  RACE_GRID_SECONDS,
  RACE_GRIP_LOSS,
  RACE_MAX_SECONDS,
  RACE_SWAP,
  RACE_TABLE_SECONDS,
  RACE_TOP,
  RACE_TURN,
  RACE_WALL_DRAG,
  RACE_WIN_BONUS,
  RACE_WRONG_DEG,
} from '@/lib/economy/config';
import {
  BTN_A,
  BTN_B,
  isAsleepInput,
  liveInput,
  pointSegDist2,
  wrapAngle,
  type RtInput,
} from '@/lib/minigames/core';
import type { MiniHit, RaceMoment } from '@/lib/protocol/minigames';
import { seededRng, shuffle } from '@/lib/random';
import { getTrack, locate, pointAt, type Track } from './track';
import { drop, without } from '@/lib/games/leave';
import { TRACKS } from './tracks';

/**
 * Stage 17: the race. The wheel says where on the screen to go, not how much to turn: the car
 * turns toward it by itself, faster when slow (`turnRate`). One pedal is gas, one is brake,
 * and a boost pushes without the gas. A car turning hard loses a little speed, so gas all
 * the way round still works; braking before a tight bend is what wins.
 *
 * `drive` takes the time to move, so the TV can also run it for the few milliseconds since
 * the last step and draw every car where it is right now (`predict`).
 *
 * There are no gates to miss. The walls (`keepIn`) let nobody from one stretch of road to
 * another, so a lap is the way driven along the road: `track` adds up every step, back and
 * forth over the finish comes to nothing, and no way of driving a lap can lose it.
 */

export const DT = 1 / MINI_TICK_HZ;
const ticks = (seconds: number) => Math.round(seconds * MINI_TICK_HZ);

export interface Car {
  id: string;
  seat: number;
  x: number;
  y: number;
  dir: number;
  speed: number;
  /** How hard it turns now, −1..1, and where the wheel points (null: nowhere yet). */
  steer: number;
  aim: number | null;
  brake: boolean;
  /** Ticks of boost left. */
  boost: number;
  charges: number;
  /** Boost presses handled (the phone sends a counter, so a lost packet loses nothing). */
  fDone: number;
  /** Index of the nearest point of the track. */
  at: number;
  laps: number;
  progress: number;
  grass: boolean;
  wrongFor: number;
  /** Rubbing along a wall. */
  wall: boolean;
  asleep: boolean;
  finished: number | null;
  gained: number;
  points: number;
  wins: number;
}

export interface RaceWorld {
  /** Track ids of every race, and which one is on (1-based). */
  tracks: string[];
  race: number;
  races: number;
  picked: boolean;
  /** Races that ended. */
  ended: number;
  moment: RaceMoment;
  /** Ticks into the moment, and host time it ends. */
  tick: number;
  momentUntil: number;
  graceTick: number | null;
  cars: Record<string, Car>;
  /** Ticks until each bolt is back (0: there). */
  bolts: number[];
  /** The live table as shown: rows swap only when the gap is real (`RACE_SWAP`). */
  order: string[];
  hold: Record<string, number>;
  hits: MiniHit[];
}

export const lapsOf = (t: Track): number => Math.max(3, Math.round(RACE_DISTANCE / t.length));
export const trackOf = (w: RaceWorld): Track => getTrack(w.tracks[w.race - 1]);

/** Ten tracks in a random order, no two of the same look in a row where possible. */
export function drawTracks(seed: number): string[] {
  const left = shuffle(TRACKS, seededRng(seed));
  const out = [left.shift()!];
  while (left.length) {
    const i = left.findIndex((t) => t.theme !== out[out.length - 1].theme);
    out.push(left.splice(Math.max(0, i), 1)[0]);
  }
  return out.map((t) => t.id);
}

export function newRaceWorld(ids: string[], seed: number): RaceWorld {
  const order = shuffle(ids, seededRng(seed + 1));
  const w: RaceWorld = {
    tracks: drawTracks(seed),
    race: 1,
    races: RACE_DEFAULT_COUNT,
    picked: false,
    ended: 0,
    moment: 'grid',
    tick: 0,
    momentUntil: 0,
    graceTick: null,
    cars: Object.fromEntries(
      ids.map((id, seat): [string, Car] => [
        id,
        {
          id,
          seat,
          x: 0,
          y: 0,
          dir: 0,
          speed: 0,
          steer: 0,
          aim: null,
          brake: false,
          boost: 0,
          charges: 0,
          fDone: 0,
          at: 0,
          laps: 0,
          progress: 0,
          grass: false,
          wrongFor: 0,
          wall: false,
          asleep: false,
          finished: null,
          gained: 0,
          points: 0,
          wins: 0,
        },
      ]),
    ),
    bolts: [],
    order,
    hold: {},
    hits: [],
  };
  return toGrid(w, order, 0);
}

/** Two by two behind the line, everyone still, no charges. */
function toGrid(w: RaceWorld, order: string[], at: number): RaceWorld {
  const t = getTrack(w.tracks[w.race - 1]);
  const cars = { ...w.cars };
  order.forEach((id, i) => {
    const lat = (i % 2 ? 1 : -1) * t.def.width * 0.21;
    const p = pointAt(t, t.length - 1.3 - i * 1.05, lat);
    const where = locate(t, p.x, p.y);
    cars[id] = {
      ...cars[id],
      x: p.x,
      y: p.y,
      dir: p.dir,
      speed: 0,
      steer: 0,
      aim: null,
      brake: false,
      boost: 0,
      charges: 0,
      at: where.i,
      laps: 0,
      progress: where.s - t.length,
      grass: false,
      wrongFor: 0,
      wall: false,
      finished: null,
      gained: 0,
    };
  });
  return {
    ...w,
    moment: 'grid',
    tick: 0,
    momentUntil: at + RACE_GRID_SECONDS * 1000,
    graceTick: null,
    cars,
    bolts: t.bolts.map(() => 0),
    order: [...order],
    hold: {},
    hits: [],
  };
}

export const startRaceWorld = (w: RaceWorld, at: number): RaceWorld => toGrid(w, w.order, at);

/** What a driver does: where the wheel points (null: straight on) and the two pedals. */
export interface Controls {
  aim: number | null;
  gas: boolean;
  brake: boolean;
}

export function controlsOf(input: RtInput | null): Controls {
  if (!input) return { aim: null, gas: false, brake: false };
  return {
    aim: Math.hypot(input.x, input.y) > 0.2 ? Math.atan2(input.y, input.x) : null,
    gas: !!(input.b & BTN_A),
    brake: !!(input.b & BTN_B),
  };
}

/** How fast this car may go now; `turning` is 0..1 of the hardest it can turn. */
export function speedCap(turning: number, grass: boolean, boost: boolean): number {
  return (
    RACE_TOP *
    (1 - Math.abs(turning) * RACE_GRIP_LOSS) *
    (grass ? RACE_GRASS : 1) *
    (boost ? RACE_BOOST.factor : 1)
  );
}

/** Radians per second a car turns at this speed. */
export function turnRate(speed: number): number {
  const k = Math.max(0, Math.min(1, (speed - RACE_TURN.from) / (RACE_TOP - RACE_TURN.from)));
  return RACE_TURN.slow + (RACE_TURN.fast - RACE_TURN.slow) * k;
}

type Body = Pick<Car, 'x' | 'y' | 'dir' | 'speed' | 'steer' | 'boost' | 'grass' | 'wall'> & {
  at?: number;
};

/** Where the car really heads: the wheel, pulled a little to the road when it is close. */
function heading(c: Body, aim: number, t: Track): number {
  const here = locate(t, c.x, c.y, c.at);
  // A bit ahead, and a bit nearer the middle than now: off the edge before it is grass.
  const goal = pointAt(t, here.s + RACE_ASSIST.look + c.speed * 0.12, here.lat * 0.7);
  const off = wrapAngle(Math.atan2(goal.y - c.y, goal.x - c.x) - aim);
  const far = Math.abs(off) / ((RACE_ASSIST.deg * Math.PI) / 180);
  return far >= 1 ? aim : aim + off * RACE_ASSIST.pull * (1 - far * far);
}

/** Moves a car alone on the track for `dt` seconds: turn, speed, way (no laps). */
export function drive(c: Body, ctl: Controls, t: Track, dt = DT): void {
  let turning = 0;
  if (ctl.aim !== null && dt > 0) {
    const most = turnRate(c.speed) * dt;
    const want = wrapAngle(heading(c, ctl.aim, t) - c.dir) * (1 - Math.exp(-RACE_TURN.snap * dt));
    const turn = Math.max(-most, Math.min(most, want));
    c.dir = wrapAngle(c.dir + turn);
    turning = turn / most;
  }
  c.steer = turning;
  const boost = c.boost > 0;
  const cap = speedCap(turning, c.grass, boost);
  if (ctl.brake) c.speed = Math.max(0, c.speed - RACE_BRAKE * dt);
  else if (c.speed > cap) c.speed = Math.max(cap, c.speed - RACE_BRAKE * dt);
  else if (ctl.gas || boost)
    c.speed = Math.min(cap, c.speed + RACE_ACCEL * (boost ? RACE_BOOST.accel : 1) * dt);
  else c.speed = Math.max(0, c.speed - RACE_COAST * dt);
  c.x += Math.cos(c.dir) * c.speed * dt;
  c.y += Math.sin(c.dir) * c.speed * dt;
  const into = keepIn(c, t);
  c.wall = into > 0;
  if (into > 0) c.speed *= Math.exp(-RACE_WALL_DRAG * into * dt);
}

/** Puts a car back inside the walls. Returns how straight it was pushing out, 0..1. */
export function keepIn(c: Pick<Body, 'x' | 'y' | 'dir' | 'at'>, t: Track): number {
  const here = locate(t, c.x, c.y, c.at);
  const most = (here.lat < 0 ? t.wall.left : t.wall.right)[here.i] - RACE_CAR_RADIUS;
  if (here.dist <= most) return 0;
  const p = t.pts[here.i];
  const ux = (c.x - p.x) / here.dist;
  const uy = (c.y - p.y) / here.dist;
  c.x = p.x + ux * most;
  c.y = p.y + uy * most;
  return Math.max(0.05, Math.cos(c.dir) * ux + Math.sin(c.dir) * uy);
}

/**
 * The car `dt` seconds after its last step, with the newest input: what the TV draws. The
 * next step does the same with the same input, so nothing jumps.
 */
export function predict<C extends Body & { finished: number | null; asleep: boolean }>(
  car: C,
  input: RtInput | null,
  t: Track,
  dt: number,
): C {
  const c = { ...car };
  if (c.finished !== null) drive(c, cruising(c, t), t, dt);
  else if (!c.asleep) drive(c, controlsOf(input), t, dt);
  return c;
}

/** The way driven, laps and the wrong way, after a car moved. */
export function track(c: Car, t: Track): void {
  const here = locate(t, c.x, c.y, c.at);
  c.at = here.i;
  c.grass = here.dist > t.def.width / 2;
  const L = t.length;
  const was = ((c.progress % L) + L) % L;
  const step = ((((here.s - was + L / 2) % L) + L) % L) - L / 2;
  c.progress += step;
  c.laps = Math.max(c.laps, Math.floor(c.progress / L + 1e-9));
  const g = t.tan[here.i];
  const off = Math.cos(c.dir) * g.x + Math.sin(c.dir) * g.y;
  c.wrongFor = off < Math.cos((RACE_WRONG_DEG * Math.PI) / 180) ? c.wrongFor + 1 : 0;
}

export function stepRace(
  world: RaceWorld,
  inputs: Readonly<Record<string, RtInput>>,
  at: number,
  startedAt: number,
): RaceWorld {
  if (world.moment === 'done') return world;
  const w: RaceWorld = { ...world, tick: world.tick + 1 };
  const t = trackOf(w);
  const cars: Record<string, Car> = {};
  for (const id of Object.keys(w.cars)) {
    const c = { ...w.cars[id] };
    c.asleep = isAsleepInput(inputs[id], at, startedAt);
    cars[id] = c;
  }
  w.cars = cars;
  const list = Object.values(cars);

  if (w.moment === 'grid') {
    // The TV already shows where every wheel points; presses of boost before green do nothing.
    for (const c of list) {
      const input = liveInput(inputs[c.id], at);
      c.aim = controlsOf(input).aim;
      c.fDone = Math.max(c.fDone, input?.f ?? 0);
    }
    if (w.tick >= ticks(RACE_GRID_SECONDS)) {
      w.moment = 'race';
      w.tick = 0;
      w.momentUntil = at + RACE_MAX_SECONDS * 1000;
    }
    return w;
  }

  if (w.moment === 'table') {
    if (w.tick >= ticks(RACE_TABLE_SECONDS)) {
      if (w.race >= w.races) return { ...w, moment: 'done' };
      // Whoever leads starts last: the same cars never stand in front all evening.
      const back = [...w.order].sort((a, b) => cars[a].points - cars[b].points);
      return toGrid({ ...w, race: w.race + 1 }, back, at);
    }
    for (const c of list) cruise(c, t);
    return w;
  }

  // --- the race -------------------------------------------------------------------------
  const laps = lapsOf(t);
  const from = new Map(list.map((c) => [c.id, { x: c.x, y: c.y }]));
  for (const c of list) {
    if (c.finished !== null) {
      cruise(c, t);
      continue;
    }
    const input = liveInput(inputs[c.id], at);
    const presses = (input?.f ?? 0) - c.fDone;
    if (presses > 0) {
      c.fDone = input!.f!;
      const use = Math.min(presses, c.charges);
      c.charges -= use;
      c.boost += use * ticks(RACE_BOOST.seconds);
    }
    const ctl = controlsOf(input);
    c.aim = ctl.aim;
    c.brake = ctl.brake;
    if (c.asleep) {
      c.speed = Math.max(0, c.speed - RACE_BRAKE * DT);
      continue;
    }
    drive(c, ctl, t);
    if (c.boost > 0) c.boost -= 1;
  }
  bump(w, list, at);
  for (const c of list) {
    if (c.finished !== null) continue;
    keepIn(c, t);
    track(c, t);
  }

  // Bolts: fixed places, back after a while. Whoever drives over one takes it, a full store
  // too (nothing more, but the others wait): a bolt never stays lying under a car.
  w.bolts = w.bolts.map((left, i) => {
    if (left > 0) return left - 1;
    const b = t.bolts[i];
    // The whole way of this step counts, and the nearest car takes it.
    let by: Car | null = null;
    let best = RACE_BOLT_REACH * RACE_BOLT_REACH;
    for (const c of list) {
      if (c.finished !== null) continue;
      const was = from.get(c.id)!;
      const d = pointSegDist2(b.x, b.y, was.x, was.y, c.x, c.y);
      if (d < best) [best, by] = [d, c];
    }
    if (!by) return 0;
    by.charges = Math.min(RACE_BOOST.max, by.charges + 1);
    return ticks(RACE_BOLT_SECONDS);
  });

  // Home: whoever got farther past the line in this step came first.
  const home = list
    .filter((c) => c.finished === null && c.laps >= laps)
    .sort((a, b) => b.progress - a.progress || a.seat - b.seat);
  let placed = list.filter((c) => c.finished !== null).length;
  for (const c of home) c.finished = ++placed;
  if (placed && w.graceTick === null) w.graceTick = w.tick;
  swapRows(w);

  const over =
    placed === list.length ||
    (w.graceTick !== null && w.tick - w.graceTick >= ticks(RACE_GRACE_SECONDS)) ||
    w.tick >= ticks(RACE_MAX_SECONDS);
  if (!over) return w;
  // The rest by how far they got.
  list
    .filter((c) => c.finished === null)
    .sort((a, b) => b.progress - a.progress || a.seat - b.seat)
    .forEach((c) => (c.finished = ++placed));
  for (const c of list) {
    c.gained = racePoints(c.finished!, list.length);
    c.points += c.gained;
    if (c.finished === 1) c.wins += 1;
  }
  w.order = [...list].sort((a, b) => a.finished! - b.finished!).map((c) => c.id);
  w.ended += 1;
  w.moment = 'table';
  w.tick = 0;
  w.momentUntil = at + RACE_TABLE_SECONDS * 1000;
  return w;
}

/** Taken out by the host: the car is gone, and whoever finished behind it moves up. */
export function leaveRace(w: RaceWorld, id: string): RaceWorld {
  const at = w.cars[id]?.finished ?? null;
  const cars = without(w.cars, id);
  if (at !== null)
    for (const c of Object.values(cars))
      if (c.finished !== null && c.finished > at) cars[c.id] = { ...c, finished: c.finished - 1 };
  return { ...w, cars, order: drop(w.order, id), hold: without(w.hold, id) };
}

export const racePoints = (place: number, players: number): number =>
  players - place + (place === 1 ? RACE_WIN_BONUS : 0);

/** After the flag a car rolls on by itself along the middle, out of everybody's way. */
function cruising(c: Body, t: Track): Controls {
  const here = locate(t, c.x, c.y, c.at);
  const goal = pointAt(t, here.s + 3.5, t.def.width * 0.3);
  return {
    aim: Math.atan2(goal.y - c.y, goal.x - c.x),
    gas: c.speed < RACE_TOP * 0.65,
    brake: false,
  };
}
function cruise(c: Car, t: Track): void {
  c.at = locate(t, c.x, c.y, c.at).i;
  c.boost = 0;
  c.brake = false;
  c.grass = false;
  c.wrongFor = 0;
  drive(c, cruising(c, t), t);
}

/** Cars push each other apart and both lose a little speed. Nobody spins. */
function bump(w: RaceWorld, list: Car[], at: number): void {
  const on = list.filter((c) => c.finished === null);
  let hits = w.hits.filter((h) => at - h.at < 600);
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const a = on[i];
      const b = on[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const over = 2 * RACE_CAR_RADIUS - d;
      if (over <= 0) continue;
      if (d < 1e-6) {
        dx = 1;
        dy = 0;
      } else {
        dx /= d;
        dy /= d;
      }
      a.x -= (dx * over) / 2;
      a.y -= (dy * over) / 2;
      b.x += (dx * over) / 2;
      b.y += (dy * over) / 2;
      if (hits.some((h) => (h.by === a.id && h.to === b.id) || (h.by === b.id && h.to === a.id)))
        continue;
      a.speed *= RACE_BUMP_KEEP;
      b.speed *= RACE_BUMP_KEEP;
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      hits = [...hits, { at, by: a.id, to: b.id, x, y, power: 1 }];
    }
  w.hits = hits;
}

/** The table as shown: a row passes the one above only by a real gap held for a moment. */
function swapRows(w: RaceWorld): void {
  const far = (id: string) => {
    const c = w.cars[id];
    return c.finished !== null ? 1e6 - c.finished : c.progress;
  };
  const order = [...w.order];
  const hold: Record<string, number> = {};
  for (let i = 1; i < order.length; i++) {
    const gap = far(order[i]) - far(order[i - 1]);
    if (gap <= RACE_SWAP.gap) continue;
    const id = order[i];
    hold[id] = (w.hold[id] ?? 0) + 1;
    if (hold[id] >= ticks(RACE_SWAP.seconds)) {
      order[i] = order[i - 1];
      order[i - 1] = id;
      hold[id] = 0;
    }
  }
  w.order = order;
  w.hold = hold;
}
