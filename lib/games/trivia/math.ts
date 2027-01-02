import { MATH_HARD_SECONDS, MATH_MC_COUNT, TRIVIA_LEVELS } from '@/lib/economy/config';
import { Rng, seededRng, shuffle } from '@/lib/random';
import type { TriviaLevel, TriviaQuestion } from './questions';

/**
 * Math trivia (stage 4.5): exercises made on the spot from a seed (the seed is
 * kept in the game state, so a TV refresh shows the same ones). Three levels:
 *
 * - easy: + and − up to 100, the times table, exact division, a missing number, halves,
 *   change from 100, simple sequences;
 * - medium: 2-digit × 1-digit, simple percents, squares up to 20, order of operations,
 *   rectangles, averages, fractions, remainders, angles, clock time;
 * - hard: powers, whole roots, one-unknown equations, function values, factorial, whole logs,
 *   Pythagoras, divisors and multiples, growing sequences, discounts, binary, two unknowns, sums.
 *
 * Every answer is a whole number. Most are typed on a keypad; MATH_MC_COUNT per
 * game are multiple choice, with wrong answers made of the usual mistakes.
 * The id is the exercise itself, so the asked-questions history keeps games
 * from repeating one.
 */
export interface MathExercise {
  /** Topic in Hebrew (shown as a chip). */
  topic: string;
  /** The expression, shown left to right (e.g. "7 × 8"). */
  expr: string;
  /** Question text before the expression. */
  ask: string;
  answer: number;
  /** Usual wrong answers (for multiple choice). */
  mistakes: number[];
}

const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
const sup = (n: number) =>
  String(n)
    .split('')
    .map((d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)])
    .join('');
const HOW_MUCH = 'כמה זה';
/** Left-to-right isolation, so "7 × 8" is not mirrored inside Hebrew text. */
export const ltr = (s: string) => `\u2066${s}\u2069`;

type Gen = (rng: Rng) => MathExercise;

const EASY: Gen[] = [
  (rng) => {
    const a = int(rng, 12, 79);
    const b = int(rng, 8, 99 - a);
    return {
      topic: 'חיבור',
      ask: HOW_MUCH,
      expr: `${a} + ${b}`,
      answer: a + b,
      mistakes: [a + b + 10, a + b - 10, a + b + 1],
    };
  },
  (rng) => {
    const a = int(rng, 30, 100);
    const b = int(rng, 7, a - 5);
    return {
      topic: 'חיסור',
      ask: HOW_MUCH,
      expr: `${a} − ${b}`,
      answer: a - b,
      mistakes: [a - b + 10, a - b - 10, a + b],
    };
  },
  (rng) => {
    const a = int(rng, 3, 10);
    const b = int(rng, 3, 10);
    return {
      topic: 'לוח הכפל',
      ask: HOW_MUCH,
      expr: `${a} × ${b}`,
      answer: a * b,
      mistakes: [a * b + a, a * b - b, a + b],
    };
  },
  (rng) => {
    const b = int(rng, 2, 10);
    const q = int(rng, 3, 12);
    return {
      topic: 'חילוק',
      ask: HOW_MUCH,
      expr: `${b * q} ÷ ${b}`,
      answer: q,
      mistakes: [q + 1, q - 1, b * q - b],
    };
  },
  (rng) => {
    const b = int(rng, 6, 60);
    const x = int(rng, 4, 99 - b);
    return {
      topic: 'מספר חסר',
      ask: 'מה המספר החסר',
      expr: `□ + ${b} = ${x + b}`,
      answer: x,
      mistakes: [x + 2 * b, x + 10, x - 1, b],
    };
  },
  (rng) => {
    const step = int(rng, 2, 11);
    const a = int(rng, 1, 40);
    return {
      topic: 'סדרות',
      ask: 'מה המספר הבא בסדרה',
      expr: [0, 1, 2, 3].map((i) => a + i * step).join(', '),
      answer: a + 4 * step,
      mistakes: [a + 3 * step + 1, a + 5 * step, a + 4 * step + 1, a + 4 * step - 1],
    };
  },
  (rng) => {
    const half = int(rng, 11, 95);
    return {
      topic: 'חצאים',
      ask: 'כמה זה חצי מתוך',
      expr: `${half * 2}`,
      answer: half,
      mistakes: [half * 4, half + 5, half - 10, half + 10],
    };
  },
  (rng) => {
    const price = int(rng, 11, 93);
    return {
      topic: 'עודף',
      ask: 'משלמים ב-100 שקלים. כמה עודף מקבלים על קנייה של',
      expr: `${price}`,
      answer: 100 - price,
      mistakes: [110 - price, 90 - price, 101 - price, 100 + price],
    };
  },
];

