import { describe, expect, it } from 'vitest';
import { seeded } from '@/lib/evening/simulate';
import { checkBalance } from '@/lib/economy';
import {
  createEvening,
  removeBotFromEvening,
  startEvening,
  hostPickGame,
  hostStartGame,
  EveningError,
} from '@/lib/evening';
import { createRoomState } from '@/lib/host/room';
import {
  HARD,
  PAIRS,
  SOFT,
  basicStrategy,
  blackjackBot,
  chartCells,
} from '@/lib/games/blackjack/bot';
import { cardPoints, handTotal } from '@/lib/games/blackjack/rules';
import { triviaBot } from '@/lib/games/trivia/bot';
import { grabReactionMs, triplesSearchMs } from '@/lib/games/speedBots';
import { pokerBot } from '@/lib/games/poker/botBrain';
import { captainPlans, closeness, clueAllowed, clueBot } from '@/lib/games/clue/bot';
import { ASSOC_LINES } from '@/lib/games/clue/assoc';
import {
  BOT_REACTION_FLOOR_MS,
  BOT_TRIPLES_FLOOR_MS,
  BOT_TRIVIA_MIN_MS,
} from '@/lib/economy/config';
import type { BotContext, BotLevel, BotView } from './brain';
import { makeTraits } from './personality';
import { addBot, removeBot } from './roster';
import { pickScored } from './select';
import { driveBotsOnly } from './drive';
import WORDS from '@/lib/games/clue/words.he.json';
import { THEME_LIST, stem } from '@/lib/games/clue/links';

const ctxOf = (level: BotLevel, seed = 1, now = 0): BotContext => {
  const rng = seeded(seed);
  return { level, traits: makeTraits(level, rng), rng, now };
};
const view = <P, M>(pub: P, me: M, extra: Partial<BotView> = {}): BotView<P, M> =>
  ({
    evening: { phase: 'playing' } as never,
    players: [],
    wallet: null,
    pub,
    me,
    ...extra,
  }) as BotView<P, M>;

describe('pick', () => {
  it('the shark always takes the best, easy spreads out', () => {
    const cands = [1, 2, 3, 4].map((x) => ({ move: x, score: x }));
    const rng = seeded(3);
    for (let i = 0; i < 200; i++) expect(pickScored(cands, 'shark', rng).move).toBe(4);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) seen.add(pickScored(cands, 'easy', rng).move);
    expect(seen.size).toBe(4);
  });
});

describe('blackjack: every cell of the chart', () => {
  const codeFor = (cards: string[], up: number) => {
    const col = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].indexOf(up);
    if (
      cardPoints(cards[0]) === cardPoints(cards[1]) &&
      PAIRS[cardPoints(cards[0])].split(' ')[col] === 'Y'
    )
      return 'split';
    const { total, soft } = handTotal(cards);
    const code =
      soft && total <= 20
        ? SOFT[total].split(' ')[col]
        : soft
          ? 'S'
          : HARD[Math.max(8, Math.min(17, total))].split(' ')[col];
    return code === 'S' ? 'stand' : code === 'H' ? 'hit' : 'double';
  };
  const cells = chartCells();
  it('has all 550 starting cells (55 hands × 10 up cards)', () => expect(cells.length).toBe(550));
  it.each(cells.map((c) => [c.cards.join(' '), c.up, c] as const))('%s vs %i', (_n, _u, c) => {
    const want = codeFor(c.cards, c.up);
    expect(basicStrategy(c.cards, c.up, { double: true, split: true })).toBe(want);
    // The shark bot plays the chart from a phone's view of the table.
    const { total, soft } = handTotal(c.cards);
    const upCard = c.up === 11 ? 'Ac' : c.up === 10 ? 'Kc' : `${c.up}c`;
    const d = blackjackBot.decide(
      ctxOf('shark'),
      view(
        {
          stage: 'playing',
          dealer: [upCard],
          eligible: ['me'],
          bets: {},
          skipped: [],
          seats: {
            me: {
              hands: [{ cards: c.cards, bet: 50, total, soft, doubled: false, done: false }],
              active: 0,
            },
          },
        } as never,
        { bet: 50, min: 10, max: 100 } as never,
        { wallet: { balance: 500 } as never },
      ),
      'me',
    );
    expect((d!.action as { type: string }).type).toBe(want);
  });
});

