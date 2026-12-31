/** גבוה או נמוך: seven cards on a panel, one open; is the next one higher or lower? */
export type HiloStage =
  /** Everyone chooses how many chips to bring in, once. */
  | 'buyin'
  /** The cards come down and the first one opens. */
  | 'deal'
  | 'guess'
  /** The guesses are on the TV, the card still waits. */
  | 'lock'
  | 'reveal'
  | 'over';

export type HiloDir = 'up' | 'down';

/** Why somebody only watches now; their chips are safe until the end. */
export type HiloOut = 'strikes' | 'broke' | 'cap';

export interface HiloGuess {
  dir: HiloDir;
  /** 0 = only a guess: nothing to win, but still a strike when wrong. */
  bet: number;
}

export interface HiloResult {
  /** Null = no guess in time: a strike. */
  dir: HiloDir | null;
  bet: number;
  right: boolean;
  /** What it did to their chips. */
  delta: number;
}

export interface HiloSeat {
  buyIn: number;
  chips: number;
  strikes: number;
  out: HiloOut | null;
}

export interface PublicHiloState {
  stage: HiloStage;
  /** The host's clock when this was sent. */
  now: number;
  stageStartedAt: number;
  stageEndsAt: number;
  /** All seven places; a closed card is null, so the phones cannot know it either. */
  cards: Array<string | null>;
  /** How many are open. The card being guessed is `cards[open]`. */
  open: number;
  strikes: number;
  /** Players with chips when the game began. */
  eligible: string[];
  skipped: string[];
  /** Who is in, with their chips. */
  seats: Record<string, HiloSeat>;
  /** Who already guessed (what they guessed only from `lock` on). */
  ready: string[];
  guesses: Record<string, HiloGuess> | null;
  /** In the reveal: how the last card ended. */
  results: Record<string, HiloResult> | null;
  lastCard: boolean;
  stopAfterRound?: boolean;
}

export interface PrivateHiloState {
  stage: HiloStage;
  open: number;
  min: number;
  max: number;
  guess: HiloGuess | null;
  /** The most their chips may grow to in this game. */
  cap: number | null;
}
