import { describe, expect, it } from 'vitest';
import { MEMORY_BOARDS, MEMORY_TURN_SECONDS } from '@/lib/economy/config';
import { checkBalance } from '@/lib/economy';
import { driveBotsOnly } from '@/lib/bots/drive';
import { splitPrizeByRank } from '@/lib/evening/evening';
import { liteMiniView } from '@/lib/protocol/minigames';
import type { PublicMemoryState } from '@/lib/protocol/memory';
import { seededRng } from '@/lib/random';
import { drawSymbols, SYMBOLS, validateSymbols } from './bank';
import { holeOf, pairsOf, stepCursor, stepTowards } from './board';
import { remembered, wantedCell } from './bot';
import cmap from './font-cmap.json';
import { dealBoard, memoryModule, type MemoryState } from './module';

const T0 = 1_700_000_000_000;
const ctx = (now: number, off: string[] = []) => ({
  now,
  rng: seededRng(now % 1000),
  isConnected: (id: string) => !off.includes(id),
});
const start = (n = 3, size = 5, seed = 7): MemoryState => {
  const playerIds = Array.from({ length: n }, (_, i) => `p${i + 1}`);
  let s = memoryModule.start({ playerIds, now: T0, rng: seededRng(seed), finalGame: false });
  s = memoryModule.onAction(s, '__host__', { type: 'board', size }, ctx(T0));
  return memoryModule.onTick(s, ctx(s.stageEndsAt!));
};
const pickCell = (s: MemoryState, cell: number, now = T0 + 5000) =>
  memoryModule.onAction(s, s.turn!, { type: 'pick', cell }, ctx(now));
const mateOf = (s: MemoryState, cell: number) =>
  s.cards.findIndex((c, i) => i !== cell && c === s.cards[cell]);
const otherOf = (s: MemoryState, cell: number) =>
  s.cards.findIndex((c, i) => !!c && i !== cell && c !== s.cards[cell] && !s.owners[i]);
const pub = (s: MemoryState) => memoryModule.publicView(s, T0) as PublicMemoryState;

describe('the symbols', () => {
  it('140 of them, all in the font, no look-alikes left out', () => {
    expect(SYMBOLS.symbols).toHaveLength(140);
    expect(validateSymbols(SYMBOLS, cmap)).toEqual([]);
  });
  it('a bad bank is caught', () => {
    const bad = {
      ...SYMBOLS,
      symbols: [
        ...SYMBOLS.symbols.slice(0, 50),
        { ...SYMBOLS.symbols[0], id: 'MEM-900' },
        { ...SYMBOLS.symbols[1], id: 'MEM-901', char: '👨‍👩‍👧' },
        { ...SYMBOLS.symbols[1], id: 'MEM-902', char: '🇮🇱' },
      ],
      conflicts: [['MEM-001', 'MEM-999']],
    };
    const text = validateSymbols(bad, cmap).join('; ');
    for (const w of ['only', 'repeated symbol', 'not one code point', 'a flag', 'conflict'])
      expect(text).toContain(w);
  });
  it('never two that look alike on one board', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const got = new Set(drawSymbols(32, seededRng(seed)));
      expect(got.size).toBe(32);
      for (const [a, b] of SYMBOLS.conflicts) expect(got.has(a) && got.has(b)).toBe(false);
    }
  });
});

describe('the board', () => {
  it.each(MEMORY_BOARDS.map((b) => b.size))('%i: every symbol exactly twice', (size) => {
    const cards = dealBoard(size, seededRng(size));
    expect(cards).toHaveLength(size * size);
    const count = new Map<string, number>();
    cards.forEach((c, i) => {
      if (i === holeOf(size)) expect(c).toBe('');
      else count.set(c, (count.get(c) ?? 0) + 1);
    });
    expect(count.size).toBe(pairsOf(size));
    expect([...count.values()].every((n) => n === 2)).toBe(true);
  });
  it('the cursor: right goes right, stops at the edge, jumps over the ornament', () => {
    expect(stepCursor(5, 0, 'right')).toBe(1);
    expect(stepCursor(5, 0, 'down')).toBe(5);
    for (const a of ['left', 'up'] as const) expect(stepCursor(5, 0, a)).toBe(0);
    for (const a of ['right', 'down'] as const) expect(stepCursor(5, 24, a)).toBe(24);
    expect(stepCursor(5, 11, 'right')).toBe(13);
    expect(stepCursor(5, 7, 'down')).toBe(17);
  });
  it('a walk gets from anywhere to anywhere', () => {
    for (const size of [5, 6, 7])
      for (let a = 0; a < size * size; a++)
        for (let b = 0; b < size * size; b++) {
          if (a === holeOf(size) || b === holeOf(size)) continue;
          let at = a;
          let n = 0;
          while (at !== b && n++ < 20) at = stepTowards(size, at, b);
          expect(at).toBe(b);
        }
  });
});

