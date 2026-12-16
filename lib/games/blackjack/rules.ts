import { BLACKJACK_DECKS } from '@/lib/economy/config';
import { newDeck } from '@/lib/games/poker/cards';
import { Rng, shuffle } from '@/lib/random';

/**
 * Blackjack rules (stage 4): 6-deck shoe, dealer stands on soft 17, dealer
 * peeks for blackjack, natural pays 3:2, double on the first two cards, one
 * split (split aces take one card each), no insurance or surrender.
 */
export type Card = string;

export function newShoe(rng: Rng, decks = BLACKJACK_DECKS): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < decks; i++) cards.push(...newDeck());
  return shuffle(cards, rng);
}

/** 2..10, ace = 11 (counted soft). */
export function cardPoints(card: Card): number {
  const r = card[0];
  if (r === 'A') return 11;
  if ('TJQK'.includes(r)) return 10;
  return Number(r);
}

export function handTotal(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardPoints(c);
    if (c[0] === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: Card[]) => cards.length === 2 && handTotal(cards).total === 21;
export const isBust = (cards: Card[]) => handTotal(cards).total > 21;
/** Stands on every 17, soft 17 included. */
export const dealerHits = (cards: Card[]) => handTotal(cards).total < 17;
/** The dealer peeks when the up card is an ace or worth ten. */
export const dealerPeeks = (up: Card) => cardPoints(up) >= 10;

export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

/**
 * What a hand returns, stake included. `natural` = a two-card 21 that was not
 * split (a split 21 is a plain 21).
 */
export function handReturn(
  player: Card[],
  bet: number,
  dealer: Card[],
  natural: boolean,
): { result: HandResult; returned: number } {
  const dealerBj = isBlackjack(dealer);
  if (natural && !dealerBj) return { result: 'blackjack', returned: Math.floor((bet * 5) / 2) };
  if (natural && dealerBj) return { result: 'push', returned: bet };
  if (dealerBj) return { result: 'lose', returned: 0 };
  const p = handTotal(player).total;
  if (p > 21) return { result: 'bust', returned: 0 };
  const d = handTotal(dealer).total;
  if (d > 21 || p > d) return { result: 'win', returned: bet * 2 };
  if (p === d) return { result: 'push', returned: bet };
  return { result: 'lose', returned: 0 };
}

/** What the player may do on a hand (the phone uses the same rule as the host). */
export function legalMoves(
  hand: { cards: Card[]; bet: number; doubled: boolean; done: boolean },
  handsInSeat: number,
  splitHand: boolean,
  wallet: number,
): { hit: boolean; stand: boolean; double: boolean; split: boolean } {
  if (hand.done) return { hit: false, stand: false, double: false, split: false };
  const fresh = hand.cards.length === 2 && !hand.doubled;
  const splitAces = splitHand && hand.cards[0][0] === 'A';
  return {
    hit: !splitAces,
    stand: true,
    double: fresh && !splitAces && wallet >= hand.bet,
    split:
      fresh &&
      handsInSeat === 1 &&
      cardPoints(hand.cards[0]) === cardPoints(hand.cards[1]) &&
      wallet >= hand.bet,
  };
}
