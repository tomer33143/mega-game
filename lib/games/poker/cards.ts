import { Rng, shuffle } from '@/lib/random';

/** A card is rank + suit, e.g. "As" (ace of spades), "Td" (ten of diamonds). */
export type Card = string;

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function newDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(r + s);
  return deck;
}

/** Fisher–Yates with the host's crypto rng (lib/random). */
export function shuffleDeck(rng: Rng): Card[] {
  return shuffle(newDeck(), rng);
}

/** 2..14 (ace high). */
export function rankValue(card: Card): number {
  return RANKS.indexOf(card[0]) + 2;
}

export function suitOf(card: Card): string {
  return card[1];
}
