import { BOT_MINI_LAG_MS, SOCCER_REACH } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateSoccerState,
  PublicFootballer,
  PublicMiniState,
  PublicSoccerWorld,
} from '@/lib/protocol/minigames';
import { InputAction } from '@/lib/minigames/core';
import { BALL_R, PLAYER_R } from './engine';

/**
 * Stage 12: the soccer bot. It sees the pitch as it is on the TV and decides four times
 * a second, ~250 ms late. Its team's player nearest the ball (where the ball will be in
 * a moment) goes for it: around to the side away from the goal it attacks, then
 * dribbles toward it, shoots in range, passes when an opponent is in the way and a
 * teammate is free. The rest hold places: the one nearest home guards between the ball
 * and the goal, the others spread ahead of the ball to receive. Near its own goal it
 * clears. Easy is slower, aims worse and chases in pairs; the shark leads, picks a
 * corner and shoves whoever has the ball.
 */

const NOISE_DEG = { easy: 16, normal: 7, shark: 3 } as const;
const SPEED = { easy: 0.82, normal: 1, shark: 1 } as const;

type Pt = { x: number; y: number };
const rad = (d: number) => (d * Math.PI) / 180;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export const soccerBot: BotModule<
  PublicMiniState<PublicSoccerWorld>,
  PrivateSoccerState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'soccer',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    if (pub.phase !== 'play' || !pub.world) return null;
    const w = pub.world;
    const self = w.players.find((p) => p.id === botId);
    if (!self) return null;
    const rng = ctx.rng;
    const level = ctx.level;
    const P = w.pitch;
    const team = self.team;
    const sign = team === 'red' ? 1 : -1;
    const homeX = team === 'red' ? 0 : P.w;
    const goalX = team === 'red' ? P.w : 0;
    const ball = w.ball;
    const reach = PLAYER_R + BALL_R + SOCCER_REACH;
    const look = level === 'shark' ? 0.35 : level === 'normal' ? 0.25 : 0.1;
    const soon = { x: ball.x + ball.vx * look, y: ball.y + ball.vy * look };
    const mates = w.players.filter((p) => p.team === team && !p.asleep);
    const foes = w.players.filter((p) => p.team !== team);
    let f = me.shots;
    let u = me.uses;
    const send = (a: number | null, speed: number, why: string) => {
      const noise = rad((rng() * 2 - 1) * NOISE_DEG[level]);
      const s = a === null ? 0 : speed * SPEED[level];
      const ang = (a ?? 0) + noise;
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
        delayMs: Math.round(BOT_MINI_LAG_MS * (0.8 + rng() * 0.4)),
        why,
      };
    };
    const toward = (t: Pt) => Math.atan2(t.y - self.y, t.x - self.x);

    // After a goal: jog back to the own half.
    if (w.moment === 'goal') {
      const back = {
        x: homeX + sign * P.w * 0.25,
        y: P.h / 2 + ((self.seat % 3) - 1) * P.h * 0.25,
      };
      return dist(self, back) < 30 ? send(null, 0, 'חוגג/ת') : send(toward(back), 0.6, 'חוזר/ת');
    }
    // Kick-off: whoever stands at the ball passes back or sideways.
    if (w.moment === 'kickoff') {
      if (w.kickoff === team && dist(self, ball) < reach + 8) {
        const mate = mates.find((m) => m.id !== botId);
        if (mate) {
          u = me.uses + 1;
          return send(toward(mate), 0.2, 'פתיחה');
        }
        f = me.shots + 1;
        return send(Math.atan2(rng() - 0.5, sign), 0.2, 'פתיחה');
      }
      return send(null, 0, 'מחכה לפתיחה');
    }

    // Who goes for the ball: the closest of the team (easy: the two closest).
    const byBall = mates
      .map((m) => ({ m, d: dist(m, soon) }))
      .sort((a, b) => a.d - b.d || a.m.seat - b.m.seat);
    const rank = byBall.findIndex((x) => x.m.id === botId);
    const chaser = rank === 0 || (level === 'easy' && rank === 1);

    if (chaser) {
      // Where to put the ball: the goal; the shark aims for the corner the keeper leaves.
      let gy = P.h / 2;
      if (level === 'shark') {
        const keeper = foes.reduce<PublicFootballer | null>(
          (k, p) => (!k || Math.abs(p.x - goalX) < Math.abs(k.x - goalX) ? p : k),
          null,
        );
        const corner = P.goal * 0.32;
        gy += keeper && keeper.y > P.h / 2 ? -corner : corner;
      }
      const goal = { x: goalX + sign * 8, y: gy };
      const toGoal = Math.atan2(goal.y - ball.y, goal.x - ball.x);
      const db = dist(self, ball);
      const nearHome = Math.abs(ball.x - homeX) < P.w * 0.22;
      // Behind the ball, looking at the goal?
      const toBall = Math.atan2(ball.y - self.y, ball.x - self.x);
      const lined = Math.abs(Math.atan2(Math.sin(toBall - toGoal), Math.cos(toBall - toGoal)));
      const behind = lined < rad(40);

      if (db <= reach) {
        // Near our own goal: clear it, to the side away from the middle.
        if (nearHome && !behind) {
          f = me.shots + 1;
          const out = Math.atan2(ball.y < P.h / 2 ? -0.6 : 0.6, sign);
          return send(out, 1, 'מרחיק/ה');
        }
        const range = Math.abs(goal.x - ball.x) < P.w * (level === 'easy' ? 0.3 : 0.4);
        if (behind && range) {
          f = me.shots + 1;
          return send(toGoal, 1, 'בועט/ת לשער');
        }
        // Someone in the way: pass to a free teammate further up.
        const blocked = foes.some((o) => {
          const d = dist(o, ball);
          if (d > 120) return false;
          const a = Math.atan2(o.y - ball.y, o.x - ball.x);
          return Math.abs(Math.atan2(Math.sin(a - toGoal), Math.cos(a - toGoal))) < rad(45);
        });
        if (blocked && level !== 'easy') {
          const free = mates
            .filter((m) => m.id !== botId && (m.x - self.x) * sign > -60)
            .filter((m) => foes.every((o) => dist(o, m) > 90))
            .sort((a, b) => (b.x - a.x) * sign - (a.x - b.x) * sign)[0];
          if (free) {
            u = me.uses + 1;
            return send(toward(free), 0.6, 'מוסר/ת');
          }
        }
      }
      if (behind) return send(toward(ball), 1, 'מכדרר/ת');
      // Go round to the side of the ball away from the goal it attacks.
      const back = { x: ball.x - Math.cos(toGoal) * 55, y: ball.y - Math.sin(toGoal) * 55 };
      const cross =
        Math.cos(toGoal) * (self.y - ball.y) - Math.sin(toGoal) * (self.x - ball.x) >= 0 ? 1 : -1;
      const wrong =
        (self.x - ball.x) * Math.cos(toGoal) + (self.y - ball.y) * Math.sin(toGoal) > -10;
      const via = wrong
        ? {
            x: back.x - Math.sin(toGoal) * 50 * cross,
            y: back.y + Math.cos(toGoal) * 50 * cross,
          }
        : back;
      // The shark shoves the opponent who has the ball (when the ball is not right here).
      if (level !== 'easy' && db > reach + 75 && ctx.now >= me.shoveReadyAt) {
        const holder = foes.find((o) => dist(o, ball) < 45 && dist(o, self) < 85);
        if (holder && (level === 'shark' || rng() < 0.35)) {
          f = me.shots + 1;
          return send(toward(holder), 1, 'דוחף/ת');
        }
      }
      return send(toward(via), 1, 'מתמקם/ת מאחורי הכדור');
    }

    // Holding a place: the one nearest home guards; the rest spread ahead of the ball.
    const others = byBall.filter((x) => x.m.id !== byBall[0]?.m.id).map((x) => x.m);
    const guard = others.reduce<PublicFootballer | null>(
      (g, m) => (!g || Math.abs(m.x - homeX) < Math.abs(g.x - homeX) ? m : g),
      null,
    );
    let spot: Pt;
    let why: string;
    if (guard?.id === botId) {
      const k = level === 'easy' ? 0.45 : 0.3;
      spot = { x: homeX + (ball.x - homeX) * k, y: P.h / 2 + (ball.y - P.h / 2) * 0.6 };
      spot.x =
        homeX + sign * Math.max(PLAYER_R * 2, Math.min(P.w * 0.42, Math.abs(spot.x - homeX)));
      why = 'שומר/ת על השער';
    } else {
      const lanes = others.filter((m) => m.id !== guard?.id).sort((a, b) => a.seat - b.seat);
      const i = Math.max(
        0,
        lanes.findIndex((m) => m.id === botId),
      );
      const lane = (i + 1) / (lanes.length + 1);
      spot = {
        x: Math.max(60, Math.min(P.w - 60, ball.x + sign * P.w * 0.16)),
        y: P.h * (0.15 + 0.7 * lane),
      };
      why = 'פותח/ת מקום';
    }
    const d = dist(self, spot);
    return d < 25 ? send(toward(ball), 0, why) : send(toward(spot), d > 150 ? 1 : 0.6, why);
  },
};
