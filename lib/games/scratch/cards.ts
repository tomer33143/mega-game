import type { ScratchCardId, ScratchTile } from '@/lib/protocol/scratch';
import { randomInt, shuffle, type Rng } from '@/lib/random';

/**
 * The six cards of the shop: what each costs, what it can pay, and its own little game.
 * What is under the foil is drawn on the TV the moment the card is bought. In `choice` cards
 * the player really chooses: where they scratch changes what they win.
 *
 * Tuning: every card gives back about nine tenths of its price on average
 * (`scratch.test.ts` counts it), the dear ones a little more, and the bigger the price the
 * bigger the top prize.
 */
export interface Ticket {
  no: number;
  card: ScratchCardId;
  price: number;
  tiles: ScratchTile[];
  /** Printed in the open (the chips of each duel). */
  print: number[];
  /** Choice cards: the places they chose, in order. */
  picked: number[];
  /** The places scratched clean. */
  opened: number[];
  /** They stopped climbing and took the chips. */
  took: boolean;
  /** Once it is all scratched. */
  prize: number | null;
  /** Nothing left to choose: opened by itself then, if the phone does not. */
  finishAt: number | null;
}

export interface ScratchCard {
  id: ScratchCardId;
  name: string;
  price: number;
  /** The biggest single prize on the card. */
  top: number;
  /** One line for the shop. */
  how: string;
  choice: boolean;
  draw(rng: Rng): { tiles: ScratchTile[]; print?: number[] };
  /** Choice cards: may this place be scratched now? */
  canPick?(t: Ticket, i: number): boolean;
  /** Nothing more to scratch. */
  complete(t: Ticket): boolean;
  prize(t: Ticket): number;
}

/** One of `[weight, value]` pairs; the weights need not add up to 1. */
function weighted(rng: Rng, table: ReadonlyArray<readonly [number, number]>): number {
  let x = rng() * table.reduce((n, [w]) => n + w, 0);
  for (const [w, v] of table) if ((x -= w) < 0) return v;
  return table[table.length - 1][1];
}

const tile = (k: ScratchTile['k'], v = 0): ScratchTile => ({ k, v });
const all = (t: Ticket) => t.opened.length >= t.tiles.length;
const at = (t: Ticket) => t.opened.map((i) => t.tiles[i]);
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** סלט פירות: what three of the same fruit pay, and how often. */
export const FRUITS = [10, 15, 30, 60, 120, 300] as const;
const FRUIT_ODDS: ReadonlyArray<readonly [number, number]> = [
  [0.6345, -1],
  [0.16, 0],
  [0.1, 1],
  [0.065, 2],
  [0.028, 3],
  [0.0085, 4],
  [0.004, 5],
];

/** קרב קוביות: the chips printed on each duel. */
const DUEL_CHIPS: ReadonlyArray<readonly [number, number]> = [
  [0.55, 5],
  [0.24, 10],
  [0.13, 20],
  [0.066, 50],
  [0.012, 100],
  [0.002, 600],
];

export const ISLAND_DIGS = 5;
const CHEST: ReadonlyArray<readonly [number, number]> = [
  [0.93, 50],
  [0.06, 200],
  [0.01, 1000],
];

/** הר הקרח: the chips on each ledge, and how likely it holds. */
export const LEDGES = [110, 160, 260, 480, 1000, 2000] as const;
const HOLDS = [0.86, 0.67, 0.6, 0.53, 0.47, 0.49] as const;

export const LUCKY_NUMBERS = 3;
export const LUCKY_OWN = 8;
const LUCKY_HIT = 0.102;
const LUCKY_CHIPS: ReadonlyArray<readonly [number, number]> = [
  [0.6, 100],
  [0.25, 200],
  [0.11, 500],
  [0.03, 1000],
  [0.01, 3000],
];
const LUCKY_MULT: ReadonlyArray<readonly [number, number]> = [
  [0.8, 1],
  [0.15, 2],
  [0.05, 3],
];

