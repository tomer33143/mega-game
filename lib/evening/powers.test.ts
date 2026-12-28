import { describe, expect, it } from 'vitest';
import { checkBalance, FULL_BOUNTY } from '@/lib/economy';
import {
  benchPlayer,
  createEvening,
  EveningState,
  finishWithOutcome,
  gameAction,
  hostAdvance,
  hostEndGameNow,
  hostStartGame,
  readyNext,
  removeFromEvening,
  repairEvening,
  startEvening,
  tick,
} from './evening';
import { awakeIn, canAgain, FullAction, fullAction, startFullEvening, vetoOpen } from './full';
import { simulateFull } from './fullSim';
import { GameId } from './games';
import { gamePot } from './prize';
import { refresh, seeded } from './simulate';
import { voteGame } from './evening';

const T0 = 1_700_000_000_000;
const ids = ['a', 'b', 'c', 'd'];
const on = () => true;
const rng = seeded(7);

const begin = () =>
  startFullEvening(
    createEvening(),
    ids,
    T0,
    seeded(3),
    { minutes: 120, bots: false },
    {
      waitForPlayers: true,
      rulesGate: true,
    },
  );
const act = (s: EveningState, id: string, a: FullAction, now = T0 + 1000) =>
  fullAction(s, id, a, now, rng, on);
/** The same evening with this choice on the table. */
const withChoice = (
  s: EveningState,
  patch: Partial<NonNullable<EveningState['choice']>>,
): EveningState => ({
  ...s,
  choice: { ...s.choice!, mystery: null, power: null, picker: null, ...patch },
});
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};
/** Everyone votes for the first card, the rules, and the game starts. */
function play(s: EveningState): EveningState {
  if (!s.choice!.picked)
    for (const id of ids) s = voteGame(s, id, s.choice!.options[0], T0 + 1000, rng, on);
  s = tick(s, s.phaseEndsAt!, { rng, isConnected: on });
  return hostStartGame(s, T0 + 20_000, rng, on);
}
const prize = (s: EveningState, scores: Record<string, number>, now = T0 + 300_000) =>
  finishWithOutcome(s, { kind: 'prize', scores }, now);
const SCORES = { a: 40, b: 30, c: 20, d: 10 };

describe('a player the TV removed between games', () => {
  it('is forgotten, the books balance, and somebody else picks in their place', () => {
    const s = withChoice(begin(), { picker: { id: 'a', why: 'leader' } });
    const t = removeFromEvening(s, 'a', T0 + 500);
    expect(t.playerIds).toEqual(['b', 'c', 'd']);
    expect(t.playerIds).toContain(t.choice!.picker!.id);
    expect(checkBalance(t.economy).ok).toBe(true);
    const v = withChoice(begin(), { power: { id: 'd', kind: 'veto' } });
    expect(removeFromEvening(v, 'd', T0 + 500).choice!.power).toBeNull();
  });
});

