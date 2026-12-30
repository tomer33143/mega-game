import { toPublicFull } from './publicFull';
import { MYSTERY_CARD, vetoOpen } from './full';
import { minutesOf } from './plan';
import { gamePot } from './prize';
import { FULL_LAST_ROUND_POT, FULL_MYSTERY_POT } from '@/lib/economy';
import {
  AUDIENCE_BET_MAX,
  AUDIENCE_BET_MIN,
  CHALLENGE_AMOUNTS,
  getBetCap,
  getMinBet,
} from '@/lib/economy';
import { getGameModule } from '@/lib/games/registry';
import {
  GamePrivateMessage,
  PROTOCOL_VERSION,
  PublicEveningState,
  PublicGameInfo,
  WalletStateMessage,
} from '@/lib/protocol';
import {
  EveningState,
  getExtras,
  isFinalGame,
  isExitPending,
  lastGameNumber,
  lateJoinChips,
  wheelResultMs,
} from './evening';
import { GAME_CATALOG, GameId } from './games';
import { canStake, isCapped } from './tableWallet';
import { scaledWheelPrizes } from './wheel';

const PHASE_SECONDS_KEY: Partial<Record<EveningState['phase'], keyof EveningState['config']>> = {
  choosing: 'choiceSeconds',
  betting: 'betSeconds',
  buyin: 'buyinSeconds',
  reveal: 'revealSeconds',
  results: 'resultsSeconds',
};

function gameInfo(id: GameId): PublicGameInfo {
  const g = GAME_CATALOG[id];
  return { id: g.id, name: g.name, emoji: g.emoji, category: g.category, kind: g.kind };
}

/** Chips a player had before the current round's bet (what the cap is based on). */
export function getBetBase(state: EveningState, playerId: string): number {
  const wallet = state.economy.wallets[playerId] ?? 0;
  const roundId = state.round?.id;
  const escrowed = roundId ? (state.economy.escrow[roundId]?.[playerId] ?? 0) : 0;
  return wallet + escrowed;
}

/**
 * What everyone may see. While betting is open, wallets show the pre-round
 * amount and bets show only "choosing"/"locked", so nothing leaks before the reveal.
 */
