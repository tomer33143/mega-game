import {
  BOT_PONG_DECIDE_MS,
  BOT_PONG_ERROR,
  BOT_PONG_REACT_MS,
  PADDLE_SECONDS,
} from '@/lib/economy/config';
import type { BotModule } from '@/lib/bots/brain';
import type { PrivatePongState, PublicMiniState, PublicPongWorld } from '@/lib/protocol/minigames';
import { InputAction, rnd } from '@/lib/minigames/core';
import { landing, uFor } from './engine';

/**
 * Stage 18: the pong bot. It looks at the ball the way a person does: some time after
 * each hit it reads where the ball will land, a little wrong (more when it is fast), and
 * walks its paddle there. One reading for each flight, not a better one every beat. When
 * the ball goes to somebody else it drifts back to the middle.
 */

/** From a decision to the thumb. */
const LAG_MS = Math.round(BOT_PONG_DECIDE_MS * 0.55);

/** The same "random" for the whole flight, different for every bot. */
function dice(botId: string, flight: number, n: number): number {
  let h = 2166136261;
  for (const c of `${botId}:${flight}:${n}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return rnd(h | 0)[0];
}

export const pongBot: BotModule<
  PublicMiniState<PublicPongWorld>,
  PrivatePongState,
  InputAction | { type: 'ready' }
> = {
  gameId: 'pong',
  decide(ctx, view, botId) {
    const { pub, me } = view;
    if (!pub || !me) return null;
    if (pub.phase === 'ready') return me.ready ? null : { action: { type: 'ready' }, delayMs: 900 };
    const w = pub.world;
    if (pub.phase !== 'play' || !w || !me.alive) return null;
    const lane = w.layout.ring.indexOf(botId);
    const self = w.players.find((p) => p.id === botId);
    if (lane < 0 || !self) return null;

    let want = 0;
    let why = 'חוזר/ת לאמצע';
    const [least, most] = BOT_PONG_REACT_MS[ctx.level];
    const react = least + dice(botId, w.flight, 0) * (most - least);
    if (w.moment === 'aim') {
      // The arrow says it already.
      const hit = landing(w.layout, { x: 0, y: 0, vx: Math.cos(w.dir), vy: Math.sin(w.dir) });
      if (hit?.lane === lane) {
        want = uFor(w.layout, lane, hit.at) * 0.7;
        why = 'החץ אליי';
      }
    } else if (w.moment === 'play') {
      if (ctx.now - w.flightAt < react - LAG_MS) {
        // Not seen yet: the hand stays where it is.
        want = self.u;
        why = 'מסתכל/ת';
      } else {
        const hit = landing(w.layout, w.ball);
        if (hit?.lane === lane) {
          // Sum of three dice: mostly small mistakes, now and then a big one.
          const slip =
            (dice(botId, w.flight, 1) + dice(botId, w.flight, 2) + dice(botId, w.flight, 3) - 1.5) *
            2;
          // A narrow lane leaves less room for the same mistake.
          const narrow = w.layout.shape === 'circle' ? Math.sqrt(w.layout.ring.length / 4) : 1;
          want = uFor(w.layout, lane, hit.at) + slip * BOT_PONG_ERROR[ctx.level] * w.heat * narrow;
          why = 'הכדור אליי';
        }
      }
    }
    // The ball is somebody else's: a look every third beat is enough.
    const mine = why !== 'חוזר/ת לאמצע';
    if (!mine && (w.beat + self.seat) % 3) return null;
    const beat = ((mine ? 1 : 3) * BOT_PONG_DECIDE_MS * 2) / 1000 / PADDLE_SECONDS;
    const x = Math.max(-1, Math.min(1, (Math.max(-1, Math.min(1, want)) - self.u) / beat));
    return {
      action: {
        type: 'input',
        seq: Math.floor(ctx.now),
        x: Math.round(x * 100) / 100,
        y: 0,
        b: 0,
        f: 0,
        u: 0,
      },
      // Once a beat: a second decision would come after it, and is dropped.
      delayMs: LAG_MS,
      why,
    };
  },
};