describe('trivia', () => {
  const ask = (level: BotLevel, n: number, seed: number) => {
    let right = 0;
    const rng = seeded(seed);
    for (let i = 0; i < n; i++) {
      const ctx: BotContext = { level, traits: makeTraits(level, rng), rng, now: 0 };
      const q = {
        id: `q${i}`,
        type: 'mc',
        category: 'general',
        level: (1 + (i % 3)) as 1 | 2 | 3,
        options: ['a', 'b', 'c', 'd'],
      };
      const d = triviaBot.decide(
        ctx,
        view(
          {
            stage: 'question',
            index: 0,
            question: q,
            answered: [],
            playerIds: ['me'],
            remainingMs: 20000,
          } as never,
          { answer: null } as never,
          {
            hint: () => 2,
          },
        ),
        'me',
      )!;
      expect(d.delayMs).toBeGreaterThanOrEqual(BOT_TRIVIA_MIN_MS);
      if ((d.action as { value: number }).value === 2) right++;
    }
    return right / n;
  };
  it('a normal bot gets 55–70% of 1,000 questions', () => {
    const acc = ask('normal', 1000, 9);
    expect(acc).toBeGreaterThan(0.55);
    expect(acc).toBeLessThan(0.7);
  });
  it('the shark knows more than easy', () =>
    expect(ask('shark', 600, 4)).toBeGreaterThan(ask('easy', 600, 4) + 0.2));
  it('reads the answer only after rolling that it knows (mc)', () => {
    let peeks = 0;
    let knows = 0;
    const rng = seeded(2);
    for (let i = 0; i < 300; i++) {
      const ctx: BotContext = { level: 'normal', traits: makeTraits('normal', rng), rng, now: 0 };
      const q = {
        id: `x${i}`,
        type: 'mc',
        category: 'history',
        level: 2,
        options: ['a', 'b', 'c', 'd'],
      };
      const before = peeks;
      const d = triviaBot.decide(
        ctx,
        view(
          {
            stage: 'question',
            index: 0,
            question: q,
            answered: [],
            playerIds: ['me'],
            remainingMs: 20000,
          } as never,
          { answer: null } as never,
          {
            hint: () => {
              peeks++;
              return 1;
            },
          },
        ),
        'me',
      )!;
      if (d.why === 'יודע/ת') knows++;
      else expect(peeks).toBe(before);
    }
    expect(peeks).toBe(knows);
  });
});

describe('speed games: never faster than a person', () => {
  it('חטוף! reaction never under the floor in 10,000 draws', () => {
    for (const level of ['easy', 'normal', 'shark'] as BotLevel[])
      for (let i = 0; i < 10000; i++) {
        const ctx = ctxOf(level, i + 1);
        ctx.traits.speed = (i % 101) / 100;
        expect(grabReactionMs(ctx)).toBeGreaterThanOrEqual(BOT_REACTION_FLOOR_MS);
      }
  });
  it('שלישייה search never under 2.5 s, and longer on a bigger board', () => {
    let small = 0;
    let big = 0;
    for (let i = 0; i < 2000; i++) {
      const ctx = ctxOf('shark', i + 1);
      ctx.traits.speed = 1;
      const a = triplesSearchMs(ctx, 12, 6);
      expect(a).toBeGreaterThanOrEqual(BOT_TRIPLES_FLOOR_MS);
      small += a;
      big += triplesSearchMs(ctxOf('shark', i + 1), 18, 1);
    }
    expect(big).toBeGreaterThan(small);
  });
});

