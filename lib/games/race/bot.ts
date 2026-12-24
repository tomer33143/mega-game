import { BOT_RACE_DECIDE_MS, RACE_BOOST, RACE_BRAKE, RACE_TOP } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import { BTN_A, BTN_B, type InputAction } from '@/lib/minigames/core';
import type { PrivateRaceState, PublicMiniState, PublicRaceWorld } from '@/lib/protocol/minigames';
import { turnRate } from './engine';
import { getTrack, locate, pointAt } from './track';

/**
 * Stage 17: the driver. It aims at a point on the racing line a bit ahead of the car, and
 * brakes when it comes to a bend faster than it can turn. On top: a bolt close to the line is worth a small detour, a car right in
 * front is passed on the free side, and a boost is kept for a straight.
 */
const PACE = { easy: 0.82, normal: 0.92, shark: 1 } as const;
/** How much of the bend's own speed it dares (above 1: too fast, it drifts wide). */
const DARE = { easy: 0.85, normal: 0.95, shark: 1.05 } as const;
/** Steering noise, radians of the aim. */
const NOISE = { easy: 0.2, normal: 0.1, shark: 0.03 } as const;
/** How straight the next stretch must be for a boost (bend of the line, 1/units). */
const STRAIGHT = { easy: 1, normal: 0.13, shark: 0.07 } as const;

export const raceBot: BotModule<
  PublicMiniState<PublicRaceWorld>,
  PrivateRaceState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'race',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || w.moment !== 'race') return null;
    const car = w.cars.find((c) => c.id === botId);
    if (!car || car.finished !== null) return null;
    const { level, rng } = ctx;
    const t = getTrack(w.track);
    const here = locate(t, car.x, car.y, car.at);
    const lane = (s: number) => {
      const n = t.pts.length;
      return t.lane[((Math.round(s / t.step) % n) + n) % n];
    };

    const ahead = 1.8 + car.speed * 0.24;
    const room = t.def.width / 2 - 0.7;
    // Everyone's own idea of the line, so eight bots are not one long train.
    let lat = lane(here.s + ahead) + (((car.seat * 5) % 8) / 7 - 0.5) * 0.9;
    let why = 'על הקו';
    const gapTo = (s: number) => (s - here.s + t.length) % t.length;
    if (car.charges < RACE_BOOST.max && level !== 'easy') {
      const i = t.bolts.findIndex((b, k) => {
        const d = gapTo(b.s);
        const reach = level === 'shark' ? 1.7 : 1.2;
        return w.bolts[k] === 0 && d > 0.5 && d < 7 && Math.abs(b.lat - lane(b.s)) < reach;
      });
      if (i >= 0) {
        lat = t.bolts[i].lat;
        why = 'לברק';
      }
    }
    const front = w.cars.find((c) => {
      if (c.id === botId || c.finished !== null) return false;
      const dx = c.x - car.x;
      const dy = c.y - car.y;
      const along = dx * Math.cos(car.dir) + dy * Math.sin(car.dir);
      const side = -dx * Math.sin(car.dir) + dy * Math.cos(car.dir);
      return along > 0.2 && along < 3 && Math.abs(side) < 0.9 && c.speed < car.speed + 1;
    });
    if (front) {
      const at = locate(t, front.x, front.y, front.at);
      lat = at.lat > 0 ? at.lat - 1.3 : at.lat + 1.3;
      why = 'עוקף';
    }
    lat = Math.max(-room, Math.min(room, lat));
    const goal = pointAt(t, here.s + ahead, lat);
    const aim = Math.atan2(goal.y - car.y, goal.x - car.x) + (rng() * 2 - 1) * NOISE[level];
    const off = Math.abs(Math.atan2(Math.sin(aim - car.dir), Math.cos(aim - car.dir)));

    // The fastest it may go now and still make every bend of the next stretch.
    const bendAt = (s: number) => t.bend[Math.round((here.s + s) / t.step) % t.bend.length];
    let most = RACE_TOP * PACE[level];
    for (let s = 0; s < 6; s += 0.5) {
      let v = RACE_TOP;
      while (v > 4 && turnRate(v) < bendAt(s) * v * 1.15) v -= 0.5;
      v *= DARE[level];
      most = Math.min(most, Math.sqrt(v * v + 2 * RACE_BRAKE * 0.6 * s));
    }

    // A boost lasts about this far: is the line straight all the way?
    let bend = 0;
    for (let s = 1; s < RACE_TOP * RACE_BOOST.seconds * 0.8; s += 1)
      bend = Math.max(bend, bendAt(s));
    const go =
      car.charges > 0 &&
      car.boost === 0 &&
      !front &&
      off < (level === 'easy' ? 1 : 0.2) &&
      // A full store is wasted on the next bolt: then a nearly straight road will do.
      bend < STRAIGHT[level] * (car.charges === RACE_BOOST.max ? 1.6 : 1) &&
      (level !== 'easy' || rng() < 0.04);
    return {
      action: {
        type: 'input',
        seq: Math.floor(ctx.now),
        x: Math.round(Math.cos(aim) * 100) / 100,
        y: Math.round(Math.sin(aim) * 100) / 100,
        b: car.speed > most + 1.5 && !car.boost ? BTN_B : car.speed < most ? BTN_A : 0,
        f: me.shots + (go ? 1 : 0),
      },
      delayMs: Math.round(BOT_RACE_DECIDE_MS * (0.25 + rng() * 0.3)),
      why: go ? 'בוסט בישורת' : why,
    };
  },
};
