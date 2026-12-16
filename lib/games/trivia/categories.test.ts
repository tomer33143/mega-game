import { afterEach, describe, expect, it } from 'vitest';
import { checkBalance, mintedChips, TRIVIA_LEVELS } from '@/lib/economy';
import { GAME_CATALOG, GameId } from '@/lib/evening/games';
import { playEvening, seeded } from '@/lib/evening/simulate';
import { getGameModule } from '../registry';
import { ALL_MEDIA_KINDS, setMediaReady, TRIVIA_BANK_ORDER, TRIVIA_CATEGORIES } from './categories';
import fs from 'node:fs';
import path from 'node:path';
import { playQuestion, startTrivia, TriviaState } from './module';
import { TRIVIA_BANKS, TriviaBankId, TriviaQuestion } from './questions';
import { orderInversions, orderShare } from './scoring';
import { pickCategoryQuestions, pickMixQuestions } from './select';

/** Stage 4.5 M2: a trivia game per category on one engine. */
const T0 = 1_700_000_000_000;

afterEach(() => setMediaReady(ALL_MEDIA_KINDS));

describe('trivia categories', () => {
  it('every category is a playable catalog game with a module', () => {
    for (const cat of Object.values(TRIVIA_CATEGORIES)) {
      const def = GAME_CATALOG[cat.gameId as GameId];
      expect(def, cat.id).toBeDefined();
      expect(def.kind).toBe('prize');
      expect(def.category).toBe('trivia');
      expect(def.available).toBe(true);
      expect(getGameModule(cat.gameId)?.id).toBe(cat.gameId);
    }
  });

  for (const bank of TRIVIA_BANK_ORDER.filter((b): b is TriviaBankId => b !== 'math')) {
    it(`${bank}: 10 questions by level, from its bank, no fact twice, no picture it cannot draw`, () => {
      setMediaReady([]);
      const ids = new Set(TRIVIA_BANKS[bank].map((q) => q.id));
      for (let seed = 1; seed <= 120; seed++) {
        const picked = pickCategoryQuestions(seeded(seed), bank);
        expect(picked.map((p) => p.q.level)).toEqual([...TRIVIA_LEVELS]);
        expect(new Set(picked.map((p) => p.q.id)).size).toBe(10);
        const facts = picked.map((p) => p.q.fact).filter(Boolean);
        expect(new Set(facts).size).toBe(facts.length);
        for (const p of picked) {
          expect(ids.has(p.q.id)).toBe(true);
          expect(p.bank).toBe(bank);
          expect(p.q.media).toBeUndefined();
        }
      }
    });
  }

  it('every picture a question uses exists in public/trivia', () => {
    const root = path.resolve(__dirname, '../../../public/trivia');
    const shapes = JSON.parse(fs.readFileSync(path.join(root, 'shapes.json'), 'utf8')) as {
      shapes: Record<string, { d: string }>;
    };
    const israel = JSON.parse(fs.readFileSync(path.join(root, 'israel.json'), 'utf8')) as {
      d: string;
    };
    expect(israel.d.length).toBeGreaterThan(200);
    let n = 0;
    for (const bank of Object.values(TRIVIA_BANKS))
      for (const q of bank) {
        const m = q.media;
        if (!m || m.kind === 'israel_map') continue;
        n++;
        if (m.kind === 'flag')
          expect(fs.existsSync(path.join(root, 'flags', `${m.code}.svg`)), q.id).toBe(true);
        else expect(shapes.shapes[m.code]?.d.length, q.id).toBeGreaterThan(100);
      }
    expect(n).toBeGreaterThan(200);
  });

  it('pictures are asked once the screens can draw them', () => {
    setMediaReady(['flag', 'shape']);
    let withMedia = 0;
    for (let seed = 1; seed <= 40; seed++)
      withMedia += pickCategoryQuestions(seeded(seed), 'geography').filter((p) => p.q.media).length;
    expect(withMedia).toBeGreaterThan(40);
  });

  it('history games ask chronological-order questions', () => {
    let order = 0;
    for (let seed = 1; seed <= 50; seed++)
      order += pickCategoryQuestions(seeded(seed), 'history').filter(
        (p) => p.q.type === 'order',
      ).length;
    expect(order).toBe(100);
  });

  it('a question whose fact was asked before counts as asked', () => {
    const pool: TriviaQuestion[] = [
      { id: 'A', level: 1, type: 'tf', topic: 't', q: 'שאלה א?', answer: true, fact: 'x' },
      { id: 'B', level: 1, type: 'tf', topic: 't', q: 'שאלה ב?', answer: true, fact: 'x' },
      { id: 'C', level: 1, type: 'tf', topic: 't', q: 'שאלה ג?', answer: true },
    ];
    const types = { tf: 1 };
    for (let seed = 1; seed <= 30; seed++) {
      const first = pickCategoryQuestions(seeded(seed), 'general', new Set(['A']), pool, types);
      // Level 1 slots: only B and C exist, B shares A's fact, so C comes first.
      expect(first[0].q.id).toBe('C');
      // B and A never meet in one game.
      const ids = first.map((p) => p.q.id);
      expect(ids.includes('A') && ids.includes('B')).toBe(false);
    }
  });

  it('evenings of one category do not repeat a question while fresh ones remain', () => {
    const asked = new Set<string>();
    const rng = seeded(9);
    for (let game = 0; game < 4; game++) {
      const picked = pickCategoryQuestions(rng, 'bible', asked);
      for (const p of picked) expect(asked.has(p.q.id)).toBe(false);
      picked.forEach((p) => asked.add(p.q.id));
    }
  });
});

