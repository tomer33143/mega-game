import { GAME_CATALOG, type GameId } from '@/lib/evening/games';
import type { CategoryId } from '@/lib/evening/categories';
import type { WorldId } from './paint';

/** Where each category lives. */
export const CATEGORY_WORLD: Record<CategoryId, WorldId> = {
  casino: 'casino',
  trivia: 'studio',
  board: 'tavern',
  cards: 'salon',
  mini: 'arcade',
  detective: 'noir',
};

/** Games that play somewhere else than their category. */
const GAME_WORLD: Partial<Record<GameId, WorldId>> = {
  grab: 'playroom',
  clue: 'noir',
  triples: 'arcade',
  cheat: 'tavern',
  // Bright and quiet behind the scale; dark behind the colours.
  wavelength: 'studio',
  colour_cue: 'city',
  sketch: 'studio',
  cups: 'salon',
  most_me: 'studio',
};

/** The world of a game; null (lobby, podium…) is the city at night. */
export function worldOf(gameId: string | null | undefined): WorldId {
  if (!gameId) return 'city';
  const own = GAME_WORLD[gameId as GameId];
  if (own) return own;
  const category = GAME_CATALOG[gameId as GameId]?.category;
  return category ? CATEGORY_WORLD[category] : 'city';
}

/** The world on screen now: the game being played or just picked, else the city. */
export function worldOfEvening(
  e: {
    phase: string;
    currentGame?: string | { id: string } | null;
    choice?: { picked?: string | null } | null;
  } | null,
): WorldId {
  if (!e) return 'city';
  const game = typeof e.currentGame === 'string' ? e.currentGame : e.currentGame?.id;
  if (['betting', 'buyin', 'reveal', 'playing'].includes(e.phase)) return worldOf(game);
  return worldOf(e.phase === 'choosing' ? e.choice?.picked : null);
}