export const PALACE_DOORS = 3;
const PALACE_GEM = { chance: 0.01, chips: 5000 };

/** How deep into the island they may still dig: a compass is one more. */
export const digsLeft = (t: { picked: number[]; tiles: ReadonlyArray<ScratchTile | null> }) =>
  ISLAND_DIGS + t.picked.filter((i) => t.tiles[i]?.k === 'compass').length - t.picked.length;

export const SCRATCH_CARDS: ReadonlyArray<ScratchCard> = [
  {
    id: 'fruit',
    name: 'סלט פירות',
    price: 10,
    top: 300,
    how: '3 פירות זהים = הפרס שלהם',
    choice: false,
    draw(rng) {
      const win = weighted(rng, FRUIT_ODDS);
      // No other fruit may show up three times.
      const rest = shuffle(
        FRUITS.flatMap((_, f) => (f === win ? [] : [f, f])),
        rng,
      );
      const board = win < 0 ? rest.slice(0, 9) : [win, win, win, ...rest.slice(0, 6)];
      return { tiles: shuffle(board, rng).map((f) => tile('fruit', f)) };
    },
    complete: all,
    prize(t) {
      const win = FRUITS.findIndex((_, f) => t.tiles.filter((x) => x.v === f).length >= 3);
      return win < 0 ? 0 : FRUITS[win];
    },
  },
  {
    id: 'dice',
    name: 'קרב קוביות',
    price: 25,
    top: 600,
    how: '4 קרבות. קובייה גבוהה משל הבית = הפרס שבשורה',
    choice: false,
    draw: (rng) => ({
      tiles: Array.from({ length: 8 }, () => tile('die', 1 + randomInt(rng, 6))),
      print: Array.from({ length: 4 }, () => weighted(rng, DUEL_CHIPS)),
    }),
    complete: all,
    prize: (t) => sum(t.print.map((n, r) => (t.tiles[r * 2].v > t.tiles[r * 2 + 1].v ? n : 0))),
  },
  {
    id: 'island',
    name: 'אי המטמון',
    price: 50,
    top: 1000,
    how: 'בוחרים 5 מקומות לחפור. איפה התיבה?',
    choice: true,
    draw: (rng) => ({
      tiles: shuffle(
        [
          tile('chest', weighted(rng, CHEST)),
          tile('compass'),
          ...[20, 20, 10, 10, 10].map((v) => tile('coins', v)),
          ...Array.from({ length: 9 }, () => tile('sand')),
        ],
        rng,
      ),
    }),
    canPick: (t, i) => !t.picked.includes(i) && digsLeft(t) > 0,
    complete: (t) => digsLeft(t) <= 0 && t.opened.length >= t.picked.length,
    prize: (t) => sum(at(t).map((x) => x.v)),
  },
  {
    id: 'climb',
    name: 'הר הקרח',
    price: 100,
    top: 2000,
    how: 'מטפסים מדף למדף. לוקחים, או ממשיכים עד המפולת?',
    choice: true,
    draw: (rng) => ({
      tiles: LEDGES.map((v, i) => (rng() < HOLDS[i] ? tile('ledge', v) : tile('slide'))),
    }),
    canPick: (t, i) =>
      !t.took &&
      i === t.picked.length &&
      t.opened.length === t.picked.length &&
      !at(t).some((x) => x.k === 'slide'),
    complete: (t) => t.took || all(t) || at(t).some((x) => x.k === 'slide'),
    prize(t) {
      const last = at(t).pop();
      return last?.k === 'ledge' ? last.v : 0;
    },
  },
  {
    id: 'lucky',
    name: 'מספרי המזל',
    price: 250,
    top: 3000,
    how: 'מספר שלך = מספר מזל? הפרס שלך, ואולי גם פי 3',
    choice: false,
    draw(rng) {
      const pool = shuffle(
        Array.from({ length: 40 }, (_, i) => i + 1),
        rng,
      );
      const lucky = pool.splice(0, LUCKY_NUMBERS);
      const own = Array.from({ length: LUCKY_OWN }, () => ({
        k: 'number' as const,
        v: rng() < LUCKY_HIT ? lucky[randomInt(rng, LUCKY_NUMBERS)] : pool.pop()!,
        chips: weighted(rng, LUCKY_CHIPS),
      }));
      return {
        tiles: [
          ...lucky.map((v) => tile('lucky', v)),
          ...own,
          tile('mult', weighted(rng, LUCKY_MULT)),
        ],
      };
    },
    complete: all,
    prize(t) {
      const lucky = t.tiles.filter((x) => x.k === 'lucky').map((x) => x.v);
      const mult = t.tiles.find((x) => x.k === 'mult')!.v;
      return (
        mult *
        sum(t.tiles.map((x) => (x.k === 'number' && lucky.includes(x.v) ? (x.chips as number) : 0)))
      );
    },
  },
  {
    id: 'palace',
    name: 'ארמון היהלום',
    price: 500,
    top: 5000,
    how: '3 קומות, דלת אחת בכל קומה. למעלה מחכה מכפיל',
    choice: true,
    draw(rng) {
      const second = [tile('empty'), tile('coins', 100), tile('coins', 350)];
      if (rng() < PALACE_GEM.chance) second[0] = tile('gem', PALACE_GEM.chips);
      return {
        tiles: [
          ...shuffle([50, 150, 350], rng).map((v) => tile('coins', v)),
          ...shuffle(second, rng),
          ...shuffle([1, 1, 2], rng).map((v) => tile('mult', v)),
        ],
      };
    },
    // One door on each floor, from the ground up, and the last one is open.
    canPick: (t, i) =>
      Math.floor(i / PALACE_DOORS) === t.picked.length &&
      t.opened.length === t.picked.length &&
      t.picked.length < t.tiles.length / PALACE_DOORS,
    complete: (t) => t.opened.length >= t.tiles.length / PALACE_DOORS,
    prize(t) {
      const got = at(t);
      const mult = got.find((x) => x.k === 'mult')?.v ?? 1;
      return mult * sum(got.map((x) => (x.k === 'mult' ? 0 : x.v)));
    },
  },
];

