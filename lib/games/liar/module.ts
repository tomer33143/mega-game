import {
  LIAR_ASLEEP_TURN_SECONDS,
  LIAR_BIG_TABLE_DICE,
  LIAR_BIG_TABLE_FROM,
  LIAR_CALZA,
  LIAR_INTRO_SECONDS,
  LIAR_MAX_SEATS,
  LIAR_MAX_SECONDS,
  LIAR_OVER_SECONDS,
  LIAR_REVEAL_SECONDS,
  LIAR_ROLL_SECONDS,
  LIAR_START_DICE,
  LIAR_TURN_SECONDS,
} from '@/lib/economy/config';
import { Rng, randomInt } from '@/lib/random';
import type { LiarBid, LiarReveal, PrivateLiarState, PublicLiarState } from '@/lib/protocol/liar';
import { drop, without } from '../leave';
import { GameModule, Stoppable } from '../types';

/**
 * Stage 7, "שקרן!": the traditional bluffing dice game. Every player hides dice under
 * a cup; in turn each one raises the bid ("at least 4 fives on the whole table") or
 * calls "צ'יט!" on the last bid. All cups open: if the bid holds, the caller loses a
 * die, else the bidder does. Instead, the player whose turn it is (the one right after
 * the bidder) may call "בול!" (exactly that many): right, the bidder loses two dice;
 * wrong, the caller loses one. Lose your last die and you are out; the last player
 * with dice wins.
 *
 * In a normal round a 1 is a joker that counts as any face, and nobody may open on 1.
 * Raising: more of the same face, the same count of a higher face, or more of any
 * face. To 1s: at least half the count, rounded up. From 1s: at least double plus one.
 *
 * The first time a player is down to one die (with more than two players left), the
 * next round is a blind round ("palifico", stage 7.5 house rules): 1s are not jokers
 * and count for nothing (nobody bids on them), that player opens, and only players
 * with a single die may look at their dice; everyone else bids blind.
 *
 * Dice never leave the host before a call: the public view has only how many dice
 * each player has; the dice are in each player's private view.
 */

export interface LiarState extends Stoppable {
  kind: 'liar';
  /** Seated players, in turn order. */
  playerIds: string[];
  watchers: string[];
  stage: PublicLiarState['stage'];
  stageEndsAt: number | null;
  round: number;
  dice: Record<string, number[]>;
  /** Most dice a player may hold (a "בול!" gives back up to this). */
  maxDice: number;
  turn: string | null;
  turnEndsAt: number | null;
  /** When the turn holder's phone was seen asleep (its turn plays itself soon after). */
  asleepSince: number | null;
  bid: LiarBid | null;
  history: LiarBid[];
  palifico: { by: string; face: number | null } | null;
  /** Players who already had their last-die round. */
  palificoUsed: string[];
  /** Who starts the next round. */
  nextStarter: string | null;
  /** The next round is a last-die round for this player. */
  nextPalifico: string | null;
  reveal: LiarReveal | null;
  /** Players out, in the order they went out. */
  outOrder: string[];
  winner: string | null;
  calza: boolean;
  startedAt: number;
  endsAt: number;
  done: boolean;
}

export type LiarAction =
  { type: 'bid'; count: number; face: number } | { type: 'dudo' } | { type: 'calza' };

function fail(code: string): never {
  const e = new Error(code) as Error & { code: string };
  e.code = code;
  throw e;
}

const active = (s: LiarState) => s.playerIds.filter((id) => s.dice[id].length > 0);
export const totalDice = (s: LiarState) => active(s).reduce((n, id) => n + s.dice[id].length, 0);

function roll(n: number, rng: Rng): number[] {
  return Array.from({ length: n }, () => 1 + randomInt(rng, 6));
}

/** The next player with dice after `id` (or `id` itself when it is the only one). */
function nextActive(s: LiarState, id: string): string | null {
  const n = s.playerIds.length;
  const i = s.playerIds.indexOf(id);
  for (let k = 1; k <= n; k++) {
    const p = s.playerIds[(i + k) % n];
    if (s.dice[p].length > 0) return p;
  }
  return null;
}

