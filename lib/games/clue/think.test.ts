import { afterEach, describe, expect, it } from 'vitest';
import { clueBot, clueCandidates, verifyIdea } from './bot';
import { parseRank, rankPrompt, setThinker, shuffled, type ThinkRequest } from './semantic';
import type { ClueCell, PrivateClueState, PublicClueState } from '@/lib/protocol/clue';
import type { BotContext, BotView } from '@/lib/bots/brain';

const WORDS = ['פיצה', 'סושי', 'חומוס', 'שניצל', 'תוכי', 'מחשב', 'גשר', 'כריש', 'ענן'];
const KEY: ClueCell[] = ['red', 'red', 'red', 'neutral', 'blue', 'red', 'blue', 'bomb', 'neutral'];

function pub(over: Partial<PublicClueState> = {}): PublicClueState {
  return {
    stage: 'guess',
    turn: 'red',
    words: WORDS,
    revealed: WORDS.map(() => null),
    history: [],
    teams: { bot_1: 'red', bot_2: 'red', bot_3: 'blue', bot_4: 'blue' },
    captains: { red: 'bot_1', blue: 'bot_3' },
    clue: { team: 'red', word: 'מאכל', count: 3, picks: [] },
    vote: null,
    ...over,
  } as unknown as PublicClueState;
}

function view(
  p: PublicClueState,
  me: Partial<PrivateClueState>,
): BotView<PublicClueState, PrivateClueState> {
  return {
    pub: p,
    me: { team: 'red', captain: false, key: null, myVote: null, ...me } as PrivateClueState,
    players: ['bot_1', 'bot_2', 'bot_3', 'bot_4'].map((id) => ({
      id,
      isBot: true,
      connected: true,
    })),
    evening: { gamePlayers: ['bot_1', 'bot_2', 'bot_3', 'bot_4'], wallets: {} },
  } as unknown as BotView<PublicClueState, PrivateClueState>;
}

const ctx = (level: 'easy' | 'normal' | 'shark' = 'shark') =>
  ({ level, rng: () => 0.5, now: 0 }) as unknown as BotContext;

/** A fake thinking model with fixed answers. */
function think(answers: (req: ThinkRequest) => unknown) {
  const asked: string[] = [];
  setThinker({
    ask(key, req) {
      asked.push(key);
      return answers(req);
    },
  });
  return asked;
}

afterEach(() => setThinker(null));

describe('מבצע רמז: the thinking model (stage 10)', () => {
  it('the agent waits while the model thinks', () => {
    think(() => 'pending');
    expect(clueBot.decide(ctx(), view(pub(), {}), 'bot_2')).toBeNull();
  });

  it('the agent guesses the top scored cards, as many as the clue says', () => {
    think(() => [
      { word: 'חומוס', score: 9 },
      { word: 'פיצה', score: 8 },
      { word: 'סושי', score: 7 },
      { word: 'שניצל', score: 3 },
    ]);
    const first = clueBot.decide(ctx(), view(pub(), {}), 'bot_2')!;
    expect(first.action).toEqual({ type: 'propose', target: WORDS.indexOf('חומוס') });
    // Two found, one more to go: the third food, not stopping short.
    const p2 = pub({
      revealed: WORDS.map((w) => (w === 'חומוס' || w === 'פיצה' ? 'red' : null)),
      clue: { team: 'red', word: 'מאכל', count: 3, picks: [2, 0] },
    } as never);
    expect(clueBot.decide(ctx(), view(p2, {}), 'bot_2')!.action).toEqual({
      type: 'propose',
      target: WORDS.indexOf('סושי'),
    });
    // All three found: end the turn.
    const p3 = pub({
      revealed: WORDS.map((w) => (['חומוס', 'פיצה', 'סושי'].includes(w) ? 'red' : null)),
      clue: { team: 'red', word: 'מאכל', count: 3, picks: [2, 0, 1] },
    } as never);
    expect(clueBot.decide(ctx(), view(p3, {}), 'bot_2')!.action).toEqual({
      type: 'propose',
      target: 'end',
    });
  });

  it('the commander checks its candidates as a guesser and gives the one that is found', () => {
    const p = pub({ stage: 'clue', clue: null } as never);
    const cands = clueCandidates(p, KEY, 'red', 4);
    const first = cands[0];
    // The next different idea (not the same words, not a form of the same word).
    const second = cands.find(
      (c) =>
        c.targets.join() !== first.targets.join() && c.word.slice(0, 3) !== first.word.slice(0, 3),
    )!;
    expect(second).toBeDefined();
    // The model, guessing the first candidate, lands on the bomb; the second, on two of ours.
    const asked = think((req: ThinkRequest) =>
      req.clue === first.word
        ? [{ word: 'כריש', score: 10 }]
        : second.targets.map((i, k) => ({ word: WORDS[i], score: 10 - k * 1.5 })),
    );
    const d = clueBot.decide(ctx(), view(p, { captain: true, key: KEY }), 'bot_1')!;
    expect(d.action).toEqual({
      type: 'clue',
      word: second.word,
      count: Math.min(second.targets.length, 4),
    });
    expect(asked.filter((k) => k.startsWith('rank:')).length).toBeGreaterThanOrEqual(2);
  });

  it('the commander waits while the model checks a clue', () => {
    think(() => 'pending');
    const p = pub({ stage: 'clue', clue: null } as never);
    expect(clueBot.decide(ctx(), view(p, { captain: true, key: KEY }), 'bot_1')).toBeNull();
  });

  it('verifyIdea: the bomb first throws the idea away; a stranger first means nothing', () => {
    const p = pub();
    expect(verifyIdea([{ word: 'כריש', score: 8 }], p, KEY, 'red', 4)).toBeNull();
    expect(
      verifyIdea(
        [
          { word: 'תוכי', score: 8 },
          { word: 'פיצה', score: 8 },
        ],
        p,
        KEY,
        'red',
        4,
      ),
    ).toBeNull();
    expect(
      verifyIdea(
        [
          { word: 'פיצה', score: 8 },
          { word: 'מחשב', score: 7 },
          { word: 'תוכי', score: 6 },
        ],
        p,
        KEY,
        'red',
        4,
      ),
    ).toEqual({ count: 2, targets: [0, 5] });
  });

  it('the model answers are read back safely, and the cards go to it shuffled', () => {
    expect(parseRank({ cards: [' פיצה ', 'לא על הלוח', 'סושי'] }, WORDS)).toEqual([
      { word: 'פיצה', score: 10 },
      { word: 'סושי', score: 8.5 },
    ]);
    expect(parseRank({ nope: 1 }, WORDS)).toBeNull();
    const prompt = rankPrompt('מאכל', 3, WORDS);
    expect(prompt).toContain('"מאכל"');
    // The table first and the clue last (Ollama reuses the table part between clues).
    expect(prompt.indexOf('הקלפים')).toBeLessThan(prompt.indexOf('מאכל'));
    expect(rankPrompt('ים', 2, WORDS).split('\n')[1]).toBe(prompt.split('\n')[1]);
    expect(shuffled(WORDS, 'x')).toEqual(shuffled(WORDS, 'x'));
    expect([...shuffled(WORDS, 'x')].sort()).toEqual([...WORDS].sort());
    expect(shuffled(WORDS, 'x')).not.toEqual(WORDS);
  });
});
