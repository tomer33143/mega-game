/** כרטיסי גירוד: a shop on the TV, the card itself on the phone. */
export type ScratchCardId = 'fruit' | 'dice' | 'island' | 'climb' | 'lucky' | 'palace';

/** What is under one patch of foil. */
export interface ScratchTile {
  k:
    | 'fruit'
    /** A die: even tiles are the player's, odd ones the house's. */
    | 'die'
    | 'sand'
    | 'coins'
    | 'chest'
    | 'compass'
    | 'ledge'
    | 'slide'
    /** One of the card's lucky numbers. */
    | 'lucky'
    | 'number'
    | 'mult'
    | 'empty'
    | 'gem';
  /** The number shown: a face, an amount, a multiplier, a lucky number. */
  v: number;
  /** `number`: the chips under it. */
  chips?: number;
}

/** A card on somebody's own phone. */
export interface PrivateScratchTicket {
  no: number;
  card: ScratchCardId;
  /** Null: not known yet (cards where one chooses where to scratch). */
  tiles: Array<ScratchTile | null>;
  /** Printed on the card, in the open (the chips of each duel). */
  print: number[];
  picked: number[];
  opened: number[];
  /** Once it is all scratched. */
  prize: number | null;
}

export interface PrivateScratchState {
  ticket: PrivateScratchTicket | null;
}

export interface PublicScratchPlayer {
  id: string;
  /** The card their arrows stand on (0–5). */
  at: number;
  done: boolean;
  ticket: {
    no: number;
    card: ScratchCardId;
    /** Only what was scratched. */
    tiles: Array<ScratchTile | null>;
    prize: number | null;
  } | null;
  cards: number;
  spent: number;
  won: number;
}

export interface PublicScratchWin {
  no: number;
  id: string;
  card: ScratchCardId;
  price: number;
  prize: number;
  at: number;
}

export interface PublicScratchState {
  stage: 'open' | 'closing';
  now: number;
  /** Closes by itself when nobody touches anything until then. */
  closesAt: number;
  players: PublicScratchPlayer[];
  /** The last cards that were scratched to the end, the newest last. */
  wins: PublicScratchWin[];
}
