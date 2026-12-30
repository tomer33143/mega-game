/**
 * Stage 11: views of the realtime mini games (snake, shooter).
 *
 * `PublicMiniState.world` is what the TV draws (every snake, every bullet). It never
 * leaves the TV: the broadcast to the phones drops it (`liteMiniView`), so the room
 * channel carries only the board and the clock. Each phone gets its own HUD in the
 * private view (alive, respawn, ammo, ability), and the TV draws the arena.
 */

import type { ShooterMapId } from '@/lib/games/shooter/map';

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
  /** Soccer: the kind of match, and whether the TV chose it already. */
  mode?: SoccerMode;
  picked?: boolean;
  /** The roof (stage 23): everybody for themselves or teams, and the roof the TV picked. */
  fight?: ShooterMode;
  roof?: ShooterRoof;
  /** Soccer: where the match stands, when its clock runs out (0: no clock now), the shootout. */
  part?: SoccerPart;
  moment?: SoccerMoment;
  until?: number;
  pens?: PublicPens | null;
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

/** Everybody for themselves, or two teams (rounds, no coming back inside one). */
export type ShooterMode = 'solo' | 'teams';
/** The roof picked on the TV; `any`: a surprise (in teams, another one every round). */
export type ShooterRoof = 'any' | ShooterMapId;
export type ShooterMoment = 'countdown' | 'fight' | 'table';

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
  /** In teams: whose side, and hits on others in this round. */
  team: SoccerSide | null;
  roundHits: number;
  /** All their hearts. */
  max: number;
}

export interface PublicShooterWorld {
  arena: { w: number; h: number };
  map: ShooterMapId;
  /** In teams: the round, what happens in it now, and who took it. */
  mode: ShooterMode;
  round: number;
  rounds: number;
  moment: ShooterMoment;
  momentUntil: number;
  score: Record<SoccerSide, number>;
  roundWon: SoccerSide | null;
  winner: SoccerSide | null;
  /** When everybody starts to lose hearts (0: never). */
  stormAt: number;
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
  max: number;
  mode: ShooterMode;
  team: SoccerSide | null;
  round: number;
  rounds: number;
  moment: ShooterMoment;
  momentUntil: number;
  roundWon: SoccerSide | null;
  /** In teams: how many still stand on my side and on theirs. */
  mates: number;
  foes: number;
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
/** `plus`: a draw goes on to a minute of extra time, and then to penalties. */
export type SoccerMode = 'regular' | 'plus';
export type SoccerPart = 'main' | 'extra' | 'pens';
export type SoccerMoment = 'kickoff' | 'play' | 'goal' | 'break' | 'pens' | 'end';

export type PenStage = 'ready' | 'power' | 'aim' | 'run' | 'fly' | 'result';
export type PenResult = 'goal' | 'save' | 'post' | 'miss';

/** The shootout as everyone may know it. */
export interface PublicPens {
  turn: number;
  /** The side kicking now. */
  side: SoccerSide;
  stage: PenStage;
  stageAt: number;
  until: number;
  shooter: string | null;
  keeper: string | null;
  power: number | null;
  /** The keeper has marked a place (not where). */
  set: boolean;
  kicks: Array<{ side: SoccerSide; shooter: string | null; result: PenResult }>;
  score: Record<SoccerSide, number>;
  winner: SoccerSide | null;
}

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
  mode: SoccerMode;
  picked: boolean;
  part: SoccerPart;
  /** When the clock runs out (0: it does not run now). */
  until: number;
  moment: SoccerMoment;
  momentUntil: number;
  /** The shootout; `shot` only once the ball is hit (TV only). */
  pens:
    | (PublicPens & {
        next: string | null;
        shot: {
          aim: { x: number; y: number };
          dive: { x: number; y: number } | null;
          result: PenResult;
        } | null;
      })
    | null;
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
    extra?: boolean;
  }>;
  kickAt: number;
  kickBy: string | null;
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
  /** Brawl: the push; shooter: the points it was worth. */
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
  /** Facing the wrong way. */
  wrong: boolean;
  /** Rubbing along a wall. */
  wall: boolean;
  /** Its place on the line (index of the nearest point). */
  at: number;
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

// --- Pong (stage 18) --------------------------------------------------------------------

/**
 * The arrow before a serve, the rally, a miss, the arena closing up after somebody is
 * out, the change into the final's square, the winner alone, all over.
 */
export type PongMoment = 'aim' | 'play' | 'miss' | 'morph' | 'final' | 'end' | 'done';

