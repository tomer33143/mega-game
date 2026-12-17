import { Rng, shuffle } from '@/lib/random';

/**
 * Stage 8: the cards of the card-games category. A card is a short string:
 * rank (`A23456789TJQK`), suit (`s h d c`), and when two decks are mixed a deck
 * digit so every card stays unique ("7h2"). Jokers are `Xr` / `Xb` (red / black),
 * the black queen of מלכה שחורה is `Bs`. The face drawing (`cardSvg`) reads only
 * the first two characters.
 */
export type Card = string;

export const RANKS = 'A23456789TJQK';
export const SUITS = 'shdc';

/** A full deck (52, + 2 jokers), times `decks`. */
export function makeDeck(opts: { jokers?: boolean; decks?: number } = {}): Card[] {
  const decks = opts.decks ?? 1;
  const out: Card[] = [];
  for (let d = 1; d <= decks; d++) {
    const tag = decks > 1 ? String(d) : '';
    for (const s of SUITS) for (const r of RANKS) out.push(r + s + tag);
    if (opts.jokers) out.push('Xr' + tag, 'Xb' + tag);
  }
  return out;
}

export const shuffled = (cards: Card[], rng: Rng): Card[] => shuffle([...cards], rng);

export const isJoker = (c: Card) => c[0] === 'X';
/** 1 (A) … 13 (K); 0 for a joker. */
export const rankOf = (c: Card): number => (isJoker(c) ? 0 : RANKS.indexOf(c[0]) + 1);
export const suitOf = (c: Card): string => c[1];

/** Sort for a hand: by rank, then suit; jokers first. */
export function sortHand(cards: Card[]): Card[] {
  return [...cards].sort(
    (a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)),
  );
}

const RANK_NAME: Record<number, string> = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
/** "A", "2" … "10", "J", "Q", "K" (for texts). */
export const rankName = (rank: number): string => RANK_NAME[rank] ?? String(rank);

/** Deal `n` cards to each player from the top of `deck`; returns the hands and the rest. */
export function deal(
  deck: Card[],
  ids: string[],
  n: number,
): { hands: Record<string, Card[]>; rest: Card[] } {
  const hands: Record<string, Card[]> = Object.fromEntries(ids.map((id) => [id, []]));
  let i = 0;
  for (let k = 0; k < n; k++) for (const id of ids) hands[id].push(deck[i++]);
  return { hands, rest: deck.slice(i) };
}

/** The next seat after `id` among `ids` that passes `ok` (or null). */
export function nextSeat(ids: string[], id: string, ok: (p: string) => boolean): string | null {
  const i = ids.indexOf(id);
  for (let k = 1; k <= ids.length; k++) {
    const p = ids[(i + k) % ids.length];
    if (ok(p)) return p;
  }
  return null;
}
