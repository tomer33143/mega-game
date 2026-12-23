import type { BotContext, BotModule, Scored } from '@/lib/bots/brain';
import { decideScored, thinkDelay } from '@/lib/bots/select';
import { BOT_POKER_ROLLOUTS, BUY_IN_MAX, BUY_IN_MIN } from '@/lib/economy/config';
import type { PrivatePokerState, PublicPokerState } from '@/lib/protocol/poker';
import type { Rng } from '@/lib/random';
import { newDeck, rankValue, suitOf, type Card } from './cards';
import { compareScores, evaluateHand } from './evaluate';

/**
 * Stage 10 poker bot. Before the flop: a table of all 169 starting hands
 * (pairs, suited, offsuit; ranked by a Chen-style score) against the seat's
 * position, giving fold / call / raise thresholds. After the flop: the existing
 * evaluator plus a Monte Carlo equity estimate (a few hundred random runouts
 * against the live opponents' unknown cards), weighed against the pot odds.
 *
 * The rule that must not break: the bot gets its two cards and the board, and
 * nothing else. Not the other hands, not even "just for a better equity".
 */

/** The 169 starting hands: 'AA', 'AKs', 'AKo' … with a strength 0..1. */
export function startingHandKey(hole: Card[]): string {
  const [a, b] = [...hole].sort((x, y) => rankValue(y) - rankValue(x));
  const r = (c: Card) => c[0];
  if (r(a) === r(b)) return r(a) + r(b);
  return r(a) + r(b) + (suitOf(a) === suitOf(b) ? 's' : 'o');
}

function chen(key: string): number {
  const val = (ch: string) => ({ A: 10, K: 8, Q: 7, J: 6, T: 5 })[ch] ?? Number(ch) / 2;
  const hi = val(key[0]);
  if (key.length === 2) return Math.max(5, hi * 2);
  let score = hi;
  if (key[2] === 's') score += 2;
  const gap = '23456789TJQKA'.indexOf(key[0]) - '23456789TJQKA'.indexOf(key[1]) - 1;
  score -= gap <= 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && '23456789TJQKA'.indexOf(key[0]) < 10) score += 1;
  return score;
}

/** Strength of every starting hand, 0 (72o) .. 1 (AA). */
export const PREFLOP: Record<string, number> = (() => {
  const R = '23456789TJQKA';
  const out: Record<string, number> = {};
  const raw: Record<string, number> = {};
  for (let i = 12; i >= 0; i--)
    for (let j = i; j >= 0; j--) {
      if (i === j) raw[R[i] + R[j]] = chen(R[i] + R[j]);
      else {
        raw[R[i] + R[j] + 's'] = chen(R[i] + R[j] + 's');
        raw[R[i] + R[j] + 'o'] = chen(R[i] + R[j] + 'o');
      }
    }
  const lo = Math.min(...Object.values(raw));
  const hi = Math.max(...Object.values(raw));
  for (const [k, v] of Object.entries(raw)) out[k] = (v - lo) / (hi - lo);
  return out;
})();

/**
 * The same table as a percentile: the share of all 1,326 starting combos a hand
 * beats (pairs have 6 combos, suited 4, offsuit 12). AA ≈ 1, 72o ≈ 0.
 */
export const PREFLOP_RANK: Record<string, number> = (() => {
  const keys = Object.keys(PREFLOP).sort((a, b) => PREFLOP[a] - PREFLOP[b]);
  const combos = (k: string) => (k.length === 2 ? 6 : k[2] === 's' ? 4 : 12);
  const out: Record<string, number> = {};
  let below = 0;
  for (const k of keys) {
    out[k] = (below + combos(k) / 2) / 1326;
    below += combos(k);
  }
  return out;
})();

/** Share of hands worth playing by how many opponents are in: wide heads-up, tight at a full table. */
export function playShare(opponents: number): number {
  return [0, 0.68, 0.45, 0.34, 0.27, 0.23, 0.2][Math.min(6, opponents)] ?? 0.18;
}

