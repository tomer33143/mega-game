import { describe, expect, it } from 'vitest';
import { CLUE_CAPTAIN_SWAP_SECONDS } from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { GAME_CATALOG, unavailableReason } from '@/lib/evening/games';
import { playEvening, seeded } from '@/lib/evening/simulate';
import {
  CLUE_WORDS,
  ClueState,
  HOST_ID,
  clueAction,
  clueModule,
  clueRequestStop,
  clueTick,
  makeKey,
  setClueHistory,
  startClue,
  teamsProblem,
} from './module';

const on = () => true;
const T0 = 1_000_000;

function setup(ids: string[], teams: Record<string, ['red' | 'blue', boolean]>, seed = 1) {
  let s = startClue(ids, T0, seeded(seed));
  for (const [id, [team, captain]] of Object.entries(teams))
    s = clueAction(s, id, { type: 'team', team, captain }, T0, on);
  return s;
}

/** Four players, a commander and an agent on each side, started. */
function four(seed = 1): ClueState {
  const s = setup(
    ['a', 'b', 'c', 'd'],
    { a: ['red', true], b: ['red', false], c: ['blue', true], d: ['blue', false] },
    seed,
  );
  return clueAction(s, HOST_ID, { type: 'start' }, T0, on);
}

const idxOf = (s: ClueState, cell: string) =>
  s.key.findIndex((c, i) => c === cell && !s.revealed[i]);
const captainOf = (s: ClueState) => s.captains[s.turn]!;
const agentOf = (s: ClueState) => (s.turn === 'red' ? 'b' : 'd');

describe('מבצע רמז: board and key', () => {
  it('has a rich word bank without duplicates', () => {
    expect(CLUE_WORDS.length).toBeGreaterThan(400);
    expect(new Set(CLUE_WORDS).size).toBe(CLUE_WORDS.length);
    for (const w of CLUE_WORDS) expect(w).not.toMatch(/\s/);
  });

  it('deals 9 / 8 / 7 / 1', () => {
    for (let seed = 1; seed < 30; seed++) {
      const key = makeKey(seeded(seed), 'blue');
      expect(key.filter((c) => c === 'blue')).toHaveLength(9);
      expect(key.filter((c) => c === 'red')).toHaveLength(8);
      expect(key.filter((c) => c === 'neutral')).toHaveLength(7);
      expect(key.filter((c) => c === 'bomb')).toHaveLength(1);
    }
  });

  it('keeps recent words off the next board', () => {
    let saved: string[] = [];
    setClueHistory({ load: () => saved, save: (w) => (saved = w) });
    const a = startClue(['a'], T0, seeded(5));
    const b = startClue(['a'], T0, seeded(5));
    setClueHistory(null);
    expect(new Set([...a.words, ...b.words]).size).toBe(50);
  });
});

