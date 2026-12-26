/**
 * Stage 6, "שלישייה": a race to spot triples among the cards on the table. A card is
 * a number 0–80; its four features come from `triplesCard` (lib/games/triples).
 */

export interface TriplesClaim {
  by: string;
  cards: number[];
  at: number;
  /** The cards that came in for them (same slots), empty when the board shrank. */
  added: number[];
}

export interface PublicTriplesState {
  /** setup: the TV chooses how long to play. */
  stage: 'setup' | 'intro' | 'play' | 'over';
  stageEndsAt: number | null;
  /** The cards on the table, by slot (12, or 15/18 when no triple was there). */
  board: number[];
  /** Goes up on every change of the board: a claim carries the version it saw. */
  boardVersion: number;
  deckLeft: number;
  /** Points (sets minus penalties) and sets taken, per player. */
  scores: Record<string, number>;
  sets: Record<string, number>;
  wrong: Record<string, number>;
  /** Players locked after a wrong triple, until (host clock). */
  lockedUntil: Record<string, number>;
  /** The latest set taken (for the flight to the winner on the TV). */
  last: TriplesClaim | null;
  /** The latest wrong claim (a red flash on the TV). */
  lastWrong: { by: string; cards: number[]; at: number } | null;
  /** "No triple! adding 3 cards" moment. */
  extra: { at: number; count: number } | null;
  totalSets: number;
  target: number;
  /** The whole deck: until no triple is left (no target). */
  all: boolean;
  endsAt: number;
  now: number;
  playerIds: string[];
}

/** What only this player sees: how their last claim went. */
export interface PrivateTriplesState {
  lockedUntil: number | null;
  /** 'taken': someone was faster (by); 'wrong': not a triple; 'ok': a set. */
  feedback: { kind: 'ok' | 'wrong' | 'taken'; by?: string; at: number } | null;
}
