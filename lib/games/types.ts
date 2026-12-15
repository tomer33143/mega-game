import { Rng } from '@/lib/random';

/**
 * The common shape every game implements to plug into the evening (stage 3, M1).
 * The evening state machine only talks to games through this interface, so the
 * third and fourth game come in without touching lib/evening/evening.ts.
 *
 * Everything is pure: functions take a state and return a new one (or the same
 * object when nothing changed). States are plain JSON so the TV backs them up.
 */

/** 'ranked': free entry, the pot is split by ranking. 'pure': buy-in from the wallet, cash out at the end. */
export type GameKindName = 'ranked' | 'pure';

export interface GameStartContext {
  /** Players in the game (for pure games: only the seated ones, in seat order). */
  playerIds: string[];
  now: number;
  rng: Rng;
  /** Pure games only: chips each seated player bought in with. */
  stacks?: Record<string, number>;
  /** The evening's last game ("all or nothing"). */
  finalGame: boolean;
}

export interface GameTickContext {
  now: number;
  rng: Rng;
  isConnected: (playerId: string) => boolean;
}

/** How a finished game reports back to the evening. */
export type GameOutcome =
  | { kind: 'ranked'; ranking: string[][] }
  /** Final stack per seated player; must add up to exactly what was bought in. */
  | {
      kind: 'pure';
      stacks: Record<string, number>;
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
}
