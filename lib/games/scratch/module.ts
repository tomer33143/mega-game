import {
  SCRATCH_CLOSE_SECONDS,
  SCRATCH_FINISH_SECONDS,
  SCRATCH_IDLE_SECONDS,
} from '@/lib/economy/config';
import { drop, without } from '@/lib/games/leave';
import type {
  PrivateScratchState,
  PublicScratchState,
  PublicScratchWin,
} from '@/lib/protocol/scratch';
import { betEffect, HouseGameError, settleEffect, withEffects } from '../house';
import type { GameModule, GameTickContext, HouseEffect } from '../types';
import { cardOf, CHEAPEST, finishTicket, printTicket, SCRATCH_CARDS, type Ticket } from './cards';

/**
 * כרטיסי גירוד: a shop. Six cards hang on the TV, everyone moves their own pointer between
 * them with four arrows, buys with one button, and scratches on the phone. No rounds and
 * nobody to beat: whoever is done says so, and the shop closes when everybody is.
 *
 * A card is one house bet (its price) and one settlement (its prize), and it is settled only
 * when it is scratched, so no wallet on any screen says early what is under the foil.
 */
export interface ScratchState {
  kind: 'scratch';
  playerIds: string[];
  stage: 'open' | 'closing';
  /** Which card each player's arrows stand on. */
  at: Record<string, number>;
  tickets: Record<string, Ticket>;
  /** Cards sold so far. */
  sold: number;
  left: string[];
  wins: PublicScratchWin[];
  totals: Record<string, { cards: number; spent: number; won: number }>;
  best: Record<string, number>;
  /** Nobody touched anything until then: the shop closes. */
  closesAt: number;
  /** Everyone is done: the last win stays up until then, and the shop closes. */
  quietAt: number | null;
  done: boolean;
  effects?: HouseEffect[];
}

const COLS = 3;
const WINS_KEPT = 12;
const ms = (seconds: number) => Math.round(seconds * 1000);
const roundOf = (no: number) => `c${no}`;

/** One step on the wall of cards. The first card hangs on the right, as Hebrew reads. */
export function stepOn(at: number, dir: unknown): number {
  const row = Math.floor(at / COLS);
  const col = at % COLS;
  if (dir === 'right') return col > 0 ? at - 1 : at;
  if (dir === 'left') return col < COLS - 1 ? at + 1 : at;
  if (dir === 'up') return row > 0 ? at - COLS : at;
  if (dir === 'down') return at + COLS < SCRATCH_CARDS.length ? at + COLS : at;
  throw new HouseGameError('BAD_ACTION');
}

const put = (s: ScratchState, id: string, t: Ticket): ScratchState => ({
  ...s,
  tickets: { ...s.tickets, [id]: t },
});

/** All scratched: the prize is paid, and the TV tells everyone. */
function settle(s: ScratchState, id: string, t: Ticket, now: number): ScratchState {
  const prize = t.prize ?? cardOf(t.card).prize(t);
  const total = s.totals[id] ?? { cards: 0, spent: 0, won: 0 };
  return withEffects(
    {
      ...put(s, id, { ...t, prize, finishAt: null }),
      wins: [...s.wins, { no: t.no, id, card: t.card, price: t.price, prize, at: now }].slice(
        -WINS_KEPT,
      ),
      totals: { ...s.totals, [id]: { ...total, won: total.won + prize } },
      best: { ...s.best, [id]: Math.max(s.best[id] ?? 0, prize) },
    },
    settleEffect(roundOf(t.no), id, prize, { card: t.card }),
  );
}

const settleIfDone = (s: ScratchState, id: string, t: Ticket, now: number) =>
  cardOf(t.card).complete(t) ? settle(s, id, t, now) : put(s, id, t);

/** Every card still in somebody's hand is finished and paid. */
function finishAll(s: ScratchState, now: number): ScratchState {
  let next = s;
  for (const [id, t] of Object.entries(s.tickets))
    if (t.prize === null) next = settle(next, id, finishTicket(t), now);
  return next;
}

const close = (s: ScratchState, now: number): ScratchState =>
  s.stage === 'closing'
    ? s
    : { ...finishAll(s, now), stage: 'closing', closesAt: now + ms(SCRATCH_CLOSE_SECONDS) };

