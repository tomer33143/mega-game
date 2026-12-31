import { Rng } from '@/lib/random';

/**
 * The common shape every game implements to plug into the evening (stage 3, M1).
 * The evening state machine only talks to games through this interface, so the
 * third and fourth game come in without touching lib/evening/evening.ts.
 *
 * Everything is pure: functions take a state and return a new one (or the same
 * object when nothing changed). States are plain JSON so the TV backs them up.
 */

/**
 * 'ranked': free entry, the pot is split by ranking. 'pure': buy-in from the wallet,
 * cash out at the end. 'house' (stage 4): every player bets against the house,
 * round by round. 'prize' (stage 4): no bets; minted prize chips split by score.
 */
export type GameKindName = 'ranked' | 'pure' | 'house' | 'prize';

/**
 * A chip move a house game asks for (stage 4). The game puts them in
 * `state.effects`; the evening applies them through lib/economy/house.ts (which
 * logs and checks the balance) and empties the list. `round` is local to the
 * game; one `settle` per player and round pays everything back at once
 * (0 = lost, the stake = push, more = won).
 */
export interface HouseEffect {
  /** 'buy_in' (pure games): more chips from the wallet to the table, no `round`. */
  op: 'bet' | 'settle' | 'buy_in';
  round: string;
  playerId: string;
  amount: number;
  meta?: Record<string, unknown>;
}

export interface GameStartContext {
  /** Players in the game (for pure games: only the seated ones, in seat order). */
  playerIds: string[];
  now: number;
  rng: Rng;
  /** Pure games only: chips each seated player bought in with. */
  stacks?: Record<string, number>;
  /** The evening's last game ("all or nothing"). */
  finalGame: boolean;
  /** House games: every player's table wallet when the game starts (0 = only watches). */
  wallets?: Readonly<Record<string, number>>;
  /** Stage 20: a duel of the full evening, so the short version of the game. */
  duel?: boolean;
  /** Stage 23: a full evening, where nobody sits at the TV to choose: the game picks its own kind. */
  full?: boolean;
}

export interface GameTickContext {
  now: number;
  rng: Rng;
  isConnected: (playerId: string) => boolean;
  /** House games: table wallets right now (what a new bet may take). */
  wallets?: Readonly<Record<string, number>>;
  /**
   * House games (stage 20): the most each player may still get back from the house
   * before they reach the win cap of the game. Missing = no cap.
   */
  winRoom?: Readonly<Record<string, number>>;
}

/** How a finished game reports back to the evening. */
export type GameOutcome =
  | { kind: 'ranked'; ranking: string[][] }
  /** Final stack per seated player; must add up to exactly what was bought in. */
  | {
      kind: 'pure';
      stacks: Record<string, number>;
      stats?: Record<string, Record<string, number>>;
    }
  /** Every bet was already settled through effects; the evening reads the ledger. */
  | { kind: 'house'; stats?: Record<string, Record<string, number>> }
  /** Points per participant; the evening splits the prize by them. */
  | {
      kind: 'prize';
      scores: Record<string, number>;
      /** Share of the prize (questions asked / planned) when the host left early. Default 1. */
      share?: number;
      /** Pot per participant. Default: by the length of the game (`potPerPlayer`). */
      prizePerPlayer?: number;
      /**
       * With `split: 'side'`: this share of the pot (0..1) is split equally among all
       * participants first; the rest goes by score. Default 0.
       */
      floorShare?: number;
      /** Exact chips per participant, instead of splitting by score. */
      amounts?: Record<string, number>;
      /**
       * Stage 20: 'place' (default) pays 30% equally and 70% by place (`splitByPlace`).
       * 'side' (teams, town, impostor) splits by score: the winning side shares.
       */
      split?: 'place' | 'side';
      stats?: Record<string, Record<string, number>>;
    };

export interface GameModule<
  S extends { kind: string } = { kind: string },
  Pub = unknown,
  Priv = unknown,
> {
  /** Matches GameId in lib/evening/games.ts and the `kind` field of the state. */
  id: string;
  kind: GameKindName;
  minPlayers: number;
  maxPlayers: number;
  start(ctx: GameStartContext): S;
  /** A phone action. Throws an error with a `code` when the action is not allowed. */
  onAction(state: S, playerId: string, action: unknown, ctx: GameTickContext): S;
  /** Advances on deadlines; called a few times a second by the host. */
  onTick(state: S, ctx: GameTickContext): S;
  isDone(state: S): boolean;
  /** The result, once isDone. */
  outcome(state: S): GameOutcome;
  /** Next deadline on the host clock (for the simulator and catch-up), or null. */
  nextDeadline(state: S): number | null;
  /** What everyone may see (TV and the public channel). Never secrets. */
  publicView(state: S, now: number): Pub;
  /** What only this player may see (private channel), or null. */
  privateView(state: S, playerId: string, now: number): Priv | null;
  /**
   * The host took this player out of the game. From now on the game goes on without
   * them: no turn, nothing waits for them, and they are not in the public view. Too few
   * players left: the game ends. Chips: a house bet is settled with an effect, and in a
   * pure game their stack stays theirs in the outcome.
   */
  leave?(state: S, playerId: string, ctx: GameTickContext): S;
  /**
   * Stage 4.5, "exit the game": finish at the end of the current round (sets
   * `stopAfterRound`), or right away when between rounds (nothing in play).
   * Without it, the host's exit cancels the game and refunds.
   */
  requestStop?(state: S, now: number): S;
  /**
   * "End the game now": a house game whose bet is one long stay at the table settles what
   * everyone has right now (with effects). Without it open bets are simply refunded.
   */
  closeNow?(state: S, now: number): S;
}

/** The flag every module that supports "exit the game" keeps in its state. */
export interface Stoppable {
  stopAfterRound?: boolean;
}
