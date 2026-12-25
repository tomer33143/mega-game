import { Rng, shuffle } from '@/lib/random';
import { GameModule } from './types';

/**
 * Test-only ranked game (it took the coin flip's place in the tests, stage 20): three
 * short rounds, and in each a random player or two get a point. Exercises bets into a pot,
 * exit after a round, pause and restore. Not offered in the app (catalog: available = false).
 */
export interface DummyRankedState {
  kind: 'dummy';
  playerIds: string[];
  round: number;
  rounds: number;
  scores: Record<string, number>;
  endsAt: number;
  done: boolean;
  stopAfterRound?: boolean;
  /** The simulator decided the scores: nobody gets random points. */
  fixed?: boolean;
}

export const DUMMY_RANKED_ROUNDS = 3;
export const DUMMY_RANKED_SECONDS = 3;

const play = (s: DummyRankedState, rng: Rng): DummyRankedState => {
  const scores = { ...s.scores };
  if (!s.fixed)
    for (const id of shuffle(s.playerIds, rng).slice(0, 1 + Math.floor(rng() * 2))) scores[id]++;
  const done = s.round >= s.rounds || !!s.stopAfterRound;
  return {
    ...s,
    scores,
    done,
    round: done ? s.round : s.round + 1,
    endsAt: s.endsAt + DUMMY_RANKED_SECONDS * 1000,
  };
};

export const dummyRankedModule: GameModule<
  DummyRankedState,
  Pick<DummyRankedState, 'round' | 'rounds' | 'scores'>,
  null
> = {
  id: 'dummy',
  kind: 'ranked',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now }) => ({
    kind: 'dummy',
    playerIds: [...playerIds],
    round: 1,
    rounds: DUMMY_RANKED_ROUNDS,
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    endsAt: now + DUMMY_RANKED_SECONDS * 1000,
    done: false,
  }),
  onAction: (state) => state,
  onTick(state, { now, rng }) {
    let s = state;
    while (!s.done && now >= s.endsAt) s = play(s, rng);
    return s;
  },
  isDone: (s) => s.done,
  outcome(s) {
    const points = [...new Set(Object.values(s.scores))].sort((a, b) => b - a);
    return {
      kind: 'ranked',
      ranking: points.map((p) => s.playerIds.filter((id) => s.scores[id] === p)),
    };
  },
  nextDeadline: (s) => (s.done ? null : s.endsAt),
  publicView: ({ round, rounds, scores }) => ({ round, rounds, scores }),
  privateView: () => null,
  requestStop: (s) => ({ ...s, stopAfterRound: true }),
};
