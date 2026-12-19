import type { BotModule, Scored } from '@/lib/bots/brain';
import { decideScored } from '@/lib/bots/select';
import type { PrivateLiarState, PublicLiarState } from '@/lib/protocol/liar';
import { getValidBids } from './module';

/** P(X ≥ k) for X ~ Binomial(n, p). */
export function atLeast(n: number, p: number, k: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let term = Math.pow(1 - p, n); // P(X = 0)
  let cdf = 0;
  for (let i = 0; i < k; i++) {
    cdf += term;
    term = (term * (n - i) * p) / ((i + 1) * (1 - p || 1e-9));
  }
  return Math.max(0, Math.min(1, 1 - cdf));
}

const exactly = (n: number, p: number, k: number) => atLeast(n, p, k) - atLeast(n, p, k + 1);

/**
 * שקרן!: everything is a probability. The bot counts its own dice (when the blind
 * round lets it see them) and treats every other die as unknown: each shows the
 * face with 1/6, or 2/6 with jokers. It weighs "צ'יט!" (the bid is false),
 * "בול!" (exactly right) and every reasonable raise (how likely it is true),
 * and bold bots raise on thinner ice.
 */
export const liarBot: BotModule<PublicLiarState, PrivateLiarState> = {
  gameId: 'liar',
  decide(ctx, view, id) {
    const { pub, me } = view;
    if (pub.stage !== 'bidding' || pub.turn !== id || !me?.myTurn) return null;
    const jokers = !pub.palifico;
    const mine = me.dice ?? [];
    const unknown = Math.max(0, pub.totalDice - mine.length);
    const pFace = (f: number) => (jokers && f !== 1 ? 2 / 6 : 1 / 6);
    const own = (f: number) => mine.filter((v) => v === f || (jokers && f !== 1 && v === 1)).length;
    const pTrue = (count: number, face: number) => atLeast(unknown, pFace(face), count - own(face));

    const cands: Scored<unknown>[] = [];
    const bid = pub.bid;
    if (bid) {
      const pFalse = 1 - pTrue(bid.count, bid.face);
      cands.push({
        move: { type: 'dudo' },
        score: pFalse,
        why: `${Math.round(pFalse * 100)}% שקר`,
      });
      if (pub.calza) {
        const pEx = exactly(unknown, pFace(bid.face), bid.count - own(bid.face));
        // Exact is rare, and a wrong "בול!" costs a die: only when it truly looks right.
        cands.push({ move: { type: 'calza' }, score: pEx * 1.4 - 0.25, why: 'בול!' });
      }
    }
    const bold = 0.12 + ctx.traits.aggression * 0.08 - ctx.traits.caution * 0.05;
    const all = getValidBids(bid, { palifico: !!pub.palifico, totalDice: pub.totalDice });
    const expected = (f: number) => own(f) + unknown * pFace(f);
    for (const b of all) {
      if (b.count > expected(b.face) + 2.5) continue;
      const p = pTrue(b.count, b.face);
      // A raise on a face the bot holds also hides its hand less; a small step is cheaper.
      const step = bid ? b.count - bid.count : 0;
      const score = p * 0.95 + bold - Math.max(0, step) * 0.04 + (own(b.face) > 0 ? 0.03 : 0);
      cands.push({ move: { type: 'bid', count: b.count, face: b.face }, score });
    }
    if (!cands.length) return null;
    if (cands.length > 40) {
      cands.sort((a, b) => b.score - a.score);
      cands.length = 40;
    }
    return decideScored(ctx, cands, 1500, 2500);
  },
};
