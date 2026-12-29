import { BOT_HEX_DECIDE_MS, HEX_JUMP, HEX_PUSH, HEX_SPEED } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type { PrivateHexState, PublicHexWorld, PublicMiniState } from '@/lib/protocol/minigames';
import type { InputAction } from '@/lib/minigames/core';
import { footing, pushTarget } from './engine';
import { HEX_WIDTH, hexFloor, tileAt } from './tiles';

/**
 * Stage 22: the bot of "הרצפה בורחת". It looks a tile (and a jump) ahead in twelve
 * directions and weighs what is left there: layers, a way on, and room from the others.
 * A good one waits on its tile until it is about to go, and pushes only toward a hole.
 */

const NOISE = { easy: 5.5, normal: 2, shark: 0.4 } as const;
const PUSH = { easy: 0.12, normal: 0.45, shark: 0.85 } as const;
/** It leaves a cracking tile when this many ticks are left. */
const LEAVE = { easy: 30, normal: 22, shark: 15 } as const;
const AWAKE = { easy: 0.62, normal: 0.85, shark: 1 } as const;
/** How far a jump carries. */
const LEAP = HEX_SPEED * HEX_JUMP.speed * (HEX_JUMP.ticks / 30);

export const hexBot: BotModule<
  PublicMiniState<PublicHexWorld>,
  PrivateHexState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'hexfall',
  decide(ctx, view, botId) {
    const { pub, me } = view;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || w.moment !== 'fight') return null;
    const self = w.players.find((p) => p.id === botId);
    if (!self?.alive) return null;
    const { level, rng, now } = ctx;
    const floor = hexFloor(w.shape, w.rings);
    const here = footing(floor, w.layers, self.x, self.y);
    const others = w.players.filter((p) => p.alive && p.id !== botId);
    let f = me.shots;
    let u = me.uses;
    const send = (a: number | null, speed: number, why: string) => ({
      action: {
        type: 'input' as const,
        seq: Math.floor(now),
        x: a === null ? 0 : Math.round(Math.cos(a) * speed * 100) / 100,
        y: a === null ? 0 : Math.round(Math.sin(a) * speed * 100) / 100,
        b: 0,
        f,
        u,
      },
      delayMs: Math.round(BOT_HEX_DECIDE_MS * 0.5),
      why,
    });
    // A lapse: it goes on with what it was doing.
    if (rng() > AWAKE[level]) return null;

    /** Will the tile still carry somebody in `ticks`? Its layers then (0: a hole). */
    const later = (t: number, ticks: number) =>
      t < 0 ? 0 : w.layers[t] - (w.crack[t] > 0 && w.crack[t] <= ticks ? 1 : 0);

    // --- a push toward a hole --------------------------------------------------------------
    if (self.pushReadyAt <= now && self.z === 0) {
      const id = pushTarget(
        self,
        others.map((o) => ({ ...o, air: o.z })),
      );
      const t = others.find((o) => o.id === id);
      if (t) {
        const a = Math.atan2(t.y - self.y, t.x - self.x);
        const slide = HEX_PUSH.speed * HEX_PUSH.slideS;
        const to = footing(floor, w.layers, t.x + Math.cos(a) * slide, t.y + Math.sin(a) * slide);
        if (rng() < PUSH[level] * (to < 0 ? 1 : 0.12)) {
          u = me.uses + 1;
          return send(a, 0.5, 'דוחף/ת');
        }
      }
    }

    // --- where to --------------------------------------------------------------------------
    const crack = here >= 0 ? w.crack[here] : 0;
    const last = here >= 0 && w.layers[here] === 1;
    const worth = (t: number, ticks: number) => {
      const l = later(t, ticks);
      if (l <= 0) return -40;
      let v = l * 3;
      if (w.crack[t] > 0) v -= l === 1 ? 14 : 1.5;
      // A way on from there, two tiles deep.
      const seen = new Set([t, here]);
      for (const n of floor.near[t]) {
        if (later(n, ticks + 20) > 0) v += 1 + w.layers[n] * 0.35;
        for (const m of floor.near[n])
          if (!seen.has(m)) {
            seen.add(m);
            if (w.layers[m] > 0) v += 0.22;
          }
      }
      const h = floor.tiles[t];
      for (const o of others) if (Math.hypot(o.x - h.x, o.y - h.y) < HEX_WIDTH) v -= 2.5;
      return v;
    };
    let best = { a: 0, v: -Infinity, jump: false };
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6 + self.seat * 0.13;
      const noise = () => (rng() - 0.5) * NOISE[level];
      const step = tileAt(
        floor,
        self.x + Math.cos(a) * HEX_WIDTH * 0.85,
        self.y + Math.sin(a) * HEX_WIDTH * 0.85,
      );
      const turn = Math.cos(a - self.dir) * 0.8;
      if (step >= 0 && step !== here) {
        const v = worth(step, 14) + turn + noise();
        if (v > best.v) best = { a, v, jump: false };
      }
      if (self.jumpReadyAt <= now) {
        const over = tileAt(floor, self.x + Math.cos(a) * LEAP, self.y + Math.sin(a) * LEAP);
        // A jump is worth it over a hole, or to save a layer.
        const v = worth(over, 18) + turn + noise() - (last ? 0.5 : 4);
        if (over >= 0 && over !== here && v > best.v) best = { a, v, jump: true };
      }
    }
    // Its own tile still holds: stay, and save the others.
    if (here >= 0 && !best.jump && crack > LEAVE[level] && level !== 'easy') {
      const crowd = others.some((o) => Math.hypot(o.x - self.x, o.y - self.y) < 3.2);
      if (!crowd || rng() < 0.4) return send(null, 0, 'מחכה על האריח');
    }
    if (here >= 0 && w.layers[here] > 1 && crack > 8 && level === 'shark') {
      const h = floor.tiles[here];
      const d = Math.hypot(h.x - self.x, h.y - self.y);
      if (d > 0.7) return send(Math.atan2(h.y - self.y, h.x - self.x), 0.5, 'לאמצע האריח');
      return send(null, 0, 'מחכה לשכבה הבאה');
    }
    if (here < 0 && self.z === 0) best.jump = true;
    if (best.jump && self.jumpReadyAt <= now) f = me.shots + 1;
    return send(best.a, 1, best.jump ? 'קופץ/ת' : 'רץ/ה לאריח טוב');
  },
};
