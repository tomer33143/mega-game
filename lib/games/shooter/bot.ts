import {
  BOT_MINI_LAG_MS,
  BOT_SHOOTER_AIM_NOISE,
  SHOOTER_BULLET_SPEED,
  SHOOTER_SPEED,
} from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateShooterState,
  PublicMiniState,
  PublicShooterWorld,
} from '@/lib/protocol/minigames';
import { InputAction } from '@/lib/minigames/core';
import { lineOfSight } from './engine';
import { shooterMap, ShooterMap, wayTo } from './map';
import { circleRect } from '@/lib/minigames/core';

/**
 * Stage 11: the shooter bot. It sees what is on the TV and decides every ~600 ms
 * (`beat`), ~250 ms late. An ability in the centre and empty hands: go get it.
 * Otherwise move between cover; an enemy in sight: turn and shoot (aim with real
 * noise, the shark leads the target); one life point left: back off from the
 * nearest enemy. Abilities: heal when hurt, missile and ricochet at an enemy in
 * sight, the bomb when an enemy is close. In teams only the other side is an enemy, and
 * they walk around the cover by the short way (`wayTo`).
 */

const deg = (d: number) => (d * Math.PI) / 180;

/** A walk direction toward (tx,ty) that does not run into cover right away. */
function steer(m: ShooterMap, x: number, y: number, tx: number, ty: number): number {
  const want = Math.atan2(ty - y, tx - x);
  for (const off of [0, 35, -35, 70, -70, 110, -110]) {
    const a = want + deg(off);
    const px = x + Math.cos(a) * 60;
    const py = y + Math.sin(a) * 60;
    if (
      !m.cover.some((c) => circleRect(px, py, 20, c)) &&
      px > 20 &&
      py > 20 &&
      px < m.w - 20 &&
      py < m.h - 20
    )
      return a;
  }
  return want + Math.PI;
}

export const shooterBot: BotModule<
  PublicMiniState<PublicShooterWorld>,
  PrivateShooterState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'shooter',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    if (pub.phase !== 'play' || !pub.world || !me.alive) return null;
    const w = pub.world;
    if (w.moment !== 'fight') return null;
    const M = shooterMap(w.arena, w.map);
    const self = w.players.find((p) => p.id === botId);
    if (!self) return null;
    const rng = ctx.rng;
    const level = ctx.level;
    const enemies = w.players.filter(
      (p) => p.alive && p.id !== botId && (!self.team || p.team !== self.team),
    );
    const byDist = enemies
      .map((e) => ({ e, d: Math.hypot(e.x - self.x, e.y - self.y) }))
      .sort((a, b) => a.d - b.d);
    const seen = byDist.find(
      ({ e, d }) => d < 780 && ctx.now >= e.immuneUntil && lineOfSight(self.x, self.y, e.x, e.y, M),
    );
    const nearest = byDist[0];

    // Where to walk.
    let target: { x: number; y: number };
    let why: string;
    if (me.hp <= Math.ceil(me.max / 6) && nearest && nearest.d < 420) {
      // Back off: the waypoint farthest from the nearest enemy.
      target = M.waypoints.reduce((a, b) =>
        Math.hypot(b.x - nearest.e.x, b.y - nearest.e.y) >
        Math.hypot(a.x - nearest.e.x, a.y - nearest.e.y)
          ? b
          : a,
      );
      why = 'נסוג/ה לכיסוי';
    } else if (w.pickup && !me.ability && (!nearest || nearest.d > 180 || level !== 'shark')) {
      target = M.center;
      why = 'הולך/ת ליכולת';
    } else if (seen) {
      // Keep a fighting distance and move sideways.
      const a = Math.atan2(seen.e.y - self.y, seen.e.x - self.x);
      const side = (w.beat + botId.length) % 2 ? 1 : -1;
      const keep = seen.d > 380 ? 1 : seen.d < 220 ? -1 : 0;
      target = {
        x: self.x + Math.cos(a) * 120 * keep + Math.cos(a + (side * Math.PI) / 2) * 140,
        y: self.y + Math.sin(a) * 120 * keep + Math.sin(a + (side * Math.PI) / 2) * 140,
      };
      why = 'יורה';
    } else {
      // Patrol between cover spots, a new one every few seconds.
      const pick = M.waypoints[(Math.floor(w.beat / 5) + self.seat * 3) % M.waypoints.length];
      target =
        nearest && level !== 'easy'
          ? { x: (pick.x + nearest.e.x) / 2, y: (pick.y + nearest.e.y) / 2 }
          : pick;
      why = 'מסתובב/ת';
    }
    const close = Math.hypot(target.x - self.x, target.y - self.y) < 25;
    const step = close ? target : wayTo(M, self, target);
    const walk = close ? null : steer(M, self.x, self.y, step.x, step.y);
    const speed = close ? 0 : level === 'easy' ? 0.75 : 1;

    // Aim and shoot.
    let ax = 0;
    let ay = 0;
    let f = me.shots;
    let u = me.uses;
    if (seen && me.ammo > 0 && me.reloadUntil === null) {
      let tx = seen.e.x;
      let ty = seen.e.y;
      if (level === 'shark') {
        // Lead: where the target will be when the bullet gets there.
        const t = seen.d / SHOOTER_BULLET_SPEED;
        tx += Math.cos(seen.e.dir) * SHOOTER_SPEED * t * 0.6;
        ty += Math.sin(seen.e.dir) * SHOOTER_SPEED * t * 0.6;
      }
      const a =
        Math.atan2(ty - self.y, tx - self.x) + deg((rng() * 2 - 1) * BOT_SHOOTER_AIM_NOISE[level]);
      ax = Math.round(Math.cos(a) * 100) / 100;
      ay = Math.round(Math.sin(a) * 100) / 100;
      f = me.shots + (level === 'shark' ? 2 : 1);
    }
    if (me.ability) {
      const use =
        (me.ability === 'heal' && me.hp <= me.max * 0.45) ||
        ((me.ability === 'missile' || me.ability === 'ricochet') && !!seen) ||
        (me.ability === 'bomb' && !!nearest && nearest.d < 150);
      if (use) u = me.uses + 1;
    }
    return {
      action: {
        type: 'input',
        seq: Math.floor(ctx.now),
        x: walk === null ? 0 : Math.round(Math.cos(walk) * speed * 100) / 100,
        y: walk === null ? 0 : Math.round(Math.sin(walk) * speed * 100) / 100,
        b: 0,
        ax,
        ay,
        f,
        u,
      },
      delayMs: Math.round(BOT_MINI_LAG_MS * (0.8 + rng() * 0.4)),
      why,
    };
  },
};
