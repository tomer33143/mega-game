import { Card, rankValue, suitOf } from './cards';

/**
 * Hand evaluator (stage 3, M2): the best 5-card hand out of up to 7 cards.
 * Works on fewer cards too (the phone shows "זוג מלכים" before the flop).
 *
 * The score is an array compared left to right: [category, ...tiebreakers].
 */
export enum HandCategory {
  HighCard = 0,
  Pair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export interface HandValue {
  category: HandCategory;
  /** [category, ...tiebreak ranks]. Compare with compareHands. */
  score: number[];
  /** The cards that make the hand (up to 5). */
  best: Card[];
  /** Hebrew name, e.g. "זוג מלכים", "פול האוס: מלכים על שביעיות". */
  name: string;
}

const PLURAL: Record<number, string> = {
  14: 'אסים',
  13: 'מלכים',
  12: 'מלכות',
  11: 'נסיכים',
  10: 'עשרות',
  9: 'תשיעיות',
  8: 'שמיניות',
  7: 'שביעיות',
  6: 'שישיות',
  5: 'חמישיות',
  4: 'רביעיות',
  3: 'שלישיות',
  2: 'שתיים',
};

const SINGLE: Record<number, string> = {
  14: 'אס',
  13: 'מלך',
  12: 'מלכה',
  11: 'נסיך',
};

export const rankPlural = (r: number) => PLURAL[r];
export const rankSingle = (r: number) => SINGLE[r] ?? String(r);

export function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

export function compareHands(a: HandValue, b: HandValue): number {
  return compareScores(a.score, b.score);
}

/** Highest straight in a set of rank values (ace also plays low). Returns the top rank or 0. */
function straightTop(values: Set<number>): number {
  const has = (v: number) => values.has(v) || (v === 1 && values.has(14));
  for (let top = 14; top >= 5; top--) {
    let ok = true;
    for (let v = top; v > top - 5; v--) if (!has(v)) ok = false;
    if (ok) return top;
  }
  return 0;
}

/** The 5 cards of a straight ending at `top`, picked from `cards`. */
function straightCards(cards: Card[], top: number): Card[] {
  const out: Card[] = [];
  for (let v = top; v > top - 5; v--) {
    const want = v === 1 ? 14 : v;
    const c = cards.find((x) => rankValue(x) === want && !out.includes(x));
    if (c) out.push(c);
  }
  return out;
}

export function evaluateHand(cards: ReadonlyArray<Card>): HandValue {
  const sorted = [...cards].sort((a, b) => rankValue(b) - rankValue(a));
  const byRank = new Map<number, Card[]>();
  const bySuit = new Map<string, Card[]>();
  for (const c of sorted) {
    byRank.set(rankValue(c), [...(byRank.get(rankValue(c)) ?? []), c]);
    bySuit.set(suitOf(c), [...(bySuit.get(suitOf(c)) ?? []), c]);
  }
  // Rank groups, biggest group first, then higher rank.
  const groups = [...byRank.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
  const kickers = (exclude: number[], n: number) =>
    sorted.filter((c) => !exclude.includes(rankValue(c))).slice(0, n);

  const flushCards = [...bySuit.values()].find((g) => g.length >= 5) ?? null;
  if (flushCards) {
    const top = straightTop(new Set(flushCards.map(rankValue)));
    if (top) {
      return {
        category: HandCategory.StraightFlush,
        score: [HandCategory.StraightFlush, top],
        best: straightCards(flushCards, top),
        name: top === 14 ? 'רויאל פלאש!' : `סטרייט פלאש עד ה${rankSingle(top)}`,
      };
    }
  }

  const [g1, g2] = groups;
  if (g1 && g1[1].length === 4) {
    const k = kickers([g1[0]], 1);
    return {
      category: HandCategory.Quads,
      score: [HandCategory.Quads, g1[0], ...k.map(rankValue)],
      best: [...g1[1], ...k],
      name: `רביעיית ${rankPlural(g1[0])}`,
    };
  }

  if (g1 && g1[1].length === 3 && g2 && g2[1].length >= 2) {
    return {
      category: HandCategory.FullHouse,
      score: [HandCategory.FullHouse, g1[0], g2[0]],
      best: [...g1[1], ...g2[1].slice(0, 2)],
      name: `פול האוס: ${rankPlural(g1[0])} על ${rankPlural(g2[0])}`,
    };
  }

  if (flushCards) {
    const best = flushCards.slice(0, 5);
    return {
      category: HandCategory.Flush,
      score: [HandCategory.Flush, ...best.map(rankValue)],
      best,
      name: `פלאש עד ה${rankSingle(rankValue(best[0]))}`,
    };
  }

  const top = straightTop(new Set(sorted.map(rankValue)));
  if (top) {
    return {
      category: HandCategory.Straight,
      score: [HandCategory.Straight, top],
      best: straightCards(sorted, top),
      name: `סטרייט עד ה${rankSingle(top)}`,
    };
  }

  if (g1 && g1[1].length === 3) {
    const k = kickers([g1[0]], 2);
    return {
      category: HandCategory.Trips,
      score: [HandCategory.Trips, g1[0], ...k.map(rankValue)],
      best: [...g1[1], ...k],
      name: `שלישיית ${rankPlural(g1[0])}`,
    };
  }

  if (g1 && g1[1].length === 2 && g2 && g2[1].length === 2) {
    const k = kickers([g1[0], g2[0]], 1);
    return {
      category: HandCategory.TwoPair,
      score: [HandCategory.TwoPair, g1[0], g2[0], ...k.map(rankValue)],
      best: [...g1[1], ...g2[1], ...k],
      name: `שני זוגות: ${rankPlural(g1[0])} ו${rankPlural(g2[0])}`,
    };
  }

  if (g1 && g1[1].length === 2) {
    const k = kickers([g1[0]], 3);
    return {
      category: HandCategory.Pair,
      score: [HandCategory.Pair, g1[0], ...k.map(rankValue)],
      best: [...g1[1], ...k],
      name: `זוג ${rankPlural(g1[0])}`,
    };
  }

  const best = sorted.slice(0, 5);
  return {
    category: HandCategory.HighCard,
    score: [HandCategory.HighCard, ...best.map(rankValue)],
    best,
    name: best.length ? `קלף גבוה: ${rankSingle(rankValue(best[0]))}` : '',
  };
}
