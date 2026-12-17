import { describe, expect, it } from 'vitest';
import { GAME_ICONS } from '@/components/games/GameIcon';
import { GAME_CATALOG, GameId } from './games';

/** Stage 7: every game has an icon of its own; no two games share one. */
describe('game icons', () => {
  const ids = Object.keys(GAME_CATALOG) as GameId[];

  it('every game in the catalog has an icon', () => {
    for (const id of ids) expect(GAME_ICONS[id], id).toBeTruthy();
  });

  it('no two games share an icon', () => {
    const keys = ids.map((id) => {
      const icon = GAME_ICONS[id];
      return 'emoji' in icon ? icon.emoji : icon.svg;
    });
    expect(new Set(keys).size).toBe(ids.length);
  });

  it('no two games share the catalog emoji (used in plain text such as logs)', () => {
    const emojis = ids.map((id) => GAME_CATALOG[id].emoji);
    expect(new Set(emojis).size).toBe(ids.length);
  });
});
