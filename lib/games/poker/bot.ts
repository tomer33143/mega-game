import { Rng } from '@/lib/random';
import { legalActions, PokerAction, PokerState } from './engine';

/**
 * A simple random poker bot for simulations and fuzz tests: folds sometimes,
 * calls mostly, raises now and then, shoves rarely. Uses only legal moves.
 */
export function pokerBotMove(
  state: PokerState,
  rng: Rng,
): { playerId: string; action: PokerAction } | null {
  if (state.step !== 'betting' || state.toAct === null) return null;
  const idx = state.toAct;
  const seat = state.seats[idx];
  const legal = legalActions(state, idx);
  const r = rng();
  let action: PokerAction;
  if (r < 0.04) action = { type: 'allin' };
  else if (r < 0.22 && legal.canRaise) {
    const span = legal.maxRaiseTo - legal.minRaiseTo;
    const to = legal.minRaiseTo + Math.floor(rng() * rng() * (span + 1));
    action = { type: 'raise', amount: to };
  } else if (legal.canCheck) action = { type: 'check' };
  else if (r < 0.4) action = { type: 'fold' };
  else action = { type: 'call' };
  return { playerId: seat.id, action };
}
