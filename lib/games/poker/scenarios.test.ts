import { describe, expect, it } from 'vitest';
import { checkBalance } from '@/lib/economy';
import {
  createEvening,
  EveningState,
  gameAction,
  setBuyIn,
  startEvening,
  tick,
  toGamePrivate,
  voteGame,
} from '@/lib/evening';
import { refresh, seeded } from '@/lib/evening/simulate';
import { Rng } from '@/lib/random';
import { pokerBotMove } from './bot';
import { newDeck } from './cards';
import { legalActions, pokerAction, PokerState, startPoker, tableChips, tickPoker } from './engine';

const T0 = 1_700_000_000_000;
const ALL = () => true;
const poker = (s: EveningState) => s.game as PokerState;

/** An evening that has just sat down at the poker table (everyone bought in). */
function atPokerTable(ids: string[], seed: number, buyIns?: Record<string, number>) {
  const rng = seeded(seed);
  let s = startEvening(createEvening(), ids, T0, rng, {
    totalGames: 2,
    gamePool: ['poker', 'coin_flip'],
  });
  for (const id of ids) s = voteGame(s, id, 'poker', T0, rng);
  s = tick(s, s.phaseEndsAt!, { rng, isConnected: ALL });
  expect(s.phase).toBe('buyin');
  for (const id of ids) s = setBuyIn(s, id, buyIns?.[id] ?? 200, true, T0, rng);
  expect(s.phase).toBe('playing');
  return { s, rng };
}

/** Advance the evening clock to the next poker deadline (deal, timeouts, pauses). */
function step(s: EveningState, rng: Rng, isConnected = ALL): EveningState {
  const g = poker(s);
  const at = (g.step === 'betting' ? g.turnEndsAt : g.stepEndsAt) ?? T0;
  return tick(s, at, { rng, isConnected });
}

describe('poker scenarios (M6)', () => {
  it('three all-ins at a 4-handed table: main pot + 2 side pots, all paid right', () => {
    let s = startPoker(['a', 'b', 'c', 'd'], { a: 50, b: 120, c: 300, d: 300 }, T0, seeded(2));
    // Rig the hand: a has aces, b kings, c queens, d jacks; a blank board.
    const holes: Record<string, string[]> = {
      a: ['Ac', 'Ad'],
      b: ['Kc', 'Kd'],
      c: ['Qc', 'Qd'],
      d: ['Jc', 'Jd'],
    };
    const board = ['2h', '7s', '9d', '3c', '4h'];
    const used = new Set([...Object.values(holes).flat(), ...board]);
    const filler = newDeck().filter((c) => !used.has(c));
    s = {
      ...s,
      seats: s.seats.map((x) => ({ ...x, hole: holes[x.id] })),
      deck: [
        filler[0],
        ...board.slice(0, 3),
        filler[1],
        board[3],
        filler[2],
        board[4],
        ...filler.slice(3),
      ],
    };
    let now = T0;
    while (s.step !== 'showdown') {
      if (s.step === 'betting') {
        const seat = s.seats[s.toAct!];
        // a, b, c shove; d calls everything.
        s = pokerAction(s, seat.id, seat.id === 'd' ? { type: 'call' } : { type: 'allin' }, now);
      } else {
        now = s.stepEndsAt!;
        s = tickPoker(s, now, seeded(1), ALL);
      }
    }
    const pots = s.lastHand!.pots;
    expect(pots.map((p) => p.winners)).toEqual([['a'], ['b'], ['c']]);
    expect(pots.map((p) => p.amount)).toEqual([200, 210, 360]);
    expect(s.seats.find((x) => x.id === 'a')!.stack).toBe(200);
    expect(s.seats.find((x) => x.id === 'b')!.stack).toBe(210);
    expect(s.seats.find((x) => x.id === 'c')!.stack).toBe(360);
    expect(s.seats.find((x) => x.id === 'd')!.stack).toBe(0);
    expect(tableChips(s)).toBe(770);
  });

  it('a player disconnects on their turn: checked/folded after the grace, keeps the seat, gets the cards back on return', () => {
    let { s, rng } = atPokerTable(['a', 'b', 'c'], 4);
    s = step(s, rng); // deal → first turn
    const g = poker(s);
    const id = g.seats[g.toAct!].id;
    const cardsBefore = (toGamePrivate(s, id, T0)?.view as { hole: string[] }).hole;
    const offline = (p: string) => p !== id;
    // Not yet: inside the grace.
    s = tick(s, g.turnStartedAt! + 500, { rng, isConnected: offline });
    expect(poker(s).toAct).toBe(g.toAct);
    s = tick(s, g.turnStartedAt! + 1600, { rng, isConnected: offline });
    const after = poker(s).seats.find((x) => x.id === id)!;
    expect(after.lastAction === 'fold' || after.lastAction === 'check').toBe(true);
    expect(poker(s).seats.some((x) => x.id === id)).toBe(true);
    // Back online: the private view has the same hole cards at once.
    const back = toGamePrivate(s, id, T0)?.view as { hole: string[]; folded: boolean };
    if (!back.folded) expect(back.hole).toEqual(cardsBefore);
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('TV refresh on the river: the same hand, the same cards, the same turn', () => {
    let { s, rng } = atPokerTable(['a', 'b', 'c'], 7);
    for (let i = 0; i < 400 && !(poker(s).street === 'river' && poker(s).step === 'betting'); i++) {
      const g = poker(s);
      if (g.step === 'betting') {
        const l = legalActions(g, g.toAct!);
        s = gameAction(s, g.seats[g.toAct!].id, { type: l.canCheck ? 'check' : 'call' }, T0, rng);
      } else s = step(s, rng);
    }
    expect(poker(s).street).toBe('river');
    const restored = refresh(s);
    expect(restored).toEqual(s);
    expect(poker(restored).board).toEqual(poker(s).board);
    for (const seat of poker(s).seats)
      expect(toGamePrivate(restored, seat.id, T0)).toEqual(toGamePrivate(s, seat.id, T0));
    // The restored TV finishes the hand like the original would.
    const g = poker(restored);
    const next = gameAction(restored, g.seats[g.toAct!].id, { type: 'check' }, T0, rng);
    expect(poker(next).toAct).not.toBe(g.toAct);
  });

  it('a player with less than the blind: posts what they have and plays on', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const stacks = { a: 3, b: 100, c: 100 };
      let q = startPoker(['a', 'b', 'c'], stacks, T0, seeded(seed));
      const short = q.seats.find((x) => x.id === 'a')!;
      // On a blind the short stack is all-in for less than the blind.
      if (q.seats[q.bbSeat].id === 'a' || q.seats[q.sbSeat].id === 'a') {
        expect(short.allIn).toBe(true);
        expect(short.bet).toBe(3);
      }
      let now = T0;
      for (let i = 0; i < 500 && q.handNo === 1 && !q.done; i++) {
        const move = pokerBotMove(q, seeded(seed * 100 + i));
        if (move) q = pokerAction(q, move.playerId, move.action, now);
        else {
          now = Math.max(now, q.stepEndsAt ?? now);
          q = tickPoker(q, now, seeded(i), ALL);
        }
        expect(tableChips(q)).toBe(203);
      }
      // Next hand, or the session ended because one player won everything.
      expect(q.handNo === 2 || q.done).toBe(true);
      // It can win at most what it matched: 3 from each of the 3 players.
      const won = q.seats.find((x) => x.id === 'a')!.stack;
      expect(won).toBeLessThanOrEqual(9);
    }
  });
});

