import {
  coinGuess,
  gameAction,
  placeBet,
  readyNext,
  setBuyIn,
  spinWheel,
  voteGame,
  type EveningState,
  type GameId,
} from '@/lib/evening';
import { isCoinFlip } from '@/lib/evening';
import type { Rng } from '@/lib/random';
import type { BotMessage } from './runner';

/**
 * The same evening calls `handleAction` (useEveningHost) makes for a phone's
 * message, as one pure function. The TV runs a bot's message through it first
 * (a dry run: an illegal move is caught here and never sent), and the tests
 * drive whole bot evenings through it.
 */
export function applyBotMessage(
  s: EveningState,
  msg: BotMessage,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean,
): EveningState {
  const id = msg.playerId;
  switch (msg.type) {
    case 'BET_REQUEST':
      if (s.round?.id !== msg.roundId) throw botError('STALE_ROUND');
      return placeBet(s, id, msg.amount, msg.confirm, now, isConnected);
    case 'READY_NEXT':
      if (s.gameNumber !== msg.gameNumber) throw botError('STALE_GAME');
      return readyNext(s, id, now, rng, isConnected);
    case 'GAME_VOTE':
      return voteGame(s, id, msg.gameId as GameId, now, rng, isConnected);
    case 'BUY_IN_REQUEST':
      if (s.table?.id !== msg.tableId) throw botError('STALE_TABLE');
      return setBuyIn(s, id, msg.amount, msg.confirm, now, rng, isConnected);
    case 'GAME_ACTION':
      if (s.gameNumber !== msg.gameNumber) throw botError('STALE_GAME');
      return gameAction(s, id, msg.action, now, rng, isConnected);
    case 'COIN_GUESS': {
      const g = s.game;
      if (!isCoinFlip(g) || g.flip !== msg.flip) throw botError('STALE_FLIP');
      return coinGuess(s, id, msg.side, now, rng, isConnected);
    }
    case 'WHEEL_SPIN_REQUEST':
      return spinWheel(s, id, now, rng, msg.power);
  }
}

function botError(code: string): Error {
  return Object.assign(new Error(code), { code });
}
