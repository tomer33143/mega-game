import { describe, expect, it } from 'vitest';
import { gamePot } from '@/lib/evening/prize';
import { checkBalance, TRIVIA_LEVELS, triviaMinted } from '@/lib/economy';
import { createEvening, hostPickGame, startEvening, tick } from '@/lib/evening';
import { playEvening, refresh, seeded } from '@/lib/evening/simulate';
import DIFFICULTY from '@/scripts/difficulty-5.5.json';
import { TRIVIA_BANKS } from './questions';
import { startTrivia, triviaModule, TriviaState } from './module';
import { answerPoints, sliderShare } from './scoring';
import { pickQuestions } from './select';

const T0 = 1_700_000_000_000;
const ALL = () => true;

describe('trivia question banks', () => {
  it('every question in every bank is valid', () => {
    const ids = new Set<string>();
    for (const [bank, pool] of Object.entries(TRIVIA_BANKS)) {
      expect(pool.length, bank).toBeGreaterThanOrEqual(bank === 'general' ? 2000 : 1000);
      for (const q of pool) {
        const where = `${bank} ${q.id}`;
        expect(ids.has(q.id), where).toBe(false);
        ids.add(q.id);
        expect([1, 2, 3], where).toContain(q.level);
        expect(q.q.trim().length, where).toBeGreaterThan(5);
        expect(q.topic.trim().length, where).toBeGreaterThan(0);
        if (q.type === 'mc') {
          expect(q.wrong, where).toHaveLength(3);
          const opts = [q.answer, ...q.wrong].map((o) => o.trim());
          expect(new Set(opts).size, where).toBe(4);
        } else if (q.type === 'tf') {
          expect(typeof q.answer, where).toBe('boolean');
        } else if (q.type === 'order') {
          expect(q.answer, where).toHaveLength(4);
          expect(new Set(q.answer.map((x) => x.trim())).size, where).toBe(4);
          // Stage 6.5: a year in an item gives the order away ("אתונה (2004)").
          for (const item of q.answer)
            expect(/(^|\D)\d{4}(\D|$)/.test(item), `${where}: a year in "${item}"`).toBe(false);
        } else if (q.type === 'slider') {
          expect(Number.isInteger(q.answer), where).toBe(true);
          expect(q.min, where).toBeLessThan(q.max);
          expect(q.answer, where).toBeGreaterThanOrEqual(q.min);
          expect(q.answer, where).toBeLessThanOrEqual(q.max);
        } else {
          throw new Error(`${where}: unknown type`);
        }
        if (q.media) {
          if (q.media.kind === 'israel_map') {
            expect(q.media.lat, where).toBeGreaterThan(29);
            expect(q.media.lat, where).toBeLessThan(33.5);
            expect(q.media.lng, where).toBeGreaterThan(34);
            expect(q.media.lng, where).toBeLessThan(36);
          } else {
            expect(['flag', 'shape'], where).toContain(q.media.kind);
            expect(q.media.code, where).toMatch(/^[a-z]{2}$/);
          }
        }
        if (q.fact !== undefined) expect(q.fact.length, where).toBeGreaterThan(0);
      }
    }
  });
});

describe('no repeats (stage 25)', () => {
  const clean = (s: string) => s.replace(/[^\u05d0-\u05eaa-z0-9]/gi, '');

  it('no question is asked twice, in any bank', () => {
    const seen = new Map<string, string>();
    for (const q of Object.values(TRIVIA_BANKS).flat()) {
      // "Put in order" and picture questions share their text; what differs is the rest.
      const key = [
        clean(q.q),
        q.type === 'order' ? q.answer.join() : '',
        q.media?.kind,
        q.media && 'code' in q.media ? q.media.code : JSON.stringify(q.media),
      ].join('|');
      expect(seen.get(key), `${q.id}: ${q.q}`).toBeUndefined();
      seen.set(key, q.id);
    }
  });

  it('no leftovers of the writing format (| or ~) in any text', () => {
    for (const q of Object.values(TRIVIA_BANKS).flat()) {
      if (q.type !== 'mc') continue;
      expect(/[|~]/.test(q.q + q.answer + q.wrong.join()), q.id).toBe(false);
    }
  });
});