export function toPublicEvening(state: EveningState, realNow: number): PublicEveningState {
  // Stage 7.5: while paused every clock on the screens stands at the moment of the pause.
  const now = state.paused ? state.paused.at : realNow;
  const bettingOpen = state.phase === 'betting';
  const wallets: Record<string, number> = {};
  for (const id of state.playerIds) {
    wallets[id] = bettingOpen ? getBetBase(state, id) : (state.economy.wallets[id] ?? 0);
  }

  const round = state.round;
  const showRound = round && ['betting', 'reveal', 'playing', 'results'].includes(state.phase);
  let betting: PublicEveningState['betting'] = null;
  if (round && showRound) {
    const status: Record<string, 'choosing' | 'locked'> = {};
    for (const id of state.playerIds) status[id] = id in round.locked ? 'locked' : 'choosing';
    const amounts = bettingOpen
      ? null
      : Object.fromEntries(state.playerIds.map((id) => [id, round.locked[id] ?? 0]));
    betting = {
      roundId: round.id,
      capMultiplier: round.capMultiplier,
      status,
      amounts,
      pot: amounts ? Object.values(amounts).reduce((a, b) => a + b, 0) : null,
    };
  }

  const secondsKey = PHASE_SECONDS_KEY[state.phase];
  let phaseDurationMs = secondsKey ? Math.round((state.config[secondsKey] as number) * 1000) : null;
  if (state.phase === 'choosing' && state.choice?.picked) {
    phaseDurationMs = Math.round(
      (state.choice.pickedBy === 'wheel' && state.choice.wheelFrom
        ? state.config.wheelPickSeconds
        : state.config.pickedHoldSeconds) * 1000,
    );
  }
  if (state.phase === 'wheel') {
    phaseDurationMs =
      state.wheel.current?.status === 'spun'
        ? wheelResultMs(state.config)
        : Math.round(state.config.wheelSeconds * 1000);
  }

  const r = state.lastResult;
  return {
    night: state.night ?? null,
    phase: state.phase,
    gameNumber: state.gameNumber,
    totalGames: state.config.totalGames,
    isFinalGame: isFinalGame(state),
    finalAt: lastGameNumber(state),
    exitPending: isExitPending(state),
    paused: !!state.paused,
    waitForPlayers: !!state.config.waitForPlayers,
    readyIds:
      (state.phase === 'results' || state.phase === 'halftime') &&
      state.ready?.game === state.gameNumber
        ? [...state.ready.ids]
        : [],
    remainingMs: state.phaseEndsAt === null ? null : Math.max(0, state.phaseEndsAt - now),
    phaseDurationMs,
    wallets,
    pendingIds: state.pendingIds ?? [],
    lateJoinChips: lateJoinChips(state),
    currentGame: state.currentGame ? gameInfo(state.currentGame) : null,
    gamePlayers: state.phase === 'playing' ? (state.gamePlayers ?? null) : null,
    tables:
      state.phase === 'playing' && state.tables
        ? Object.fromEntries(
            Object.entries(state.tables).map(([id, t]) => [
              id,
              { start: t.start, stake: canStake(t), cap: t.cap, capped: isCapped(t) },
            ]),
          )
        : null,
    choice: state.choice
      ? toPublicChoice(state, state.choice, state.full ? 'vote' : (state.config.chooser ?? 'vote'))
      : null,
    full: toPublicFull(state, now),
    table: state.table
      ? {
          tableId: state.table.id,
          gameId: state.table.gameId,
          seated: [...state.table.seated],
          spectators: [...state.table.spectators],
          locked: Object.fromEntries(
            state.table.seated.map((id) => [id, id in state.table!.confirmed]),
          ),
          buyIns: state.phase === 'buyin' ? null : { ...state.table.buyIns },
        }
      : null,
    betting,
    result:
      r && ['results', 'wheel'].includes(state.phase)
        ? {
            gameNumber: r.gameNumber,
            game: gameInfo(r.gameId),
            ranking: r.ranking,
            bets: r.bets,
            payouts: r.payouts,
            net: r.net,
            potTotal: r.potTotal,
            potWinnerId: r.potWinnerId,
            refunded: r.refunded,
            pure: !!r.pure,
            mode: r.mode ?? (r.pure ? 'pure' : 'ranked'),
            scores: r.scores ?? null,
            bonuses: r.bonuses ?? null,
            extras: r.extras ?? null,
          }
        : null,
    wheel:
      state.phase === 'wheel'
        ? {
            queue: state.wheel.queue,
            bonus: !!state.wheel.bonus,
            current: state.wheel.current,
            prizes: scaledWheelPrizes(state.wheel.factor).map((p) => p.chips),
            chances: scaledWheelPrizes().map((p) => p.chance),
          }
        : null,
    game: state.phase === 'playing' && state.game ? toPublicGame(state, now) : null,
    extras: toPublicExtras(state, now),
  };
}

