import type { Ballots, PublicVote } from './impostor';

/** Stage 19, "עיירה": what the TV and the phones see. */

/** The ways to go in the morning; no two mornings of a game are alike. */
export const TOWN_SCENES = [
  'piano',
  'aliens',
  'vacuum',
  'ice',
  'trapdoor',
  'balloons',
  'storm',
  'book',
] as const;
export type TownScene = (typeof TOWN_SCENES)[number];

export type TownRole = 'killer' | 'cop' | 'citizen';
export type TownSide = 'town' | 'killers';

/** One night and the day after it, for the summary at the end. */
export interface TownDay {
  night: number;
  /** Whom the killers agreed on, and whom the cop guarded. */
  target: string | null;
  guarded: string | null;
  saved: boolean;
  /** Who was voted out, and who left because their phone was gone. */
  out: string | null;
  gone: string[];
}

export interface PublicTownState {
  stage:
    'setup' | 'dealing' | 'night' | 'morning' | 'talk' | 'voting' | 'runoff' | 'reveal' | 'over';
  now: number;
  stageAt: number;
  endsAt: number | null;
  playerIds: string[];
  /** How many killers may be picked, and how many there are (null before the deal). */
  options: number[];
  total: number | null;
  dealt: boolean;
  seenCount: number;
  night: number;
  /** Dead and voted out; a morning's victim only once the scene has shown it. */
  out: string[];
  /** During the morning only. A quiet night has no victim; `saved` is null until it shows. */
  morning: { victim: string | null; saved: boolean | null; scene: TownScene } | null;
  vote: PublicVote | null;
  reveal: {
    ballots: Ballots;
    step: number;
    out: string | null;
    /** Only once the card turned. */
    wasKiller: boolean | null;
    /** The tied ones, who are voted on again (or, after the second tie, stay). */
    tied: string[];
    again: boolean;
  } | null;
  /** Someone whose phone was gone too long and left the town. */
  gone: { id: string; wasKiller: boolean; at: number } | null;
  result: {
    winner: TownSide | null;
    killers: string[];
    cop: string;
    days: TownDay[];
  } | null;
  stopAfterRound: boolean;
}

/** Everyone alive has the same screen at night; only the words on it differ. */
export interface PrivateTownState {
  card: { role: TownRole; partners: string[] } | null;
  night: {
    /** What this phone picked, or suggested (null: nothing yet). */
    pick: string | null;
    /** Two killers: whose turn it is to suggest, and what waits for my answer. */
    suggester: string | null;
    suggestion: string | null;
    /** Nothing is left to do tonight. */
    done: boolean;
    /** The cop may not guard the same person two nights in a row. */
    notAgain: string | null;
  } | null;
  myVote: string | null;
}

/** The night's messages look the same whoever sends them. */
export type TownAction =
  | { type: 'seen' }
  | { type: 'pick'; night: number; target: string }
  | { type: 'answer'; night: number; target: string; yes: boolean }
  | { type: 'vote'; target: string };
