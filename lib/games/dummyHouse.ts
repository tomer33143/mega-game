import {
  checkHouseBet,
  HouseGameError,
  HouseLimits,
  roundLimits,
  betEffect,
  settleEffect,
  withEffects,
} from './house';
import { GameModule, HouseEffect } from './types';

/**
 * Test-only house game (stage 4, M1): a few rounds; each round players bet,
 * then each bet wins double (45%), pushes (5%), hits 36× (2%) or loses.
 * Exercises the house path of the evening. Not offered in the app.
 */
export interface DummyHouseState {
  kind: 'dummy_house';
  playerIds: string[];
  round: number;
  rounds: number;
  endsAt: number;
  limits: Record<string, HouseLimits>;
  bets: Record<string, number>;
  done: boolean;
  effects?: HouseEffect[];
}

export const DUMMY_HOUSE_ROUNDS = 3;
export const DUMMY_HOUSE_ROUND_MS = 3000;

export const dummyHouseModule: GameModule<DummyHouseState, { round: number; done: boolean }, null> =
  {
    id: 'dummy_house',
    kind: 'house',
    minPlayers: 1,
    maxPlayers: 20,
    start: ({ playerIds, now, wallets }) => ({
      kind: 'dummy_house',
      playerIds: [...playerIds],
      round: 1,
      rounds: DUMMY_HOUSE_ROUNDS,
      endsAt: now + DUMMY_HOUSE_ROUND_MS,
      limits: roundLimits(playerIds, wallets),
      bets: {},
      done: false,
    }),
    onAction: (state, playerId, action, { wallets }) => {
      const a = action as { type?: string; amount?: number };
      if (state.done || a?.type !== 'bet') throw new HouseGameError('BAD_ACTION');
      if (playerId in state.bets) throw new HouseGameError('ALREADY_BET');
      const amount = Number(a.amount);
      checkHouseBet(state.limits[playerId], wallets?.[playerId] ?? 0, amount, amount);
      return withEffects(
        { ...state, bets: { ...state.bets, [playerId]: amount } },
        betEffect(`r${state.round}`, playerId, amount),
      );
    },
    onTick: (state, { now, rng, wallets }) => {
      if (state.done || now < state.endsAt) return state;
      const effects = Object.entries(state.bets).map(([id, bet]) => {
        const r = rng();
        const payout = r < 0.45 ? bet * 2 : r < 0.5 ? bet : r < 0.52 ? bet * 36 : 0;
        return settleEffect(`r${state.round}`, id, payout);
      });
      // Wallets here are before the settlements; good enough for a test game.
      const last = state.round >= state.rounds;
      return withEffects(
        {
          ...state,
          round: last ? state.round : state.round + 1,
          bets: {},
          limits: roundLimits(state.playerIds, wallets),
          endsAt: now + DUMMY_HOUSE_ROUND_MS,
          done: last,
        },
        ...effects,
      );
    },
    isDone: (state) => state.done && (state.effects?.length ?? 0) === 0,
    outcome: () => ({ kind: 'house' }),
    nextDeadline: (state) => (state.done ? null : state.endsAt),
    publicView: (state) => ({ round: state.round, done: state.done }),
    privateView: () => null,
  };
