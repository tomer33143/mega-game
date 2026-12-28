import { BOT_MINI_LAG_MS, BOT_SOCCER_DECIDE_MS, PEN_METER_MS } from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateSoccerState,
  PublicFootballer,
  PublicMiniState,
  PublicSoccerWorld,
} from '@/lib/protocol/minigames';
import { InputAction } from '@/lib/minigames/core';
import type { Rng } from '@/lib/random';
import { PLAYER_R, STEAL_D } from './engine';
import { GOAL_H, GOAL_HALF, type Pt as GoalPt } from './penalty';

/**
 * Stage 12: the soccer bot. It sees the pitch as it is on the TV and decides four times
 * a second, ~250 ms late. The ball sticks to whoever has it, so the bot thinks in
 * possession:
 * - **With the ball:** in range with a clear lane, it turns to the goal and kicks
 *   (the shark picks the corner the keeper leaves); pressed with a teammate free
 *   ahead, it passes (a kick at the teammate); near its own goal under pressure it
 *   clears; otherwise it dribbles toward the goal, round whoever is in the way, and
 *   dashes into open space.
 * - **A teammate has it:** the others spread ahead to receive, one stays back.
 * - **Loose, or an opponent has it:** the team's player nearest the ball goes for it,
 *   dashes to close the gap and presses steal in reach; one guards the goal, the rest
 *   mark.
 * - **Penalties:** the shooter stops the meter near the top (less so when easy) and aims
 *   at a corner with an error of its own, now and then the middle. The keeper guesses a
 *   side, like a person: nothing on the screen says where the ball will go.
 * Easy is slower, aims worse, steals late and rarely dashes.
 */

const NOISE_DEG = { easy: 14, normal: 6, shark: 2.5 } as const;
const SPEED = { easy: 0.82, normal: 1, shark: 1 } as const;
/** Chance to press steal when in reach, per decision. */
const STEAL_CHANCE = { easy: 0.35, normal: 0.7, shark: 0.95 } as const;
/** How far past steal reach the bot already presses (the press lasts a moment). */
const STEAL_EARLY = { easy: 0, normal: 35, shark: 50 } as const;
/** Chance to use a ready dash when it would help, per decision. */
const DASH_CHANCE = { easy: 0.1, normal: 0.45, shark: 0.75 } as const;
/** Shooting range, a share of the pitch width from the goal. */
const RANGE = { easy: 0.22, normal: 0.27, shark: 0.32 } as const;
/** The keeper stands this far out from the middle of the goal, toward the ball. */
const KEEPER_OUT = { easy: 190, normal: 120, shark: 100 } as const;
/** The keeper comes out for the ball this close to the middle of the goal. */
const KEEPER_RUSH = { easy: 130, normal: 190, shark: 230 } as const;

/** Penalties: how far from the top the meter is stopped, and the aim's error in metres. */
const PEN_POWER_SD = { easy: 0.35, normal: 0.2, shark: 0.12 } as const;
const PEN_AIM_SD = { easy: 0.55, normal: 0.42, shark: 0.32 } as const;
const PEN_MIDDLE = 0.12;

/** A bell curve, from three plain draws. */
const bell = (rng: Rng) => (rng() + rng() + rng() - 1.5) * 2;

/** Where a shooter's ball goes: at a corner, with an error. */
export function penaltyAim(rng: Rng, sd: number): GoalPt {
  const mid = rng() < PEN_MIDDLE;
  const side = rng() < 0.5 ? -1 : 1;
  return {
    x: mid ? bell(rng) * 0.4 : side * (GOAL_HALF - 0.85 + bell(rng) * sd),
    y: Math.max(0.15, 0.35 + rng() * 1.35 + bell(rng) * sd * 0.6),
  };
}

/** Where a keeper jumps: a guess. */
export function penaltyDive(rng: Rng): GoalPt {
  const mid = rng() < PEN_MIDDLE;
  const side = rng() < 0.5 ? -1 : 1;
  return {
    x: mid ? 0 : side * (GOAL_HALF - 1 + bell(rng) * 0.5),
    y: Math.max(0.2, Math.min(GOAL_H - 0.3, 0.95 + bell(rng) * 0.45)),
  };
}