/** Equity against `opponents` random hands, by Monte Carlo over the unseen cards. */
export function equity(
  hole: Card[],
  board: Card[],
  opponents: number,
  rollouts: number,
  rng: Rng,
): number {
  const seen = new Set([...hole, ...board]);
  const deck = newDeck().filter((c) => !seen.has(c));
  let score = 0;
  for (let n = 0; n < rollouts; n++) {
    // Partial shuffle: just the cards this runout needs.
    const need = 5 - board.length + opponents * 2;
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const full = [...board, ...deck.slice(0, 5 - board.length)];
    const mine = evaluateHand([...hole, ...full]).score;
    let best = 1;
    let ties = 1;
    for (let o = 0; o < opponents; o++) {
      const k = 5 - board.length + o * 2;
      const c = compareScores(mine, evaluateHand([deck[k], deck[k + 1], ...full]).score);
      if (c < 0) {
        best = 0;
        break;
      }
      if (c === 0) ties++;
    }
    score += best / ties;
  }
  return score / rollouts;
}

type PokerMove =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  | { type: 'raise'; amount: number }
  | { type: 'allin' }
  | { type: 'rebuy'; amount: number }
  | { type: 'sit_out' };

/** Late position = fewer players still to act after the bot preflop. */
function lateness(pub: PublicPokerState, id: string): number {
  const live = pub.seats.filter((s) => s.inHand && !s.out);
  const i = live.findIndex((s) => s.id === id);
  const b = live.findIndex((s) => s.id === pub.buttonId);
  if (i < 0 || b < 0 || live.length < 2) return 0.5;
  const fromButton = (i - b + live.length) % live.length; // 0 = button
  return fromButton === 0 ? 1 : 1 - fromButton / live.length;
}

