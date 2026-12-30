import { CUPS_BALL_MOVES, CUPS_ROUNDS, CUPS_TIRED } from '@/lib/economy/config';
import { CUP_COUNT, type CupMove } from '@/lib/protocol/cups';
import { randomInt, type Rng } from '@/lib/random';

/** Where the ball is after these moves. */
export const follow = (start: number, moves: readonly CupMove[]): number =>
  moves.reduce((at, m) => m.map.find(([from]) => from === at)?.[1] ?? at, start);

/** When the last cup stands still. */
export const shuffleMs = (moves: readonly CupMove[]): number =>
  moves.reduce((end, m) => Math.max(end, m.at + m.ms), 0);

type Kind = 'near' | 'far' | 'double' | 'trio';

function draw(kind: Kind, rng: Rng): CupMove['map'] {
  const swap = (a: number, b: number): CupMove['map'] => [
    [a, b],
    [b, a],
  ];
  if (kind === 'near') {
    const a = randomInt(rng, CUP_COUNT - 1);
    return swap(a, a + 1);
  }
  if (kind === 'far') {
    const gap = 2 + randomInt(rng, CUP_COUNT - 2);
    const a = randomInt(rng, CUP_COUNT - gap);
    return swap(a, a + gap);
  }
  if (kind === 'double') {
    // Two pairs side by side, so no two cups ever share a path.
    const still = randomInt(rng, CUP_COUNT);
    const on = Array.from({ length: CUP_COUNT }, (_, i) => i).filter((i) => i !== still);
    return [...swap(on[0], on[1]), ...swap(on[2], on[3])];
  }
  const a = randomInt(rng, CUP_COUNT - 2);
  return rng() < 0.5
    ? [
        [a, a + 1],
        [a + 1, a + 2],
        [a + 2, a],
      ]
    : [
        [a, a + 2],
        [a + 2, a + 1],
        [a + 1, a],
      ];
}

const same = (a: CupMove['map'], b: CupMove['map']) =>
  a.length === b.length && a.every(([from, to]) => b.some((x) => x[0] === from && x[1] === to));

/**
 * The shuffle of a round. Every round has more moves, faster ones and wilder kinds; the
 * hand never takes back what it just did, and the ball never rests for long.
 */
export function drawMoves(round: number, start: number, rng: Rng): CupMove[] {
  const r = CUPS_ROUNDS[Math.min(round, CUPS_ROUNDS.length) - 1];
  const moves: CupMove[] = [];
  let ball = start;
  let idle = 0;
  let at = 0;
  for (let i = 0; i < r.moves; i++) {
    const wantsBall = idle >= CUPS_TIRED || rng() < CUPS_BALL_MOVES;
    let map: CupMove['map'] = [];
    for (let tries = 0; tries < 60; tries++) {
      map = draw(r.kinds[randomInt(rng, r.kinds.length)], rng);
      const last = moves[i - 1]?.map;
      const back =
        last &&
        same(
          map,
          last.map(([from, to]) => [to, from]),
        );
      if (!back && map.some(([from]) => from === ball) === wantsBall) break;
    }
    // Slower at first and faster at the end, a little uneven like a real hand.
    const pace = 1.12 - 0.2 * (i / Math.max(1, r.moves - 1)) + (rng() - 0.5) * 0.08;
    const ms = Math.round(r.ms * pace * (map.length === 3 ? 1.15 : 1));
    const next = map.find(([from]) => from === ball)?.[1];
    idle = next === undefined ? idle + 1 : 0;
    ball = next ?? ball;
    moves.push({ at, ms, map, front: rng() < 0.5 });
    at += ms + Math.round(r.gap);
  }
  return moves;
}