describe('מבצע רמז: teams', () => {
  it('needs two teams, each with a commander and an agent', () => {
    let s = startClue(['a', 'b', 'c', 'd'], T0, seeded(1));
    expect(teamsProblem(s)).not.toBeNull();
    s = clueAction(s, 'a', { type: 'team', team: 'red', captain: true }, T0, on);
    s = clueAction(s, 'b', { type: 'team', team: 'red' }, T0, on);
    expect(teamsProblem(s)).toBe('כולם באותה קבוצה, צריך להתחלק לשתיים');
    s = clueAction(s, 'c', { type: 'team', team: 'blue' }, T0, on);
    expect(teamsProblem(s)).toMatch(/מפקד/);
    expect(() => clueAction(s, HOST_ID, { type: 'start' }, T0, on)).toThrow('TEAMS_NOT_READY');
    expect(() => clueAction(s, 'd', { type: 'team', team: 'red', captain: true }, T0, on)).toThrow(
      'CAPTAIN_TAKEN',
    );
    s = clueAction(s, 'c', { type: 'team', team: 'blue', captain: true }, T0, on);
    expect(teamsProblem(s)).toMatch(/סוכן/);
    s = clueAction(s, 'd', { type: 'team', team: 'blue' }, T0, on);
    expect(teamsProblem(s)).toBeNull();
  });

  it('3 players cannot start, 4 split 2-2 can, 4 all in red cannot', () => {
    const three = setup(['a', 'b', 'c'], {
      a: ['red', true],
      b: ['red', false],
      c: ['blue', true],
    });
    expect(() => clueAction(three, HOST_ID, { type: 'start' }, T0, on)).toThrow('TEAMS_NOT_READY');
    const lone = setup(['a', 'b', 'c'], {
      a: ['blue', true],
      b: ['blue', false],
      c: ['blue', false],
    });
    expect(() => clueAction(lone, 'b', { type: 'start' }, T0, on)).toThrow('TEAMS_NOT_READY');
    expect(four().stage).toBe('clue');
    const allRed = setup(['a', 'b', 'c', 'd'], {
      a: ['red', true],
      b: ['red', false],
      c: ['red', false],
      d: ['red', false],
    });
    expect(teamsProblem(allRed)).toBe('כולם באותה קבוצה, צריך להתחלק לשתיים');
    expect(() => clueAction(allRed, HOST_ID, { type: 'start' }, T0, on)).toThrow('TEAMS_NOT_READY');
  });

  it('a player who leaves a team stops being its commander', () => {
    let s = setup(['a', 'b'], { a: ['red', true] });
    s = clueAction(s, 'a', { type: 'team', team: 'blue' }, T0, on);
    expect(s.captains.red).toBeNull();
  });
});

describe('מבצע רמז: turns', () => {
  it('rejects a clue that is a word on the board, or two words', () => {
    const s = four();
    const cap = captainOf(s);
    const open = s.words[0];
    expect(() => clueAction(s, cap, { type: 'clue', word: open, count: 1 }, T0, on)).toThrow(
      'ON_BOARD',
    );
    expect(() => clueAction(s, cap, { type: 'clue', word: 'שתי מילים', count: 1 }, T0, on)).toThrow(
      'ONE_WORD',
    );
    expect(() => clueAction(s, agentOf(s), { type: 'clue', word: 'ים', count: 1 }, T0, on)).toThrow(
      'NOT_YOUR_TURN',
    );
  });

  it('allows the number + 1 guesses, then passes the turn', () => {
    let s = four();
    const team = s.turn;
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: 1 }, T0, on);
    expect(s.guessesLeft).toBe(2);
    // One agent = a proposal is a majority by itself.
    s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, team) }, T0, on);
    expect(s.turn).toBe(team);
    s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, team) }, T0, on);
    expect(s.turn).not.toBe(team);
    expect(s.stage).toBe('clue');
    expect(s.history).toHaveLength(1);
    expect(s.history[0].picks).toHaveLength(2);
  });

  it("a bystander or the other team's word ends the turn", () => {
    let s = four();
    const team = s.turn;
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: 3 }, T0, on);
    s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, 'neutral') }, T0, on);
    expect(s.turn).not.toBe(team);
  });

  it('the bomb loses at once', () => {
    let s = four();
    const team = s.turn;
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: 2 }, T0, on);
    s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, 'bomb') }, T0, on);
    expect(s.stage).toBe('over');
    expect(s.winReason).toBe('bomb');
    expect(s.winner).not.toBe(team);
  });

  it('ending the turn needs a guess first', () => {
    let s = four();
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: 2 }, T0, on);
    expect(() => clueAction(s, agentOf(s), { type: 'propose', target: 'end' }, T0, on)).toThrow(
      'GUESS_FIRST',
    );
  });

  it('a team that uncovers all its words wins and the winners get the prize', () => {
    let s = four();
    const team = s.turn;
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: -1 }, T0, on);
    while (s.stage !== 'over')
      s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, team) }, T0, on);
    expect(s.winner).toBe(team);
    s = clueTick(s, T0 + 60_000, seeded(1), on);
    expect(clueModule.isDone(s)).toBe(true);
    const out = clueModule.outcome(s);
    expect(out.kind).toBe('prize');
    if (out.kind === 'prize') {
      const winners = Object.entries(out.scores)
        .filter(([, v]) => v === 1)
        .map(([id]) => id);
      expect(winners.sort()).toEqual(team === 'red' ? ['a', 'b'] : ['c', 'd']);
      expect(out.prizePerPlayer).toBeGreaterThan(0);
    }
  });
});