describe('turns', () => {
  it('a pair: mine, and I play again; the cells stay empty', () => {
    let s = start();
    const me = s.turn!;
    s = pickCell(s, 0);
    expect(() => pickCell(s, 0)).toThrow('BAD_CELL');
    const mate = mateOf(s, 0);
    s = pickCell(s, mate);
    expect(s.last).toMatchObject({ match: true, by: me });
    s = memoryModule.onTick(s, ctx(s.stageEndsAt!));
    expect(s.turn).toBe(me);
    expect(s.pairs[me]).toBe(1);
    expect(s.streak).toBe(1);
    expect(s.owners[0]).toBe(me);
    expect(() => pickCell(s, 0)).toThrow('BAD_CELL');
  });
  it('a miss: open for two seconds, then the next player', () => {
    let s = start();
    const me = s.turn!;
    s = pickCell(s, 0, T0 + 5000);
    s = pickCell(s, otherOf(s, 0), T0 + 6000);
    expect(s.stageEndsAt).toBe(T0 + 8000);
    expect(memoryModule.onTick(s, ctx(T0 + 7999)).open).toHaveLength(2);
    s = memoryModule.onTick(s, ctx(T0 + 8000));
    expect(s.open).toEqual([]);
    expect(s.turn).toBe(s.playerIds[(s.playerIds.indexOf(me) + 1) % 3]);
    expect(() => memoryModule.onAction(s, me, { type: 'pick', cell: 1 }, ctx(T0))).toThrow(
      'NOT_YOUR_TURN',
    );
  });
  it('time runs out: random cards are opened, the turn is not skipped', () => {
    let s = start();
    s = memoryModule.onTick(s, ctx(s.turnEndsAt!));
    expect(s.open).toHaveLength(1);
    expect(s.auto).toBe(true);
    s = memoryModule.onTick(s, ctx(s.turnEndsAt!));
    expect(s.open).toHaveLength(2);
    expect(s.stage).toBe('show');
  });
  it('a sleeping phone is passed over; when all sleep the game waits', () => {
    let s = start();
    const me = s.turn!;
    const next = s.playerIds[(s.playerIds.indexOf(me) + 1) % 3];
    const third = s.playerIds[(s.playerIds.indexOf(me) + 2) % 3];
    s = pickCell(s, 0);
    s = pickCell(s, otherOf(s, 0));
    s = memoryModule.onTick(s, ctx(s.stageEndsAt!, [next]));
    expect(s.turn).toBe(third);
    const at = s.turnEndsAt!;
    let z = memoryModule.onTick(s, ctx(at, s.playerIds));
    expect(z.turnEndsAt).toBe(at + MEMORY_TURN_SECONDS * 1000);
    z = memoryModule.onTick(s, ctx(at - 9000, [third]));
    z = memoryModule.onTick(z, ctx(at - 4000, [third]));
    expect(z.turn).not.toBe(third);
  });
  it('the last pair ends the game', () => {
    let s = start(2, 5);
    let now = T0 + 5000;
    while (s.stage !== 'over') {
      const a = s.owners.findIndex((o, i) => o === null && i !== 12);
      s = pickCell(s, a, now);
      s = pickCell(s, mateOf(s, a), now);
      now = s.stageEndsAt!;
      s = memoryModule.onTick(s, ctx(now));
    }
    const o = memoryModule.outcome(s);
    expect(Object.values((o as { scores: Record<string, number> }).scores).sort()).toEqual([0, 12]);
    expect(o).toMatchObject({ share: 1, split: 'rank' });
  });
});