function toPublicChoice(
  state: EveningState,
  choice: NonNullable<EveningState['choice']>,
  chooser: 'host' | 'vote',
): PublicEveningState['choice'] {
  // Stage 20: the closed card has no name on any screen until its rules are up.
  const closed = choice.rules ? null : choice.mystery;
  const card = (id: string) => (id === closed ? MYSTERY_CARD : id);
  const votes = Object.fromEntries(
    Object.entries(choice.votes ?? {}).map(([who, id]) => [who, card(id)]),
  );
  const seats = state.playerIds.length - (state.full?.asleep.length ?? 0);
  const power = choice.power;
  const disabled = choice.disabled ?? {};
  return {
    chooser,
    options: choice.options.map((id) => {
      const g = GAME_CATALOG[id];
      if (id === closed)
        return {
          id: MYSTERY_CARD,
          name: 'קלף סגור',
          emoji: '❔',
          category: MYSTERY_CARD,
          kind: 'prize' as const,
          minPlayers: 1,
          blurb: 'מה בפנים? רואים רק אם בוחרים',
          disabled: null,
          votes: Object.values(votes).filter((v) => v === MYSTERY_CARD).length,
          card: { minutes: null, pot: null, mystery: true },
        };
      return {
        ...gameInfo(id),
        kind: g.kind,
        minPlayers: g.minPlayers,
        blurb: g.blurb,
        disabled: disabled[id] ?? null,
        votes: Object.values(votes).filter((v) => v === id).length,
        ...(state.full
          ? {
              card: {
                minutes: Math.max(1, Math.round(minutesOf(id, state.lengths))),
                pot:
                  g.kind === 'prize'
                    ? gamePot(id, seats) *
                      (choice.mystery === id
                        ? FULL_MYSTERY_POT
                        : state.full.lastRound === 'on'
                          ? FULL_LAST_ROUND_POT
                          : 1)
                    : null,
                mystery: choice.mystery === id,
              },
            }
          : {}),
      };
    }),
    votes,
    picked: choice.picked && card(choice.picked),
    pickedBy: choice.pickedBy,
    wheelFrom: choice.wheelFrom?.map(card) ?? null,
    rules: !!choice.rules,
    power: power ? { id: power.id, kind: power.kind, open: vetoOpen(state) } : null,
    picker: choice.picker ?? null,
    again: !!choice.again,
  };
}

function toPublicGame(state: EveningState, now: number): PublicEveningState['game'] {
  const mod = state.game ? getGameModule(state.game.kind) : null;
  if (!state.game || !mod) return null;
  return { kind: state.game.kind, view: mod.publicView(state.game, now) };
}

/** Private game view for one player (poker hole cards), or null. */
export function toGamePrivate(
  state: EveningState,
  playerId: string,
  realNow: number,
): GamePrivateMessage | null {
  const now = state.paused ? state.paused.at : realNow;
  if (state.phase !== 'playing' || !state.game) return null;
  const mod = getGameModule(state.game.kind);
  const view = mod?.privateView(state.game, playerId, now) ?? null;
  if (view === null) return null;
  return {
    v: PROTOCOL_VERSION,
    type: 'GAME_PRIVATE',
    playerId,
    gameNumber: state.gameNumber,
    kind: state.game.kind,
    view,
  };
}

function toPublicExtras(state: EveningState, now: number): PublicEveningState['extras'] {
  const x = getExtras(state);
  const inGame = ['betting', 'reveal', 'playing', 'duel'].includes(state.phase);
  const open =
    (state.phase === 'reveal' || state.phase === 'playing' || state.phase === 'duel') &&
    x.audienceClosesAt !== null &&
    now < x.audienceClosesAt;
  return {
    challenges: inGame ? x.challenges.map((c) => ({ ...c })) : [],
    audience: {
      open,
      remainingMs: open && x.audienceClosesAt !== null ? x.audienceClosesAt - now : null,
      bets: inGame ? { ...x.audience } : {},
      min: AUDIENCE_BET_MIN,
      max: AUDIENCE_BET_MAX,
    },
    challengeAmounts: [...CHALLENGE_AMOUNTS],
  };
}

/** Private wallet view for one player. */
export function toWalletState(state: EveningState, playerId: string): WalletStateMessage {
  const round = state.phase === 'betting' ? state.round : null;
  const betBase = getBetBase(state, playerId);
  const multiplier = state.round?.capMultiplier ?? 1;
  return {
    v: PROTOCOL_VERSION,
    type: 'WALLET_STATE',
    playerId,
    balance: state.economy.wallets[playerId] ?? 0,
    roundId: state.round?.id ?? null,
    betBase,
    minBet: getMinBet(betBase),
    maxBet: getBetCap(betBase, multiplier),
    lockedBet: state.round && playerId in state.round.locked ? state.round.locked[playerId] : null,
    draft: round?.drafts[playerId] ?? null,
    buyIn:
      state.phase === 'buyin' && state.table?.seated.includes(playerId)
        ? {
            tableId: state.table.id,
            min: state.table.min[playerId],
            max: state.table.max[playerId],
            draft: state.table.drafts[playerId] ?? null,
            locked: state.table.confirmed[playerId] ?? null,
          }
        : null,
  };
}