describe('order questions', () => {
  const q: TriviaQuestion = {
    id: 'O',
    level: 2,
    type: 'order',
    topic: 't',
    q: 'סדרו לפי הזמן',
    answer: ['א', 'ב', 'ג', 'ד'],
  };

  it('the items are never shown already in the right order', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const p = playQuestion(q, seeded(seed));
      expect(p.items).toHaveLength(4);
      expect(p.items).not.toEqual(q.answer);
      expect((p.correct as number[]).map((i) => p.items![i])).toEqual(q.answer);
    }
  });

  it('scoring: exact = full, one wrong pair = 2/3, two or more = 0', () => {
    const right = [2, 0, 3, 1];
    expect(orderShare(right, right)).toBe(1);
    expect(orderInversions([0, 2, 3, 1], right)).toBe(1);
    expect(orderShare([0, 2, 3, 1], right)).toBeCloseTo(2 / 3);
    expect(orderShare([2, 0, 1, 3], right)).toBeCloseTo(2 / 3);
    expect(orderShare([0, 2, 1, 3], right)).toBe(0);
    expect(orderShare([1, 3, 0, 2], right)).toBe(0);
  });

  it('a game with order questions scores them and rejects bad answers', () => {
    const rng = seeded(3);
    let s: TriviaState = startTrivia(['a', 'b'], T0, rng, new Set(), 'history', [
      { q, bank: 'history' },
    ]);
    const mod = getGameModule('trivia_history')!;
    const ctx = (now: number) => ({ now, rng, isConnected: () => true });
    s = mod.onTick(s, ctx(s.stageEndsAt));
    expect(s.stage).toBe('question');
    const pub = mod.publicView(s, s.stageStartedAt);
    expect(pub.question.items).toHaveLength(4);
    expect(pub.reveal).toBeNull();
    expect(JSON.stringify(pub)).not.toContain('"correct"');
    const now = s.stageStartedAt + 1000;
    expect(() =>
      mod.onAction(s, 'a', { type: 'answer', index: 0, value: [0, 0, 1, 2] }, ctx(now)),
    ).toThrow();
    const right = s.questions[0].correct as number[];
    s = mod.onAction(s, 'a', { type: 'answer', index: 0, value: right }, ctx(now));
    const swapped = [right[1], right[0], right[2], right[3]];
    s = mod.onAction(s, 'b', { type: 'answer', index: 0, value: swapped }, ctx(now));
    expect(s.stage).toBe('reveal');
    expect(s.points.a).toBeGreaterThan(s.points.b);
    expect(s.points.b).toBeGreaterThan(0);
    expect(mod.privateView(s, 'b', s.stageStartedAt)?.correct).toBe(true);
  });
});

