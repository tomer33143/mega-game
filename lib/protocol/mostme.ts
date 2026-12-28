/**
 * הכי אני: the question is about one player; the others write what fits them best, and that
 * player picks. Who wrote what never leaves the TV before the pick.
 */
export type MostMeStageName = 'setup' | 'write' | 'show' | 'pick' | 'reveal' | 'skip' | 'over';

export interface PublicMostMeOption {
  /** The number on the TV and on the phone. */
  n: number;
  text: string;
  /** Who wrote it (two who wrote the same share it); only once the names are out. */
  by: string[] | null;
}

export interface PublicMostMeState {
  stage: MostMeStageName;
  now: number;
  endsAt: number | null;
  playerIds: string[];
  /** Who still gets a question, in order (everyone, once per round). */
  order: string[];
  rounds: number;
  roundOptions: number[];
  round: number;
  turn: number;
  totalTurns: number;
  /** Who the question is about. */
  subject: string;
  /** With `{name}` where the subject's name goes, and maybe `{other}`. */
  question: string | null;
  other: string | null;
  /** Who already sent an answer (never what). */
  answered: string[];
  /** The answers on the TV so far, one after the other. */
  options: PublicMostMeOption[];
  optionCount: number;
  /** The number that was picked. */
  picked: number | null;
  scores: Record<string, number>;
  stopAfterRound: boolean;
}

export interface PrivateMostMeState {
  myAnswer: string | null;
}
