import { seededRng } from '@/lib/random';

/**
 * Stage 19: the cards of סמל כפול, from a projective plane of a prime order `q`: q²+q+1 cards of
 * q+1 symbols, and every two cards share exactly one. Nothing here is written by hand.
 */
export const deckSize = (q: number): number => q * q + q + 1;

const DECKS = new Map<number, number[][]>();

/** Every card, as places in the game's list of symbols. */
export function plane(q: number): number[][] {
  const known = DECKS.get(q);
  if (known) return known;
  const range = Array.from({ length: q }, (_, i) => i);
  const cards = [Array.from({ length: q + 1 }, (_, i) => i)];
  for (const i of range) cards.push([0, ...range.map((j) => q + 1 + q * i + j)]);
  for (const i of range)
    for (const j of range)
      cards.push([i + 1, ...range.map((k) => q + 1 + q * k + ((i * k + j) % q))]);
  DECKS.set(q, cards);
  return cards;
}

export const cardSymbols = (q: number, symbols: readonly string[], card: number): string[] =>
  plane(q)[card].map((i) => symbols[i]);

/** The one symbol two cards share. */
export function shared(q: number, symbols: readonly string[], a: number, b: number): string {
  const other = new Set(plane(q)[b]);
  return symbols[plane(q)[a].find((i) => other.has(i))!];
}

/** Where a symbol sits on a card, in a circle of radius 1: its centre, its own circle, its turn. */
export interface Spot {
  x: number;
  y: number;
  r: number;
  turn: number;
}

const LAYOUTS = new Map<string, Spot[]>();
/** Air between two symbols, and between a symbol and the edge. */
const GAP = 0.02;
const EDGE = 0.95;

/**
 * The arrangement of one card, the same wherever it is drawn (it depends only on the card's
 * number). Circles of different sizes start anywhere and push each other away; when they
 * cannot settle, all of them shrink a little.
 */
export function layout(q: number, card: number): Spot[] {
  const key = `${q}:${card}`;
  const known = LAYOUTS.get(key);
  if (known) return known;
  const rng = seededRng(q * 7919 + card * 104729 + 13);
  const n = q + 1;
  const base = n > 6 ? 0.268 : 0.3;
  const spots: Spot[] = Array.from({ length: n }, (_, i) => {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * 0.6;
    return {
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      // From small to big, evenly, so every card has both.
      r: base * (0.8 + (0.42 * i) / (n - 1)),
      turn: Math.round(rng() * 360),
    };
  });
  for (let step = 0; ; step++) {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const a = spots[i];
      for (let j = i + 1; j < n; j++) {
        const b = spots[j];
        const dx = b.x - a.x || 1e-3;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const over = a.r + b.r + GAP - d;
        if (over <= 0) continue;
        worst = Math.max(worst, over);
        const k = (over * 0.5) / d;
        a.x -= dx * k;
        a.y -= dy * k;
        b.x += dx * k;
        b.y += dy * k;
      }
      const d = Math.hypot(a.x, a.y);
      const out = d + a.r - EDGE;
      if (out > 0) {
        worst = Math.max(worst, out);
        a.x -= (a.x / d) * out;
        a.y -= (a.y / d) * out;
      }
    }
    if (worst < 0.004) break;
    if (step % 160 === 159) for (const s of spots) s.r *= 0.985;
  }
  LAYOUTS.set(key, spots);
  return spots;
}

/** A fixed ink for every symbol of the memory bank, in its order. All read on a light card. */
const INKS: Record<string, string> = {
  r: '#d81e35',
  o: '#e06a00',
  y: '#c79200',
  g: '#1f8f3a',
  t: '#008c95',
  b: '#1c66d6',
  p: '#7a34c9',
  k: '#d6328f',
  n: '#84512a',
  s: '#3c475c',
};
const INK_OF =
  'sogpkgrnnsnboo' +
  'oyyprroynkkynk' +
  'gggryogrktbosb' +
  'yontrrynsskbng' +
  'rtbgpbsgkbgpnr' +
  'sonrrrybtrgtsb' +
  'rsynrypsoyobnt' +
  'nsobrprtpnsybs' +
  'ybytpkspobbrop' +
  'rytkgbpstnropb';
export const inkOf = (symbol: string): string => INKS[INK_OF[Number(symbol.slice(4)) - 1]];
