import { CUPS_COVER_SECONDS, CUPS_GOLD_SECONDS, CUPS_LOOK_SECONDS } from '@/lib/economy/config';
import { CUPS_REVEAL } from '@/lib/economy/config';
import { CUP_COUNT, type CupMove, type PublicCupsState } from '@/lib/protocol/cups';

/**
 * Where every cup and the ball are at a moment, from the view and the clock alone: the same
 * numbers for the 3D scene and for the flat one, and nothing to keep in step.
 */
export interface CupPose {
  /** Across the table, in the scene's units; 0 is the middle. */
  x: number;
  /** Toward the crowd. */
  z: number;
  y: number;
  /** 0 stands mouth down; 1 lies with its mouth to the crowd. */
  tilt: number;
  moving: boolean;
}
export interface TablePose {
  cups: CupPose[];
  ball: { x: number; y: number; z: number; seen: boolean; gold: number };
  /** The two cups the hands are on now (or next), or null. */
  hands: [number, number] | null;
  /** The cup the ball is in. */
  ballCup: number;
}

export const GAP = 1.86;
export const CUP_R = 0.7;
export const CUP_H = 1.56;
export const BALL_R = 0.34;
export const slotX = (slot: number) => (slot - (CUP_COUNT - 1) / 2) * GAP;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

/** Every cup's place (by the place it began in) after the moves that ended before `t`. */
function shuffled(moves: readonly CupMove[], t: number) {
  const at = Array.from({ length: CUP_COUNT }, (_, i) => i);
  const poses = at.map((slot) => ({ x: slotX(slot), z: 0, moving: false }));
  let hands: [number, number] | null = null;
  for (const m of moves) {
    const done = t >= m.at + m.ms;
    const cupOf = (slot: number) => at.indexOf(slot);
    if (!done && !hands) hands = [cupOf(m.map[0][0]), cupOf(m.map[1][0])];
    if (t < m.at) break;
    const p = smooth((t - m.at) / m.ms);
    const goes = m.map.map(([from, to]) => ({ cup: cupOf(from), from, to }));
    for (const { cup, from, to } of goes) {
      const [a, b] = [slotX(from), slotX(to)];
      const far = Math.abs(to - from);
      // Half an ellipse: right-goers on one side, left-goers on the other.
      const side = to > from === m.front ? 1 : -1;
      poses[cup] = {
        x: (a + b) / 2 + ((a - b) / 2) * Math.cos(Math.PI * p),
        z: side * Math.sin(Math.PI * p) * (far === 1 ? 0.8 : 1.5),
        moving: !done,
      };
      if (done) at[cup] = to;
    }
  }
  return { poses, hands };
}

/** Seconds into the last round's opening when red becomes gold. */
export const GOLD_AT = CUPS_LOOK_SECONDS * 0.55 + CUPS_GOLD_SECONDS * 0.35;

export function tablePose(view: PublicCupsState, now: number): TablePose {
  const { start, moves } = view.world ?? { start: 0, moves: [] };
  const t = (now - view.stageStartedAt) / 1000;
  const inShow = view.stage === 'show';
  const { poses, hands } = shuffled(
    moves,
    inShow ? -1 : view.stage === 'shuffle' ? t * 1000 : Infinity,
  );
  const cups: CupPose[] = poses.map((p) => ({ ...p, y: 0, tilt: 0 }));
  let gold = view.gold ? 1 : 0;
  let seen = false;
  let ball = { x: cups[start].x, y: BALL_R, z: 0 };

  if (inShow) {
    const look = CUPS_LOOK_SECONDS + (view.gold ? CUPS_GOLD_SECONDS : 0);
    cups.forEach((c, i) => {
      // They come down one after another, the ball's cup last.
      const order = i === start ? CUP_COUNT - 1 : i > start ? i - 1 : i;
      const p = smooth((t - look - order * 0.11) / (CUPS_COVER_SECONDS - 0.55));
      c.tilt = 1 - p;
      c.y = (1 - p) * CUP_R * 0.98 + Math.sin(Math.PI * p) * 0.75;
      c.z = (1 - p) * 0.75;
      if (i === start) {
        const roll = smooth(p * 1.6);
        ball = { x: c.x, y: BALL_R + (1 - roll) * 0.1, z: (1 - roll) * 0.6 };
        seen = p < 0.95;
      }
    });
    if (view.gold) gold = smooth((t - GOLD_AT) / 0.25);
  } else {
    const b = cups[start];
    ball = { x: b.x, y: BALL_R, z: b.z };
  }

  if (view.stage === 'reveal' && view.answer !== null) {
    const wrong = [
      ...new Set((view.results ?? []).map((r) => r.pick).filter((p) => p !== view.answer)),
    ].filter((p): p is number => p !== null);
    wrong.sort((a, b) => a - b);
    cups.forEach((c, i) => {
      const slot = Math.round(c.x / GAP + (CUP_COUNT - 1) / 2);
      const isBall = i === start;
      const k = wrong.indexOf(slot);
      if (!isBall && k < 0) return;
      const at = isBall ? CUPS_REVEAL.ball : CUPS_REVEAL.empty + k * 0.32;
      const p = smooth((t - at) / 0.45);
      c.y = p * (isBall ? 1.2 : 0.8);
      c.tilt = p * 0.28;
      c.z = -p * 0.35;
    });
    seen = t > CUPS_REVEAL.ball;
    const hop = clamp((t - CUPS_REVEAL.ball - 0.15) / 0.7);
    ball.y += Math.abs(Math.sin(hop * Math.PI * 2)) * 0.4 * (1 - hop);
    ball.z += smooth((t - CUPS_REVEAL.ball) / 0.4) * 0.3;
  }
  return { cups, ball: { ...ball, seen, gold }, hands, ballCup: start };
}
