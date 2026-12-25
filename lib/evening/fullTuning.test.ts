import { describe, expect, it } from 'vitest';
import { places } from './titles';
import { simulateFull } from './fullSim';

/**
 * Stage 20: what thousands of evenings look like. The usual run is small; the full report:
 *   FULL_REPORT=10000 npx vitest run lib/evening/fullTuning
 * FULL_FROM moves the first seed, so parts can run side by side.
 */
const RUNS = Number(process.env.FULL_REPORT ?? 160);
const FROM = Number(process.env.FULL_FROM ?? 0);

describe('many full evenings', () => {
  it('end close enough, with upsets that are rare but real', () => {
    const sum: Record<string, number> = {};
    const add = (k: string, v: number) => (sum[k] = (sum[k] ?? 0) + v);
    for (let i = 0; i < RUNS; i++) {
      const players = 4 + (i % 7);
      const minutes = [60, 120, 180][i % 3];
      const r = simulateFull({ players, minutes, seed: FROM + i + 1, skill: 0.4, sleepy: 0.02 });
      const full = r.final.full!;
      const w = r.final.economy.wallets;
      const order = [...r.final.playerIds].sort((a, b) => w[b] - w[a]);
      const total = order.reduce((n, id) => n + w[id], 0);
      add('games', full.played.length);
      add('minutes', r.minutes / minutes);
      add('first / median', w[order[0]] / Math.max(1, w[order[Math.floor(players / 2)]]));
      add("first's share × players", (w[order[0]] / total) * players);
      add('last / median', w[order[players - 1]] / Math.max(1, w[order[Math.floor(players / 2)]]));
      add('broke at the end', order.filter((id) => w[id] === 0).length / players);
      add('duels', full.duels.filter((d) => d.kind !== 'king').length);
      for (const d of full.duels.filter((x) => x.kind !== 'king' && x.winner)) {
        add('duel n', 1);
        add('duel upset', Number(d.upset));
      }
      const king = full.duels.find((d) => d.kind === 'king');
      if (king?.winner) {
        add('king n', 1);
        add('king upset', Number(king.winner === king.b));
        add('king changed the crown', Number(full.king === king.b));
      }
      const half = full.history[Math.floor(full.history.length / 2)];
      const p = places(half.wallets, r.final.playerIds);
      add('crown from the lower half at halftime', Number(p[full.king!] > players / 2));
      for (const k of ['mystery', 'leader', 'power', 'veto', 'double', 'joker', 'again'])
        add(k, r.seen[k] ?? 0);
    }
    const avg = (k: string, n = RUNS) => (sum[k] ?? 0) / n;
    if (process.env.FULL_REPORT) {
      const lines = Object.keys(sum)
        .filter((k) => !k.endsWith(' n'))
        .map((k) => {
          const n =
            k === 'duel upset' ? sum['duel n'] : k.startsWith('king') ? sum['king n'] : RUNS;
          return `${k.padEnd(40)} ${avg(k, n).toFixed(3)}`;
        });
      // eslint-disable-next-line no-console
      console.log(`${RUNS} evenings from seed ${FROM + 1}\n${lines.join('\n')}`);
    }
    // The clock is kept, the table stays alive, and the crown is not decided at halftime.
    expect(avg('minutes')).toBeGreaterThan(0.8);
    expect(avg('minutes')).toBeLessThan(1.1);
    expect(avg('first / median')).toBeLessThan(3);
    expect(avg('broke at the end')).toBeLessThan(0.1);
    const crown = avg('king changed the crown', sum['king n']);
    expect(crown).toBeGreaterThan(0.1);
    expect(crown).toBeLessThan(0.5);
    expect(avg('crown from the lower half at halftime')).toBeGreaterThan(0.05);
  }, 600_000);
});