describe('powers of the last place', () => {
  it('a vote that counts twice wins against one, and ties with two', () => {
    const s = withChoice(begin(), {
      options: ['liar', 'snake', 'trivia'],
      power: { id: 'd', kind: 'double' },
    });
    let v = s;
    for (const [id, game] of Object.entries({ a: 'liar', b: 'snake', d: 'trivia', c: 'liar' }))
      v = voteGame(v, id, game as GameId, T0 + 1000, rng, on);
    expect([...v.choice!.wheelFrom!].sort()).toEqual(['liar', 'trivia']);
  });

  it('a veto comes before the vote and removes one card', () => {
    const s = withChoice(begin(), {
      options: ['liar', 'snake', 'trivia'],
      power: { id: 'd', kind: 'veto' },
    });
    expect(vetoOpen(s)).toBe(true);
    expect(code(() => voteGame(s, 'a', 'liar', T0, rng, on))).toBe('CLOSED');
    expect(code(() => act(s, 'a', { type: 'veto', game: 'liar' }))).toBe('NOT_CHOOSER');
    const v = act(s, 'd', { type: 'veto', game: 'snake' });
    expect(v.choice!.options).toEqual(['liar', 'trivia']);
    expect(code(() => act(v, 'd', { type: 'veto', game: 'liar' }))).toBe('WRONG_PHASE');
    // Nobody waits for a phone forever: the host goes on without the veto.
    expect(vetoOpen(hostAdvance(s, T0, rng, on))).toBe(false);
  });

  it('only the one whose turn it is picks, and the host can go to cards instead', () => {
    const s = withChoice(begin(), {
      options: ['liar', 'snake', 'trivia', 'yaniv'],
      picker: { id: 'd', why: 'power' },
    });
    expect(code(() => voteGame(s, 'a', 'liar', T0, rng, on))).toBe('NOT_CHOOSER');
    expect(code(() => act(s, 'a', { type: 'pick', game: 'liar' }))).toBe('NOT_CHOOSER');
    expect(act(s, 'd', { type: 'pick', game: 'yaniv' }).choice).toMatchObject({
      picked: 'yaniv',
      pickedBy: 'player',
    });
    const cards = hostAdvance(s, T0, rng, on).choice!;
    expect(cards.options).toHaveLength(3);
    expect(cards.picker).toBeNull();
  });
});

describe('the pot', () => {
  it('is double behind the closed card', () => {
    const s = prize(
      play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'], mystery: 'liar' })),
      SCORES,
    );
    const plain = prize(
      play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'] })),
      SCORES,
    );
    const sum = (x: EveningState) =>
      Object.values(x.lastResult!.payouts).reduce((n, v) => n + v, 0);
    expect(sum(plain)).toBe(gamePot('liar', 4));
    expect(sum(s)).toBe(2 * gamePot('liar', 4));
  });

  it('a joker doubles the prize of one player, once in the evening', () => {
    let s = withChoice(begin(), { options: ['liar', 'snake', 'trivia'] });
    for (const id of ids) s = voteGame(s, id, 'liar', T0 + 1000, rng, on);
    s = act(s, 'b', { type: 'joker' });
    expect(code(() => act(s, 'b', { type: 'joker' }))).toBe('NOT_ALLOWED');
    const plain = prize(
      play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'] })),
      SCORES,
    );
    const r = prize(play(s), SCORES);
    expect(r.lastResult!.payouts.b).toBe(2 * plain.lastResult!.payouts.b);
    expect(r.lastResult!.payouts.a).toBe(plain.lastResult!.payouts.a);
    expect(r.full!.jokers).toEqual(['b']);
    expect(checkBalance(r.economy).ok).toBe(true);
  });

  it('has no joker on the closed card or in the casino', () => {
    const closed = withChoice(begin(), { picked: 'liar', mystery: 'liar', rules: true });
    expect(code(() => act(closed, 'a', { type: 'joker' }))).toBe('NOT_ALLOWED');
    for (const picked of ['crash', 'poker', 'blackjack'] as const) {
      const s = withChoice(begin(), { picked, rules: true });
      expect(code(() => act(s, 'a', { type: 'joker' }))).toBe('NOT_ALLOWED');
    }
  });

  it("whoever beats the leader in the leader's turn gets the bounty", () => {
    let s = withChoice(begin(), {
      options: ['liar', 'snake', 'trivia', 'yaniv'],
      picker: { id: 'c', why: 'leader' },
    });
    s = act(s, 'c', { type: 'pick', game: 'liar' });
    const r = prize(play(s), SCORES);
    expect(r.lastResult!.bonuses!.a.bounty).toBe(FULL_BOUNTY);
    expect(r.lastResult!.bonuses!.b.bounty).toBe(FULL_BOUNTY);
    expect(r.lastResult!.bonuses!.c?.bounty).toBeUndefined();
    expect(r.lastResult!.bonuses!.d?.bounty).toBeUndefined();
    expect(r.economy.wallets.a).toBe(1000 + r.lastResult!.payouts.a);
    expect(checkBalance(r.economy).ok).toBe(true);
  });
});

