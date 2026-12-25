import {
  toGamePrivate,
  toPublicEvening,
  toWalletState,
  type EveningState,
  type FullAction,
} from '@/lib/evening';
import { getGameEntry } from '@/lib/games/registry';
import { BOT_BET_MAX_SHARE, BOT_BET_MIN_SHARE, BOT_READY_MS } from '@/lib/economy/config';
import type { PublicPlayer } from '@/lib/protocol';
import type { Rng } from '@/lib/random';
import type { BotContext, BotProfile, BotView } from './brain';
import { between, thinkDelay } from './select';

/**
 * Stage 10: the bot runner's pure half. For one bot and one moment of the
 * evening it builds what a phone would see (`botView`), asks the right brain
 * (the evening's own steps here, the game's bot module for a game move), and
 * returns the message the bot's phone would have sent, with a think time.
 * The TV half (components/tv/useBotRunner.ts) keeps the timers.
 */

/** Exactly the phone messages a bot may send (no token: the TV adds the bot's secret). */
export type BotMessage =
  | { type: 'BET_REQUEST'; playerId: string; roundId: string; amount: number; confirm: boolean }
  | { type: 'READY_NEXT'; playerId: string; gameNumber: number }
  | { type: 'GAME_VOTE'; playerId: string; gameId: string }
  | { type: 'EVENING_ACTION'; playerId: string; gameNumber: number; action: FullAction }
  | { type: 'BUY_IN_REQUEST'; playerId: string; tableId: string; amount: number; confirm: boolean }
  | { type: 'GAME_ACTION'; playerId: string; gameNumber: number; action: unknown }
  | { type: 'WHEEL_SPIN_REQUEST'; playerId: string; power: number };

export interface BotPlan {
  msg: BotMessage;
  delayMs: number;
  why?: string;
}

/** What the bot's phone would show right now (and the trivia hint, lazily). */
export function botView(
  s: EveningState,
  players: PublicPlayer[],
  botId: string,
  now: number,
): BotView {
  const evening = toPublicEvening(s, now);
  const wallet = s.playerIds.includes(botId) ? toWalletState(s, botId) : null;
  const priv = toGamePrivate(s, botId, now);
  const entry = s.game ? getGameEntry(s.game.kind) : null;
  const game = s.game;
  return {
    evening,
    players,
    wallet,
    pub: evening.game?.view ?? null,
    me: priv?.view ?? null,
    hint: entry?.hint && game ? () => entry.hint!(game) : undefined,
  };
}

const PUB_KEYS = [
  'stage',
  'turn',
  'round',
  'index',
  'hand',
  'flip',
  'boardVersion',
  'toActId',
  'street',
  'step',
  'board',
  'bid',
  'vote',
  'clue',
  'teams',
  'captains',
  'teamsProblem',
  'lastDraw',
  'grab',
  'freeUntil',
  'outAt',
  'slam',
  'top',
  'offered',
  'from',
  'to',
  'forced',
  'plays',
  'current',
  'palifico',
  'dealer',
  // Stage 11: mini games (`phase`, and `world.beat`, below).
  'phase',
] as const;

const TIMER = /remainingMs$|RemainingMs$|^now$|Ms$/;

