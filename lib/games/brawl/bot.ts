import { BOT_BRAWL_DECIDE_MS, BRAWL_ARC_DEG, BRAWL_DASH, BRAWL_REACH } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateBrawlState,
  PublicBrawler,
  PublicBrawlWorld,
  PublicMiniState,
} from '@/lib/protocol/minigames';
import { InputAction, wrapAngle } from '@/lib/minigames/core';
import { punchPhase } from './engine';

/**
 * Stage 16: the brawl bot. It sees the arena on the TV and goes down one short list:
 * 1. near the edge → back to the middle (a dash when it is urgent);
 * 2. somebody close missed a punch → step in and hit;
 * 3. a fist is coming → dash aside;
 * 4. somebody in reach → turn and punch;
 * 5. otherwise walk up to the best target (many percent, near the edge), from the side
 *    of the middle, so the punch points outward.
 * Easy decides about every 400 ms, seldom dodges, walks straight up and misses.
 */

/** Decides on one beat out of this many (a beat is `BOT_BRAWL_DECIDE_MS`). */
const EVERY = { easy: 3, normal: 2, shark: 1 } as const;
const DODGE = { easy: 0.25, normal: 0.5, shark: 0.8 } as const;
const PUNCH = { easy: 0.4, normal: 0.75, shark: 0.95 } as const;
const NOISE_DEG = { easy: 26, normal: 12, shark: 5 } as const;
const SPEED = { easy: 0.8, normal: 0.95, shark: 1 } as const;
/** How well it circles to the middle's side of the target, 0..1. */
const CIRCLE = { easy: 0, normal: 0.6, shark: 1 } as const;

const rad = (d: number) => (d * Math.PI) / 180;

export const brawlBot: BotModule<
  PublicMiniState<PublicBrawlWorld>,
  PrivateBrawlState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'brawl',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || w.moment !== 'fight') return null;
    const self = w.players.find((p) => p.id === botId);
    if (!self?.alive || self.stun > 0) return null;
    const level = ctx.level;
    if ((w.beat + self.seat) % EVERY[level]) return null;
    const rng = ctx.rng;
    const foes = w.players.filter((p) => p.alive && p.id !== botId);
    if (!foes.length) return null;

    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - self.x, p.y - self.y);
    const to = (p: { x: number; y: number }) => Math.atan2(p.y - self.y, p.x - self.x);
    const dashReady = self.dashReadyAt <= ctx.now;
    let f = me.shots;
    let u = me.uses;
    const send = (a: number | null, speed: number, why: string, noise = 1) => {
      const ang = (a ?? 0) + rad((rng() * 2 - 1) * NOISE_DEG[level] * noise);
      const s = a === null ? 0 : speed * SPEED[level];
      return {
        action: {
          type: 'input' as const,
          seq: Math.floor(ctx.now),
          x: Math.round(Math.cos(ang) * s * 100) / 100,
          y: Math.round(Math.sin(ang) * s * 100) / 100,
          b: 0,
          f,
          u,
        },
        // Inside the beat: a decision still waiting when the next one comes is dropped.
        delayMs: Math.round(BOT_BRAWL_DECIDE_MS * (0.35 + rng() * 0.3)),
        why,
      };
    };

    // 1. The edge (where it will be in a moment).
    const out = Math.hypot(self.x, self.y);
    const home = Math.atan2(-self.y, -self.x);
    const margin = Math.min(3, w.next * 0.4);
    if (out > w.next - margin) {
      const near = foes.find((e) => dist(e) < BRAWL_REACH && Math.hypot(e.x, e.y) > out - 0.5);
      if (near && level !== 'easy') {
        f = me.shots + 1;
        return send(to(near), 0.6, 'מכה על הקצה', 0.5);
      }
      if (out > w.next - 1 && dashReady && level !== 'easy') u = me.uses + 1;
      return send(home, 1, 'חוזר/ת לאמצע', 0.4);
    }

    // 2. Somebody missed: punish.
    const open = foes
      .filter((e) => punchPhase(e.punch) === 'recovery' && dist(e) < 4)
      .sort((a, b) => dist(a) - dist(b))[0];
    if (open && rng() < PUNCH[level]) {
      if (dist(open) <= BRAWL_REACH + 0.3) f = me.shots + 1;
      else if (dist(open) > 3 && dashReady && level === 'shark') u = me.uses + 1;
      return send(to(open), 1, 'מעניש/ה החטאה', 0.5);
    }

    // 3. A fist is coming.
    const threat = foes.find(
      (e) =>
        punchPhase(e.punch) === 'windup' &&
        dist(e) < 3.5 &&
        Math.abs(wrapAngle(Math.atan2(self.y - e.y, self.x - e.x) - e.dir)) < rad(BRAWL_ARC_DEG),
    );
    if (threat && dashReady && rng() < DODGE[level]) {
      const a = to(threat);
      const step = (s: number) => {
        const d = a + (s * Math.PI) / 2;
        return Math.hypot(
          self.x + Math.cos(d) * BRAWL_DASH.units,
          self.y + Math.sin(d) * BRAWL_DASH.units,
        );
      };
      const side = step(1) < step(-1) ? 1 : -1;
      // Never a dash over the edge.
      if (step(side) < w.next - 0.5) {
        u = me.uses + 1;
        return send(a + (side * Math.PI) / 2, 1, 'מתחמק/ת', 0.5);
      }
    }

    // 4. In reach.
    const worth = (e: PublicBrawler) =>
      dist(e) - e.pct / 25 - (Math.hypot(e.x, e.y) / Math.max(1, w.radius)) * 2.5;
    const target = foes.reduce((a, b) => (worth(b) < worth(a) ? b : a));
    const close = foes.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    if (dist(close) <= BRAWL_REACH + (level === 'easy' ? 0.5 : 0.1) && rng() < PUNCH[level]) {
      f = me.shots + 1;
      return send(to(close), 0.8, 'מכה', 0.6);
    }

    // 5. Walk up from the middle's side.
    const tr = Math.hypot(target.x, target.y) || 1;
    const behind = {
      x: target.x - (target.x / tr) * 1.9 * CIRCLE[level],
      y: target.y - (target.y / tr) * 1.9 * CIRCLE[level],
    };
    const d = dist(target);
    if (d > 6 && dashReady && rng() < (level === 'shark' ? 0.25 : 0.06)) {
      const nx = self.x + Math.cos(to(behind)) * BRAWL_DASH.units;
      const ny = self.y + Math.sin(to(behind)) * BRAWL_DASH.units;
      if (Math.hypot(nx, ny) < w.next - 1.5) u = me.uses + 1;
    }
    return send(d < 1.9 ? to(target) : to(behind), 1, 'מתקרב/ת');
  },
};