describe('עוד פעם!', () => {
  it('a majority brings the last game back, once', () => {
    let s = prize(play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'] })), SCORES);
    const now = T0 + 310_000;
    for (const id of ['a', 'b']) s = act(s, id, { type: 'again' }, now);
    expect(s.full!.again.game).toBeNull();
    s = act(s, 'c', { type: 'again' }, now);
    expect(s.full!.again.game).toBe('liar');
    for (const id of ids) s = readyNext(s, id, now, rng, on);
    expect(s.choice).toMatchObject({ picked: 'liar', again: true });
    s = tick(refresh(s), s.phaseEndsAt!, { rng, isConnected: on });
    expect(s).toMatchObject({ phase: 'playing', currentGame: 'liar' });
    s = prize(s, SCORES, now + 300_000);
    expect(canAgain(s, now + 300_000)).toBe(false);
  });
});

describe('להוציא מהמשחק הזה', () => {
  it('no actions, no prize, and in again for the next game', () => {
    let s = play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'] }));
    s = benchPlayer(s, 'd', T0 + 20_000, rng, on);
    expect(s.gamePlayers).toEqual(['a', 'b', 'c']);
    expect(JSON.stringify(s.game)).not.toContain('"d"');
    expect(awakeIn(s, on)('d')).toBe(false);
    expect(code(() => gameAction(s, 'd', { type: 'dudo' }, T0 + 30_000, rng, on))).toBe(
      'NOT_ALLOWED',
    );
    s = prize(s, { a: 1, b: 2, c: 3, d: 90 });
    expect(s.lastResult!.payouts.d ?? 0).toBe(0);
    expect(awakeIn(s, on)('d')).toBe(true);
  });
});

describe('real lengths', () => {
  it('are kept, but not of a game that was cut short', () => {
    const s = play(withChoice(begin(), { options: ['liar', 'snake', 'trivia'] }));
    expect(prize(s, SCORES).lengths!.liar).toEqual([280_000]);
    expect(hostEndGameNow(s, T0 + 60_000).lengths?.liar).toBeUndefined();
  });
});

describe('the casino in a whole evening', () => {
  it('nobody passes the cap of a game or loses more than a quarter of their chips', () => {
    let games = 0;
    for (let seed = 1; seed <= 25; seed++) {
      let start: Record<string, number> = {};
      simulateFull({
        players: 6,
        minutes: 180,
        seed,
        onStep: (s, before) => {
          if (s.tables && !before.tables) start = { ...s.economy.wallets };
          const r = s.lastResult;
          if (r?.mode !== 'house' || r === before.lastResult || s.phase !== 'results') return;
          games++;
          for (const id of Object.keys(before.tables ?? {})) {
            const net = (r.payouts[id] ?? 0) - (r.bets[id] ?? 0) - (r.bonuses?.[id]?.bounty ?? 0);
            const stake = Math.min(start[id], Math.max(100, Math.round(start[id] / 4)));
            expect(net).toBeLessThanOrEqual(Math.min(1500, 4 * stake + 4));
            expect(-net).toBeLessThanOrEqual(stake + 1);
          }
        },
      });
    }
    expect(games).toBeGreaterThan(20);
  });
});

describe('a backup from before the coin flip was removed', () => {
  it('goes on from the picker with every chip in place', () => {
    const s = startEvening(createEvening(), ids, T0, rng, { chooser: 'host', gamePool: ['dummy'] });
    const old = {
      ...s,
      lastPlayed: 'coin_flip',
      choice: { ...s.choice!, options: ['coin_flip', 'dummy'] },
      lastResult: { gameId: 'coin_flip' },
    } as unknown as EveningState;
    const fixed = repairEvening(old, T0 + 1000);
    expect(fixed.phase).toBe('choosing');
    expect(fixed.choice!.options).toEqual(['dummy']);
    expect(fixed.lastResult).toBeNull();
    expect(checkBalance(fixed.economy).ok).toBe(true);
    expect(repairEvening(s, T0)).toBe(s);
  });
});
