import { GameKind } from '@/lib/economy';
import { Rng, shuffle } from '@/lib/random';

export type GameId =
  'dummy' | 'dummy_pure' | 'coin_flip' | 'trivia' | 'crash' | 'impostor' | 'poker' | 'mafia';

export interface GameDefinition {
  id: GameId;
  name: string;
  emoji: string;
  kind: GameKind;
  /** Playable in the current build. */
  available: boolean;
  /** Fewest players with chips needed to start it (pure games) or players at all (ranked). */
  minPlayers: number;
  /** One line for the choice cards. */
  blurb: string;
}

export const GAME_CATALOG: Readonly<Record<GameId, GameDefinition>> = {
  dummy: {
    id: 'dummy',
    name: 'משחק דמה',
    emoji: '🎲',
    kind: 'ranked',
    available: false,
    minPlayers: 1,
    blurb: 'דירוג אקראי',
  },
  dummy_pure: {
    id: 'dummy_pure',
    name: 'שולחן דמה',
    emoji: '🎰',
    kind: 'pure',
    available: false,
    minPlayers: 2,
    blurb: 'הצ׳יפים מתערבבים באקראי',
  },
  coin_flip: {
    id: 'coin_flip',
    name: 'הטלת מטבע',
    emoji: '🪙',
    kind: 'ranked',
    available: true,
    minPlayers: 1,
    blurb: '3 הטלות, נחשו עץ או פלי',
  },
  poker: {
    id: 'poker',
    name: 'פוקר',
    emoji: '🃏',
    kind: 'pure',
    available: false,
    minPlayers: 2,
    blurb: 'טקסס הולדם, 10 ידיים',
  },
  trivia: {
    id: 'trivia',
    name: 'טריוויה',
    emoji: '🧠',
    kind: 'ranked',
    available: false,
    minPlayers: 1,
    blurb: '',
  },
  impostor: {
    id: 'impostor',
    name: 'אימפוסטר',
    emoji: '🕵️',
    kind: 'ranked',
    available: false,
    minPlayers: 3,
    blurb: '',
  },
  mafia: {
    id: 'mafia',
    name: 'מאפיה',
    emoji: '🔪',
    kind: 'ranked',
    available: false,
    minPlayers: 5,
    blurb: '',
  },
  crash: {
    id: 'crash',
    name: 'קראש',
    emoji: '🚀',
    kind: 'pure',
    available: false,
    minPlayers: 2,
    blurb: '',
  },
};

/** Every game the build offers (ranked and pure), in catalog order. */
export function getPlayableGames(catalog = GAME_CATALOG): GameId[] {
  return Object.values(catalog)
    .filter((g) => g.available)
    .map((g) => g.id);
}

/** Why a game cannot be picked right now, or null when it can. */
export function unavailableReason(
  gameId: GameId,
  ctx: {
    /** Players in the evening. */
    players: number;
    /** Players with chips in their wallet. */
    withChips: number;
    /** The game played last, when repeats are blocked. */
    blockedRepeat: GameId | null;
  },
): string | null {
  const g = GAME_CATALOG[gameId];
  if (gameId === ctx.blockedRepeat) return 'שוחק עכשיו';
  if (g.kind === 'pure' && ctx.withChips < g.minPlayers)
    return `צריך לפחות ${g.minPlayers} שחקנים עם צ׳יפים`;
  if (g.kind === 'ranked' && ctx.players < g.minPlayers) return `צריך לפחות ${g.minPlayers} שחקנים`;
  return null;
}

/** A random pick among `options` (the wheel). */
export function wheelPick<T>(rng: Rng, options: ReadonlyArray<T>): T {
  return shuffle(options, rng)[0];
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