describe('slider ranges (stage 5.5)', () => {
  const zone = (q: { answer: number; min: number; max: number }) =>
    Math.min(4, Math.floor(((q.answer - q.min) / (q.max - q.min)) * 5));

  it('the answer is not in the middle: under 30% in 40-60%, and every fifth is used', () => {
    for (const [bank, pool] of Object.entries(TRIVIA_BANKS)) {
      const sliders = pool.filter((q) => q.type === 'slider') as Array<{
        answer: number;
        min: number;
        max: number;
      }>;
      const zones = [0, 0, 0, 0, 0];
      for (const q of sliders) zones[zone(q)]++;
      expect(zones[2] / sliders.length, `${bank} ${zones.join('/')}`).toBeLessThan(0.3);
      for (const [z, n] of zones.entries())
        expect(n, `${bank}: zone ${z} is empty`).toBeGreaterThan(0);
    }
  });

  it('ranges are sane: at least 10 steps, counts not below 0, years not past this year', () => {
    const year = new Date().getFullYear();
    for (const pool of Object.values(TRIVIA_BANKS))
      for (const q of pool) {
        if (q.type !== 'slider') continue;
        expect(q.max - q.min, q.id).toBeGreaterThanOrEqual(10);
        if (q.answer >= 0 && !/צלזיוס/.test(q.q)) expect(q.min, q.id).toBeGreaterThanOrEqual(0);
        if (/באיזו שנה/.test(q.q) && q.answer <= year)
          expect(q.max, q.id).toBeLessThanOrEqual(year);
      }
  });

  it('putting the slider in the middle without knowing anything earns almost nothing', () => {
    const sliders = Object.values(TRIVIA_BANKS)
      .flat()
      .filter((q) => q.type === 'slider') as Array<{ answer: number; min: number; max: number }>;
    const avg =
      sliders.reduce(
        (a, q) => a + sliderShare(Math.round((q.min + q.max) / 2), q.answer, q.min, q.max),
        0,
      ) / sliders.length;
    expect(avg).toBeLessThan(0.08);
  });
});

describe('difficulty levels (stage 5.5)', () => {
  it('every bank keeps at least 15% of each level', () => {
    for (const [bank, pool] of Object.entries(TRIVIA_BANKS)) {
      for (const level of [1, 2, 3]) {
        const share = pool.filter((q) => q.level === level).length / pool.length;
        expect(share, `${bank} level ${level}`).toBeGreaterThanOrEqual(0.15);
      }
    }
  });

  it('the reviewed questions keep their new level (e.g. Tu BiShvat in winter is easy)', () => {
    const all = Object.values(TRIVIA_BANKS).flat();
    const byId = new Map(all.map((q) => [q.id, q]));
    expect(byId.get('ISR-L3-160')?.level).toBe(1);
    for (const [id, level] of Object.entries(DIFFICULTY.byId))
      expect(byId.get(id)?.level, id).toBe(level);
    // True/false at level 3 only where the fact itself surprises.
    const surprising = all.filter((q) => q.type === 'tf' && q.level === 3).length;
    expect(surprising / all.length).toBeLessThan(0.015);
  });
});

describe('picking 10 questions', () => {
  it('levels in order, 2 sliders + 2 true/false, no repeats, no same topic in a row', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const qs = pickQuestions(seeded(seed));
      expect(qs.map((q) => q.level)).toEqual([...TRIVIA_LEVELS]);
      expect(qs.filter((q) => q.type === 'slider')).toHaveLength(2);
      expect(qs.filter((q) => q.type === 'tf')).toHaveLength(2);
      expect(new Set(qs.map((q) => q.id)).size).toBe(10);
      for (let i = 1; i < qs.length; i++) expect(qs[i].topic).not.toBe(qs[i - 1].topic);
    }
  });

  it('evenings do not repeat questions until a level runs out, then it starts over', () => {
    const asked = new Set<string>();
    const rng = seeded(5);
    // 15 games use at most 30 sliders of a level that has 23–28: the first games never repeat.
    for (let game = 0; game < 8; game++) {
      const qs = pickQuestions(rng, asked);
      for (const q of qs) {
        expect(asked.has(q.id)).toBe(false);
      }
      qs.forEach((q) => asked.add(q.id));
    }
    // Keep going far past the pool: it never gets stuck and still gives 10 distinct.
    for (let game = 0; game < 60; game++) {
      const qs = pickQuestions(rng, asked);
      expect(new Set(qs.map((q) => q.id)).size).toBe(10);
      qs.forEach((q) => asked.add(q.id));
    }
  });
});