/** Nobody here wants (or can afford) anything more. */
function everyoneDone(s: ScratchState, ctx: GameTickContext): boolean {
  const here = s.playerIds.filter(ctx.isConnected);
  return (
    here.length > 0 &&
    here.every((id) => {
      const t = s.tickets[id];
      if (t && t.prize === null) return false;
      return s.left.includes(id) || (ctx.wallets?.[id] ?? 0) < CHEAPEST;
    })
  );
}

const lastWinAt = (s: ScratchState) => s.wins[s.wins.length - 1]?.at ?? 0;

export const scratchModule: GameModule<ScratchState, PublicScratchState, PrivateScratchState> = {
  id: 'scratch',
  kind: 'house',
  minPlayers: 1,
  maxPlayers: 20,
  start: ({ playerIds, now }) => ({
    kind: 'scratch',
    playerIds: [...playerIds],
    stage: 'open',
    at: Object.fromEntries(playerIds.map((id, i) => [id, i % SCRATCH_CARDS.length])),
    tickets: {},
    sold: 0,
    left: [],
    wins: [],
    totals: {},
    best: {},
    closesAt: now + ms(SCRATCH_IDLE_SECONDS),
    quietAt: null,
    done: false,
  }),
  onAction: (prev, id, action, ctx) => {
    const a = action as { type?: string; dir?: unknown; card?: unknown; no?: number; i?: number };
    if (prev.done || prev.stage !== 'open') throw new HouseGameError('WRONG_STEP');
    if (!prev.playerIds.includes(id)) throw new HouseGameError('NOT_PLAYING');
    const s = { ...prev, closesAt: ctx.now + ms(SCRATCH_IDLE_SECONDS), quietAt: null };
    const t = s.tickets[id];
    const busy = !!t && t.prize === null;
    switch (a?.type) {
      case 'move': {
        if (busy) throw new HouseGameError('WRONG_STEP');
        const to = stepOn(s.at[id] ?? 0, a.dir);
        return {
          ...s,
          at: { ...s.at, [id]: to },
          left: drop(s.left, id),
          tickets: without(s.tickets, id),
        };
      }
      case 'buy': {
        if (busy) throw new HouseGameError('WRONG_STEP');
        const card = SCRATCH_CARDS[s.at[id] ?? 0];
        // The price on the button is the price they pay, whatever the pointer did since.
        if (card.id !== a.card) throw new HouseGameError('WRONG_STEP');
        if ((ctx.wallets?.[id] ?? 0) < card.price) throw new HouseGameError('INSUFFICIENT_FUNDS');
        const no = s.sold + 1;
        const total = s.totals[id] ?? { cards: 0, spent: 0, won: 0 };
        return withEffects(
          {
            ...put(s, id, printTicket(card, no, ctx.rng)),
            sold: no,
            left: drop(s.left, id),
            totals: {
              ...s.totals,
              [id]: { ...total, cards: total.cards + 1, spent: total.spent + card.price },
            },
          },
          betEffect(roundOf(no), id, card.price, { card: card.id }),
        );
      }
      case 'done':
        if (busy) throw new HouseGameError('WRONG_STEP');
        return { ...s, left: [...drop(s.left, id), id], tickets: without(s.tickets, id) };
      case 'back':
        // "עוד כרטיס": the scratched card goes to the bin, or they changed their mind.
        if (busy) throw new HouseGameError('WRONG_STEP');
        return { ...s, left: drop(s.left, id), tickets: without(s.tickets, id) };
    }
    // The rest is about the card in their hand.
    if (!busy || t.no !== a?.no) throw new HouseGameError('WRONG_STEP');
    const card = cardOf(t.card);
    if (a.type === 'take') {
      if (t.card !== 'climb' || !t.opened.length || t.opened.length < t.picked.length)
        throw new HouseGameError('WRONG_STEP');
      return settle(s, id, { ...t, took: true }, ctx.now);
    }
    const i = a.i;
    if (!Number.isInteger(i) || i! < 0 || i! >= t.tiles.length)
      throw new HouseGameError('BAD_ACTION');
    if (a.type === 'pick') {
      if (t.picked.includes(i!)) return prev;
      if (!card.canPick?.(t, i!)) throw new HouseGameError('WRONG_STEP');
      // Chosen, not scratched yet. If the phone falls silent now, the card opens by itself.
      return put(s, id, {
        ...t,
        picked: [...t.picked, i!],
        finishAt: ctx.now + ms(SCRATCH_FINISH_SECONDS),
      });
    }
    if (a.type === 'open') {
      if (t.opened.includes(i!)) return prev;
      if (card.choice && !t.picked.includes(i!)) throw new HouseGameError('WRONG_STEP');
      const opened = [...t.opened, i!];
      const waiting = card.choice && opened.length < t.picked.length;
      return settleIfDone(s, id, { ...t, opened, finishAt: waiting ? t.finishAt : null }, ctx.now);
    }
    throw new HouseGameError('BAD_ACTION');
  },
  onTick: (s, ctx) => {
    if (s.done) return s;
    const { now } = ctx;
    if (s.stage === 'closing') return now >= s.closesAt ? { ...s, done: true } : s;
    let next = s;
    for (const [id, t] of Object.entries(s.tickets))
      if (t.prize === null && t.finishAt !== null && now >= t.finishAt)
        next = settleIfDone(next, id, { ...t, opened: [...t.picked], finishAt: null }, now);
    if (next !== s) return next;
    if (now >= s.closesAt) return close(s, now);
    if (!everyoneDone(s, ctx)) return s.quietAt === null ? s : { ...s, quietAt: null };
    if (s.quietAt === null)
      return { ...s, quietAt: Math.max(now, lastWinAt(s) + ms(SCRATCH_CLOSE_SECONDS)) };
    return now >= s.quietAt ? { ...s, done: true } : s;
  },
  /** Taken out by the host: an open card is paid back. */
  leave: (s, id) => {
    if (s.done || !s.playerIds.includes(id)) return s;
    const t = s.tickets[id];
    const playerIds = drop(s.playerIds, id);
    const next: ScratchState = {
      ...s,
      playerIds,
      at: without(s.at, id),
      tickets: without(s.tickets, id),
      left: drop(s.left, id),
      wins: s.wins.filter((w) => w.id !== id),
      totals: without(s.totals, id),
      best: without(s.best, id),
      done: playerIds.length === 0,
    };
    return t && t.prize === null
      ? withEffects(next, settleEffect(roundOf(t.no), id, t.price, { left: true }))
      : next;
  },
  isDone: (s) => s.done && !s.effects?.length,
  outcome: (s) => ({
    kind: 'house',
    stats: Object.fromEntries(
      Object.entries(s.totals).map(([id, x]) => [
        id,
        { scratchCards: x.cards, scratchBest: s.best[id] ?? 0 },
      ]),
    ),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    const open = Object.values(s.tickets).filter((t) => t.prize === null && t.finishAt !== null);
    return Math.min(s.closesAt, s.quietAt ?? Infinity, ...open.map((t) => t.finishAt!));
  },
  requestStop: (s, now) => (s.done ? s : close(s, now)),
  closeNow: (s, now) => ({ ...finishAll(s, now), done: true }),
  publicView: (s, now) => ({
    stage: s.stage,
    now,
    closesAt: s.closesAt,
    players: s.playerIds.map((id) => {
      const t = s.tickets[id];
      return {
        id,
        at: s.at[id] ?? 0,
        done: s.left.includes(id),
        ticket: t
          ? {
              no: t.no,
              card: t.card,
              tiles: t.tiles.map((x, i) => (t.opened.includes(i) ? x : null)),
              prize: t.prize,
            }
          : null,
        ...(s.totals[id] ?? { cards: 0, spent: 0, won: 0 }),
      };
    }),
    wins: s.wins,
  }),
  privateView: (s, id) => {
    const t = s.tickets[id];
    if (!t) return { ticket: null };
    const { choice } = cardOf(t.card);
    return {
      ticket: {
        no: t.no,
        card: t.card,
        // Where they choose, the phone does not know either; at the end everything shows.
        tiles: t.tiles.map((x, i) =>
          !choice || t.prize !== null || t.picked.includes(i) ? x : null,
        ),
        print: t.print,
        picked: t.picked,
        opened: t.opened,
        prize: t.prize,
      },
    };
  },
};
