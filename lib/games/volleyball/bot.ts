import { BOT_VOLLEY_DECIDE_MS, VOLLEY_SPEED } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateVolleyState,
  PublicMiniState,
  PublicVolleyWorld,
} from '@/lib/protocol/minigames';
import type { InputAction } from '@/lib/minigames/core';
import { ahead } from './engine';

/**
 * Stage 22: the volleyball bot. It sees what everybody sees: the ring on the sand, who is
 * nearest to it, and whom a pass was meant for. It runs there, passes to a mate, jumps for
 * a hit, and goes up at the net when the others are about to hit.
 */

/** How far off the ring it stops, metres; how often it is awake at a decision. */
const MISS = { easy: 1.5, normal: 0.6, shark: 0.15 } as const;
const AWAKE = { easy: 0.4, normal: 0.7, shark: 0.95 } as const;
const HIT = { easy: 0.3, normal: 0.6, shark: 0.92 } as const;
const BLOCK = { easy: 0.04, normal: 0.16, shark: 0.34 } as const;
/** Against a spike it only sometimes gets its hands out in time. */
const SAVE = { easy: 0.1, normal: 0.22, shark: 0.4 } as const;

export const volleyBot: BotModule<
  PublicMiniState<PublicVolleyWorld>,
  PrivateVolleyState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'volleyball',
  decide(ctx, view, botId) {
    const { pub, me } = view;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || w.done) return null;
    const p = w.players.find((o) => o.id === botId);
    if (!p) return null;
    const { level, rng, now } = ctx;
    let f = me.shots;
    let u = me.uses;
    const a = ahead(p.team);
    const { half, depth } = w.court;
    const act = (x: number, y: number, why: string) => {
      const m = Math.max(1, Math.hypot(x, y));
      return {
        action: {
          type: 'input' as const,
          seq: Math.floor(now),
          x: Math.round((x / m) * 100) / 100,
          y: Math.round((y / m) * 100) / 100,
          b: 0,
          f,
          u,
        },
        delayMs: Math.round(BOT_VOLLEY_DECIDE_MS * 0.4),
        why,
      };
    };
    const goTo = (x: number, y: number, why: string) => {
      const dx = x - p.x;
      const dy = y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.2) return act(0, 0, why);
      const v = Math.min(1, d / (VOLLEY_SPEED * 0.16));
      return act((dx / d) * v, (dy / d) * v, why);
    };
    /** Toward the emptiest side of their court. */
    const aim = () => {
      const them = w.players.filter((o) => o.team !== p.team);
      const room = (y: number) => Math.min(9, ...them.map((o) => Math.abs(o.y - y)));
      const up = room(depth * 0.1);
      const down = room(depth * 0.9);
      return level === 'easy' ? rng() * 2 - 1 : up > down ? -0.95 : 0.95;
    };

    if (w.moment === 'serve') {
      if (w.server === botId) {
        // A breath, and up it goes.
        if (w.momentUntil - now > 4600 - rng() * 700) return null;
        f += 1;
        return act(0, aim() * rng(), 'חבטת פתיחה');
      }
    }
    const team = w.players.filter((o) => o.team === p.team).sort((x, y) => x.seat - y.seat);
    const i = team.findIndex((o) => o.id === botId);
    if (rng() > AWAKE[level]) return null;

    if (w.moment === 'rally' && w.land) {
      const left = (w.land.at - now) / 1000;
      if (w.side === p.team) {
        // The same miss all the way to one ball, so it does not dance about.
        const k = Math.sin((w.launchedAt % 9973) * 12.9 + p.seat * 7.1);
        const off = k * MISS[level] * (w.ball.spike ? 1.6 : 1);
        if (me.hint.mine) {
          const spike = w.ball.spike;
          const brave = Math.abs(Math.sin((w.launchedAt % 7919) * 3.7 + p.seat));
          if (spike && brave > SAVE[level] * 1.5) return null;
          if (w.touches >= 1 && me.hint.jump === 'attack' && brave < HIT[level]) {
            if (left < 1.15 && p.z === 0) u += 1;
            return act(level === 'shark' ? a * 0.4 : 0, aim(), 'מנחית/ה');
          }
          const d = Math.hypot(w.land.x - p.x, w.land.y - p.y);
          if (left < 0.6 && d < 2.3) {
            f += 1;
            const over = w.touches >= 2 || (level !== 'shark' && rng() < 0.12);
            if (d < 1.2) return act(over ? a : 0, over ? aim() * 0.5 : 0, 'מרים/ה');
          }
          return goTo(w.land.x + off, w.land.y + off * 0.6, 'רץ/ה לכדור');
        }
        // Not mine: up to the net, open for a pass.
        const y = depth * (team.length === 1 ? 0.5 : 0.2 + (0.6 * i) / (team.length - 1));
        return goTo(-a * half * (i % 2 ? 0.28 : 0.45), y, 'נפתח/ת למסירה');
      }
      // Theirs, about to come down hard: the one nearest the net goes up.
      const front = [...team].sort((x, y) => Math.abs(x.x) - Math.abs(y.x))[0];
      if (w.touches >= 1 && front.id === botId && level !== 'easy' && team.length > 1) {
        if (left < 0.95 && left > 0.45 && Math.abs(p.x) < 1.7 && p.z === 0 && rng() < BLOCK[level])
          u += 1;
        return goTo(-a * 0.8, w.land.y + (rng() - 0.5) * MISS[level], 'שומר/ת על הרשת');
      }
    }
    // Back to the places.
    const back = team.length === 1 ? 0.58 : i % 2 ? 0.42 : 0.68;
    const y = depth * (team.length === 1 ? 0.5 : (i + 0.5) / team.length);
    return goTo(-a * half * back, y, 'למקום');
  },
};
