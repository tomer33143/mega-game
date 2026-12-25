import { describe, expect, it } from 'vitest';
import { DUEL_BLIND_FACTOR, DUEL_MAX, DUEL_MIN, KING_SHARE } from '@/lib/economy';
import { createEvening, EveningState, hostAdvance, hostPause, hostResume, tick } from './evening';
import { fullAction, startFullEvening } from './full';
import { simulateFull } from './fullSim';
import { toPublicEvening } from './public';
import { refresh, seeded } from './simulate';
import { voteGame } from './evening';

const T0 = 1_700_000_000_000;
const ids = ['a', 'b', 'c', 'd', 'e'];
const on = () => true;

const begin = (seed = 1, minutes = 120, n = 5) =>
  startFullEvening(
    createEvening(),
    ids.slice(0, n),
    T0,
    seeded(seed),
    { minutes, bots: false },
    {
      waitForPlayers: true,
      rulesGate: true,
    },
  );

describe('whole evenings', () => {
  for (const [players, minutes] of [
    [2, 60],
    [3, 120],
    [6, 120],
    [8, 60],
    [12, 180],
    [5, 300],
  ] as const)
    it(`${players} players, ${minutes} minutes: to the crown, balanced all the way`, () => {
      const seen: Record<string, number> = {};
      for (let seed = 1; seed <= 25; seed++) {
        const r = simulateFull({
          players,
          minutes,
          seed,
          skill: 0.4,
          sleepy: seed % 2 ? 0.1 : 0,
          refresh: seed % 5 === 0,
          onStep: (s) => {
            for (const id of s.playerIds) expect(s.economy.wallets[id]).toBeGreaterThanOrEqual(0);
            const c = s.choice;
            // The closed card's name is on no screen before its rules.
            if (c?.mystery && !c.rules && s.phase === 'choosing') {
              const pub = toPublicEvening(s, T0).choice!;
              expect(pub.options.map((o) => o.id)).not.toContain(c.mystery);
              expect([pub.picked, ...Object.values(pub.votes)]).not.toContain(c.mystery);
            }
          },
        });
        const full = r.final.full!;
        for (const [k, v] of Object.entries(r.seen)) seen[k] = (seen[k] ?? 0) + v;
        // The evening is as long as it was asked to be, give or take the last game.
        expect(r.minutes).toBeGreaterThan(minutes * 0.6);
        expect(r.minutes).toBeLessThan(minutes + 25);
        // One duel for each player, besides the king duel.
        const inDuels = full.duels.filter((d) => d.kind !== 'king').flatMap((d) => [d.a, d.b]);
        expect(new Set(inDuels).size).toBe(inDuels.length);
        expect(full.duels.filter((d) => d.kind === 'king').length).toBeLessThanOrEqual(1);
        for (const d of full.duels.filter((x) => x.kind !== 'king'))
          expect(d.paid).toBeLessThanOrEqual(DUEL_MAX * DUEL_BLIND_FACTOR);
        expect(full.king).toBeTruthy();
        const top = Math.max(...r.final.playerIds.map((id) => r.final.economy.wallets[id]));
        expect(r.final.economy.wallets[full.king!]).toBe(top);
        expect(new Set(full.jokers).size).toBe(full.jokers.length);
        expect(() => toPublicEvening(r.final, T0)).not.toThrow();
      }
      expect(seen.king).toBeGreaterThan(20);
      expect(seen.halftime).toBeGreaterThan(20);
      if (minutes >= 120) {
        expect(seen.leader).toBeGreaterThan(5);
        expect(seen.mystery).toBeGreaterThan(0);
      }
    });
});

