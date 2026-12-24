import {
  BOT_FLAG_DECIDE_MS,
  BOT_FLAG_REACT_MS,
  FLAG_HOME_R,
  FLAG_REACH,
} from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type {
  PrivateFlagState,
  PublicFlagPlayer,
  PublicFlagWorld,
  PublicMiniState,
} from '@/lib/protocol/minigames';
import type { InputAction } from '@/lib/minigames/core';
import { other } from '@/lib/minigames/teams';
import { flagSpeed, isHome } from './engine';

/**
 * Stage 18: the capture the flag bot. Every beat it works out what its team needs from
 * whoever is awake and on the pitch, and what it does itself:
 * - **our flag is on the run:** the two nearest cut the runner off on the way to the middle;
 * - **somebody came in:** the nearest defender goes for them and presses in reach;
 * - **attackers** go round the defenders and the bushes to the flag, wait in the circle
 *   while it still protects them and somebody is close, and run home the open way;
 * - **defenders** stand between the flag and the nearest threat.
 * Easy looks longer before it presses, hardly dashes and runs straight at people.
 */

const SPEED = { easy: 0.86, normal: 1, shark: 1 } as const;
const DODGE = { easy: 0.35, normal: 0.8, shark: 1 } as const;
const DASH = { easy: 0.04, normal: 0.22, shark: 0.5 } as const;