// --- legal bids ---------------------------------------------------------------------------

export interface BidRules {
  /** A blind round: 1s count for nothing, nobody bids on them. */
  palifico: boolean;
  totalDice: number;
}

/**
 * Is `next` a legal bid after `current` (null: opening the round)? House rules
 * (stage 10): every bid raises the count, or keeps the count and raises the face, and
 * the face never goes down (so rounds do not drag on: once the face is 6, only the
 * count goes up).
 * Faces 2–6 only: 1 is the joker and nobody bids on it (in a blind round too).
 * The count goes as high as there are dice on the table.
 */
export function isLegalBid(
  current: { count: number; face: number } | null,
  next: { count: number; face: number },
  rules: BidRules,
): boolean {
  const { count: c, face: f } = next;
  if (!Number.isInteger(c) || !Number.isInteger(f) || f < 2 || f > 6) return false;
  if (c < 1 || c > rules.totalDice) return false;
  if (!current) return true;
  if (f < current.face) return false;
  return c > current.count || (c === current.count && f > current.face);
}

/** Every legal bid, lowest first per face. The phone shows only these. */
export function getValidBids(
  current: { count: number; face: number } | null,
  rules: BidRules,
): Array<{ count: number; face: number }> {
  const out: Array<{ count: number; face: number }> = [];
  for (let face = 1; face <= 6; face++)
    for (let count = 1; count <= rules.totalDice; count++)
      if (isLegalBid(current, { count, face }, rules)) out.push({ count, face });
  return out;
}

/** The smallest legal raise (the turn timer, the phone's first pick), or null when none is left. */
export function minimalBid(
  current: { count: number; face: number } | null,
  rules: BidRules,
): { count: number; face: number } | null {
  const all = getValidBids(current, rules);
  if (!all.length) return null;
  // Stage 7.5: the natural raise is one more of the same face.
  if (current) {
    const same = { count: current.count + 1, face: current.face };
    if (isLegalBid(current, same, rules)) return same;
  }
  // The natural next step: the smallest count on a normal face, then the lowest
  // face; a switch to the jokers only when nothing else is left (it is a real choice).
  const normal = all.filter((b) => b.face !== 1);
  const pool = normal.length ? normal : all;
  return [...pool].sort((a, b) => a.count - b.count || a.face - b.face)[0];
}

/** The rules for `playerId` bidding now. */
export function rulesFor(s: LiarState, _playerId?: string): BidRules {
  return { palifico: !!s.palifico, totalDice: totalDice(s) };
}

/** A blind round hides a player's own dice from them, unless they have just one. */
export function isBlindFor(s: LiarState, playerId: string): boolean {
  return (
    !!s.palifico && (s.stage === 'roll' || s.stage === 'bidding') && s.dice[playerId]?.length > 1
  );
}

/** How many dice count for a bid on `face`: jokers count in a normal round. */
export function countFor(dice: Record<string, number[]>, face: number, jokers: boolean): number {
  let n = 0;
  for (const d of Object.values(dice))
    for (const v of d) if (v === face || (jokers && face !== 1 && v === 1)) n++;
  return n;
}

// --- the game -----------------------------------------------------------------------------

export function startLiar(allIds: string[], now: number, rng: Rng): LiarState {
  const playerIds = allIds.slice(0, LIAR_MAX_SEATS);
  const maxDice = playerIds.length >= LIAR_BIG_TABLE_FROM ? LIAR_BIG_TABLE_DICE : LIAR_START_DICE;
  return {
    kind: 'liar',
    playerIds,
    watchers: allIds.slice(LIAR_MAX_SEATS),
    stage: 'intro',
    stageEndsAt: now + LIAR_INTRO_SECONDS * 1000,
    round: 0,
    dice: Object.fromEntries(playerIds.map((id) => [id, roll(maxDice, rng)])),
    maxDice,
    turn: null,
    turnEndsAt: null,
    asleepSince: null,
    bid: null,
    history: [],
    palifico: null,
    palificoUsed: [],
    nextStarter: playerIds[randomInt(rng, playerIds.length)],
    nextPalifico: null,
    reveal: null,
    outOrder: [],
    winner: null,
    calza: LIAR_CALZA,
    startedAt: now,
    endsAt: now + LIAR_MAX_SECONDS * 1000,
    done: false,
    stopAfterRound: false,
  };
}