describe('no peeking', () => {
  it('the poker bot reads only its own cards and the board', () => {
    const secret = () => {
      throw new Error('peeked at another hand');
    };
    const seat = (id: string, mine: boolean) =>
      new Proxy(
        { id, inHand: true, folded: false, out: false, stack: 500, bet: 0 },
        {
          get: (t, k) =>
            !mine && (k === 'hole' || k === 'cards' || k === 'hand') ? secret() : (t as never)[k],
        },
      );
    for (const board of [[], ['Ah', '7d', '2c'], ['Ah', '7d', '2c', 'Ks', '9s']]) {
      const pub = {
        seats: [seat('me', true), seat('a', false), seat('b', false)],
        board,
        pot: 60,
        currentBet: 20,
        toActId: 'me',
        street: board.length ? 'flop' : 'preflop',
        step: 'betting',
        blinds: { sb: 5, bb: 10 },
        buttonId: 'a',
      };
      const me = {
        hole: ['As', 'Kd'],
        myTurn: true,
        stack: 500,
        legal: {
          canCheck: false,
          callAmount: 20,
          canRaise: true,
          minRaiseTo: 40,
          maxRaiseTo: 500,
          myBet: 0,
          pot: 60,
        },
      };
      expect(() =>
        pokerBot.decide(ctxOf('shark'), view(pub as never, me as never), 'me'),
      ).not.toThrow();
    }
  });
  it('every game: a bot decides from views only (the hint is trivia’s alone)', () => {
    // Drives every game with bots; botView never carries a hint outside trivia.
    for (const id of [
      'poker',
      'liar',
      'yaniv',
      'cheat',
      'president',
      'clue',
      'blackjack',
    ] as const) {
      const r = driveBotsOnly(id, 4, 3, {
        onStep: () => undefined,
      });
      expect(r.illegal).toEqual([]);
    }
  });
});

describe('poker: the shark beats easy', () => {
  it('over 2,000 heads-up hands', () => {
    let net = 0;
    let hands = 0;
    for (let seed = 1; hands < 2000; seed++) {
      const r = driveBotsOnly('poker', 2, seed, { levels: ['shark', 'easy'] });
      const res = r.final.lastResult as {
        payouts?: Record<string, number>;
        bets?: Record<string, number>;
      };
      net += (res.payouts?.bot_1 ?? 0) - (res.bets?.bot_1 ?? 0);
      hands += (r.final.game as { handNo?: number } | null)?.handNo ?? 10;
    }
    expect(net).toBeGreaterThan(0);
  }, 60000);
});

