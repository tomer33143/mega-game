/**
 * Stage 17, "זיכרון": what the TV and the phones see.
 *
 * `world` is for the TV alone: it is dropped from the broadcast (`liteMiniView`), so no
 * phone ever gets a symbol, not even of an open card. The phones get the cursor, which
 * cells are empty and which are open.
 */
export interface PublicMemoryState {
  stage: 'setup' | 'intro' | 'turn' | 'show' | 'over';
  stageEndsAt: number | null;
  size: number;
  /** The centre of an odd board: an ornament, not a card. */
  hole: number | null;
  playerIds: string[];
  turn: string | null;
  turnEndsAt: number | null;
  /** Time ran out: the cards are being picked at random. */
  auto: boolean;
  /** Cell of the player in turn. */
  cursor: number;
  /** Cells open now, in order. */
  open: number[];
  /** Who took the card of each cell (null: still there). */
  owners: Array<string | null>;
  pairs: Record<string, number>;
  /** Pairs in a row this turn. */
  streak: number;
  /** Cards opened so far in the game (a new number is a new moment). */
  step: number;
  /** How the second card ended (stage `show`). */
  last: { cells: [number, number]; match: boolean; by: string } | null;
  totalPairs: number;
  stopAfterRound: boolean;
  now: number;
  world?: MemoryTvWorld;
}

export interface MemoryTvWorld {
  /** Symbol ids of the open cards (and of the pair just taken). */
  faces: Record<number, string>;
  /** Every card opened so far, in order: what anyone in the room could remember. */
  log: Array<{ cell: number; symbol: string; turn: number }>;
  turnNo: number;
  /** Steps of the cursor since the last card was picked. */
  moved: number;
}