function startRound(s: LiarState, now: number, rng: Rng): LiarState {
  const dice = Object.fromEntries(s.playerIds.map((id) => [id, roll(s.dice[id].length, rng)]));
  let starter = s.nextStarter && s.dice[s.nextStarter].length ? s.nextStarter : null;
  if (!starter) starter = s.nextStarter ? nextActive(s, s.nextStarter) : active(s)[0];
  const palifico = s.nextPalifico ? { by: s.nextPalifico, face: null } : null;
  return {
    ...s,
    dice,
    round: s.round + 1,
    stage: 'roll',
    stageEndsAt: now + LIAR_ROLL_SECONDS * 1000,
    turn: palifico ? palifico.by : starter,
    turnEndsAt: null,
    asleepSince: null,
    bid: null,
    history: [],
    palifico,
    nextPalifico: null,
    reveal: null,
  };
}

function toOver(s: LiarState, now: number): LiarState {
  const left = active(s);
  const winner =
    left.length === 1
      ? left[0]
      : ([...left].sort((a, b) => s.dice[b].length - s.dice[a].length)[0] ?? null);
  return {
    ...s,
    stage: 'over',
    stageEndsAt: now + LIAR_OVER_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    winner,
  };
}

function placeBid(s: LiarState, by: string, count: number, face: number, now: number): LiarState {
  if (!isLegalBid(s.bid, { count, face }, rulesFor(s, by))) fail('ILLEGAL_BID');
  const bid: LiarBid = { by, count, face };
  const palifico = s.palifico && s.palifico.face === null ? { ...s.palifico, face } : s.palifico;
  const turn = nextActive(s, by);
  return {
    ...s,
    bid,
    history: [...s.history, bid],
    palifico,
    turn,
    turnEndsAt: now + LIAR_TURN_SECONDS * 1000,
    asleepSince: null,
  };
}

/** Somebody called: open every cup and settle the round. */
function call(s: LiarState, by: string, kind: 'dudo' | 'calza', now: number): LiarState {
  const bid = s.bid!;
  const jokers = !s.palifico;
  const actual = countFor(s.dice, bid.face, jokers);
  let loser: string;
  let lost = 1;
  const gainer: string | null = null;
  if (kind === 'dudo') loser = actual >= bid.count ? by : bid.by;
  // Stage 7.5: a right "בול!" costs the bidder two dice; a wrong one costs the caller one.
  else if (actual === bid.count) {
    loser = bid.by;
    lost = 2;
  } else loser = by;

  const dice = { ...s.dice };
  lost = Math.min(lost, dice[loser].length);
  dice[loser] = dice[loser].slice(0, dice[loser].length - lost);
  const outOrder = loser && dice[loser].length === 0 ? [...s.outOrder, loser] : s.outOrder;

  // Who starts next: the loser (or the next one if they are out); the caller of a right "בול!".
  const settled: LiarState = { ...s, dice, outOrder };
  const pivot = loser;
  const nextStarter = dice[pivot].length ? pivot : nextActive(settled, pivot);
  // First time down to one die, with more than two players still in: a last-die round.
  const left = s.playerIds.filter((id) => dice[id].length > 0);
  const lastDie =
    dice[loser].length === 1 && !s.palificoUsed.includes(loser) && left.length > 2 ? loser : null;

  return {
    ...settled,
    stage: 'reveal',
    stageEndsAt: now + LIAR_REVEAL_SECONDS * 1000,
    turn: null,
    turnEndsAt: null,
    asleepSince: null,
    nextStarter,
    nextPalifico: lastDie,
    palificoUsed: lastDie ? [...s.palificoUsed, lastDie] : s.palificoUsed,
    reveal: { kind, by, bid, dice: s.dice, actual, jokers, loser, gainer, lost, at: now },
  };
}

