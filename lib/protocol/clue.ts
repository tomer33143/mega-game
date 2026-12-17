/** Stage 5, "מבצע רמז" (team word game): what the TV and the phones see. */

export type ClueTeam = 'red' | 'blue';
export type ClueCell = ClueTeam | 'neutral' | 'bomb';

export interface PublicClueTurn {
  team: ClueTeam;
  word: string;
  /** 0 or -1 = no limit (∞). */
  count: number;
  by: string;
  picks: number[];
}

export interface PublicClueState {
  stage: 'teams' | 'clue' | 'guess' | 'board' | 'over';
  words: string[];
  /** Colour of each uncovered card (every card once the game is over), else null. */
  revealed: Array<ClueCell | null>;
  /** Who uncovered each card. */
  revealedBy: Array<ClueTeam | 'board' | null>;
  teams: Record<string, ClueTeam>;
  captains: Record<ClueTeam, string | null>;
  starting: ClueTeam;
  turn: ClueTeam;
  /** One team playing against the board. */
  solo: ClueTeam | null;
  clue: PublicClueTurn | null;
  history: PublicClueTurn[];
  guessesLeft: number | null;
  /** Words each team still has to find. */
  left: Record<ClueTeam, number>;
  vote: {
    target: number | 'end';
    by: string;
    yes: string[];
    no: string[];
    remainingMs: number;
  } | null;
  /** While teams form: why the game cannot start yet (null = ready). */
  teamsProblem: string | null;
  winner: ClueTeam | null;
  winReason: 'words' | 'bomb' | 'board' | 'stopped' | null;
  bombAt: number | null;
  /** Stage 6.5: the commander role moved to an awake agent (the TV says so). */
  captainSwap: { team: ClueTeam; from: string; to: string; at: number } | null;
  stopAfterRound: boolean;
  remainingMs: number | null;
}

export interface PrivateClueState {
  team: ClueTeam | null;
  captain: boolean;
  /** The secret key, only for a commander. */
  key: ClueCell[] | null;
  myVote: boolean | null;
}