describe('duels', () => {
  it('are for 20% of the gap within the limits, and the loser pays what they have', () => {
    let checked = 0;
    for (let seed = 1; seed <= 60; seed++)
      simulateFull({
        players: 6,
        minutes: 120,
        seed,
        skill: 0.6,
        onStep: (s, before) => {
          const d = s.full?.duel;
          if (d?.step !== 'done' || before.full?.duel?.step === 'done') return;
          const was = before.economy.wallets;
          const loser = d.winner === d.a ? d.b! : d.a;
          expect(d.paid).toBe(d.winner ? Math.min(d.amount, was[loser]) : 0);
          if (d.kind === 'king') expect(d.amount).toBeGreaterThan(0);
          else {
            const f = d.kind === 'blind' ? DUEL_BLIND_FACTOR : 1;
            expect(d.amount).toBeGreaterThanOrEqual(DUEL_MIN * f);
            expect(d.amount).toBeLessThanOrEqual(DUEL_MAX * f);
          }
          checked++;
        },
      });
    expect(checked).toBeGreaterThan(60);
  });

  it('never in the first two games, and not twice in a row', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let last = -1;
      simulateFull({
        players: 6,
        minutes: 180,
        seed,
        onStep: (s, before) => {
          const d = s.full?.duel;
          if (!d || before.full?.duel || d.kind === 'king') return;
          const games = s.full!.played.length;
          expect(games).toBeGreaterThanOrEqual(2);
          expect(games).toBeGreaterThan(last + 1);
          last = games;
        },
      });
    }
  });

  it('the king duel is on 20% of first place, and an upset is possible only from close', () => {
    let kings = 0;
    for (let seed = 1; seed <= 60; seed++)
      simulateFull({
        players: 5,
        minutes: 60,
        seed,
        onStep: (s, before) => {
          const d = s.full?.duel;
          if (d?.kind !== 'king' || before.full?.duel?.kind === 'king') return;
          kings++;
          const w = s.economy.wallets;
          expect(w[d.a]).toBeGreaterThanOrEqual(w[d.b!]);
          expect(d.amount).toBe(Math.round(w[d.a] * KING_SHARE));
          expect(d.upset).toBe(w[d.a] - w[d.b!] < 2 * d.amount);
        },
      });
    expect(kings).toBe(60);
  });
});

/** Goes on with the evening until `want`, everyone voting for the first card. */
function until(s: EveningState, want: (s: EveningState) => boolean, seed = 5): EveningState {
  const rng = seeded(seed);
  let now = T0;
  for (let i = 0; i < 40 && !want(s); i++) {
    now += 1000;
    if (s.phaseEndsAt) now = Math.max(now, s.phaseEndsAt);
    s = tick(s, now, { rng, isConnected: on });
  }
  return s;
}

describe('who did not vote', () => {
  const votes = (s: EveningState, who: string[]) =>
    who.reduce((x, id) => voteGame(x, id, x.choice!.options[0], T0 + 1000, seeded(2), on), s);

  it('sits the game out, and is back with "אני כאן"', () => {
    let s = begin(4);
    expect(s.choice!.options).toHaveLength(3);
    s = votes(s, ['a']);
    // One vote is not enough to start without the others.
    expect(hostAdvance(s, T0 + 2000, seeded(1), on)).toBe(s);
    s = hostAdvance(votes(s, ['b', 'c', 'd']), T0 + 2000, seeded(1), on);
    expect(s.choice!.picked).toBeTruthy();
    expect(s.full!.asleep).toEqual(['e']);
    s = until(s, (x) => !!x.choice?.rules);
    s = fullAction(refresh(s), 'e', { type: 'here' }, T0 + 9000, seeded(1));
    expect(s.full!.asleep).toEqual([]);
  });

  it('a phone that is not connected does not hold the vote', () => {
    const online = (id: string) => id !== 'e';
    let s = begin(4);
    for (const id of ['a', 'b', 'c', 'd'])
      s = voteGame(s, id, s.choice!.options[1], T0 + 1000, seeded(2), online);
    expect(s.choice!.picked).toBe(s.choice!.options[1]);
    expect(s.full!.asleep).toEqual(['e']);
  });
});

describe('the break', () => {
  it('stops the clock of the evening', () => {
    const s = begin(3, 60);
    const stopped = hostPause(s, T0 + 60_000);
    expect(tick(stopped, T0 + 10_000_000, { rng: seeded(1), isConnected: on })).toBe(stopped);
    const back = hostResume(refresh(stopped), T0 + 60_000 + 1_800_000);
    expect(back.full!.endsAt).toBe(s.full!.endsAt + 1_800_000);
    expect(back.full!.halfAt).toBe(s.full!.halfAt + 1_800_000);
  });
});