describe('מבצע רמז: majority vote', () => {
  function six() {
    const s = setup(
      ['a', 'b', 'c', 'd', 'e', 'f'],
      {
        a: ['red', true],
        b: ['red', false],
        c: ['red', false],
        e: ['red', false],
        d: ['blue', true],
        f: ['blue', false],
      },
      3,
    );
    let g = clueAction(s, HOST_ID, { type: 'start' }, T0, on);
    if (g.turn !== 'red') {
      g = clueAction(g, 'd', { type: 'clue', word: 'רמז', count: 1 }, T0, on);
      g = clueAction(g, 'f', { type: 'propose', target: idxOf(g, 'neutral') }, T0, on);
    }
    return clueAction(g, 'a', { type: 'clue', word: 'רמז', count: 2 }, T0, on);
  }

  it('needs more than half of the agents (2 of 3 is not enough: 3 agents → 2 yes passes)', () => {
    let s = six();
    const t = idxOf(s, 'red');
    s = clueAction(s, 'b', { type: 'propose', target: t }, T0, on);
    expect(s.vote).not.toBeNull();
    s = clueAction(s, 'c', { type: 'vote', yes: true }, T0, on);
    expect(s.revealed[t]).toBe(true);
  });

  it('is rejected once yes can no longer pass half', () => {
    let s = six();
    const t = idxOf(s, 'red');
    s = clueAction(s, 'b', { type: 'propose', target: t }, T0, on);
    s = clueAction(s, 'c', { type: 'vote', yes: false }, T0, on);
    expect(s.vote).not.toBeNull();
    s = clueAction(s, 'e', { type: 'vote', yes: false }, T0, on);
    expect(s.vote).toBeNull();
    expect(s.revealed[t]).toBe(false);
  });

  it('counts only connected agents, and drops a stale proposal', () => {
    let s = six();
    const t = idxOf(s, 'red');
    const away = (id: string) => id !== 'c' && id !== 'e';
    s = clueAction(s, 'b', { type: 'propose', target: t }, T0, away);
    expect(s.revealed[t]).toBe(true);

    let u = six();
    u = clueAction(u, 'b', { type: 'propose', target: idxOf(u, 'red') }, T0, on);
    u = clueTick(u, T0 + 60_000, seeded(1), on);
    expect(u.vote).toBeNull();
  });

  it('an agent takes over from a commander who dropped out', () => {
    const s = six();
    expect(() => clueAction(s, 'b', { type: 'captain' }, T0, on)).toThrow('CAPTAIN_TAKEN');
    const t = clueAction(s, 'b', { type: 'captain' }, T0, (id) => id !== 'a');
    expect(t.captains.red).toBe('b');
  });
});

describe('מבצע רמז: secrets', () => {
  it('only the commanders get the key; the public view hides it until the end', () => {
    let s = four();
    const pub = clueModule.publicView(s, T0);
    expect(pub.revealed.every((c) => c === null)).toBe(true);
    expect(JSON.stringify(pub.revealed)).not.toContain('bomb');
    expect(clueModule.privateView(s, 'a', T0)?.key).toHaveLength(25);
    expect(clueModule.privateView(s, 'b', T0)?.key).toBeNull();
    s = clueRequestStop(s, T0);
    expect(clueModule.publicView(s, T0).revealed.every((c) => c !== null)).toBe(true);
  });

  it('a refresh (JSON round trip) keeps the game going', () => {
    const s = four();
    const back = JSON.parse(JSON.stringify(s)) as ClueState;
    const n = clueAction(back, captainOf(back), { type: 'clue', word: 'ים', count: 1 }, T0, on);
    expect(n.stage).toBe('guess');
  });
});