/** Where everyone stands: a circle cut into equal arcs, or the square of two. */
export interface PongLayout {
  shape: 'circle' | 'square';
  /** Clockwise from `rot` on the circle; right then left on the square. */
  ring: string[];
  rot: number;
}

export interface PublicPongPlayer {
  id: string;
  seat: number;
  lives: number;
  /** The paddle's place in its lane, −1..1 (+ is clockwise; in the square, down). */
  u: number;
  /** The phone is silent: the arc is a wall. */
  wall: boolean;
  place: number | null;
  points: number;
}

export interface PublicPongWorld {
  moment: PongMoment;
  momentAt: number;
  momentUntil: number;
  layout: PongLayout;
  /** The layout before the change being shown (`morph`, `final`). */
  before: PongLayout | null;
  ball: { x: number; y: number; vx: number; vy: number };
  /** Speed now over the first speed. */
  heat: number;
  /** The way of the next serve. */
  dir: number;
  /** Counts serves and hits (one flight of the ball), and when this one began. */
  flight: number;
  flightAt: number;
  players: PublicPongPlayer[];
  /** Hits of paddles (`by`) and misses (`to`). */
  hits: MiniHit[];
  beat: number;
}

export interface PrivatePongState {
  game: 'pong';
  phase: MiniPhase;
  ready: boolean;
  /** Still in the game. */
  alive: boolean;
  respawnAt: null;
  lives: number;
  place: number | null;
  of: number;
  points: number;
  moment: PongMoment;
  momentUntil: number;
  /** The final: which side of the TV is mine. */
  side: 'right' | 'left' | null;
  final: boolean;
  /** My arc on the TV's circle: its middle and its size, radians. */
  angle: number;
  arc: number;
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

// --- Capture the flag (stage 18) -----------------------------------------------------------

export interface PublicFlagPlayer {
  id: string;
  seat: number;
  team: SoccerSide;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  /** Caught: back at this host time, at (`x`, `y`). */
  outUntil: number | null;
  dashUntil: number;
  /** Missed a catch: the hand is busy until then. */
  lockUntil: number;
  /** In the enemy's home circle, protected until then (null: not inside). */
  safeUntil: number | null;
  asleep: boolean;
  flags: number;
  catches: number;
}

export type FlagEventKind = 'taken' | 'caught' | 'saved' | 'point' | 'miss';

export interface FlagEvent {
  at: number;
  kind: FlagEventKind;
  /** Who did it, and to whom (a catch). */
  by: string;
  to?: string;
  /** The team that did it. */
  team: SoccerSide;
  x: number;
  y: number;
}

export interface PublicFlagWorld {
  pitch: { w: number; h: number };
  bushes: Array<{ x: number; y: number; r: number; crate: boolean }>;
  /** Each team's own flag: its home, and who is running with it. */
  flags: Record<SoccerSide, { x: number; y: number; holder: string | null }>;
  players: PublicFlagPlayer[];
  score: Record<SoccerSide, number>;
  /** The team that is short of players, and is faster for it. */
  helped?: SoccerSide | null;
  /** The clock: when the match (or the extra time) ends. */
  until: number;
  golden: boolean;
  winner: SoccerSide | null;
  done: boolean;
  events: FlagEvent[];
  hits: MiniHit[];
  beat: number;
}

export interface PrivateFlagState {
  game: 'capture_flag';
  phase: MiniPhase;
  ready: boolean;
  /** On the pitch. */
  alive: boolean;
  /** Caught: back at this host time. */
  respawnAt: number | null;
  team: SoccerSide;
  /** In my own half: the button catches; else it takes the flag. */
  home: boolean;
  carrying: boolean;
  /** A press now would work. */
  inReach: boolean;
  /** Our flag is on the run. */
  robbed: boolean;
  /** We are short of players, and faster for it. */
  helped?: boolean;
  lockUntil: number;
  dashReadyAt: number;
  flags: number;
  catches: number;
  points: number;
  until: number;
  golden: boolean;
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

// --- The floor runs away (stage 22) ----------------------------------------------------------

export type HexShape = 'full' | 'ring' | 'flower' | 'islands';

export interface PublicHexPlayer {
  id: string;
  seat: number;
  inRound: boolean;
  alive: boolean;
  x: number;
  y: number;
  /** Height of the feet over the floor (a jump). */
  z: number;
  vx: number;
  vy: number;
  dir: number;
  /** Ticks into a push (0: none), and sliding from one. */
  push: number;
  slide: boolean;
  /** Feet on the edge of a hole. */
  wobble: boolean;
  jumpReadyAt: number;
  pushReadyAt: number;
  asleep: boolean;
  outAt: number | null;
  place: number | null;
  pushes: number;
  gained: number;
  points: number;
}

export interface PublicHexWorld {
  round: number;
  rounds: number;
  moment: BrawlMoment;
  momentUntil: number;
  shape: HexShape;
  rings: number;
  /** By tile (`hexTiles`): layers left, and ticks until the top one breaks (0: whole). */
  layers: number[];
  crack: number[];
  /** Seconds into the round; the rim is falling by itself. */
  t: number;
  rush: boolean;
  players: PublicHexPlayer[];
  hits: MiniHit[];
  events: Array<{ at: number; killer: string | null; victim: string; x: number; y: number }>;
  beat: number;
}

export interface PrivateHexState {
  game: 'hexfall';
  phase: MiniPhase;
  ready: boolean;
  alive: boolean;
  respawnAt: null;
  inRound: boolean;
  round: number;
  rounds: number;
  moment: BrawlMoment;
  momentUntil: number;
  /** Still standing, of how many. */
  left: number;
  of: number;
  place: number | null;
  /** Fell because I pushed them, this round. */
  kos: number;
  gained: number;
  points: number;
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

// --- Volleyball (stage 22) --------------------------------------------------------------------

export type VolleyMoment = 'serve' | 'rally' | 'point' | 'done';
export type VolleyAct = 'serve' | 'set' | 'over' | 'save' | 'dive' | 'spike' | 'block';

export interface PublicVolleyer {
  id: string;
  seat: number;
  team: SoccerSide;
  /** The net is at x = 0, red on the left; y 0 is the far line. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  dir: number;
  /** What the arms did last, and when. */
  act: VolleyAct | null;
  actAt: number;
  asleep: boolean;
  /** Diving, or on the way up from one. */
  down: boolean;
  spikes: number;
  blocks: number;
  assists: number;
  saves: number;
  aces: number;
}

export interface VolleyPlay {
  at: number;
  kind: VolleyAct | 'floor';
  by: string | null;
  team: SoccerSide;
  x: number;
  y: number;
  z: number;
}

export interface VolleyPoint {
  at: number;
  team: SoccerSide;
  kind: 'spike' | 'block' | 'ace' | 'floor';
  by: string | null;
  assist: string | null;
}

export interface PublicVolleyWorld {
  court: { half: number; depth: number };
  moment: VolleyMoment;
  momentUntil: number;
  players: PublicVolleyer[];
  ball: { x: number; y: number; z: number; spike: boolean };
  /** Where the ball will meet the sand, and when (null: nobody hit it yet). */
  land: { x: number; y: number; at: number } | null;
  /** Launched at (the ring on the sand closes from here to `land.at`). */
  launchedAt: number;
  /** Whom a pass was meant for (they may jump and spike it). */
  forId: string | null;
  server: string | null;
  touches: number;
  lastBy: string | null;
  /** The team whose ball it is now (it is on its way to them, or already there). */
  side: SoccerSide;
  score: Record<SoccerSide, number>;
  /** One more point and this team wins. */
  matchPoint: SoccerSide | null;
  lastPoint: VolleyPoint | null;
  winner: SoccerSide | null;
  crossings: number;
  until: number;
  done: boolean;
  plays: VolleyPlay[];
  beat: number;
}

/** What the two buttons do right now (the TV tells the phone the moment it changes). */
export interface VolleyHint {
  big: 'set' | 'over' | 'serve';
  /** Whom a pass would go to. */
  to: string | null;
  /** The ball is mine to take now. */
  mine: boolean;
  jump: 'attack' | 'block' | null;
}

export interface PrivateVolleyState {
  game: 'volleyball';
  phase: MiniPhase;
  ready: boolean;
  alive: boolean;
  respawnAt: null;
  team: SoccerSide;
  hint: VolleyHint;
  moment: VolleyMoment;
  momentUntil: number;
  matchPoint: SoccerSide | null;
  spikes: number;
  blocks: number;
  points: number;
  shots: number;
  uses: number;
  rank: number;
  now?: number;
}

export type PrivateMiniState =
  | PrivateHexState
  | PrivateVolleyState
  | PrivateFlagState
  | PrivatePongState
  | PrivateSnakeState
  | PrivateShooterState
  | PrivateSoccerState
  | PrivateBrawlState
  | PrivateRaceState;
