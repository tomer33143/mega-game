/**
 * Stage 11: views of the realtime mini games (snake, shooter).
 *
 * `PublicMiniState.world` is what the TV draws (every snake, every bullet). It never
 * leaves the TV: the broadcast to the phones drops it (`liteMiniView`), so the room
 * channel carries only the board and the clock. Each phone gets its own HUD in the
 * private view (alive, respawn, ammo, ability), and the TV draws the arena.
 */

export type MiniPhase = 'ready' | 'countdown' | 'play' | 'over';

export interface MiniScoreRow {
  id: string;
  /** The game's score (snake: longest length; shooter: kills − deaths). */
  score: number;
  kills: number;
  deaths: number;
  /** Snake: length now; shooter: life points now. */
  now: number;
  alive: boolean;
}

export interface PublicMiniState<W = unknown> {
  kind: string;
  phase: MiniPhase;
  playerIds: string[];
  ready: string[];
  readyUntil: number;
  countdownEnds: number;
  startedAt: number;
  endsAt: number;
  board: MiniScoreRow[];
  stopAfterRound: boolean;
  /** Soccer (stage 12): who plays for which team, and why they may not start yet. */
  teams?: Record<string, SoccerSide>;
  teamsProblem?: string | null;
  /** Soccer: the score (the phones show it too). */
  score?: Record<SoccerSide, number>;
  /** Host time of the view (phones count down from it). */
  now: number;
  /** TV only (dropped from the broadcast). */
  world?: W;
}

/** Drops the world from a mini game's public view (for the room channel). */
export function liteMiniView<T>(view: T): T {
  if (!view || typeof view !== 'object' || !('world' in (view as object))) return view;
  const { world: _w, ...rest } = view as Record<string, unknown>;
  void _w;
  return rest as T;
}

// --- Snake --------------------------------------------------------------------------------

export interface PublicSnake {
  id: string;
  alive: boolean;
  /** Head first, flat x,y. */
  pts: number[];
  r: number;
  boost: boolean;
  asleep: boolean;
  seat: number;
  len: number;
  respawnAt: number | null;
  /** Host time it was born (blinks for a moment). */
  born: number;
}

export interface PublicSnakeWorld {
  arena: { w: number; h: number };
  snakes: PublicSnake[];
  /** Flat x, y, value. */
  food: number[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
  /** Food is worth double. */
  final: boolean;
  /** Changes every bot decision slot (lib/bots/runner.ts keys on it). */
  beat: number;
}

export interface PrivateSnakeState {
  game: 'snake';
  phase: MiniPhase;
  ready: boolean;
  alive: boolean;
  respawnAt: number | null;
  len: number;
  best: number;
  kills: number;
  canBoost: boolean;
  /** My colour seat (the TV draws me in my colour). */
  rank: number;
  /** Host time of the view. */
  now?: number;
}

// --- Shooter ------------------------------------------------------------------------------

export type ShooterAbility = 'missile' | 'bomb' | 'ricochet' | 'heal';

export interface PublicShooter {
  id: string;
  alive: boolean;
  x: number;
  y: number;
  /** Facing, radians. */
  dir: number;
  hp: number;
  ammo: number;
  reloadUntil: number | null;
  immuneUntil: number;
  respawnAt: number | null;
  ability: ShooterAbility | null;
  ricochetUntil: number;
  seat: number;
  asleep: boolean;
  /** Host time of the last hit taken (a red flash). */
  hitAt: number;
}

export interface PublicShooterWorld {
  arena: { w: number; h: number };
  players: PublicShooter[];
  /** Flat x, y, vx, vy, seat for every bullet in flight. */
  bullets: number[];
  missiles: Array<{ x: number; y: number; dir: number; seat: number }>;
  bombs: Array<{ x: number; y: number; at: number; seat: number }>;
  /** The ability waiting in the centre, and when the next one comes. */
  pickup: ShooterAbility | null;
  nextPickupAt: number;
  blasts: Array<{ x: number; y: number; at: number; r: number }>;
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
  beat: number;
}

export interface PrivateShooterState {
  game: 'shooter';
  phase: MiniPhase;
  ready: boolean;
  alive: boolean;
  respawnAt: number | null;
  hp: number;
  ammo: number;
  reloadUntil: number | null;
  ability: ShooterAbility | null;
  kills: number;
  deaths: number;
  /** Shots and ability uses the host has handled (the phone's counters start here). */
  shots: number;
  uses: number;
  immuneUntil: number;
  rank: number;
  /** Host time of the view. */
  now?: number;
}

// --- Soccer (stage 12) ----------------------------------------------------------------

export type SoccerSide = 'red' | 'blue';

export interface PublicFootballer {
  id: string;
  team: SoccerSide;
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  /** Robbed a moment ago (staggers). */
  dizzyUntil: number;
  dashUntil: number;
  asleep: boolean;
}

export interface PublicSoccerWorld {
  pitch: { w: number; h: number; goal: number };
  players: PublicFootballer[];
  ball: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    roll: number;
    last: string | null;
    /** Who has it at their feet (null: loose). */
    holder: string | null;
  };
  score: Record<SoccerSide, number>;
  moment: 'kickoff' | 'play' | 'goal';
  momentUntil: number;
  kickoff: SoccerSide;
  events: Array<{
    at: number;
    team: SoccerSide;
    scorer: string | null;
    assist: string | null;
    own: boolean;
  }>;
  /** Every goal of the match, `t` in ms since the round started (the end summary). */
  log: Array<{
    t: number;
    team: SoccerSide;
    scorer: string | null;
    assist: string | null;
    own: boolean;
  }>;
  kickAt: number;
  bumps: Array<{ at: number; x: number; y: number }>;
  beat: number;
}

export interface PrivateSoccerState {
  game: 'soccer';
  phase: MiniPhase;
  ready: boolean;
  /** Always true (nobody is knocked out); here for the shared gamepad. */
  alive: boolean;
  respawnAt: null;
  team: SoccerSide;
  goals: number;
  assists: number;
  /** Presses of A (kick / steal) and B (dash) the host has handled (the phone's counters start here). */
  shots: number;
  uses: number;
  /** The ball is at my feet: button A kicks (else it steals). */
  hasBall: boolean;
  dizzyUntil: number;
  dashReadyAt: number;
  rank: number;
  now?: number;
}

export type PrivateMiniState = PrivateSnakeState | PrivateShooterState | PrivateSoccerState;
