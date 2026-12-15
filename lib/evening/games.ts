import { GameKind } from '@/lib/economy';
import { Rng, shuffle } from '@/lib/random';

export type GameId = 'dummy' | 'coin_flip' | 'trivia' | 'crash' | 'impostor' | 'poker' | 'mafia';

export interface GameDefinition {
  id: GameId;
  name: string;
  emoji: string;
  kind: GameKind;
  /** Playable in the current build. */
  available: boolean;
}

export const GAME_CATALOG: Readonly<Record<GameId, GameDefinition>> = {
  dummy: { id: 'dummy', name: 'משחק דמה', emoji: '🎲', kind: 'ranked', available: false },
  coin_flip: { id: 'coin_flip', name: 'הטלת מטבע', emoji: '🪙', kind: 'ranked', available: true },
  trivia: { id: 'trivia', name: 'טריוויה', emoji: '🧠', kind: 'ranked', available: false },
  impostor: { id: 'impostor', name: 'אימפוסטר', emoji: '🕵️', kind: 'ranked', available: false },
  mafia: { id: 'mafia', name: 'מאפיה', emoji: '🔪', kind: 'ranked', available: false },
  crash: { id: 'crash', name: 'קראש', emoji: '🚀', kind: 'pure', available: false },
  poker: { id: 'poker', name: 'פוקר', emoji: '🃏', kind: 'pure', available: false },
};

/**
 * Games the evening can offer right now. Pure gambling games are excluded until
 * their buy-in flow is wired into the evening (stages 3–4).
 */
export function getPlayableGames(catalog = GAME_CATALOG): GameId[] {
  return Object.values(catalog)
    .filter((g) => g.available && g.kind === 'ranked')
    .map((g) => g.id);
}

/** Up to 3 random options for the next game. */
export function pickGameOptions(rng: Rng, playable: GameId[] = getPlayableGames()): GameId[] {
  return shuffle(playable, rng).slice(0, 3);
}

/**
 * Dummy game: a random ranking with occasional ties. Used to run a whole
 * evening end to end before real games exist.
 */
export function generateDummyRanking(playerIds: ReadonlyArray<string>, rng: Rng): string[][] {
  const groups: string[][] = [];
  for (const id of shuffle(playerIds, rng)) {
    if (groups.length > 0 && rng() < 0.25) groups[groups.length - 1].push(id);
    else groups.push([id]);
  }
  return groups;
}
