import { Card, newDeck } from './cards';
import { compareHands, evaluateHand, HandValue } from './evaluate';

/**
 * Win chances in an all-in run-out (TV bottom bar). Each player's share of the
 * pot over every way the board can still come; ties count as a split.
 * Exact when at most 2 board cards are missing (≤ ~1,000 boards), otherwise a
 * fixed-seed sample so the numbers don't flicker between renders.
 */
export function winOdds(
  hands: Record<string, Card[]>,
  board: Card[],
  samples = 3000,
): Record<string, number> {
  const ids = Object.keys(hands).filter((id) => hands[id].length === 2);
  const out: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  if (ids.length === 0) return out;
  if (ids.length === 1) return { [ids[0]]: 1 };
  const used = new Set([...board, ...ids.flatMap((id) => hands[id])]);
  const deck = newDeck().filter((c) => !used.has(c));
  const missing = Math.max(0, 5 - board.length);

  let total = 0;
  const score = (full: Card[]) => {
    let best: HandValue | null = null;
    let winners: string[] = [];
    for (const id of ids) {
      const v = evaluateHand([...hands[id], ...full]);
      const d = best ? compareHands(v, best) : 1;
      if (d > 0) {
        best = v;
        winners = [id];
      } else if (d === 0) winners.push(id);
    }
    for (const id of winners) out[id] += 1 / winners.length;
    total++;
  };

  if (missing === 0) score(board);
  else if (missing === 1) for (const a of deck) score([...board, a]);
  else if (missing === 2) {
    for (let i = 0; i < deck.length; i++)
      for (let j = i + 1; j < deck.length; j++) score([...board, deck[i], deck[j]]);
  } else {
    // Fixed-seed LCG: the same spot always shows the same numbers.
    let seed = 1234567;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let n = 0; n < samples; n++) {
      const pool = [...deck];
      const extra: Card[] = [];
      for (let k = 0; k < missing; k++) {
        const i = Math.floor(rnd() * pool.length);
        extra.push(pool[i]);
        pool[i] = pool[pool.length - 1];
        pool.pop();
      }
      score([...board, ...extra]);
    }
  }
  for (const id of ids) out[id] = out[id] / total;
  return out;
}

/** Who holds the best hand with the cards on the board right now (several on a tie). */
export function currentLeaders(hands: Record<string, Card[]>, board: Card[]): string[] {
  let best: HandValue | null = null;
  let leaders: string[] = [];
  for (const [id, cards] of Object.entries(hands)) {
    if (cards.length !== 2) continue;
    const v = evaluateHand([...cards, ...board]);
    const d = best ? compareHands(v, best) : 1;
    if (d > 0) {
      best = v;
      leaders = [id];
    } else if (d === 0) leaders.push(id);
  }
  return leaders;
}