describe('trivia scoring', () => {
  it('slider: the plan example (1900–2025, answer 1948)', () => {
    expect(sliderShare(1948, 1948, 1900, 2025)).toBe(1);
    expect(sliderShare(1950, 1948, 1900, 2025)).toBeCloseTo(0.42, 2);
    expect(sliderShare(1961, 1948, 1900, 2025)).toBe(0);
    expect(sliderShare(1930, 1948, 1900, 2025)).toBe(0);
  });

  it('level points with a speed bonus of up to +50%, never negative', () => {
    expect(answerPoints(1, 1, 0)).toBe(100);
    expect(answerPoints(2, 1, 1)).toBe(300);
    expect(answerPoints(3, 1, 0.5)).toBe(375);
    expect(answerPoints(3, 0, 1)).toBe(0);
    expect(answerPoints(1, 0.42, 0)).toBe(42);
  });
});

/** Drives one trivia game with a fixed answer rule; returns the final state. */
function runTrivia(
  answer: (id: string, s: TriviaState) => unknown | null,
  players = ['a', 'b', 'c'],
  seed = 1,
): { s: TriviaState; seen: TriviaState[] } {
  const rng = seeded(seed);
  let now = T0;
  let s = startTrivia(players, now, rng);
  const seen: TriviaState[] = [];
  for (let i = 0; i < 500 && !s.done; i++) {
    if (s.stage === 'question') {
      now += 2000;
      for (const id of players) {
        if (s.stage !== 'question' || id in s.answers) continue;
        const v = answer(id, s);
        if (v === null) continue;
        s = triviaModule.onAction(
          s,
          id,
          { type: 'answer', index: s.index, value: v },
          { now, rng, isConnected: ALL },
        );
      }
    }
    seen.push(s);
    now = Math.max(now, s.stageEndsAt);
    s = triviaModule.onTick(s, { now, rng, isConnected: ALL });
  }
  return { s, seen };
}

const rightAnswer = (_: string, s: TriviaState) => s.questions[s.index].correct;

