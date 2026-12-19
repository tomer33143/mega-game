import type { PublicEveningState, PublicPlayer, WalletStateMessage } from '@/lib/protocol';
import type { Rng } from '@/lib/random';

/**
 * Stage 10: bots. A bot is a regular player that happens to have no phone. The
 * game, the economy and the turns do not know about it; the only difference is
 * where the action comes from: a phone sends it over the network, a bot's action
 * is made on the TV and goes through the same entry point (`handleAction`).
 */

export type BotLevel = 'easy' | 'normal' | 'shark';

export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'shark'];

/** Set once when the bot is born, never changed. */
export interface BotTraits {
  /** −1..1: bet size, bluff rate, crash target. */
  aggression: number;
  /** −1..1: how early to fold or stop, how much to risk a wrong call. */
  caution: number;
  /** 0..1: reaction time in speed games and trivia. */
  speed: number;
  /** A number (0–36) the bot keeps coming back to (roulette), and its trivia strengths. */
  lucky: number;
  /** Knowledge per trivia category, 0..1. */
  knowledge: Record<string, number>;
}

export interface BotProfile {
  level: BotLevel;
  traits: BotTraits;
}

/**
 * What a phone in the bot's place would get, and nothing else: the public
 * evening, the bot's private wallet message and the bot's private game view.
 * Note the name: `view`, never `state`. A brain has no way to reach the full
 * game state, so it cannot peek at other hands or at the trivia answer.
 */
export interface BotView<Pub = unknown, Priv = unknown> {
  evening: PublicEveningState;
  /** The room's players as every phone sees them (name, connected, isBot). */
  players: PublicPlayer[];
  wallet: WalletStateMessage | null;
  /** The running game's public view (`evening.game.view`). */
  pub: Pub;
  /** The bot's private game view (what `GAME_PRIVATE` carries), or null. */
  me: Priv | null;
  /**
   * The one sanctioned look past the view, declared by the game's registry entry
   * (trivia: the right answer, used only after the bot rolled "I know this").
   * A brain calls it lazily; the no-peeking test checks when.
   */
  hint?: () => unknown;
}

export interface BotContext {
  level: BotLevel;
  traits: BotTraits;
  rng: Rng;
  now: number;
}

export interface BotDecision<Action = unknown> {
  action: Action;
  /** How long to "think" before acting. */
  delayMs: number;
  /** Shown in the TV's debug layer only. */
  why?: string;
}

/** Every game implements this, and nothing more. */
export interface BotModule<Pub = any, Priv = any, Action = unknown> {
  gameId: string;
  decide(ctx: BotContext, view: BotView<Pub, Priv>, botId: string): BotDecision<Action> | null;
}

/** A move with a score; `pick` (select.ts) chooses among them by the bot's level. */
export interface Scored<T> {
  move: T;
  score: number;
  why?: string;
}