type Pt = { x: number; y: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export const flagBot: BotModule<
  PublicMiniState<PublicFlagWorld>,
  PrivateFlagState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'capture_flag',
  decide(ctx, view, botId) {
    const { pub, me } = view;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || w.done) return null;
    const self = w.players.find((p) => p.id === botId);
    if (!self || self.outUntil !== null) return null;
    const { level, rng, now } = ctx;
    const W = w.pitch.w;
    const H = w.pitch.h;
    const run = flagSpeed(W);
    const team = self.team;
    const mine = w.flags[team];
    const theirs = w.flags[other(team)];
    const on = (p: PublicFlagPlayer) => p.outUntil === null && !p.asleep;
    const mates = w.players.filter((p) => p.team === team && on(p));
    const foes = w.players.filter((p) => p.team !== team && p.outUntil === null);
    const guards = foes.filter((p) => isHome(p, W) && now >= p.lockUntil - 250);
    const intruders = foes.filter((p) => !isHome(p, W));
    const thief = foes.find((p) => p.id === mine.holder) ?? null;
    const carrying = theirs.holder === botId;
    const homeward = team === 'red' ? -1 : 1;

    let f = me.shots;
    let u = me.uses;
    /** Toward `t`, pushed aside by the bushes (and by enemies when `shy`). */
    const go = (t: Pt, why: string, shy = 0, stopAt = 0) => {
      const d = dist(t, self);
      let x = d > 0.01 ? (t.x - self.x) / d : 0;
      let y = d > 0.01 ? (t.y - self.y) / d : 0;
      const aside = (from: Pt, room: number, power: number) => {
        const r = dist(from, self);
        if (r > room || r < 0.01) return;
        const ax = (self.x - from.x) / r;
        const ay = (self.y - from.y) / r;
        const k = power * (1 - r / room);
        // Round it on the side that is already open, not straight back.
        const side = -ay * x + ax * y >= 0 ? 1 : -1;
        x += ax * k * 0.8 - ay * side * k;
        y += ay * k * 0.8 + ax * side * k;
      };
      for (const b of w.bushes) if (dist(b, t) > b.r + 1) aside(b, b.r + 2.6, 1.6);
      if (!carrying && !isHome(self, W)) {
        // Nothing: the way to their flag is open ground.
      } else aside(mine, FLAG_HOME_R + 2, 1.4);
      if (shy) for (const g of guards) aside(g, FLAG_REACH + run * 0.55, 2.1 * shy);
      // The edges of the pitch.
      if (shy) {
        if (self.y < 3) y += 0.8;
        if (self.y > H - 3) y -= 0.8;
      }
      const a = Math.atan2(y, x);
      const push = stopAt && d < stopAt ? 0 : Math.min(1, d / 1.2) * SPEED[level];
      return {
        action: {
          type: 'input' as const,
          seq: Math.floor(now),
          x: Math.round(Math.cos(a) * push * 100) / 100,
          y: Math.round(Math.sin(a) * push * 100) / 100,
          b: 0,
          f,
          u,
        },
        // Once a beat: a second decision would come after it, and is dropped.
        delayMs: Math.round(BOT_FLAG_DECIDE_MS * 0.55),
        why,
      };
    };
    const dash = (p: number) => {
      if (now >= me.dashReadyAt && rng() < DASH[level] * p) u = me.uses + 1;
    };
    /** Pressing takes a look first: about this many beats (less for whoever has our flag). */
    const quick = (p: PublicFlagPlayer) => {
      const [a, b] = BOT_FLAG_REACT_MS[level];
      const look = (a + rng() * (b - a)) * (p.id === mine.holder ? 0.6 : 1);
      return rng() < Math.min(1, BOT_FLAG_DECIDE_MS / look);
    };

    // --- with the flag: home, the open way ------------------------------------------------
    if (carrying) {
      const close = guards.some((g) => dist(g, self) < FLAG_REACH + run * 0.35);
      const safe = self.safeUntil !== null ? self.safeUntil - now : 0;
      if (safe > 500 && close && level !== 'easy') return go(theirs, 'מחכה בעיגול', 0, 1.5);
      if (close) dash(1);
      // Of a few ways over the middle, the one farthest from everybody.
      let best = { x: W / 2 + homeward * 2, y: self.y };
      let most = -Infinity;
      for (const k of [0.12, 0.3, 0.5, 0.7, 0.88]) {
        const p = { x: W / 2 + homeward * 2, y: H * k };
        const m = { x: (p.x + self.x) / 2, y: (p.y + self.y) / 2 };
        const room = Math.min(20, ...guards.map((g) => Math.min(dist(g, m), dist(g, p) + 2)));
        const worth = room * DODGE[level] - dist(p, self) * 0.55;
        if (worth > most) {
          most = worth;
          best = p;
        }
      }
      return go(best, 'רץ/ה הביתה', DODGE[level]);
    }

    // --- our half: whoever came in -------------------------------------------------------
    /** Where to meet a runner: ahead of them on their way out. */
    const meet = (p: PublicFlagPlayer): Pt => {
      const t = Math.min(0.9, dist(p, self) / (run * 1.6)) * (level === 'easy' ? 0.3 : 1);
      return { x: p.x + p.vx * t, y: p.y + p.vy * t };
    };
    const catchable = intruders.filter((p) => p.safeUntil === null || now >= p.safeUntil - 100);
    const ready = now >= self.lockUntil;
    const inReach = catchable.find((p) => dist(p, self) < FLAG_REACH * 0.93);
    if (isHome(self, W) && inReach && ready && quick(inReach)) {
      f = me.shots + 1;
      return go(inReach, 'תופס/ת');
    }
    const byDist = (t: Pt) => [...mates].sort((a, b) => dist(a, t) - dist(b, t) || a.seat - b.seat);
    if (thief) {
      const rank = byDist(thief).findIndex((m) => m.id === botId);
      if (rank >= 0 && rank < Math.max(2, Math.ceil(mates.length / 2))) {
        if (dist(thief, self) < run * 0.8 && dist(thief, self) > FLAG_REACH) dash(1);
        // Between them and the middle line: they have to come past.
        const line = W / 2 + homeward * 2.5;
        const ahead = Math.abs(self.x - W / 2) < Math.abs(thief.x - W / 2) - 1;
        const cut =
          rank > 0 || (!ahead && dist(thief, self) > FLAG_REACH * 1.5)
            ? {
                x: thief.x + (line - thief.x) * (rank > 0 ? 0.65 : 0.45),
                y: thief.y + thief.vy * 0.4,
              }
            : meet(thief);
        return go(cut, 'רודף/ת אחרי הדגל');
      }
    }
    // The nearest to home stay (fewer when we are behind and time is short).
    const behind = w.score[team] < w.score[other(team)] && w.until - now < 60_000;
    const stay = Math.max(1, Math.floor(mates.length / 2) - (behind ? 1 : 0));
    const free = mates.filter((m) => m.id !== theirs.holder);
    const defenders = [...free]
      .sort(
        (a, b) =>
          dist(a, mine) + (a.seat % 3) * 1.5 - (dist(b, mine) + (b.seat % 3) * 1.5) ||
          a.seat - b.seat,
      )
      .slice(0, free.length > 1 ? stay : 0);
    if (defenders.some((d) => d.id === botId)) {
      const prey = [...catchable].sort((a, b) => dist(a, self) - dist(b, self))[0];
      if (prey) {
        const first = [...defenders].sort((a, b) => dist(a, prey) - dist(b, prey))[0];
        if (first.id === botId || defenders.length > 2) {
          if (dist(prey, self) < run * 0.6 && dist(prey, self) > FLAG_REACH * 1.1) dash(0.6);
          return go(meet(prey), 'סוגר/ת על פולש/ת');
        }
      }
      // Between the flag and the nearest threat, just outside the circle.
      const threat = [...foes].sort((a, b) => dist(a, mine) - dist(b, mine))[0];
      const i = defenders.findIndex((d) => d.id === botId);
      const a =
        (threat ? Math.atan2(threat.y - mine.y, threat.x - mine.x) : homeward > 0 ? Math.PI : 0) +
        (i - (defenders.length - 1) / 2) * 0.7;
      const r = FLAG_HOME_R + 2.4;
      return go({ x: mine.x + Math.cos(a) * r, y: mine.y + Math.sin(a) * r }, 'שומר/ת', 0, 0.6);
    }

    // --- attack -------------------------------------------------------------------------
    if (theirs.holder) {
      // A mate has it: run beside them and draw the guards.
      const holder = w.players.find((p) => p.id === theirs.holder)!;
      const y = holder.y > H / 2 ? holder.y - H * 0.35 : holder.y + H * 0.35;
      return go({ x: holder.x, y }, 'מושך/ת אש', DODGE[level] * 0.7);
    }
    if (!isHome(self, W) && dist(theirs, self) < FLAG_REACH * 0.9) {
      f = me.shots + 1;
      return go(theirs, 'לוקח/ת דגל');
    }
    const near = guards.some((g) => dist(g, self) < FLAG_REACH + run * 0.3);
    if (!isHome(self, W) && (near || dist(theirs, self) < run * 0.5)) dash(0.7);
    // Each attacker comes in on a lane of its own.
    const lane = H * (0.16 + 0.68 * ((self.seat * 0.618 + Math.floor(w.beat / 70) * 0.37) % 1));
    const far = Math.abs(theirs.x - self.x) > W * 0.24;
    return go(far ? { x: theirs.x + homeward * W * 0.2, y: lane } : theirs, 'תוקף/ת', DODGE[level]);
  },
};