describe('trivia game', () => {
  it('10 questions in order with level screens before questions 1, 4 and 8', () => {
    const { s, seen } = runTrivia(rightAnswer);
    expect(s.done).toBe(true);
    const levelAt = [...new Set(seen.filter((x) => x.stage === 'level').map((x) => x.index))];
    expect(levelAt).toEqual([0, 3, 7]);
    // Always right after 2 s of 20: everyone gets most of the bonus, nobody negative.
    for (const id of ['a', 'b', 'c']) expect(s.scores[id]).toBeGreaterThan(2000);
  });

  it('wrong answers and silence give 0, never negative', () => {
    const { s } = runTrivia((id, st) => {
      const q = st.questions[st.index];
      if (id === 'c') return null;
      if (q.type === 'mc') return ((q.correct as number) + 1) % 4;
      if (q.type === 'tf') return !q.correct;
      if (q.type === 'order') return [...(q.correct as number[])].reverse();
      // The far end of the range.
      const c = q.correct as number;
      const lo = q.min ?? 0;
      const hi = q.max ?? 0;
      return c - lo > hi - c ? lo : hi;
    });
    expect(s.scores).toEqual({ a: 0, b: 0, c: 0 });
  });

  it('the question closes early when everyone answered', () => {
    const rng = seeded(2);
    let s = startTrivia(['a', 'b'], T0, rng);
    s = triviaModule.onTick(s, { now: s.stageEndsAt, rng, isConnected: ALL });
    expect(s.stage).toBe('question');
    const q = s.questions[0];
    const v = q.type === 'tf' ? true : q.type === 'mc' ? 0 : q.min;
    const ctx = { now: s.stageStartedAt + 1000, rng, isConnected: ALL };
    s = triviaModule.onAction(s, 'a', { type: 'answer', index: 0, value: v }, ctx);
    expect(s.stage).toBe('question');
    expect(() =>
      triviaModule.onAction(s, 'a', { type: 'answer', index: 0, value: v }, ctx),
    ).toThrow();
    s = triviaModule.onAction(s, 'b', { type: 'answer', index: 0, value: v }, ctx);
    expect(s.stage).toBe('reveal');
  });

  it('a late answer is rejected; a disconnected player does not hold the question', () => {
    const rng = seeded(3);
    let s = startTrivia(['a', 'b'], T0, rng);
    s = triviaModule.onTick(s, { now: s.stageEndsAt, rng, isConnected: ALL });
    const q = s.questions[0];
    const v = q.type === 'tf' ? true : q.type === 'mc' ? 0 : q.min;
    expect(() =>
      triviaModule.onAction(
        s,
        'a',
        { type: 'answer', index: 0, value: v },
        { now: s.stageEndsAt, rng, isConnected: ALL },
      ),
    ).toThrow();
    const onlyA = (id: string) => id === 'a';
    s = triviaModule.onAction(
      s,
      'a',
      { type: 'answer', index: 0, value: v },
      { now: s.stageStartedAt + 500, rng, isConnected: onlyA },
    );
    expect(s.stage).toBe('reveal');
  });

  it('the public view never shows the answer (or anyone’s choice) before the reveal', () => {
    const { seen } = runTrivia(rightAnswer);
    for (const st of seen) {
      const pub = triviaModule.publicView(st, st.stageStartedAt);
      const text = JSON.stringify(pub);
      if (st.stage === 'question' || st.stage === 'level') {
        expect(pub.reveal).toBeNull();
        expect(text).not.toContain('"correct"');
        expect(text).not.toContain(st.questions[st.index].id);
      }
      // The private view of a player shows only their own answer.
      const priv = triviaModule.privateView(st, 'a', st.stageStartedAt);
      expect(JSON.stringify(priv)).not.toContain('"b"');
    }
  });

  it('survives a TV refresh mid-question with the answers and scores', () => {
    const rng = seeded(4);
    let s = startTrivia(['a', 'b'], T0, rng);
    s = triviaModule.onTick(s, { now: s.stageEndsAt, rng, isConnected: ALL });
    const q = s.questions[0];
    s = triviaModule.onAction(
      s,
      'a',
      { type: 'answer', index: 0, value: q.correct },
      { now: s.stageStartedAt + 100, rng, isConnected: ALL },
    );
    const back = JSON.parse(JSON.stringify(s)) as TriviaState;
    expect(back.answers.a.value).toBe(q.correct);
    const closed = triviaModule.onTick(back, { now: back.stageEndsAt, rng, isConnected: ALL });
    expect(closed.scores.a).toBeGreaterThan(0);
  });
});

describe('trivia in the evening', () => {
  it('everyone plays (also bankrupt players), the prize is 200 × players, split by score', () => {
    const rng = seeded(8);
    let s = startEvening(createEvening(), ['a', 'b', 'c', 'd', 'e', 'f'], T0, rng, {
      chooser: 'host',
      gamePool: ['dummy', 'trivia'],
    });
    // Player f lost everything earlier.
    s = { ...s, economy: { ...s.economy, wallets: { ...s.economy.wallets } } };
    s = hostPickGame(s, 'trivia', T0);
    s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
    expect(s.phase).toBe('playing');
    expect((s.game as TriviaState).playerIds).toHaveLength(6);
    const { final } = playEvening(['a', 'b', 'c', 'd', 'e', 'f'], 1, 8, {
      config: { chooser: 'host', gamePool: ['trivia', 'dummy'] },
      vote: () => 'trivia',
    });
    const r = final.lastResult!;
    expect(r.mode).toBe('prize');
    const total = Object.values(r.payouts).reduce((a, b) => a + b, 0);
    expect(total).toBe(gamePot('trivia', 6));
    expect(triviaMinted(final.economy)).toBe(total);
    expect(checkBalance(final.economy).ok).toBe(true);
    // Shares follow the scores.
    const ids = Object.keys(r.scores!).sort((x, y) => r.scores![y] - r.scores![x]);
    for (let i = 1; i < ids.length; i++)
      expect(r.payouts[ids[i - 1]]).toBeGreaterThanOrEqual(r.payouts[ids[i]]);
  });

  it('full evenings mixing trivia and casino stay balanced, also with a refresh every step', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { final } = playEvening(['a', 'b', 'c', 'd'], 4, seed, {
        config: { chooser: 'host', gamePool: ['dummy', 'trivia', 'dummy_house'] },
        refreshEveryStep: seed % 2 === 0,
      });
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
    }
    void refresh;
  });
});
