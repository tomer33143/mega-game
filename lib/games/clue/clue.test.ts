import { describe, expect, it } from 'vitest';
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
  it('needs a commander and an agent in every team that has players', () => {
    let s = startClue(['a', 'b', 'c', 'd'], T0, seeded(1));
    expect(teamsProblem(s)).not.toBeNull();
    s = clueAction(s, 'a', { type: 'team', team: 'red', captain: true }, T0, on);
    expect(teamsProblem(s)).toMatch(/סוכן/);
    s = clueAction(s, 'b', { type: 'team', team: 'red' }, T0, on);
    expect(teamsProblem(s)).toBeNull(); // one team against the board
    s = clueAction(s, 'c', { type: 'team', team: 'blue' }, T0, on);
    expect(teamsProblem(s)).toMatch(/מפקד/);
    expect(() => clueAction(s, HOST_ID, { type: 'start' }, T0, on)).toThrow('TEAMS_NOT_READY');
    expect(() => clueAction(s, 'd', { type: 'team', team: 'red', captain: true }, T0, on)).toThrow(
      'CAPTAIN_TAKEN',
    );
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

describe('מבצע רמז: against the board (3 players)', () => {
  it('the lone team owns the 9 words and the board flips one of its own after each turn', () => {
    let s = setup(
      ['a', 'b', 'c'],
      { a: ['blue', true], b: ['blue', false], c: ['blue', false] },
      7,
    );
    s = clueAction(s, 'b', { type: 'start' }, T0, on);
    expect(s.solo).toBe('blue');
    expect(s.turn).toBe('blue');
    expect(s.key.filter((c) => c === 'blue')).toHaveLength(9);
    s = clueAction(s, 'a', { type: 'clue', word: 'רמז', count: 1 }, T0, on);
    s = clueAction(s, 'b', { type: 'propose', target: idxOf(s, 'neutral') }, T0, on);
    s = clueAction(s, 'c', { type: 'vote', yes: true }, T0, on);
    expect(s.stage).toBe('board');
    s = clueTick(s, T0 + 10_000, seeded(1), on);
    expect(s.revealed.filter((r, i) => r && s.key[i] === 'red')).toHaveLength(1);
    expect(s.stage).toBe('clue');
  });

  it('is open from 3 players on the picker', () => {
    expect(GAME_CATALOG.clue.minPlayers).toBe(3);
    expect(unavailableReason('clue', { players: 2, withChips: 2, blockedRepeat: null })).toMatch(
      /3/,
    );
    expect(unavailableReason('clue', { players: 3, withChips: 3, blockedRepeat: null })).toBeNull();
  });
});

describe('מבצע רמז: whole evenings', () => {
  for (const n of [3, 4, 7]) {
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