/** The share of the kick's power for a tap this far from perfect. */
export const penaltyPower = (rng: Rng, sd: number) => Math.max(0.05, 1 - Math.abs(bell(rng)) * sd);

type Pt = { x: number; y: number };
const rad = (d: number) => (d * Math.PI) / 180;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** How close `p` comes to the segment from `a` to `b` (Infinity when behind `a`). */
function laneGap(a: Pt, b: Pt, p: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  if (t < 0) return Infinity;
  const k = Math.min(1, t);
  return Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k));
}

export const soccerBot: BotModule<
  PublicMiniState<PublicSoccerWorld>,
  PrivateSoccerState,
  | InputAction
  | { type: 'ready' }
  | { type: 'stop'; turn: number; t: number }
  | { type: 'shoot' | 'dive'; turn: number; x: number; y: number }
> = {
  gameId: 'soccer',
  decide(ctx, view, botId) {
    const pub = view.pub;
    const me = view.me;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    if (pub.phase !== 'play' || !pub.world) return null;
    const w = pub.world;
    if (w.pens) {
      const { stage, turn, shooter, keeper, stageAt, set } = w.pens;
      const { rng, level } = ctx;
      if (stage === 'ready' && keeper === botId && !set)
        return {
          action: { type: 'dive', turn, ...penaltyDive(rng) },
          delayMs: 700 + rng() * 900,
          why: 'בוחר/ת לאן לקפוץ',
        };
      if (shooter !== botId) return null;
      if (stage === 'power') {
        // The needle on its way up, some turns from now.
        const power = penaltyPower(rng, PEN_POWER_SD[level]);
        const t = (1 + Math.floor(rng() * 2) + power / 2) * PEN_METER_MS;
        const delayMs = Math.max(0, stageAt + t - ctx.now);
        return { action: { type: 'stop', turn, t }, delayMs, why: 'עוצר/ת את המד' };
      }
      if (stage === 'aim')
        return {
          action: { type: 'shoot', turn, ...penaltyAim(rng, PEN_AIM_SD[level]) },
          delayMs: 800 + rng() * 900,
          why: 'בועט/ת פנדל',
        };
      return null;
    }
    if (w.moment === 'break' || w.moment === 'end') return null;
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
    const holder = ball.holder ? (w.players.find((p) => p.id === ball.holder) ?? null) : null;
    const mates = w.players.filter((p) => p.team === team && !p.asleep);
    const foes = w.players.filter((p) => p.team !== team);
    const dashReady = ctx.now >= me.dashReadyAt;
    let f = me.shots;
    let u = me.uses;
    const send = (a: number | null, speed: number, why: string) => {
      const noise = rad((rng() * 2 - 1) * NOISE_DEG[level]);
      // A kick needs the stick pushed (the kick goes where the stick points).
      const s = a === null ? 0 : Math.max(speed * SPEED[level], f > me.shots ? 0.3 : 0);
      const ang = (a ?? self.dir) + noise;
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
        // Inside the beat: a decision still waiting when the next beat comes is dropped.
        delayMs: Math.round(
          Math.min(BOT_SOCCER_DECIDE_MS - 30, BOT_MINI_LAG_MS * (0.65 + rng() * 0.2)),
        ),
        why,
      };
    };
    const toward = (t: Pt) => Math.atan2(t.y - self.y, t.x - self.x);
    const kick = () => {
      f = me.shots + 1;
    };
    const dash = () => {
      if (dashReady && rng() < DASH_CHANCE[level]) u = me.uses + 1;
    };
    const guardSpot = (k: number): Pt => {
      const x = homeX + (ball.x - homeX) * k;
      return {
        x: homeX + sign * Math.max(PLAYER_R * 2.5, Math.min(P.w * 0.42, Math.abs(x - homeX))),
        y: P.h / 2 + (ball.y - P.h / 2) * 0.6,
      };
    };
    const hold = (spot: Pt, why: string) => {
      const d = dist(self, spot);
      return d < 25 ? send(null, 0, why) : send(toward(spot), d > 150 ? 1 : 0.6, why);
    };

    // After a goal: jog back to the own half.
    if (w.moment === 'goal') {
      const back = {
        x: homeX + sign * P.w * 0.25,
        y: P.h / 2 + ((self.seat % 3) - 1) * P.h * 0.25,
      };
      return dist(self, back) < 30 ? send(null, 0, 'חוגג/ת') : send(toward(back), 0.6, 'חוזר/ת');
    }
    if (w.moment === 'kickoff') return send(null, 0, 'מחכה לפתיחה');

    // --- with the ball ----------------------------------------------------------------------
    if (holder?.id === botId) {
      let gy = P.h / 2;
      if (level === 'shark') {
        const keeper = foes.reduce<PublicFootballer | null>(
          (k, p) => (!k || Math.abs(p.x - goalX) < Math.abs(k.x - goalX) ? p : k),
          null,
        );
        const corner = P.goal * 0.3;
        gy += keeper && keeper.y > P.h / 2 ? -corner : corner;
      } else if (level === 'normal') gy += (rng() - 0.5) * P.goal * 0.4;
      const goal = { x: goalX, y: gy };
      const toGoal = toward(goal);
      const fromGoal = Math.abs(goalX - self.x);
      const pressed = foes.some((o) => dist(o, self) < 95);
      const laneClear = (t: Pt, gap: number) => foes.every((o) => laneGap(self, t, o) > gap);
      // A teammate ahead with a free lane (a pass is a kick at him).
      const freeMate = mates
        .filter((m) => m.id !== botId && (m.x - self.x) * sign > -40 && dist(m, self) > 140)
        .filter((m) => laneClear(m, PLAYER_R + 22) && foes.every((o) => dist(o, m) > 80))
        .sort((a, b) => (b.x - a.x) * sign)[0];

      // In range: shoot when the lane is clear (or when very close anyway).
      if (fromGoal < P.w * RANGE[level] && (laneClear(goal, PLAYER_R + 6) || fromGoal < 180)) {
        kick();
        return send(toGoal, 0.4, 'בועט/ת לשער');
      }
      // Near the own goal and pressed: clear it up the wing, or to a free teammate.
      if (Math.abs(self.x - homeX) < P.w * 0.22 && pressed && level !== 'easy') {
        kick();
        if (freeMate) return send(toward(freeMate), 0.4, 'מוסר/ת מההגנה');
        return send(Math.atan2(self.y < P.h / 2 ? -0.5 : 0.5, sign), 0.4, 'מרחיק/ה');
      }
      // Pressed with someone free ahead: pass.
      if (pressed && freeMate && (level !== 'easy' || rng() < 0.3)) {
        kick();
        const lead = { x: freeMate.x + freeMate.vx * 0.3, y: freeMate.y + freeMate.vy * 0.3 };
        return send(toward(lead), 0.4, 'מוסר/ת');
      }
      // Dribble toward the goal, round the nearest opponent in the way.
      let a = toGoal;
      const block = foes
        .filter((o) => dist(o, self) < 170)
        .filter((o) => Math.abs(wrap(toward(o) - toGoal)) < rad(50))
        .sort((x, y) => dist(x, self) - dist(y, self))[0];
      if (block) {
        let side = wrap(toward(block) - toGoal) > 0 ? -1 : 1;
        // Near a touchline, go round on the inside.
        if (self.y < 130) side = sign;
        else if (self.y > P.h - 130) side = -sign;
        a = toGoal + side * rad(55);
      }
      const ahead = { x: self.x + Math.cos(a) * 240, y: self.y + Math.sin(a) * 240 };
      if (!block && laneClear(ahead, 70)) dash();
      return send(a, 1, 'מכדרר/ת');
    }

    // --- a teammate has it: get free ahead, one stays back -----------------------------------
    // The keeper: the team's player nearest its own goal (with two or more awake).
    const home = { x: homeX, y: P.h / 2 };
    const keeper =
      mates.length >= 2
        ? mates.reduce((k, m) => (dist(m, home) < dist(k, home) ? m : k), mates[0])
        : null;
    const field = mates.filter((m) => m.id !== keeper?.id);

    // --- a teammate has it: get free ahead, the keeper stays back ----------------------------
    if (holder && holder.team === team) {
      if (keeper?.id === botId) return hold(guardSpot(0.3), 'שומר/ת מאחור');
      const lanes = field.filter((m) => m.id !== holder.id).sort((a, b) => a.seat - b.seat);
      const i = Math.max(
        0,
        lanes.findIndex((m) => m.id === botId),
      );
      const lane = (i + 1) / (lanes.length + 1);
      const spot = {
        x: Math.max(80, Math.min(P.w - 80, holder.x + sign * P.w * 0.2)),
        y: P.h * (0.15 + 0.7 * lane),
      };
      return hold(spot, 'פותח/ת מקום');
    }

    // --- loose, or theirs: the nearest field player goes for it --------------------------------
    const look = level === 'shark' ? 0.35 : level === 'normal' ? 0.25 : 0.1;
    const soon = holder
      ? { x: ball.x, y: ball.y }
      : { x: ball.x + ball.vx * look, y: ball.y + ball.vy * look };
    const goFor = () => {
      const db = dist(self, ball);
      // A press keeps trying for a moment: press a little before reaching the ball.
      if (db < STEAL_D + STEAL_EARLY[level] && rng() < STEAL_CHANCE[level]) kick();
      if (db > 110 && db < 300) dash();
      // Theirs: come at the ball from the side of our goal (cut the way to it).
      const target = holder ? { x: ball.x - sign * 14, y: ball.y } : soon;
      return send(toward(target), 1, holder ? 'חוטף/ת' : 'רץ/ה לכדור');
    };
    if (keeper?.id === botId) {
      // The ball right at the goal: come out for it. Else stand on the line from the
      // middle of the goal to the ball.
      if (dist(home, ball) < KEEPER_RUSH[level]) return goFor();
      const a = Math.atan2(ball.y - home.y, ball.x - home.x);
      const out = Math.min(KEEPER_OUT[level], dist(home, ball) * 0.5);
      const spot = {
        x: home.x + Math.cos(a) * Math.max(PLAYER_R + 4, out),
        y: home.y + Math.sin(a) * out,
      };
      const d = dist(self, spot);
      return d < 8 ? send(null, 0, 'שוער/ת') : send(toward(spot), Math.min(1, d / 35), 'שוער/ת');
    }
    const byBall = (field.length ? field : mates)
      .map((m) => ({ m, d: dist(m, soon) }))
      .sort((a, b) => a.d - b.d || a.m.seat - b.m.seat);
    const rank = byBall.findIndex((x) => x.m.id === botId);
    if (rank === 0 || (rank === 1 && (level === 'easy' || (!!holder && level === 'shark'))))
      return goFor();
    // Theirs in our half: the next one covers the way to the goal.
    if (holder && rank === 1 && Math.abs(ball.x - homeX) < P.w * 0.6) {
      const k = Math.min(0.55, 160 / Math.max(1, dist(ball, home)));
      return hold(
        { x: ball.x + (home.x - ball.x) * k, y: ball.y + (home.y - ball.y) * k },
        'סוגר/ת את הדרך לשער',
      );
    }
    // Mark a free opponent, the ones nearest our goal first.
    const free = foes
      .filter((o) => o.id !== holder?.id)
      .sort((a, b) => Math.abs(a.x - homeX) - Math.abs(b.x - homeX));
    const mark = free[Math.max(0, rank - 1) % Math.max(1, free.length)];
    if (mark)
      return hold(
        { x: mark.x - sign * 60, y: mark.y + (ball.y - mark.y) * 0.25 },
        'שומר/ת על יריב/ה',
      );
    return hold(guardSpot(0.5), 'מחכה');
  },
};