export const pokerBot: BotModule<PublicPokerState, PrivatePokerState, PokerMove> = {
  gameId: 'poker',
  decide(ctx: BotContext, view, id) {
    const { pub, me } = view;
    // Out of chips: back in while the wallet can take it, else watch.
    if (me?.rebuy === 'offer') {
      const have = view.evening.wallets[id] ?? 0;
      if (have <= 0) return null;
      const amount = Math.min(BUY_IN_MAX, have, Math.max(BUY_IN_MIN, Math.round(have * 0.4)));
      const back = have >= BUY_IN_MIN * 2;
      return {
        action: (back ? { type: 'rebuy', amount } : { type: 'sit_out' }) as PokerMove,
        delayMs: thinkDelay(ctx, 2000, 0.5, 1500, 5000),
        why: back ? `קנייה נוספת ${amount}` : 'נשאר/ת בחוץ',
      };
    }
    if (!me || !me.myTurn || !me.legal || pub.step !== 'betting' || me.hole.length < 2) return null;
    const L = me.legal;
    const opponents = Math.max(
      1,
      pub.seats.filter((s) => s.id !== id && s.inHand && !s.folded && !s.out).length,
    );
    const toCall = L.canCheck ? 0 : L.callAmount;
    const pot = L.pot + 0;
    const bb = pub.blinds.bb;
    const aggr = ctx.traits.aggression;

    // --- how strong is the hand ---------------------------------------------------
    let e: number;
    let why: string;
    if (pub.board.length === 0) {
      const key = startingHandKey(me.hole);
      const base = PREFLOP_RANK[key];
      // Position: the button plays a little wider than first to act.
      e = Math.max(0, Math.min(1, base + (lateness(pub, id) - 0.5) * 0.08));
      why = `${key} (טופ ${Math.round((1 - base) * 100)}%)`;
    } else if (ctx.level === 'easy') {
      e = equity(me.hole, pub.board, opponents, 60, ctx.rng);
      why = `אקוויטי ~${Math.round(e * 100)}%`;
    } else {
      const n = BOT_POKER_ROLLOUTS[ctx.level];
      e = equity(me.hole, pub.board, opponents, n, ctx.rng);
      why = `אקוויטי ${Math.round(e * 100)}% מול ${opponents}`;
    }

    // --- score the moves -----------------------------------------------------------
    // Preflop: the table's strength against thresholds (tighter for the shark,
    // looser for bold bots). After the flop: equity against the pot odds; a bet
    // means the opponent's range is stronger than random, so equity is shaded.
    const cands: Scored<PokerMove>[] = [];
    const preflop = pub.board.length === 0;
    const stack = me.stack;
    const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
    const tight = ctx.level === 'shark' ? 0.04 : ctx.level === 'easy' ? -0.1 : 0;
    const raiseSize = (f: number) =>
      Math.max(
        L.minRaiseTo,
        Math.min(L.maxRaiseTo - 1, Math.round(L.myBet + toCall + (pot + toCall) * f)),
      );
    const addRaise = (f: number, score: number, why?: string) => {
      if (!L.canRaise) return;
      const amount = raiseSize(f);
      if (amount >= L.maxRaiseTo || amount < L.minRaiseTo) return;
      cands.push({ move: { type: 'raise', amount }, score, why });
    };
    const all = L.maxRaiseTo - L.myBet;
    const shortStack = stack <= Math.max(pot, bb * 8);
    if (preflop) {
      // Percentile thresholds: the share of hands to play shrinks with each opponent.
      const facing = toCall > bb; // somebody raised
      const share = playShare(opponents) * (1 + aggr * 0.15) * (ctx.level === 'easy' ? 1.6 : 1);
      const callT =
        1 - share * (facing ? 0.55 - Math.min(0.25, toCall / Math.max(1, stack)) : 1) + tight;
      const raiseT = 1 - share * (facing ? 0.22 : 0.5) + tight;
      if (L.canCheck) cands.push({ move: { type: 'check' }, score: 0.5 });
      else {
        cands.push({ move: { type: 'fold' }, score: 0.5 });
        cands.push({ move: { type: 'call' }, score: 0.5 + (e - callT) * 3 });
      }
      addRaise(facing ? 1 : 0.8, 0.5 + (e - raiseT) * 3);
      if (all > 0)
        cands.push({
          move: { type: 'allin' },
          score: 0.5 + (e - (shortStack ? 1 - share * 0.4 : 0.985)) * 4,
        });
    } else {
      const shade = toCall > 0 ? (ctx.level === 'easy' ? 0.97 : 0.88) : 1;
      const eq = e * shade;
      const margin = ctx.level === 'shark' ? 0.03 : ctx.level === 'normal' ? 0.05 : -0.12;
      if (L.canCheck) cands.push({ move: { type: 'check' }, score: 0.5 });
      else {
        cands.push({ move: { type: 'fold' }, score: 0.5 });
        cands.push({ move: { type: 'call' }, score: 0.5 + (eq - potOdds - margin) * 3 });
      }
      const valueT = (toCall > 0 ? 0.72 : 0.6) + tight / 2 - aggr * 0.04;
      addRaise(0.65, 0.5 + (eq - valueT) * 3);
      if (all > 0)
        cands.push({ move: { type: 'allin' }, score: 0.5 + (eq - (shortStack ? 0.7 : 0.88)) * 4 });
    }
    // A bluff now and then, more often from bold bots, in spots that suit it
    // (checked to, few opponents). The shark bluffs where it makes sense only.
    const bluffRate = Math.max(0, 0.05 + aggr * 0.07) * (ctx.level === 'shark' ? 1 : 0.6);
    const bluffSpot = L.canRaise && !preflop && opponents <= 2 && e < 0.35 && L.canCheck;
    let bluff = false;
    if (bluffSpot && ctx.rng() < bluffRate) {
      const r = cands.find((c) => c.move.type === 'raise');
      if (r) {
        r.score = Math.max(...cands.map((c) => c.score)) + 1;
        bluff = true;
      }
    }
    const d = decideScored(ctx, cands, 900, 2600);
    // Junk folds at once; a close call takes a while; a bluff sometimes waits long.
    let delayMs = d.delayMs;
    if (d.action.type === 'fold' && e < 0.2) delayMs = thinkDelay(ctx, 500, 0, 300);
    if (bluff && ctx.rng() < 0.5) delayMs = thinkDelay(ctx, 3500, 1, 1500);
    return { action: d.action, delayMs, why: bluff ? `${why}, בלוף` : why };
  },
};
