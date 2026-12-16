import { MATH_HARD_SECONDS, MATH_MC_COUNT, TRIVIA_LEVELS } from '@/lib/economy/config';
import { Rng, seededRng, shuffle } from '@/lib/random';
import type { TriviaLevel, TriviaQuestion } from './questions';

/**
 * Math trivia (stage 4.5): exercises made on the spot from a seed (the seed is
 * kept in the game state, so a TV refresh shows the same ones). Three levels:
 *
 * - easy: + and − up to 100, the times table, exact division;
 * - medium: 2-digit × 1-digit, simple percents, squares up to 20, order of operations;
 * - hard: powers, whole roots, one-unknown equations, function values, factorial, whole logs.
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
