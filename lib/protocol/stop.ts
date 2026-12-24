/** Stage 18, "עצירה מושלמת": what the TV and the phones see. */

/** How the timer disappears; a different way every round. */
export const STOP_EFFECTS = [
  'fog',
  'curtain',
  'melt',
  'shatter',
  'hole',
  'paint',
  'doors',
  'blur',
] as const;
export type StopEffect = (typeof STOP_EFFECTS)[number];

export interface StopResult {
  id: string;
  /** Hundredths of a second from the start; null: never pressed. */
  time: number | null;
  /** Hundredths away from the target (signed), null when not pressed. */
  diff: number | null;
  /** 1 is the closest; ties share a place. */
  place: number;
  points: number;
  bull: boolean;
}

export interface PublicStopState {
  /** lead: the target, 3-2-1 and the timer until it hides; wait: hidden, everyone presses. */
  stage: 'lead' | 'wait' | 'reveal' | 'over';
  stageStartedAt: number;
  stageEndsAt: number;
  playerIds: string[];
  round: number;
  rounds: number;
  /** Hundredths of a second. */
  target: number;
  effect: StopEffect;
  /** Host time the timer started (or will), and when it is completely hidden. */
  runAt: number;
  hiddenAt: number;
  /** Only once the round is over; the nearest first. Nobody is told who pressed before. */
  results: StopResult[] | null;
  /** Points of the game so far (after this round, once it is revealed). */
  scores: Record<string, number>;
  /** Hundredths off, summed over the game: breaks ties. */
  off: Record<string, number>;
  stopAfterRound: boolean;
  now: number;
}

export interface PrivateStopState {
  round: number;
  pressed: boolean;
}

/** `t`: the moment of the touch on the TV's clock, or null when the phone does not know it. */
export type StopAction = { type: 'stop'; round: number; t: number | null };