describe('what leaves the TV', () => {
  it('no phone ever gets a symbol, not even of an open card', () => {
    let s = start(3, 6);
    for (let i = 0; i < 6; i++) {
      s = pickCell(
        s,
        s.owners.findIndex((o, k) => o === null && k >= i),
      );
      const msg = JSON.stringify(liteMiniView(pub(s)));
      expect(msg).not.toMatch(/MEM-/);
      for (const c of SYMBOLS.symbols) expect(msg.includes(c.char)).toBe(false);
      expect(memoryModule.privateView(s, s.turn!, T0)).toBeNull();
      s = pickCell(
        s,
        s.cards.findIndex((_, k) => !s.owners[k] && !s.open.includes(k)),
      );
      s = memoryModule.onTick(s, ctx(s.stageEndsAt!));
    }
  });
  it('the TV itself gets only cards that were opened', () => {
    let s = start(3, 6);
    expect(JSON.stringify(pub(s))).not.toMatch(/MEM-/);
    s = pickCell(s, 3);
    expect(new Set(JSON.stringify(pub(s)).match(/MEM-\d+/g))).toEqual(new Set([s.cards[3]]));
  });
});

describe('the prize', () => {
  it('grows with the board, and by place', () => {
    const per = MEMORY_BOARDS.map(
      (b) => (memoryModule.outcome(start(5, b.size)) as { prizePerPlayer: number }).prizePerPlayer,
    );
    expect(per.map(Math.round)).toEqual([200, 300, 400, 533]);
    expect(splitPrizeByRank({ a: 6, b: 5, c: 1, d: 0, e: 0 }, 1000)).toEqual({
      a: 333,
      b: 267,
      c: 200,
      d: 100,
      e: 100,
    });
  });
  it('a whole game of bots stays balanced and pays the whole prize', () => {
    const r = driveBotsOnly('memory', 4, 3);
    expect(r.stuck).toBe(false);
    expect(checkBalance(r.final.economy).ok).toBe(true);
    const paid = r.final.economy.ledger
      .filter((e) => e.type === 'trivia_prize')
      .reduce((a, e) => a + e.amount, 0);
    expect(paid).toBe(4 * 300);
  });
});

describe('the bot', () => {
  const played = () => {
    let s = start(3, 8);
    for (let i = 0; i < 12; i++) {
      s = pickCell(
        s,
        s.cards.findIndex((_, k) => !s.owners[k] && k >= i * 2),
      );
      s = pickCell(s, otherOf(s, s.open[0]));
      s = memoryModule.onTick(s, ctx(s.stageEndsAt!));
    }
    return s;
  };
  it('remembers more the better it is, forgets, and never changes its mind', () => {
    const v = pub(played());
    const size = (l: 'easy' | 'normal' | 'shark') =>
      ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'].reduce((a, id) => a + remembered(v, id, l).size, 0);
    expect(size('easy')).toBeLessThan(size('normal'));
    expect(size('normal')).toBeLessThan(size('shark'));
    expect(remembered(v, 'b1', 'normal')).toEqual(remembered(v, 'b1', 'normal'));
    expect(wantedCell(v, 'b1', 'shark')).toEqual(wantedCell(v, 'b1', 'shark'));
  });
  it('goes for the pair it knows', () => {
    let s = start(2, 6);
    s = pickCell(s, 0);
    s = pickCell(s, otherOf(s, 0));
    s = memoryModule.onTick(s, ctx(s.stageEndsAt!));
    const mate = mateOf(s, 0);
    s = pickCell(s, mate);
    const sure = ['a', 'b', 'c', 'd', 'e', 'f'].filter((id) =>
      remembered({ ...pub(s), open: [] }, id, 'shark').has(0),
    );
    expect(sure.length).toBeGreaterThan(3);
    for (const id of sure) expect(wantedCell(pub(s), id, 'shark')?.cell).toBe(0);
  });
  it('a better bot takes more pairs, but not all of them', () => {
    let shark = 0;
    let easy = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = driveBotsOnly('memory', 2, seed, { levels: ['shark', 'easy'] });
      const g = r.final.economy.ledger.filter((e) => e.type === 'game_stat');
      shark += Number(g.find((e) => e.playerId === 'bot_1')?.meta?.pairs ?? 0);
      easy += Number(g.find((e) => e.playerId === 'bot_2')?.meta?.pairs ?? 0);
    }
    expect(shark).toBeGreaterThan(easy);
    expect(easy).toBeGreaterThan(0);
  });
});
