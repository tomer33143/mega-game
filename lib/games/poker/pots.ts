/**
 * Poker pots (stage 3, M2): main and side pots from what each player put in
 * this hand. Separate from the ranked-game "layers" in lib/economy/pot.ts.
 *
 * Every distinct contribution level opens a pot; only players still in the hand
 * who reached that level can win it. Chips of folded players stay in the pots
 * as dead money. An uncalled bet ends up in a pot only its owner can win, so it
 * simply goes back to them.
 */
export interface Contribution {
  id: string;
  total: number;
  folded: boolean;
}

export interface Pot {
  amount: number;
  /** Players who can win this pot (in seat order). */
  eligible: string[];
}

export function buildPots(contribs: ReadonlyArray<Contribution>): Pot[] {
  const levels = [...new Set(contribs.map((c) => c.total).filter((t) => t > 0))].sort(
    (a, b) => a - b,
  );
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const c of contribs) amount += Math.min(c.total, level) - Math.min(c.total, prev);
    const eligible = contribs.filter((c) => !c.folded && c.total >= level).map((c) => c.id);
    prev = level;
    if (amount === 0) continue;
    const last = pots[pots.length - 1];
    if (eligible.length === 0) {
      // Nobody still in reached this level (cannot happen in a legal hand): keep the chips in play.
      if (last) last.amount += amount;
      else pots.push({ amount, eligible: contribs.filter((c) => !c.folded).map((c) => c.id) });
    } else if (last && last.eligible.join('|') === eligible.join('|')) {
      last.amount += amount;
    } else {
      pots.push({ amount, eligible });
    }
  }
  return pots;
}

/**
 * Split a pot between its winners: equal shares, and the odd chips one by one
 * to the winners closest to the left of the button (`order` = seat order
 * starting left of the button).
 */
export function splitPot(
  amount: number,
  winners: ReadonlyArray<string>,
  order: ReadonlyArray<string>,
): Record<string, number> {
  const out: Record<string, number> = {};
  if (winners.length === 0) return out;
  const share = Math.floor(amount / winners.length);
  for (const id of winners) out[id] = share;
  let rest = amount - share * winners.length;
  const ordered = [...winners].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  for (let i = 0; rest > 0; i = (i + 1) % ordered.length, rest--) out[ordered[i]] += 1;
  return out;
}
