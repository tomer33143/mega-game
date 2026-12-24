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
  /** The game's score (snake: longest length; shooter: hits − deaths; brawl: total points). */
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
  /** Whom a tap would shoot at now (a small mark on the TV). */
  aimId: string | null;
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
  hits: MiniHit[];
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
  /** Hits on others, and the points: hits minus deaths. */
  hits: number;
  points: number;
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

// --- Brawl (stage 16) -------------------------------------------------------------------

/** Between and inside its rounds: 3-2-1, the fight, the table of the round, all over. */
export type BrawlMoment = 'countdown' | 'fight' | 'table' | 'done';

export interface PublicBrawler {
  id: string;
  seat: number;
  /** Plays this round (whoever fell asleep sits the next rounds out). */
  inRound: boolean;
  alive: boolean;
  x: number;
  y: number;
  dir: number;
  /** Speed of the push, units per second (spinning, how far they fall). */
  kx: number;
  ky: number;
  moving: boolean;
  /** Damage in percent: the higher, the farther the next hit sends them. */
  pct: number;
  /** Ticks into the punch (0: none): wind-up, hitting, recovery. */
  punch: number;
  /** Ticks left of the dash and when the next one is ready (host time). */
  dash: number;
  dashReadyAt: number;
  stun: number;
  freeze: number;
  asleep: boolean;
  /** When and where they fell this round. */
  outAt: number | null;
  place: number | null;
  /** Knockouts this round, points this round (once out or the round is over), total. */
  kos: number;
  gained: number;
  points: number;
}

export interface MiniHit {
  at: number;
  by: string;
  to: string;
  x: number;
  y: number;
  /** Brawl: the push; shooter: 1. */
  power: number;
}

export interface PublicBrawlWorld {
  round: number;
  rounds: number;
  moment: BrawlMoment;
  momentUntil: number;
  /** The arena now, and in `BRAWL_WARN_SECONDS` (the strip between them blinks). */
  radius: number;
  next: number;
  /** Seconds into the fight. */
  t: number;
  players: PublicBrawler[];
  hits: MiniHit[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
  beat: number;
}

export interface PrivateBrawlState {
  game: 'brawl';
  phase: MiniPhase;
  ready: boolean;
  /** Standing in the arena. */
  alive: boolean;
  respawnAt: null;
  inRound: boolean;
  round: number;
  rounds: number;
  moment: BrawlMoment;
  momentUntil: number;
  pct: number;
  dashReadyAt: number;
  place: number | null;
  kos: number;
  gained: number;
  points: number;
  /** Presses of punch and dash the host has handled (the phone's counters start here). */
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

// --- Race (stage 17) --------------------------------------------------------------------

/** The lights, the race, the table after it, all races over. */
export type RaceMoment = 'grid' | 'race' | 'table' | 'done';

export interface PublicRaceCar {
  id: string;
  seat: number;
  x: number;
  y: number;
  dir: number;
  speed: number;
  /** How hard it turns, −1..1; where the wheel points (null: nowhere yet); braking. */
  steer: number;
  aim: number | null;
  brake: boolean;
  /** Seconds of boost left, and charges in store. */
  boost: number;
  charges: number;
  grass: boolean;
  /** Facing the wrong way; went past a gate without crossing it. */
  wrong: boolean;
  missed: boolean;
  /** Its place on the line (index of the nearest point) and the gate it needs next. */
  at: number;
  gate: number;
  asleep: boolean;
  /** Laps done, and the place at the finish line (null: still driving). */
  lap: number;
  finished: number | null;
  /** Its place in the live table, and the gap to the row above in seconds. */
  place: number;
  gap: number;
  /** Points of the last race (once its table is up), and in all. */
  gained: number;
  points: number;
}

export interface PublicRaceWorld {
  race: number;
  races: number;
  /** The host picked how many races. */
  picked: boolean;
  track: string;
  nextTrack: string | null;
  laps: number;
  moment: RaceMoment;
  momentUntil: number;
  /** The leader is home: the others have until then. */
  graceUntil: number | null;
  /** Seconds since the green light. */
  t: number;
  cars: PublicRaceCar[];
  /** One per bolt of the track: there now, or seconds until it is back. */
  bolts: number[];
  hits: MiniHit[];
  beat: number;
}

export interface PrivateRaceState {
  game: 'race';
  phase: MiniPhase;
  ready: boolean;
  /** Driving now. */
  alive: boolean;
  respawnAt: null;
  race: number;
  races: number;
  moment: RaceMoment;
  momentUntil: number;
  lap: number;
  laps: number;
  place: number;
  of: number;
  finished: number | null;
  charges: number;
  boosting: boolean;
  wrong: boolean;
  missed: boolean;
  gained: number;
  points: number;
  /** Standing still (the grid, a phone that came back): which way, so the wheel starts there. */
  heading: number | null;
  /** Boost presses the host has handled (the phone's counter starts here). */
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

export type PrivateMiniState =
  | PrivateSnakeState
  | PrivateShooterState
  | PrivateSoccerState
  | PrivateBrawlState
  | PrivateRaceState;
