import { FULL_BOUNTY, FULL_LAST_ROUND_POT, FULL_MYSTERY_POT } from '@/lib/economy';
import type { PublicDuel, PublicDuelGame, PublicFull } from '@/lib/protocol/full';
import type { EveningState } from './evening';
import { canAgain, canJoker, votesToClose } from './full';
import { GAME_CATALOG, GameId, gameTitle } from './games';
import { bestMoment, biggestUpset, movedTable, titlesOf } from './titles';

const game = (id: GameId): PublicDuelGame => ({
  id,
  name: gameTitle(GAME_CATALOG[id]),
  emoji: GAME_CATALOG[id].emoji,
});

function toPublicDuel(state: EveningState): PublicDuel | null {
  const d = state.full?.duel;
  if (!d) return null;
  return {
    kind: d.kind,
    step: d.step,
    a: d.a,
    b: d.b,
    candidates: [...d.candidates],
    amount: d.amount,
    options: d.options.filter((id) => d.step === 'draw' || !d.games.includes(id)).map(game),
    games: d.games.map(game),
    picker: d.picker,
    wins: { ...d.wins },
    scores: d.scores,
    drawn: d.drawn,
    winner: d.winner,
    lastWinner: d.winners[d.winners.length - 1] ?? null,
    paid: d.paid,
    bonus: d.bonus,
    cancelled: d.cancelled,
    upset: d.upset,
    audience: d.audience && { payouts: d.audience.payouts, refunded: d.audience.refunded },
  };
}

/** The public side of the full evening. The closed card's name is never in here. */
export function toPublicFull(state: EveningState, now: number): PublicFull | null {
  const { full, choice, boost } = state;
  if (!full) return null;
  const rules = state.phase === 'choosing' && !!choice?.picked;
  const picker = choice?.picker;
  const summary = state.phase === 'halftime' || state.phase === 'finished';
  const moment = summary ? bestMoment(full.history) : null;
  return {
    minutes: full.minutes,
    bots: full.bots,
    leftMs: Math.max(0, full.endsAt - now),
    totalMs: full.endsAt - full.startedAt,
    lastRound: full.lastRound === 'on',
    asleep: [...full.asleep],
    canClose: Object.keys(choice?.votes ?? {}).length >= votesToClose(state),
    boost: {
      pot:
        boost?.pot ??
        (rules && choice?.rules && choice.mystery === choice.picked
          ? FULL_MYSTERY_POT
          : full.lastRound === 'on' && ['choosing', 'playing'].includes(state.phase)
            ? FULL_LAST_ROUND_POT
            : 1),
      jokers: boost?.jokers ?? choice?.jokers ?? [],
      bounty:
        boost?.bounty ??
        (state.phase === 'choosing' && picker?.why === 'leader'
          ? { on: picker.id, chips: FULL_BOUNTY }
          : null),
    },
    jokers: rules ? state.playerIds.filter((id) => canJoker(state, id)) : [],
    again: { open: canAgain(state, now), votes: [...full.again.votes], on: !!full.again.game },
    news: full.news,
    duel: toPublicDuel(state),
    summary: summary
      ? {
          king: full.king,
          titles: titlesOf(full, state.playerIds),
          upset: biggestUpset(full, state.playerIds),
          moment: moment && {
            ...moment,
            game: moment.gameId ? gameTitle(GAME_CATALOG[moment.gameId]) : null,
          },
          chart: full.history.map((m) => ({ t: m.at - full.startedAt, wallets: m.wallets })),
          table: movedTable(full, state.playerIds),
        }
      : null,
  };
}
