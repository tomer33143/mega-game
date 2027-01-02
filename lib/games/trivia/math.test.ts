import { describe, expect, it } from 'vitest';
import { MATH_HARD_SECONDS, MATH_MC_COUNT, TRIVIA_LEVELS } from '@/lib/economy/config';
import { seededRng } from '@/lib/random';
import { distractors, makeExercise, mathGame } from './math';
import { getGameModule } from '../registry';
import { TriviaState } from './module';

/** Stage 4.5 M3: math exercises from a seed. */
const LIMIT: Record<1 | 2 | 3, number> = { 1: 200, 2: 2000, 3: 10000 };

describe('math exercises', () => {
  for (const level of [1, 2, 3] as const) {
    it(`level ${level}: 10,000 exercises, whole answers in range, 3 different wrong answers`, () => {
      const rng = seededRng(level * 1000);
      const topics = new Set<string>();
      for (let i = 0; i < 10_000; i++) {
        const ex = makeExercise(rng, level);
        topics.add(ex.topic);
        expect(Number.isInteger(ex.answer), ex.expr).toBe(true);
        expect(Math.abs(ex.answer), ex.expr).toBeLessThanOrEqual(LIMIT[level]);
        if (level < 3) expect(ex.answer, ex.expr).toBeGreaterThanOrEqual(0);
        const wrong = distractors(ex, rng);
        expect(wrong, ex.expr).toHaveLength(3);
        expect(new Set(wrong).size, ex.expr).toBe(3);
        for (const w of wrong) {
          expect(Number.isInteger(w), ex.expr).toBe(true);
          expect(w, ex.expr).not.toBe(ex.answer);
        }
      }
      expect(topics.size).toBeGreaterThanOrEqual(4);
    });
  }

  it('every level has more than 1,000 different exercises, all of them varied', () => {
    for (const level of [1, 2, 3] as const) {
      const rng = seededRng(level * 77);
      const seen = new Set<string>();
      const topics = new Set<string>();
      for (let i = 0; i < 30_000; i++) {
        const ex = makeExercise(rng, level);
        seen.add(`${ex.ask}|${ex.expr}`);
        topics.add(ex.topic);
      }
      expect(seen.size, `level ${level}`).toBeGreaterThan(1000);
      expect(topics.size, `level ${level}`).toBeGreaterThanOrEqual(8);
    }
  });

  it('a few exercises check out by hand', () => {
    const rng = seededRng(7);
    for (let i = 0; i < 2000; i++) {
      const ex = makeExercise(rng, 1);
      const m = ex.expr.match(/^(\d+) ([+−×÷]) (\d+)$/);
      if (!m) continue;
      const [a, op, b] = [Number(m[1]), m[2], Number(m[3])];
      const want = op === '+' ? a + b : op === '−' ? a - b : op === '×' ? a * b : a / b;
      expect(ex.answer, ex.expr).toBe(want);
    }
  });
});

describe('a math game', () => {
  it('10 exercises by level, multiple choice in some, 30 seconds on the hard level', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const game = mathGame(seed);
      expect(game.map((g) => g.q.level)).toEqual([...TRIVIA_LEVELS]);
      expect(game.filter((g) => g.q.type === 'mc')).toHaveLength(MATH_MC_COUNT);
      expect(game.filter((g) => g.q.type === 'keypad')).toHaveLength(10 - MATH_MC_COUNT);
      for (const g of game) {
        expect(g.seconds).toBe(g.q.level === 3 ? MATH_HARD_SECONDS : undefined);
        // The expression is isolated left to right inside the Hebrew text.
        expect(g.q.q).toContain('⁦');
        if (g.q.type === 'mc') {
          expect(new Set([g.q.answer, ...g.q.wrong]).size).toBe(4);
        }
      }
      expect(new Set(game.map((g) => g.q.id)).size).toBe(10);
    }
  });

  it('the same seed gives the same exercises (a TV refresh keeps them)', () => {
    expect(mathGame(42)).toEqual(mathGame(42));
    expect(mathGame(42)).not.toEqual(mathGame(43));
  });

  it('3 games in a row never repeat an exercise', () => {
    for (let run = 0; run < 30; run++) {
      const asked = new Set<string>();
      for (let game = 0; game < 3; game++) {
        const qs = mathGame(run * 10 + game, asked);
        for (const g of qs) {
          expect(asked.has(g.q.id)).toBe(false);
          asked.add(g.q.id);
        }
      }
      expect(asked.size).toBe(30);
    }
  });

  it('the module keeps the seed in its state and plays keypad answers', () => {
    const rng = seededRng(5);
    const mod = getGameModule('trivia_math')!;
    let s = mod.start({ playerIds: ['a', 'b'], now: 0, rng, stacks: {} } as never) as TriviaState;
    expect(s.category).toBe('math');
    expect(typeof s.seed).toBe('number');
    const ctx = (now: number) => ({ now, rng, isConnected: () => true });
    s = mod.onTick(s, ctx(s.stageEndsAt));
    const q = s.questions[0];
    const now = s.stageStartedAt + 100;
    const right = q.type === 'mc' ? q.correct : q.correct;
    const wrong = q.type === 'mc' ? ((q.correct as number) + 1) % 4 : (q.correct as number) + 1;
    s = mod.onAction(s, 'a', { type: 'answer', index: 0, value: right }, ctx(now));
    s = mod.onAction(s, 'b', { type: 'answer', index: 0, value: wrong }, ctx(now));
    expect(s.points.a).toBeGreaterThan(0);
    expect(s.points.b).toBe(0);
  });
});
