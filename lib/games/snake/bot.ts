import { BOT_MINI_LAG_MS, BOT_SNAKE_LOOKAHEAD } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateSnakeState,
  PublicMiniState,
  PublicSnakeWorld,
} from '@/lib/protocol/minigames';
import { BTN_A, InputAction } from '@/lib/minigames/core';
import { SPACING } from './engine';

/**
 * Stage 11: the snake bot. It sees the arena exactly as it is on the TV (every snake
 * and pellet, no more) and decides every ~600 ms (`beat`), seeing ~250 ms late.
 * In order: don't die (look ahead ~15 body lengths, 8 for easy, and easy may miss a
 * wall), then food, then (shark only) cut another snake off. Its heading has noise.
 */

const NOISE_DEG = { easy: 20, normal: 10, shark: 5 } as const;

export const snakeBot: BotModule<
  PublicMiniState<PublicSnakeWorld>,
  PrivateSnakeState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'snake',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 800 };
    if (pub.phase !== 'play' || !pub.world) return null;
    const w = pub.world;
    const mine = w.snakes.find((s) => s.id === botId);
    if (!mine || !mine.alive || mine.pts.length < 4) return null;
    const rng = ctx.rng;
    const level = ctx.level;
    const hx = mine.pts[0];
    const hy = mine.pts[1];
    const dir = Math.atan2(mine.pts[1] - mine.pts[3], mine.pts[0] - mine.pts[2]);
    const ahead = BOT_SNAKE_LOOKAHEAD[level] * SPACING;
    const { w: W, h: H } = w.arena;
    // Easy sometimes does not see the wall at all.
    const seesWalls = level !== 'easy' || rng() > 0.35;
    const others = w.snakes.filter((s) => s.alive && s.id !== botId);

    /** How far a straight line at `a` goes before trouble (ahead = clear). */
    const clearance = (a: number): number => {
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      for (let d = SPACING; d <= ahead; d += SPACING) {
        const x = hx + cx * d;
        const y = hy + cy * d;
        const m = mine.r + 6;
        if (seesWalls && (x < m || y < m || x > W - m || y > H - m)) return d;
        for (const o of others) {
          const rr = (mine.r + o.r + 8) ** 2;
          for (let i = 0; i < o.pts.length; i += 4) {
            const dx = o.pts[i] - x;
            const dy = o.pts[i + 1] - y;
            if (dx * dx + dy * dy < rr) return d;
          }
        }
      }
      return ahead + SPACING;
    };

    // Food: value over distance, in front counts more.
    const foodPull = (a: number): number => {
      let v = 0;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      for (let i = 0; i < w.food.length; i += 3) {
        const dx = w.food[i] - hx;
        const dy = w.food[i + 1] - hy;
        const d = Math.hypot(dx, dy);
        if (d > 420 || d < 1) continue;
        const along = (dx * cx + dy * cy) / d;
        if (along < 0.55) continue;
        v += (w.food[i + 2] * along) / (40 + d);
      }
      return v;
    };

    // Shark: a point in front of a nearby head to cut across.
    let prey: { x: number; y: number } | null = null;
    if (level === 'shark') {
      let best = 360;
      for (const o of others) {
        if (o.pts.length < 4) continue;
        const d = Math.hypot(o.pts[0] - hx, o.pts[1] - hy);
        if (d < best && mine.len >= o.len * 0.8) {
          const od = Math.atan2(o.pts[1] - o.pts[3], o.pts[0] - o.pts[2]);
          prey = { x: o.pts[0] + Math.cos(od) * 110, y: o.pts[1] + Math.sin(od) * 110 };
          best = d;
        }
      }
    }

    const span = level === 'easy' ? 60 : 105;
    const stepDeg = level === 'easy' ? 20 : 15;
    let bestA = dir;
    let bestScore = -Infinity;
    let bestClear = 0;
    for (let deg = -span; deg <= span; deg += stepDeg) {
      const a = dir + (deg * Math.PI) / 180;
      const clear = clearance(a);
      let score = clear >= ahead ? 100 : (clear / ahead) * 60 - 40;
      score += foodPull(a) * 60;
      if (prey) {
        const pa = Math.atan2(prey.y - hy, prey.x - hx);
        score += Math.cos(pa - a) * 18;
      }
      // Stay off the walls and keep the turn small (a person turns softly).
      score -= Math.abs(deg) * 0.04;
      if (score > bestScore) {
        bestScore = score;
        bestA = a;
        bestClear = clear;
      }
    }
    const noise = ((rng() * 2 - 1) * NOISE_DEG[level] * Math.PI) / 180;
    const a = bestA + noise;
    const boost =
      me.canBoost &&
      bestClear >= ahead &&
      ((level === 'shark' && (prey !== null || (mine.len > 30 && rng() < 0.25))) ||
        (level === 'normal' && mine.len > 40 && rng() < 0.12));
    return {
      action: {
        type: 'input',
        seq: Math.floor(ctx.now),
        x: Math.round(Math.cos(a) * 100) / 100,
        y: Math.round(Math.sin(a) * 100) / 100,
        b: boost ? BTN_A : 0,
      },
      delayMs: Math.round(BOT_MINI_LAG_MS * (0.8 + rng() * 0.4)),
      why: bestClear < ahead ? 'בורח/ת מסכנה' : prey ? 'חותך/ת נחש' : 'הולך/ת לאוכל',
    };
  },
};
