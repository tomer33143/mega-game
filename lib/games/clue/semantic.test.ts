import { afterEach, describe, expect, it } from 'vitest';
import { agentScores, meaningRun, rerankByMeaning, type CaptainPlan } from './bot';
import { meaning, semanticKey, setSemanticProvider, type SemanticProvider } from './semantic';
import type { ClueCell, PublicClueState } from '@/lib/protocol/clue';

/** A fake language model: each word is a point on a few axes of meaning. */
const AXES: Record<string, number[]> = {
  מאכל: [1, 0, 0],
  פיצה: [0.9, 0.1, 0],
  סושי: [0.85, 0, 0.1],
  חומוס: [0.9, 0, 0],
  שניצל: [0.8, 0.2, 0],
  תוכי: [0, 1, 0],
  מחשב: [0, 0, 1],
  גשר: [0.05, 0.1, 0.9],
  כריש: [0.1, 0.9, 0],
  ענן: [0, 0.2, 0.7],
};
function fake(ready = true): SemanticProvider {
  const asked = new Map<string, number>();
  return {
    want: (t) => t.forEach((x) => asked.set(x, asked.get(x) ?? Date.now())),
    vector: (t) => {
      if (!ready) return undefined;
      const v = AXES[t] ?? [0.3, 0.3, 0.3];
      const n = Math.hypot(...v);
      return v.map((x) => x / n);
    },
    state: () => 'ready',
    waited: (t) => (asked.has(t) ? Date.now() - asked.get(t)! : 0),
  };
}

const WORDS = Object.keys(AXES).filter((w) => w !== 'מאכל');
const pub = (clue: string, count: number): PublicClueState =>
  ({
    words: WORDS,
    revealed: WORDS.map(() => null),
    history: [],
    clue: { team: 'red', word: clue, count, picks: [] },
  }) as unknown as PublicClueState;

afterEach(() => setSemanticProvider(null));

describe('מבצע רמז: meaning (stage 10)', () => {
  it('no model: the bot reads by the map only (null)', () => {
    expect(meaning(['מאכל'])).toBeNull();
  });
  it('"מאכל 4" without a model: the word map alone finds the four foods', () => {
    const top = agentScores(pub('מאכל', 4), 'red')
      .slice(0, 4)
      .map((x) => WORDS[x.i]);
    expect(top.sort()).toEqual(['חומוס', 'סושי', 'פיצה', 'שניצל'].sort());
  });
  it('meaningRun: how many of ours a meaning reader finds first; the bomb right after is -1', () => {
    setSemanticProvider(fake());
    const sim = meaning(['מאכל', 'ים', ...WORDS]);
    const all = WORDS.map((_, i) => i);
    const foods = ['פיצה', 'סושי', 'חומוס', 'שניצל'];
    const key: ClueCell[] = WORDS.map((w) =>
      foods.includes(w) ? 'red' : w === 'תוכי' ? 'bomb' : 'neutral',
    );
    expect(meaningRun(sim as never, 'מאכל', pub('מאכל', 4), key, 'red', all)).toBe(4);
    const bombNext: ClueCell[] = WORDS.map((w) =>
      ['פיצה', 'חומוס'].includes(w) ? 'red' : w === 'סושי' ? 'bomb' : 'neutral',
    );
    expect(meaningRun(sim as never, 'מאכל', pub('מאכל', 2), bombNext, 'red', all)).toBe(-1);
  });
  it('while vectors are on their way the bot waits', () => {
    setSemanticProvider(fake(false));
    expect(meaning(['מאכל', 'פיצה'])).toBe('pending');
  });
  it('"מאכל 4": the four foods come first, not the parrot', () => {
    setSemanticProvider(fake());
    const sim = meaning(['מאכל', ...WORDS]);
    expect(typeof sim).toBe('function');
    const p = pub('מאכל', 4);
    const top = agentScores(p, 'red', sim as never)
      .slice(0, 4)
      .map((x) => WORDS[x.i]);
    expect(top.sort()).toEqual(['חומוס', 'סושי', 'פיצה', 'שניצל'].sort());
    const scores = agentScores(p, 'red', sim as never);
    // All four are worth trying (the agent's cut is 0.5 at most).
    expect(scores.slice(0, 4).every((x) => x.s >= 0.5)).toBe(true);
    expect(scores.find((x) => WORDS[x.i] === 'תוכי')!.s).toBeLessThan(0.3);
  });
  it('the commander drops a clue whose meaning lands on the bomb', () => {
    setSemanticProvider(fake());
    const sim = meaning(['מאכל', 'ים', ...WORDS]);
    const key: ClueCell[] = WORDS.map((w) =>
      w === 'כריש' ? 'bomb' : ['פיצה', 'חומוס', 'גשר'].includes(w) ? 'red' : 'neutral',
    );
    const i = (w: string) => WORDS.indexOf(w);
    const plans: CaptainPlan[] = [
      { word: 'ים', count: 1, targets: [i('גשר')], score: 1.2 },
      { word: 'מאכל', count: 2, targets: [i('פיצה'), i('חומוס')], score: 1.0 },
    ];
    AXES['ים'] = [0, 0.9, 0.4];
    const ranked = rerankByMeaning(
      plans,
      sim as never,
      pub('x', 1),
      key,
      'red',
      WORDS.map((_, j) => j),
    );
    expect(ranked[0].word).toBe('מאכל');
    expect(semanticKey('ראש-השנה')).toBe('ראש השנה');
  });
});