describe('מבצע רמז: words and links', () => {
  const norm = (w: string) => stem(w.replace(/׳/g, "'"));
  it('every word of the bank sits in at least two themes', () => {
    const lonely = (WORDS as string[]).filter(
      (w) => THEME_LIST.filter((t) => t.members.some((m) => norm(m) === norm(w))).length < 2,
    );
    expect(lonely).toEqual([]);
  });
  it('a clue finds its own words', () => {
    expect(closeness('פרי', 'תפוח')).toBeGreaterThanOrEqual(1);
    expect(closeness('חלל', 'אסטרונאוט')).toBeGreaterThanOrEqual(1);
    expect(closeness('פרי', 'מחשב')).toBe(0);
    // A clue a person wrote in the plural or with ה reads the same.
    expect(closeness('הפירות', 'בננה')).toBeGreaterThan(0.75);
  });
  it('every word has what people say for it (assoc.ts)', () => {
    const keys = new Set(ASSOC_LINES.map((l) => l.split(':')[0]));
    expect((WORDS as string[]).filter((w) => !keys.has(w))).toEqual([]);
  });
  it('reads the clues people give (stage 10)', () => {
    expect(closeness('ערפד', 'שום')).toBeGreaterThanOrEqual(0.8);
    expect(closeness('חורף', 'מעיל')).toBeGreaterThanOrEqual(0.8);
    expect(closeness('כתיבה', 'עיפרון')).toBeGreaterThanOrEqual(0.8);
    expect(closeness('ניקיון', 'ספוג')).toBeGreaterThanOrEqual(0.8);
    // A ב/ל prefix and a dash a person typed.
    expect(closeness('בבית-ספר', 'מורה')).toBeGreaterThanOrEqual(0.8);
    expect(closeness('ערפד', 'מחשב')).toBe(0);
  });
  it('no clue that is a form of a board word', () => {
    const pub = { words: ['מצלמה', 'כלב'], revealed: [null, null], history: [] } as never;
    expect(clueAllowed('מצלמות', pub)).toBe(false);
    expect(clueAllowed('כלבלב', pub)).toBe(false);
    expect(clueAllowed('צילום', pub)).toBe(true);
  });
  it('with people, the commander gives strong clues for at most 2 words', () => {
    const rng = seeded(5);
    for (let game = 0; game < 100; game++) {
      const words = [...(WORDS as string[])].sort(() => rng() - 0.5).slice(0, 25);
      const key = [
        ...Array(9).fill('red'),
        ...Array(8).fill('blue'),
        ...Array(7).fill('neutral'),
        'bomb',
      ].sort(() => rng() - 0.5);
      const pub = { words, revealed: Array(25).fill(null), history: [] } as never;
      const best = captainPlans(pub, key, 'red', true, 2)[0];
      if (!best || best.score <= 0) continue;
      expect(best.count).toBeLessThanOrEqual(2);
      for (const i of best.targets) expect(closeness(best.word, words[i])).toBeGreaterThan(0.8);
    }
  });
  it('the commander never points at the bomb or the other team', () => {
    const rng = seeded(8);
    for (let game = 0; game < 200; game++) {
      const words = [...(WORDS as string[])].sort(() => rng() - 0.5).slice(0, 25);
      const key = [
        ...Array(9).fill('red'),
        ...Array(8).fill('blue'),
        ...Array(7).fill('neutral'),
        'bomb',
      ].sort(() => rng() - 0.5);
      const pub = { words, revealed: Array(25).fill(null), history: [] } as never;
      const plans = captainPlans(pub, key, 'red').filter((p) => p.score > 0);
      expect(plans.length).toBeGreaterThan(0);
      const best = plans[0];
      for (const t of THEME_LIST.filter((t) => t.forms.includes(best.word)))
        for (const m of t.members) {
          const i = words.findIndex((w) => norm(w) === norm(m));
          if (i >= 0) expect(['red', 'neutral']).toContain(key[i]);
        }
    }
  });
  it('bot teams: even, captains filled, a team of bots only is fine', () => {
    for (const n of [4, 5, 7, 12]) {
      let teams: Record<string, string> | null = null;
      let captains: Record<string, string | null> = {};
      const r = driveBotsOnly('clue', n, n, {
        onStep: (st) => {
          const g = st.game as {
            stage?: string;
            teams?: Record<string, string>;
            captains?: Record<string, string | null>;
          } | null;
          if (!teams && g?.stage && g.stage !== 'teams') {
            teams = { ...g.teams! };
            captains = { ...g.captains! };
          }
        },
      });
      expect(r.stuck).toBe(false);
      expect(r.illegal).toEqual([]);
      const t = Object.values(teams ?? {});
      expect(t.length).toBe(n);
      expect(
        Math.abs(t.filter((x) => x === 'red').length - t.filter((x) => x === 'blue').length),
      ).toBeLessThanOrEqual(1);
      expect(captains.red && captains.blue).toBeTruthy();
    }
    void clueBot;
  });
});

describe('roster and economy', () => {
  it('a bot gets a unique name and color; the room cap holds', () => {
    let room = createRoomState('ABCDEF', { createdAt: 0 });
    const rng = seeded(1);
    for (let i = 0; i < room.maxPlayers; i++) {
      const r = addBot(room, 'normal', 0, rng);
      expect(r.ok).toBe(true);
      if (r.ok) room = r.room;
    }
    expect(new Set(room.players.map((p) => p.name)).size).toBe(room.players.length);
    expect(new Set(room.players.map((p) => p.color)).size).toBe(room.players.length);
    expect(room.players.every((p) => p.avatar.startsWith('b:'))).toBe(true);
    expect(addBot(room, 'normal', 0, rng).ok).toBe(false);
    room = removeBot(room, room.players[0].id);
    expect(room.players.length).toBe(room.maxPlayers - 1);
  });
  it('removing a bot between games: its wallet leaves through bot_exit and the books balance', () => {
    const rng = seeded(4);
    let s = startEvening(createEvening(), ['h1', 'bot_1', 'bot_2'], 0, rng, {
      chooser: 'host',
      rulesGate: true,
    });
    s = removeBotFromEvening(s, 'bot_1', 1);
    expect(s.playerIds).toEqual(['h1', 'bot_2']);
    expect(checkBalance(s.economy).ok).toBe(true);
    expect(
      s.economy.ledger.some(
        (e) => e.type === 'bot_exit' && e.playerId === 'bot_1' && e.amount === 1000,
      ),
    ).toBe(true);
    s = hostPickGame(s, 'crash', 2);
    s = hostStartGame(s, 2, rng);
    expect(() => removeBotFromEvening(s, 'bot_2', 3)).toThrow(EveningError);
  });
});