export function liarAction(s: LiarState, playerId: string, raw: unknown, now: number): LiarState {
  const a = raw as LiarAction;
  if (s.done || s.stage !== 'bidding') fail('NOT_NOW');
  if (!s.playerIds.includes(playerId) || s.dice[playerId].length === 0) fail('NOT_PLAYING');
  if (a?.type === 'bid') {
    if (s.turn !== playerId) fail('NOT_YOUR_TURN');
    return placeBid(s, playerId, Number(a.count), Number(a.face), now);
  }
  if (a?.type === 'dudo') {
    if (s.turn !== playerId) fail('NOT_YOUR_TURN');
    if (!s.bid) fail('NO_BID');
    return call(s, playerId, 'dudo', now);
  }
  if (a?.type === 'calza') {
    if (!s.calza) fail('NO_CALZA');
    if (!s.bid) fail('NO_BID');
    // Stage 7.5: only the player right after the bidder (whose turn it is).
    if (s.turn !== playerId) fail('NOT_YOUR_TURN');
    return call(s, playerId, 'calza', now);
  }
  fail('BAD_ACTION');
}

/** The turn plays itself: the smallest legal raise, or "צ'יט!" when none is left. */
function autoTurn(s: LiarState, now: number): LiarState {
  const id = s.turn!;
  const rules = rulesFor(s, id);
  // A last-die opener bids on a face they hold, the others on the table's minimum.
  const own = s.dice[id][0] ?? 1;
  const pick =
    !s.bid && s.palifico && own !== 1 ? { count: 1, face: own } : minimalBid(s.bid, rules);
  if (pick && isLegalBid(s.bid, pick, rules)) return placeBid(s, id, pick.count, pick.face, now);
  if (s.bid) return call(s, id, 'dudo', now);
  return s;
}

export function liarTick(
  s: LiarState,
  now: number,
  rng: Rng,
  isConnected: (id: string) => boolean = () => true,
): LiarState {
  if (s.done) return s;
  switch (s.stage) {
    case 'intro':
      return now >= (s.stageEndsAt ?? 0) ? startRound(s, now, rng) : s;
    case 'roll':
      if (now < (s.stageEndsAt ?? 0)) return s;
      return {
        ...s,
        stage: 'bidding',
        stageEndsAt: null,
        turnEndsAt: now + LIAR_TURN_SECONDS * 1000,
      };
    case 'bidding': {
      if (now >= s.endsAt) return toOver(s, now);
      if (!s.turn) return s;
      // Stage 6.5 rule: nobody waits for a sleeping phone; its turn plays itself soon.
      if (!isConnected(s.turn)) {
        if (s.asleepSince === null) return { ...s, asleepSince: now };
        if (now - s.asleepSince >= LIAR_ASLEEP_TURN_SECONDS * 1000) return autoTurn(s, now);
      } else if (s.asleepSince !== null) {
        s = { ...s, asleepSince: null };
      }
      if (s.turnEndsAt !== null && now >= s.turnEndsAt) return autoTurn(s, now);
      return s;
    }
    case 'reveal': {
      if (now < (s.stageEndsAt ?? 0)) return s;
      if (active(s).length <= 1 || s.stopAfterRound || now >= s.endsAt) return toOver(s, now);
      return startRound(s, now, rng);
    }
    case 'over':
      return now >= (s.stageEndsAt ?? 0) ? { ...s, done: true } : s;
  }
}

/**
 * Taken out by the host: their dice leave the table. The bids counted on them, so the
 * round starts again with new dice (a round that was already called just ends).
 */
export function liarLeave(s: LiarState, id: string, now: number, rng: Rng): LiarState {
  if (s.done || s.stage === 'over') return s;
  if (!s.playerIds.includes(id)) return { ...s, watchers: drop(s.watchers, id) };
  const next = nextActive({ ...s, dice: { ...s.dice, [id]: [] } }, id);
  const hadDice = s.dice[id].length > 0;
  const st: LiarState = {
    ...s,
    playerIds: drop(s.playerIds, id),
    dice: without(s.dice, id),
    outOrder: drop(s.outOrder, id),
    nextStarter: s.nextStarter === id ? next : s.nextStarter,
    nextPalifico: s.nextPalifico === id ? null : s.nextPalifico,
  };
  if (s.stage === 'reveal') return st;
  if (active(st).length <= 1) return toOver(st, now);
  if (!hadDice || s.stage === 'intro') return st;
  const blind = s.palifico && s.palifico.by !== id && active(st).length > 2 ? s.palifico.by : null;
  const starter = s.turn === id || !s.turn ? next : s.turn;
  return startRound(
    { ...st, round: s.round - 1, nextStarter: starter, nextPalifico: blind },
    now,
    rng,
  );
}

