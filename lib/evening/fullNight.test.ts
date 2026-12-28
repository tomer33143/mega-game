import { describe, expect, it } from 'vitest';
import { checkBalance, FULL_LAST_ROUND_POT } from '@/lib/economy';
import {
  continueEvening,
  createEvening,
  EveningState,
  finishEvening,
  hostPickGame,
  queueLateJoin,
  startEvening,
} from './evening';
import { startFullEvening } from './full';
import { simulateFull } from './fullSim';
import { toPublicEvening } from './public';
import { refresh, seeded } from './simulate';

const T0 = 1_700_000_000_000;
const MIN = 60_000;
const CONFIG = { waitForPlayers: true, chooser: 'host' as const, rulesGate: true };

/** A free evening in the picker, where the chips have already moved. */
function played(ids = ['a', 'b', 'c']): EveningState {
  const s = startEvening(createEvening(), ids, T0, seeded(1), { ...CONFIG, totalGames: 0 });
  const economy = { ...s.economy, wallets: { ...s.economy.wallets, a: 1600, b: 400 } };
  return { ...s, gameNumber: 7, economy };
}
const full = (s: EveningState, ids: string[], seed = 3) =>
  startFullEvening(s, ids, T0 + MIN, seeded(seed), { minutes: 30, bots: true }, CONFIG);

describe('the chips stay for the whole night', () => {
  it('a full evening starts with what everyone has', () => {
    const s = full(played(), ['a', 'b', 'c']);
    expect(s.economy.wallets).toEqual({ a: 1600, b: 400, c: 1000 });
    expect(s.full!.history[0].wallets).toEqual(s.economy.wallets);
    expect(s.gameNumber).toBe(7);
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('someone new gets what a late joiner gets, and a bot that left is out', () => {
    const s = full(played(['a', 'b', 'bot_x']), ['a', 'b', 'n']);
    expect(s.playerIds).toEqual(['a', 'b', 'n']);
    expect(s.economy.wallets.n).toBe(1000);
    expect('bot_x' in s.economy.wallets).toBe(false);
    expect(checkBalance(s.economy).ok).toBe(true);
  });

  it('after the podium: free games or another full evening, with the same chips', () => {
    let s = finishEvening(full(played(), ['a', 'b', 'c']), T0 + 30 * MIN);
    const chips = { ...s.economy.wallets };
    s = queueLateJoin(s, 'late');
    const free = continueEvening(refresh(s), T0 + 31 * MIN);
    expect(free.phase).toBe('choosing');
    expect(free.full).toBeFalsy();
    expect(free.economy.wallets).toMatchObject(chips);
    expect(free.playerIds).toContain('late');
    expect(free.choice!.options.length).toBeGreaterThan(10);
    const again = full(s, ['a', 'b', 'c']);
    expect(again.economy.wallets).toMatchObject(chips);
    expect(again.gameNumber).toBe(s.gameNumber + 1);
  });

  it('does not start on top of a picked game', () => {
    const s = played();
    expect(() => full(hostPickGame(s, 'snake', T0), ['a', 'b', 'c'])).toThrow();
  });
});

describe('the end of the evening', () => {
  for (const minutes of [30, 60, 120])
    it(`${minutes} minutes: a doubled last round, and the king duel close to 5 minutes before the end`, () => {
      const left: number[] = [];
      let lastRounds = 0;
      for (let seed = 1; seed <= 60; seed++) {
        let doubled = false;
        const r = simulateFull({
          players: 3 + (seed % 5),
          minutes,
          seed,
          skill: 0.3,
          onStep: (s, before) => {
            if (s.full!.lastRound === 'on' && s.phase === 'playing') {
              expect(s.boost?.pot).toBe(FULL_LAST_ROUND_POT);
              doubled = true;
            }
            if (s.phase === 'choosing' && s.full!.lastRound === 'on' && s.choice) {
              expect(toPublicEvening(s, T0).full!.lastRound).toBe(true);
              expect(s.choice.mystery ?? null).toBeNull();
            }
            const d = s.full!.duel;
            if (d?.kind === 'king' && before.full?.duel?.kind !== 'king')
              left.push((s.full!.endsAt - s.phaseEndsAt!) / MIN);
          },
        });
        if (doubled) lastRounds++;
        expect(r.final.phase).toBe('finished');
      }
      left.sort((a, b) => a - b);
      if (process.env.FULL_REPORT)
        // eslint-disable-next-line no-console
        console.log(minutes, 'left', left.map((x) => x.toFixed(1)).join(' '), 'last', lastRounds);
      expect(lastRounds).toBeGreaterThan(54);
      expect(left[Math.floor(left.length / 2)]).toBeGreaterThan(1.5);
      expect(left[Math.floor(left.length / 2)]).toBeLessThan(8);
      expect(left[left.length - 2]).toBeLessThan(10);
      // "עוד פעם!" on a very short game in the last round (2 of 500 evenings) ends it early.
      expect(left[left.length - 1]).toBeLessThan(15);
    });
});
