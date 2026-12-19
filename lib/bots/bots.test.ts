import { describe, expect, it } from 'vitest';
import { GAME_CATALOG, type GameId } from '@/lib/evening/games';
import { getBotModule, getGameModule } from '@/lib/games/registry';
import { driveBotsOnly } from './drive';

const PLAYABLE = (Object.keys(GAME_CATALOG) as GameId[]).filter(
  (id) => GAME_CATALOG[id].available && getGameModule(id),
);

describe('every game has a bot', () => {
  it.each(PLAYABLE)('%s', (id) => {
    expect(getBotModule(id)).toBeTruthy();
  });
});

describe('bots only, from start to a legal end', () => {
  const cases: Array<[GameId, number]> = [];
  for (const id of PLAYABLE) {
    const g = GAME_CATALOG[id];
    const mod = getGameModule(id)!;
    const min = Math.max(2, g.minPlayers);
    const max = Math.min(12, mod.maxPlayers ?? 12);
    cases.push([id, min]);
    if (max !== min) cases.push([id, max]);
  }
  it.each(cases)('%s with %i bots', (id, n) => {
    const r = driveBotsOnly(id, n, 11 + n);
    if (r.illegal.length) console.log(id, n, r.illegal.slice(0, 5));
    expect(r.stuck, `${id} stuck in ${r.final.phase} after ${r.steps} steps`).toBe(false);
    expect(r.illegal).toEqual([]);
    expect(r.moves).toBeGreaterThan(0);
  });
});