/** "Exit the game": after this round's call, or right away between rounds. */
export function liarRequestStop(s: LiarState, now: number): LiarState {
  if (s.done || s.stage === 'over') return s;
  if (s.stage === 'intro') return toOver(s, now);
  return { ...s, stopAfterRound: !s.stopAfterRound };
}

/**
 * Places by how long each player stayed in: the winner n, the first one out 1.
 * Players still in when the game was stopped rank by dice left (ties share).
 */
export function liarScores(s: LiarState): Record<string, number> {
  const n = s.playerIds.length;
  const out: Record<string, number> = {};
  s.outOrder.forEach((id, i) => (out[id] = i + 1));
  const inGame = s.playerIds.filter((id) => !s.outOrder.includes(id));
  for (const id of inGame) {
    const better = inGame.filter(
      (o) => (o === s.winner ? 99 : s.dice[o].length) > (id === s.winner ? 99 : s.dice[id].length),
    ).length;
    out[id] = n - better;
  }
  return out;
}

export function liarPublic(s: LiarState, now: number): PublicLiarState {
  return {
    stage: s.stage,
    stageEndsAt: s.stageEndsAt,
    round: s.round,
    seats: s.playerIds.map((id) => ({
      id,
      dice: s.dice[id].length,
      out: s.dice[id].length === 0,
    })),
    watchers: s.watchers,
    totalDice: totalDice(s),
    turn: s.turn,
    turnEndsAt: s.turnEndsAt,
    bid: s.bid,
    history: s.history,
    palifico: s.palifico,
    calza: s.calza,
    // The cups open only after a call: before that, no dice in the public view.
    reveal: s.stage === 'reveal' || s.stage === 'over' ? s.reveal : null,
    winner: s.winner,
    stopAfterRound: !!s.stopAfterRound,
    endsAt: s.endsAt,
    now,
  };
}

export const liarModule: GameModule<LiarState, PublicLiarState, PrivateLiarState> = {
  id: 'liar',
  kind: 'prize',
  minPlayers: 2,
  maxPlayers: LIAR_MAX_SEATS,
  start: ({ playerIds, now, rng }) => startLiar(playerIds, now, rng),
  onAction: (s, playerId, action, ctx) => liarAction(s, playerId, action, ctx.now),
  onTick: (s, ctx) => liarTick(s, ctx.now, ctx.rng, ctx.isConnected),
  isDone: (s) => s.done,
  outcome: (s) => ({
    kind: 'prize',
    scores: liarScores(s),
    stats: Object.fromEntries(s.playerIds.map((id) => [id, { liarWon: s.winner === id ? 1 : 0 }])),
  }),
  nextDeadline: (s) => {
    if (s.done) return null;
    if (s.stage !== 'bidding') return s.stageEndsAt;
    const t = [s.endsAt, s.turnEndsAt].filter((x): x is number => x !== null);
    // A sleeping turn holder is caught by the tick (isConnected is only known there).
    return t.length ? Math.min(...t) : null;
  },
  publicView: liarPublic,
  privateView: (s, playerId) => {
    if (!s.playerIds.includes(playerId)) return { dice: null, myTurn: false };
    const d = s.dice[playerId];
    const blind = isBlindFor(s, playerId);
    return {
      dice: d.length && s.stage !== 'intro' && !blind ? [...d] : null,
      myTurn: s.stage === 'bidding' && s.turn === playerId,
      blind,
    };
  },
  leave: (s, id, ctx) => liarLeave(s, id, ctx.now, ctx.rng),
  requestStop: liarRequestStop,
};
