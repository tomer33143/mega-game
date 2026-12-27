/**
 * Stage 6, "חטוף!": everyone flips cards in turn, and when two face-up cards show
 * the same symbol the two players race to grab the statue in the middle. A card is a
 * number 0–79; `grabCard` (lib/games/grab) says what is on it.
 */

/** The statue on the table: drawn by the host for each game, half and half. */
export type GrabPet = 'cat' | 'dog';

export type GrabKind = 'duel' | 'free' | 'wrong';

export interface PublicGrabMoment {
  by: string;
  at: number;
  kind: GrabKind;
  /** Players whose face-up card matched the grabber's (duel), for the line on the TV. */
  matched: string[];
  /** Who collected cards, and how many. */
  collected: Record<string, number>;
  /** Cards that went under the statue (free grab). */
  toMiddle: number;
  /** Stage 6.5: what matched (for "X was first on the triangles"). */
  rule?: 'symbol' | 'color';
  /** The matching face-up card (duel), before it was taken away. */
  card?: number | null;
}

export interface PublicGrabSeat {
  id: string;
  hand: number;
  pile: number;
  /** The face-up card on top of the pile, or null. */
  top: number | null;
}

export interface PublicGrabState {
  pet: GrabPet;
  stage: 'intro' | 'play' | 'grab' | 'over';
  stageEndsAt: number | null;
  seats: PublicGrabSeat[];
  middle: number;
  turn: string | null;
  turnEndsAt: number | null;
  /** 'color': a "צבע!" card is face up on a pile, cards match by colour. */
  mode: 'symbol' | 'color';
  /** Players whose phone is asleep: skipped, their cards stay as they are (stage 6.5). */
  asleep: string[];
  /** A "חטוף!" card is out: anyone may grab. Until (host clock). */
  freeUntil: number | null;
  /** A "שלוף!" card: everyone draws at once, at this time. */
  outAt: number | null;
  lastDraw: { by: string; card: number; at: number } | null;
  grab: PublicGrabMoment | null;
  draws: number;
  winner: string | null;
  endsAt: number;
  now: number;
}

export interface PrivateGrabState {
  hand: number;
  myTurn: boolean;
}