const MEDIUM: Gen[] = [
  (rng) => {
    const a = int(rng, 12, 98);
    const b = int(rng, 3, 9);
    const tens = Math.floor(a / 10) * 10;
    return {
      topic: 'כפל',
      ask: HOW_MUCH,
      expr: `${a} × ${b}`,
      answer: a * b,
      // Forgot to carry; multiplied only the tens; off by one row.
      mistakes: [tens * b + (((a % 10) * b) % 10), tens * b, a * b + a, a * b - b],
    };
  },
  (rng) => {
    const p = pick(rng, [10, 20, 25, 50, 75, 5, 30, 40]);
    const unit = 100 / gcd(100, p);
    const n = unit * int(rng, 2, Math.max(2, Math.floor(400 / unit)));
    const ans = (n * p) / 100;
    return {
      topic: 'אחוזים',
      ask: `כמה זה ${ltr(`${p}%`)} מתוך`,
      expr: `${n}`,
      answer: ans,
      mistakes: [n - ans, ans * 10, Math.round(n / p), ans + p],
    };
  },
  (rng) => {
    const n = int(rng, 11, 20);
    return {
      topic: 'ריבועים',
      ask: HOW_MUCH,
      expr: `${n}²`,
      answer: n * n,
      mistakes: [2 * n, n * n + n, n * (n - 1), n * n - 10],
    };
  },
  (rng) => {
    const a = int(rng, 2, 20);
    const b = int(rng, 2, 9);
    const c = int(rng, 2, 9);
    const form = int(rng, 0, 2);
    if (form === 0)
      return {
        topic: 'סדר פעולות',
        ask: HOW_MUCH,
        expr: `${a} + ${b} × ${c}`,
        answer: a + b * c,
        mistakes: [(a + b) * c, a * b + c, a + b + c],
      };
    if (form === 1)
      return {
        topic: 'סדר פעולות',
        ask: HOW_MUCH,
        expr: `(${a} + ${b}) × ${c}`,
        answer: (a + b) * c,
        mistakes: [a + b * c, a * c + b, (a + b) * c + c],
      };
    const d = int(rng, 2, Math.min(9, a * b - 1));
    return {
      topic: 'סדר פעולות',
      ask: HOW_MUCH,
      expr: `${a} × ${b} − ${d}`,
      answer: a * b - d,
      mistakes: [a * (b - d), a * b + d, a + b - d],
    };
  },
  (rng) => {
    const a = int(rng, 6, 30);
    const b = int(rng, 3, a - 1);
    const area = rng() < 0.5;
    return {
      topic: 'מלבנים',
      ask: area ? 'מה השטח של מלבן שצלעותיו' : 'מה ההיקף של מלבן שצלעותיו',
      expr: `${a}, ${b}`,
      answer: area ? a * b : 2 * (a + b),
      mistakes: [area ? 2 * (a + b) : a * b, a + b, 2 * a + b, a * b + a],
    };
  },
  (rng) => {
    const avg = int(rng, 8, 60);
    const d = int(rng, 2, 7);
    const e = int(rng, 1, 7);
    const xs = [avg - d, avg - e + d, avg + e];
    return {
      topic: 'ממוצע',
      ask: 'מה הממוצע של',
      expr: xs.join(', '),
      answer: avg,
      mistakes: [avg * 3, avg + 1, avg - 1, avg + 2],
    };
  },
  (rng) => {
    const den = pick(rng, [3, 4, 5, 6, 8]);
    const num = int(rng, 2, den - 1);
    const unit = int(rng, 3, 20);
    return {
      topic: 'שברים',
      ask: `כמה זה ${ltr(`${num}/${den}`)} מתוך`,
      expr: `${unit * den}`,
      answer: unit * num,
      mistakes: [unit, unit * (den - num), unit * (num + 1), unit * den - num],
    };
  },
  (rng) => {
    const b = int(rng, 3, 12);
    const r = int(rng, 1, b - 1);
    const n = b * int(rng, 3, 15) + r;
    return {
      topic: 'שארית',
      ask: 'מה השארית בחילוק',
      expr: `${n} ÷ ${b}`,
      answer: r,
      mistakes: [Math.floor(n / b), b - r, r + 1, 0],
    };
  },
  (rng) => {
    const a = int(rng, 20, 95);
    const b = int(rng, 15, 165 - a);
    return {
      topic: 'משולשים',
      ask: 'מה הזווית השלישית, במעלות, במשולש עם הזוויות',
      expr: `${a}°, ${b}°`,
      answer: 180 - a - b,
      mistakes: [a + b, 190 - a - b, 360 - a - b, 180 - a],
    };
  },
  (rng) => {
    const h = int(rng, 1, 6);
    const m = pick(rng, [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    return {
      topic: 'זמן',
      ask: 'כמה דקות עוברות מחצות ועד השעה',
      expr: `0${h}:${String(m).padStart(2, '0')}`,
      answer: h * 60 + m,
      mistakes: [h * 100 + m, h * 60, h * 50 + m, h * 60 + m + 10],
    };
  },
];

const HARD: Gen[] = [
  (rng) => {
    const [base, maxExp] = pick(rng, [
      [2, 12],
      [3, 6],
      [4, 5],
      [5, 4],
      [6, 3],
      [7, 3],
      [9, 3],
      [11, 3],
    ] as const);
    const e = int(rng, 3, maxExp);
    const ans = base ** e;
    return {
      topic: 'חזקות',
      ask: HOW_MUCH,
      expr: `${base}${sup(e)}`,
      answer: ans,
      mistakes: [base * e, base ** (e - 1), ans * base, ans + base],
    };
  },
  (rng) => {
    if (rng() < 0.6) {
      const r = int(rng, 11, 30);
      return {
        topic: 'שורשים',
        ask: HOW_MUCH,
        expr: `√${r * r}`,
        answer: r,
        mistakes: [Math.round((r * r) / 2), r + 1, r - 1, r * 2],
      };
    }
    const r = int(rng, 3, 12);
    return {
      topic: 'שורשים',
      ask: HOW_MUCH,
      expr: `∛${r ** 3}`,
      answer: r,
      mistakes: [Math.round(r ** 3 / 3), r + 1, r - 1, r * r],
    };
  },
  (rng) => {
    const x = int(rng, -9, 15) || 4;
    const a = int(rng, 2, 9);
    const b = int(rng, -20, 30) || 7;
    const c = a * x + b;
    const bTxt = b < 0 ? `− ${-b}` : `+ ${b}`;
    return {
      topic: 'משוואות',
      ask: 'מה x אם',
      expr: `${a}x ${bTxt} = ${c}`,
      answer: x,
      // Moved b with the wrong sign; forgot to divide by a.
      mistakes: [(c + b) / a, c - b, -x, x + 1].map((v) => Math.round(v)),
    };
  },
  (rng) => {
    const a = int(rng, 2, 5);
    const b = int(rng, -9, 12) || 3;
    const x = int(rng, 2, 7) * (rng() < 0.3 ? -1 : 1);
    const bTxt = b < 0 ? `− ${-b}` : `+ ${b}`;
    const xTxt = x < 0 ? `(${x})` : `${x}`;
    return {
      topic: 'פונקציות',
      ask: `${ltr(`f(x) = ${a}x² ${bTxt}`)}. כמה זה`,
      expr: `f(${xTxt})`,
      answer: a * x * x + b,
      // (ax)² instead of a·x²; 2x instead of x²; forgot b.
      mistakes: [(a * x) ** 2 + b, a * 2 * x + b, a * x * x, a * x * x - b],
    };
  },
  (rng) => {
    const n = int(rng, 4, 7);
    let f = 1;
    for (let i = 2; i <= n; i++) f *= i;
    return {
      topic: 'עצרת',
      ask: HOW_MUCH,
      expr: `${n}!`,
      answer: f,
      mistakes: [(n * (n + 1)) / 2, f / n, f * (n + 1), n * n],
    };
  },
  (rng) => {
    const [base, maxE] = pick(rng, [
      [2, 10],
      [3, 6],
      [10, 6],
      [5, 4],
    ] as const);
    const e = int(rng, 2, maxE);
    return {
      topic: 'לוגריתמים',
      ask: HOW_MUCH,
      expr: `log${subscript(base)}(${base ** e})`,
      answer: e,
      mistakes: [e + 1, e - 1, Math.round(base ** e / base), base * e],
    };
  },
  (rng) => {
    const [a, b, c] = pick(rng, [
      [3, 4, 5],
      [5, 12, 13],
      [8, 15, 17],
      [7, 24, 25],
      [20, 21, 29],
      [9, 40, 41],
    ] as const);
    const k = int(rng, 1, c > 20 ? 3 : 6);
    return {
      topic: 'פיתגורס',
      ask: 'מה אורך היתר במשולש ישר זווית שניצביו',
      expr: `${a * k}, ${b * k}`,
      answer: c * k,
      mistakes: [(a + b) * k, (c + 1) * k, (b + 2) * k + 1, (b - a) * k],
    };
  },
  (rng) => {
    const g = int(rng, 3, 18);
    const m = int(rng, 2, 7);
    const n = m + 1 + (rng() < 0.5 && m % 2 ? 1 : 0);
    const lcm = rng() < 0.5;
    return {
      topic: 'מחלקים וכפולות',
      ask: lcm ? 'מה הכפולה המשותפת הקטנה ביותר של' : 'מה המחלק המשותף הגדול ביותר של',
      expr: `${g * m}, ${g * n}`,
      answer: lcm ? g * m * n : g,
      mistakes: lcm ? [g * g * m * n, g, g * (m + n), g * n * 2] : [g * m, 1, g * 2, m * n],
    };
  },
  (rng) => {
    const a = int(rng, 1, 12);
    const d = int(rng, 1, 6);
    const grow = int(rng, 1, 5);
    const xs = [a];
    for (let i = 0; i < 5; i++) xs.push(xs[i] + d + i * grow);
    const last = xs[5];
    return {
      topic: 'סדרות',
      ask: 'מה המספר הבא בסדרה',
      expr: xs.slice(0, 5).join(', '),
      answer: last,
      mistakes: [2 * xs[4] - xs[3], last + grow, last + 1, last - 1],
    };
  },
  (rng) => {
    const p = pick(rng, [10, 20, 25, 30, 40, 50]);
    const price = (100 / gcd(100, p)) * int(rng, 3, Math.floor(600 / (100 / gcd(100, p))));
    const up = rng() < 0.4;
    const part = (price * p) / 100;
    return {
      topic: 'אחוזים',
      ask: up
        ? `מחיר עלה ב-${ltr(`${p}%`)}. מה המחיר החדש, אם קודם היה`
        : `הנחה של ${ltr(`${p}%`)}. מה המחיר החדש, אם קודם היה`,
      expr: `${price}`,
      answer: up ? price + part : price - part,
      mistakes: [part, up ? price - part : price + part, up ? price + p : price - p, price],
    };
  },
  (rng) => {
    const n = int(rng, 9, 63);
    return {
      topic: 'בינארי',
      ask: 'איזה מספר רגיל הוא המספר הבינארי',
      expr: n.toString(2),
      answer: n,
      mistakes: [n + 1, n - 1, n * 2, n + 4],
    };
  },
  (rng) => {
    const x = int(rng, 6, 40);
    const y = int(rng, 2, x - 2);
    return {
      topic: 'נעלמים',
      ask: 'מה x אם',
      expr: `x + y = ${x + y},  x − y = ${x - y}`,
      answer: x,
      mistakes: [y, x + y, 2 * x, x - y],
    };
  },
  (rng) => {
    const n = pick(rng, [10, 20, 30, 40, 50, 60, 100, 12, 15, 25]);
    return {
      topic: 'סכום',
      ask: 'מה הסכום של כל המספרים השלמים',
      expr: `1 + 2 + … + ${n}`,
      answer: (n * (n + 1)) / 2,
      mistakes: [n * n, (n * (n - 1)) / 2, n * (n + 1), (n * n) / 2],
    };
  },
];

function subscript(n: number): string {
  return String(n)
    .split('')
    .map((d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)])
    .join('');
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

const BY_LEVEL: Record<TriviaLevel, Gen[]> = { 1: EASY, 2: MEDIUM, 3: HARD };

export function makeExercise(rng: Rng, level: TriviaLevel): MathExercise {
  return pick(rng, BY_LEVEL[level])(rng);
}

/** Three wrong answers from the usual mistakes, all different and not the answer. */
export function distractors(ex: MathExercise, rng: Rng): number[] {
  const out: number[] = [];
  const add = (v: number) => {
    if (Number.isInteger(v) && v !== ex.answer && !out.includes(v)) out.push(v);
  };
  shuffle(ex.mistakes, rng).forEach(add);
  for (let k = 1; out.length < 3 && k < 50; k++)
    add(ex.answer + (k % 2 ? k : -k) * (k > 4 ? 2 : 1));
  return out.slice(0, 3);
}

export function exerciseQuestion(
  ex: MathExercise,
  level: TriviaLevel,
  asMc: boolean,
  rng: Rng,
): TriviaQuestion {
  const base = {
    id: `MATH:${ex.ask}|${ex.expr}`,
    level,
    topic: ex.topic,
    q: `${ex.ask} ${ltr(ex.expr)}?`,
  };
  return asMc
    ? {
        ...base,
        type: 'mc',
        answer: String(ex.answer),
        wrong: distractors(ex, rng).map(String),
      }
    : { ...base, type: 'keypad', answer: ex.answer };
}

/**
 * The 10 exercises of a math game from its seed: levels by TRIVIA_LEVELS,
 * MATH_MC_COUNT multiple-choice ones at random places, never an exercise asked
 * before (`asked`) or twice in the game, never the same topic twice in a row.
 */
export function mathGame(
  seed: number,
  asked: ReadonlySet<string> = new Set(),
): Array<{ q: TriviaQuestion; seconds?: number }> {
  const rng = seededRng(seed);
  const n = TRIVIA_LEVELS.length;
  const mcSlots = new Set(
    shuffle(
      Array.from({ length: n }, (_, i) => i),
      rng,
    ).slice(0, MATH_MC_COUNT),
  );
  const used = new Set<string>();
  const out: Array<{ q: TriviaQuestion; seconds?: number }> = [];
  let prevTopic = '';
  for (let i = 0; i < n; i++) {
    const level = TRIVIA_LEVELS[i];
    let q: TriviaQuestion | null = null;
    for (let t = 0; t < 60; t++) {
      const ex = makeExercise(rng, level);
      const cand = exerciseQuestion(ex, level, mcSlots.has(i), rng);
      const fresh = !used.has(cand.id) && !asked.has(cand.id);
      if (!fresh) continue;
      if (ex.topic === prevTopic && t < 40) continue;
      q = cand;
      break;
    }
    if (!q) {
      const ex = makeExercise(rng, level);
      q = exerciseQuestion(ex, level, mcSlots.has(i), rng);
    }
    used.add(q.id);
    prevTopic = q.topic;
    out.push({ q, ...(level === 3 ? { seconds: MATH_HARD_SECONDS } : {}) });
  }
  return out;
}