/**
 * Session length (M6 tuning): with people thinking 3–14 s per decision (≈7 s
 * on average, a few running out the 25 s clock), how long do 10 hands take?
 * Target from the plan: about 12–15 minutes.
 */
describe('poker session length', () => {
  function sessionMinutes(players: number, seed: number): number {
    const rng = seeded(seed);
    const ids = Array.from({ length: players }, (_, i) => `p${i}`);
    let s = startPoker(ids, Object.fromEntries(ids.map((id) => [id, 250])), T0, rng);
    let now = T0;
    let thinkUntil: number | null = null;
    for (let i = 0; i < 50000 && !s.done; i++) {
      if (s.step === 'betting') {
        if (thinkUntil === null) {
          const slow = rng() < 0.05;
          thinkUntil = now + (slow ? 26000 : 3000 + rng() * rng() * 11000);
        }
        if (thinkUntil >= s.turnEndsAt!) {
          now = s.turnEndsAt!;
          s = tickPoker(s, now, rng, ALL); // timeout: check/fold
        } else {
          now = thinkUntil;
          const move = pokerBotMove(s, rng)!;
          s = pokerAction(s, move.playerId, move.action, now);
        }
        thinkUntil = null;
      } else {
        now = Math.max(now, s.stepEndsAt ?? now);
        s = tickPoker(s, now, rng, ALL);
      }
    }
    return (now - T0) / 60000;
  }

  it('10 hands take roughly 6–18 minutes depending on the table size', () => {
    const rows: string[] = [];
    for (const n of [3, 6, 10]) {
      const mins = Array.from({ length: 30 }, (_, k) => sessionMinutes(n, 100 + k));
      const avg = mins.reduce((a, b) => a + b, 0) / mins.length;
      rows.push(
        `${n} players: ${avg.toFixed(1)} min (min ${Math.min(...mins).toFixed(1)}, max ${Math.max(...mins).toFixed(1)})`,
      );
      expect(avg).toBeGreaterThan(3);
      expect(avg).toBeLessThan(25);
    }
    if (process.env.TUNING_REPORT) console.log(['Poker session length:', ...rows].join('\n'));
  });
});
