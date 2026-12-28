/**
 * Stage 13, shared by the detective games: a secret vote of everyone at once.
 * No self vote, no abstaining; a tie goes to a runoff among the tied only.
 */
export interface Vote {
  /** Who may be voted for. */
  candidates: string[];
  /** Who votes (everyone still in the game, the tied ones too). */
  voters: string[];
  /** voter → candidate. Secret until the vote closes. */
  ballots: Record<string, string>;
  runoff: boolean;
}

export type VoteResult = { kind: 'out'; id: string } | { kind: 'tie'; ids: string[] };

export type VoteProblem = 'NOT_A_VOTER' | 'BAD_TARGET' | 'SELF_VOTE';

export function openVote(voters: string[], candidates = voters, runoff = false): Vote {
  return { candidates: [...candidates], voters: [...voters], ballots: {}, runoff };
}

export function voteProblem(vote: Vote, voter: string, target: unknown): VoteProblem | null {
  if (!vote.voters.includes(voter)) return 'NOT_A_VOTER';
  if (target === voter) return 'SELF_VOTE';
  if (typeof target !== 'string' || !vote.candidates.includes(target)) return 'BAD_TARGET';
  return null;
}

/** May be changed until the vote closes. */
export const castVote = (vote: Vote, voter: string, target: string): Vote => ({
  ...vote,
  ballots: { ...vote.ballots, [voter]: target },
});

/** A sleeping phone is not waited for. One lone vote never decides a game. */
export function voteClosed(vote: Vote, isConnected: (id: string) => boolean): boolean {
  return (
    Object.keys(vote.ballots).length >= 2 &&
    vote.voters.every((id) => id in vote.ballots || !isConnected(id))
  );
}

export function countVote(vote: Vote): VoteResult {
  const counts = new Map<string, number>();
  for (const t of Object.values(vote.ballots)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const ids = vote.candidates.filter((id) => counts.get(id) === top);
  return ids.length === 1 ? { kind: 'out', id: ids[0] } : { kind: 'tie', ids };
}

/** Someone left the game in the middle: no ballot from them or for them counts. */
export const leaveVote = (vote: Vote, id: string): Vote => ({
  ...vote,
  candidates: vote.candidates.filter((x) => x !== id),
  voters: vote.voters.filter((x) => x !== id),
  ballots: Object.fromEntries(
    Object.entries(vote.ballots).filter(([from, to]) => from !== id && to !== id),
  ),
});

/** One closed vote, kept for the evening's stats. */
export interface VoteRecord {
  ballots: Record<string, string>;
  out: string | null;
}

/** Per player, for the evening's log (`game_stat`): the material for titles later. */
export function detectiveStats(
  playerIds: string[],
  impostors: string[],
  out: string[],
  votes: VoteRecord[],
): Record<string, Record<string, number>> {
  const imp = (id: string) => impostors.includes(id);
  return Object.fromEntries(
    playerIds.map((id) => {
      const mine = votes.filter((v) => id in v.ballots);
      const right = mine.filter((v) => !imp(id) && imp(v.ballots[id]));
      return [
        id,
        {
          impostor: imp(id) ? 1 : 0,
          survived: imp(id) && !out.includes(id) ? 1 : 0,
          wronglyAccused: imp(id)
            ? 0
            : votes.reduce(
                (n, v) => n + Object.values(v.ballots).filter((t) => t === id).length,
                0,
              ),
          caughtImpostor: right.filter((v) => v.out === v.ballots[id]).length,
          rightButIgnored: right.filter((v) => v.out !== v.ballots[id]).length,
        },
      ];
    }),
  );
}