export const cardOf = (id: ScratchCardId): ScratchCard => SCRATCH_CARDS.find((c) => c.id === id)!;
export const CHEAPEST = Math.min(...SCRATCH_CARDS.map((c) => c.price));

export function printTicket(card: ScratchCard, no: number, rng: Rng): Ticket {
  const { tiles, print = [] } = card.draw(rng);
  return {
    no,
    card: card.id,
    price: card.price,
    tiles,
    print,
    picked: [],
    opened: [],
    took: false,
    prize: null,
    finishAt: null,
  };
}

/**
 * The shop closes on a card in somebody's hand: what is on it is theirs. Places nobody chose
 * are taken in order (they were mixed when the card was printed); a climber stops where they
 * stand, and a mountain nobody set foot on is paid back.
 */
export function finishTicket(t: Ticket): Ticket {
  if (t.prize !== null) return t;
  const card = cardOf(t.card);
  let next = t;
  if (t.card === 'climb') {
    if (!t.picked.length) return { ...t, took: true, prize: t.price, finishAt: null };
    next = { ...t, took: true, opened: [...t.picked] };
  } else if (!card.choice) next = { ...t, opened: t.tiles.map((_, i) => i) };
  else
    for (let i = 0; i < t.tiles.length && !card.complete(next); i++) {
      next = { ...next, opened: [...next.picked] };
      if (card.canPick!(next, i))
        next = { ...next, picked: [...next.picked, i], opened: [...next.picked, i] };
    }
  return { ...next, prize: card.prize(next), finishAt: null };
}