function strip(x: unknown, depth = 0): unknown {
  if (!x || typeof x !== 'object' || depth > 6) return x;
  if (Array.isArray(x)) return x.map((v) => strip(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) if (!TIMER.test(k)) out[k] = strip(v, depth + 1);
  return out;
}

/**
 * The moment a decision was made for. A pending decision whose moment moved on
 * (another player acted, the turn passed) is dropped and made again. Only what
 * matters to this bot goes in: another player's trivia answer must not push the
 * bot's own answer back, or twelve bots would keep cancelling each other.
 */
export function botKey(view: BotView, botId: string): string {
  const e = view.evening;
  const pub = (view.pub ?? {}) as Record<string, unknown>;
  const sig: Record<string, unknown> = {};
  for (const k of PUB_KEYS) if (k in pub) sig[k] = pub[k];
  // Stage 11: a realtime arena changes every tick; a bot decides once per `beat`.
  const world = pub.world as { beat?: unknown } | undefined;
  const beat = !!world && typeof world === 'object' && 'beat' in world;
  if (beat) sig.beat = world!.beat;
  return JSON.stringify({
    p: e.phase,
    g: e.gameNumber,
    z: !!e.paused,
    pick: e.choice?.picked ?? null,
    voted: e.choice?.votes?.[botId] ?? null,
    r: view.wallet?.roundId ?? null,
    lb: view.wallet?.lockedBet ?? null,
    bi: view.wallet?.buyIn ? [view.wallet.buyIn.tableId, view.wallet.buyIn.locked] : null,
    full: e.full && [
      e.full.asleep.includes(botId),
      e.full.duel && [e.full.duel.step, e.full.duel.picker],
      e.choice?.power?.open,
      e.choice?.picker?.id,
      e.choice?.rules,
    ],
    ready: e.readyIds.includes(botId),
    wheel: e.wheel?.current ? [e.wheel.current.playerId, e.wheel.current.status] : null,
    sig: strip(sig),
    // In an arena the private view (length, ammo, the clock) changes all the time: the
    // beat is the bot's moment there.
    me: beat ? null : strip(view.me),
  });
}

/** The evening's own steps (bet, buy-in, continue, wheel) and the game move. */
export function planBot(
  profile: BotProfile,
  view: BotView,
  botId: string,
  now: number,
  rng: Rng,
): BotPlan | null {
  const e = view.evening;
  if (e.paused) return null;
  const ctx: BotContext = { level: profile.level, traits: profile.traits, rng, now };
  const t = profile.traits;
  const w = view.wallet;

  const act = (action: FullAction, ms: number): BotPlan => ({
    msg: { type: 'EVENING_ACTION', playerId: botId, gameNumber: e.gameNumber, action },
    delayMs: thinkDelay(ctx, ms),
  });
  const any = <T>(list: T[]): T => list[Math.floor(rng() * list.length)];
  if (e.full?.asleep.includes(botId) && e.phase !== 'finished') return act({ type: 'here' }, 1000);

  switch (e.phase) {
    case 'duel': {
      const d = e.full?.duel;
      if (!d || d.picker !== botId) return null;
      if (d.step === 'opponent') return act({ type: 'opponent', id: any(d.candidates) }, 4000);
      return d.step === 'game' ? act({ type: 'duel_game', game: any(d.options).id }, 4000) : null;
    }
    case 'choosing': {
      const c = e.choice;
      if (e.full && c?.rules)
        // A joker is for once in an evening: not on the first game that comes.
        return e.full.jokers.includes(botId) && rng() < 0.15 ? act({ type: 'joker' }, 2500) : null;
      if (c?.picker)
        return c.picker.id === botId && !c.picked
          ? act({ type: 'pick', game: any(c.options).id }, 5000)
          : null;
      if (c?.power?.open)
        return c.power.id === botId ? act({ type: 'veto', game: any(c.options).id }, 4000) : null;
      if (!c || c.picked || c.chooser !== 'vote' || c.votes[botId]) return null;
      const open = c.options.filter((o) => !o.disabled);
      if (!open.length) return null;
      const gameId = open[Math.floor(rng() * open.length)].id;
      return {
        msg: { type: 'GAME_VOTE', playerId: botId, gameId },
        delayMs: thinkDelay(ctx, 2500),
      };
    }
    case 'betting': {
      if (!w?.roundId || w.lockedBet !== null || w.maxBet < w.minBet || w.balance <= 0) return null;
      const share =
        BOT_BET_MIN_SHARE + (BOT_BET_MAX_SHARE - BOT_BET_MIN_SHARE) * ((t.aggression + 1) / 2);
      const want = Math.round((w.betBase * share * between(rng, 0.7, 1.4)) / 10) * 10;
      // The casino's iron rule: never the whole wallet.
      const amount = Math.max(w.minBet, Math.min(w.maxBet, want, Math.floor(w.betBase * 0.5)));
      if (amount < w.minBet) return null;
      return {
        msg: { type: 'BET_REQUEST', playerId: botId, roundId: w.roundId, amount, confirm: true },
        delayMs: thinkDelay(ctx, 3000, 0.5, 4000, 12000),
        why: `הימור ${amount}`,
      };
    }
    case 'buyin': {
      const b = w?.buyIn;
      if (!b || b.locked !== null) return null;
      const amount = Math.round(
        b.min + (b.max - b.min) * ((t.aggression + 1) / 2) * between(rng, 0.6, 1),
      );
      return {
        msg: {
          type: 'BUY_IN_REQUEST',
          playerId: botId,
          tableId: b.tableId,
          amount: Math.max(b.min, Math.min(b.max, amount)),
          confirm: true,
        },
        delayMs: thinkDelay(ctx, 2500, 0.5, 3000, 9000),
      };
    }
    case 'halftime':
    case 'results': {
      if (e.readyIds.includes(botId)) return null;
      return {
        msg: { type: 'READY_NEXT', playerId: botId, gameNumber: e.gameNumber },
        delayMs: Math.round(between(rng, BOT_READY_MS[0], BOT_READY_MS[1])),
      };
    }
    case 'wheel': {
      const cur = e.wheel?.current;
      if (!cur || cur.playerId !== botId || cur.status !== 'waiting') return null;
      return {
        msg: { type: 'WHEEL_SPIN_REQUEST', playerId: botId, power: between(rng, 0.5, 1) },
        delayMs: Math.round(between(rng, 1500, 3000)),
      };
    }
    case 'playing': {
      if (e.gamePlayers && !e.gamePlayers.includes(botId)) return null;
      const kind = e.game?.kind;
      const entry = kind ? getGameEntry(kind) : null;
      if (!entry?.bot) return null;
      const d = entry.bot.decide(ctx, view, botId);
      if (!d) return null;
      return {
        msg: { type: 'GAME_ACTION', playerId: botId, gameNumber: e.gameNumber, action: d.action },
        delayMs: Math.max(0, Math.round(d.delayMs)),
        why: d.why,
      };
    }
    default:
      return null;
  }
}