describe('מבצע רמז: a team drops out mid-game', () => {
  it('the other team goes on against the board, which plays the missing words', () => {
    let s = four(7);
    const out = s.turn === 'red' ? 'blue' : 'red';
    const gone = new Set(out === 'red' ? ['a', 'b'] : ['c', 'd']);
    const isOn = (id: string) => !gone.has(id);
    // The team that stays gives a clue and ends its turn: the board flips one of the missing team's words.
    s = clueTick(s, T0 + 1000, seeded(1), isOn);
    expect(s.solo).toBe(s.turn);
    s = clueAction(s, captainOf(s), { type: 'clue', word: 'רמז', count: 1 }, T0, isOn);
    s = clueAction(s, agentOf(s), { type: 'propose', target: idxOf(s, 'neutral') }, T0, isOn);
    expect(s.stage).toBe('board');
    s = clueTick(s, T0 + 20_000, seeded(1), isOn);
    expect(s.revealed.filter((r, i) => r && s.key[i] === out)).toHaveLength(1);
    expect(s.stage).toBe('clue');
    expect(s.turn).toBe(s.solo);
  });

  it("on the missing team's turn, the board takes it", () => {
    let s = four(7);
    const out = s.turn;
    const gone = new Set(out === 'red' ? ['a', 'b'] : ['c', 'd']);
    s = clueTick(s, T0 + 1000, seeded(1), (id) => !gone.has(id));
    expect(s.stage).toBe('board');
    expect(s.solo).not.toBe(out);
  });

  it('is open from 4 players on the picker', () => {
    expect(GAME_CATALOG.clue.minPlayers).toBe(4);
    expect(unavailableReason('clue', { players: 3, withChips: 3 })).toBe('צריך לפחות 4 שחקנים');
    expect(unavailableReason('clue', { players: 4, withChips: 4 })).toBeNull();
  });
});

describe('מבצע רמז: a sleeping commander (stage 6.5)', () => {
  it('after 20 seconds the role goes to an awake agent of the same team', () => {
    let s = four(3);
    const team = s.turn;
    const cap = captainOf(s);
    const agent = agentOf(s);
    const isOn = (id: string) => id !== cap;
    s = clueTick(s, T0 + 1000, seeded(1), isOn);
    expect(s.captains[team]).toBe(cap);
    s = clueTick(s, T0 + 1000 + CLUE_CAPTAIN_SWAP_SECONDS * 1000 - 100, seeded(1), isOn);
    expect(s.captains[team]).toBe(cap);
    s = clueTick(s, T0 + 1000 + CLUE_CAPTAIN_SWAP_SECONDS * 1000, seeded(1), isOn);
    expect(s.captains[team]).toBe(agent);
    expect(s.captainSwap).toMatchObject({ team, from: cap, to: agent });
    // The new commander sees the key and can give the clue.
    expect(clueModule.privateView(s, agent, T0)!.key).not.toBeNull();
    expect(clueModule.privateView(s, cap, T0)!.key).toBeNull();
    s = clueAction(s, agent, { type: 'clue', word: 'רמז', count: 1 }, T0, isOn);
    expect(s.stage).toBe('guess');
  });

  it('a commander back in time keeps the role', () => {
    let s = four(3);
    const team = s.turn;
    const cap = captainOf(s);
    s = clueTick(s, T0 + 1000, seeded(1), (id) => id !== cap);
    s = clueTick(s, T0 + 10_000, seeded(1), on);
    s = clueTick(s, T0 + 60_000, seeded(1), on);
    expect(s.captains[team]).toBe(cap);
  });
});

describe('מבצע רמז: whole evenings', () => {
  for (const n of [4, 5, 7]) {
    it(`${n} players, balanced, the winners share the prize`, () => {
      const { final } = playEvening(
        Array.from({ length: n }, (_, i) => `p${i + 1}`),
        2,
        n,
        { config: { chooser: 'host', gamePool: ['clue', 'crash'] }, vote: () => 'clue' },
      );
      expect(final.phase).toBe('finished');
      expect(checkBalance(final.economy).ok).toBe(true);
      expect(
        final.economy.ledger.some((e) => e.type === 'game_stat' && e.meta?.gameId === 'clue'),
      ).toBe(true);
    });
  }
});
