import { Rng } from '@/lib/random';
import { GameModule } from './types';

/**
 * Test-only pure gambling game (stage 3, M1): everyone buys in, and after a few
 * seconds the chips on the table are shuffled between the seats at random.
 * Exercises the buy-in → cash-out path of the evening before poker exists.
 * Not offered in the app (catalog: available = false).
 */
export interface DummyPureState {
  kind: 'dummy_pure';
  playerIds: string[];
  stacks: Record<string, number>;
  endsAt: number;
  done: boolean;
}

export const DUMMY_PURE_SECONDS = 3;

/** Random final stacks with exactly the same total (some may end on 0). */
export function redistribute(stacks: Record<string, number>, rng: Rng): Record<string, number> {
  const ids = Object.keys(stacks);
  const total = ids.reduce((a, id) => a + stacks[id], 0);
  const weights = ids.map(() => (rng() < 0.2 ? 0 : rng()));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const out: Record<string, number> = {};
  let given = 0;
  ids.forEach((id, i) => {
    out[id] = Math.floor((total * weights[i]) / sum);
    given += out[id];
  });
  out[ids[0]] += total - given;
  return out;
}

export const dummyPureModule: GameModule<DummyPureState, { endsAt: number; done: boolean }, null> =
  {
    id: 'dummy_pure',
    kind: 'pure',
    minPlayers: 2,
    maxPlayers: 10,
    start: ({ playerIds, now, stacks }) => ({
      kind: 'dummy_pure',
      playerIds: [...playerIds],
      stacks: { ...(stacks ?? {}) },
      endsAt: now + DUMMY_PURE_SECONDS * 1000,
      done: false,
    }),
    onAction: (state) => state,
    onTick: (state, { now, rng }) =>
      state.done || now < state.endsAt
        ? state
        : { ...state, stacks: redistribute(state.stacks, rng), done: true },
    isDone: (state) => state.done,
    outcome: (state) => ({ kind: 'pure', stacks: { ...state.stacks } }),
    nextDeadline: (state) => (state.done ? null : state.endsAt),
    publicView: (state) => ({ endsAt: state.endsAt, done: state.done }),
    privateView: () => null,
  };
