import type { NewsLine } from '@/lib/evening/announcer';
import type { DuelKind, DuelStep } from '@/lib/evening/duel';
import type { Moment, Moved, Titled, Upset } from '@/lib/evening/titles';

/** Stage 20: what every screen sees of the full evening (docs/evening.md). */

export interface PublicDuel {
  kind: DuelKind;
  step: DuelStep;
  a: string;
  b: string | null;
  candidates: string[];
  /** 0 until the opponent is known. */
  amount: number;
  /** Games to pick from, or on the wheel. */
  options: PublicDuelGame[];
  /** The games so far; the last one is the one that is on. */
  games: PublicDuelGame[];
  picker: string | null;
  wins: Record<string, number>;
  scores: Record<string, number> | null;
  drawn: boolean;
  winner: string | null;
  /** Who won the last game of a king duel that goes on. */
  lastWinner: string | null;
  paid: number;
  bonus: number;
  cancelled: boolean;
  upset: boolean;
  audience: { payouts: Record<string, number>; refunded: boolean } | null;
}

export interface PublicDuelGame {
  id: string;
  name: string;
  emoji: string;
}

export interface PublicFullSummary {
  king: string | null;
  titles: Titled[];
  upset: Upset | null;
  moment: (Moment & { game: string | null }) | null;
  /** The chips of everyone after every step (halftime: so far). */
  chart: Array<{ t: number; wallets: Record<string, number> }>;
  table: Moved[];
}

export interface PublicFull {
  minutes: number;
  bots: boolean;
  /** Left until the end of the evening (0 = over time), and of the whole evening. */
  leftMs: number;
  totalMs: number;
  /** The last round before the king duel: its pot is doubled. */
  lastRound: boolean;
  asleep: string[];
  /** Enough votes to start without the others. */
  canClose: boolean;
  /** What is on the running (or next) game. */
  boost: { pot: number; jokers: string[]; bounty: { on: string; chips: number } | null };
  /** Who may still play a joker on the game that is about to start. */
  jokers: string[];
  /** "עוד פעם!" on the results screen. */
  again: { open: boolean; votes: string[]; on: boolean };
  news: NewsLine[];
  duel: PublicDuel | null;
  /** Halftime and the end of the evening. */
  summary: PublicFullSummary | null;
}