describe('keypad questions', () => {
  it('exact number = full points, anything else 0', () => {
    const rng = seeded(4);
    const q: TriviaQuestion = {
      id: 'K',
      level: 1,
      type: 'keypad',
      topic: 't',
      q: '7 × 8 = ?',
      answer: 56,
    };
    let s = startTrivia(['a', 'b'], T0, rng, new Set(), 'general', [{ q, bank: 'general' }]);
    const mod = getGameModule('trivia')!;
    const ctx = (now: number) => ({ now, rng, isConnected: () => true });
    s = mod.onTick(s, ctx(s.stageEndsAt));
    const now = s.stageStartedAt + 500;
    expect(() =>
      mod.onAction(s, 'a', { type: 'answer', index: 0, value: 5.5 }, ctx(now)),
    ).toThrow();
    s = mod.onAction(s, 'a', { type: 'answer', index: 0, value: 56 }, ctx(now));
    s = mod.onAction(s, 'b', { type: 'answer', index: 0, value: 54 }, ctx(now));
    expect(s.points.a).toBeGreaterThan(0);
    expect(s.points.b).toBe(0);
    expect(mod.publicView(s, now).reveal?.closest).toEqual(['a']);
  });
});

describe('mix', () => {
  it('at most 2 questions per category, a category never twice in a row, levels in order', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const picked = pickMixQuestions(seeded(seed));
      expect(picked.map((p) => p.q.level)).toEqual([...TRIVIA_LEVELS]);
      const count = new Map<string, number>();
      picked.forEach((p) => count.set(p.bank, (count.get(p.bank) ?? 0) + 1));
      for (const n of count.values()) expect(n).toBeLessThanOrEqual(2);
      for (let i = 1; i < picked.length; i++) expect(picked[i].bank).not.toBe(picked[i - 1].bank);
      for (const p of picked)
        if (p.bank !== 'math') expect(TRIVIA_BANKS[p.bank].some((q) => q.id === p.q.id)).toBe(true);
        else expect(['keypad', 'mc']).toContain(p.q.type);
    }
  });

  it('the public question carries its category', () => {
    const rng = seeded(2);
    const mod = getGameModule('trivia_mix')!;
    let s = mod.start({ playerIds: ['a'], now: T0, rng, stacks: {} } as never) as TriviaState;
    expect(s.category).toBe('mix');
    s = mod.onTick(s, { now: s.stageEndsAt, rng, isConnected: () => true });
    const pub = mod.publicView(s, s.stageStartedAt);
    expect(pub.category).toBe('mix');
    expect(TRIVIA_BANK_ORDER).toContain(pub.question.category);
  });
});

describe('a whole evening through every trivia category', () => {
  const ORDER = Object.values(TRIVIA_CATEGORIES).map((c) => c.gameId as GameId);
  it('stays balanced, every category played', () => {
    let i = 0;
    const { final, history } = playEvening(['a', 'b', 'c'], ORDER.length, 7, {
      config: { chooser: 'host', gamePool: ORDER },
      vote: () => ORDER[i++ % ORDER.length],
      keepHistory: true,
    });
    expect(final.phase).toBe('finished');
    expect(checkBalance(final.economy).ok).toBe(true);
    const wallets = Object.values(final.economy.wallets).reduce((a, b) => a + b, 0);
    expect(wallets).toBe(mintedChips(final.economy));
    const cats = new Set(
      history.map((s) => (s.game as TriviaState | null)?.category).filter(Boolean),
    );
    expect(cats.size).toBe(ORDER.length);
  });
});
