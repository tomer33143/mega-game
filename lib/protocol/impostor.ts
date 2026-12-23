/** Stage 13, the detective games: what the TV and the phones see. No secrets in the public views. */

export type DetectiveSide = 'citizens' | 'impostors';

/** Up to 5 rounds in one game, and how many each player won so far. */
export interface PublicMatch {
  no: number;
  of: number;
  wins: Record<string, number>;
}

/** A vote in progress: who already voted, never for whom. */
export interface PublicVote {
  candidates: string[];
  voters: string[];
  voted: string[];
  runoff: boolean;
}

/** Closed ballots (voter → candidate), shown at the reveal. */
export type Ballots = Record<string, string>;

export interface PublicImpostorState {
  stage: 'setup' | 'dealing' | 'turn' | 'voting' | 'runoff' | 'reveal' | 'skip' | 'over';
  now: number;
  match: PublicMatch;
  playerIds: string[];
  /** How many impostors may be picked (setup). */
  options: number[];
  /** How many were dealt; null before the host picked. */
  total: number | null;
  /** How many are left: only once a vote threw one out, else null. */
  left: number | null;
  /** The cards landed on the phones (after the countdown). */
  dealt: boolean;
  /** How many already looked at their card. */
  seenCount: number;
  round: number;
  order: string[];
  /** Whose turn in `order`; order.length once the round is done. */
  index: number;
  /** The timer of the turn starts here (after the last word was shown). */
  turnAt: number;
  /** End of the turn, or of the stage; null when nothing is timed. */
  endsAt: number | null;
  /** Words per player per round; null = said nothing, a missing entry = not yet. */
  said: Record<string, Array<string | null>>;
  out: string[];
  vote: PublicVote | null;
  reveal: {
    ballots: Ballots;
    out: string | null;
    /** 0 the votes, 1 who is out, 2 the card turned over. */
    step: number;
    /** Only at step 2. */
    wasImpostor: boolean | null;
    /** The word on a citizen's card, only at step 2. */
    word: string | null;
  } | null;
  /** Two skipped votes in a row: the TV offers to end in a draw. */
  drawOffer: boolean;
  /** Everything, once the game is over. */
  result: {
    winner: DetectiveSide | null;
    impostors: string[];
    word: string;
    hint: string;
    topic: string;
  } | null;
  stopAfterRound: boolean;
}

/** Only this player's own card. */
export interface PrivateImpostorState {
  /** null until the cards land. */
  card: { role: 'citizen'; word: string } | { role: 'impostor'; hint: string } | null;
  myVote: string | null;
}

export type QuestionAnswerKind = 'number' | 'text' | 'person' | 'scale';

export interface PublicQuestionsState {
  stage: 'setup' | 'countdown' | 'answering' | 'talk' | 'voting' | 'runoff' | 'reveal' | 'over';
  now: number;
  match: PublicMatch;
  playerIds: string[];
  answerKind: QuestionAnswerKind;
  /** Who already answered (never what). */
  answered: string[];
  /** Everyone's question (all but one had it): on the screen from the `talk` stage on. */
  main: string | null;
  /** Every answer at once, from the `talk` stage to the end. `person` answers are ids. */
  answers: Record<string, string | null> | null;
  endsAt: number | null;
  vote: PublicVote | null;
  reveal: {
    ballots: Ballots;
    /** null: tied twice, no one is out. */
    out: string | null;
    /** 0 the votes, 1 who is out, 2 the other question and whose it was. */
    step: number;
    other: string | null;
    impostor: string | null;
  } | null;
  winner: DetectiveSide | null;
  stopAfterRound: boolean;
}

/** The same shape for everyone: nothing here says who got the other question. */
export interface PrivateQuestionsState {
  /** null until the countdown ends. */
  question: string | null;
  answerKind: QuestionAnswerKind;
  myAnswer: string | null;
  myVote: string | null;
}
