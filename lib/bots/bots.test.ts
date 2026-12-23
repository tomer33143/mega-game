import { describe, expect, it } from 'vitest';
import { GAME_CATALOG, peopleOnly, type GameId } from '@/lib/evening/games';
import { getBotModule, getGameEntry, getGameModule } from '@/lib/games/registry';
import { driveBotsOnly } from './drive';
import { hostPickGame, hostStartGame, startEvening, createEvening } from '@/lib/evening/evening';
import { seededRng } from '@/lib/random';

const PLAYABLE = (Object.keys(GAME_CATALOG) as GameId[]).filter(
  (id) => GAME_CATALOG[id].available && getGameModule(id),
);

describe('every game has a bot, or says why not', () => {
  it.each(PLAYABLE)('%s', (id) => {
    const reason = getGameEntry(id)!.noBot;
    expect(!!getBotModule(id)).toBe(!reason);
    // The catalog says the same thing as the registry: a game with no bot never seats one.
    if (reason) expect(peopleOnly(id)).toBe(true);
    // Social deduction is closed while a bot is in the room; elsewhere the bots just watch.
    expect(GAME_CATALOG[id].botsSupported === false).toBe(reason === 'social_deduction');
  });
});

describe('bots only, from start to a legal end', () => {
  const cases: Array<[GameId, number]> = [];
  // Black Queen needs people talking (stage 10): no bots at that table.
  for (const id of PLAYABLE.filter((g) => !GAME_CATALOG[g].noBots && getBotModule(g))) {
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

describe('a game for people only (Black Queen)', () => {
  const ids = ['h1aaaaaaaaaa', 'h2aaaaaaaaaa', 'h3aaaaaaaaaa', 'bot_1', 'bot_2'];
  const start = () =>
    startEvening(createEvening(), ids, 0, seededRng(3), {
      chooser: 'host',
      rulesGate: true,
      waitForPlayers: true,
    });
  it('bots watch, people play', () => {
    const s = hostStartGame(hostPickGame(start(), 'queen', 1), 2, seededRng(4), () => true);
    expect(s.phase).toBe('playing');
    expect(s.gamePlayers).toEqual(ids.slice(0, 3));
  });
  it('is closed without enough people', () => {
    const s = startEvening(
      createEvening(),
      ['h1aaaaaaaaaa', 'h2aaaaaaaaaa', 'bot_1'],
      0,
      seededRng(3),
      {
        chooser: 'host',
        rulesGate: true,
        waitForPlayers: true,
      },
    );
    expect(s.choice?.disabled?.queen).toMatch(/בוטים/);
  });
});
