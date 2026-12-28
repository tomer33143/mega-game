import type { PrivatePokerState, PublicPokerState } from '@/lib/protocol/poker';
import { GameModule } from '../types';
import { blindsForHand, PokerConfig } from './config';
import {
  isGone,
  legalActions,
  mayRebuy,
  pokerAction,
  PokerAction,
  pokerDeadline,
  pokerLeave,
  PokerState,
  potTotal,
  seatIndex,
  startPoker,
  tickPoker,
  finalStacks,
} from './engine';
import { evaluateHand } from './evaluate';

/** Hole cards visible to everyone right now (showdown, run-out, or shown by a winner). */
export function revealedIds(state: PokerState): Set<string> {
  const ids = new Set<string>();
  const live = state.seats.filter((s) => s.inHand && !s.folded);
  if (state.runout || (state.step === 'showdown' && state.lastHand?.showdown)) {
    for (const s of live) ids.add(s.id);
  }
  if (state.step === 'showdown') for (const id of state.shown) ids.add(id);
  return ids;
}

export function toPublicPoker(state: PokerState, now: number): PublicPokerState {
  const shown = revealedIds(state);
  const idAt = (i: number) => (i >= 0 && i < state.seats.length ? state.seats[i].id : null);
  const next =
    state.handNo < state.config.handsPerSession
      ? blindsForHand(state.config, state.handNo + 1)
      : null;
  const seated = state.seats.filter((s) => !isGone(state, s));
  const collected = state.seats.reduce((a, s) => a + s.total - s.bet, 0);
  return {
    handNo: state.handNo,
    handsTotal: state.config.handsPerSession,
    blinds: { ...state.blinds },
    nextBlinds:
      next && (next.sb !== state.blinds.sb || next.bb !== state.blinds.bb)
        ? { sb: next.sb, bb: next.bb }
        : null,
    dealer: state.dealer,
    seats: seated.map((s) => {
      const open = shown.has(s.id) && s.hole.length > 0;
      return {
        id: s.id,
        stack: s.stack,
        bet: s.bet,
        inHand: s.inHand,
        folded: s.folded,
        allIn: s.allIn,
        out: s.out,
        lastAction: s.lastAction,
        hasCards: s.inHand && !s.folded && s.hole.length > 0 && !state.done,
        cards: open ? [...s.hole] : null,
        handName: open ? evaluateHand([...s.hole, ...state.board]).name : null,
      };
    }),
    buttonId: idAt(state.button),
    sbId: idAt(state.sbSeat),
    bbId: idAt(state.bbSeat),
    step: state.step,
    street: state.street,
    board: [...state.board],
    pot: potTotal(state),
    collected,
    currentBet: state.currentBet,
    toActId: state.step === 'betting' && state.toAct !== null ? idAt(state.toAct) : null,
    turnRemainingMs:
      state.step === 'betting' && state.turnEndsAt !== null
        ? Math.max(0, state.turnEndsAt - now)
        : null,
    turnSeconds: state.config.turnSeconds,
    runout: state.runout,
    lastHand: state.lastHand
      ? {
          handNo: state.lastHand.handNo,
          showdown: state.lastHand.showdown,
          pots: state.lastHand.pots.map((p) => ({ ...p })),
          won: { ...state.lastHand.won },
        }
      : null,
    event: { ...state.event },
    done: state.done,
    waitingRebuy: state.rebuyEndsAt
      ? state.seats
          .filter((s) => mayRebuy(state, s.id) && !state.satOut?.includes(s.id))
          .map((s) => s.id)
      : null,
  };
}

export function toPrivatePoker(
  state: PokerState,
  playerId: string,
  now: number,
): PrivatePokerState | null {
  const idx = seatIndex(state, playerId);
  if (idx < 0) return null;
  const seat = state.seats[idx];
  if (isGone(state, seat)) return null;
  const myTurn = state.step === 'betting' && state.toAct === idx;
  const hole = seat.inHand && !state.done ? [...seat.hole] : [];
  const lh = state.lastHand;
  return {
    hole,
    handName: hole.length ? evaluateHand([...hole, ...state.board]).name : null,
    myTurn,
    turnRemainingMs:
      myTurn && state.turnEndsAt !== null ? Math.max(0, state.turnEndsAt - now) : null,
    legal: myTurn ? { ...legalActions(state, idx), myBet: seat.bet, pot: potTotal(state) } : null,
    pre: state.preActions[playerId] ?? null,
    canShow:
      state.step === 'showdown' &&
      !!lh &&
      !lh.showdown &&
      playerId in lh.won &&
      !state.shown.includes(playerId),
    stack: seat.stack,
    inHand: seat.inHand,
    folded: seat.folded,
    out: seat.out,
    rebuy: !mayRebuy(state, playerId)
      ? null
      : state.satOut?.includes(playerId)
        ? 'declined'
        : 'offer',
  };
}

/** Stats for the ledger (stage 8 prizes): only non-zero counters. */
export function pokerStats(state: PokerState): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const [id, st] of Object.entries(state.stats)) {
    const nz = Object.fromEntries(Object.entries(st).filter(([, v]) => v > 0));
    if (Object.keys(nz).length) out[id] = nz;
  }
  return out;
}

export function makePokerModule(
  config: Partial<PokerConfig> = {},
): GameModule<PokerState, PublicPokerState, PrivatePokerState> {
  return {
    id: 'poker',
    kind: 'pure',
    minPlayers: 2,
    maxPlayers: 10,
    start: ({ playerIds, now, rng, stacks }) =>
      startPoker(playerIds, stacks ?? {}, now, rng, config),
    onAction: (state, playerId, action, { now, wallets }) =>
      pokerAction(state, playerId, action as PokerAction, now, wallets?.[playerId] ?? 0),
    onTick: (state, { now, rng, isConnected, wallets }) =>
      tickPoker(state, now, rng, isConnected, (id) => isConnected(id) && (wallets?.[id] ?? 0) > 0),
    isDone: (state) => state.done,
    outcome: (state) => ({ kind: 'pure', stacks: finalStacks(state), stats: pokerStats(state) }),
    nextDeadline: (state) => pokerDeadline(state),
    publicView: (state, now) => toPublicPoker(state, now),
    privateView: (state, playerId, now) => toPrivatePoker(state, playerId, now),
    // The current hand plays out; then everyone cashes out their stack.
    leave: (state, id, { now }) => pokerLeave(state, id, now),
    requestStop: (state) => ({ ...state, stopAfterRound: true }),
  };
}

export const pokerModule = makePokerModule();
